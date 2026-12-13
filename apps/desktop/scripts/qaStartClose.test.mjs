// The start / close cycle logic on mocks (a virtual clock, no waiting, no application) and the lifecycle claims on tiny synthetic Node processes (a sleeping `node -e`, never the application).
// Everything runs one after the other; every synthetic process is started by a test and ended by that test, by its own id, in `finally`.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { listIncidents } from './qaIncidents.mjs';
import { LaunchRefused, MIN_GAP_MS, createLaunchGate, foldLedger, spawnDetachedProcess } from './qaLaunchGate.mjs';
import { TIMED_OUT, createRealIo, leaveRunning, runCycles, withTimeout } from './qaStartClose.mjs';
import { START_LIMITS } from './qaStartup.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const BASE = Date.parse('2026-12-11T18:00:00.000Z');

/** A mock of everything the driver touches. Time is virtual: `sleep` only moves the clock. `offsets` are milliseconds after each launch. */
function mock({ offsets = {}, interactiveAfter = 1_200, closeBlocked = false, key = '{"protection":"electron-safeStorage"}', internalQa = false, orphan = false, exitEarlyAfter = null, jump = null, firstLog = true, launchTakes = 0, askResult = true, backendLingers = false, backendStop = 'graceful', failRecord = null, signalAfter = null, refuse = null, gateFolder = null, childLingers = false, ui = null } = {}) {
  let t = BASE;
  let launches = 0;
  let spawnedAt = BASE;
  let closed = false;
  let closedAt = 0;
  let jumped = false;
  const concluded = [];
  const events = [];
  const handles = [];
  const at = (offset, fields) => JSON.stringify({ t: new Date(spawnedAt + offset).toISOString(), up: 0, pid: 5000 + launches, c: 'main', v: '1.2.0', ...fields });
  const io = {
    now: () => t,
    sleep: async (ms) => { t += ms; if (jump && !jumped && t - BASE >= jump.atMs) { jumped = true; t += jump.byMs; } },
    makeUserData: async () => (gateFolder ? path.join(gateFolder, `userdata-${launches + 1}`) : `userdata-${launches + 1}`),
    // The start is asynchronous, as the launch gate's is. With `gateFolder` the REAL gate is used (on this mock's clock, with a process that is only this mock's handle).
    async launch(userData) {
      if (refuse) throw new LaunchRefused(refuse);
      if (gate) { const attempt = await gate.launch({ tool: 'mock-driver', executable: process.execPath, userData }); const handle = handles[handles.length - 1]; return Object.assign(handle, { id: attempt.id, launchCallMs: attempt.launchCallMs, launchBeganAtMs: attempt.launchBeganAtMs, executable: attempt.executable, userData: attempt.userData, tool: attempt.tool, experiment: attempt.experiment, chromiumLog: attempt.chromiumLog }); }
      return makeHandle();
    },
    conclude: async (handle, verdict) => { concluded.push({ pid: handle.pid, ...verdict }); if (gate) return gate.conclude(handle, verdict); return { complete: verdict.complete === true, reasons: verdict.complete === true ? [] : ['the driver did not confirm the complete end of the attempt'], incidentId: verdict.complete === true ? null : 'INC-MOCK', custody: false }; },
    readStartupLog: async () => {
      if (!firstLog) return null;
      const since = t - spawnedAt;
      const lines = [];
      if (offsets.first <= since) lines.push(at(offsets.first, { p: 'ELECTRON_BOOT', s: 'START', processCreatedAt: new Date(spawnedAt + 100).toISOString(), loaderDelayMs: offsets.first - 100 }));
      if (offsets.backendStart <= since) lines.push(at(offsets.backendStart, { p: 'BACKEND_START', s: 'START' }));
      if (offsets.spawned <= since) lines.push(at(offsets.spawned, { p: 'BACKEND_CHILD', s: 'INFO', event: 'spawned', childPid: 9000 + launches, spawnCallMs: offsets.spawned - offsets.backendStart }));
      if (offsets.ready <= since) lines.push(at(offsets.ready, { p: 'BACKEND_READY', s: 'INFO' }));
      if (offsets.windowStart <= since) lines.push(at(offsets.windowStart, { p: 'WINDOW_CREATE', s: 'START' }));
      if (offsets.windowDone <= since) lines.push(at(offsets.windowDone, { p: 'WINDOW_CREATE', s: 'DONE' }));
      if (offsets.renderer <= since) lines.push(at(offsets.renderer, { p: 'RENDERER_READY', s: 'INFO' }));
      if (failRecord) lines.push(at(0, failRecord));
      // The backend's own record of a request of the interface (only with `ui`): it starts right after the renderer is ready and finishes at `requestDoneAfter` (null: never).
      if (ui && offsets.renderer + 100 <= since) lines.push(JSON.stringify({ t: new Date(spawnedAt + offsets.renderer + 100).toISOString(), pid: 9000 + launches, c: 'backend', p: 'REQUEST', s: 'START', route: '/api/game/detect', n: 1 }));
      if (ui && ui.requestDoneAfter !== null && (ui.requestDoneAfter ?? offsets.renderer + 200) <= since) lines.push(JSON.stringify({ t: new Date(spawnedAt + (ui.requestDoneAfter ?? offsets.renderer + 200)).toISOString(), pid: 9000 + launches, c: 'backend', p: 'REQUEST', s: 'DONE', route: '/api/game/detect', n: 1, ms: 100 }));
      // The backend's own record of a long request (only with `ui.prepare`): the preparation of the world data, or another route, from `from` to `to` (null: never finished).
      if (ui?.prepare && ui.prepare.from <= since) lines.push(JSON.stringify({ t: new Date(spawnedAt + ui.prepare.from).toISOString(), pid: 9000 + launches, c: 'backend', p: 'REQUEST', s: 'START', route: ui.prepare.route ?? '/api/world-data/prepare', n: 2 }));
      if (ui?.prepare && ui.prepare.to !== null && ui.prepare.to <= since) lines.push(JSON.stringify({ t: new Date(spawnedAt + ui.prepare.to).toISOString(), pid: 9000 + launches, c: 'backend', p: 'REQUEST', s: 'DONE', route: ui.prepare.route ?? '/api/world-data/prepare', n: 2, ms: ui.prepare.to - ui.prepare.from }));
      // What the application writes about its own end, once it has been asked to close.
      if (closed) {
        const end = closedAt - spawnedAt;
        lines.push(at(end, { p: 'APP_QUIT', s: 'START' }));
        lines.push(at(end, { p: 'APP_PROCESSES', s: 'INFO', event: 'at-quit', processes: `${1000 + launches}:Browser,${9000 + launches}:Utility:DS1TR backend,${7000 + launches}:GPU` }));
        if (backendStop === 'graceful') { lines.push(at(end, { c: 'backend', p: 'BACKEND_SHUTDOWN', s: 'INFO', event: 'closed', ms: 12, interruptedRequests: 0, endedChildren: 0 })); lines.push(at(end, { p: 'BACKEND_STOP', s: 'INFO', event: 'ended', graceful: true, forced: false, code: 0 })); }
        if (backendStop === 'forced') { lines.push(at(end, { p: 'BACKEND_STOP', s: 'FAIL', event: 'forced', forced: true, graceMs: 3000 })); lines.push(at(end, { p: 'BACKEND_STOP', s: 'FAIL', event: 'forced-done', forced: true })); }
        if (backendStop === 'code-1') lines.push(at(end, { p: 'BACKEND_STOP', s: 'FAIL', event: 'ended', graceful: false, forced: false, code: 1 }));
        lines.push(at(end, { p: 'APP_QUIT', s: 'DONE' }));
      }
      return lines.join('\n');
    },
    probe: async () => (t - spawnedAt >= interactiveAfter ? { connection: { apiBase: 'http://127.0.0.1:1', token: 't' }, browserSocket: 'ws://x' } : null),
    // With `ui.silent` the backend gives no answer in that window after the launch, and the look waits its two seconds, as the real one does.
    backendAnswers: async () => { const since = t - spawnedAt; if (ui?.silent && since >= ui.silent.from && since < ui.silent.to) { t += 2_000; return false; } return !closed || orphan; },
    capabilities: async () => ({ internalQa }),
    askClose: async () => { events.push('close asked'); if (!closeBlocked) handles[handles.length - 1].end(); return askResult; },
    processEnded: async (pid) => closed && !(backendLingers && pid === 9000 + launches) && !(childLingers && pid === 7000 + launches),
    readKey: async () => key,
    snapshotTargets: async () => { events.push('snapshot'); return [{ type: 'browser', title: '' }]; },
  };
  // A look at the page (only with `ui`): the driver observes the application before it asks it to close.
  if (ui) io.uiState = async () => {
    events.push('look');
    t += ui.answerMs ?? 0;
    if (ui.error) throw new Error('CDP timeout');
    return { readyState: 'complete', visibility: 'visible', shell: true, main: true, mainChildren: ui.complete === false ? 0 : 3, buttons: 14, textLength: 900, startupError: ui.startupError === true, apiRequests: 2 };
  };
  function makeHandle() {
    launches += 1; spawnedAt = t; closed = false;
    t += launchTakes; // a blocking spawn() moves the clock
    events.push(`launch ${launches}`);
    let resolveExit;
    const exited = new Promise((resolve) => { resolveExit = resolve; });
    const handle = { pid: 1000 + launches, exited, exitCode: () => (closed || (exitEarlyAfter !== null && t - spawnedAt >= exitEarlyAfter) ? 1 : null), unref: () => { handle.unrefCalled = true; }, end: () => { closed = true; closedAt = t; resolveExit({ code: 0 }); }, unrefCalled: false, securitySignal: () => signalAfter !== null && t - spawnedAt >= signalAfter };
    handles.push(handle);
    return handle;
  }
  const gate = gateFolder ? createLaunchGate({ stateFolder: path.join(gateFolder, 'state'), incidentsFolder: path.join(gateFolder, 'state', 'incidents'), clock: () => t, sleep: io.sleep, spawnProcess: () => makeHandle(), hashFile: async () => ({ sha256: 'test', bytes: 1 }), securityLogs: null, watch: false }) : null;
  return { io, events, handles, concluded, gate, launchesOf: () => launches };
}
const NORMAL = { first: 600, backendStart: 650, spawned: 900, ready: 1_000, windowStart: 1_010, windowDone: 1_900, renderer: 1_800 };
const run = (options, cycles = 1, limits = START_LIMITS) => { const m = mock(options); const lines = []; return runCycles({ cycles, io: m.io, limits, report: (line) => lines.push(line) }).then((result) => ({ result, lines, ...m })); };

