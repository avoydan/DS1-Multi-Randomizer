// The launch gate of the QA tooling (qaLaunchGate.mjs) on temporary folders, a simulated clock and a process that is only an object. Nothing here starts the application: the two tests that
// create a real process start a tiny `node` that ends by itself at once. The security product's logs are never read by these tests (a reader is injected).
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { listIncidents, resolveIncident } from './qaIncidents.mjs';
import { DEFAULT_USER_DATA_NAME, GATE_FILES, LaunchRefused, MIN_GAP_MS, PRODUCT_EXECUTABLES, SCAN_SETTLE_MS, attemptState, createLaunchGate, evaluateGate, foldLedger, productionLaunchGate, readDevToolsPort, spawnDetachedProcess, startupSessions } from './qaLaunchGate.mjs';
import { normalizePath, securitySnapshot } from './qaSecurityLog.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const BASE = Date.parse('2026-12-12T10:00:00.000Z');
const EXE = process.execPath; // only its existence, path and bytes are used: the fake below never runs it
const QUIET = { available: true, scans: { read: true, started: 0, analyses: [], pending: [], timeout: [], open: [] }, autosandbox: { read: true, entries: 0, last: null } };
const UNAVAILABLE = { available: false, reason: 'no log location on this machine', scans: { read: false, started: 0, analyses: [], pending: [], timeout: [], open: [] }, autosandbox: { read: false, entries: 0, last: null } };

/** A gate in a fresh temporary folder, on a clock that only `sleep` moves. */
async function world({ security = () => QUIET, spawnProcess = null, hashFile = async () => ({ sha256: 'a'.repeat(64), bytes: 1234 }) } = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-gate-'));
  const state = path.join(root, 'state');
  const incidents = path.join(state, 'incidents');
  const w = { root, state, incidents, t: BASE, sleeps: [], spawned: [], reports: [], securityCalls: [], nextPid: 4000, defaultUserData: path.join(root, 'appdata', DEFAULT_USER_DATA_NAME) };
  const fake = (command, args, env) => { const child = { pid: w.nextPid++, exited: new Promise(() => {}), exitCode: () => null, unref() {} }; w.spawned.push({ command, args, env, pid: child.pid, at: w.t }); return child; };
  w.gate = createLaunchGate({
    stateFolder: state, incidentsFolder: incidents, clock: () => w.t, sleep: async (ms) => { w.sleeps.push(ms); w.t += ms; }, spawnProcess: spawnProcess ?? fake, hashFile,
    securityLogs: { autosandbox: 'unused', detections: 'unused' }, readSecurity: (query) => { w.securityCalls.push(query); return security(query, w); }, watch: false, report: (line) => w.reports.push(line), defaultUserData: w.defaultUserData,
  });
  w.userData = (name) => path.join(root, 'userdata', name);
  w.ledger = async () => foldLedger(await readFile(w.gate.files.ledger, 'utf8'));
  w.launch = (name, extra = {}) => w.gate.launch({ tool: 'test-tool', executable: EXE, userData: w.userData(name), ...extra });
  w.end = () => rm(root, { recursive: true, force: true });
  return w;
}
const refusalCodes = async (promise) => { try { await promise; } catch (error) { assert.equal(error.name, 'LaunchRefused', String(error)); return error.refusals.map((entry) => entry.code); } throw new Error('the launch was not refused'); };
const done = (w, attempt, extra = {}) => w.gate.conclude(attempt, { complete: true, outcome: 'PASSED', summary: 'ok', ...extra });

// ---- the rule that cannot be configured ----

test('the gap is at least 90 seconds, a constant, and NOTHING can shorten it: no argument of the gate, no option, no environment variable, no command-line switch', async () => {
  assert.ok(MIN_GAP_MS >= 90_000);
  assert.equal(productionLaunchGate.length, 0, 'the gate of the tools takes no argument');
  const code = (await readFile(path.join(here, 'qaLaunchGate.mjs'), 'utf8')).split('\n').filter((line) => !line.trimStart().startsWith('//') && !line.trimStart().startsWith('*')).join('\n');
  assert.match(code, /export const MIN_GAP_MS = 90_000;/u);
  assert.equal((code.match(/MIN_GAP_MS\s*=[^=]/gu) ?? []).length, 1, 'assigned once');
  assert.doesNotMatch(code, /process\.argv/u, 'no command-line switch reaches the gate');
  assert.doesNotMatch(code, /process\.env\.[A-Z_]*(GAP|WAIT|DELAY|SKIP|FORCE|QA)/u, 'no environment variable changes the rules');
  assert.doesNotMatch(code, /\b(minGap|gapMs|skipGap|noWait|force)\b/u, 'no option for the gap');
  // an "option" that somebody passes anyway changes nothing
  const w = await world();
  try {
    const first = await w.gate.launch({ tool: 'test-tool', executable: EXE, userData: w.userData('a'), gapMs: 0, minGapMs: 1, skipGap: true, force: true });
    await done(w, first);
    const endedAt = w.t;
    await w.gate.launch({ tool: 'test-tool', executable: EXE, userData: w.userData('b'), gapMs: 0, minGapMs: 1, skipGap: true, force: true });
    assert.ok(w.spawned[1].at - endedAt >= MIN_GAP_MS);
  } finally { await w.end(); }
  for (const tool of ['startCloseCycles.mjs', 'packagedStorageQa.mjs']) assert.doesNotMatch(await readFile(path.join(here, tool), 'utf8'), /--(gap|no-gap|skip-gap|no-wait|force)\b/u, `${tool} has no switch for the gap`);
});

// ---- the ledger ----

test('the ledger folds into attempts; a line that cannot be read is damage, and an unknown record is a note, never an end', () => {
  const text = [
    JSON.stringify({ r: 'begin', id: 'L-1', at: '2026-12-12T10:00:00.000Z', tool: 'a' }), JSON.stringify({ r: 'spawned', id: 'L-1', at: '2026-12-12T10:00:01.000Z', pid: 7 }),
    JSON.stringify({ r: 'note', id: 'L-1', at: '2026-12-12T10:00:02.000Z', backendPid: 8 }), JSON.stringify({ r: 'end', id: 'L-1', at: '2026-12-12T10:01:00.000Z', complete: true }),
    '', '{"r":"begin","id":"L-2"', JSON.stringify({ r: 'begin', id: 'L-3', at: '2026-12-12T10:05:00.000Z' }), JSON.stringify({ r: 'spawn-failed', id: 'L-3', at: '2026-12-12T10:05:00.100Z' }),
    JSON.stringify({ r: 'begin', id: 'L-4', at: '2026-12-12T10:09:00.000Z' }), JSON.stringify({ r: 'ended', id: 'L-4' }), JSON.stringify({ id: 5, r: 'end' }),
  ].join('\n');
  const ledger = foldLedger(text);
  assert.equal(ledger.records, 10);
  assert.equal(ledger.damaged, 2, 'the cut line and the record without a text id');
  assert.deepEqual(ledger.attempts.map((attempt) => [attempt.id, attemptState(attempt)]), [['L-1', 'concluded'], ['L-3', 'not-started'], ['L-4', 'open']]);
  assert.equal(ledger.attempts[0].notes.length, 1);
  assert.equal(attemptState({ end: { complete: false } }), 'incomplete');
  assert.equal(attemptState({ end: { complete: 'yes' } }), 'incomplete', 'only a literal true is a confirmed end');
  assert.deepEqual(foldLedger(''), { attempts: [], records: 0, damaged: 0 });
});

