// The passive reading of a security product's text logs (qaSecurityLog.mjs) and the watching thread of the launch gate (qaSecurityWatch.mjs), on text fixtures and temporary files only: no log of
// the machine is read by these tests, no process is started, and nothing of any product is touched. The fixtures have the layout of the real logs; the paths are placeholders.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile, appendFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Worker } from 'node:worker_threads';
import { custodySignals, defaultSecurityLogs, entriesFor, isCustodyResult, normalizePath, openScans, parseAutosandbox, parseDetections, readTail, securitySnapshot } from './qaSecurityLog.mjs';

const EXE = 'C:\\QA\\variant\\DS1 Multi Randomizer.exe';
const OTHER = 'C:\\Other\\tool.exe';
const entry = (time, file, result) => [`12.12.2026 ${time}\tAutosandbox candidate: ${file}`, '\t[Source: ]', `\t[Opened by: ${file}]`, '\t[Reason: 0x00020000]', `\t --> Result: ${result}`, '\t --> Instrumentation: Instrumentation inside sandbox requested', ''].join('\r\n');
const local = (h, m, s) => new Date(2026, 11, 12, h, m, s).getTime();
// the E06 pattern: two "no custody" entries of the first starts, then the entry without it
const SANDBOX = [entry('17:30:02', EXE, 'Sandboxing (no custody)'), entry('17:31:00', OTHER, 'Sandboxing'), entry('17:34:28', EXE, 'Sandboxing (no custody)'), entry('17:34:35', EXE, 'Sandboxing')].join('\r\n');
const scan = (time, what, id, file) => `[2026-12-12 ${time}] [info   ] [cli_logic  ] [100:200] [AAAAAA: 143] snx scan ${what} '${id}'${file ? `, '${file}'` : ", '1'"}`;
const DETECTIONS = [scan('16:34:29.739', 'started', '11', EXE), scan('16:34:29.922', 'finished (notify)', '11'), scan('16:34:30.000', 'started', '12', OTHER), scan('16:34:36.542', 'started', '13', EXE)].join('\n');

test('"Sandboxing" without "no custody" is the stop signal; "Sandboxing (no custody)" and "Not sandboxing (...)" are not', () => {
  assert.equal(isCustodyResult('Sandboxing'), true);
  assert.equal(isCustodyResult('  Sandboxing  '), true);
  assert.equal(isCustodyResult('Sandboxing (no custody)'), false);
  assert.equal(isCustodyResult('Not sandboxing (because the file is in the exception list).'), false);
  assert.equal(isCustodyResult(null), false);
  assert.equal(isCustodyResult(''), false);
});

test('the automatic-sandbox log is parsed into entries of one file each, in local time, with the first result line', () => {
  const entries = parseAutosandbox(`\uFEFF${SANDBOX}`);
  assert.equal(entries.length, 4);
  assert.deepEqual(entries.map((item) => item.result), ['Sandboxing (no custody)', 'Sandboxing', 'Sandboxing (no custody)', 'Sandboxing']);
  assert.equal(entries[3].atMs, local(17, 34, 35));
  assert.equal(entries[3].file, EXE);
  assert.deepEqual(parseAutosandbox('garbage\r\n\t --> Result: Sandboxing\r\n'), [], 'a result without an entry belongs to nothing');
  assert.deepEqual(parseAutosandbox(null), []);
});

test('only the entries of the executable under test since the start count: another file, or an older entry of the same file, is not a signal for this start', () => {
  const entries = parseAutosandbox(SANDBOX);
  assert.equal(entriesFor(entries, EXE.toUpperCase().replace(/\\/gu, '/'), local(17, 0, 0)).length, 3, 'paths are compared without case and slash direction');
  assert.equal(custodySignals(entries, EXE, local(17, 34, 30)).length, 1);
  assert.equal(custodySignals(entries, EXE, local(17, 34, 36)).length, 1, 'two seconds of tolerance: the log has whole seconds');
  assert.equal(custodySignals(entries, EXE, local(17, 34, 40)).length, 0, 'an entry from before this start');
  assert.equal(custodySignals(entries, OTHER, local(17, 35, 0)).length, 0);
  assert.equal(custodySignals(entries, 'C:\\QA\\variant-2\\DS1 Multi Randomizer.exe', local(17, 0, 0)).length, 0);
  assert.equal(normalizePath('C:/QA/Variant/'), 'c:\\qa\\variant');
});

