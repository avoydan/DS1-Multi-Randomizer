import assert from 'node:assert/strict';
import test from 'node:test';
import { OBSERVE_ABOVE_MS, START_LIMITS, describeTimeout, detectLoopStall, driverWorstCaseMs, evaluateStartup, parseStartupLog, runnerMinutes } from './qaStartup.mjs';

const T0 = Date.parse('2026-12-11T18:07:36.241Z');
const iso = (offsetMs) => new Date(T0 + offsetMs).toISOString();
const line = (offsetMs, fields) => JSON.stringify({ t: iso(offsetMs), up: 0, pid: 5276, c: 'main', v: '1.2.0', ...fields });
/** A startup.log with the phases at the given offsets (ms after the process was created); a missing offset means that milestone never happened. */
const log = ({ first, backendStart, spawned, ready, windowStart, windowDone, renderer, loaderDelayMs }) => [
  first !== undefined && line(first, { p: 'ELECTRON_BOOT', s: 'START', processCreatedAt: iso(0), loaderDelayMs: loaderDelayMs ?? first, pid: 5276 }),
  backendStart !== undefined && line(backendStart, { p: 'BACKEND_START', s: 'START' }),
  spawned !== undefined && line(spawned, { p: 'BACKEND_CHILD', s: 'INFO', event: 'spawned', childPid: 21876, spawnCallMs: spawned - (backendStart ?? 0) }),
  ready !== undefined && line(ready, { p: 'BACKEND_READY', s: 'INFO', port: 51314 }),
  windowStart !== undefined && line(windowStart, { p: 'WINDOW_CREATE', s: 'START' }),
  windowDone !== undefined && line(windowDone, { p: 'WINDOW_CREATE', s: 'DONE' }),
  renderer !== undefined && line(renderer, { p: 'RENDERER_READY', s: 'INFO' }),
  'a line that is not json at all',
  line(ready ?? 0, { p: 'BACKEND_BOOT', s: 'INFO', c: 'backend' }),
].filter(Boolean).join('\n');
const evaluate = (text, afterMs, extra = {}, limits = START_LIMITS) => {
  const parsed = parseStartupLog(text);
  return evaluateStartup({ milestones: { 'process-created': T0, ...parsed.milestones, ...extra }, nowMs: T0 + afterMs, limits });
};

test('the log is read as milestones; foreign lines, backend lines and unreadable lines are ignored', () => {
  const parsed = parseStartupLog(log({ first: 27_657, backendStart: 27_700, spawned: 57_500, ready: 57_600, windowStart: 57_610 }));
  assert.equal(parsed.milestones['first-line'], T0 + 27_657);
  assert.equal(parsed.milestones['process-created'], T0);
  assert.equal(parsed.milestones['backend-spawned'], T0 + 57_500);
  assert.equal(parsed.measured.loaderDelayMs, 27_657);
  assert.equal(parsed.measured.backendPid, 21_876);
  assert.equal(parsed.measured.appPid, 5276);
  assert.equal(parsed.milestones['window-create-done'], undefined);
  assert.deepEqual(parseStartupLog(null).milestones, {});
  assert.deepEqual(parseStartupLog('{"t":"x"').milestones, {}, 'a half-written line is not an error');
});

test('a normal start is ready and has nothing to observe', () => {
  const text = log({ first: 600, backendStart: 650, spawned: 900, ready: 1_000, windowStart: 1_010, windowDone: 1_900, renderer: 1_800 });
  const result = evaluate(text, 2_500, { interactive: T0 + 2_400 });
  assert.equal(result.state, 'ready');
  assert.deepEqual(result.observations, []);
  assert.equal(result.timeout, null);
  assert.equal(result.totalMs, 2_400);
});

