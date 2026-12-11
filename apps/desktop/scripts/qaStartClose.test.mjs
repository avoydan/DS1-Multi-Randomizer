// The start / close cycle logic on mocks (a virtual clock, no waiting, no application) and the lifecycle claims on tiny synthetic Node processes (a sleeping `node -e`, never the application).
// Everything runs one after the other; every synthetic process is started by a test and ended by that test, by its own id, in `finally`.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { TIMED_OUT, launchDetached, leaveRunning, runCycles, withTimeout } from './qaStartClose.mjs';
import { START_LIMITS } from './qaStartup.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const BASE = Date.parse('2026-12-11T18:00:00.000Z');

/** A mock of everything the driver touches. Time is virtual: `sleep` only moves the clock. `offsets` are milliseconds after each launch. */
function mock({ offsets = {}, interactiveAfter = 1_200, closeBlocked = false, key = '{"protection":"electron-safeStorage"}', internalQa = false, orphan = false, exitEarlyAfter = null, jump = null, firstLog = true, launchTakes = 0, askResult = true, backendLingers = false } = {}) {
  let t = BASE;
  let launches = 0;
  let spawnedAt = BASE;
  let closed = false;
  let jumped = false;
  const events = [];
  const handles = [];
  const at = (offset, fields) => JSON.stringify({ t: new Date(spawnedAt + offset).toISOString(), up: 0, pid: 5000 + launches, c: 'main', v: '1.2.0', ...fields });
  const io = {
    now: () => t,
    sleep: async (ms) => { t += ms; if (jump && !jumped && t - BASE >= jump.atMs) { jumped = true; t += jump.byMs; } },
    makeUserData: async () => `userdata-${launches + 1}`,
    launch() {
      launches += 1; spawnedAt = t; closed = false;
      t += launchTakes; // a blocking spawn() moves the clock
      events.push(`launch ${launches}`);
      let resolveExit;
      const exited = new Promise((resolve) => { resolveExit = resolve; });
      const handle = { pid: 1000 + launches, exited, exitCode: () => (closed || (exitEarlyAfter !== null && t - spawnedAt >= exitEarlyAfter) ? 1 : null), unref: () => { handle.unrefCalled = true; }, end: () => { closed = true; resolveExit({ code: 0 }); }, unrefCalled: false };
      handles.push(handle);
      return handle;
    },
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
      return lines.join('\n');
    },
    probe: async () => (t - spawnedAt >= interactiveAfter ? { connection: { apiBase: 'http://127.0.0.1:1', token: 't' }, browserSocket: 'ws://x' } : null),
    backendAnswers: async () => !closed || orphan,
    capabilities: async () => ({ internalQa }),
    askClose: async () => { events.push('close asked'); if (!closeBlocked) handles[handles.length - 1].end(); return askResult; },
    processEnded: async (pid) => closed && !(backendLingers && pid === 9000 + launches),
    readKey: async () => key,
    snapshotTargets: async () => { events.push('snapshot'); return [{ type: 'browser', title: '' }]; },
  };
  return { io, events, handles, launchesOf: () => launches };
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
  const orphan = await run({ offsets: NORMAL, orphan: true });
  assert.equal(orphan.result.outcome.class, 'TEST_FAILED');
  assert.deepEqual(orphan.result.checks.filter((check) => !check.ok).map((check) => check.name.replace(/^cycle 1: /u, '')), ['the backend no longer answers (no orphan)']);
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

test('a missing startup log does not hide a ready application, but the end of the backend process then cannot be confirmed: that check fails, nothing is claimed', async () => {
  const { lines, result } = await run({ offsets: NORMAL, firstLog: false });
  assert.equal(result.outcome.class, 'TEST_FAILED');
  assert.deepEqual(result.checks.filter((check) => !check.ok).map((check) => check.name.replace(/^cycle 1: /u, '')), ['the backend process has ended']);
  assert.equal(result.checks[0].ok, true, 'the application did start and expose its backend: the page and the backend decide that');
  assert.ok(lines.some((line) => /^OUTCOME  TEST_FAILED/u.test(line)));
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
  await writeFile(script, `
import { spawn } from 'node:child_process';
import { launchDetached, leaveRunning, withTimeout } from ${JSON.stringify(library)};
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
  assert.match(library, /spawn\(command, args, \{ stdio: 'ignore', detached: true/u);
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
  const handle = launchDetached(process.execPath, ['-e', 'setTimeout(()=>{},60000)']);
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
  assert.equal(lingering.result.outcome.class, 'TEST_FAILED');
  assert.match(lingering.result.checks.find((check) => !check.ok).name, /backend process has ended/u);
  const unknown = await run({ offsets: { ...NORMAL, spawned: undefined } });
  assert.equal(unknown.result.outcome.class, 'TEST_FAILED');
  assert.match(unknown.result.checks.find((check) => !check.ok).detail, /not in the startup log/u);
});

test('the outcome PASSED and the failed-check count agree in every passing run', async () => {
  const { result } = await run({ offsets: NORMAL }, 3);
  assert.equal(result.outcome.class, 'PASSED');
  assert.equal(result.checks.filter((check) => !check.ok).length, 0);
  assert.equal(result.checks.filter((check) => /backend process has ended/u.test(check.name)).length, 3);
});
