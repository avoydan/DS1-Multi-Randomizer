// The plain start (qaPlainStart.mjs, plainStart.mjs) on a simulated clock and a process that is only an object. Nothing here starts the application or any other program.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { DEFAULT_USER_DATA_NAME, PLAIN_USE_MAX_MS, candidateProblems, linesSince, runPlainStart } from './qaPlainStart.mjs';
import { START_LIMITS } from './qaStartup.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const T0 = Date.parse('2026-12-13T12:00:00.000Z');
const line = (at, fields) => JSON.stringify({ t: new Date(at).toISOString(), ...fields });
const main = (at, p, s, extra = {}) => line(at, { c: 'main', p, s, ...extra });

/** The lines an application writes for a normal start that began at `began` (the first line `firstLineMs` later) ... */
const startLines = (began, { firstLineMs = 25_000, appPid = 500, backendPid = 600 } = {}) => {
  const a = began + firstLineMs;
  return [
    main(a, 'ELECTRON_BOOT', 'START', { pid: appPid, processCreatedAt: new Date(began + 300).toISOString() }),
    main(a + 100, 'BACKEND_START', 'START'),
    main(a + 4_000, 'BACKEND_CHILD', 'INFO', { event: 'spawned', childPid: backendPid, forkCallMs: 2 }),
    main(a + 4_200, 'BACKEND_READY', 'INFO'),
    main(a + 4_300, 'WINDOW_CREATE', 'START'),
    main(a + 6_000, 'RENDERER_READY', 'INFO'),
    main(a + 6_100, 'WINDOW_CREATE', 'DONE'),
    main(a + 6_200, 'STARTUP_COMPLETE', 'INFO'),
  ];
};
/** ... and for a correct end at `at`. */
const endLines = (at, { appPid = 500, backendPid = 600, forced = false } = {}) => [
  main(at, 'APP_QUIT', 'START'),
  main(at + 5, 'APP_PROCESSES', 'INFO', { event: 'at-quit', processes: `${appPid}:Browser,${backendPid}:Utility:DS1TR backend,700:GPU,800:Tab` }),
  ...(forced
    ? [main(at + 3_000, 'BACKEND_STOP', 'FAIL', { event: 'forced', graceful: false, forced: true })]
    : [line(at + 200, { c: 'backend', p: 'BACKEND_SHUTDOWN', s: 'INFO', event: 'closed', interruptedRequests: 0 }), main(at + 300, 'BACKEND_STOP', 'INFO', { event: 'ended', graceful: true, forced: false, code: 0 })]),
  main(at + 320, 'APP_QUIT', 'DONE'),
];

/**
 * A world on a clock that only `sleep` moves. `log(now)` is the whole start-up log at that moment; `closeAt` is when the person closes the application (null: never);
 * `alive` are process ids that never end.
 */
function world({ log, closeAt = null, exitCode = 0, launchCallMs = 150, signalAt = null, alive = [], refuse = null, concludeWith = null, locked = false } = {}) {
  const w = { t: T0, launches: 0, concluded: [], asked: [] };
  const closed = () => closeAt !== null && w.t >= closeAt;
  w.io = {
    now: () => w.t,
    sleep: async (ms) => { w.t += ms; },
    launch: async () => {
      w.launches += 1;
      if (refuse) { const error = new Error('refused'); error.name = 'LaunchRefused'; error.refusals = refuse; throw error; }
      w.t += launchCallMs;
      return { id: 'L-20261213T120000Z-abcd', pid: 500, launchBeganAtMs: T0, launchCallMs, exitCode: () => (closed() ? exitCode : null), securitySignal: () => signalAt !== null && w.t >= signalAt, unref() {} };
    },
    conclude: async (handle, verdict) => { w.concluded.push(verdict); return concludeWith ?? { complete: verdict.complete === true, reasons: verdict.complete === true ? [] : ['the driver did not confirm the complete end of the attempt'], incidentId: verdict.complete === true ? null : 'INC-TEST', custody: false }; },
    readStartupLog: async () => log(w.t),
    processEnded: async (pid) => { w.asked.push(pid); return closed() && !alive.includes(pid); },
    userDataLocked: async () => locked || !closed(),
  };
  return w;
}
const upTo = (lines, now) => lines.filter((entry) => Date.parse(JSON.parse(entry).t) <= now).join('\n');
const quiet = { report: () => {} };

test('only the lines of this start are read from a log that every start of the installation appends to', () => {
  const earlier = [main(T0 - 600_000, 'ELECTRON_BOOT', 'START', { pid: 1 }), main(T0 - 500_000, 'BACKEND_STOP', 'FAIL', { event: 'forced', forced: true }), 'not json', JSON.stringify({ c: 'main', p: 'X' })];
  const mine = [main(T0, 'ELECTRON_BOOT', 'START', { pid: 2 }), main(T0 + 1, 'STARTUP_COMPLETE', 'INFO')];
  assert.equal(linesSince([...earlier, ...mine].join('\r\n'), T0), mine.join('\n'));
  assert.equal(linesSince(null, T0), '');
});

