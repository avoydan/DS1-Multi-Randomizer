// The startup phases of the application, read from its OWN startup log (userData/logs/startup.log), and the limits the QA tool applies to them. Build-time QA tooling only.
// Pure functions: no file, no process, no clock of their own (the caller passes `nowMs`), so the whole classification is testable on fixtures.
//
// TWO KINDS OF NUMBER, kept apart:
//   * TOOL LIMITS (START_LIMITS): how long the test tool waits before it stops waiting. A technical decision about the test, not a promise of the product. Raising one never turns a timeout into a PASS:
//     a start that does not reach "interactive" (a page that answers window.desktop.connection() and a backend that answers) is a FAIL, and a start that does reach it is a PASS only together with the
//     functional checks of the cycle (the key file, no Internal QA, a controlled close, no orphan backend).
//   * OBSERVATIONS (OBSERVE_ABOVE_MS): a phase that finished inside its limit but took long is written down ("slow phase"), never failed and never a STOP by itself. Security software that analyses a fresh,
//     unsigned program before it runs is a known, expected cause of ~30 s per process on the owner's machine. The tool does not claim that cause: it records "consistent with an analysis by security software;
//     not measured", because it measures nothing but time.
//
// WHAT COUNTS AS A SYSTEM-LEVEL SUSPICION (and therefore a STOP): a phase that ends in the application's own code (the first line, the backend spawn) did not finish within its limit, or the driver's own polling
// loop stood still for much longer than its interval. A long delay that ENDS inside the limit is not one.
//
// THE END OF A START is read from the same log (shutdownFacts): how the application says its backend stopped, which failures it recorded, and the ids of its own processes at the moment it began
// to quit. A backend that had to be ended by force, or any failure record, fails the cycle: a start that reached "interactive" is not a PASS when its end was not a correct one.
import { MIN_GAP_MS, SCAN_SETTLE_MS } from './qaLaunchGate.mjs';

export const START_LIMITS = Object.freeze({
  // from creating the process to the application's first line of code (ELECTRON_BOOT). Evidence: 27.0-41.5 s in 7 logged analyses (several processes analysed one after the other can add up).
  firstLineMs: 90_000,
  // from the application's first line to the start of the backend start (settings, single-instance lock): tiny in every log; a generous limit only catches a real hang
  preludeMs: 30_000,
  // from the request for the backend process to the process existing (BACKEND_START -> BACKEND_CHILD "spawned"). Evidence: 28.6 s and 29.8 s with the earlier synchronous spawn, 3.6 to 4.9 s as a utility process.
  backendSpawnMs: 90_000,
  // from the spawn call returning to "backend is listening" (BACKEND_READY). Evidence: 78 ms boot, 12 ms to listen.
  backendReadyMs: 15_000,
  // window creation and the renderer's first load (WINDOW_CREATE START -> DONE / RENDERER_READY): new processes that can each be analysed
  windowMs: 120_000,
  // from the renderer's first load to "interactive": the page answers window.desktop.connection() and the backend answers its capabilities request
  interactiveMs: 30_000,
  // from process creation to "interactive"
  totalMs: 300_000,
  // a controlled close (CDP Browser.close, the same path as closing the window) until the process ends
  closeMs: 45_000,
  // the driver's own polling interval and the gap that means "the driver itself was not running": see detectLoopStall
  pollMs: 500,
  loopStallMs: 60_000,
  // after the application's main process has ended: how long its other processes, its debugging port and the lock of its user data folder may take to be gone
  endConfirmMs: 15_000,
});

/** A finished phase longer than this is only written down. */
export const OBSERVE_ABOVE_MS = 20_000;

/** The wording of every long-phase observation: what was measured, and what was NOT. */
export const SLOW_PHASE_NOTE = 'consistent with an analysis of a new program by security software; not measured, the tool measures only time';

