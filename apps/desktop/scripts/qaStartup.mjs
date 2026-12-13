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
  // AFTER "interactive" and BEFORE the close request the application is observed: it is not closed at its first sign of readiness. The driver looks at the page and at the backend every dwellPollMs
  // for at least dwellMs, and goes on (to dwellMaxMs at most) while a request of the interface is open or the request counts changed in the last quietMs. A look at the page that takes longer
  // than uiAnswerMs is a failed look.
  dwellMs: 20_000,
  dwellMaxMs: 60_000,
  dwellPollMs: 2_000,
  quietMs: 6_000,
  uiAnswerMs: 5_000,
  // the longest preparation of the world data during which a look at the backend may go unanswered (see judgeBackendLooks). Evidence: one preparation of 11.6 s at a first start with an
  // original game; the limit only bounds the wait, a longer preparation fails the check.
  worldPrepareMs: 30_000,
});

/**
 * The one request of the backend during which an unanswered look is judged by its own rule: the preparation of the world data at a first start (owner decision of 2026-12-13,
 * docs/DECISIONS.md). The backend does not answer other requests while it runs; that is a known performance limit of 1.2.0, not a hang, when the three conditions of judgeBackendLooks hold.
 */
export const WORLD_PREPARE_ROUTE = '/api/world-data/prepare';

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
 * The lines of a start-up log that were written at or after `sinceMs`: the lines of ONE session. A user data folder that was used before (the default folder of an installation, a copied
 * profile, a folder a driver starts twice) holds the lines of earlier starts too, with their own process ids and times; nothing of them may be read as a fact about the present start.
 * Lines that do not parse or carry no time are dropped.
 */
export function linesSince(text, sinceMs) {
  return String(text ?? '').split(/\r?\n/u).filter((line) => {
    if (!line.trim()) return false;
    try { const at = Date.parse(JSON.parse(line).t); return Number.isFinite(at) && at >= sinceMs; } catch { return false; }
  }).join('\n');
}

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
      if (typeof entry.forkCallMs === 'number') measured.forkCallMs = entry.forkCallMs;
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

/**
 * The requests the backend itself recorded (its REQUEST START / DONE lines; the backend records its longer routes, not every request): how many started, how many finished, and which are open.
 */
export function requestFacts(text) {
  const open = new Map();
  let started = 0;
  let done = 0;
  for (const line of String(text ?? '').split(/\r?\n/u)) {
    if (!line.trim()) continue;
    let entry;
    try { entry = JSON.parse(line); } catch { continue; }
    if (!entry || typeof entry !== 'object' || entry.c !== 'backend' || entry.p !== 'REQUEST') continue;
    const key = `${entry.pid}:${entry.n}`;
    if (entry.s === 'START') { started += 1; open.set(key, { route: entry.route ?? null, n: entry.n ?? null }); }
    if (entry.s === 'DONE' && open.delete(key)) done += 1;
  }
  return { started, done, open: [...open.values()] };
}

/**
 * The recorded requests of one route with their times (the backend's own REQUEST START / DONE lines): [{ route, n, startMs, endMs | null, ms | null }]. Times are the log's own clock.
 */
export function requestSpans(text, route) {
  const spans = new Map();
  for (const line of String(text ?? '').split(/\r?\n/u)) {
    if (!line.trim()) continue;
    let entry;
    try { entry = JSON.parse(line); } catch { continue; }
    if (!entry || typeof entry !== 'object' || entry.c !== 'backend' || entry.p !== 'REQUEST' || entry.route !== route) continue;
    const key = `${entry.pid}:${entry.n}`;
    const atMs = Date.parse(entry.t);
    if (entry.s === 'START') spans.set(key, { route, n: entry.n ?? null, startMs: atMs, endMs: null, ms: null });
    if (entry.s === 'DONE' && spans.has(key) && spans.get(key).endMs === null) Object.assign(spans.get(key), { endMs: atMs, ms: Number.isFinite(entry.ms) ? entry.ms : null });
  }
  return [...spans.values()];
}

/**
 * Did the backend answer the looks? Every look must be answered, with ONE exception that has to be proven look by look (owner decision of 2026-12-13): a look that got no answer is accepted
 * only when ALL of this holds:
 *   1. EVIDENCE: the application's own log of the present session records a preparation of the world data (WORLD_PREPARE_ROUTE) that was running while that look waited for its answer;
 *   2. A BOUNDED WAIT: that request has finished, and it ran no longer than limits.worldPrepareMs;
 *   3. RECOVERY: a later look, asked after that request had ended, was answered.
 * A look without an answer at any other time (before the request, after its end, during another request, or with no record at all) fails the check, as before. Pure: the looks are data.
 * @param samples  one per look: { atMs, backend, backendAskedAt, backendGaveUpAt } (the last two: the clock when the backend was asked and when the look ended)
 * @param spans    requestSpans(log, WORLD_PREPARE_ROUTE) at the end of the observation
 * @returns { ok, detail, observation: null | string }
 */
