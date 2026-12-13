// The start / close cycle logic of startCloseCycles.mjs (docs/RELEASE_GATE.md, stage 2), separated from the real process and network so it can be tested on mocks and on tiny synthetic processes.
// Build-time QA tooling only: nothing here ships in the application.
//
// Every run ends in exactly ONE outcome class, so that "the test is wrong", "the application is wrong", "the start is slow" and "something on the machine stood still" are never one message:
//
//   PASSED                         every cycle started, passed its functional checks, was OBSERVED before the close request (the interface complete and answering, its first requests finished), closed in control, its backend stopped on request BY ITSELF with exit code 0, no failure was logged, and the
//                                  complete end of every process was confirmed. A backend that had to be ended by force is never a PASS.
//   TEST_FAILED                    a check of a started, responsive application failed, or the application ended by itself before it was ready; nothing is left running
//   STARTUP_PHASE_TIMEOUT          a phase after the application's own first steps (backend ready, window, renderer, interaction) did not finish in its limit; the application is LEFT RUNNING for inspection
//   SUSPECTED_PROCESS_START_STALL  a phase that ends in the application's own code (first line, backend spawn) did not finish in its limit; LEFT RUNNING for inspection; a STOP
//   CLOSE_BLOCKED                  the application did not end after a controlled close request; LEFT RUNNING for inspection; a STOP
//   SUSPECTED_SYSTEM_STALL         the driver's own polling stood still far longer than its interval; a STOP
//   SECURITY_SANDBOX_SIGNAL        an analysis of the executable under test by the security product ran into TIMEOUT: a scan it started has no "finished" entry in its detection log 90 s later (a younger scan is an analysis in progress and stops nothing; a warning and a lock on further starts, not a diagnosis); nothing more is asked of the machine; LEFT RUNNING; a STOP
//   ATTEMPT_NOT_CONCLUDED          the application's main process ended, but the complete end of everything it started was not confirmed in its limit; nothing is killed; no later start until the owner resolves it
//   LAUNCH_REFUSED                 the launch gate did not allow the start (a STOP file, an open incident, an earlier attempt without a confirmed end, ...); nothing was started
//
// A confirmed system freeze is never a class of this tool: only a crash analysis can confirm one (the persistent STOP lock has a kind for it, set by the owner's registration).
//
// WHAT "LEFT RUNNING" MEANS. The application is started DETACHED (not in the job object that Node puts its ordinary children in; a child in that job is killed when this driver exits, and then nothing could be left
// for inspection). The process is created by the LAUNCH GATE (qaLaunchGate.mjs) and by nothing else: the gate keeps the ledger of every start, waits at least 90 seconds after the end of the previous attempt
// (between the cycles of one run exactly as between two runs) and refuses a start that is not allowed. The driver writes its result, releases its own handles and ends by itself; the application keeps running;
// its process ids are recorded; nothing here kills it, and nothing scans the process table for it (a hung enumeration is exactly the symptom of the historical Windows deadlock). A controlled close is still
// asked of the application by its own CDP endpoint.
import { ANALYSIS_TIMEOUT_TEXT } from './qaSecurityLog.mjs';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile } from 'node:fs/promises';
import path from 'node:path';
import { OBSERVE_ABOVE_MS, SLOW_PHASE_NOTE, START_LIMITS, WORLD_PREPARE_ROUTE, describeBackendStop, describeTimeout, describeUse, detectLoopStall, evaluateStartup, linesSince, parseStartupLog, requestFacts, requestSpans, shutdownFacts } from './qaStartup.mjs';

export const TIMED_OUT = Symbol('timed out');

/** Races a promise against a timer and ALWAYS clears the timer: a pending timer would keep the driver's event loop (and so the driver) alive. */
export function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(TIMED_OUT), ms); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