test('a correct start and close passes, and a second cycle starts only after the first has ended', async () => {
  const { result, events, lines } = await run({ offsets: NORMAL }, 2);
  assert.equal(result.outcome.class, 'PASSED');
  assert.equal(result.incident, null);
  assert.deepEqual(result.leftRunning, []);
  assert.deepEqual(events, ['launch 1', 'close asked', 'launch 2', 'close asked'], 'one launch, its close, then the next launch');
  assert.equal(result.checks.every((check) => check.ok), true);
  assert.equal(result.cycles.length, 2);
  assert.ok(lines.some((line) => /phases: .*first-line/u.test(line)));
});

test('the delayed start of the Stage 2 run (27.7 s and 29.8 s) passes with observations and without an incident', async () => {
  const offsets = { first: 27_757, backendStart: 27_816, spawned: 57_635, ready: 57_744, windowStart: 57_748, windowDone: 59_000, renderer: 58_900 };
  const { result } = await run({ offsets, interactiveAfter: 60_000 });
  assert.equal(result.outcome.class, 'PASSED');
  assert.equal(result.incident, null, 'about 30 s per process is not a STOP by itself');
  assert.equal(result.observations.filter((entry) => /slow phase/u.test(entry)).length, 2);
  assert.ok(result.observations.every((entry) => !/slow phase/u.test(entry) || /not measured/u.test(entry)));
});

test('backend ready but no window: STARTUP_PHASE_TIMEOUT, the backend is not blamed, the application is left running with both ids', async () => {
  const offsets = { first: 600, backendStart: 650, spawned: 900, ready: 1_000, windowStart: 1_010 };
  const { result, events, handles } = await run({ offsets, interactiveAfter: 1e12 });
  assert.equal(result.outcome.class, 'STARTUP_PHASE_TIMEOUT');
  assert.equal(result.incident.kind, 'startup-phase-timeout');
  assert.match(result.outcome.summary, /the backend WAS ready/u);
  assert.doesNotMatch(result.outcome.summary, /not reported ready/u);
  assert.deepEqual(result.leftRunning, [{ role: 'application', pid: 1001 }, { role: 'backend', pid: 9001 }]);
  assert.equal(result.leftHandle, handles[0]);
  assert.equal(handles[0].unrefCalled, false, 'the library only reports; the driver leaves the process');
  assert.deepEqual(events.filter((entry) => entry === 'snapshot'), ['snapshot'], 'one look at the application\'s own debugging endpoint, once');
  assert.equal(result.cycles[0].ready, false);
  assert.ok(result.cycles[0].targets);
});

test('nothing from the application within the first-line limit: SUSPECTED_PROCESS_START_STALL', async () => {
  const { result, events } = await run({ offsets: {}, interactiveAfter: 1e12, firstLog: true });
  assert.equal(result.outcome.class, 'SUSPECTED_PROCESS_START_STALL');
  assert.equal(result.incident.kind, 'suspected-process-start-stall');
  assert.match(result.outcome.summary, /first-line/u);
  assert.deepEqual(result.leftRunning, [{ role: 'application', pid: 1001 }]);
  assert.equal(events.includes('snapshot'), false, 'a suspected process-start stall asks nothing more of the machine: no DevTools snapshot');
});