test('the delays of 27.7 s and 29.8 s from the Stage 2 run are observations, not failures and not a STOP', () => {
  const text = log({ first: 27_657, backendStart: 27_716, spawned: 57_535, ready: 57_644, windowStart: 57_648, windowDone: 59_000, renderer: 58_900 });
  const result = evaluate(text, 62_000, { interactive: T0 + 61_000 });
  assert.equal(result.state, 'ready');
  assert.equal(result.timeout, null);
  const slow = result.observations.filter((entry) => entry.startsWith('slow phase'));
  assert.equal(slow.length, 2);
  assert.match(slow[0], /first-line.*27\.7 s/u);
  assert.match(slow[1], /backend-spawn.*29\.8 s/u);
  for (const entry of slow) assert.match(entry, /not measured/u, 'the tool does not claim a cause it did not measure');
  assert.ok(27_657 >= OBSERVE_ABOVE_MS);
});

test('a phase that is still inside its limit is only waiting, whatever has been observed before', () => {
  const text = log({ first: 41_500, backendStart: 41_550 });
  const result = evaluate(text, 80_000);
  assert.equal(result.state, 'waiting', 'the spawn has run 38 s of its 90 s');
  assert.equal(result.phases.find((phase) => phase.id === 'backend-spawn').status, 'pending');
});

test('backend ready but no window: the timeout names the window phase and says the backend WAS ready', () => {
  const text = log({ first: 27_657, backendStart: 27_716, spawned: 57_535, ready: 57_644, windowStart: 57_648 });
  const result = evaluate(text, 57_648 + 121_000);
  assert.equal(result.state, 'timeout');
  assert.equal(result.timeout.classification, 'STARTUP_PHASE_TIMEOUT');
  assert.ok(['window-create', 'renderer-ready'].includes(result.timeout.phase), result.timeout.phase);
  assert.equal(result.timeout.backendReady, true);
  const sentence = describeTimeout(result.timeout);
  assert.match(sentence, /the backend WAS ready/u);
  assert.doesNotMatch(sentence, /not reported ready/u);
});

test('no first line within the limit: a suspected process start stall, and the backend is not blamed', () => {
  const result = evaluate('', 91_000);
  assert.equal(result.state, 'timeout');
  assert.equal(result.timeout.phase, 'first-line');
  assert.equal(result.timeout.classification, 'SUSPECTED_PROCESS_START_STALL');
  assert.equal(result.timeout.backendReady, false);
});

test('a backend spawn that does not return in its limit is a suspected process start stall; a late backend start is not', () => {
  const stuck = evaluate(log({ first: 1_000, backendStart: 1_050 }), 1_050 + 91_000);
  assert.deepEqual([stuck.timeout.phase, stuck.timeout.classification], ['backend-spawn', 'SUSPECTED_PROCESS_START_STALL']);
  const slowBackend = evaluate(log({ first: 1_000, backendStart: 1_050, spawned: 2_000 }), 2_000 + 16_000);
  assert.deepEqual([slowBackend.timeout.phase, slowBackend.timeout.classification], ['backend-ready', 'STARTUP_PHASE_TIMEOUT'], 'the backend that never reports ready IS reported, and as a phase of its own');
  assert.equal(slowBackend.timeout.backendReady, false);
});

test('the total limit is separate from the phase limits and names the phase it was waiting in', () => {
  const text = log({ first: 80_000, backendStart: 80_050, spawned: 160_000, ready: 160_100, windowStart: 175_000, windowDone: 270_000, renderer: 285_000 });
  const result = evaluate(text, 301_000);
  assert.equal(result.state, 'timeout');
  assert.equal(result.timeout.total, true);
  assert.equal(result.timeout.phase, 'interactive');
  assert.match(describeTimeout(result.timeout), /total start limit/u);
});

