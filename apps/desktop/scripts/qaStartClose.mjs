// The start / close cycle logic of startCloseCycles.mjs (docs/RELEASE_GATE.md, stage 2), separated from the real process and network so it can be tested on mocks and on tiny synthetic processes.
// Build-time QA tooling only: nothing here ships in the application.
//
// Every run ends in exactly ONE outcome class, so that "the test is wrong", "the application is wrong", "the start is slow" and "something on the machine stood still" are never one message:
//
//   PASSED                         every cycle started, passed its functional checks, closed in control, left no backend behind
//   TEST_FAILED                    a functional check of a started, responsive application failed, or the application ended by itself before it was ready; nothing is left running
//   STARTUP_PHASE_TIMEOUT          a phase after the application's own first steps (backend ready, window, renderer, interaction) did not finish in its limit; the application is LEFT RUNNING for inspection
//   SUSPECTED_PROCESS_START_STALL  a phase that ends in the application's own code (first line, backend spawn) did not finish in its limit; LEFT RUNNING for inspection; a STOP
//   CLOSE_BLOCKED                  the application did not end after a controlled close request; LEFT RUNNING for inspection; a STOP
//   SUSPECTED_SYSTEM_STALL         the driver's own polling stood still far longer than its interval; a STOP
//
// A confirmed system freeze is never a class of this tool: only a crash analysis can confirm one (the persistent STOP lock has a kind for it, set by the owner's registration).
//
// WHAT "LEFT RUNNING" MEANS. The application is started DETACHED (not in the job object that Node puts its ordinary children in; a child in that job is killed when this driver exits, and then nothing could be left
// for inspection). The driver writes its result, releases its own handles and ends by itself; the application keeps running; its process ids are recorded; nothing here kills it, and nothing scans the process
// table for it (a hung enumeration is exactly the symptom of the historical Windows deadlock). A controlled close is still asked of the application by its own CDP endpoint.
import { spawn } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import path from 'node:path';
import { OBSERVE_ABOVE_MS, SLOW_PHASE_NOTE, START_LIMITS, describeTimeout, detectLoopStall, evaluateStartup, parseStartupLog } from './qaStartup.mjs';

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
};
const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`;
const compactPhases = (phases) => phases.filter((phase) => phase.durationMs !== null).map((phase) => ({ phase: phase.id, ms: Math.round(phase.durationMs), status: phase.status }));

/**
 * Runs the cycles. All input and output goes through `io` (see createRealIo for the real one); the result is data, nothing here exits, writes a lock or opens an incident.
 * @returns { outcome: { class, summary }, incident: null | { kind, classification, summary }, leftRunning: [{ role, pid }], checks, cycles, observations, userDataFolders }
 */
export async function runCycles({ cycles, io, limits = START_LIMITS, report = () => {} }) {
  const checks = [];
  const cycleRecords = [];
  const observations = [];
  const userDataFolders = [];
  let leftRunning = [];
  let leftHandle = null;
  let outcome = null;
  let incident = null;
  const check = (name, ok, detail = '') => { checks.push({ name, ok: Boolean(ok), detail }); report(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`); return Boolean(ok); };
  const stop = (outcomeClass, summary, extra = {}) => {
    outcome = { class: outcomeClass, summary };
    if (INCIDENT_KIND[outcomeClass]) incident = { kind: INCIDENT_KIND[outcomeClass], classification: outcomeClass, summary };
    if (extra.leave) { leftRunning = extra.leave; leftHandle = extra.handle ?? null; }
    report(`OUTCOME  ${outcomeClass}  ${summary}`);
  };

  for (let cycle = 1; cycle <= cycles && outcome === null; cycle += 1) {
    const userData = await io.makeUserData();
    userDataFolders.push(userData);
    const spawnedAt = io.now();
    let handle;
    try { handle = io.launch(userData); } catch (error) {
      check(`cycle ${cycle}: the application could be started`, false, String(error).slice(0, 200));
      stop('TEST_FAILED', `cycle ${cycle}: the application could not be started`);
      break;
    }
    const roles = (measured) => [{ role: 'application', pid: handle.pid }, ...(Number.isInteger(measured?.backendPid) ? [{ role: 'backend', pid: measured.backendPid }] : [])];
    // The launch call itself is timed on its own: a spawn() that blocks is a process-creation stall, and it is NOT the driver's own polling standing still (the clock of that starts after the call returns).
    const launchMs = io.now() - spawnedAt;
    let measured = {};
    let probe = null;
    let evaluation = null;
    let snapshot = null;
    let lastPoll = io.now();
    if (launchMs >= OBSERVE_ABOVE_MS) observations.push(`cycle ${cycle}: the launch call itself took ${seconds(launchMs)}; ${SLOW_PHASE_NOTE}`);
    if (launchMs >= limits.firstLineMs) {
      check(`cycle ${cycle}: the application started and exposes its backend`, false, `the launch call itself did not return for ${seconds(launchMs)}; process ${handle.pid}`);
      cycleRecords.push({ cycle, ready: false, timeout: { phase: 'launch', elapsedMs: launchMs, limitMs: limits.firstLineMs, classification: 'SUSPECTED_PROCESS_START_STALL', backendReady: false } });
      stop('SUSPECTED_PROCESS_START_STALL', `cycle ${cycle}: phase "launch": the call that creates the process took ${seconds(launchMs)} (limit ${seconds(limits.firstLineMs)}); the application is left running`, { leave: roles(measured), handle });
      break;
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

    if (stalled) {
      check(`cycle ${cycle}: the application started and exposes its backend`, false, 'the QA driver itself was not running for a long time');
      stop('SUSPECTED_SYSTEM_STALL', `cycle ${cycle}: the QA driver's own polling stood still (limit ${seconds(limits.loopStallMs)} late); the application is left running`, { leave: roles(measured), handle });
      break;
    }
    if (ended !== null) {
      check(`cycle ${cycle}: the application started and exposes its backend`, false, `the process ended by itself (exit code ${ended}) before it was ready`);
      stop('TEST_FAILED', `cycle ${cycle}: the application ended by itself with exit code ${ended} before it was ready`);
      break;
    }
    if (evaluation.state === 'timeout') {
      const detail = `${describeTimeout(evaluation.timeout)}; process ${handle.pid}`;
      check(`cycle ${cycle}: the application started and exposes its backend`, false, detail);
      observations.push(...evaluation.observations.map((line) => `cycle ${cycle}: ${line}`));
      cycleRecords.push({ cycle, ready: false, timeout: evaluation.timeout, phases: compactPhases(evaluation.phases), targets: snapshot });
      stop(evaluation.timeout.classification, `cycle ${cycle}: ${describeTimeout(evaluation.timeout)}; the application is left running`, { leave: roles(measured), handle });
      break;
    }

    const readyMs = Math.round(evaluation.totalMs ?? 0);
    check(`cycle ${cycle}: the application started and exposes its backend`, true, `${readyMs} ms, process ${handle.pid}`);
    observations.push(...evaluation.observations.map((line) => `cycle ${cycle}: ${line}`));
    report(`INFO  cycle ${cycle} phases: ${compactPhases(evaluation.phases).map((entry) => `${entry.phase} ${seconds(entry.ms)}`).join('; ')}`);
    let functional = true;
    const key = await io.readKey(userData).catch(() => '');
    functional = check(`cycle ${cycle}: the installation key exists and is DPAPI-wrapped`, /electron-safeStorage/u.test(key) && !/"key"/u.test(key)) && functional;
    const capabilities = await io.capabilities(probe.connection).catch(() => ({}));
    functional = check(`cycle ${cycle}: a public build has no Internal QA`, capabilities.internalQa === false) && functional;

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
      break;
    }
    await io.sleep(1_000);
    const orphan = await io.backendAnswers(probe.connection).catch(() => false);
    functional = check(`cycle ${cycle}: the backend no longer answers (no orphan)`, !orphan) && functional;
    // The backend is a separate process: its end is checked by its own id (from the application's startup log), never by listing processes. An unknown id cannot be confirmed, so it is a failed check.
    const backendEnded = Number.isInteger(measured.backendPid) ? await io.processEnded(measured.backendPid).catch(() => false) : false;
    functional = check(`cycle ${cycle}: the backend process has ended`, backendEnded, Number.isInteger(measured.backendPid) ? `process ${measured.backendPid}` : 'the backend process id is not in the startup log') && functional;
    cycleRecords.push({ cycle, ready: true, readyMs, closeMs, blockedClose: false, phases: compactPhases(evaluation.phases) });
    if (!functional) { stop('TEST_FAILED', `cycle ${cycle}: a functional check failed in an application that started and closed in control`); break; }
  }
  // PASSED is claimed only when no check failed: the outcome and the failed-check count can never disagree.
  const failedChecks = checks.filter((entry) => !entry.ok).length;
  if (outcome === null && failedChecks > 0) stop('TEST_FAILED', `${failedChecks} check(s) failed`);
  if (outcome === null) { outcome = { class: 'PASSED', summary: `${cycles} cycle(s): every check passed` }; report(`OUTCOME  PASSED  ${outcome.summary}`); }
  return { outcome, incident, leftRunning, leftHandle, checks, cycles: cycleRecords, observations, userDataFolders };
}