test('the decision as a pure function: the wait counts from the LAST record, and every blocker is its own refusal', () => {
  const ended = { id: 'L-1', begin: { at: '2026-12-12T10:00:00.000Z', tool: 'a', experiment: 'E1' }, spawned: { at: '2026-12-12T10:00:01.000Z', pid: 7 }, spawnFailed: null, end: { at: '2026-12-12T10:01:00.000Z', complete: true }, notes: [] };
  const at = (iso) => Date.parse(iso);
  const judge = (extra) => evaluateGate({ ledger: { attempts: [ended], records: 3, damaged: 0 }, nowMs: at('2026-12-12T10:01:10.000Z'), ...extra });
  assert.deepEqual(judge({}), { refusals: [], waitMs: 80_000, referenceMs: at('2026-12-12T10:01:00.000Z') });
  assert.equal(judge({ nowMs: at('2026-12-12T10:02:29.999Z') }).waitMs, 1);
  assert.equal(judge({ nowMs: at('2026-12-12T10:02:30.000Z') }).waitMs, 0);
  assert.equal(judge({ state: { records: 3, lastAt: '2026-12-12T10:01:05.000Z' } }).waitMs, 85_000, 'a later note also moves the reference');
  assert.equal(evaluateGate({ ledger: foldLedger(''), nowMs: BASE }).waitMs, 0, 'nothing on record: nothing to wait for');
  const codes = (extra) => judge(extra).refusals.map((entry) => entry.code);
  assert.deepEqual(codes({ stopMarkers: ['x/LAUNCH-STOP.json'] }), ['stop-file']);
  assert.deepEqual(codes({ incidents: [{ id: 'INC-1', status: 'open', kind: 'close-blocked', summary: 's' }] }), ['open-incident']);
  assert.deepEqual(codes({ ledger: { attempts: [ended], records: 3, damaged: 1 } }), ['ledger-damaged']);
  assert.deepEqual(codes({ state: { records: 4 } }), ['ledger-truncated']);
  assert.deepEqual(codes({ experiment: 'E1' }), ['experiment-already-started']);
  assert.deepEqual(codes({ experiment: 'E2' }), []);
  assert.deepEqual(codes({ nowMs: at('2026-12-12T09:00:00.000Z') }), ['clock-behind-ledger'], 'a clock that went back does not open the gate');
  const open = { ...ended, id: 'L-2', end: null };
  const incomplete = { ...ended, id: 'L-3', end: { at: '2026-12-12T10:01:00.000Z', complete: false } };
  const blocked = (incidents) => evaluateGate({ ledger: { attempts: [open, incomplete], records: 5, damaged: 0 }, incidents, nowMs: at('2026-12-12T12:00:00.000Z') }).refusals.map((entry) => entry.code);
  assert.deepEqual(blocked([]), ['attempt-open', 'attempt-incomplete']);
  assert.deepEqual(blocked([{ id: 'INC-1', status: 'resolved', evidence: { launchId: 'L-2' } }]), ['attempt-incomplete'], 'released one by one, by the incident that names the attempt');
  assert.deepEqual(blocked([{ id: 'INC-1', status: 'resolved', evidence: {} }, { id: 'INC-2', status: 'resolved', evidence: { launchId: 'L-9' } }]), ['attempt-open', 'attempt-incomplete'], 'a resolved incident that names nothing, or another attempt, releases nothing');
  assert.deepEqual(blocked([{ id: 'INC-1', status: 'open', kind: 'attempt-not-concluded', summary: 's', evidence: { launchId: 'L-2' } }]), ['open-incident', 'attempt-open', 'attempt-incomplete'], 'an OPEN incident releases nothing');
});

// ---- a start ----

test('a plain start is the start a person makes: no argument at all reaches the application, and every rule of the gate still applies to it', async () => {
  const w = await world();
  try {
    const profile = w.userData('default-profile');
    const attempt = await w.gate.launch({ tool: 'test-tool', executable: EXE, userData: profile, experiment: 'RV-1', plain: true });
    const { begin } = (await w.ledger()).attempts[0];
    assert.deepEqual(w.spawned[0].args, [], 'no user data folder, no debugging port, no Chromium log, no switch');
    assert.deepEqual(begin.args, []);
    assert.equal(begin.plain, true);
    assert.equal(begin.cdp, 'none');
    assert.equal(begin.chromiumLog, null);
    assert.equal(begin.userData, profile, 'the default folder is on record, for the gate\'s own checks');
    assert.equal(attempt.cdpPort(), null);
    // what would turn it into a diagnostic start is an error of the driver, before anything is on the ledger
    for (const extra of [{ args: ['--enable-logging'] }, { args: ['--anything'] }, { logFolder: path.join(w.root, 'logs') }, { cdp: true }]) {
      await assert.rejects(w.gate.launch({ tool: 'test-tool', executable: EXE, userData: w.userData('other'), plain: true, ...extra }), /a plain start passes no argument/u);
    }
    assert.equal((await w.ledger()).attempts.length, 1);
    // the rules: one start per experiment, the profile of an earlier start only when the driver says so, and the gap
    await done(w, attempt);
    assert.deepEqual(await refusalCodes(w.gate.launch({ tool: 'test-tool', executable: EXE, userData: w.userData('x'), experiment: 'RV-1', plain: true })), ['experiment-already-started']);
    assert.deepEqual(await refusalCodes(w.gate.launch({ tool: 'test-tool', executable: EXE, userData: profile, experiment: 'RV-2', plain: true })), ['user-data-reused']);
    const endedAt = w.t;
    await w.gate.launch({ tool: 'test-tool', executable: EXE, userData: profile, experiment: 'RV-2', plain: true, reuseUserData: true });
    assert.ok(w.spawned[1].at - endedAt >= MIN_GAP_MS, 'the gap is the same for a plain start');
    assert.deepEqual(w.spawned[1].args, []);
  } finally { await w.end(); }
});

test('a start is identified in full on the ledger BEFORE the process exists, with a debugging port and a Chromium log that belong to this start only', async () => {
  const w = await world();
  try {
    const logs = path.join(w.root, 'logs');
    const attempt = await w.launch('one', { experiment: 'E07', purpose: 'a test', logFolder: logs, args: ['--some-switch'] });
    assert.match(attempt.id, /^L-20261212T100000Z-[0-9a-f]{4}$/u);
    assert.deepEqual(w.sleeps, [], 'nothing on record: no wait');
    const ledger = await w.ledger();
    const { begin, spawned } = ledger.attempts[0];
    assert.equal(begin.tool, 'test-tool');
    assert.equal(begin.experiment, 'E07');
    assert.equal(begin.executable, EXE);
    assert.equal(begin.exeSha256, 'a'.repeat(64));
    assert.equal(begin.exeBytes, 1234);
    assert.equal(begin.userData, w.userData('one'));
    assert.equal(begin.driverPid, process.pid);
    assert.equal(begin.cdp, 'dynamic');
    assert.equal(begin.chromiumLog, path.join(logs, `${attempt.id}-chromium.log`));
    assert.deepEqual(begin.args, [`--user-data-dir=${w.userData('one')}`, '--remote-debugging-port=0', '--enable-logging=file', `--log-file=${begin.chromiumLog}`, '--v=1', '--some-switch']);
    assert.deepEqual(w.spawned[0].args, begin.args, 'what is on record is what was started');
    assert.equal(spawned.pid, attempt.pid);
    assert.ok(Date.parse(begin.at) <= Date.parse(spawned.at));
    assert.equal(attempt.cdpPort(), null, 'the port is the one the application writes down; nobody picked a number');
    await mkdir(w.userData('one'), { recursive: true });
    await writeFile(path.join(w.userData('one'), 'DevToolsActivePort'), '51234\n/devtools/browser/abc\n');
    assert.equal(attempt.cdpPort(), 51234);
    assert.equal(readDevToolsPort(path.join(w.root, 'nowhere')), null);
    assert.equal(attempt.securitySignal(), false);
    assert.equal(existsSync(w.gate.files.mutex), false, 'the mutex is released');
    // a second start has its own log file and its own identity
    await done(w, attempt);
    const second = await w.launch('two', { logFolder: logs });
    assert.notEqual(second.chromiumLog, attempt.chromiumLog);
    assert.notEqual(second.id, attempt.id);
  } finally { await w.end(); }
});

test('AT LEAST 90 SECONDS AFTER THE END OF THE PREVIOUS ATTEMPT, waited inside the gate; a different tool, experiment, executable folder or user data folder changes nothing', async () => {
  const w = await world();
  try {
    const first = await w.launch('a');
    w.t += 40_000; // the application ran for 40 s
    await done(w, first);
    const endedAt = w.t;
    w.t += 1_300; // the E06 driver asked for the next start 1.3 s after the end
    const second = await w.gate.launch({ tool: 'another-driver', executable: EXE, userData: path.join(w.root, 'elsewhere', 'data'), experiment: 'another-experiment' });
    assert.deepEqual(w.sleeps, [MIN_GAP_MS - 1_300]);
    assert.equal(w.spawned[1].at - endedAt, MIN_GAP_MS);
    assert.ok(w.reports.some((line) => /waiting 89 s/u.test(line)));
    // the gap is counted from the END (the conclusion), not from the start: a long run does not use it up
    w.t += 600_000;
    await done(w, second);
    w.sleeps.length = 0;
    await w.launch('c');
    assert.deepEqual(w.sleeps, [MIN_GAP_MS]);
    // and after enough time nothing is waited for
    const third = (await w.ledger()).attempts[2];
    await w.gate.conclude({ id: third.id, pid: third.spawned.pid, executable: EXE, userData: w.userData('c'), launchBeganAtMs: w.t }, { complete: true, outcome: 'PASSED' });
    w.t += MIN_GAP_MS;
    w.sleeps.length = 0;
    await w.launch('d');
    assert.deepEqual(w.sleeps, []);
  } finally { await w.end(); }
});