test('a backend spawn that does not return in its limit is a suspected process start stall; the cycle count does not matter', async () => {
  const offsets = { first: 600, backendStart: 650 };
  const { result, launchesOf } = await run({ offsets, interactiveAfter: 1e12 }, 3);
  assert.equal(result.outcome.class, 'SUSPECTED_PROCESS_START_STALL');
  assert.match(result.outcome.summary, /backend-spawn/u);
  assert.equal(launchesOf(), 1, 'no second cycle after a stop');
});

test('the total start limit is separate and is reported as such', async () => {
  const offsets = { first: 600, backendStart: 650, spawned: 900, ready: 1_000, windowStart: 1_010, windowDone: 1_900, renderer: 1_800 };
  const { result } = await run({ offsets, interactiveAfter: 1e12 }, 1, { ...START_LIMITS, windowMs: 1e12, interactiveMs: 1e12, totalMs: 20_000 });
  assert.equal(result.outcome.class, 'STARTUP_PHASE_TIMEOUT');
  assert.match(result.outcome.summary, /total start limit/u);
});

test('a close that does not end: CLOSE_BLOCKED, the application is left running and nothing is ended by the library', async () => {
  const { result, handles } = await run({ offsets: NORMAL, closeBlocked: true }, 2, { ...START_LIMITS, closeMs: 40 });
  assert.equal(result.outcome.class, 'CLOSE_BLOCKED');
  assert.equal(result.incident.kind, 'close-blocked');
  assert.deepEqual(result.leftRunning, [{ role: 'application', pid: 1001 }, { role: 'backend', pid: 9001 }]);
  assert.equal(handles.length, 1, 'no second cycle');
  assert.equal(handles[0].exitCode(), null, 'the library did not end it');
});

test('the application that ends by itself before it is ready is a TEST_FAILED, with nothing left running and no incident', async () => {
  const { result } = await run({ offsets: { first: 600 }, interactiveAfter: 1e12, exitEarlyAfter: 2_000 });
  assert.equal(result.outcome.class, 'TEST_FAILED');
  assert.equal(result.incident, null);
  assert.deepEqual(result.leftRunning, []);
  assert.match(result.outcome.summary, /ended by itself/u);
});

test('a failed functional check is TEST_FAILED (not a stop), after a controlled close', async () => {
  const wrapped = await run({ offsets: NORMAL, key: '{"key":"plain"}' }, 2);
  assert.equal(wrapped.result.outcome.class, 'TEST_FAILED');
  assert.equal(wrapped.result.incident, null);
  assert.deepEqual(wrapped.events, ['launch 1', 'close asked'], 'closed in control, and no second cycle after a failure');
  const internal = await run({ offsets: NORMAL, internalQa: true });
  assert.equal(internal.result.outcome.class, 'TEST_FAILED');
});

test('a backend that still answers after the application ended is not a failed check only: the end of the attempt is NOT CONFIRMED, which stops every later start', async () => {
  const orphan = await run({ offsets: NORMAL, orphan: true }, 3);
  assert.equal(orphan.result.outcome.class, 'ATTEMPT_NOT_CONCLUDED');
  assert.equal(orphan.result.incident.kind, 'attempt-not-concluded');
  assert.deepEqual(orphan.result.checks.filter((check) => !check.ok).map((check) => check.name.replace(/^cycle 1: /u, '')), ['the backend no longer answers (no orphan)']);
  assert.equal(orphan.launchesOf(), 1, 'no second start');
  assert.equal(orphan.concluded[0].complete, false);
  assert.match(orphan.result.outcome.summary, /Nothing was ended by this driver/u);
});

test('a spawn() that blocks is a process-creation stall (phase "launch"), never mistaken for the driver\'s own polling standing still', async () => {
  const long = await run({ offsets: NORMAL, launchTakes: 100_000 });
  assert.equal(long.result.outcome.class, 'SUSPECTED_PROCESS_START_STALL');
  assert.match(long.result.outcome.summary, /phase "launch"/u);
  assert.deepEqual(long.result.leftRunning, [{ role: 'application', pid: 1001 }]);
  const slow = await run({ offsets: NORMAL, launchTakes: 30_000, interactiveAfter: 31_500 });
  assert.equal(slow.result.outcome.class, 'PASSED', 'a launch call of 30 s is an observation');
  assert.ok(slow.result.observations.some((entry) => /launch call itself took 30\.0 s/u.test(entry)));
});

test('the driver\'s own polling standing still is a suspected system stall (a STOP), not a slow start', async () => {
  const { result } = await run({ offsets: { first: 600 }, interactiveAfter: 1e12, jump: { atMs: 3_000, byMs: 120_000 } });
  assert.equal(result.outcome.class, 'SUSPECTED_SYSTEM_STALL');
  assert.equal(result.incident.kind, 'suspected-system-stall');
  assert.deepEqual(result.leftRunning, [{ role: 'application', pid: 1001 }]);
});

test('a short hiccup of the driver is an observation only', async () => {
  const { result } = await run({ offsets: NORMAL, jump: { atMs: 100, byMs: 8_000 } });
  assert.equal(result.outcome.class, 'PASSED');
  assert.ok(result.observations.some((entry) => /polling was .* late/u.test(entry)));
});

test('a missing startup log does not hide a ready application, but then neither the way the backend stopped nor the end of its process can be confirmed: nothing is claimed', async () => {
  const { lines, result } = await run({ offsets: NORMAL, firstLog: false });
  assert.equal(result.outcome.class, 'ATTEMPT_NOT_CONCLUDED');
  assert.deepEqual(result.checks.filter((check) => !check.ok).map((check) => check.name.replace(/^cycle 1: /u, '')), ['the backend stopped on request by itself with exit code 0 (not ended by force)', 'the application recorded the beginning and the end of its own quit', 'the backend process has ended']);
  assert.equal(result.checks[0].ok, true, 'the application did start and expose its backend: the page and the backend decide that');
  assert.ok(lines.some((line) => /^OUTCOME  ATTEMPT_NOT_CONCLUDED/u.test(line)));
});

// ---- the lifecycle on real, tiny synthetic processes ----

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** Ends a synthetic process this test started, only if it is alive right now (the synthetic processes also end by themselves after 15 s, so nothing outlives a test run that crashed). */
const kill = (pid) => { if (alive(pid)) { try { process.kill(pid); } catch { /* already gone */ } } };