/** The milestones: name -> how the application's startup.log says it. */
const MILESTONES = [
  ['first-line', (e) => e.p === 'ELECTRON_BOOT' && e.s === 'START'],
  ['backend-start', (e) => e.p === 'BACKEND_START' && e.s === 'START'],
  ['backend-spawned', (e) => e.p === 'BACKEND_CHILD' && e.event === 'spawned'],
  ['backend-ready', (e) => e.p === 'BACKEND_READY'],
  ['window-create-start', (e) => e.p === 'WINDOW_CREATE' && e.s === 'START'],
  ['window-create-done', (e) => e.p === 'WINDOW_CREATE' && e.s === 'DONE'],
  ['renderer-ready', (e) => e.p === 'RENDERER_READY'],
  ['startup-complete', (e) => e.p === 'STARTUP_COMPLETE'],
];
const FAULTS = new Set(['RENDERER_GONE', 'CHILD_PROCESS_GONE', 'WINDOW_UNRESPONSIVE', 'STARTUP_FAILED', 'BACKEND_UNAVAILABLE']);

/**
 * Reads the NDJSON of startup.log. Lines that do not parse are ignored (the file can be read while it is being written). Returns the first time of each milestone (ms since the epoch), the
 * process creation time and the numbers the application measured itself, and the faults it logged.
 */
export function parseStartupLog(text) {
  const milestones = {};
  const measured = {};
  const faults = [];
  for (const line of String(text ?? '').split(/\r?\n/u)) {
    if (!line.trim()) continue;
    let entry;
    try { entry = JSON.parse(line); } catch { continue; }
    if (!entry || typeof entry !== 'object' || entry.c !== 'main') continue;
    const at = Date.parse(entry.t);
    if (!Number.isFinite(at)) continue;
    // An end of a child process that Chromium reports as clean is recorded by the application as information, not as a fault.
    if (entry.p === 'CHILD_PROCESS_GONE' && entry.s !== 'FAIL') continue;
    for (const [name, matches] of MILESTONES) if (milestones[name] === undefined && matches(entry)) milestones[name] = at;
    if (entry.p === 'ELECTRON_BOOT' && entry.s === 'START') {
      const created = Date.parse(entry.processCreatedAt);
      if (Number.isFinite(created)) milestones['process-created'] = created;
      if (typeof entry.loaderDelayMs === 'number') measured.loaderDelayMs = entry.loaderDelayMs;
      if (Number.isInteger(entry.pid)) measured.appPid = entry.pid;
    }
    if (entry.p === 'BACKEND_CHILD' && entry.event === 'spawned') {
      if (typeof entry.spawnCallMs === 'number') measured.spawnCallMs = entry.spawnCallMs;
      if (Number.isInteger(entry.childPid)) measured.backendPid = entry.childPid;
    }
    if (FAULTS.has(entry.p)) faults.push({ p: entry.p, at });
  }
  return { milestones, measured, faults };
}

/**
 * How the application says it ended, from the whole log (the shell's lines and the backend's):
 *   backendStop    the shell's BACKEND_STOP record: { event, graceful, forced, code } (null when the log has none)
 *   backendClosed  the backend's own last record of a controlled stop (BACKEND_SHUTDOWN "closed"), with what it had to cut
 *   failures       every record with the status FAIL: [{ p, c, detail }]
 *   processes      the application's own processes when it began to quit (APP_PROCESSES): [{ pid, type, name }]
 *   quit           { started, done }
 *   backendPid     the id of the backend process of the LAST start in the log (a user data folder that was started twice has two)
 */
export function shutdownFacts(text) {
  const facts = { backendStop: null, backendClosed: null, failures: [], processes: [], quit: { started: false, done: false }, backendPid: null };
  for (const line of String(text ?? '').split(/\r?\n/u)) {
    if (!line.trim()) continue;
    let entry;
    try { entry = JSON.parse(line); } catch { continue; }
    if (!entry || typeof entry !== 'object') continue;
    if (entry.s === 'FAIL') facts.failures.push({ p: entry.p, c: entry.c ?? null, detail: [entry.event, entry.reason, entry.type, entry.name].filter((value) => value !== undefined && value !== null).join(' ') });
    if (entry.c === 'main' && entry.p === 'BACKEND_STOP') {
      // The last word counts, and a forced end is never overwritten by a later line.
      if (!facts.backendStop?.forced) facts.backendStop = { event: entry.event ?? null, graceful: entry.graceful === true, forced: entry.forced === true || entry.event === 'forced' || entry.event === 'forced-done', code: entry.code ?? null };
    }
    if (entry.c === 'backend' && entry.p === 'BACKEND_SHUTDOWN' && entry.event === 'closed') facts.backendClosed = { interruptedRequests: entry.interruptedRequests ?? null, endedChildren: entry.endedChildren ?? null, ms: entry.ms ?? null };
    if (entry.c === 'main' && entry.p === 'APP_PROCESSES' && typeof entry.processes === 'string') {
      facts.processes = entry.processes.split(',').filter(Boolean).map((item) => { const [pid, type, ...name] = item.split(':'); return { pid: Number(pid), type: type ?? '', name: name.join(':') }; }).filter((item) => Number.isInteger(item.pid));
    }
    if (entry.c === 'main' && entry.p === 'BACKEND_CHILD' && entry.event === 'spawned' && Number.isInteger(entry.childPid)) facts.backendPid = entry.childPid;
    if (entry.c === 'main' && entry.p === 'APP_QUIT') { if (entry.s === 'START') facts.quit.started = true; if (entry.s === 'DONE') facts.quit.done = true; }
  }
  return facts;
}