test('a start that finishes after its limit is recorded as late; raising a limit never creates a ready state by itself', () => {
  const text = log({ first: 100_000, backendStart: 100_050, spawned: 100_200, ready: 100_300, windowStart: 100_310, windowDone: 101_000, renderer: 100_900 });
  const late = evaluate(text, 102_000, { interactive: T0 + 101_500 });
  assert.equal(late.state, 'ready');
  assert.ok(late.observations.some((entry) => /first-line.*finished after its limit/u.test(entry)));
  const never = evaluate(log({ first: 600, backendStart: 650, spawned: 900, ready: 1_000, windowStart: 1_010 }), 10 * 60_000, {}, { ...START_LIMITS, windowMs: 1e12, totalMs: 1e12 });
  assert.equal(never.state, 'waiting', 'with huge limits it only waits longer; without "interactive" it is never ready');
});

test('the driver\'s own polling: a long gap is a suspected system stall, a short one only an observation', () => {
  assert.equal(detectLoopStall(520).stall, false);
  assert.equal(detectLoopStall(520).observation, null);
  const late = detectLoopStall(500 + 7_000);
  assert.equal(late.stall, false);
  assert.match(late.observation, /7\.0 s late/u);
  assert.equal(detectLoopStall(500 + 60_000).stall, true);
});

test('the runner\'s limit is longer than the worst case of its driver (it must never end a driver that is still doing its job)', () => {
  for (const cycles of [1, 2, 3, 5]) assert.ok(runnerMinutes(cycles) * 60_000 > driverWorstCaseMs(cycles), `${cycles} cycle(s)`);
  assert.ok(runnerMinutes(3) * 60_000 > 3 * (START_LIMITS.totalMs + START_LIMITS.closeMs));
  assert.deepEqual([START_LIMITS.firstLineMs, START_LIMITS.backendSpawnMs, START_LIMITS.backendReadyMs, START_LIMITS.windowMs, START_LIMITS.totalMs], [90_000, 90_000, 15_000, 120_000, 300_000]);
});

// ---- the end of a start, from the application's own log ----

const endLine = (fields) => JSON.stringify({ t: '2026-12-12T16:30:00.000Z', up: 1, pid: 1, c: 'main', v: '1.2.0', ...fields });

test('shutdownFacts: a backend that stopped on request by itself with exit code 0, and the application\'s own list of its processes', async () => {
  const { shutdownFacts, describeBackendStop } = await import('./qaStartup.mjs');
  const facts = shutdownFacts([
    endLine({ p: 'BACKEND_CHILD', s: 'INFO', event: 'spawned', childPid: 2520 }),
    endLine({ p: 'APP_QUIT', s: 'START' }),
    endLine({ p: 'APP_PROCESSES', s: 'INFO', event: 'at-quit', processes: '14320:Browser,2520:Utility:DS1TR backend,777:GPU,888:Utility:Network Service' }),
    endLine({ c: 'backend', p: 'BACKEND_SHUTDOWN', s: 'INFO', event: 'requested', reason: 'shell-request', activeRequests: 1 }),
    endLine({ c: 'backend', p: 'BACKEND_SHUTDOWN', s: 'INFO', event: 'closed', ms: 31, interruptedRequests: 0, endedChildren: 0 }),
    endLine({ p: 'BACKEND_STOP', s: 'INFO', event: 'ended', graceful: true, forced: false, code: 0, ms: 40 }),
    endLine({ p: 'APP_QUIT', s: 'DONE' }),
    'not json',
  ].join('\n'));
  assert.deepEqual(facts.backendStop, { event: 'ended', graceful: true, forced: false, code: 0 });
  assert.deepEqual(facts.backendClosed, { interruptedRequests: 0, endedChildren: 0, ms: 31 });
  assert.deepEqual(facts.processes, [{ pid: 14320, type: 'Browser', name: '' }, { pid: 2520, type: 'Utility', name: 'DS1TR backend' }, { pid: 777, type: 'GPU', name: '' }, { pid: 888, type: 'Utility', name: 'Network Service' }]);
  assert.deepEqual(facts.quit, { started: true, done: true });
  assert.equal(facts.backendPid, 2520);
  assert.deepEqual(facts.failures, []);
  assert.deepEqual(describeBackendStop(facts), { ok: true, detail: 'exit code 0' });
});