test('a second gate object over the same folder (another process, another driver) is judged by the same ledger', async () => {
  const w = await world();
  try {
    const first = await w.launch('a');
    await done(w, first);
    const sleeps = [];
    const other = createLaunchGate({ stateFolder: w.state, incidentsFolder: w.incidents, clock: () => w.t, sleep: async (ms) => { sleeps.push(ms); w.t += ms; }, spawnProcess: () => ({ pid: 9, exited: new Promise(() => {}), exitCode: () => null, unref() {} }), hashFile: async () => ({ sha256: 'b', bytes: 1 }), securityLogs: null, watch: false });
    await other.launch({ tool: 'other', executable: EXE, userData: w.userData('b') });
    assert.deepEqual(sleeps, [MIN_GAP_MS]);
    assert.equal((await w.ledger()).attempts.length, 2);
  } finally { await w.end(); }
});

test('an attempt that was never concluded blocks every later start; the gate opens ONE incident that names it; only the owner\'s resolution of that incident releases it, and the gap still applies', async () => {
  const w = await world();
  try {
    const first = await w.launch('a'); // its driver "crashed": no conclude
    w.t += 3_600_000;
    assert.deepEqual(await refusalCodes(w.launch('b')), ['open-incident', 'attempt-open']);
    assert.deepEqual(await refusalCodes(w.launch('c', { tool: 'other-driver' })), ['open-incident', 'attempt-open']);
    const incidents = await listIncidents(w.incidents);
    assert.equal(incidents.length, 1, 'opened once, not once per refusal');
    assert.equal(incidents[0].kind, 'attempt-not-concluded');
    assert.equal(incidents[0].evidence.launchId, first.id);
    assert.deepEqual(incidents[0].processes, [{ role: 'application', pid: first.pid }]);
    assert.equal(w.spawned.length, 1, 'nothing was started');
    assert.equal(existsSync(w.gate.files.mutex), false, 'a refusal releases the mutex');
    // the owner's decision, recorded by the incident tool (here on a temporary folder, by the test)
    await resolveIncident(w.incidents, incidents[0].id, { decision: 'the process was inspected and is gone', reference: 'test', ownerConfirmed: true }, new Date(w.t));
    w.sleeps.length = 0;
    await w.launch('b');
    assert.equal(w.spawned.length, 2);
    assert.deepEqual(w.sleeps, [], 'an hour has passed since the last record');
  } finally { await w.end(); }
});

test('an end that the driver could not confirm: the incident carries the driver\'s own details and the attempt, the start after it is refused, and a system-level class also writes the STOP file', async () => {
  const w = await world();
  try {
    const first = await w.launch('a');
    const verdict = await w.gate.conclude(first, { complete: false, outcome: 'CLOSE_BLOCKED', summary: 'no end', incident: { kind: 'close-blocked', classification: 'CLOSE_BLOCKED', summary: 'no end within 30 s', runId: 'RUN-1', evidence: { runFolder: 'somewhere' } }, leftRunning: [{ role: 'application', pid: first.pid }, { role: 'backend', pid: 777 }] });
    assert.equal(verdict.complete, false);
    assert.deepEqual(verdict.reasons, ['the driver did not confirm the complete end of the attempt']);
    const [incident] = await listIncidents(w.incidents);
    assert.equal(incident.id, verdict.incidentId);
    assert.equal(incident.kind, 'close-blocked');
    assert.equal(incident.runId, 'RUN-1');
    assert.deepEqual(incident.evidence, { runFolder: 'somewhere', launchId: first.id, ledger: w.gate.files.ledger, userData: first.userData, chromiumLog: null });
    assert.deepEqual(incident.processes, [{ role: 'application', pid: first.pid }, { role: 'backend', pid: 777 }]);
    assert.equal(existsSync(w.gate.files.stop), false, 'a blocked close is not a system-level class');
    const end = (await w.ledger()).attempts[0].end;
    assert.equal(end.complete, false);
    assert.equal(end.incidentId, incident.id);
    w.t += 3_600_000;
    assert.deepEqual(await refusalCodes(w.launch('b')), ['open-incident', 'attempt-incomplete']);
    assert.equal((await listIncidents(w.incidents)).length, 1, 'no second incident for an attempt that already has one');
  } finally { await w.end(); }
  const s = await world();
  try {
    const attempt = await s.launch('a');
    await s.gate.conclude(attempt, { complete: false, outcome: 'SUSPECTED_PROCESS_START_STALL', incident: { kind: 'suspected-process-start-stall', classification: 'SUSPECTED_PROCESS_START_STALL', summary: 'the launch call took 122 s' } });
    const stop = JSON.parse(await readFile(s.gate.files.stop, 'utf8'));
    assert.equal(stop.class, 'SUSPECTED_PROCESS_START_STALL');
    assert.equal(stop.launchId, attempt.id);
    const resolved = await listIncidents(s.incidents);
    await resolveIncident(s.incidents, resolved[0].id, { decision: 'the left process was inspected and has ended', reference: 'test', ownerConfirmed: true }, new Date(s.t));
    s.t += 3_600_000;
    assert.deepEqual(await refusalCodes(s.launch('b')), ['stop-file'], 'the STOP file is its own lock: resolving the incident does not remove it, and the gate never does');
  } finally { await s.end(); }
});

test('STOP files: the gate\'s own and a system-stall STOP of a session folder next to it refuse every start; the gate deletes neither', async () => {
  const w = await world();
  try {
    await mkdir(path.join(w.state, 'norton-compat'), { recursive: true });
    await mkdir(path.join(w.state, 'some-session'), { recursive: true });
    await writeFile(path.join(w.state, 'some-session', 'STOP.json'), '{}');
    await (await w.launch('pre')).unref();
    const ledger = await w.ledger();
    await w.gate.conclude({ id: ledger.attempts[0].id, pid: 1, executable: EXE, userData: w.userData('pre'), launchBeganAtMs: w.t }, { complete: true, outcome: 'PASSED' });
    w.t += 3_600_000;
    await writeFile(path.join(w.state, 'norton-compat', 'SYSTEM-STALL-STOP.json'), '{}');
    assert.deepEqual(await refusalCodes(w.launch('a')), ['stop-file']);
    await writeFile(path.join(w.state, GATE_FILES.stop), '{}');
    assert.deepEqual(await refusalCodes(w.launch('a')), ['stop-file', 'stop-file']);
    assert.equal(existsSync(path.join(w.state, GATE_FILES.stop)) && existsSync(path.join(w.state, 'norton-compat', 'SYSTEM-STALL-STOP.json')), true);
    const status = await w.gate.status();
    assert.equal(status.refusals.length, 2);
    assert.equal(status.minGapMs, MIN_GAP_MS);
  } finally { await w.end(); }
});

test('an incident that any QA tool opened (not only the gate\'s own) refuses the start', async () => {
  const w = await world();
  try {
    await mkdir(w.incidents, { recursive: true });
    await writeFile(path.join(w.incidents, 'INC-20261212T090000Z-abcd.json'), JSON.stringify({ schema: 1, id: 'INC-20261212T090000Z-abcd', kind: 'suspected-system-stall', summary: 'an older incident', openedAt: '2026-12-12T09:00:00.000Z' }));
    assert.deepEqual(await refusalCodes(w.launch('a')), ['open-incident']);
    assert.equal(w.spawned.length, 0);
  } finally { await w.end(); }
});