test('the executable must be a file of the build of the present commit: the main executable or the Portable build of the release manifest', () => {
  const head = 'a'.repeat(40);
  const manifest = {
    provenance: { gitCommit: head, workingTreeClean: true },
    executables: [{ path: 'DS1 Multi Randomizer.exe', sha256: 'm'.repeat(64) }, { path: 'resources/runtime/tools/fog-host/FogHost.exe', sha256: 'f'.repeat(64) }],
    artifacts: [{ kind: 'installer', file: 'Setup.exe', sha256: 's'.repeat(64) }, { kind: 'portable', file: 'Portable.exe', sha256: 'p'.repeat(64) }],
  };
  const ask = (extra) => candidateProblems({ manifest, head, clean: true, executableName: 'x.exe', executableSha256: 'm'.repeat(64), ...extra });
  assert.deepEqual(ask({}).problems, []);
  assert.match(ask({}).matched, /main executable/u);
  assert.match(ask({ executableSha256: 'p'.repeat(64) }).matched, /Portable/u);
  assert.equal(ask({ executableSha256: 's'.repeat(64) }).problems.length, 1, 'the installer is installed by a person; it is not what a plain start starts');
  assert.equal(ask({ executableSha256: 'f'.repeat(64) }).problems.length, 1, 'a helper program is not the application');
  assert.match(ask({ head: 'b'.repeat(40) }).problems[0], /is of commit aaaaaaa, the repository is at bbbbbbb/u);
  assert.match(ask({ clean: false }).problems[0], /uncommitted/u);
  assert.match(ask({ manifest: { ...manifest, provenance: { gitCommit: head, workingTreeClean: false } } }).problems[0], /clean working tree/u);
  assert.ok(ask({ manifest: {} }).problems.length >= 2);
});

test('a plain start that a person closes: PASSED, on the application\'s own word, with every process confirmed gone and nothing asked of the application', async () => {
  const closeAt = T0 + 120_000;
  const lines = [main(T0 - 900_000, 'BACKEND_STOP', 'FAIL', { event: 'forced', forced: true }), ...startLines(T0), ...endLines(closeAt - 400)];
  const w = world({ log: (now) => upTo(lines, now), closeAt });
  const reports = [];
  const result = await runPlainStart({ io: w.io, report: (text) => reports.push(text) });
  assert.equal(result.outcome.class, 'PASSED', JSON.stringify(result.checks.filter((entry) => !entry.ok)));
  assert.equal(w.launches, 1, 'one start');
  assert.equal(result.incident, null);
  assert.deepEqual(result.leftRunning, []);
  assert.equal(result.attempt.complete, true);
  assert.equal(result.details.backendPid, 600);
  assert.equal(result.details.exitCode, 0);
  assert.equal(result.details.readyMs, 30_900, 'from the creation of the process, as the application recorded it, to its own word that the start is complete');
  assert.deepEqual([...new Set(w.asked)].sort(), [600, 700, 800], 'the ids the application logged, never its own main process and never a listing');
  assert.equal(w.concluded.length, 1);
  assert.equal(w.concluded[0].complete, true);
  assert.equal(w.concluded[0].outcome, 'PASSED');
  assert.ok(result.observations.some((entry) => /slow phase "first-line": 24\.7 s/u.test(entry)), 'a slow first line is an observation, not a failure');
  assert.ok(reports.some((entry) => /close it yourself/u.test(entry)), 'the person is told that the tool closes nothing');
  assert.deepEqual(Object.keys(w.io).sort(), ['conclude', 'launch', 'now', 'processEnded', 'readStartupLog', 'sleep', 'userDataLocked'], 'the driver has no channel to the application');
});

test('an application that nobody closes is LEFT RUNNING and the attempt is not concluded', async () => {
  const lines = startLines(T0);
  const w = world({ log: (now) => upTo(lines, now), closeAt: null });
  const result = await runPlainStart({ io: w.io, useMaxMs: 5 * 60_000, ...quiet });
  assert.equal(result.outcome.class, 'ATTEMPT_NOT_CONCLUDED');
  assert.match(result.outcome.summary, /not closed within 5 minutes; it is left running/u);
  assert.deepEqual(result.leftRunning, [{ role: 'application', pid: 500 }, { role: 'backend', pid: 600 }]);
  assert.equal(w.concluded[0].complete, false);
  assert.equal(w.concluded[0].incident.kind, 'attempt-not-concluded');
  assert.equal(result.incidentId, 'INC-TEST');
  assert.equal(PLAIN_USE_MAX_MS, 30 * 60_000);
});

test('a first line that does not come in its limit is a suspected process-start stall: the application is left running and nothing more is read or asked', async () => {
  const w = world({ log: () => '', closeAt: null });
  const result = await runPlainStart({ io: w.io, ...quiet });
  assert.equal(result.outcome.class, 'SUSPECTED_PROCESS_START_STALL');
  assert.deepEqual(result.leftRunning, [{ role: 'application', pid: 500 }]);
  assert.ok(w.t - T0 > START_LIMITS.firstLineMs && w.t - T0 < START_LIMITS.firstLineMs + 5_000);
  assert.deepEqual(w.asked, [], 'no process was asked about');
  assert.equal(w.concluded[0].complete, false);
  assert.equal(w.concluded[0].incident.classification, 'SUSPECTED_PROCESS_START_STALL');
});