test('describeBackendStop: a forced end, a non-zero exit code, a stop without the backend\'s own record and a log without any record are all NOT a correct stop', async () => {
  const { shutdownFacts, describeBackendStop } = await import('./qaStartup.mjs');
  // the E06 cycles 1 and 2: the request was logged by the backend, "closed" never was, and the shell ended the process tree after its grace time
  const forced = shutdownFacts([
    endLine({ c: 'backend', p: 'BACKEND_SHUTDOWN', s: 'INFO', event: 'requested' }),
    endLine({ p: 'BACKEND_STOP', s: 'FAIL', event: 'forced', forced: true, graceMs: 3000 }),
    endLine({ p: 'BACKEND_STOP', s: 'FAIL', event: 'forced-done', forced: true }),
    endLine({ p: 'CHILD_PROCESS_GONE', s: 'FAIL', type: 'Utility', reason: 'killed', name: 'DS1TR backend' }),
  ].join('\n'));
  assert.equal(describeBackendStop(forced).ok, false);
  assert.match(describeBackendStop(forced).detail, /ENDED BY FORCE/u);
  assert.deepEqual(forced.failures.map((entry) => entry.p), ['BACKEND_STOP', 'BACKEND_STOP', 'CHILD_PROCESS_GONE']);
  // a later "ended" line never hides a forced end (two starts in one user data folder)
  const hidden = shutdownFacts([endLine({ p: 'BACKEND_STOP', s: 'FAIL', event: 'forced', forced: true }), endLine({ p: 'BACKEND_STOP', s: 'INFO', event: 'ended', graceful: true, forced: false, code: 0 })].join('\n'));
  assert.equal(describeBackendStop(hidden).ok, false);
  const code = shutdownFacts(endLine({ p: 'BACKEND_STOP', s: 'FAIL', event: 'ended', graceful: false, forced: false, code: 1 }));
  assert.match(describeBackendStop(code).detail, /exit code 1/u);
  const silent = shutdownFacts(endLine({ p: 'BACKEND_STOP', s: 'INFO', event: 'ended', graceful: true, forced: false, code: 0 }));
  assert.match(describeBackendStop(silent).detail, /no record of a controlled stop/u);
  assert.match(describeBackendStop(shutdownFacts('')).detail, /no record of how its backend stopped/u);
  assert.match(describeBackendStop(shutdownFacts(null)).detail, /no record/u);
  const cut = shutdownFacts([endLine({ c: 'backend', p: 'BACKEND_SHUTDOWN', s: 'INFO', event: 'closed', ms: 1500, interruptedRequests: 2, endedChildren: 1 }), endLine({ p: 'BACKEND_STOP', s: 'INFO', event: 'ended', graceful: true, forced: false, code: 0 })].join('\n'));
  assert.deepEqual(describeBackendStop(cut), { ok: true, detail: 'exit code 0; 2 request(s) were cut at the stop' });
});

test('a clean end of a child process is not a fault of the start; an unclean one is', () => {
  const clean = parseStartupLog(endLine({ p: 'CHILD_PROCESS_GONE', s: 'INFO', type: 'Utility', reason: 'clean-exit' }));
  assert.deepEqual(clean.faults, []);
  const crashed = parseStartupLog(endLine({ p: 'CHILD_PROCESS_GONE', s: 'FAIL', type: 'GPU', reason: 'crashed' }));
  assert.deepEqual(crashed.faults.map((fault) => fault.p), ['CHILD_PROCESS_GONE']);
});

test('the driver\'s worst case counts the wait at the launch gate, the confirmation of the end and the wait for the security product\'s scans, for EVERY start', async () => {
  const { MIN_GAP_MS, SCAN_SETTLE_MS } = await import('./qaLaunchGate.mjs');
  assert.ok(driverWorstCaseMs(1) >= MIN_GAP_MS + SCAN_SETTLE_MS + START_LIMITS.endConfirmMs + START_LIMITS.totalMs + START_LIMITS.closeMs);
  assert.equal(driverWorstCaseMs(3), 3 * driverWorstCaseMs(1));
  assert.ok(runnerMinutes(3) * 60_000 > driverWorstCaseMs(3));
});