const INCIDENT_KIND = {
  SUSPECTED_PROCESS_START_STALL: 'suspected-process-start-stall',
  STARTUP_PHASE_TIMEOUT: 'startup-phase-timeout',
  CLOSE_BLOCKED: 'close-blocked',
  SUSPECTED_SYSTEM_STALL: 'suspected-system-stall',
  SECURITY_SANDBOX_SIGNAL: 'security-sandbox-signal',
  ATTEMPT_NOT_CONCLUDED: 'attempt-not-concluded',
};
const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`;

/**
 * Is everything an attempt started gone? Asked of known things only (the backend's own address, the process ids the application itself logged, the lock of its user data folder), for a bounded
 * time; nothing is listed and nothing is ended. What is still there after the limit is returned: { pending: [{ what, pid?, text }], ms }.
 */
export async function waitForEnd({ io, userData, connection = null, pids = [], limitMs = START_LIMITS.endConfirmMs, pollMs = START_LIMITS.pollMs }) {
  const began = io.now();
  for (;;) {
    const pending = [];
    if (connection && await io.backendAnswers(connection).catch(() => false)) pending.push({ what: 'backend-answers', text: 'the backend still answers' });
    for (const pid of pids) if (!(await io.processEnded(pid).catch(() => false))) pending.push({ what: 'process', pid, text: `process ${pid} still exists` });
    if (io.userDataLocked && await io.userDataLocked(userData).catch(() => true)) pending.push({ what: 'user-data-lock', text: 'the user data folder is still locked' });
    if (pending.length === 0 || io.now() - began >= limitMs) return { pending, ms: io.now() - began };
    await io.sleep(pollMs);
  }
}
const compactPhases = (phases) => phases.filter((phase) => phase.durationMs !== null).map((phase) => ({ phase: phase.id, ms: Math.round(phase.durationMs), status: phase.status }));

/**
 * Runs the cycles. All input and output goes through `io` (see createRealIo for the real one); the result is data, nothing here exits or writes a lock. Every attempt that was started is CONCLUDED
 * through `io.conclude` (the launch gate's record of its end): the gate opens the incident of an attempt whose complete end was not confirmed, and returns its id.
 * @returns { outcome: { class, summary }, incident: null | { kind, classification, summary }, incidentId, refusals, leftRunning: [{ role, pid }], checks, cycles, observations, userDataFolders, attempts }
 */
export async function runCycles({ cycles, io, limits = START_LIMITS, report = () => {} }) {
  const checks = [];
  const cycleRecords = [];
  const observations = [];
  const userDataFolders = [];
  const attempts = [];
  let leftRunning = [];
  let leftHandle = null;
  let outcome = null;
  let incident = null;
  let incidentId = null;
  let refusals = [];
  const check = (name, ok, detail = '') => { checks.push({ name, ok: Boolean(ok), detail }); report(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`); return Boolean(ok); };
  const stop = (outcomeClass, summary, extra = {}) => {
    outcome = { class: outcomeClass, summary };
    incident = INCIDENT_KIND[outcomeClass] ? { kind: INCIDENT_KIND[outcomeClass], classification: outcomeClass, summary } : null;
    if (extra.leave) { leftRunning = extra.leave; leftHandle = extra.handle ?? null; }
    report(`OUTCOME  ${outcomeClass}  ${summary}`);
  };
  const confirmEnd = ({ userData, connection, pids }) => waitForEnd({ io, userData, connection, pids, limitMs: limits.endConfirmMs ?? 15_000, pollMs: limits.pollMs });

  /** One attempt. @returns null when nothing was started, else { handle, complete, details }: `complete` is this driver's own confirmation that everything the attempt started has ended. */
  async function oneCycle(cycle) {
    const userData = await io.makeUserData();
    userDataFolders.push(userData);
    const askedAt = io.now();
    let handle;
    try { handle = await io.launch(userData, cycle); } catch (error) {
      if (error && error.name === 'LaunchRefused') {
        refusals = error.refusals ?? [];
        check(`cycle ${cycle}: the launch gate allowed the start`, false, refusals.map((entry) => `[${entry.code}] ${entry.text}`).join(' | ').slice(0, 600));
        stop('LAUNCH_REFUSED', `cycle ${cycle}: the launch gate refused the start (${refusals.map((entry) => entry.code).join(', ')}); nothing was started`);
        return null;
      }
      check(`cycle ${cycle}: the application could be started`, false, String(error).slice(0, 200));
      stop('TEST_FAILED', `cycle ${cycle}: the application could not be started`);
      return null;
    }
    // The gate waits for the gap before it creates the process: the start is counted from the moment the gate made the call, and the call itself is timed on its own. A call that blocks is a
    // process-creation stall, and it is NOT the driver's own polling standing still (the clock of that starts after the call returns).
    const spawnedAt = handle.launchBeganAtMs ?? askedAt;
    const launchMs = handle.launchCallMs ?? (io.now() - askedAt);
    const details = { cycle, userData, launchCallMs: launchMs };
    const roles = (measured) => [{ role: 'application', pid: handle.pid }, ...(Number.isInteger(measured?.backendPid) ? [{ role: 'backend', pid: measured.backendPid }] : [])];
    const signalled = () => handle.securitySignal?.() === true;
    const stopOnSignal = (measured) => {
      check(`cycle ${cycle}: the application started and exposes its backend`, false, ANALYSIS_TIMEOUT_TEXT);
      stop('SECURITY_SANDBOX_SIGNAL', `cycle ${cycle}: ${ANALYSIS_TIMEOUT_TEXT}; nothing more is asked of the machine and the application is left as it is`, { leave: roles(measured), handle });
      return { handle, complete: false, details };
    };
    let measured = {};
    let probe = null;
    let evaluation = null;
    let snapshot = null;
    let lastPoll = io.now();
    if (signalled()) return stopOnSignal(measured);
    if (launchMs >= OBSERVE_ABOVE_MS) observations.push(`cycle ${cycle}: the launch call itself took ${seconds(launchMs)}; ${SLOW_PHASE_NOTE}`);
    if (launchMs >= limits.firstLineMs) {
      check(`cycle ${cycle}: the application started and exposes its backend`, false, `the launch call itself did not return for ${seconds(launchMs)}; process ${handle.pid}`);
      cycleRecords.push({ cycle, ready: false, timeout: { phase: 'launch', elapsedMs: launchMs, limitMs: limits.firstLineMs, classification: 'SUSPECTED_PROCESS_START_STALL', backendReady: false } });
      stop('SUSPECTED_PROCESS_START_STALL', `cycle ${cycle}: phase "launch": the call that creates the process took ${seconds(launchMs)} (limit ${seconds(limits.firstLineMs)}); the application is left running`, { leave: roles(measured), handle });
      return { handle, complete: false, details };
    }
    let ended = null;
    let stalled = false;
    let faultsNoted = false;

    for (;;) {
      await io.sleep(limits.pollMs);
      const nowMs = io.now();
      const loop = detectLoopStall(nowMs - lastPoll, { intervalMs: limits.pollMs, stallMs: limits.loopStallMs });
      lastPoll = nowMs;
      if (loop.observation) observations.push(`cycle ${cycle}: ${loop.observation}`);
      // The stop signal comes first: after it nothing more is read from, or asked of, the application.
      if (signalled()) return stopOnSignal(measured);
      if (loop.stall) { stalled = true; evaluation = null; break; }
      if (handle.exitCode() !== null) { ended = handle.exitCode(); break; }
      let text = null;
      try { text = await io.readStartupLog(userData); } catch { /* being written, or locked: the next poll reads it */ }
      const parsed = parseStartupLog(text);
      measured = { ...measured, ...parsed.measured };
      const milestones = { 'process-created': spawnedAt, ...parsed.milestones };
      if (probe === null && (milestones['window-create-start'] !== undefined || text === null)) {
        const found = await io.probe(handle).catch(() => null);
        if (found?.connection?.apiBase && await io.backendAnswers(found.connection).catch(() => false)) { probe = found; milestones.interactive = nowMs; }
      } else if (probe !== null) milestones.interactive = nowMs;
      evaluation = evaluateStartup({ milestones, nowMs, limits });
      if (!faultsNoted && parsed.faults.length > 0) { faultsNoted = true; observations.push(`cycle ${cycle}: the application logged ${[...new Set(parsed.faults.map((fault) => fault.p))].join(', ')}`); }
      if (evaluation.state === 'ready') break;
      // One look at the application's own debugging endpoint, ONLY for a phase after the application's own first steps (the window, the renderer, interaction). A suspected process-start stall may be a
      // system-level problem: there nothing more is asked of the machine (no endpoint request, no diagnostics), the application is simply left as it is.
      if (evaluation.state === 'timeout') { if (evaluation.timeout.classification === 'STARTUP_PHASE_TIMEOUT') snapshot = await io.snapshotTargets(handle).catch(() => null); break; }
    }
    details.backendPid = Number.isInteger(measured.backendPid) ? measured.backendPid : null;

    if (stalled) {
      check(`cycle ${cycle}: the application started and exposes its backend`, false, 'the QA driver itself was not running for a long time');
      stop('SUSPECTED_SYSTEM_STALL', `cycle ${cycle}: the QA driver's own polling stood still (limit ${seconds(limits.loopStallMs)} late); the application is left running`, { leave: roles(measured), handle });
      return { handle, complete: false, details };
    }
    if (ended !== null) {
      check(`cycle ${cycle}: the application started and exposes its backend`, false, `the process ended by itself (exit code ${ended}) before it was ready`);
      stop('TEST_FAILED', `cycle ${cycle}: the application ended by itself with exit code ${ended} before it was ready`);
      // Its main process is gone; whether what it had already started is gone too is confirmed the same way as after a close.
      const end = await confirmEnd({ userData, connection: null, pids: Number.isInteger(measured.backendPid) ? [measured.backendPid] : [] });
      details.pending = end.pending.map((entry) => entry.text);
      return { handle, complete: end.pending.length === 0, details };
    }
    if (evaluation.state === 'timeout') {
      const detail = `${describeTimeout(evaluation.timeout)}; process ${handle.pid}`;
      check(`cycle ${cycle}: the application started and exposes its backend`, false, detail);
      observations.push(...evaluation.observations.map((line) => `cycle ${cycle}: ${line}`));
      cycleRecords.push({ cycle, ready: false, timeout: evaluation.timeout, phases: compactPhases(evaluation.phases), targets: snapshot });
      stop(evaluation.timeout.classification, `cycle ${cycle}: ${describeTimeout(evaluation.timeout)}; the application is left running`, { leave: roles(measured), handle });
      return { handle, complete: false, details };
    }

    const readyMs = Math.round(evaluation.totalMs ?? 0);
    details.readyMs = readyMs;
    details.cdpPort = handle.cdpPort?.() ?? null;
    check(`cycle ${cycle}: the application started and exposes its backend`, true, `${readyMs} ms, process ${handle.pid}`);
    observations.push(...evaluation.observations.map((line) => `cycle ${cycle}: ${line}`));
    report(`INFO  cycle ${cycle} phases: ${compactPhases(evaluation.phases).map((entry) => `${entry.phase} ${seconds(entry.ms)}`).join('; ')}`);
    let functional = true;
    const key = await io.readKey(userData).catch(() => '');
    functional = check(`cycle ${cycle}: the installation key exists and is DPAPI-wrapped`, /electron-safeStorage/u.test(key) && !/"key"/u.test(key)) && functional;
    const capabilities = await io.capabilities(probe.connection).catch(() => ({}));
    functional = check(`cycle ${cycle}: a public build has no Internal QA`, capabilities.internalQa === false) && functional;

    // THE OBSERVATION. The application is not closed at its first sign of readiness: for a bounded time the driver looks at the page (is the whole interface drawn, does it answer) and at the
    // backend, and it waits until the first requests of the interface have finished. The stop signals keep their rank: the security product's log first, then the driver's own polling.
    if (io.uiState && (limits.dwellMs ?? 0) > 0) {
      const dwellBegan = io.now();
      const samples = [];
      let requests = requestFacts(null);
      let sessionLog = null;
      let signature = null;
      let lastChange = dwellBegan;
      let lastWake = dwellBegan;
      let endedDuring = null;
      let quiet = false;
      for (;;) {
        await io.sleep(limits.dwellPollMs);
        const lookAt = io.now();
        const loop = detectLoopStall(lookAt - lastWake, { intervalMs: limits.dwellPollMs, stallMs: limits.loopStallMs });
        if (loop.observation) observations.push(`cycle ${cycle}: ${loop.observation}`);
        if (signalled()) return stopOnSignal(measured);
        if (loop.stall) {
          check(`cycle ${cycle}: the application stayed open and its interface answered every look`, false, 'the QA driver itself was not running for a long time');
          stop('SUSPECTED_SYSTEM_STALL', `cycle ${cycle}: the QA driver's own polling stood still (limit ${seconds(limits.loopStallMs)} late) while it observed the started application; the application is left running`, { leave: roles(measured), handle });
          return { handle, complete: false, details };
        }
        if (handle.exitCode() !== null) { endedDuring = handle.exitCode(); break; }
        let ui = null;
        let uiError = null;
        try { ui = await io.uiState(probe); } catch (error) { uiError = String(error?.message ?? error).slice(0, 120); }
        const answerMs = io.now() - lookAt;
        const backendAskedAt = io.now();
        const backend = await io.backendAnswers(probe.connection).catch(() => false);
        const backendGaveUpAt = io.now();
        sessionLog = await io.readStartupLog(userData).catch(() => null);
        requests = requestFacts(sessionLog);
        samples.push({ atMs: lookAt - dwellBegan, answerMs, ui: ui && typeof ui === 'object' ? ui : null, uiError, backend, backendAskedAt, backendGaveUpAt });
        const next = `${ui?.apiRequests ?? '?'}/${requests.started}/${requests.done}`;
        if (next !== signature) { signature = next; lastChange = io.now(); }
        lastWake = io.now();
        const observed = lastWake - dwellBegan;
        quiet = requests.open.length === 0 && lastWake - lastChange >= limits.quietMs;
        if (observed >= limits.dwellMs && (quiet || observed >= (limits.dwellMaxMs ?? limits.dwellMs))) break;
      }
      const observedMs = io.now() - dwellBegan;
      details.observedMs = observedMs;
      details.looks = samples.length;
      details.lastLook = samples.at(-1)?.ui ?? null;
      details.requests = { started: requests.started, done: requests.done, open: requests.open };
      // An unanswered look at the backend is judged against the application's own record of the present session (judgeBackendLooks): only a recorded, bounded and finished preparation of the
      // world data, followed by an answered look, explains it. What was accepted that way is written down as an observation of the cycle.
      const spans = requestSpans(sessionLog, WORLD_PREPARE_ROUTE);
      for (const entry of describeUse({ samples, requests, quiet, observedMs, endedDuring, limits, spans })) {
        functional = check(`cycle ${cycle}: ${entry.name}`, entry.ok, entry.detail) && functional;
        if (entry.observation) observations.push(`cycle ${cycle}: ${entry.observation}`);
      }
    }

    const closeBegan = io.now();
    const asked = await io.askClose(probe.browserSocket).catch(() => false);
    const exit = await withTimeout(handle.exited, limits.closeMs);
    const closeMs = io.now() - closeBegan;
    const closed = exit !== TIMED_OUT;
    // The assertion stays strict: the request must have reached the application AND its process must have ended. A failed close check is a failed check of the cycle, whatever else follows.
    functional = check(`cycle ${cycle}: the application ended after a close request`, asked && closed, closed ? `${closeMs} ms${asked ? '' : '; the request was not confirmed as delivered'}` : `NOT ENDED within ${limits.closeMs} ms; process ${handle.pid} is left running`) && functional;
    if (!closed) {
      cycleRecords.push({ cycle, ready: true, readyMs, closeMs: null, blockedClose: true, phases: compactPhases(evaluation.phases) });
      stop('CLOSE_BLOCKED', `cycle ${cycle}: no end within ${seconds(limits.closeMs)} after a controlled close request; the application is left running`, { leave: roles(measured), handle });
      return { handle, complete: false, details };
    }
    details.closeMs = closeMs;

    // WHAT THE APPLICATION SAYS ABOUT ITS OWN END. Its main process is gone, so its log is complete. A backend that was ended by force, or any failure record, fails the cycle.
    const facts = shutdownFacts(await io.readStartupLog(userData).catch(() => null));
    const backendStop = describeBackendStop(facts);
    details.backendStop = facts.backendStop;
    details.processes = facts.processes;
    functional = check(`cycle ${cycle}: the backend stopped on request by itself with exit code 0 (not ended by force)`, backendStop.ok, backendStop.detail) && functional;
    functional = check(`cycle ${cycle}: the application recorded the beginning and the end of its own quit`, facts.quit.started && facts.quit.done, `APP_QUIT START ${facts.quit.started ? 'present' : 'MISSING'}, APP_QUIT DONE ${facts.quit.done ? 'present' : 'MISSING'}`) && functional;
    functional = check(`cycle ${cycle}: the application recorded no failure`, facts.failures.length === 0, facts.failures.length === 0 ? '' : [...new Set(facts.failures.map((entry) => `${entry.p}${entry.detail ? ` (${entry.detail})` : ''}`))].join(', ').slice(0, 300)) && functional;

    // THE COMPLETE END. The backend and every other process of the application are separate processes: their end is checked by their own ids (the ones the application logged), never by listing
    // processes. An unknown backend id cannot be confirmed, so it is not confirmed.
    const backendKnown = Number.isInteger(measured.backendPid);
    const pids = [...new Set([...(backendKnown ? [measured.backendPid] : []), ...facts.processes.map((entry) => entry.pid)])].filter((pid) => pid !== handle.pid);
    const end = await confirmEnd({ userData, connection: probe.connection, pids });
    const still = (what, pid) => end.pending.some((entry) => entry.what === what && (pid === undefined || entry.pid === pid));
    details.endConfirmMs = end.ms;
    details.pending = end.pending.map((entry) => entry.text);
    functional = check(`cycle ${cycle}: the backend no longer answers (no orphan)`, !still('backend-answers')) && functional;
    functional = check(`cycle ${cycle}: the backend process has ended`, backendKnown && !still('process', measured.backendPid), backendKnown ? `process ${measured.backendPid}` : 'the backend process id is not in the startup log') && functional;
    const others = end.pending.filter((entry) => entry.what !== 'backend-answers' && !(entry.what === 'process' && entry.pid === measured.backendPid));
    functional = check(`cycle ${cycle}: nothing else of the application is left (its other processes, the lock of its user data folder)`, others.length === 0, others.length === 0 ? `${pids.length} process id(s) checked` : others.map((entry) => entry.text).join(', ')) && functional;
    cycleRecords.push({ cycle, ready: true, readyMs, closeMs, blockedClose: false, endConfirmMs: end.ms, phases: compactPhases(evaluation.phases) });
    const complete = end.pending.length === 0 && backendKnown;
    if (!complete) {
      const why = end.pending.length > 0 ? end.pending.map((entry) => entry.text).join(', ') : 'the backend process id is not known, so its end cannot be confirmed';
      stop('ATTEMPT_NOT_CONCLUDED', `cycle ${cycle}: the application's main process ended, but the complete end was not confirmed within ${seconds(limits.endConfirmMs ?? 15_000)}: ${why}. Nothing was ended by this driver.`, { leave: end.pending.filter((entry) => entry.what === 'process').map((entry) => ({ role: entry.pid === measured.backendPid ? 'backend' : 'application process', pid: entry.pid })) });
    } else if (!functional) stop('TEST_FAILED', `cycle ${cycle}: a check failed in an application that started and ended completely`);
    return { handle, complete, details };
  }

  for (let cycle = 1; cycle <= cycles && outcome === null; cycle += 1) {
    const attempt = await oneCycle(cycle);
    if (!attempt) break;
    attempts.push({ id: attempt.handle.id ?? null, pid: attempt.handle.pid, complete: attempt.complete });
    if (!io.conclude) continue;
    // The end of the attempt goes on record whatever happened. The gate can only make the answer stricter (the security product's log), and it opens the incident of an attempt that is not complete.
    let verdict;
    try {
      verdict = await io.conclude(attempt.handle, { complete: attempt.complete, outcome: outcome?.class ?? 'PASSED', summary: outcome?.summary ?? `cycle ${cycle}: every check passed`, details: attempt.details, incident: attempt.complete ? null : incident, leftRunning });
    } catch (error) {
      verdict = { complete: false, reasons: [`the end of the attempt could not be recorded: ${String(error).slice(0, 200)}`], incidentId: null, custody: false };
    }
    attempts[attempts.length - 1].complete = verdict.complete === true;
    if (verdict.incidentId) incidentId = verdict.incidentId;
    const before = outcome ? ` (the cycle itself: ${outcome.class})` : '';
    if (verdict.custody && outcome?.class !== 'SECURITY_SANDBOX_SIGNAL') {
      check(`cycle ${cycle}: the security product's log has no stop signal for this start`, false, ANALYSIS_TIMEOUT_TEXT);
      stop('SECURITY_SANDBOX_SIGNAL', `cycle ${cycle}: ${ANALYSIS_TIMEOUT_TEXT}${before}; nothing else is started`);
    } else if (verdict.complete !== true && incident === null) {
      check(`cycle ${cycle}: the complete end of the attempt was confirmed`, false, (verdict.reasons ?? []).join('; ').slice(0, 300));
      stop('ATTEMPT_NOT_CONCLUDED', `cycle ${cycle}: ${(verdict.reasons ?? []).join('; ') || 'the complete end of the attempt was not confirmed'}${before}`);
    }
  }
  // PASSED is claimed only when no check failed: the outcome and the failed-check count can never disagree.
  const failedChecks = checks.filter((entry) => !entry.ok).length;
  if (outcome === null && failedChecks > 0) stop('TEST_FAILED', `${failedChecks} check(s) failed`);
  if (outcome === null) { outcome = { class: 'PASSED', summary: `${cycles} cycle(s): every check passed` }; report(`OUTCOME  PASSED  ${outcome.summary}`); }
  return { outcome, incident, incidentId, refusals, leftRunning, leftHandle, checks, cycles: cycleRecords, observations, userDataFolders, attempts };
}