test('the detection log: a scan that was started and never reported finished is open (the E06 third start)', () => {
  const parsed = parseDetections(DETECTIONS);
  assert.equal(parsed.started.length, 3);
  assert.equal(parsed.started[0].atMs, Date.parse('2026-12-12T16:34:29.739Z'), 'this log is in UTC');
  assert.deepEqual(openScans(parsed, EXE, Date.parse('2026-12-12T16:34:00Z')), ['13']);
  assert.deepEqual(openScans(parsed, EXE, Date.parse('2026-12-12T16:35:00Z')), [], 'older than this start');
  assert.deepEqual(openScans(parseDetections(`${DETECTIONS}\n${scan('16:36:00.000', 'finished (notify)', '13')}`), EXE, 0), []);
});

test('the tail reader reads a bounded number of bytes from the end, in both encodings, and never throws', async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-seclog-'));
  try {
    const wide = path.join(folder, 'wide.log');
    await writeFile(wide, Buffer.from(`\uFEFF${SANDBOX}`, 'utf16le'));
    const whole = readTail(wide, 1024 * 1024, 'utf16le');
    assert.equal(whole.ok, true);
    assert.equal(whole.truncated, false);
    assert.equal(parseAutosandbox(whole.text).length, 4);
    const tail = readTail(wide, 301, 'utf16le');
    assert.equal(tail.truncated, true);
    assert.ok(tail.text.length <= 151 && /Result: Sandboxing/u.test(tail.text), 'an odd offset is moved to a character boundary');
    const missing = readTail(path.join(folder, 'none.log'));
    assert.deepEqual({ ok: missing.ok, reason: missing.reason }, { ok: false, reason: 'ENOENT' });
    assert.equal(readTail(folder).ok, false, 'a folder is not a log');
    assert.equal(await readFile(wide).then((buffer) => buffer.length), Buffer.from(`\uFEFF${SANDBOX}`, 'utf16le').length, 'the file is unchanged');
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test('the snapshot of one start: the signal, the open scan, and what was read', () => {
  const read = (file) => (file === 'sandbox' ? { ok: true, text: SANDBOX } : { ok: true, text: DETECTIONS });
  const snapshot = securitySnapshot({ logs: { autosandbox: 'sandbox', detections: 'detections' }, executable: EXE, sinceMs: local(17, 34, 34), read });
  assert.equal(snapshot.available, true);
  assert.deepEqual(snapshot.autosandbox, { read: true, entries: 1, last: 'Sandboxing', custody: [{ at: new Date(local(17, 34, 35)).toISOString(), result: 'Sandboxing' }] });
  const earlier = securitySnapshot({ logs: { autosandbox: 'sandbox', detections: 'detections' }, executable: EXE, sinceMs: Date.parse('2026-12-12T16:34:00Z'), read });
  assert.deepEqual(earlier.scans, { read: true, started: 2, open: ['13'] });
});

test('A LOG THAT CANNOT BE READ IS "NOT AVAILABLE", NEVER "NOTHING HAPPENED": no location, a missing file, one of the two files', () => {
  const none = securitySnapshot({ logs: null, executable: EXE, sinceMs: 0 });
  assert.equal(none.available, false);
  assert.match(none.reason, /no log location/u);
  assert.deepEqual(none.autosandbox.custody, []);
  const unreadable = securitySnapshot({ logs: { autosandbox: 'a', detections: 'b' }, executable: EXE, sinceMs: 0, read: () => ({ ok: false, text: '', reason: 'EACCES' }) });
  assert.equal(unreadable.available, false);
  assert.match(unreadable.reason, /autosandbox log: EACCES; detection log: EACCES/u);
  const half = securitySnapshot({ logs: { autosandbox: 'a', detections: 'b' }, executable: EXE, sinceMs: 0, read: (file) => (file === 'a' ? { ok: true, text: '' } : { ok: false, text: '', reason: 'EBUSY' }) });
  assert.equal(half.available, true);
  assert.equal(half.scans.read, false, 'what was not read is said so');
  assert.match(half.reason, /detection log: EBUSY/u);
  assert.equal(defaultSecurityLogs({}), null, 'a machine without the folder variable has no log location');
  assert.match(defaultSecurityLogs({ ProgramData: 'C:\\ProgramData' }).autosandbox, /autosandbox\.log$/u);
});

test('the modules only read: no process is created, nothing is written to the product, no database is opened, and no option switches the reading off', async () => {
  const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/u, '$1'));
  const reader = await readFile(path.join(here, 'qaSecurityLog.mjs'), 'utf8');
  const code = reader.split('\n').filter((line) => !line.trimStart().startsWith('//') && !line.trimStart().startsWith('*')).join('\n');
  assert.doesNotMatch(code, /child_process|spawn|execFile|execSync|writeFile|writeSync|appendFile|unlink|rename|sqlite|\.db\b|tasklist|Get-Process|wmic/iu);
  assert.match(code, /openSync\(file, 'r'\)/u, 'opened for reading only');
  const watcher = (await readFile(path.join(here, 'qaSecurityWatch.mjs'), 'utf8')).split('\n').filter((line) => !line.trimStart().startsWith('//')).join('\n');
  assert.doesNotMatch(watcher, /child_process|spawn|execFile|execSync|unlink|rename|sqlite|tasklist|Get-Process|wmic|process\.kill/iu);
  assert.equal((watcher.match(/writeFileSync\(/gu) ?? []).length, 1, 'the only file the watcher writes is the STOP file of the gate');
  assert.match(watcher, /writeFileSync\(stopFile, .*\{ flag: 'wx' \}\)/u, 'and it never replaces a STOP file that exists');
  // The line for the person at the terminal goes straight to the error stream of the process: a worker's own stream is forwarded by the main thread, which may be the thread that is blocked.
  assert.match(watcher, /writeSync\(2, `\\nSTOP {2}SECURITY_SANDBOX_SIGNAL/u);
});

// ---- the watching thread, on a temporary file that a test appends to ----

async function watch(folder, sinceMs) {
  const flag = new SharedArrayBuffer(8);
  const view = new Int32Array(flag);
  const file = path.join(folder, 'autosandbox.log');
  const stopFile = path.join(folder, 'LAUNCH-STOP.json');
  const worker = new Worker(new URL('./qaSecurityWatch.mjs', import.meta.url), { workerData: { file, executable: EXE, sinceMs, stopFile, launchId: 'L-TEST', flag, intervalMs: 40 }, stderr: true });
  let errorText = '';
  worker.stderr.on('data', (chunk) => { errorText += chunk; });
  const exited = new Promise((resolve) => { worker.once('exit', resolve); });
  const until = async (condition, ms = 5_000) => { const end = Date.now() + ms; while (Date.now() < end) { if (condition()) return true; await new Promise((resolve) => setTimeout(resolve, 20)); } return condition(); };
  return { view, file, stopFile, worker, exited, until, errorText: () => errorText, end: async () => { Atomics.store(view, 1, 1); Atomics.notify(view, 1); await exited; } };
}

test('the watching thread: nothing for "no custody" and for another file; the STOP file and the flag as soon as the signal is in the log', async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-secwatch-'));
  const watcher = await watch(folder, local(17, 34, 0));
  try {
    await writeFile(watcher.file, Buffer.from(`\uFEFF${entry('17:34:28', EXE, 'Sandboxing (no custody)')}\r\n${entry('17:34:30', OTHER, 'Sandboxing')}\r\n`, 'utf16le'));
    await new Promise((resolve) => setTimeout(resolve, 250));
    assert.equal(Atomics.load(watcher.view, 0), 0, 'no signal yet');
    await appendFile(watcher.file, Buffer.from(`${entry('17:34:35', EXE, 'Sandboxing')}\r\n`, 'utf16le'));
    assert.equal(await watcher.until(() => Atomics.load(watcher.view, 0) === 1), true, 'the flag is raised');
    await watcher.exited;
    const stop = JSON.parse(await readFile(watcher.stopFile, 'utf8'));
    assert.equal(stop.class, 'SECURITY_SANDBOX_SIGNAL');
    assert.equal(stop.launchId, 'L-TEST');
    assert.match(stop.note, /only the owner clears this file/u);
  } finally { await watcher.end(); await rm(folder, { recursive: true, force: true }); }
});

test('the watching thread ends when it is asked to, survives a log that does not exist, and never replaces a STOP file that is already there', async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-secwatch-'));
  try {
    const quiet = await watch(folder, local(17, 34, 0));
    await new Promise((resolve) => setTimeout(resolve, 150));
    assert.equal(Atomics.load(quiet.view, 0), 0, 'a missing log is no signal (and no proof of anything)');
    await quiet.end();
    const second = await watch(folder, local(17, 34, 0));
    await writeFile(second.stopFile, '{"owner":"earlier"}\n');
    await writeFile(second.file, Buffer.from(`${entry('17:34:35', EXE, 'Sandboxing')}\r\n`, 'utf16le'));
    assert.equal(await second.until(() => Atomics.load(second.view, 0) === 1), true);
    await second.exited;
    assert.equal(await readFile(second.stopFile, 'utf8'), '{"owner":"earlier"}\n');
  } finally { await rm(folder, { recursive: true, force: true }); }
});