test('one start per experiment: a second start under the same experiment id is refused, whatever the tool and however much later', async () => {
  const w = await world();
  try {
    await done(w, await w.launch('a', { experiment: 'E07' }));
    w.t += 86_400_000;
    assert.deepEqual(await refusalCodes(w.launch('b', { experiment: 'E07' })), ['experiment-already-started']);
    assert.deepEqual(await refusalCodes(w.gate.launch({ tool: 'other', executable: EXE, userData: w.userData('c'), experiment: 'E07' })), ['experiment-already-started']);
    await w.launch('d', { experiment: 'E08' });
    assert.equal(w.spawned.length, 2);
  } finally { await w.end(); }
});

test('what a driver may not choose: the data folder switch, the debugging port, the log file; and what it must give: its name, an existing executable, absolute paths', async () => {
  const w = await world();
  try {
    for (const argument of ['--remote-debugging-port=9333', '--user-data-dir=C:\\x', '--log-file=C:\\x.log', '--enable-logging', '--enable-logging=stderr']) {
      await assert.rejects(w.launch('a', { args: [argument] }), /is set by the launch gate itself/u, argument);
    }
    await assert.rejects(w.gate.launch({ executable: EXE, userData: w.userData('a') }), /name of the tool/u);
    await assert.rejects(w.gate.launch({ tool: 't', executable: path.join(w.root, 'missing.exe'), userData: w.userData('a') }), /existing executable/u);
    await assert.rejects(w.gate.launch({ tool: 't', executable: 'relative.exe', userData: w.userData('a') }), /existing executable/u);
    await assert.rejects(w.gate.launch({ tool: 't', executable: EXE, userData: 'relative-folder' }), /absolute path/u);
    assert.equal(w.spawned.length, 0);
    assert.equal(existsSync(w.gate.files.ledger), false, 'a request that is not a valid start leaves no record and takes no lock');
    assert.throws(() => createLaunchGate({ stateFolder: w.state }), /needs its state folder and the incidents folder/u);
  } finally { await w.end(); }
});

test('the user data folder: one that still holds the lock of a running application, or that an earlier start used, is refused (a restart of the same data says so explicitly)', async () => {
  const w = await world();
  try {
    await mkdir(w.userData('locked'), { recursive: true });
    await writeFile(path.join(w.userData('locked'), 'lockfile'), '');
    assert.deepEqual(await refusalCodes(w.launch('locked')), ['user-data-in-use']);
    await done(w, await w.launch('a'));
    assert.deepEqual(await refusalCodes(w.launch('a')), ['user-data-reused']);
    await w.launch('a', { reuseUserData: true });
    assert.equal(w.spawned.length, 2);
    assert.deepEqual(w.sleeps, [MIN_GAP_MS], 'a restart of the same data is a start like any other');
  } finally { await w.end(); }
});

test('two starts at once: the mutex refuses the second one, and a mutex left by a driver that died inside the gate is never removed by the gate', async () => {
  const w = await world();
  try {
    await mkdir(w.state, { recursive: true });
    await writeFile(w.gate.files.mutex, '{"pid":1}');
    assert.deepEqual(await refusalCodes(w.launch('a')), ['gate-busy']);
    assert.equal(existsSync(w.gate.files.mutex), true);
    assert.equal(w.spawned.length, 0);
    await rm(w.gate.files.mutex);
    // two calls in the same moment: exactly one starts
    const results = await Promise.allSettled([w.launch('a'), w.launch('b')]);
    assert.deepEqual(results.map((entry) => entry.status).sort(), ['fulfilled', 'rejected']);
    assert.ok(results.find((entry) => entry.status === 'rejected').reason instanceof LaunchRefused);
    assert.equal(w.spawned.length, 1);
  } finally { await w.end(); }
});

test('a damaged or shortened ledger never opens the gate', async () => {
  const w = await world();
  try {
    await done(w, await w.launch('a'));
    w.t += 3_600_000;
    const text = await readFile(w.gate.files.ledger, 'utf8');
    await writeFile(w.gate.files.ledger, text.split('\n').slice(0, 2).join('\n') + '\n');
    assert.deepEqual(await refusalCodes(w.launch('b')), ['open-incident', 'ledger-truncated', 'attempt-open'], 'a removed end record is not a way around the gap or the block');
    await writeFile(w.gate.files.ledger, `${text}not json\n`);
    assert.ok((await refusalCodes(w.launch('c'))).includes('ledger-damaged'));
    await rm(w.gate.files.ledger);
    assert.ok((await refusalCodes(w.launch('d'))).includes('ledger-truncated'), 'a deleted ledger is a shortened ledger');
  } finally { await w.end(); }
});

test('a process that could not be created is on record as not started, is not an open attempt, and still counts for the gap', async () => {
  let fail = true;
  const w = await world({ spawnProcess: () => { if (fail) throw new Error('spawn EACCES'); return { pid: 4242, exited: new Promise(() => {}), exitCode: () => null, unref() {} }; } });
  try {
    await assert.rejects(w.launch('a'), /spawn EACCES/u);
    assert.equal(attemptState((await w.ledger()).attempts[0]), 'not-started');
    assert.equal(existsSync(w.gate.files.mutex), false);
    fail = false;
    await w.launch('b');
    assert.deepEqual(w.sleeps, [MIN_GAP_MS]);
    assert.deepEqual(await listIncidents(w.incidents), []);
  } finally { await w.end(); }
  const none = await world({ spawnProcess: () => ({ pid: undefined, exited: Promise.resolve({ error: 'ENOENT' }), exitCode: () => null, unref() {} }) });
  try {
    await assert.rejects(none.launch('a'), /could not be started/u);
    assert.equal(attemptState((await none.ledger()).attempts[0]), 'not-started');
  } finally { await none.end(); }
});

// ---- the security product's log (read through an injected reader) ----

const LATE = { id: '77', at: '2026-12-12T10:00:01.000Z', state: 'TIMEOUT', writerPid: 100 };
const OPEN = { id: '77', at: '2026-12-12T10:00:01.000Z', state: 'PENDING', writerPid: 100 };
const CLOSED = { id: '77', at: '2026-12-12T10:00:01.000Z', state: 'COMPLETED', finishedAt: '2026-12-12T10:00:27.000Z', verdict: '1', seconds: 26, writerPid: 100 };
// what the reader returns: the scans of the executable with their states; the automatic-sandbox text is context and is the same bare "Sandboxing" in every case, because it decides nothing
const scansOf = (analyses) => ({ available: true, scans: { read: true, started: analyses.length, analyses, pending: analyses.filter((item) => item.state === 'PENDING'), timeout: analyses.filter((item) => item.state === 'TIMEOUT'), open: analyses.filter((item) => item.state !== 'COMPLETED').map((item) => item.id) }, autosandbox: { read: true, entries: 1, last: 'Sandboxing' } });
const custody = scansOf([LATE]);
const analysing = scansOf([OPEN]);
const analysed = scansOf([CLOSED]);
const scanning = (ids) => scansOf(ids.map((id) => ({ ...OPEN, id })));

