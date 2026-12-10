// Tests for the packaged-QA run bookkeeping (qaRun.mjs). Light and isolated: temporary folders only, no Electron, no application, no process is started.
import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  LOCK_FILE_NAME, acquireRunLock, appendResultLine, createRunRecord, describeKeyInspection, finishRunRecord, inspectKeyFile, newRunId, preserveLogs, redactLog, refusalMessage,
} from './qaRun.mjs';

const temporary = async () => mkdtemp(path.join(os.tmpdir(), 'ds1tr-qarun-test-'));
const exists = (file) => access(file).then(() => true, () => false);

test('a run id is sortable, unambiguous and unique per call', () => {
  const id = newRunId(new Date('2026-12-10T20:02:03Z'), '9f3a');
  assert.equal(id, 'qa-20261210T200203Z-9f3a');
  assert.notEqual(newRunId(), newRunId());
  assert.match(newRunId(), /^qa-\d{8}T\d{6}Z-[0-9a-f]{4}$/u);
});

test('only one run holds the lock; the second is refused and the first lock is untouched', async () => {
  const root = await temporary();
  try {
    const first = await acquireRunLock(root, { runId: 'qa-a', pid: 111, startedAt: '2026-12-10T20:00:00Z' });
    assert.equal(first.ok, true);
    const second = await acquireRunLock(root, { runId: 'qa-b', pid: 222, startedAt: '2026-12-10T20:01:00Z' });
    assert.equal(second.ok, false);
    assert.equal(second.held.runId, 'qa-a');
    const message = refusalMessage(second);
    assert.match(message, /qa-a/u);
    assert.match(message, /delete the lock file by hand/u);
    assert.match(message, /no process was stopped/u);
    assert.equal(JSON.parse(await readFile(path.join(root, LOCK_FILE_NAME), 'utf8')).runId, 'qa-a');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('a lock is released only after a normal PASS or FAIL; every other ending keeps it', async () => {
  const root = await temporary();
  try {
    for (const status of ['timeout', 'interrupted', 'crashed', 'running']) {
      const lock = await acquireRunLock(root, { runId: `qa-${status}`, pid: 1, startedAt: 'x' });
      assert.equal(lock.ok, true, status);
      await lock.release(status);
      assert.equal(await exists(path.join(root, LOCK_FILE_NAME)), true, `${status} keeps the lock`);
      await rm(path.join(root, LOCK_FILE_NAME)); // what the person does by hand
    }
    for (const status of ['passed', 'failed']) {
      const lock = await acquireRunLock(root, { runId: `qa-${status}`, pid: 1, startedAt: 'x' });
      await lock.release(status);
      assert.equal(await exists(path.join(root, LOCK_FILE_NAME)), false, `${status} releases the lock`);
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('a run never removes a lock that is not its own', async () => {
  const root = await temporary();
  try {
    const mine = await acquireRunLock(root, { runId: 'qa-mine', pid: 1, startedAt: 'x' });
    await rm(path.join(root, LOCK_FILE_NAME));
    await writeFile(path.join(root, LOCK_FILE_NAME), JSON.stringify({ runId: 'qa-other', pid: 9, startedAt: 'y', runFolder: 'z' }));
    await mine.release('passed');
    assert.equal(JSON.parse(await readFile(path.join(root, LOCK_FILE_NAME), 'utf8')).runId, 'qa-other');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('an unreadable lock is still a lock', async () => {
  const root = await temporary();
  try {
    await writeFile(path.join(root, LOCK_FILE_NAME), 'not json');
    const refused = await acquireRunLock(root, { runId: 'qa-c', pid: 3, startedAt: 'x' });
    assert.equal(refused.ok, false);
    assert.equal(refused.held, null);
    assert.match(refusalMessage(refused), /could not be read/u);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('the run folder keeps a status record and the result lines as they are written', async () => {
  const root = await temporary();
  try {
    const { folder } = await createRunRecord(root, 'qa-x', { startedAt: 'a', mode: 'unpacked-folder' });
    assert.equal(JSON.parse(await readFile(path.join(folder, 'run.json'), 'utf8')).status, 'running');
    appendResultLine(folder, 'PASS  one');
    appendResultLine(folder, 'FAIL  two  (why)');
    assert.equal(await readFile(path.join(folder, 'results.log'), 'utf8'), 'PASS  one\nFAIL  two  (why)\n');
    await finishRunRecord(folder, { status: 'failed', failed: 1 });
    const record = JSON.parse(await readFile(path.join(folder, 'run.json'), 'utf8'));
    assert.equal(record.status, 'failed');
    assert.equal(record.mode, 'unpacked-folder');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('redaction removes tokens, keys and long hexadecimal or base64 values and keeps ordinary lines', () => {
  const token = 'a'.repeat(8) + '-' + 'b'.repeat(4);
  const hex = '0123456789abcdef'.repeat(4);
  const text = [
    '{"time":"t","message":"DS1 Multi Randomizer 1.1.0 started (portable, public channel)"}',
    `{"apiToken":"${token}","key":"AAAA","other":1}`,
    `X-DS1TR-Token: ${token}`,
    `DS1TR_API_TOKEN=${token}`,
    `DS1TR_DEV_SPOILER_KEY=${hex}`,
    `"exeSha256":"${hex}"`,
    `blob ${'QUJD'.repeat(20)}==`,
  ].join('\n');
  const out = redactLog(text);
  assert.match(out, /started \(portable, public channel\)/u);
  assert.doesNotMatch(out, new RegExp(token, 'u'));
  assert.doesNotMatch(out, new RegExp(hex, 'u'));
  assert.doesNotMatch(out, /QUJDQUJD/u);
  assert.doesNotMatch(out, /"key":"AAAA"/u);
});

test('preserveLogs copies only app.log and startup.log, redacted, and reports what it could not copy', async () => {
  const userData = await temporary();
  const folder = await temporary();
  try {
    await mkdir(path.join(userData, 'logs'), { recursive: true });
    await mkdir(path.join(folder, 'preserved'), { recursive: true });
    await writeFile(path.join(userData, 'logs', 'app.log'), `{"message":"ok"}\n{"token":"secretvalue"}\n`);
    await writeFile(path.join(userData, 'keys.txt'), 'must never be copied');
    const first = await preserveLogs(userData, folder);
    assert.deepEqual(first.saved, ['logs/app.log']);
    assert.deepEqual(first.skipped, [{ file: 'logs/startup.log', reason: 'not there' }]);
    const copy = await readFile(path.join(folder, 'preserved', 'logs__app.log'), 'utf8');
    assert.match(copy, /"message":"ok"/u);
    assert.doesNotMatch(copy, /secretvalue/u);
    assert.deepEqual(await readdir(path.join(folder, 'preserved')), ['logs__app.log']);
  } finally { await rm(userData, { recursive: true, force: true }); await rm(folder, { recursive: true, force: true }); }
});

test('a log that carries spoiler-bearing text is not copied at all', async () => {
  const userData = await temporary();
  const folder = await temporary();
  try {
    await mkdir(path.join(userData, 'logs'), { recursive: true });
    await mkdir(path.join(folder, 'preserved'), { recursive: true });
    await writeFile(path.join(userData, 'logs', 'startup.log'), 'line\n"placements": {"items": []}\n');
    const result = await preserveLogs(userData, folder);
    assert.deepEqual(result.saved, []);
    assert.ok(result.skipped.some((entry) => entry.file === 'logs/startup.log' && /spoiler/u.test(entry.reason)));
    assert.deepEqual(await readdir(path.join(folder, 'preserved')), []);
  } finally { await rm(userData, { recursive: true, force: true }); await rm(folder, { recursive: true, force: true }); }
});

test('the QA script takes the lock before it creates anything, keeps logs before it deletes, and only stops a child it started', async () => {
  const text = await readFile(path.join(path.dirname(fileURLToPath(import.meta.url)), 'packagedStorageQa.mjs'), 'utf8');
  const at = (needle) => { const index = text.indexOf(needle); assert.notEqual(index, -1, needle); return index; };
  assert.ok(at('acquireRunLock(') < at('mkdtemp(path.join(os.tmpdir(), \'ds1tr-packaged-\')'), 'the lock comes before the first folder is created');
  assert.ok(at('await conclude(finalStatus)') < at('await rm(userData'), 'the logs are preserved before the user data folder is deleted');
  assert.match(text, /if \(finalStatus === 'passed'\) await rm\(userData/u, 'the user data folder of an unsuccessful run is kept');
  assert.match(text, /child\.exitCode !== null \|\| child\.signalCode !== null/u, 'a child that has exited is never killed by its (reusable) process id');
  assert.doesNotMatch(text, /Get-Process|Stop-Process|taskkill \/IM|process\.kill\(/u, 'no kill by name or by a remembered process id');
});

test('the key-file inspection tells a present, an empty, a missing and a locked file apart, and never waits for a file that is not there', async () => {
  const root = await temporary();
  try {
    const file = path.join(root, 'keys', 'installation-key.json');
    let pauses = 0;
    const pause = async () => { pauses += 1; };
    // Missing: reported at once (no retry), with what the folder holds (a leftover temporary file would show here).
    await mkdir(path.dirname(file));
    await writeFile(`${file}.4242.ab12cd34.tmp`, '');
    const missing = await inspectKeyFile(file, { pause });
    assert.deepEqual([missing.status, missing.code, missing.attempts, pauses], ['missing', 'ENOENT', 1, 0]);
    assert.match(describeKeyInspection(missing), /MISSING \(ENOENT\).*installation-key\.json\.4242\.ab12cd34\.tmp/u);
    // Empty: a file that exists with no bytes is not "0 bytes" of something that was not there.
    await writeFile(file, '');
    const empty = await inspectKeyFile(file, { pause });
    assert.deepEqual([empty.status, empty.bytes, empty.attempts, pauses], ['empty', 0, 1, 0]);
    assert.match(describeKeyInspection(empty), /EXISTS but is EMPTY/u);
    // Present: the text is returned for the caller's own check; the description carries only the size.
    await writeFile(file, '{"protection":"electron-safeStorage"}\n');
    const present = await inspectKeyFile(file, { pause });
    assert.deepEqual([present.status, present.bytes, present.sharingErrors], ['present', 38, []]);
    assert.equal(describeKeyInspection(present), '38 bytes');
    assert.ok(!describeKeyInspection(present).includes('safeStorage'));
    assert.equal(pauses, 0);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('only a sharing violation is retried (bounded), every error seen is reported even after a recovery, and any other error is a verdict', async () => {
  const lock = (code) => Object.assign(new Error(code), { code });
  let calls = 0;
  let pauses = 0;
  const flaky = async () => { calls += 1; if (calls <= 2) throw lock('EBUSY'); return 'wrapped'; };
  const recovered = await inspectKeyFile('x', { read: flaky, pause: async () => { pauses += 1; }, attempts: 10 });
  assert.deepEqual([recovered.status, recovered.attempts, recovered.sharingErrors, pauses], ['present', 3, ['EBUSY', 'EBUSY'], 2]);
  assert.match(describeKeyInspection(recovered), /2 sharing error\(s\).*EBUSY/u, 'a recovery is not hidden');
  calls = 0;
  const stuck = await inspectKeyFile('x', { read: async () => { calls += 1; throw lock('EPERM'); }, pause: async () => undefined, attempts: 4 });
  assert.deepEqual([stuck.status, stuck.code, calls], ['unreadable', 'EPERM', 4]);
  assert.match(describeKeyInspection(stuck), /could not be read: EPERM after 4 attempt/u);
  calls = 0;
  const other = await inspectKeyFile('x', { read: async () => { calls += 1; throw lock('EIO'); }, pause: async () => { throw new Error('must not wait'); } });
  assert.deepEqual([other.status, other.code, calls], ['unreadable', 'EIO', 1]);
});

test('the packaged QA reads the key file through the inspection, with no swallowed error and no fixed wait', async () => {
  const script = await readFile(path.join(path.dirname(fileURLToPath(import.meta.url)), 'packagedStorageQa.mjs'), 'utf8');
  assert.match(script, /await inspectKeyFile\(keyFile\)/u);
  assert.match(script, /status === 'present'/u, 'the assertion still requires a present, wrapped key');
  assert.doesNotMatch(script, /readFile\(keyFile, 'utf8'\)\.catch\(\(\) => ''\)/u);
});