/** Was the backend's stop a correct one? Only a stop on request that ended by itself with exit code 0, and that the backend itself recorded as closed. */
export function describeBackendStop(facts) {
  const stop = facts.backendStop;
  if (!stop) return { ok: false, detail: 'the application logged no record of how its backend stopped' };
  if (stop.forced) return { ok: false, detail: 'the backend did not stop on request and was ENDED BY FORCE' };
  if (!stop.graceful || stop.code !== 0) return { ok: false, detail: `the backend ended with exit code ${stop.code} after the stop request` };
  if (!facts.backendClosed) return { ok: false, detail: 'the backend ended with exit code 0 but left no record of a controlled stop' };
  return { ok: true, detail: `exit code 0${facts.backendClosed.interruptedRequests ? `; ${facts.backendClosed.interruptedRequests} request(s) were cut at the stop` : ''}` };
}

/** The phases: independent intervals between two milestones; a phase is pending while its start is known and its end is not. */
const phaseTable = (limits) => [
  { id: 'first-line', from: 'process-created', to: 'first-line', limitMs: limits.firstLineMs, ownCode: true },
  { id: 'prelude', from: 'first-line', to: 'backend-start', limitMs: limits.preludeMs, ownCode: true },
  { id: 'backend-spawn', from: 'backend-start', to: 'backend-spawned', limitMs: limits.backendSpawnMs, ownCode: true },
  { id: 'backend-ready', from: 'backend-spawned', to: 'backend-ready', limitMs: limits.backendReadyMs, ownCode: false },
  { id: 'window-create', from: 'window-create-start', to: 'window-create-done', limitMs: limits.windowMs, ownCode: false },
  { id: 'renderer-ready', from: 'window-create-start', to: 'renderer-ready', limitMs: limits.windowMs, ownCode: false },
  { id: 'interactive', from: 'renderer-ready', to: 'interactive', limitMs: limits.interactiveMs, ownCode: false },
];

/** The class of an incident that a phase timeout becomes. */
export const classifyTimeout = (phase) => (phase.ownCode ? 'SUSPECTED_PROCESS_START_STALL' : 'STARTUP_PHASE_TIMEOUT');

/**
 * Where is the start, and is it still inside its limits?
 * @param milestones   from parseStartupLog, plus `process-created` (the driver's own spawn time when the log has none) and `interactive` (the driver's own observation)
 * @returns { state: 'ready' | 'waiting' | 'timeout', phases, timeout, observations }
 *   timeout: { phase, elapsedMs, limitMs, classification, backendReady, total }
 */