// ---------------------------------------------------------------- the observation before the close request
test('requestFacts pairs the backend\'s own request records by process and number', async () => {
  const { requestFacts } = await import('./qaStartup.mjs');
  const row = (fields) => JSON.stringify({ t: '2026-12-12T10:00:00.000Z', c: 'backend', p: 'REQUEST', ...fields });
  const text = [row({ pid: 7, s: 'START', route: '/api/game/detect', n: 1 }), row({ pid: 7, s: 'DONE', route: '/api/game/detect', n: 1 }), row({ pid: 7, s: 'START', route: '/api/runs/list', n: 2 }), JSON.stringify({ c: 'main', p: 'REQUEST', s: 'START', pid: 1, n: 9 }), 'not json'].join('\n');
  assert.deepEqual(requestFacts(text), { started: 2, done: 1, open: [{ route: '/api/runs/list', n: 2 }] });
  assert.deepEqual(requestFacts(null), { started: 0, done: 0, open: [] });
});

test('describeUse: a complete, answering interface with finished requests passes every line; each defect fails its own line', async () => {
  const { describeUse } = await import('./qaStartup.mjs');
  const ui = { readyState: 'complete', shell: true, main: true, mainChildren: 2, buttons: 9, textLength: 700, startupError: false, apiRequests: 3 };
  const good = { samples: [{ atMs: 2_000, answerMs: 30, ui, backend: true }, { atMs: 4_000, answerMs: 45, ui, backend: true }], requests: { started: 1, done: 1, open: [] }, quiet: true, observedMs: 20_000 };
  const verdict = (overrides) => describeUse({ ...good, ...overrides }).map((entry) => entry.ok);
  assert.deepEqual(verdict({}), [true, true, true, true]);
  assert.deepEqual(verdict({ endedDuring: 1 }), [false, true, true, true]);
  assert.deepEqual(verdict({ samples: [] }), [false, false, false, true]);
  assert.deepEqual(verdict({ samples: [{ atMs: 2_000, answerMs: 30, ui: { ...ui, shell: false }, backend: true }] }), [true, false, true, true]);
  assert.deepEqual(verdict({ samples: [{ atMs: 2_000, answerMs: 30, ui: { ...ui, readyState: 'loading' }, backend: true }] }), [true, false, true, true]);
  assert.deepEqual(verdict({ samples: [{ atMs: 2_000, answerMs: 30, ui, backend: false }] }), [true, true, false, true]);
  assert.deepEqual(verdict({ requests: { started: 2, done: 1, open: [{ route: '/api/x', n: 2 }] } }), [true, true, true, false]);
  assert.deepEqual(verdict({ quiet: false }), [true, true, true, false]);
  assert.deepEqual(verdict({ requests: { started: 0, done: 0, open: [] }, samples: [{ atMs: 2_000, answerMs: 30, ui: { ...ui, apiRequests: 0 }, backend: true }] }), [true, true, true, false], 'an interface that asked the backend nothing is not "finished"');
  assert.match(describeUse(good)[0].detail, /2 looks, the slowest answer took 45 ms/u);
});

test('the runner\'s limit covers the longest observation of every cycle', async () => {
  const { driverWorstCaseMs, START_LIMITS: limits } = await import('./qaStartup.mjs');
  assert.equal(driverWorstCaseMs(1, limits) - driverWorstCaseMs(1, { ...limits, dwellMaxMs: 0 }), limits.dwellMaxMs);
});