/** A process the driver LEAVES: its handle must not keep the driver alive. Everything else (timers, sockets) is already released by the code above. */
export function leaveRunning(handle) {
  handle.unref();
}

const cdpEvaluate = (wsUrl, expression) => new Promise((resolve, reject) => {
  const socket = new WebSocket(wsUrl);
  const timer = setTimeout(() => { socket.close(); reject(new Error('CDP timeout')); }, 15_000);
  socket.onopen = () => socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
  socket.onmessage = (event) => { const message = JSON.parse(event.data); if (message.id === 1) { clearTimeout(timer); socket.close(); resolve(message.result?.result?.value); } };
  socket.onerror = () => { clearTimeout(timer); reject(new Error('CDP error')); };
  socket.onclose = () => clearTimeout(timer);
});
/**
 * Asks the browser to close (CDP Browser.close, the path of closing the window). True when the request was SENT: a browser that quits resets the connection, so an error AFTER the request went out is
 * how a delivered close looks (it was seen with a real application); an error before it is a failure. Whether the application really ended is judged by its process, never by this socket.
 */
export const cdpClose = (wsUrl, Socket = WebSocket) => new Promise((resolve) => {
  const socket = new Socket(wsUrl);
  let sent = false;
  const timer = setTimeout(() => { socket.close(); resolve(false); }, 10_000);
  socket.onopen = () => { socket.send(JSON.stringify({ id: 1, method: 'Browser.close' })); sent = true; };
  socket.onmessage = () => { clearTimeout(timer); resolve(true); };
  socket.onclose = () => { clearTimeout(timer); resolve(sent); };
  socket.onerror = () => { clearTimeout(timer); resolve(sent); };
});