test('an analysis of this start in the state TIMEOUT (a scan the product started and did not report finished within 90 s): the end is NOT complete whatever the driver says, the class is SECURITY_SANDBOX_SIGNAL, the STOP file is written, the incident names the attempt', async () => {
  const w = await world({ security: () => custody });
  try {
    const attempt = await w.launch('a');
    const verdict = await w.gate.conclude(attempt, { complete: true, outcome: 'PASSED', summary: 'everything looked fine' });
    assert.equal(verdict.complete, false);
    assert.equal(verdict.custody, true);
    assert.equal(verdict.outcome, 'SECURITY_SANDBOX_SIGNAL');
    assert.equal(JSON.parse(await readFile(w.gate.files.stop, 'utf8')).class, 'SECURITY_SANDBOX_SIGNAL');
    const [incident] = await listIncidents(w.incidents);
    assert.equal(incident.kind, 'security-sandbox-signal');
    assert.equal(incident.evidence.launchId, attempt.id);
    const end = (await w.ledger()).attempts[0].end;
    assert.equal(end.outcome, 'SECURITY_SANDBOX_SIGNAL');
    assert.deepEqual(end.security.timeout, [LATE]);
    assert.match(verdict.reasons[0], /did not report the end of its analysis of the executable under test within 90 s \(state TIMEOUT.*\): scan 77$/u);
    assert.deepEqual(w.securityCalls[0], { logs: { autosandbox: 'unused', detections: 'unused' }, executable: EXE, scope: attempt.scan, sinceMs: attempt.launchBeganAtMs, nowMs: w.t }, 'asked about the files of this attempt since this start, at the gate\'s own time');
    assert.equal(attempt.scan.executable, EXE.replace(/\//gu, '\\').toLowerCase());
    w.t += 86_400_000;
    assert.deepEqual(await refusalCodes(w.launch('b')), ['stop-file', 'open-incident', 'attempt-incomplete']);
  } finally { await w.end(); }
});

test('scans the product has not reported finished yet: the conclusion waits for them (bounded by the detector\'s own limit), and an end is complete only when their ends came', async () => {
  let reads = 0;
  const finishing = await world({ security: () => { reads += 1; return reads <= 3 ? scanning(['77']) : QUIET; } });
  try {
    const attempt = await finishing.launch('a');
    const verdict = await done(finishing, attempt);
    assert.equal(verdict.complete, true);
    assert.deepEqual(finishing.sleeps, [5_000, 5_000, 5_000], 'read again every few seconds until the scan is reported finished');
    assert.deepEqual(await listIncidents(finishing.incidents), []);
  } finally { await finishing.end(); }
  const never = await world({ security: () => scanning(['78', '79']) });
  try {
    const attempt = await never.launch('a');
    const verdict = await done(never, attempt);
    assert.equal(verdict.complete, false);
    assert.equal(never.sleeps.reduce((sum, ms) => sum + ms, 0), SCAN_SETTLE_MS);
    assert.match(verdict.reasons[0], /still in progress \(state PENDING: scan 78, 79\)/u);
    const [incident] = await listIncidents(never.incidents);
    assert.equal(incident.kind, 'attempt-not-concluded');
    assert.equal(existsSync(never.gate.files.stop), false, 'a scan that is still in progress blocks the next start through the incident; the STOP file is for the system-level classes');
  } finally { await never.end(); }
});

test('BEFORE the next start the log is read once more about the PREVIOUS attempt: a scan that appeared after its conclusion and was never reported finished refuses the start and is a STOP', async () => {
  let late = false;
  const w = await world({ security: () => (late ? custody : QUIET) });
  try {
    const first = await w.launch('a');
    assert.equal((await done(w, first)).complete, true);
    late = true; // the entry reached the log after the attempt was concluded (a log can be late)
    w.t += 3_600_000;
    assert.deepEqual(await refusalCodes(w.launch('b')), ['security-log']);
    assert.equal(JSON.parse(await readFile(w.gate.files.stop, 'utf8')).launchId, first.id);
    assert.equal((await listIncidents(w.incidents))[0].kind, 'security-sandbox-signal');
    assert.equal(w.spawned.length, 1);
    assert.deepEqual(await refusalCodes(w.launch('c')), ['stop-file', 'open-incident']);
  } finally { await w.end(); }
});

test('logs that cannot be read stop nothing and prove nothing: the end is the driver\'s, and the record says that the log was not available', async () => {
  const w = await world({ security: () => UNAVAILABLE });
  try {
    const attempt = await w.launch('a');
    const verdict = await done(w, attempt);
    assert.equal(verdict.complete, true);
    const end = (await w.ledger()).attempts[0].end;
    assert.equal(end.security.available, false, 'the absence of a warning is recorded as "not read", never as "safe"');
    assert.match(end.security.reason, /no log location/u);
    await w.launch('b');
    assert.equal(w.spawned.length, 2);
  } finally { await w.end(); }
});

// ---- real (tiny) processes, and the gate of this repository ----

test('the detached launcher on a tiny synthetic process: an id at once, an exit that is reported, nothing left behind', async () => {
  const child = spawnDetachedProcess(process.execPath, ['-e', 'process.exit(7)']);
  assert.ok(Number.isInteger(child.pid));
  assert.deepEqual(await child.exited, { code: 7, signal: null });
  assert.equal(child.exitCode(), 7);
  const missing = spawnDetachedProcess(path.join(os.tmpdir(), 'ds1tr-no-such-program.exe'), []);
  assert.match((await missing.exited).error, /ENOENT/u);
});

test('the whole gate with its real launcher, hashing and clock, on a synthetic process that ends at once (never the application)', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-gate-real-'));
  try {
    const gate = createLaunchGate({ stateFolder: path.join(root, 'state'), incidentsFolder: path.join(root, 'state', 'incidents'), securityLogs: null, watch: false });
    // `node` does not know the switches the gate adds and ends with an error code: that is the whole synthetic "application"
    const attempt = await gate.launch({ tool: 'gate-self-test', executable: process.execPath, userData: path.join(root, 'data'), cdp: false });
    assert.ok(Number.isInteger(attempt.pid));
    const exit = await attempt.exited;
    assert.notEqual(exit.code, 0);
    const verdict = await gate.conclude(attempt, { complete: true, outcome: 'ENDED', summary: 'the synthetic process ended' });
    assert.equal(verdict.complete, true);
    assert.equal(verdict.security.available, false);
    const ledger = foldLedger(await readFile(gate.files.ledger, 'utf8'));
    assert.match(ledger.attempts[0].begin.exeSha256, /^[0-9a-f]{64}$/u);
    assert.ok(ledger.attempts[0].begin.exeBytes > 1_000_000);
    assert.equal(ledger.attempts[0].begin.cdp, 'none');
    assert.equal((await gate.status()).waitMs > MIN_GAP_MS - 5_000, true, 'the real clock: the gap has just begun');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('the gate of this repository keeps its ledger in ONE fixed place under the git-ignored workspace, found from the location of the code', () => {
  const gate = productionLaunchGate();
  const repository = path.resolve(here, '..', '..', '..');
  assert.equal(gate.files.ledger, path.join(repository, '.workspace', 'final-qa', GATE_FILES.ledger));
  assert.equal(gate.files.stop, path.join(repository, '.workspace', 'final-qa', GATE_FILES.stop));
  assert.deepEqual(Object.keys(gate).sort(), ['conclude', 'external', 'files', 'launch', 'note', 'recordExternal', 'sessionStartMs', 'status']);
});

test('a scan of the previous attempt that is still in progress, found only before the next start, blocks through an incident (no STOP file); once the owner has resolved it, the same old log entry is not judged again', async () => {
  let late = false;
  const w = await world({ security: () => (late ? scanning(['91']) : QUIET) });
  try {
    const first = await w.launch('a');
    await done(w, first);
    late = true;
    w.t += 3_600_000;
    assert.deepEqual(await refusalCodes(w.launch('b')), ['security-log']);
    assert.equal(existsSync(w.gate.files.stop), false);
    const [incident] = await listIncidents(w.incidents);
    assert.equal(incident.kind, 'attempt-not-concluded');
    assert.equal(incident.evidence.launchId, first.id);
    assert.deepEqual(await refusalCodes(w.launch('c')), ['open-incident']);
    await resolveIncident(w.incidents, incident.id, { decision: 'the scan entry was looked at; the product shows no activity', reference: 'test', ownerConfirmed: true }, new Date(w.t));
    await w.launch('d');
    assert.equal(w.spawned.length, 2, 'the log has not changed, and the owner\'s decision stands');
    assert.equal((await listIncidents(w.incidents)).length, 1);
  } finally { await w.end(); }
});

test('an incident of a driver that ended abnormally names its attempts as a list: no second incident is opened for them, and its resolution releases them', async () => {
  const w = await world();
  try {
    const first = await w.launch('a'); // never concluded
    await mkdir(w.incidents, { recursive: true });
    await writeFile(path.join(w.incidents, 'INC-20261212T100500Z-0001.json'), JSON.stringify({ schema: 1, id: 'INC-20261212T100500Z-0001', kind: 'driver-crashed', summary: 'the QA driver ended abnormally', openedAt: '2026-12-12T10:05:00.000Z', evidence: { launchIds: [first.id] } }));
    w.t += 3_600_000;
    assert.deepEqual(await refusalCodes(w.launch('b')), ['open-incident', 'attempt-open']);
    assert.equal((await listIncidents(w.incidents)).length, 1);
    await resolveIncident(w.incidents, 'INC-20261212T100500Z-0001', { decision: 'the application of that run was inspected and closed by hand', reference: 'test', ownerConfirmed: true }, new Date(w.t));
    await w.launch('b');
    assert.equal(w.spawned.length, 2);
  } finally { await w.end(); }
});

// ---- the states of the security product's analysis: PENDING stops nothing, TIMEOUT is the STOP ----

test('an analysis that is still PENDING when the attempt is concluded: the conclusion waits for it, and a completed analysis is a complete end with no STOP and no incident', async () => {
  let reads = 0;
  const w = await world({ security: () => { reads += 1; return reads <= 4 ? analysing : analysed; } });
  try {
    const attempt = await w.launch('a');
    const verdict = await done(w, attempt);
    assert.equal(verdict.complete, true);
    assert.equal(verdict.custody, false);
    assert.deepEqual(w.sleeps, [5_000, 5_000, 5_000, 5_000], 'read again every few seconds while the analysis is in progress');
    assert.equal(existsSync(w.gate.files.stop), false, 'PENDING is not a reason to stop');
    assert.deepEqual(await listIncidents(w.incidents), []);
    const end = (await w.ledger()).attempts[0].end;
    assert.deepEqual([end.outcome, end.security.analyses.map((item) => item.state)], ['PASSED', ['COMPLETED']]);
    w.t += MIN_GAP_MS;
    assert.ok(await w.launch('b'), 'and the next start is allowed after the gap');
  } finally { await w.end(); }
});

test('an analysis that is PENDING and then runs into TIMEOUT while the conclusion waits: SECURITY_SANDBOX_SIGNAL, the STOP file, an incident, and no later start', async () => {
  let reads = 0;
  const w = await world({ security: () => { reads += 1; return reads <= 3 ? analysing : custody; } });
  try {
    const attempt = await w.launch('a');
    const verdict = await done(w, attempt);
    assert.deepEqual([verdict.complete, verdict.custody, verdict.outcome], [false, true, 'SECURITY_SANDBOX_SIGNAL']);
    assert.deepEqual(w.sleeps, [5_000, 5_000, 5_000], 'the waiting ends as soon as the state is TIMEOUT');
    assert.equal(JSON.parse(await readFile(w.gate.files.stop, 'utf8')).class, 'SECURITY_SANDBOX_SIGNAL');
    assert.equal((await listIncidents(w.incidents))[0].kind, 'security-sandbox-signal');
    w.t += 86_400_000;
    assert.deepEqual(await refusalCodes(w.launch('b')), ['stop-file', 'open-incident', 'attempt-incomplete']);
  } finally { await w.end(); }
});

test('an analysis that stays PENDING for the whole waiting time of the conclusion is not a complete end (no confirmation is no confirmation), but it is not the STOP class either', async () => {
  const w = await world({ security: () => analysing });
  try {
    const attempt = await w.launch('a');
    const verdict = await done(w, attempt);
    assert.equal(verdict.complete, false);
    assert.equal(verdict.custody, false);
    assert.match(verdict.reasons[0], /still in progress \(state PENDING: scan 77\)/u);
    assert.equal(w.sleeps.reduce((sum, ms) => sum + ms, 0), SCAN_SETTLE_MS);
    assert.equal(existsSync(w.gate.files.stop), false);
    assert.equal((await listIncidents(w.incidents))[0].kind, 'attempt-not-concluded');
  } finally { await w.end(); }
});

test('BEFORE the next start: an analysis of the previous attempt that is still PENDING refuses the start without a STOP file; one in TIMEOUT is the STOP', async () => {
  let state = QUIET;
  const w = await world({ security: () => state });
  try {
    const first = await w.launch('a');
    assert.equal((await done(w, first)).complete, true);
    state = analysing; // an entry of the previous attempt reached the log after its conclusion and is not completed yet
    w.t += MIN_GAP_MS;
    assert.deepEqual(await refusalCodes(w.launch('b')), ['security-log']);
    assert.equal(existsSync(w.gate.files.stop), false, 'PENDING: refused, but not the STOP class');
    assert.equal((await listIncidents(w.incidents))[0].kind, 'attempt-not-concluded');
    assert.equal(w.spawned.length, 1);
  } finally { await w.end(); }
});

test('the watcher is given no time limit by the gate: the 90 seconds are a constant of the detector and no tool can pass another value, and the thread reads the detection log', async () => {
  const code = (await readFile(path.join(here, 'qaLaunchGate.mjs'), 'utf8')).split('\n').filter((line) => !line.trimStart().startsWith('//') && !line.trimStart().startsWith('*')).join('\n');
  assert.doesNotMatch(code, /timeoutMs/u);
  assert.doesNotMatch(code, /ANALYSIS_TIMEOUT_MS\s*=/u);
  const reader = await readFile(path.join(here, 'qaSecurityLog.mjs'), 'utf8');
  assert.match(reader, /export const ANALYSIS_TIMEOUT_MS = 90_000;/u);
  assert.match(code, /workerData: \{ file: securityLogs\.detections, /u);
  assert.equal(SCAN_SETTLE_MS > 90_000, true, 'the conclusion of an attempt waits at least as long as the detector needs to decide');
});

// ---------------------------------------------------------------- the files of an attempt: a Portable launcher and what it unpacks (qaSecurityLog.mjs, "WHICH FILES BELONG TO AN ATTEMPT")

const stampUtc = (ms) => new Date(ms).toISOString().replace('T', ' ').replace('Z', '');
const scanStarted = (ms, id, file) => `[${stampUtc(ms)}] [info   ] [cli_logic  ] [24132:29800] [BF599D: 143] snx scan started '${id}', '${file}'`;
const scanFinished = (ms, id) => `[${stampUtc(ms)}] [info   ] [cli_logic  ] [24132:29800] [BF599D: 143] snx scan finished (notify) '${id}', '1'`;

/** A gate with the REAL reading of the security logs over a text the test changes, the product's executable names, and a Portable launcher (a file of that name) with a temp folder of its own. */
async function portableWorld() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-gate-portable-'));
  const state = path.join(root, 'state');
  const w = { root, state, incidents: path.join(state, 'incidents'), t: BASE, detections: '', nextPid: 5000, spawned: [] };
  w.launcher = path.join(root, 'portable', 'DS1-Multi-Randomizer-9.9.9-Portable-x64.exe');
  w.temp = path.join(root, 'temp');
  w.unpacked = path.join(w.temp, '3LvJnGfpzoIaCUJ13n8eBGeOOOo', 'DS1 Multi Randomizer.exe');
  await mkdir(path.dirname(w.launcher), { recursive: true });
  await writeFile(w.launcher, 'not a program: only its path is used');
  const read = (file) => (file === 'detections' ? { ok: true, text: w.detections } : { ok: true, text: '' });
  w.gate = createLaunchGate({
    stateFolder: state, incidentsFolder: w.incidents, clock: () => w.t, sleep: async (ms) => { w.t += ms; }, hashFile: async () => ({ sha256: 'b'.repeat(64), bytes: 99 }),
    spawnProcess: (command, args, env) => { const child = { pid: w.nextPid++, exited: new Promise(() => {}), exitCode: () => null, unref() {} }; w.spawned.push({ command, env }); return child; },
    securityLogs: { autosandbox: 'autosandbox', detections: 'detections' }, readSecurity: (query) => securitySnapshot({ ...query, read }), watch: false, productExecutables: PRODUCT_EXECUTABLES,
  });
  w.launch = (name, extra = {}) => w.gate.launch({ tool: 'test-tool', executable: w.launcher, userData: path.join(root, 'userdata', name), env: { TEMP: w.temp, TMP: w.temp }, ...extra });
  w.ledger = async () => foldLedger(await readFile(w.gate.files.ledger, 'utf8'));
  w.end = () => rm(root, { recursive: true, force: true });
  return w;
}

test('THE FILES OF AN ATTEMPT are derived by the gate and written on the ledger before the process exists: the executable, its temp folder, the product\'s executable names; an application folder only when the executable is started from one', async () => {
  const w = await portableWorld();
  try {
    const attempt = await w.launch('a');
    const expected = { executable: normalizePath(w.launcher), appFolder: null, tempFolders: [normalizePath(w.temp)], names: ['ds1-multi-randomizer-9.9.9-portable-x64.exe', 'ds1 multi randomizer.exe', 'foghost.exe', 'dsrdatatool.exe'] };
    assert.deepEqual(attempt.scan, expected);
    assert.deepEqual((await w.ledger()).attempts[0].begin.scan, expected);
    assert.deepEqual(w.spawned[0].env, { TEMP: w.temp, TMP: w.temp }, 'the temp folder on record is the one the process was started with');
    await w.gate.conclude(attempt, { complete: true, outcome: 'PASSED' });
    // an unpacked application: the folder of the executable is the application's own when "resources" is next to it
    const app = path.join(w.root, 'variant');
    await mkdir(path.join(app, 'resources'), { recursive: true });
    await writeFile(path.join(app, 'DS1 Multi Randomizer.exe'), 'x');
    w.t += MIN_GAP_MS;
    const unpacked = await w.gate.launch({ tool: 'test-tool', executable: path.join(app, 'DS1 Multi Randomizer.exe'), userData: path.join(w.root, 'userdata', 'b'), env: { TEMP: w.temp } });
    assert.equal(unpacked.scan.appFolder, normalizePath(app));
    assert.deepEqual(unpacked.scan.names, ['ds1 multi randomizer.exe', 'foghost.exe', 'dsrdatatool.exe']);
  } finally { await w.end(); }
});

test('A PORTABLE ATTEMPT whose launcher was analysed and released, and whose unpacked main executable was never reported finished: SECURITY_SANDBOX_SIGNAL, the STOP file, and the record names the file', async () => {
  const w = await portableWorld();
  try {
    const attempt = await w.launch('a');
    const began = w.t;
    w.detections = [scanStarted(began + 2_000, '3904860054', w.launcher), scanFinished(began + 27_700, '3904860054'), scanStarted(began + 33_200, '4214899032', w.unpacked), scanStarted(began + 34_000, '77', path.join(w.temp, 'is-X1.tmp', 'SomeInstaller.exe'))].join('\r\n');
    w.t = began + 40_000;
    // what following the launcher's path alone says at the end of the wait: a finished scan and nothing else
    assert.deepEqual(securitySnapshot({ logs: { autosandbox: 'a', detections: 'd' }, executable: w.launcher, sinceMs: began, nowMs: began + 200_000, read: () => ({ ok: true, text: w.detections }) }).scans.analyses.map((item) => item.state), ['COMPLETED']);
    const verdict = await w.gate.conclude(attempt, { complete: true, outcome: 'PASSED', summary: 'the driver saw nothing wrong' });
    assert.deepEqual([verdict.complete, verdict.custody, verdict.outcome], [false, true, 'SECURITY_SANDBOX_SIGNAL']);
    assert.ok(w.t >= began + 33_200 + 90_000, 'the conclusion waited until the unpacked executable\'s own 90 seconds were over');
    assert.match(verdict.reasons[0], /: scan 4214899032 of "DS1 Multi Randomizer\.exe" in the temp folder of the attempt \(unpacked from, or started by, the executable under test\)$/u);
    assert.equal(JSON.parse(await readFile(w.gate.files.stop, 'utf8')).class, 'SECURITY_SANDBOX_SIGNAL');
    const end = (await w.ledger()).attempts[0].end;
    assert.deepEqual(end.security.analyses.map((item) => [item.id, item.state, item.match ?? 'executable']), [['3904860054', 'COMPLETED', 'executable'], ['4214899032', 'TIMEOUT', 'temp-name']], 'the other program in the temp folder is not on the record of this attempt');
    assert.deepEqual(await refusalCodes(w.launch('b')), ['stop-file', 'open-incident', 'attempt-incomplete']);
  } finally { await w.end(); }
});

test('BEFORE the next start the files of the PREVIOUS attempt are read from the ledger: an unpacked executable whose scan appeared after the conclusion and never ended refuses the start; a ledger record without them is read by its path, as before', async () => {
  const w = await portableWorld();
  try {
    const attempt = await w.launch('a');
    const began = w.t;
    w.t += 30_000;
    assert.equal((await w.gate.conclude(attempt, { complete: true, outcome: 'PASSED' })).complete, true, 'nothing in the log yet');
    w.detections = scanStarted(began + 31_000, '555', w.unpacked);
    w.t += MIN_GAP_MS + 60_000;
    let refused = null;
    try { await w.launch('b'); } catch (error) { refused = error; }
    assert.equal(refused?.name, 'LaunchRefused');
    assert.deepEqual(refused.refusals.map((entry) => entry.code), ['security-log']);
    assert.match(refused.refusals[0].text, /scan 555 of "DS1 Multi Randomizer\.exe" in the temp folder of the attempt/u);
    assert.equal(existsSync(w.gate.files.stop), true);
  } finally { await w.end(); }
  // a ledger written before attempts had their files on record
  const old = await world({ security: (query) => { old.query = query; return QUIET; } });
  try {
    await mkdir(old.state, { recursive: true });
    await writeFile(old.gate.files.ledger, [{ r: 'begin', id: 'L-OLD', at: new Date(BASE - 600_000).toISOString(), tool: 't', executable: EXE, userData: old.userData('old') }, { r: 'spawned', id: 'L-OLD', at: new Date(BASE - 599_000).toISOString(), pid: 1 }, { r: 'end', id: 'L-OLD', at: new Date(BASE - 500_000).toISOString(), complete: true, outcome: 'PASSED' }].map((record) => JSON.stringify(record)).join('\n') + '\n');
    await old.launch('new');
    assert.deepEqual([old.query.executable, old.query.scope], [EXE, null]);
  } finally { await old.end(); }
});

test('the product\'s executable names are the ones the packaging produces, the tools\' gate always uses them, and no driver can give an attempt other files to watch', async () => {
  const repository = path.resolve(here, '..', '..', '..');
  const productName = /^productName:\s*(.+)$/mu.exec(await readFile(path.join(here, '..', 'electron-builder.yml'), 'utf8'))[1].trim();
  assert.equal(PRODUCT_EXECUTABLES[0], `${productName}.exe`);
  const policy = await readFile(path.join(repository, 'tools', 'release', 'release-policy.json'), 'utf8');
  for (const name of PRODUCT_EXECUTABLES.slice(1)) assert.ok(policy.includes(name), `${name} is a file of the package`);
  assert.equal(Object.isFrozen(PRODUCT_EXECUTABLES), true);
  const source = await readFile(path.join(here, 'qaLaunchGate.mjs'), 'utf8');
  assert.match(source, /report: \(line\) => console\.log\(line\), productExecutables: PRODUCT_EXECUTABLES, defaultUserData \}\);/u);
  assert.match(source, /const \{ tool, executable, userData, experiment = null, purpose = null, args = \[\], logFolder = null, reuseUserData = false, env = undefined, plain = false \} = request \?\? \{\};/u, 'a launch request has no field for the files to watch');
  assert.match(source, /workerData: \{ file: securityLogs\.detections, sandboxFile: securityLogs\.autosandbox \?\? null, executable, scope, sinceMs,/u, 'the watching thread gets the same files');
  const w = await portableWorld();
  try {
    const attempt = await w.launch('a', { scan: { executable: 'c:\\elsewhere\\x.exe', tempFolders: [], names: [] }, scope: null, names: ['x.exe'] });
    assert.equal(attempt.scan.executable, normalizePath(w.launcher), 'what a driver passes is ignored');
    assert.equal(attempt.scan.names.includes('x.exe'), false);
  } finally { await w.end(); }
});

// ---- starts the gate does not make itself: they count for the gap all the same ----

const logLine = (ms, p, s, extra = {}) => JSON.stringify({ t: new Date(ms).toISOString(), p, s, ...extra });
const sessionLog = (bootMs, { quit = true, lastMs = bootMs + 4_000 } = {}) => [logLine(bootMs, 'ELECTRON_BOOT', 'START'), logLine(bootMs + 1_500, 'STARTUP_COMPLETE', 'DONE'), ...(quit ? [logLine(lastMs - 300, 'APP_QUIT', 'START'), logLine(lastMs, 'APP_QUIT', 'DONE')] : [logLine(lastMs, 'HEARTBEAT', 'INFO')])].join('\n') + '\n';
async function writeDefaultLog(w, text, { locked = false } = {}) {
  await mkdir(path.join(w.defaultUserData, 'logs'), { recursive: true });
  await writeFile(path.join(w.defaultUserData, 'logs', 'startup.log'), text);
  if (locked) await writeFile(path.join(w.defaultUserData, 'lockfile'), '');
}

test('the starts in an application\'s own start-up log: one per ELECTRON_BOOT line, each with its last line and whether its quit was recorded; lines without a time or that are not JSON are skipped', () => {
  const text = ['not json', JSON.stringify({ p: 'ELECTRON_BOOT', s: 'START' }), logLine(BASE - 5_000, 'APP_QUIT', 'DONE'), sessionLog(BASE).trimEnd(), '', sessionLog(BASE + 600_000, { quit: false, lastMs: BASE + 660_000 })].join('\r\n');
  assert.deepEqual(startupSessions(text), [{ bootMs: BASE, lastMs: BASE + 4_000, quit: true }, { bootMs: BASE + 600_000, lastMs: BASE + 660_000, quit: false }]);
  assert.deepEqual(startupSessions(''), []);
  assert.deepEqual(startupSessions(null), []);
});

test('A START THAT IS NOT A LAUNCH OF THE APPLICATION (a headless development Electron, a test program) takes its turn like one: it waits for the gap, is on the ledger before it runs, and the next start waits 90 s after ITS end', async () => {
  const w = await world();
  try {
    await done(w, await w.launch('a'));
    const endedAt = w.t;
    let ranAt = null; let onLedgerBeforeRun = null;
    const result = await w.gate.external({ tool: 'dpapi-test', kind: 'dev-electron-headless', detail: 'x' }, async () => {
      ranAt = w.t;
      onLedgerBeforeRun = (await w.ledger()).attempts.at(-1).external;
      assert.equal(existsSync(w.gate.files.mutex), true, 'nothing else can start while it runs');
      w.t += 7_000;
      return 'the result';
    });
    assert.equal(result, 'the result');
    assert.ok(ranAt - endedAt >= MIN_GAP_MS, 'it waited for the gap after the previous start');
    assert.equal(onLedgerBeforeRun.kind, 'dev-electron-headless');
    assert.equal(onLedgerBeforeRun.endedAt, null, 'the beginning is written first: a run that never returns still counts');
    const record = (await w.ledger()).attempts.at(-1);
    assert.equal(attemptState(record), 'concluded', 'it is never an open attempt of the application');
    assert.equal(record.external.tool, 'dpapi-test');
    assert.equal(Date.parse(record.external.endedAt), ranAt + 7_000);
    assert.equal(existsSync(w.gate.files.mutex), false);
    const externalEndedAt = w.t;
    await w.launch('b');
    assert.ok(w.spawned[1].at - externalEndedAt >= MIN_GAP_MS, 'the next start of the application counts from the end of the external start');
    assert.equal(w.spawned.length, 2, 'the gate itself started nothing for the external start');
  } finally { await w.end(); }
});

test('an external start that fails is still on the ledger with its end, the failure reaches the caller and the mutex is released; every refusal of the gate applies to it; it needs its tool, kind and function', async () => {
  const w = await world();
  try {
    await assert.rejects(w.gate.external({ tool: 't', kind: 'k' }, async () => { w.t += 1_000; throw new Error('the program failed'); }), /the program failed/u);
    const record = (await w.ledger()).attempts.at(-1).external;
    assert.match(record.error, /the program failed/u);
    assert.equal(Date.parse(record.endedAt), w.t);
    assert.equal(existsSync(w.gate.files.mutex), false);
    await assert.rejects(w.gate.external({ tool: 't' }, async () => 1), /needs the tool/u);
    await assert.rejects(w.gate.external({ tool: 't', kind: 'k' }), /needs the tool/u);
    await mkdir(w.state, { recursive: true });
    await writeFile(w.gate.files.stop, '{}');
    let ran = false;
    assert.deepEqual(await refusalCodes(w.gate.external({ tool: 't', kind: 'k' }, async () => { ran = true; })), ['stop-file']);
    assert.equal(ran, false, 'a refused external start runs nothing');
    assert.equal(existsSync(w.gate.files.mutex), false);
  } finally { await w.end(); }
});

test('a start somebody made outside the tools can be DECLARED (the Setup, an uninstaller, a start by hand): the gap counts from the end that was declared; an end in the future or without a time is refused', async () => {
  const w = await world();
  try {
    assert.throws(() => w.gate.recordExternal({ kind: 'setup', endedAt: 'yesterday' }), /needs its kind and the time it ended/u);
    assert.throws(() => w.gate.recordExternal({ endedAt: new Date(w.t).toISOString() }), /needs its kind/u);
    assert.throws(() => w.gate.recordExternal({ kind: 'setup', endedAt: new Date(w.t + 60_000).toISOString() }), /in the future/u);
    const id = w.gate.recordExternal({ kind: 'setup', endedAt: new Date(w.t - 30_000).toISOString(), detail: 'the owner ran the Setup' });
    assert.match(id, /^X-/u);
    const record = (await w.ledger()).attempts.at(-1).external;
    assert.equal(record.source, 'declared');
    assert.equal((await w.gate.status()).waitMs, MIN_GAP_MS - 30_000);
    await w.launch('a');
    assert.equal(w.spawned[0].at, BASE + MIN_GAP_MS - 30_000, 'the start waited until 90 s after the declared end');
  } finally { await w.end(); }
});

test('A START OF THE APPLICATION OUTSIDE THE GATE (by hand, from a shortcut) is seen in the application\'s own log of its default user data folder: status reports it without writing, the next start records it once and waits 90 s after its last line', async () => {
  const w = await world();
  try {
    await writeDefaultLog(w, sessionLog(BASE - 600_000) + sessionLog(BASE - 20_000, { lastMs: BASE - 10_000 }));
    const before = await w.gate.status();
    assert.equal(before.outsideStart.startedAt, new Date(BASE - 20_000).toISOString());
    assert.equal(before.outsideStart.running, false);
    assert.deepEqual(before.refusals, []);
    assert.equal(before.waitMs, MIN_GAP_MS - 10_000);
    assert.equal(existsSync(w.gate.files.ledger), false, 'status writes nothing');
    const first = await w.launch('a');
    assert.equal(w.spawned[0].at, BASE - 10_000 + MIN_GAP_MS);
    const externals = (await w.ledger()).attempts.filter((attempt) => attempt.external);
    assert.equal(externals.length, 1, 'only the LAST start of the log is looked at');
    assert.equal(externals[0].external.kind, 'application-start-outside-gate');
    assert.equal(externals[0].external.source, 'detected');
    await done(w, first);
    await w.launch('b');
    assert.equal((await w.ledger()).attempts.filter((attempt) => attempt.external).length, 1, 'the same outside start is written down once');
  } finally { await w.end(); }
});

test('an application that is RUNNING outside the gate (no quit in its log and its lock still in the folder) refuses every start, of the application and of an external program, and status says so', async () => {
  const w = await world();
  try {
    await writeDefaultLog(w, sessionLog(BASE - 20_000, { quit: false, lastMs: BASE - 5_000 }), { locked: true });
    assert.deepEqual((await w.gate.status()).refusals.map((entry) => entry.code), ['application-running-outside-gate']);
    assert.deepEqual(await refusalCodes(w.launch('a')), ['application-running-outside-gate']);
    assert.deepEqual(await refusalCodes(w.gate.external({ tool: 't', kind: 'k' }, async () => 1)), ['application-running-outside-gate']);
    assert.equal(w.spawned.length, 0);
    assert.equal(existsSync(w.gate.files.mutex), false);
    // the lock is gone (the application ended without recording its quit): the start is recorded as ended at its last line and the gap applies
    await rm(path.join(w.defaultUserData, 'lockfile'));
    await w.launch('a');
    assert.equal(w.spawned[0].at, BASE - 5_000 + MIN_GAP_MS);
  } finally { await w.end(); }
});

test('a start the gate made in the default user data folder is not an outside start; and the gate knows when it began the present session of a folder', async () => {
  const w = await world();
  try {
    assert.equal(w.gate.sessionStartMs(w.defaultUserData), null);
    const attempt = await w.gate.launch({ tool: 'test-tool', executable: EXE, userData: w.defaultUserData });
    const beganAt = w.t;
    await writeDefaultLog(w, sessionLog(BASE - 900_000) + sessionLog(w.t + 800, { lastMs: w.t + 9_000 }));
    w.t += 10_000;
    await done(w, attempt);
    assert.equal((await w.gate.status()).outsideStart, null);
    assert.equal(w.gate.sessionStartMs(w.defaultUserData), beganAt);
    assert.equal(w.gate.sessionStartMs(w.defaultUserData.toUpperCase()), beganAt, 'the folder is compared as Windows compares paths');
    assert.equal(w.gate.sessionStartMs(w.userData('never-started')), null);
    await w.launch('b');
    assert.equal((await w.ledger()).attempts.filter((attempt) => attempt.external).length, 0);
  } finally { await w.end(); }
});