test('judgeBackendLooks: an unanswered look is accepted only inside a recorded, finished, bounded preparation of the world data that is followed by an answered look', async () => {
  const { judgeBackendLooks, requestSpans, WORLD_PREPARE_ROUTE, START_LIMITS: limits } = await import('./qaStartup.mjs');
  const T = Date.parse('2026-12-13T14:41:40.000Z');
  const row = (ms, s, extra = {}) => JSON.stringify({ t: new Date(T + ms).toISOString(), pid: 10524, c: 'backend', p: 'REQUEST', s, route: WORLD_PREPARE_ROUTE, n: 7, ...extra });
  // the measured case: the request ran 11 566 ms; two looks waited their two seconds inside it
  const log = [row(2_093, 'START'), row(13_659, 'DONE', { ms: 11_566 })].join('\n');
  const spans = requestSpans(log, WORLD_PREPARE_ROUTE);
  assert.deepEqual(spans, [{ route: WORLD_PREPARE_ROUTE, n: 7, startMs: T + 2_093, endMs: T + 13_659, ms: 11_566 }]);
  assert.deepEqual(requestSpans(log, '/api/game/import'), []);
  assert.deepEqual(requestSpans(null, WORLD_PREPARE_ROUTE), []);
  const look = (ms, backend, waited = backend ? 20 : 2_000) => ({ atMs: ms, backend, backendAskedAt: T + ms, backendGaveUpAt: T + ms + waited });
  const measured = [look(2_000, true), look(4_000, false), look(8_000, false), look(12_000, true, 1_700), look(14_000, true), look(16_000, true)];
  const accepted = judgeBackendLooks({ samples: measured, spans });
  assert.equal(accepted.ok, true);
  assert.match(accepted.detail, /^2 of 6 looks got no answer while the backend prepared the world data \(\/api\/world-data\/prepare: 14:41:42\.093Z to 14:41:53\.659Z, 11566 ms; limit 30000 ms\); every other look was answered, 2 of them after that request had ended$/u);
  assert.match(accepted.observation, /a known performance limit, not a hang$/u);
  // every look answered: nothing to judge, nothing to note
  assert.deepEqual(judgeBackendLooks({ samples: [look(2_000, true), look(4_000, true)], spans }), { ok: true, detail: '2 of 2', observation: null });
  assert.deepEqual(judgeBackendLooks({ samples: [], spans }), { ok: false, detail: 'no look was taken', observation: null });
  const refused = (samples, withSpans = spans, withLimits = limits) => { const verdict = judgeBackendLooks({ samples, spans: withSpans, limits: withLimits }); assert.equal(verdict.ok, false); assert.equal(verdict.observation, null); return verdict.detail; };
  // 1. EVIDENCE: no record, a look before the request began, a look after it ended, a look with no time on record
  assert.match(refused(measured, []), /records no running preparation/u);
  assert.match(refused([look(0, false, 2_000), look(4_000, false), look(14_000, true)]), /at the look at 0\.0 s the application's log records no running preparation/u);
  assert.match(refused([look(4_000, false), look(14_000, false), look(18_000, true)]), /at the look at 14\.0 s the application's log records no running preparation/u);
  assert.match(refused([{ atMs: 4_000, backend: false }, look(14_000, true)]), /has no time on record/u);
  // 2. A BOUNDED WAIT: the request is still open, or it ran longer than the limit
  assert.match(refused(measured, requestSpans(row(2_093, 'START'), WORLD_PREPARE_ROUTE)), /has not finished/u);
  assert.match(refused(measured, spans, { ...limits, worldPrepareMs: 11_000 }), /ran 11566 ms \(limit 11000 ms\)/u);
  // 3. RECOVERY: no look after the end of the request, or none of them answered
  assert.match(refused([look(2_000, true), look(4_000, false), look(8_000, false)]), /no look after the end of the preparation of the world data \(14:41:53\.659Z\) was answered/u);
  assert.match(refused([look(4_000, false), look(12_000, true, 1_700)]), /no look after the end/u, 'a look asked before the end and answered at the end is not yet the proof of recovery');
});