/** Starts a synthetic QA driver (a script that uses the library's real launcher on a sleeping `node -e`) and returns it with the id of the synthetic application it started. */
async function startSyntheticDriver(directory, mode) {
  const script = path.join(directory, 'driver.mjs');
  const library = pathToFileURL(path.join(here, 'qaStartClose.mjs')).href;
  const gateLibrary = pathToFileURL(path.join(here, 'qaLaunchGate.mjs')).href;
  await writeFile(script, `
import { spawn } from 'node:child_process';
import { leaveRunning, withTimeout } from ${JSON.stringify(library)};
import { spawnDetachedProcess as launchDetached } from ${JSON.stringify(gateLibrary)};
const mode = process.argv[2];
let app;
if (mode === 'attached') { const child = spawn(process.execPath, ['-e', 'setTimeout(()=>{},15000)'], { stdio: 'ignore', windowsHide: true }); child.unref(); app = { pid: child.pid }; }
else app = launchDetached(process.execPath, ['-e', 'setTimeout(()=>{},15000)']);
console.log('APP ' + app.pid);
if (mode === 'leave') { await withTimeout(new Promise(() => {}), 150); leaveRunning(app); }
if (mode === 'hang') setTimeout(() => process.exit(0), 20000);
`);
  const driver = spawn(process.execPath, [script, mode], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  const exited = new Promise((resolve) => { driver.once('exit', (code) => resolve(code)); });
  const appPid = await new Promise((resolve, reject) => {
    let text = '';
    const timer = setTimeout(() => reject(new Error('the synthetic driver did not report its application')), 10_000);
    driver.stdout.on('data', (chunk) => { text += chunk; const match = /APP (\d+)/u.exec(text); if (match) { clearTimeout(timer); resolve(Number(match[1])); } });
  });
  return { driver, exited, appPid };
}

test('FAIL with the application left for inspection: the driver ends BY ITSELF, the application keeps running, nothing killed it', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-lifecycle-'));
  let started;
  try {
    started = await startSyntheticDriver(directory, 'leave');
    const code = await withTimeout(started.exited, 15_000);
    assert.notEqual(code, TIMED_OUT, 'the driver did not end by itself: a handle is still keeping it alive');
    assert.equal(code, 0);
    await pause(500);
    assert.equal(alive(started.appPid), true, 'the application left for inspection is still running after the driver ended');
  } finally { if (started) { kill(started.appPid); kill(started.driver.pid); } await rm(directory, { recursive: true, force: true }); }
});

test('control: without leaveRunning the application\'s handle keeps its driver alive (so unref is what ends it)', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-lifecycle-'));
  let started;
  try {
    started = await startSyntheticDriver(directory, 'plain');
    assert.equal(await withTimeout(started.exited, 1_500), TIMED_OUT, 'the driver is still waiting for a child it did not release');
  } finally { if (started) { kill(started.driver.pid); kill(started.appPid); } await rm(directory, { recursive: true, force: true }); }
});

test('the runner stopping a hung driver by its own id (no tree) leaves the detached application running', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-lifecycle-'));
  let started;
  try {
    started = await startSyntheticDriver(directory, 'hang');
    assert.equal(alive(started.driver.pid), true);
    process.kill(started.driver.pid); // what final-qa.mjs does at its limit: this one id, no /T
    assert.notEqual(await withTimeout(started.exited, 10_000), TIMED_OUT);
    await pause(500);
    assert.equal(alive(started.appPid), true, 'the application survived the end of its driver');
  } finally { if (started) { kill(started.appPid); kill(started.driver.pid); } await rm(directory, { recursive: true, force: true }); }
});

test('why the application is started detached: a child in the ordinary job of its parent ends with the parent (Windows)', { skip: process.platform !== 'win32' }, async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-lifecycle-'));
  let started;
  try {
    started = await startSyntheticDriver(directory, 'attached');
    assert.notEqual(await withTimeout(started.exited, 10_000), TIMED_OUT);
    await pause(700);
    assert.equal(alive(started.appPid), false, 'an attached child does not outlive its driver: nothing could be left for inspection');
  } finally { await rm(directory, { recursive: true, force: true }); } // nothing to end: the driver and its attached child are both gone
});