/** Signal 0 only asks whether the id still exists (no process table is listed, nothing is ended); a process that is not ours (EPERM) still exists. */
export const processEnded = async (pid) => { try { process.kill(pid, 0); return false; } catch (error) { return error.code === 'ESRCH'; } };

/**
 * The real input and output: the launch gate for the start, then the application's own startup.log, its own CDP endpoint and its own backend. It never lists or searches processes.
 * `gate` is the launch gate (productionLaunchGate() in the tools); `incidentDetails` returns what the tool knows about the run (its id, where its material is) for the incident of an attempt.
 */
export function createRealIo({ gate, tool, executable, userDataRoot, logFolder = null, experiment = null, purpose = null, args = [], incidentDetails = () => ({}) }) {
  if (!gate || typeof gate.launch !== 'function') throw new Error('the real input and output needs the launch gate: no QA tool starts the application by itself');
  const ports = new Map();
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  /** The debugging port the application was given (the gate asks for a dynamic one); null while Chromium has not written it yet. */
  const portOf = (handle) => { if (!ports.has(handle)) { const port = handle.cdpPort(); if (port !== null) ports.set(handle, port); } return ports.get(handle) ?? null; };
  // ONE SESSION ONLY. A user data folder can hold the start-up log of earlier starts (a copied profile, a folder started twice): their lines carry other process ids and other times. Every
  // reader below gets only the lines written since the present start of that folder was begun: the gate's own record of it, and the moment this object made the start.
  const begun = new Map();
  const key = (userData) => path.resolve(userData).toLowerCase();
  const sessionStart = (userData) => {
    const times = [begun.get(key(userData)), typeof gate.sessionStartMs === 'function' ? gate.sessionStartMs(userData) : null].filter(Number.isFinite);
    return times.length > 0 ? Math.max(...times) : null;
  };
  return {
    sleep,
    now: () => Date.now(),
    makeUserData: () => mkdtemp(path.join(userDataRoot, 'ds1tr-cycle-')),
    launch: async (userData) => {
      const handle = await gate.launch({ tool, executable, userData, experiment, purpose, logFolder, ...(args.length > 0 ? { args } : {}) });
      begun.set(key(userData), handle.launchBeganAtMs ?? Date.now());
      return handle;
    },
    conclude: (handle, verdict) => gate.conclude(handle, { ...verdict, incident: verdict.incident ? { ...verdict.incident, ...incidentDetails() } : null }),
    /** The start-up log of the PRESENT session of this folder (null when there is no log yet, or when no start of the folder is on record: lines of an unknown session are never analysed). */
    readStartupLog: async (userData) => {
      const text = await readFile(path.join(userData, 'logs', 'startup.log'), 'utf8').catch(() => null);
      const since = sessionStart(userData);
      return text === null || since === null ? null : linesSince(text, since);
    },
    async probe(handle) {
      const port = portOf(handle);
      if (port === null) return null;
      const targets = await (await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(2_000) })).json();
      const page = targets.find((entry) => entry.type === 'page' && entry.webSocketDebuggerUrl);
      if (!page) return null;
      const connection = await cdpEvaluate(page.webSocketDebuggerUrl, 'window.desktop && window.desktop.connection()');
      if (!connection?.apiBase) return null;
      const browserSocket = (await (await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(2_000) })).json()).webSocketDebuggerUrl;
      return { connection, browserSocket, pageSocket: page.webSocketDebuggerUrl };
    },
    // One look at the page through the application's own debugging endpoint: is the document loaded, are the shell, the main view and the controls drawn, is a startup error shown, how many
    // requests to the backend has the page finished. The answer comes back after one turn of the page's own event loop, so a page that stands still does not answer.
    uiState: (probe) => cdpEvaluate(probe.pageSocket, `(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); const main = document.querySelector('#main'); return { readyState: document.readyState, visibility: document.visibilityState, shell: Boolean(document.querySelector('.app-shell')), main: Boolean(main), mainChildren: main ? main.children.length : 0, buttons: document.querySelectorAll('button').length, textLength: (document.body && document.body.innerText || '').length, startupError: Boolean(document.querySelector('#main > .notice.error')), apiRequests: performance.getEntriesByType('resource').filter((entry) => entry.name.startsWith(${JSON.stringify(probe.connection.apiBase)})).length }; })()`),
    backendAnswers: async (connection) => { try { return (await fetch(`${connection.apiBase}/capabilities`, { headers: { 'X-DS1TR-Token': connection.token }, signal: AbortSignal.timeout(2_000) })).ok; } catch { return false; } },
    capabilities: async (connection) => (await fetch(`${connection.apiBase}/capabilities`, { headers: { 'X-DS1TR-Token': connection.token }, signal: AbortSignal.timeout(5_000) })).json(),
    askClose: cdpClose,
    processEnded,
    // Chromium holds this file in the user data folder for as long as an application uses the folder.
    userDataLocked: async (userData) => existsSync(path.join(userData, 'lockfile')),
    readKey: (userData) => readFile(path.join(userData, 'keys', 'installation-key.json'), 'utf8').catch(() => ''),
    // One look at the application's OWN debugging endpoint at the moment of a timeout: which targets exist (type and title only). Not a process listing.
    async snapshotTargets(handle) {
      const port = portOf(handle);
      if (port === null) return null;
      const targets = await (await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(2_000) })).json();
      return targets.map((entry) => ({ type: entry.type, title: String(entry.title ?? '').slice(0, 80) }));
    },
  };
}
