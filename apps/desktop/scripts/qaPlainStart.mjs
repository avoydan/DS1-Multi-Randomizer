// The logic of ONE PLAIN START of the application: the start a person makes (docs/RELEASE_GATE.md, "The plain start"). Build-time QA tooling only: nothing here ships in the application.
//
// The executable is started once, through the launch gate (qaLaunchGate.mjs, `plain: true`), with NO argument: no user data folder, no debugging port, no Chromium log. The application therefore
// uses its default user data folder, the one an installation of a person uses. The driver has NO channel to the application and asks nothing of it. It reads, as text, what the application itself
// writes to its start-up log (the lines of this start only), and the person at the machine uses the application and closes it the way a person does. After the main process has ended, the driver
// reads what the application logged about its own end and confirms, by their own ids, that its processes are gone. Nothing is killed, listed, retried or asked to close.
//
// The outcome classes are the ones of qaStartClose.mjs. What differs from a start/close cycle:
//   * "ready" is the application's own word (its RENDERER_READY and STARTUP_COMPLETE lines), not an answer of the page or of the backend to this driver;
//   * the functional checks of a cycle that need a channel (the interface answers, the backend's capabilities, the installation key of a throw-away profile) are NOT made here;
//   * the application stays open until the person closes it; one that is still open after the use limit is LEFT RUNNING and the attempt is not concluded (ATTEMPT_NOT_CONCLUDED).
import { ANALYSIS_TIMEOUT_TEXT } from './qaSecurityLog.mjs';
import { waitForEnd } from './qaStartClose.mjs';
import { OBSERVE_ABOVE_MS, SLOW_PHASE_NOTE, START_LIMITS, describeBackendStop, describeTimeout, detectLoopStall, evaluateStartup, parseStartupLog, shutdownFacts } from './qaStartup.mjs';

/** The folder name of the application's default user data (the `name` of the packaged package.json, apps/desktop/scripts/package-win.mjs): `%APPDATA%\<this>`. */
export const DEFAULT_USER_DATA_NAME = 'ds1-triple-randomizer-desktop';
/** How long the person may use the application before closing it. A limit of the tool: the driver must end by itself. */
export const PLAIN_USE_MAX_MS = 30 * 60_000;