export function judgeBackendLooks({ samples, spans = [], limits = START_LIMITS }) {
  if (samples.length === 0) return { ok: false, detail: 'no look was taken', observation: null };
  const silent = samples.filter((sample) => sample.backend !== true);
  if (silent.length === 0) return { ok: true, detail: `${samples.length} of ${samples.length}`, observation: null };
  const plain = `${silent.length} of ${samples.length} looks got no answer`;
  const at = (sample) => `${(sample.atMs / 1000).toFixed(1)} s`;
  const clock = (ms) => new Date(ms).toISOString().slice(11);
  const used = new Set();
  for (const look of silent) {
    if (!Number.isFinite(look.backendAskedAt) || !Number.isFinite(look.backendGaveUpAt)) return { ok: false, detail: `${plain}; the look at ${at(look)} has no time on record`, observation: null };
    const span = spans.find((entry) => Number.isFinite(entry.startMs) && entry.startMs <= look.backendGaveUpAt && (entry.endMs === null || entry.endMs >= look.backendAskedAt));
    if (!span) return { ok: false, detail: `${plain}; at the look at ${at(look)} the application's log records no running preparation of the world data`, observation: null };
    if (span.endMs === null) return { ok: false, detail: `${plain}; the preparation of the world data that began at ${clock(span.startMs)} has not finished`, observation: null };
    const ranMs = span.endMs - span.startMs;
    if (ranMs > limits.worldPrepareMs) return { ok: false, detail: `${plain}; the preparation of the world data ran ${ranMs} ms (limit ${limits.worldPrepareMs} ms)`, observation: null };
    used.add(span);
  }
  const lastEnd = Math.max(...[...used].map((span) => span.endMs));
  const after = samples.filter((sample) => Number.isFinite(sample.backendAskedAt) && sample.backendAskedAt >= lastEnd);
  if (!after.some((sample) => sample.backend === true)) return { ok: false, detail: `${plain}; no look after the end of the preparation of the world data (${clock(lastEnd)}) was answered`, observation: null };
  const spansText = [...used].map((span) => `${clock(span.startMs)} to ${clock(span.endMs)}, ${span.endMs - span.startMs} ms`).join('; ');
  const text = `${silent.length} of ${samples.length} looks got no answer while the backend prepared the world data (${WORLD_PREPARE_ROUTE}: ${spansText}; limit ${limits.worldPrepareMs} ms); every other look was answered, ${after.length} of them after that request had ended`;
  return { ok: true, detail: text, observation: `${text}. The backend answers no other request while it prepares the world data: a known performance limit, not a hang` };
}

/**
 * What the observation between "interactive" and the close request showed. Pure: the looks are data.
 * @param samples      one per look: { atMs, answerMs, ui: null | { readyState, shell, main, mainChildren, buttons, textLength, startupError, apiRequests }, uiError, backend, backendAskedAt, backendGaveUpAt }
 * @param spans        the recorded preparations of the world data (requestSpans) at the end of the observation: see judgeBackendLooks
 * @param requests     requestFacts of the startup log at the last look
 * @param quiet        no request open and no change of the request counts for the quiet time
 * @param endedDuring  the exit code when the application ended by itself during the observation, else null
 * @returns [{ name, ok, detail, observation? }]
 */
export function describeUse({ samples, requests, quiet, observedMs, endedDuring = null, limits = START_LIMITS, spans = [] }) {
  const secondsText = `${(observedMs / 1000).toFixed(1)} s`;
  const last = samples.at(-1) ?? null;
  const ui = last?.ui ?? null;
  const failedLook = samples.find((sample) => !sample.ui || sample.answerMs > limits.uiAnswerMs);
  const slowest = samples.reduce((most, sample) => Math.max(most, sample.answerMs), 0);
  const stayed = endedDuring === null && samples.length > 0 && !failedLook;
  const complete = Boolean(ui) && ui.readyState === 'complete' && ui.shell === true && ui.main === true && ui.mainChildren > 0 && ui.buttons >= 3 && ui.textLength >= 200 && ui.startupError === false;
  const backendLooks = judgeBackendLooks({ samples, spans, limits });
  const seen = Math.max(requests.started, ui?.apiRequests ?? 0);
  return [
    {
      name: `the application stayed open and its interface answered every look for ${secondsText}`,
      ok: stayed,
      detail: endedDuring !== null ? `the application ended by itself with exit code ${endedDuring} during the observation`
        : samples.length === 0 ? 'no look was taken'
          : failedLook ? `the look at ${(failedLook.atMs / 1000).toFixed(1)} s ${failedLook.ui ? `took ${failedLook.answerMs} ms (limit ${limits.uiAnswerMs} ms)` : `got no answer (${failedLook.uiError ?? 'no detail'})`}`
            : `${samples.length} looks, the slowest answer took ${slowest} ms`,
    },
    {
      name: 'the interface is complete (the application shell, its main view and its controls are drawn; no startup error is shown)',
      ok: complete,
      detail: ui ? `document ${ui.readyState}; shell ${ui.shell}; main view ${ui.main} with ${ui.mainChildren} part(s); ${ui.buttons} buttons; ${ui.textLength} characters of text; startup error shown: ${ui.startupError}` : 'the last look at the page got no answer',
    },
    {
      name: 'the backend answered every look (a look during a recorded, bounded and finished preparation of the world data is judged by its own rule)',
      ok: backendLooks.ok,
      detail: backendLooks.detail,
      observation: backendLooks.observation,
    },
    {
      name: 'the first requests of the interface have finished (as far as the page and the backend record them)',
      ok: seen >= 1 && requests.open.length === 0 && quiet === true,
      detail: requests.open.length > 0 ? `still open: ${requests.open.map((entry) => entry.route).join(', ')}`
        : seen < 1 ? 'no request of the interface was seen at all'
          : `${ui?.apiRequests ?? '?'} finished request(s) seen by the page, ${requests.done} of ${requests.started} recorded by the backend finished${quiet ? '' : `; the counts were still changing after ${secondsText}`}`,
    },
  ];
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
  return cycles * (MIN_GAP_MS + limits.totalMs + (limits.dwellMaxMs ?? 0) + limits.closeMs + (limits.endConfirmMs ?? 0) + SCAN_SETTLE_MS + slackPerCycleMs);
}

/** Minutes for the runner: the driver's worst case plus five minutes. */
export const runnerMinutes = (cycles, limits = START_LIMITS) => Math.ceil((driverWorstCaseMs(cycles, limits) + 300_000) / 60_000);