/** A process the driver LEAVES: its handle must not keep the driver alive. Everything else (timers, sockets) is already released by the code above. */
export function leaveRunning(handle) {
  handle.unref();
}

/** Starts a program DETACHED (see the header). Not unref'd here: the driver still waits for it; it is unref'd only when it is left running. */
export function launchDetached(command, args = []) {
  const child = spawn(command, args, { stdio: 'ignore', detached: true, windowsHide: false });
  const exited = new Promise((resolve) => { child.once('exit', (code, signal) => resolve({ code, signal })); child.once('error', (error) => resolve({ error: String(error) })); });
  return { pid: child.pid, exited, exitCode: () => child.exitCode, unref: () => child.unref() };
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

/** The real input and output: the application's own startup.log, its own CDP endpoint and its own backend. It never lists or searches processes. */
export function createRealIo({ executable, userDataRoot }) {
  const ports = new Map();
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  return {
    sleep,
    now: () => Date.now(),
    makeUserData: () => mkdtemp(path.join(userDataRoot, 'ds1tr-cycle-')),
    launch(userData) {
      const debugPort = 9333 + Math.floor(Math.random() * 400);
      const handle = launchDetached(executable, [`--user-data-dir=${userData}`, `--remote-debugging-port=${debugPort}`]);
      ports.set(handle, debugPort);
      return handle;
    },
    readStartupLog: (userData) => readFile(path.join(userData, 'logs', 'startup.log'), 'utf8').catch(() => null),
    async probe(handle) {
      const port = ports.get(handle);
      const targets = await (await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(2_000) })).json();
      const page = targets.find((entry) => entry.type === 'page' && entry.webSocketDebuggerUrl);
      if (!page) return null;
      const connection = await cdpEvaluate(page.webSocketDebuggerUrl, 'window.desktop && window.desktop.connection()');
      if (!connection?.apiBase) return null;
      const browserSocket = (await (await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(2_000) })).json()).webSocketDebuggerUrl;
      return { connection, browserSocket };
    },
    backendAnswers: async (connection) => { try { return (await fetch(`${connection.apiBase}/capabilities`, { headers: { 'X-DS1TR-Token': connection.token }, signal: AbortSignal.timeout(2_000) })).ok; } catch { return false; } },
    capabilities: async (connection) => (await fetch(`${connection.apiBase}/capabilities`, { headers: { 'X-DS1TR-Token': connection.token }, signal: AbortSignal.timeout(5_000) })).json(),
    askClose: cdpClose,
    // Signal 0 only asks whether the id still exists (no process table is listed); a process that is not ours (EPERM) still exists.
    processEnded: async (pid) => { try { process.kill(pid, 0); return false; } catch (error) { return error.code === 'ESRCH'; } },
    readKey: (userData) => readFile(path.join(userData, 'keys', 'installation-key.json'), 'utf8').catch(() => ''),
    // One look at the application's OWN debugging endpoint at the moment of a timeout: which targets exist (type and title only). Not a process listing.
    async snapshotTargets(handle) {
      const port = ports.get(handle);
      const targets = await (await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(2_000) })).json();
      return targets.map((entry) => ({ type: entry.type, title: String(entry.title ?? '').slice(0, 80) }));
    },
  };
}
