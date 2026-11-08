import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { breadcrumb, cachedExecutableSha, classifyExecution, detectFirstRun, initStartupLog, markStartComplete, memoryFields, setLogContext, sha256File, stage, startHeartbeat } from '../dist-electron/startupLog.js';

// Startup breadcrumbs and the first-run marker (docs/STARTUP_DIAGNOSTICS.md).
const electronDir = path.dirname(fileURLToPath(import.meta.url));
const lines = async (file) => (await readFile(file, 'utf8')).trim().split('\n').map((line) => JSON.parse(line));

test('a breadcrumb is on the disk when the call returns, one JSON line each, with START/DONE durations', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-crumb-'));
  try {
    const file = initStartupLog(dir, 'main');
    breadcrumb('ELECTRON_BOOT', 'START', { loaderDelayMs: 12 });
    assert.equal((await lines(file)).length, 1, 'visible immediately, nothing buffered');
    const result = await stage('SETTINGS_LOAD', async () => { await new Promise((resolve) => setTimeout(resolve, 15)); return 7; });
    assert.equal(result, 7);
    await assert.rejects(stage('BACKEND_START', () => { throw new Error('boom'); }), /boom/u);
    const all = await lines(file);
    assert.deepEqual(all.map((line) => `${line.p}:${line.s}`), ['ELECTRON_BOOT:START', 'SETTINGS_LOAD:START', 'SETTINGS_LOAD:DONE', 'BACKEND_START:START', 'BACKEND_START:FAIL']);
    assert.ok(all[2].ms >= 10, 'DONE carries the duration');
    assert.equal(all[0].pid, process.pid);
    assert.equal(all[0].loaderDelayMs, 12);
    assert.match(all[0].t, /^\d{4}-\d{2}-\d{2}T/u);
    assert.doesNotMatch(JSON.stringify(all), /token|password|secret/iu, 'only stage names and numbers');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('a breadcrumb never throws, even when the log cannot be written', () => {
  initStartupLog(path.join(os.tmpdir(), 'ds1tr-crumb-missing', '\0bad'), 'main');
  assert.doesNotThrow(() => breadcrumb('X', 'INFO', { a: 1 }));
});

test('first run: no marker, new version, new executable path/file; a completed start is no longer first', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-first-'));
  try {
    const fresh = detectFirstRun(dir, '0.42.0');
    assert.deepEqual([fresh.firstRun, fresh.reasons, fresh.userDataExisted], [true, ['no-marker'], false]);
    // A start that never completed leaves no marker: it is still the first start next time.
    assert.equal(detectFirstRun(dir, '0.42.0').firstRun, true);
    markStartComplete(dir, '0.42.0');
    assert.deepEqual(detectFirstRun(dir, '0.42.0'), { firstRun: false, reasons: [], userDataExisted: false });
    const updated = detectFirstRun(dir, '0.42.1');
    assert.equal(updated.firstRun, true);
    assert.match(updated.reasons[0], /^new-version:0\.42\.0->0\.42\.1$/u);
    await writeFile(path.join(dir, 'install-state.json'), JSON.stringify({ version: '0.42.0', executable: 'C:\elsewhere\app.exe', executableSize: 1, executableMtimeMs: 1 }));
    assert.deepEqual(detectFirstRun(dir, '0.42.0').reasons, ['new-executable-path', 'new-executable-file']);
    await writeFile(path.join(dir, 'settings.json'), '{}');
    assert.equal(detectFirstRun(dir, '0.42.0').userDataExisted, true, 'state from an earlier install (or the portable build) is told apart from a really empty profile');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('the heartbeat is one timer, bounded, and stops itself', () => {
  const dir = path.join(os.tmpdir(), 'ds1tr-heartbeat-test');
  initStartupLog(dir, 'main');
  let scheduled = 0;
  let cancelled = 0;
  let tick = () => {};
  const stop = startHeartbeat(10, 3, { schedule: (callback) => { scheduled += 1; tick = callback; return { unref() {} }; }, cancel: () => { cancelled += 1; } });
  for (let beat = 0; beat < 10; beat += 1) tick();
  assert.equal(scheduled, 1, 'exactly one timer');
  assert.ok(cancelled >= 1, 'it cancels itself after the last beat');
  stop();
});

test('the main process: the boot module is first, one instance per user data folder, one backend at a time, the helper only armed on request', () => {
  const main = readFileSync(path.join(electronDir, 'main.ts'), 'utf8').replace(/\r\n/gu, '\n');
  assert.match(main, /^import \{[^}]*userDataDir as bootUserData \} from '\.\/startupBoot\.js';/u, 'first import, so the first breadcrumb precedes every other module');
  assert.match(main, /const singleInstance = app\.requestSingleInstanceLock\(\);/u);
  assert.match(main, /if \(!singleInstance\) \{\n  app\.quit\(\);\n\} else \{/u, 'a second start exits instead of starting a backend');
  assert.ok(main.indexOf('requestSingleInstanceLock') < main.indexOf('app.whenReady()'), 'the lock is taken before any startup work is registered');
  assert.equal((main.match(/app\.whenReady\(\)/gu) ?? []).length, 1);
  assert.match(main, /let backendStarting: Promise<void> \| null = null;[\s\S]*launchBackend\(\)\.finally/u, 'concurrent start requests join one start');
  assert.equal((main.match(/spawn\(process\.execPath/gu) ?? []).length, 1, 'the backend has exactly one spawn site');
  assert.equal((main.match(/[^n] launchBackend\(\)|= launchBackend\(\)|launchBackend\(\)\.finally/gu) ?? []).length, 1, 'launchBackend is only called from the single-flight wrapper');
  assert.match(main, /if \(settings\.freeCursorInMenus === true\) await stage\('GAME_CURSOR_HELPER'[^\n]*armedOnly: true/u);
  const boot = readFileSync(path.join(electronDir, 'startupBoot.ts'), 'utf8');
  assert.match(boot, /breadcrumb\('ELECTRON_BOOT', 'START'[\s\S]*loaderDelayMs/u);
  assert.match(boot, /breadcrumb\('FIRST_RUN'/u);
});

// ---- bounded backend start (backendStart.ts)
import { BACKEND_RETRY_DELAYS_MS, isRetryableBackendFailure, startWithRetry } from '../dist-electron/backendStart.js';

test('backend start: attempts are sequential and bounded, only a quick file-access failure is retried', async () => {
  let running = 0;
  let peak = 0;
  const waits = [];
  const attempt = async () => {
    running += 1; peak = Math.max(peak, running);
    await new Promise((resolve) => setImmediate(resolve));
    running -= 1;
    return { ok: false, retryable: true, error: 'EBUSY' };
  };
  const outcome = await startWithRetry({ attempt, sleep: async (ms) => { waits.push(ms); }, onRetry: () => {} });
  assert.equal(peak, 1, 'never two attempts (so never two backend processes) at the same time');
  assert.equal(outcome.attempts, BACKEND_RETRY_DELAYS_MS.length + 1, 'a hard upper bound');
  assert.deepEqual(waits, [...BACKEND_RETRY_DELAYS_MS], 'with the documented waits');
  assert.equal(outcome.ok, false);
  assert.ok(BACKEND_RETRY_DELAYS_MS.reduce((a, b) => a + b, 0) <= 30_000, 'the waits add up to at most half a minute');
});

test('backend start: success ends it at once; a non-retryable failure is final; a recovery after a hold works', async () => {
  const calls = [];
  const sequence = [{ ok: false, retryable: true, error: 'EPERM' }, { ok: false, retryable: true, error: 'EPERM' }, { ok: true }];
  const recovered = await startWithRetry({ attempt: async (n) => { calls.push(n); return sequence[n - 1]; }, sleep: async () => {}, delaysMs: [1, 1, 1] });
  assert.deepEqual([recovered.ok, recovered.attempts, calls], [true, 3, [1, 2, 3]]);
  const final = await startWithRetry({ attempt: async () => ({ ok: false, retryable: false, error: 'crash' }), sleep: async () => { throw new Error('must not wait'); }, delaysMs: [1, 1] });
  assert.deepEqual([final.ok, final.attempts, final.error], [false, 1, 'crash']);
});

test('backend start: what counts as retryable', () => {
  const quick = { exited: true, elapsedMs: 300 };
  assert.equal(isRetryableBackendFailure({ ...quick, stderr: "Error: EBUSY: resource busy or locked, open 'server.js'" }), true);
  for (const code of ['EPERM', 'EACCES', 'EMFILE']) assert.equal(isRetryableBackendFailure({ ...quick, stderr: `code: '${code}'` }), true, code);
  assert.equal(isRetryableBackendFailure({ ...quick, stderr: 'SyntaxError: Unexpected token' }), false, 'a crash of our own code is not retried');
  assert.equal(isRetryableBackendFailure({ ...quick, stderr: 'ENOENT' }), false, 'a missing file will not appear by waiting');
  assert.equal(isRetryableBackendFailure({ exited: true, elapsedMs: 12_000, stderr: 'EBUSY' }), false, 'a slow failure is not a hold');
  assert.equal(isRetryableBackendFailure({ exited: false, elapsedMs: 100, stderr: 'EBUSY' }), false, 'a process that is still alive is never replaced');
});

test('the main process starts the backend only through the bounded retry, one attempt at a time', () => {
  const main = readFileSync(path.join(electronDir, 'main.ts'), 'utf8').replace(/\r\n/gu, '\n');
  assert.equal((main.match(/spawn\(process\.execPath/gu) ?? []).length, 1, 'one spawn site');
  assert.match(main, /startWithRetry\(\{\n\s+attempt: spawnBackendOnce,/u);
  assert.match(main, /async function spawnBackendOnce[\s\S]*?await stopBackend\(\);[\s\S]*?const child = spawn\(process\.execPath/u, 'the previous child is stopped before the next is spawned');
  assert.equal((main.match(/spawnBackendOnce/gu) ?? []).length, 2, 'the attempt function is only referenced by the retry wrapper (plus its own definition)');
  assert.match(main, /output = \(output \+ chunk\.toString\(\)\)\.slice\(-4096\)/u, 'startup output is bounded');
  assert.match(main, /errors = \(errors \+ chunk\.toString\(\)\)\.slice\(-4096\)/u, 'startup errors are bounded');
});

// ---- telemetry added for the fresh-hash investigation
test('system memory: the commit figures are derived from the Windows page-file numbers, in megabytes', () => {
  // 32 GB RAM, commit limit 40 GB (an 8 GB pagefile), 43 GB... no: 30 GB of commit still available out of 40 => 10 GB charged.
  const kb = (gb) => gb * 1024 * 1024;
  const fields = memoryFields(() => ({ total: kb(32), free: kb(11), swapTotal: kb(40), swapFree: kb(30) }));
  assert.deepEqual(fields, { physTotalMB: 32768, physFreeMB: 11264, commitLimitMB: 40960, commitFreeMB: 30720, commitUsedMB: 10240, commitPct: 25, pagefileMB: 8192 });
  const paging = memoryFields(() => ({ total: kb(32), free: kb(1), swapTotal: kb(40), swapFree: kb(2) }));
  assert.ok(paging.commitUsedMB > paging.physTotalMB - 1 && paging.commitPct === 95, 'commit above physical memory means the system relies on the pagefile');
  assert.deepEqual(memoryFields(() => ({ total: kb(8), free: kb(4) })), { physTotalMB: 8192, physFreeMB: 4096 }, 'no pagefile numbers, no commit fields');
  assert.deepEqual(memoryFields(() => { throw new Error('no api'); }), {}, 'never throws');
  assert.ok(memoryFields().physTotalMB > 0, 'plain Node falls back to os');
});

test('every breadcrumb carries the context (version, kind, executable identity) once it is set', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-ctx-'));
  try {
    const file = initStartupLog(dir, 'main');
    breadcrumb('BEFORE', 'INFO');
    setLogContext({ v: '0.42.1-qa.2', kind: 'portable', exe: 'pending' });
    breadcrumb('A', 'INFO');
    setLogContext({ exe: 'abcdef012345' });
    breadcrumb('B', 'INFO', { exe: 'explicit-wins' });
    breadcrumb('C', 'INFO');
    const all = await lines(file);
    assert.deepEqual([all[0].v, all[1].v, all[1].kind, all[1].exe, all[2].exe, all[3].exe], [undefined, '0.42.1-qa.2', 'portable', 'pending', 'explicit-wins', 'abcdef012345']);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('executable identity: classification, streamed SHA-256, and a hash cache keyed by path, size and time', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-exe-'));
  try {
    const exe = path.join(dir, 'DS1 Multi Randomizer.exe');
    await writeFile(exe, 'not really an executable');
    const expected = (await import('node:crypto')).createHash('sha256').update('not really an executable').digest('hex');
    assert.equal(await sha256File(exe), expected);
    assert.equal(await sha256File(path.join(dir, 'missing.exe')), null);
    assert.equal(classifyExecution({ packaged: false, executable: exe, env: {} }), 'development');
    assert.equal(classifyExecution({ packaged: true, executable: exe, env: { PORTABLE_EXECUTABLE_DIR: 'D:/portable' } }), 'portable');
    assert.equal(classifyExecution({ packaged: true, executable: exe, env: {} }), 'unpacked');
    await writeFile(path.join(dir, 'Uninstall DS1 Multi Randomizer.exe'), 'x');
    assert.equal(classifyExecution({ packaged: true, executable: exe, env: {} }), 'setup');
    // The marker caches the hash; it is only trusted for the same file (path, size, modification time) of the running process.
    assert.equal(cachedExecutableSha(dir, process.execPath), null);
    markStartComplete(dir, '0.42.1', expected);
    assert.equal(cachedExecutableSha(dir, process.execPath), expected);
    assert.equal(cachedExecutableSha(dir, exe), null, 'another path is another file');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('the main process records the stages of a backend start separately, the commit figures, and the deferred executable hash', () => {
  const main = readFileSync(path.join(electronDir, 'main.ts'), 'utf8').replace(/\r\n/gu, '\n');
  assert.match(main, /const logTiming = \(outcome: string\): void => breadcrumb\('BACKEND_TIMING'[^\n]*spawnCallMs[^\n]*spawnEventMs[^\n]*firstOutputMs[^\n]*totalMs/u);
  assert.match(main, /child\.once\('spawn', \(\) => \{ timing\.spawnEventMs = Date\.now\(\) - began; \}\);/u);
  assert.match(main, /\.\.\.memorySnapshot\(\) \};\n    \} \}\);/u, 'every heartbeat carries the memory snapshot');
  assert.match(main, /breadcrumb\('STARTUP_COMPLETE', 'INFO', \{[^\n]*\.\.\.memorySnapshot\(\) \}\);/u);
  assert.match(main, /setTimeout\(\(\) => \{ void recordExecutableIdentity\(\)[^\n]*\}, 3000\)\.unref\(\);/u, 'hashing waits until the start has completed');
  assert.match(main, /DS1TR_STARTUP_CTX: backendContext\(\)/u);
  const boot = readFileSync(path.join(electronDir, 'startupBoot.ts'), 'utf8');
  assert.match(boot, /breadcrumb\('ELECTRON_BOOT', 'START', \{[\s\S]*?exeSha256[\s\S]*?\.\.\.memorySnapshot\(\)/u);
  assert.match(boot, /loaderDelayMs: created \? /u);
});