export function evaluateStartup({ milestones, nowMs, limits = START_LIMITS }) {
  const phases = phaseTable(limits).map((phase) => {
    const startedAt = milestones[phase.from];
    const endedAt = milestones[phase.to];
    const base = { id: phase.id, limitMs: phase.limitMs, ownCode: phase.ownCode, startedAt: startedAt ?? null, endedAt: endedAt ?? null };
    if (startedAt === undefined) return { ...base, status: 'not-started', durationMs: null };
    if (endedAt === undefined) {
      const elapsedMs = nowMs - startedAt;
      return { ...base, status: elapsedMs > phase.limitMs ? 'timeout' : 'pending', durationMs: elapsedMs };
    }
    const durationMs = endedAt - startedAt;
    return { ...base, status: durationMs > phase.limitMs ? 'late' : 'done', durationMs };
  });
  const observations = phases
    .filter((phase) => (phase.status === 'done' || phase.status === 'late') && phase.durationMs >= OBSERVE_ABOVE_MS)
    .map((phase) => `slow phase "${phase.id}": ${(phase.durationMs / 1000).toFixed(1)} s (limit ${phase.limitMs / 1000} s); ${SLOW_PHASE_NOTE}`);
  const backendReady = milestones['backend-ready'] !== undefined;
  const started = milestones['process-created'];
  const interactive = milestones.interactive;
  const totalElapsed = started === undefined ? null : (interactive ?? nowMs) - started;
  const total = totalElapsed !== null && totalElapsed > limits.totalMs;

  if (interactive !== undefined && !total) {
    // a phase that finished AFTER its limit is not a timeout of the tool (the tool had already stopped waiting if it were); it is recorded
    const late = phases.filter((phase) => phase.status === 'late').map((phase) => `phase "${phase.id}" finished after its limit (${(phase.durationMs / 1000).toFixed(1)} s > ${phase.limitMs / 1000} s)`);
    return { state: 'ready', phases, timeout: null, observations: [...observations, ...late], backendReady, totalMs: totalElapsed };
  }
  const expired = phases.find((phase) => phase.status === 'timeout');
  if (expired || total) {
    // the phase that is pending now is the one that did not finish; with only the total limit hit, it is the earliest pending phase
    const culprit = expired ?? phases.find((phase) => phase.status === 'pending') ?? phases.find((phase) => phase.status === 'not-started');
    return {
      state: 'timeout',
      phases,
      observations,
      backendReady,
      totalMs: totalElapsed,
      timeout: {
        phase: culprit?.id ?? 'unknown',
        elapsedMs: culprit?.durationMs ?? totalElapsed,
        limitMs: expired ? expired.limitMs : limits.totalMs,
        classification: culprit ? classifyTimeout(culprit) : 'STARTUP_PHASE_TIMEOUT',
        backendReady,
        total: !expired && total,
      },
    };
  }
  return { state: 'waiting', phases, timeout: null, observations, backendReady, totalMs: totalElapsed };
}

/** One sentence for a timeout: it names the phase and never blames the backend when the log says the backend was ready. */
export function describeTimeout(timeout) {
  const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`;
  const backend = timeout.backendReady ? 'the backend WAS ready' : 'the backend was not reported ready';
  const which = timeout.total ? `the total start limit (${seconds(timeout.limitMs)}) was reached while waiting in phase "${timeout.phase}"` : `phase "${timeout.phase}" did not finish in ${seconds(timeout.limitMs)} (waited ${seconds(timeout.elapsedMs)})`;
  return `${which}; ${backend}`;
}

/**
 * The driver's own polling loop should wake up about every `intervalMs`. A far longer gap means the DRIVER was not running (a machine-level stall, a suspended process): suspicion of a system stall.
 * Gaps between a few seconds and the limit are returned as observations only.
 */
export function detectLoopStall(gapMs, { intervalMs = START_LIMITS.pollMs, stallMs = START_LIMITS.loopStallMs } = {}) {
  const lateBy = gapMs - intervalMs;
  if (lateBy >= stallMs) return { stall: true, lateByMs: lateBy };
  return { stall: false, lateByMs: lateBy, observation: lateBy >= 5_000 ? `the QA driver's own polling was ${(lateBy / 1000).toFixed(1)} s late (a busy or stalled machine)` : null };
}

/**
 * The most time the whole driver can need for `cycles` cycles if every phase runs to its limit: the runner's own limit must be larger, or it would end a driver that is still doing its job
 * (and destroy the classification the driver was about to write).
 */
export function driverWorstCaseMs(cycles, limits = START_LIMITS, slackPerCycleMs = 15_000) {
  // Every start waits at the launch gate (qaLaunchGate.mjs), and every end is confirmed before the next start may be asked for.
  return cycles * (MIN_GAP_MS + limits.totalMs + limits.closeMs + (limits.endConfirmMs ?? 0) + SCAN_SETTLE_MS + slackPerCycleMs);
}

/** Minutes for the runner: the driver's worst case plus five minutes. */
export const runnerMinutes = (cycles, limits = START_LIMITS) => Math.ceil((driverWorstCaseMs(cycles, limits) + 300_000) / 60_000);