test('the stop signal of the security product\'s log comes first, during the start and during the use', async () => {
  for (const signalAt of [T0 + 10_000, T0 + 60_000]) {
    const lines = startLines(T0);
    const w = world({ log: (now) => upTo(lines, now), closeAt: null, signalAt });
    const result = await runPlainStart({ io: w.io, ...quiet });
    assert.equal(result.outcome.class, 'SECURITY_SANDBOX_SIGNAL');
    assert.ok(w.t - signalAt < 1_000, 'at the next poll');
    assert.equal(w.concluded[0].complete, false);
    assert.equal(w.concluded[0].incident.kind, 'security-sandbox-signal');
    assert.equal(result.leftRunning[0].pid, 500);
  }
});

test('a backend that was ended by force, a failure record or a wrong exit code fails the start; a process that is still there leaves the attempt without an end', async () => {
  const closeAt = T0 + 90_000;
  const forced = world({ log: (now) => upTo([...startLines(T0), ...endLines(closeAt - 3_400, { forced: true })], now), closeAt });
  const failed = await runPlainStart({ io: forced.io, ...quiet });
  assert.equal(failed.outcome.class, 'TEST_FAILED');
  assert.ok(failed.checks.some((entry) => !entry.ok && /not ended by force/u.test(entry.name)));
  assert.equal(forced.concluded[0].complete, true, 'everything ended: the attempt is concluded, as a failed one');

  const crashed = world({ log: (now) => upTo([...startLines(T0), ...endLines(closeAt - 400)], now), closeAt, exitCode: 1 });
  assert.equal((await runPlainStart({ io: crashed.io, ...quiet })).outcome.class, 'TEST_FAILED');

  const orphan = world({ log: (now) => upTo([...startLines(T0), ...endLines(closeAt - 400)], now), closeAt, alive: [600] });
  const left = await runPlainStart({ io: orphan.io, ...quiet });
  assert.equal(left.outcome.class, 'ATTEMPT_NOT_CONCLUDED');
  assert.deepEqual(left.leftRunning, [{ role: 'backend', pid: 600 }]);
  assert.equal(orphan.concluded[0].complete, false);
});

test('the application ending by itself before it is ready is a failed start, and a refused launch starts nothing', async () => {
  const early = world({ log: (now) => upTo(startLines(T0).slice(0, 2), now), closeAt: T0 + 27_000, exitCode: 1 });
  const result = await runPlainStart({ io: early.io, ...quiet });
  assert.equal(result.outcome.class, 'TEST_FAILED');
  assert.match(result.outcome.summary, /ended by itself with exit code 1 before it was ready/u);

  const refused = world({ log: () => '', refuse: [{ code: 'open-incident', text: 'an incident is open' }] });
  const nothing = await runPlainStart({ io: refused.io, ...quiet });
  assert.equal(nothing.outcome.class, 'LAUNCH_REFUSED');
  assert.equal(nothing.attempt, null);
  assert.equal(refused.concluded.length, 0);
});

test('the gate\'s own answer can only make the result stricter', async () => {
  const closeAt = T0 + 90_000;
  const w = world({ log: (now) => upTo([...startLines(T0), ...endLines(closeAt - 400)], now), closeAt, concludeWith: { complete: false, reasons: ['an analysis ran into TIMEOUT'], incidentId: 'INC-GATE', custody: true } });
  const result = await runPlainStart({ io: w.io, ...quiet });
  assert.equal(result.outcome.class, 'SECURITY_SANDBOX_SIGNAL');
  assert.equal(result.incidentId, 'INC-GATE');
  assert.equal(result.attempt.complete, false);
});

test('the driver: one start through the launch gate with `plain`, the default user data folder of the packaged application, and no way to start anything else', async () => {
  const driver = await readFile(path.join(here, 'plainStart.mjs'), 'utf8');
  const code = driver.split('\n').filter((entry) => !entry.trimStart().startsWith('//')).join('\n');
  assert.match(code, /productionLaunchGate\(\)/u);
  assert.match(code, /gate\.launch\(\{[^}]*plain: true[^}]*reuseUserData: true/u);
  assert.doesNotMatch(code, /\bspawn\b|\bexecFile\b(?!Sync\('git')|taskkill|process\.kill\([^,]+\)|--user-data-dir|--remote-debugging-port|--enable-logging/u, 'it creates no process by itself, ends none and passes no switch');
  assert.match(code, /--experiment=/u, 'one start under an experiment id');
  assert.match(code, /--real-profile-accepted/u, 'the real profile is used only when the owner says so');
  const packaging = await readFile(path.join(here, 'package-win.mjs'), 'utf8');
  assert.ok(packaging.includes(`name: '${DEFAULT_USER_DATA_NAME}'`), 'the default user data folder is named after the packaged package');
});