const INCIDENT_KIND = {
  SUSPECTED_PROCESS_START_STALL: 'suspected-process-start-stall',
  STARTUP_PHASE_TIMEOUT: 'startup-phase-timeout',
  SUSPECTED_SYSTEM_STALL: 'suspected-system-stall',
  SECURITY_SANDBOX_SIGNAL: 'security-sandbox-signal',
  ATTEMPT_NOT_CONCLUDED: 'attempt-not-concluded',
};
const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`;

/**
 * The lines of a start-up log that were written at or after `sinceMs`. The default user data folder is used by every start of the installation, so its log holds earlier starts too; the launch
 * gate guarantees that the previous one ended at least 90 seconds before this one began. Lines that do not parse or carry no time are dropped.
 */
export function linesSince(text, sinceMs) {
  return String(text ?? '').split(/\r?\n/u).filter((line) => {
    if (!line.trim()) return false;
    try { const at = Date.parse(JSON.parse(line).t); return Number.isFinite(at) && at >= sinceMs; } catch { return false; }
  }).join('\n');
}

/**
 * Is this executable a file of the build of the present commit? `manifest` is the release manifest the packaging wrote (release-manifest.json), `head` the commit that is checked out.
 * An installed or unpacked application is its main executable; a Portable build is the Portable artifact. @returns problems (empty when it is)
 */
export function candidateProblems({ manifest, head, clean, executableName, executableSha256 }) {
  const problems = [];
  const commit = manifest?.provenance?.gitCommit;
  if (typeof commit !== 'string' || !/^[0-9a-f]{40}$/u.test(commit)) problems.push('the release manifest names no commit');
  else if (commit !== head) problems.push(`the release manifest is of commit ${commit.slice(0, 7)}, the repository is at ${String(head).slice(0, 7)}`);
  if (manifest?.provenance?.workingTreeClean !== true) problems.push('the build was not made from a clean working tree');
  if (clean !== true) problems.push('the working tree has uncommitted changes');
  const known = [
    ...(manifest?.executables ?? []).filter((entry) => !String(entry.path).includes('/')).map((entry) => ({ what: `the main executable (${entry.path})`, sha256: entry.sha256 })),
    ...(manifest?.artifacts ?? []).filter((entry) => entry.kind === 'portable').map((entry) => ({ what: `the Portable build (${entry.file})`, sha256: entry.sha256 })),
  ];
  const match = known.find((entry) => entry.sha256 === executableSha256);
  if (!match) problems.push(`${executableName} (SHA-256 ${String(executableSha256).slice(0, 16)}...) is neither the main executable nor the Portable build of that manifest`);
  return { problems, matched: match?.what ?? null };
}

/**
 * Runs the one start. All input and output goes through `io`:
 *   now(), sleep(ms), launch() -> the gate's handle, conclude(handle, verdict) -> the gate's verdict, readStartupLog() -> text | null, processEnded(pid), userDataLocked()
 * @returns { outcome: { class, summary }, incident, incidentId, refusals, leftRunning, leftHandle, checks, observations, phases, attempt, details }
 */
export async function runPlainStart({ io, limits = START_LIMITS, useMaxMs = PLAIN_USE_MAX_MS, report = () => {} }) {
  const checks = [];
  const observations = [];
  let outcome = null;
  let incident = null;
  let incidentId = null;
  let refusals = [];
  let leftRunning = [];
  let leftHandle = null;
  let phases = [];
  const check = (name, ok, detail = '') => { checks.push({ name, ok: Boolean(ok), detail }); report(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`); return Boolean(ok); };
  const stop = (outcomeClass, summary, extra = {}) => {
    outcome = { class: outcomeClass, summary };
    incident = INCIDENT_KIND[outcomeClass] ? { kind: INCIDENT_KIND[outcomeClass], classification: outcomeClass, summary } : null;
    if (extra.leave) { leftRunning = extra.leave; leftHandle = extra.handle ?? null; }
    report(`OUTCOME  ${outcomeClass}  ${summary}`);
  };
  const result = (attempt = null, details = {}) => ({ outcome, incident, incidentId, refusals, leftRunning, leftHandle, checks, observations, phases, attempt, details });

  let handle;
  try { handle = await io.launch(); } catch (error) {
    if (error && error.name === 'LaunchRefused') {
      refusals = error.refusals ?? [];
      check('the launch gate allowed the start', false, refusals.map((entry) => `[${entry.code}] ${entry.text}`).join(' | ').slice(0, 600));
      stop('LAUNCH_REFUSED', `the launch gate refused the start (${refusals.map((entry) => entry.code).join(', ')}); nothing was started`);
      return result();
    }
    check('the application could be started', false, String(error).slice(0, 200));
    stop('TEST_FAILED', 'the application could not be started');
    return result();
  }
  const spawnedAt = handle.launchBeganAtMs ?? io.now();
  const launchMs = handle.launchCallMs ?? 0;
  const details = { plain: true, launchCallMs: launchMs };
  let measured = {};
  const roles = () => [{ role: 'application', pid: handle.pid }, ...(Number.isInteger(measured.backendPid) ? [{ role: 'backend', pid: measured.backendPid }] : [])];
  const signalled = () => handle.securitySignal?.() === true;
  const thisStart = async () => linesSince(await io.readStartupLog().catch(() => null), spawnedAt);

  /** @returns true when this driver confirmed that everything the attempt started has ended */
  async function follow() {
    const stopOnSignal = () => {
      check('the security product reported the end of every analysis of this start', false, ANALYSIS_TIMEOUT_TEXT);
      stop('SECURITY_SANDBOX_SIGNAL', `${ANALYSIS_TIMEOUT_TEXT}; nothing more is asked of the machine and the application is left as it is`, { leave: roles(), handle });
      return false;
    };
    const stalled = (where) => {
      check('the QA driver kept running', false, 'the QA driver itself was not running for a long time');
      stop('SUSPECTED_SYSTEM_STALL', `the QA driver's own polling stood still (limit ${seconds(limits.loopStallMs)} late) ${where}; the application is left running`, { leave: roles(), handle });
      return false;
    };
    if (signalled()) return stopOnSignal();
    if (launchMs >= OBSERVE_ABOVE_MS) observations.push(`the launch call itself took ${seconds(launchMs)}; ${SLOW_PHASE_NOTE}`);
    if (launchMs >= limits.firstLineMs) {
      check('the application started', false, `the launch call itself did not return for ${seconds(launchMs)}; process ${handle.pid}`);
      stop('SUSPECTED_PROCESS_START_STALL', `phase "launch": the call that creates the process took ${seconds(launchMs)} (limit ${seconds(limits.firstLineMs)}); the application is left running`, { leave: roles(), handle });
      return false;
    }

    // THE START, read from the application's own log. Nothing is asked of the application.
    let evaluation = null;
    let lastPoll = io.now();
    let faultsNoted = false;
    for (;;) {
      await io.sleep(limits.pollMs);
      const nowMs = io.now();
      const loop = detectLoopStall(nowMs - lastPoll, { intervalMs: limits.pollMs, stallMs: limits.loopStallMs });
      lastPoll = nowMs;
      if (loop.observation) observations.push(loop.observation);
      if (signalled()) return stopOnSignal();
      if (loop.stall) return stalled('while the application was starting');
      if (handle.exitCode() !== null) {
        const code = handle.exitCode();
        check('the application started', false, `the process ended by itself (exit code ${code}) before it was ready`);
        stop('TEST_FAILED', `the application ended by itself with exit code ${code} before it was ready`);
        const end = await waitForEnd({ io, userData: null, pids: Number.isInteger(measured.backendPid) ? [measured.backendPid] : [], limitMs: limits.endConfirmMs, pollMs: limits.pollMs });
        details.pending = end.pending.map((entry) => entry.text);
        return end.pending.length === 0;
      }
      const parsed = parseStartupLog(await thisStart());
      measured = { ...measured, ...parsed.measured };
      const milestones = { 'process-created': spawnedAt, ...parsed.milestones };
      // "Ready" is the application's own word: its window finished loading and it wrote that its start is complete.
      if (milestones['renderer-ready'] !== undefined && milestones['startup-complete'] !== undefined) milestones.interactive = Math.max(milestones['renderer-ready'], milestones['startup-complete']);
      evaluation = evaluateStartup({ milestones, nowMs, limits });
      if (!faultsNoted && parsed.faults.length > 0) { faultsNoted = true; observations.push(`the application logged ${[...new Set(parsed.faults.map((fault) => fault.p))].join(', ')}`); }
      if (evaluation.state !== 'waiting') break;
    }
    phases = evaluation.phases.filter((phase) => phase.durationMs !== null).map((phase) => ({ phase: phase.id, ms: Math.round(phase.durationMs), status: phase.status }));
    details.backendPid = Number.isInteger(measured.backendPid) ? measured.backendPid : null;
    observations.push(...evaluation.observations);
    if (evaluation.state === 'timeout') {
      check('the application started', false, `${describeTimeout(evaluation.timeout)}; process ${handle.pid}`);
      stop(evaluation.timeout.classification, `${describeTimeout(evaluation.timeout)}; the application is left running`, { leave: roles(), handle });
      return false;
    }
    details.readyMs = Math.round(evaluation.totalMs ?? 0);
    check('the application started and wrote that its start is complete', true, `${details.readyMs} ms, process ${handle.pid}`);
    report(`INFO  phases: ${phases.map((entry) => `${entry.phase} ${seconds(entry.ms)}`).join('; ')}`);
    report(`INFO  The application is open. Use it as you normally would, then close it yourself (the window's close button; "Quit" in the tray menu if it stays in the tray). This tool closes nothing; it waits at most ${Math.round(useMaxMs / 60_000)} minutes.`);

    // THE USE. The person uses the application; the driver only waits for the main process to end.
    const useBegan = io.now();
    lastPoll = useBegan;
    for (;;) {
      await io.sleep(limits.pollMs);
      const nowMs = io.now();
      const loop = detectLoopStall(nowMs - lastPoll, { intervalMs: limits.pollMs, stallMs: limits.loopStallMs });
      lastPoll = nowMs;
      if (loop.observation) observations.push(loop.observation);
      if (signalled()) return stopOnSignal();
      if (loop.stall) return stalled('while the application was in use');
      if (handle.exitCode() !== null) break;
      if (nowMs - useBegan >= useMaxMs) {
        check('the application was closed by the person', false, `still open after ${Math.round(useMaxMs / 60_000)} minutes; process ${handle.pid}`);
        stop('ATTEMPT_NOT_CONCLUDED', `the application was not closed within ${Math.round(useMaxMs / 60_000)} minutes; it is left running and the attempt has no end`, { leave: roles(), handle });
        return false;
      }
    }
    details.usedMs = io.now() - useBegan;
    details.exitCode = handle.exitCode();

    // WHAT THE APPLICATION SAYS ABOUT ITS OWN END, and the complete end of its processes by their own ids.
    let functional = check('the application ended with exit code 0', details.exitCode === 0, `exit code ${details.exitCode} after ${seconds(details.usedMs)} of use`);
    const text = await thisStart();
    const facts = shutdownFacts(text);
    const backendStop = describeBackendStop(facts);
    details.backendStop = facts.backendStop;
    details.processes = facts.processes;
    functional = check('the backend stopped on request by itself with exit code 0 (not ended by force)', backendStop.ok, backendStop.detail) && functional;
    functional = check('the application recorded the beginning and the end of its own quit', facts.quit.started && facts.quit.done, `APP_QUIT START ${facts.quit.started ? 'present' : 'MISSING'}, APP_QUIT DONE ${facts.quit.done ? 'present' : 'MISSING'}`) && functional;
    functional = check('the application recorded no failure', facts.failures.length === 0, facts.failures.length === 0 ? '' : [...new Set(facts.failures.map((entry) => `${entry.p}${entry.detail ? ` (${entry.detail})` : ''}`))].join(', ').slice(0, 300)) && functional;
    const backendPid = Number.isInteger(measured.backendPid) ? measured.backendPid : facts.backendPid;
    const backendKnown = Number.isInteger(backendPid);
    const pids = [...new Set([...(backendKnown ? [backendPid] : []), ...facts.processes.map((entry) => entry.pid)])].filter((pid) => pid !== handle.pid);
    const end = await waitForEnd({ io, userData: null, pids, limitMs: limits.endConfirmMs, pollMs: limits.pollMs });
    details.endConfirmMs = end.ms;
    details.pending = end.pending.map((entry) => entry.text);
    functional = check('the backend process has ended', backendKnown && !end.pending.some((entry) => entry.what === 'process' && entry.pid === backendPid), backendKnown ? `process ${backendPid}` : 'the backend process id is not in the startup log') && functional;
    const others = end.pending.filter((entry) => !(entry.what === 'process' && entry.pid === backendPid));
    functional = check('nothing else of the application is left (its other processes, the lock of its user data folder)', others.length === 0, others.length === 0 ? `${pids.length} process id(s) checked` : others.map((entry) => entry.text).join(', ')) && functional;
    const complete = end.pending.length === 0 && backendKnown;
    if (!complete) {
      const why = end.pending.length > 0 ? end.pending.map((entry) => entry.text).join(', ') : 'the backend process id is not known, so its end cannot be confirmed';
      stop('ATTEMPT_NOT_CONCLUDED', `the application's main process ended, but the complete end was not confirmed within ${seconds(limits.endConfirmMs)}: ${why}. Nothing was ended by this driver.`, { leave: end.pending.filter((entry) => entry.what === 'process').map((entry) => ({ role: entry.pid === backendPid ? 'backend' : 'application process', pid: entry.pid })) });
    } else if (!functional) stop('TEST_FAILED', 'a check failed in an application that started and ended completely');
    return complete;
  }

  const complete = await follow();
  const attempt = { id: handle.id ?? null, pid: handle.pid, complete };
  // The end of the attempt goes on record whatever happened. The gate can only make the answer stricter (the security product's log), and it opens the incident of an attempt that is not complete.
  let verdict;
  try {
    verdict = await io.conclude(handle, { complete, outcome: outcome?.class ?? 'PASSED', summary: outcome?.summary ?? 'plain start: every check passed', details, incident: complete ? null : incident, leftRunning });
  } catch (error) {
    verdict = { complete: false, reasons: [`the end of the attempt could not be recorded: ${String(error).slice(0, 200)}`], incidentId: null, custody: false };
  }
  attempt.complete = verdict.complete === true;
  if (verdict.incidentId) incidentId = verdict.incidentId;
  const before = outcome ? ` (the start itself: ${outcome.class})` : '';
  if (verdict.custody && outcome?.class !== 'SECURITY_SANDBOX_SIGNAL') {
    check('the security product\'s log has no stop signal for this start', false, ANALYSIS_TIMEOUT_TEXT);
    stop('SECURITY_SANDBOX_SIGNAL', `${ANALYSIS_TIMEOUT_TEXT}${before}; nothing else is started`);
  } else if (verdict.complete !== true && incident === null) {
    check('the complete end of the attempt was confirmed', false, (verdict.reasons ?? []).join('; ').slice(0, 300));
    stop('ATTEMPT_NOT_CONCLUDED', `${(verdict.reasons ?? []).join('; ') || 'the complete end of the attempt was not confirmed'}${before}`);
  }
  // PASSED is claimed only when no check failed: the outcome and the failed-check count can never disagree.
  const failedChecks = checks.filter((entry) => !entry.ok).length;
  if (outcome === null && failedChecks > 0) stop('TEST_FAILED', `${failedChecks} check(s) failed`);
  if (outcome === null) { outcome = { class: 'PASSED', summary: 'plain start: the application started, was used and closed by a person, and ended completely' }; report(`OUTCOME  PASSED  ${outcome.summary}`); }
  return result(attempt, details);
}