test('the launcher is detached and the driver ends every path through one explicit exit', async () => {
  const library = await readFile(path.join(here, 'qaStartClose.mjs'), 'utf8');
  assert.match(await readFile(path.join(here, 'qaLaunchGate.mjs'), 'utf8'), /spawn\(command, args, \{ stdio: 'ignore', detached: true/u);
  assert.doesNotMatch(library, /node:child_process/u, 'the cycle library creates no process: the launch gate does');
  const driver = await readFile(path.join(here, 'startCloseCycles.mjs'), 'utf8');
  assert.match(driver, /const exitNow = /u);
  assert.match(driver, /leaveRunning\(result\.leftHandle\)/u);
  assert.doesNotMatch(driver, /taskkill|process\.kill|Get-Process|tasklist|Stop-Process/u, 'the driver never ends or looks for a process');
  // The only use of process.kill is signal 0: an existence probe of one known id, which ends nothing and lists nothing.
  assert.equal((library.match(/process\.kill\(/gu) ?? []).length, 1);
  assert.match(library, /process\.kill\(pid, 0\)/u);
  assert.doesNotMatch(library.replace('process.kill(pid, 0)', ''), /taskkill|process\.kill|Get-Process|tasklist|Stop-Process/u);
  assert.match(driver, /LAUNCHED  cycle \$\{entry\.cycle\} application \$\{entry\.pid\}/u, 'every started application is written down at once (synchronously)');
  assert.match(driver, /kind: 'driver-crashed'/u, 'a crashed or interrupted driver opens an incident that names the applications it started');
  assert.match(driver, /usage: startCloseCycles\.mjs <the unpacked app folder/u, 'the application is a required argument: no default into the repository');
});

test('a launcher the test started can be ended by id, and withTimeout leaves no timer behind', async () => {
  const handle = spawnDetachedProcess(process.execPath, ['-e', 'setTimeout(()=>{},60000)']);
  try {
    assert.equal(handle.exitCode(), null);
    assert.equal(await withTimeout(handle.exited, 200), TIMED_OUT);
    assert.equal(await withTimeout(Promise.resolve('fast'), 60_000), 'fast', 'a 60 s timer that lost the race is cleared (this test would otherwise keep the runner alive)');
  } finally { kill(handle.pid); await withTimeout(handle.exited, 5_000); }
  assert.notEqual(handle.exitCode(), null);
  assert.equal(await readFile(path.join(here, 'qaStartClose.mjs'), 'utf8').then((text) => text.length > 0), true);
});

test('a close request that was not confirmed as delivered, although the process ended, is a FAILED check and never PASSED (no PASSED with failed: 1)', async () => {
  const { result, lines } = await run({ offsets: NORMAL, askResult: false });
  assert.equal(result.outcome.class, 'TEST_FAILED');
  assert.equal(result.checks.filter((check) => !check.ok).length, 1);
  assert.match(result.checks.find((check) => !check.ok).name, /ended after a close request/u);
  assert.equal(lines.some((line) => /OUTCOME\s+PASSED/u.test(line)), false);
  assert.deepEqual(result.leftRunning, [], 'the application did end: nothing is left running');
});

test('a backend process that is still alive after the application ended fails the cycle, and a backend id that is not in the startup log cannot be confirmed', async () => {
  const lingering = await run({ offsets: NORMAL, backendLingers: true });
  assert.equal(lingering.result.outcome.class, 'ATTEMPT_NOT_CONCLUDED');
  assert.match(lingering.result.checks.find((check) => !check.ok).name, /backend process has ended/u);
  assert.deepEqual(lingering.result.leftRunning, [{ role: 'backend', pid: 9001 }], 'the process that is still there is named; nothing ended it');
  const unknown = await run({ offsets: { ...NORMAL, spawned: undefined } });
  assert.equal(unknown.result.outcome.class, 'ATTEMPT_NOT_CONCLUDED', 'an end that cannot be confirmed is not confirmed');
  assert.match(unknown.result.checks.find((check) => !check.ok).detail, /not in the startup log/u);
  assert.match(unknown.result.outcome.summary, /backend process id is not known/u);
  const child = await run({ offsets: NORMAL, childLingers: true });
  assert.equal(child.result.outcome.class, 'ATTEMPT_NOT_CONCLUDED');
  assert.match(child.result.checks.find((check) => !check.ok).name, /nothing else of the application is left/u);
});

test('the outcome PASSED and the failed-check count agree in every passing run', async () => {
  const { result } = await run({ offsets: NORMAL }, 3);
  assert.equal(result.outcome.class, 'PASSED');
  assert.equal(result.checks.filter((check) => !check.ok).length, 0);
  assert.equal(result.checks.filter((check) => /backend process has ended/u.test(check.name)).length, 3);
});

// ---- the end of the backend, the security product's stop signal, and the launch gate ----

test('a backend that had to be ENDED BY FORCE is never a PASS, even when everything else of the cycle is correct (the E06 cycles 1 and 2)', async () => {
  const forced = await run({ offsets: NORMAL, backendStop: 'forced' }, 3);
  assert.equal(forced.result.outcome.class, 'TEST_FAILED');
  const failed = forced.result.checks.filter((check) => !check.ok).map((check) => check.name.replace(/^cycle 1: /u, ''));
  assert.deepEqual(failed, ['the backend stopped on request by itself with exit code 0 (not ended by force)', 'the application recorded no failure']);
  assert.match(forced.result.checks.find((check) => !check.ok).detail, /ENDED BY FORCE/u);
  assert.equal(forced.launchesOf(), 1, 'no second cycle after a failed one');
  assert.equal(forced.lines.some((line) => /OUTCOME\s+PASSED/u.test(line)), false);
  assert.equal(forced.concluded[0].complete, true, 'the processes did end: the attempt is concluded, the cycle is failed');
  assert.equal(forced.result.incident, null, 'a failed check of an application that ended completely is not an incident');
});

test('a backend that ended with a non-zero exit code after the stop request, or left no record of how it stopped, is not a PASS either', async () => {
  const code = await run({ offsets: NORMAL, backendStop: 'code-1' });
  assert.equal(code.result.outcome.class, 'TEST_FAILED');
  assert.match(code.result.checks.find((check) => !check.ok).detail, /exit code 1/u);
  const silent = await run({ offsets: NORMAL, backendStop: 'none' });
  assert.equal(silent.result.outcome.class, 'TEST_FAILED');
  assert.match(silent.result.checks.find((check) => !check.ok).detail, /no record of how its backend stopped/u);
});

test('any failure record of the application fails the cycle (an unclean end of one of its processes is not hidden)', async () => {
  const gone = await run({ offsets: NORMAL, failRecord: { p: 'CHILD_PROCESS_GONE', s: 'FAIL', type: 'Utility', reason: 'crashed', name: 'Network Service' } });
  assert.equal(gone.result.outcome.class, 'TEST_FAILED');
  assert.match(gone.result.checks.find((check) => !check.ok).detail, /CHILD_PROCESS_GONE \(crashed Utility Network Service\)/u);
  const clean = await run({ offsets: NORMAL, failRecord: { p: 'CHILD_PROCESS_GONE', s: 'INFO', type: 'Utility', reason: 'clean-exit' } });
  assert.equal(clean.result.outcome.class, 'PASSED', 'a clean end of a child process is information');
});

test('the stop signal of the security product: SECURITY_SANDBOX_SIGNAL, the application is left as it is, and NOTHING more is asked of it or of the machine', async () => {
  const { result, events, handles, concluded, launchesOf } = await run({ offsets: NORMAL, signalAfter: 700, interactiveAfter: 1e12 }, 3);
  assert.equal(result.outcome.class, 'SECURITY_SANDBOX_SIGNAL');
  assert.equal(result.incident.kind, 'security-sandbox-signal');
  assert.deepEqual(events, ['launch 1'], 'no close request, no snapshot of the debugging endpoint');
  assert.equal(handles[0].exitCode(), null, 'nothing ended it');
  assert.deepEqual(result.leftRunning, [{ role: 'application', pid: 1001 }]);
  assert.equal(launchesOf(), 1);
  assert.equal(concluded[0].complete, false);
  assert.equal(concluded[0].incident.kind, 'security-sandbox-signal');
});

test('the stop signal that is already there when the launch call returns (a call the product held) wins over the launch stall', async () => {
  const { result } = await run({ offsets: NORMAL, signalAfter: 0, launchTakes: 122_000 });
  assert.equal(result.outcome.class, 'SECURITY_SANDBOX_SIGNAL');
});

test('a start the launch gate refuses: LAUNCH_REFUSED, nothing started, the reasons are in the result, and it is not an incident of its own', async () => {
  const { result, launchesOf, concluded } = await run({ offsets: NORMAL, refuse: [{ code: 'open-incident', text: 'incident INC-X is unresolved' }, { code: 'stop-file', text: 'a STOP file exists' }] }, 3);
  assert.equal(result.outcome.class, 'LAUNCH_REFUSED');
  assert.equal(result.incident, null);
  assert.deepEqual(result.refusals.map((entry) => entry.code), ['open-incident', 'stop-file']);
  assert.equal(launchesOf(), 0);
  assert.deepEqual(concluded, []);
  assert.match(result.outcome.summary, /nothing was started/u);
});

test('what the gate says about the end is final: an end it does not accept as complete turns a passing cycle into ATTEMPT_NOT_CONCLUDED, and its stop signal into SECURITY_SANDBOX_SIGNAL', async () => {
  const open = mock({ offsets: NORMAL });
  open.io.conclude = async () => ({ complete: false, reasons: ['the security product has not reported the end of scan 77'], incidentId: 'INC-20261212T000000Z-aaaa', custody: false });
  const first = await runCycles({ cycles: 3, io: open.io });
  assert.equal(first.outcome.class, 'ATTEMPT_NOT_CONCLUDED');
  assert.equal(first.incidentId, 'INC-20261212T000000Z-aaaa');
  assert.match(first.outcome.summary, /scan 77/u);
  assert.equal(open.launchesOf(), 1);
  const custody = mock({ offsets: NORMAL });
  custody.io.conclude = async () => ({ complete: false, reasons: ['the security product did not report the end of its analysis of the executable under test within 90 s (state TIMEOUT)'], incidentId: 'INC-20261212T000001Z-bbbb', custody: true });
  const second = await runCycles({ cycles: 3, io: custody.io });
  assert.equal(second.outcome.class, 'SECURITY_SANDBOX_SIGNAL');
  assert.equal(second.incident.kind, 'security-sandbox-signal');
  assert.equal(custody.launchesOf(), 1);
  const broken = mock({ offsets: NORMAL });
  broken.io.conclude = async () => { throw new Error('the ledger cannot be written'); };
  const third = await runCycles({ cycles: 2, io: broken.io });
  assert.equal(third.outcome.class, 'ATTEMPT_NOT_CONCLUDED', 'an end that could not be recorded is not a recorded end');
});

test('THREE CYCLES THROUGH THE REAL GATE: every start is at least 90 s after the recorded end of the previous one (the E06 run had 1.3 s), and every attempt is on the ledger', async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-gate-cycles-'));
  try {
    const m = mock({ offsets: NORMAL, gateFolder: folder });
    const result = await runCycles({ cycles: 3, io: m.io });
    assert.equal(result.outcome.class, 'PASSED');
    const ledger = foldLedger(await readFile(m.gate.files.ledger, 'utf8'));
    assert.equal(ledger.attempts.length, 3);
    assert.equal(ledger.damaged, 0);
    for (let index = 1; index < 3; index += 1) {
      const gap = Date.parse(ledger.attempts[index].begin.at) - Date.parse(ledger.attempts[index - 1].end.at);
      assert.ok(gap >= MIN_GAP_MS, `start ${index + 1} came ${gap} ms after the end of start ${index}`);
    }
    assert.ok(ledger.attempts.every((attempt) => attempt.end.complete === true && attempt.end.outcome === 'PASSED' && attempt.spawned.pid > 0));
    assert.deepEqual(result.attempts.map((attempt) => attempt.complete), [true, true, true]);
    assert.deepEqual(await listIncidents(path.join(folder, 'state', 'incidents')), []);
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test('through the real gate: a cycle whose end is not confirmed opens the incident that names the attempt, and the next start (another run, another driver) is refused', async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-gate-cycles-'));
  try {
    const first = mock({ offsets: NORMAL, gateFolder: folder, backendLingers: true });
    const result = await runCycles({ cycles: 3, io: first.io });
    assert.equal(result.outcome.class, 'ATTEMPT_NOT_CONCLUDED');
    const incidents = await listIncidents(path.join(folder, 'state', 'incidents'));
    assert.equal(incidents.length, 1);
    assert.equal(incidents[0].kind, 'attempt-not-concluded');
    assert.equal(incidents[0].id, result.incidentId);
    assert.equal(incidents[0].evidence.launchId, result.attempts[0].id);
    // a second run with its own mock but the SAME state folder, much later
    const second = mock({ offsets: NORMAL, gateFolder: folder });
    await second.io.sleep(24 * 3_600_000);
    const later = await runCycles({ cycles: 1, io: second.io });
    assert.equal(later.outcome.class, 'LAUNCH_REFUSED');
    assert.ok(later.refusals.some((entry) => entry.code === 'open-incident'));
    assert.ok(later.refusals.some((entry) => entry.code === 'attempt-incomplete'));
    assert.equal(second.launchesOf(), 0);
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test('the real input and output cannot be made without the launch gate, and it hands the gate the tool, the experiment and the folder of this start\'s own logs', async () => {
  assert.throws(() => createRealIo({ executable: process.execPath, userDataRoot: os.tmpdir() }), /needs the launch gate/u);
  const asked = [];
  const io = createRealIo({ gate: { launch: async (request) => { asked.push(request); return { id: 'L-1' }; }, conclude: async (_handle, verdict) => verdict }, tool: 'a-tool', executable: process.execPath, userDataRoot: os.tmpdir(), logFolder: 'C:\\logs', experiment: 'E-1', incidentDetails: () => ({ runId: 'R-1' }) });
  await io.launch('C:\\data');
  assert.deepEqual(asked, [{ tool: 'a-tool', executable: process.execPath, userData: 'C:\\data', experiment: 'E-1', purpose: null, logFolder: 'C:\\logs' }]);
  assert.deepEqual(await io.conclude({}, { complete: false, incident: { kind: 'close-blocked' } }), { complete: false, incident: { kind: 'close-blocked', runId: 'R-1' } });
  const source = await readFile(path.join(here, 'qaStartClose.mjs'), 'utf8');
  assert.doesNotMatch(source, /remote-debugging-port=\$\{|Math\.random/u, 'no driver picks a debugging port');
});

test('ONLY THE LAUNCH GATE STARTS THE APPLICATION: no other tool creates a detached process, passes a user data folder to one, or builds a gate of its own', async () => {
  const repository = path.resolve(here, '..', '..', '..');
  const folders = [here, path.join(repository, 'tools', 'release'), path.join(repository, '.workspace', 'tools')];
  const seen = [];
  for (const folder of folders) {
    let names = [];
    try { names = await readdir(folder); } catch { continue; } // the local tools folder exists only on a development machine
    for (const name of names.filter((entry) => /\.(mjs|js|cjs)$/u.test(entry) && !/\.test\.mjs$/u.test(entry))) {
      if (folder === here && name === 'qaLaunchGate.mjs') continue;
      const code = (await readFile(path.join(folder, name), 'utf8')).split(/\r?\n/u).filter((line) => !line.trimStart().startsWith('//') && !line.trimStart().startsWith('*')).join('\n');
      seen.push(name);
      assert.doesNotMatch(code, /detached:\s*true/u, `${name}: creates a detached process`);
      assert.doesNotMatch(code, /launchDetached|spawnDetachedProcess/u, `${name}: starts a process outside the gate`);
      assert.doesNotMatch(code, /createLaunchGate\s*\(/u, `${name}: builds a launch gate of its own (the tools use productionLaunchGate(), which takes no argument)`);
      // (a tool that only writes a shortcut for a person to start by hand creates no process and is not a start by a tool)
      assert.equal(/--user-data-dir=/u.test(code) && /\bspawn\(|\bexecFile\(|\bexec\(/u.test(code), false, `${name}: passes a user data folder to a process it starts itself`);
      assert.doesNotMatch(code, /productionLaunchGate\s*\(\s*[^)\s]/u, `${name}: passes an argument to the gate`);
    }
  }
  assert.ok(seen.includes('startCloseCycles.mjs') && seen.includes('packagedStorageQa.mjs'));
  // The earlier PowerShell harnesses that started the application by themselves are retired: they end before their first command.
  const diagnostics = path.join(repository, 'tools', 'diagnostics');
  const retired = [];
  for (const name of (await readdir(diagnostics)).filter((entry) => entry.endsWith('.ps1'))) {
    const script = await readFile(path.join(diagnostics, name), 'utf8');
    if (!/--user-data-dir=/u.test(script)) continue;
    retired.push(name);
    const guard = script.indexOf("Write-Error 'RETIRED: this harness starts the application outside the launch gate");
    assert.ok(guard > 0 && /^exit 3\r?$/mu.test(script.slice(guard, guard + 400)), `${name}: starts the application and is not retired`);
    assert.ok(guard < script.search(/Start-Process|Add-Type|New-Item|Remove-Item/u), `${name}: does something before it refuses`);
  }
  assert.deepEqual(retired.sort(), ['fresh-hash-matrix.ps1', 'repeated-launch-test.ps1', 'startup-probe.ps1']);
  for (const name of ['startCloseCycles.mjs', 'packagedStorageQa.mjs']) assert.match(await readFile(path.join(here, name), 'utf8'), /productionLaunchGate\(\)/u);
  void mkdir;
});

// ---------------------------------------------------------------- the observation before the close request
test('with a page to look at, the application is observed for at least the dwell time before it is asked to close', async () => {
  const { result, events } = await run({ offsets: NORMAL, ui: {} });
  assert.equal(result.outcome.class, 'PASSED');
  const looks = events.filter((entry) => entry === 'look').length;
  assert.equal(looks, START_LIMITS.dwellMs / START_LIMITS.dwellPollMs, 'one look per interval for the whole dwell time');
  assert.ok(events.indexOf('close asked') > events.lastIndexOf('look'), 'the close request comes after the last look');
  for (const name of [/stayed open and its interface answered every look/u, /the interface is complete/u, /the backend answered every look/u, /first requests of the interface have finished/u, /recorded the beginning and the end of its own quit/u]) assert.ok(result.checks.some((check) => name.test(check.name) && check.ok), String(name));
});

test('an interface that is not complete fails the cycle; the application is still closed and its end confirmed', async () => {
  const { result, events, concluded } = await run({ offsets: NORMAL, ui: { complete: false } });
  assert.equal(result.outcome.class, 'TEST_FAILED');
  assert.ok(result.checks.some((check) => /the interface is complete/u.test(check.name) && !check.ok && /0 part/u.test(check.detail)));
  assert.ok(events.includes('close asked'));
  assert.equal(concluded[0].complete, true);
  assert.equal(result.incident, null);
});

test('a shown startup error and a look without an answer each fail the observation', async () => {
  const shown = await run({ offsets: NORMAL, ui: { startupError: true } });
  assert.equal(shown.result.outcome.class, 'TEST_FAILED');
  assert.ok(shown.result.checks.some((check) => /the interface is complete/u.test(check.name) && !check.ok));
  const silent = await run({ offsets: NORMAL, ui: { error: true } });
  assert.equal(silent.result.outcome.class, 'TEST_FAILED');
  assert.ok(silent.result.checks.some((check) => /answered every look/u.test(check.name) && !check.ok && /got no answer/u.test(check.detail)));
  const slow = await run({ offsets: NORMAL, ui: { answerMs: START_LIMITS.uiAnswerMs + 1_000 } });
  assert.ok(slow.result.checks.some((check) => /answered every look/u.test(check.name) && !check.ok && /limit/u.test(check.detail)));
});

test('a request of the interface that never finishes: the observation goes on to its maximum and the cycle fails', async () => {
  const { result, events } = await run({ offsets: NORMAL, ui: { requestDoneAfter: null } });
  assert.equal(result.outcome.class, 'TEST_FAILED');
  assert.equal(events.filter((entry) => entry === 'look').length, START_LIMITS.dwellMaxMs / START_LIMITS.dwellPollMs);
  assert.ok(result.checks.some((check) => /first requests of the interface have finished/u.test(check.name) && !check.ok && /still open: \/api\/game\/detect/u.test(check.detail)));
});

test('a request that finishes late extends the observation until the counts have been quiet', async () => {
  const lateDone = NORMAL.renderer + 30_000;
  const { result, events } = await run({ offsets: NORMAL, ui: { requestDoneAfter: lateDone } });
  assert.equal(result.outcome.class, 'PASSED');
  const looks = events.filter((entry) => entry === 'look').length;
  assert.ok(looks * START_LIMITS.dwellPollMs >= 30_000 + START_LIMITS.quietMs - START_LIMITS.dwellPollMs && looks < START_LIMITS.dwellMaxMs / START_LIMITS.dwellPollMs, `${looks} looks`);
});

test('the security stop signal during the observation: nothing more is asked, no close request, the application is left as it is', async () => {
  const { result, events, concluded } = await run({ offsets: NORMAL, ui: {}, signalAfter: 9_000 });
  assert.equal(result.outcome.class, 'SECURITY_SANDBOX_SIGNAL');
  assert.equal(events.includes('close asked'), false);
  assert.equal(concluded[0].complete, false);
  assert.deepEqual(result.leftRunning, [{ role: 'application', pid: 1001 }, { role: 'backend', pid: 9001 }]);
});

test('the driver standing still during the observation is a suspected system stall: no close request, left running', async () => {
  const { result, events } = await run({ offsets: NORMAL, ui: {}, jump: { atMs: 9_000, byMs: START_LIMITS.loopStallMs + 30_000 } });
  assert.equal(result.outcome.class, 'SUSPECTED_SYSTEM_STALL');
  assert.match(result.outcome.summary, /while it observed the started application/u);
  assert.equal(events.includes('close asked'), false);
  assert.equal(result.incident.kind, 'suspected-system-stall');
});

test('a missing record of the end of the quit fails the cycle', async () => {
  const m = mock({ offsets: NORMAL });
  const read = m.io.readStartupLog;
  m.io.readStartupLog = async () => (await read()).split('\n').filter((line) => !/"APP_QUIT","s":"DONE"/u.test(line)).join('\n');
  const result = await runCycles({ cycles: 1, io: m.io, limits: START_LIMITS, report: () => {} });
  assert.equal(result.outcome.class, 'TEST_FAILED');
  assert.ok(result.checks.some((check) => /beginning and the end of its own quit/u.test(check.name) && !check.ok && /DONE MISSING/u.test(check.detail)));
});

test('the real input and output can look at the page (the observation is not skipped for a real application)', () => {
  const io = createRealIo({ gate: { launch: async () => ({}), conclude: async () => ({}) }, tool: 'a-tool', executable: process.execPath, userDataRoot: os.tmpdir() });
  assert.equal(typeof io.uiState, 'function');
  assert.ok(START_LIMITS.dwellMs >= 15_000 && START_LIMITS.dwellMaxMs >= START_LIMITS.dwellMs + START_LIMITS.quietMs);
});

test('ONE SESSION ONLY: the start-up log a driver reads holds the lines of the PRESENT start of the folder; the lines of earlier starts in the same folder (a copied profile, a second start) never reach it, and a folder with no start on record is not read at all', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-session-'));
  try {
    const userData = path.join(root, 'profile');
    await mkdir(path.join(userData, 'logs'), { recursive: true });
    const line = (ms, p, s, extra = {}) => JSON.stringify({ t: new Date(ms).toISOString(), p, s, ...extra });
    // an old session of five weeks ago with its own process ids (what a copied profile brings with it), then the present one
    const old = [line(BASE - 3_000_000_000, 'ELECTRON_BOOT', 'START', { pid: 111 }), line(BASE - 3_000_000_000 + 900, 'BACKEND_SPAWN', 'DONE', { pid: 40008 }), line(BASE - 2_999_990_000, 'APP_QUIT', 'DONE')];
    await writeFile(path.join(userData, 'logs', 'startup.log'), old.join('\r\n') + '\r\n');
    let ledgerStart = null;
    const gate = { launch: async () => ({ id: 'L-1', launchBeganAtMs: BASE }), conclude: async () => ({}), sessionStartMs: () => ledgerStart };
    const io = createRealIo({ gate, tool: 'a-tool', executable: process.execPath, userDataRoot: root });
    assert.equal(await io.readStartupLog(userData), null, 'no start of this folder is on record: the lines of an unknown session are not analysed');
    await io.launch(userData);
    assert.equal(await io.readStartupLog(userData), '', 'the present start has written nothing yet: nothing of the old session is returned');
    const mine = [line(BASE + 700, 'ELECTRON_BOOT', 'START', { pid: 33204 }), line(BASE + 1_900, 'BACKEND_SPAWN', 'DONE', { pid: 21228 })];
    await writeFile(path.join(userData, 'logs', 'startup.log'), [...old, ...mine].join('\r\n') + '\r\n');
    assert.equal(await io.readStartupLog(userData), mine.join('\n'));
    assert.equal(await io.readStartupLog(userData.toUpperCase()), mine.join('\n'), 'the folder is compared as Windows compares paths');
    // a tool that asked the gate itself for the start (the packaged storage QA restarts a folder): the gate's own record of the beginning is the limit, and the later one counts
    const other = createRealIo({ gate, tool: 'a-tool', executable: process.execPath, userDataRoot: root });
    assert.equal(await other.readStartupLog(userData), null);
    ledgerStart = BASE + 1_000;
    assert.equal(await other.readStartupLog(userData), mine[1]);
    assert.equal(await io.readStartupLog(userData), mine[1], 'a later start of the same folder moves the limit forward');
    assert.equal(await io.readStartupLog(path.join(root, 'no-such-folder')), null);
  } finally { await rm(root, { recursive: true, force: true }); }
});

// ---------------------------------------------------------------- an unanswered look at the backend (owner decision of 2026-12-13)
const backendCheck = (result) => result.checks.find((check) => /the backend answered every look/u.test(check.name));

test('a backend that does not answer WHILE it prepares the world data passes only with the record of that request, its end within the limit, and answered looks after it', async () => {
  const { result, events } = await run({ offsets: NORMAL, ui: { prepare: { from: 3_000, to: 14_600 }, silent: { from: 3_000, to: 14_600 } } });
  assert.equal(result.outcome.class, 'PASSED');
  const check = backendCheck(result);
  assert.equal(check.ok, true);
  assert.match(check.detail, /looks got no answer while the backend prepared the world data \(\/api\/world-data\/prepare: .* 11600 ms; limit 30000 ms\); every other look was answered, \d+ of them after that request had ended/u);
  assert.ok(result.observations.some((line) => /cycle 1: .*a known performance limit, not a hang/u.test(line)), 'what was accepted is written down');
  assert.ok(events.includes('close asked'));
  assert.equal(result.incident, null);
});

test('a backend that does not answer with NO record of a preparation of the world data fails the cycle, as before', async () => {
  const { result } = await run({ offsets: NORMAL, ui: { silent: { from: 3_000, to: 9_000 } } });
  assert.equal(result.outcome.class, 'TEST_FAILED');
  assert.equal(backendCheck(result).ok, false);
  assert.match(backendCheck(result).detail, /looks got no answer; at the look at .* the application's log records no running preparation of the world data/u);
  assert.equal(result.observations.some((line) => /known performance limit/u.test(line)), false);
});

test('a backend that stays silent AFTER the preparation of the world data has ended fails the cycle: full responsiveness must return', async () => {
  const { result } = await run({ offsets: NORMAL, ui: { prepare: { from: 3_000, to: 8_000 }, silent: { from: 3_000, to: 20_000 } } });
  assert.equal(result.outcome.class, 'TEST_FAILED');
  assert.match(backendCheck(result).detail, /records no running preparation of the world data/u);
});

test('a preparation of the world data that runs longer than its limit fails the cycle', async () => {
  const { result } = await run({ offsets: NORMAL, ui: { prepare: { from: 3_000, to: 3_000 + START_LIMITS.worldPrepareMs + 4_000 }, silent: { from: 3_000, to: 3_000 + START_LIMITS.worldPrepareMs + 4_000 } } });
  assert.equal(result.outcome.class, 'TEST_FAILED');
  assert.match(backendCheck(result).detail, /the preparation of the world data ran 34000 ms \(limit 30000 ms\)/u);
});

test('a preparation of the world data that never finishes fails the cycle on both lines: the unanswered looks and the open request', async () => {
  const { result } = await run({ offsets: NORMAL, ui: { prepare: { from: 3_000, to: null }, silent: { from: 3_000, to: 600_000 } } });
  assert.equal(result.outcome.class, 'TEST_FAILED');
  assert.match(backendCheck(result).detail, /has not finished/u);
  assert.ok(result.checks.some((check) => /first requests of the interface have finished/u.test(check.name) && !check.ok && /still open: \/api\/world-data\/prepare/u.test(check.detail)));
});

test('another long request does not explain an unanswered look: the rule names one route', async () => {
  const { result } = await run({ offsets: NORMAL, ui: { prepare: { from: 3_000, to: 14_600, route: '/api/game/import' }, silent: { from: 3_000, to: 14_600 } } });
  assert.equal(result.outcome.class, 'TEST_FAILED');
  assert.match(backendCheck(result).detail, /records no running preparation of the world data/u);
});
