// The passive reading of a security product's text logs (qaSecurityLog.mjs) and the watching thread of the launch gate (qaSecurityWatch.mjs), on text fixtures and temporary files only: no log of
// the machine is read by these tests, no process is started, and nothing of any product is touched. The fixtures have the layout of the real logs; the paths are placeholders.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile, appendFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Worker } from 'node:worker_threads';
import { ANALYSIS, ANALYSIS_TIMEOUT_MS, analysisStates, createAnalysisTracker, defaultSecurityLogs, entriesFor, isAnalysisEntry, isCompletedResult, isCustodyResult, normalizePath, openScans, parseAutosandbox, parseDetections, readTail, securitySnapshot } from './qaSecurityLog.mjs';

const EXE = 'C:\\QA\\variant\\DS1 Multi Randomizer.exe';
const OTHER = 'C:\\Other\\tool.exe';
const entry = (time, file, result) => [`12.12.2026 ${time}\tAutosandbox candidate: ${file}`, '\t[Source: ]', `\t[Opened by: ${file}]`, '\t[Reason: 0x00020000]', `\t --> Result: ${result}`, '\t --> Instrumentation: Instrumentation inside sandbox requested', ''].join('\r\n');
const local = (h, m, s) => new Date(2026, 11, 12, h, m, s).getTime();
// the E06 pattern: two "no custody" entries of the first starts, then the entry without it
const SANDBOX = [entry('17:30:02', EXE, 'Sandboxing (no custody)'), entry('17:31:00', OTHER, 'Sandboxing'), entry('17:34:28', EXE, 'Sandboxing (no custody)'), entry('17:34:35', EXE, 'Sandboxing')].join('\r\n');
const scan = (time, what, id, file) => `[2026-12-12 ${time}] [info   ] [cli_logic  ] [100:200] [AAAAAA: 143] snx scan ${what} '${id}'${file ? `, '${file}'` : ", '1'"}`;
const DETECTIONS = [scan('16:34:29.739', 'started', '11', EXE), scan('16:34:29.922', 'finished (notify)', '11'), scan('16:34:30.000', 'started', '12', OTHER), scan('16:34:36.542', 'started', '13', EXE)].join('\n');

test('"Sandboxing" without "no custody" is an analysis whose end is not confirmed; "Sandboxing (no custody)" confirms it; "Not sandboxing (...)" is no analysis at all', () => {
  assert.equal(isCompletedResult('Sandboxing (no custody)'), true);
  assert.equal(isCompletedResult('Sandboxing'), false);
  assert.equal(isCompletedResult('Not sandboxing (because the file is in the exception list).'), false);
  assert.equal(isAnalysisEntry({ result: 'Sandboxing' }), true);
  assert.equal(isAnalysisEntry({ result: null }), true, 'an entry whose result line is not there yet is an analysis that has begun');
  assert.equal(isAnalysisEntry({ result: 'Not sandboxing (because the file is in the exception list).' }), false);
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
  const late = (file, sinceMs) => analysisStates(entries, file, sinceMs, local(18, 0, 0)).filter((item) => item.state === ANALYSIS.TIMEOUT).length;
  assert.equal(late(EXE, local(17, 34, 30)), 1);
  assert.equal(late(EXE, local(17, 34, 36)), 1, 'two seconds of tolerance: the log has whole seconds');
  assert.equal(late(EXE, local(17, 34, 40)), 0, 'an entry from before this start');
  assert.equal(late(OTHER, local(17, 35, 0)), 0);
  assert.equal(late('C:\\QA\\variant-2\\DS1 Multi Randomizer.exe', local(17, 0, 0)), 0);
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
  const query = { logs: { autosandbox: 'sandbox', detections: 'detections' }, executable: EXE, sinceMs: local(17, 34, 34), read };
  const at = new Date(local(17, 34, 35)).toISOString();
  const young = securitySnapshot({ ...query, nowMs: local(17, 34, 50) });
  assert.equal(young.available, true);
  assert.deepEqual(young.autosandbox, { read: true, entries: 1, last: 'Sandboxing', analyses: [{ at, result: 'Sandboxing', state: 'PENDING', pendingSince: at }], pending: [{ at, result: 'Sandboxing', state: 'PENDING', pendingSince: at }], timeout: [] }, 'a young entry is an analysis in progress, not a signal');
  const snapshot = securitySnapshot({ ...query, nowMs: local(17, 35, 35) });
  assert.deepEqual(snapshot.autosandbox.timeout, [{ at, result: 'Sandboxing', state: 'TIMEOUT', pendingSince: at }], '60 seconds after the entry: the stop signal');
  assert.deepEqual(snapshot.autosandbox.pending, []);
  const earlier = securitySnapshot({ logs: { autosandbox: 'sandbox', detections: 'detections' }, executable: EXE, sinceMs: Date.parse('2026-12-12T16:34:00Z'), read });
  assert.deepEqual(earlier.scans, { read: true, started: 2, open: ['13'] });
});

test('A LOG THAT CANNOT BE READ IS "NOT AVAILABLE", NEVER "NOTHING HAPPENED": no location, a missing file, one of the two files', () => {
  const none = securitySnapshot({ logs: null, executable: EXE, sinceMs: 0 });
  assert.equal(none.available, false);
  assert.match(none.reason, /no log location/u);
  assert.deepEqual(none.autosandbox.timeout, []);
  assert.deepEqual(none.autosandbox.pending, [], 'nothing was read: no state at all, which is not "completed"');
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
  assert.equal((watcher.match(/writeFileSync\(/gu) ?? []).length, 1, 'the only file the watcher creates is the STOP file of the gate');
  assert.equal((watcher.match(/appendFileSync\(/gu) ?? []).length, 1, 'and it appends to one file of its own: the record of what it saw');
  assert.match(watcher, /appendFileSync\(watchFile, /u);
  assert.match(watcher, /writeFileSync\(stopFile, .*\{ flag: 'wx' \}\)/u, 'and it never replaces a STOP file that exists');
  // The line for the person at the terminal goes straight to the error stream of the process: a worker's own stream is forwarded by the main thread, which may be the thread that is blocked.
  assert.match(watcher, /writeSync\(2, `\\nSTOP {2}SECURITY_SANDBOX_SIGNAL/u);
});

// ---- the watching thread, on a temporary file that a test appends to ----

async function watch(folder, sinceMs, timeoutMs = 400) {
  const flag = new SharedArrayBuffer(8);
  const view = new Int32Array(flag);
  const file = path.join(folder, 'autosandbox.log');
  const stopFile = path.join(folder, 'LAUNCH-STOP.json');
  const watchFile = path.join(folder, 'watch.jsonl');
  const worker = new Worker(new URL('./qaSecurityWatch.mjs', import.meta.url), { workerData: { file, executable: EXE, sinceMs, stopFile, launchId: 'L-TEST', flag, intervalMs: 40, watchFile, timeoutMs }, stderr: true });
  let errorText = '';
  worker.stderr.on('data', (chunk) => { errorText += chunk; });
  const exited = new Promise((resolve) => { worker.once('exit', resolve); });
  const until = async (condition, ms = 5_000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await condition()) return true; await new Promise((resolve) => setTimeout(resolve, 20)); } return condition(); };
  const seen = async () => (await readFile(watchFile, 'utf8').catch(() => '')).split('\n').filter(Boolean).map((line) => JSON.parse(line));
  return { view, file, stopFile, watchFile, worker, exited, until, seen, errorText: () => errorText, end: async () => { Atomics.store(view, 1, 1); Atomics.notify(view, 1); await exited; } };
}

test('the watching thread: nothing for "no custody" and for another file; an entry without it is PENDING first, and the STOP file and the flag come only when its time is over', async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-secwatch-'));
  const watcher = await watch(folder, local(17, 34, 0));
  try {
    await writeFile(watcher.file, Buffer.from(`\uFEFF${entry('17:34:28', EXE, 'Sandboxing (no custody)')}\r\n${entry('17:34:30', OTHER, 'Sandboxing')}\r\n`, 'utf16le'));
    await new Promise((resolve) => setTimeout(resolve, 250));
    assert.equal(Atomics.load(watcher.view, 0), 0, 'no signal yet');
    const appended = Date.now();
    await appendFile(watcher.file, Buffer.from(`${entry('17:34:35', EXE, 'Sandboxing')}\r\n`, 'utf16le'));
    assert.equal(await watcher.until(async () => (await watcher.seen()).some((line) => line.analyses.some((item) => item.state === 'PENDING'))), true, 'seen and written down as PENDING');
    assert.equal(await watcher.until(() => Atomics.load(watcher.view, 0) === 1), true, 'the flag is raised');
    assert.ok(Date.now() - appended >= 350, 'not before the time of an analysis in progress is over (the clock starts when the thread first saw the entry, whatever the entry\'s own time)');
    await watcher.exited;
    const stop = JSON.parse(await readFile(watcher.stopFile, 'utf8'));
    assert.equal(stop.class, 'SECURITY_SANDBOX_SIGNAL');
    assert.equal(stop.state, 'TIMEOUT');
    assert.match(stop.summary, /was not confirmed as ended/u);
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

// ---------------------------------------------------------------- the states of an analysis: PENDING, COMPLETED, TIMEOUT (owner decision of 2026-12-12 after E07)
// The entries below have the exact layout of the saved evidence of E06 and E07 (the times and results are the real ones; the path is a placeholder).

const states = (list) => list.map((item) => item.state);
const T0 = local(19, 20, 29);

test('E07 as it happened: the entry reads "Sandboxing" two seconds after it appeared, is completed IN PLACE to "(no custody)", and nothing stops', () => {
  const tracker = createAnalysisTracker();
  // 19:20:29 (the look that stopped E07 under the old rule): one entry, "Sandboxing"
  const first = tracker.observe(entriesFor(parseAutosandbox(entry('19:20:27', EXE, 'Sandboxing')), EXE, local(19, 20, 26)), T0);
  assert.deepEqual(states(first), ['PENDING'], 'an analysis in progress is not a stop signal');
  // looks every two seconds while the process creation was held (27.8 s): still PENDING
  for (let ms = 2_000; ms <= 24_000; ms += 2_000) assert.deepEqual(states(tracker.observe(entriesFor(parseAutosandbox(entry('19:20:27', EXE, 'Sandboxing')), EXE, local(19, 20, 26)), T0 + ms)), ['PENDING']);
  // 19:20:55: the SAME entry now reads "(no custody)" (rewritten in place, not appended), and the child processes have entries of their own
  const later = [entry('19:20:27', EXE, 'Sandboxing (no custody)'), entry('19:20:55', EXE, 'Sandboxing (no custody)'), entry('19:20:57', EXE, 'Sandboxing (no custody)')].join('\r\n');
  const done = tracker.observe(entriesFor(parseAutosandbox(later), EXE, local(19, 20, 26)), T0 + 26_000);
  assert.deepEqual(states(done), ['COMPLETED', 'COMPLETED', 'COMPLETED']);
  assert.equal(done[0].completedSeenAt, new Date(T0 + 26_000).toISOString());
  // and it stays so, however long afterwards
  assert.deepEqual(states(tracker.observe(entriesFor(parseAutosandbox(later), EXE, local(19, 20, 26)), T0 + 3_600_000)), ['COMPLETED', 'COMPLETED', 'COMPLETED']);
});

test('E06 as it happened: the entry of the third start never got "(no custody)": PENDING, then TIMEOUT at 60 seconds', () => {
  const log = [entry('17:33:22', EXE, 'Sandboxing (no custody)'), entry('17:33:50', EXE, 'Sandboxing (no custody)'), entry('17:34:26', EXE, 'Sandboxing (no custody)'), entry('17:34:28', EXE, 'Sandboxing (no custody)'), entry('17:34:35', EXE, 'Sandboxing')].join('\r\n');
  const since = local(17, 34, 34);
  const tracker = createAnalysisTracker();
  const seenAt = local(17, 34, 37);
  assert.deepEqual(states(tracker.observe(entriesFor(parseAutosandbox(log), EXE, since), seenAt)), ['PENDING']);
  assert.deepEqual(states(tracker.observe(entriesFor(parseAutosandbox(log), EXE, since), seenAt + ANALYSIS_TIMEOUT_MS - 1)), ['PENDING'], 'one millisecond before the limit');
  const late = tracker.observe(entriesFor(parseAutosandbox(log), EXE, since), seenAt + ANALYSIS_TIMEOUT_MS);
  assert.deepEqual(states(late), ['TIMEOUT'], 'at the limit (the process creation of E06 was held for 122 s: the signal would have come about a minute before it returned)');
  // a single look afterwards (no memory, the clock of the entry itself): the same answer for the saved log
  assert.deepEqual(states(analysisStates(parseAutosandbox(log), EXE, since, local(17, 41, 0))), ['TIMEOUT']);
  assert.deepEqual(states(analysisStates(parseAutosandbox(log), EXE, local(17, 33, 0), local(17, 41, 0))), ['COMPLETED', 'COMPLETED', 'COMPLETED', 'COMPLETED', 'TIMEOUT']);
});

test('the limit is 60 seconds, a constant of this detector; TIMEOUT is final, and a confirmation that comes later is written down and changes nothing', () => {
  assert.equal(ANALYSIS_TIMEOUT_MS, 60_000);
  const tracker = createAnalysisTracker();
  const open = entriesFor(parseAutosandbox(entry('19:20:27', EXE, 'Sandboxing')), EXE, local(19, 20, 26));
  tracker.observe(open, T0);
  assert.deepEqual(states(tracker.observe(open, T0 + 60_000)), ['TIMEOUT']);
  const after = tracker.observe(entriesFor(parseAutosandbox(entry('19:20:27', EXE, 'Sandboxing (no custody)')), EXE, local(19, 20, 26)), T0 + 75_000);
  assert.deepEqual(states(after), ['TIMEOUT'], 'the STOP was given; it is not taken back');
  assert.equal(after[0].completedSeenAt, new Date(T0 + 75_000).toISOString());
  assert.equal(after[0].result, 'Sandboxing (no custody)');
});

test('several entries at once, two of them in the same second: each analysis has its own state, and one that is not completed is enough for TIMEOUT', () => {
  const tracker = createAnalysisTracker();
  const since = local(19, 20, 26);
  const look = (results, nowMs) => tracker.observe(entriesFor(parseAutosandbox([entry('19:20:27', EXE, results[0]), entry('19:20:27', EXE, results[1]), entry('19:20:27', OTHER, 'Sandboxing'), entry('19:20:28', EXE, results[2])].join('\r\n')), EXE, since), nowMs);
  assert.deepEqual(states(look(['Sandboxing', 'Sandboxing', 'Sandboxing'], T0)), ['PENDING', 'PENDING', 'PENDING'], 'the entry of another file is not counted');
  assert.deepEqual(states(look(['Sandboxing (no custody)', 'Sandboxing', 'Sandboxing (no custody)'], T0 + 20_000)), ['COMPLETED', 'PENDING', 'COMPLETED']);
  assert.deepEqual(states(look(['Sandboxing (no custody)', 'Sandboxing', 'Sandboxing (no custody)'], T0 + 60_000)), ['COMPLETED', 'TIMEOUT', 'COMPLETED']);
});

test('an entry without any result line yet (the head was written first) is PENDING, and TIMEOUT if the result never comes', () => {
  const head = '12.12.2026 19:20:27\tAutosandbox candidate: ' + EXE + '\r\n\t[Source: ]\r\n';
  const tracker = createAnalysisTracker();
  const since = local(19, 20, 26);
  const first = tracker.observe(entriesFor(parseAutosandbox(head), EXE, since), T0);
  assert.deepEqual(first.map((item) => [item.result, item.state]), [[null, 'PENDING']]);
  assert.deepEqual(states(tracker.observe(entriesFor(parseAutosandbox(head), EXE, since), T0 + 60_000)), ['TIMEOUT']);
});

test('a late write: an entry that reaches the log long after its own time still gets its whole 60 seconds from the watcher; a single look afterwards has only the entry\'s time', () => {
  const since = local(19, 20, 26);
  const pendingEntry = entriesFor(parseAutosandbox(entry('19:20:27', EXE, 'Sandboxing')), EXE, since);
  const firstSeen = local(19, 21, 17); // 50 seconds after the entry's own time
  const tracker = createAnalysisTracker({ clock: 'observed' });
  assert.deepEqual(states(tracker.observe(pendingEntry, firstSeen)), ['PENDING']);
  assert.deepEqual(states(tracker.observe(pendingEntry, firstSeen + 59_000)), ['PENDING']);
  assert.deepEqual(states(tracker.observe(entriesFor(parseAutosandbox(entry('19:20:27', EXE, 'Sandboxing (no custody)')), EXE, since), firstSeen + 59_500)), ['COMPLETED'], 'completed late, but inside its time: no stop');
  assert.deepEqual(states(analysisStates(parseAutosandbox(entry('19:20:27', EXE, 'Sandboxing')), EXE, since, firstSeen)), ['PENDING'], 'a single look 50 s after the entry');
  assert.deepEqual(states(analysisStates(parseAutosandbox(entry('19:20:27', EXE, 'Sandboxing')), EXE, since, firstSeen + 10_000)), ['TIMEOUT'], 'a single look 60 s after the entry');
});

test('a rotated log: an entry that disappears before it was completed has no confirmation and runs into TIMEOUT; one that was completed stays completed', () => {
  const since = local(19, 20, 26);
  const tracker = createAnalysisTracker();
  tracker.observe(entriesFor(parseAutosandbox([entry('19:20:27', EXE, 'Sandboxing (no custody)'), entry('19:20:28', EXE, 'Sandboxing')].join('\r\n')), EXE, since), T0);
  // the log file was replaced by a new, empty one
  const rotated = tracker.observe(entriesFor(parseAutosandbox(''), EXE, since), T0 + 10_000);
  assert.deepEqual(rotated.map((item) => [item.state, item.lost === true]), [['COMPLETED', false], ['PENDING', true]]);
  const late = tracker.observe([], T0 + 60_000);
  assert.deepEqual(late.map((item) => [item.state, item.lost === true]), [['COMPLETED', false], ['TIMEOUT', true]]);
  // the entry is found again, completed, in the new file before the limit: that is a confirmation
  const other = createAnalysisTracker();
  other.observe(entriesFor(parseAutosandbox(entry('19:20:28', EXE, 'Sandboxing')), EXE, since), T0);
  other.observe([], T0 + 10_000);
  assert.deepEqual(states(other.observe(entriesFor(parseAutosandbox(entry('19:20:28', EXE, 'Sandboxing (no custody)')), EXE, since), T0 + 20_000)), ['COMPLETED']);
});

test('a log that cannot be read: nothing is learnt and nothing is "completed"; an analysis that was already PENDING stays on its clock and runs into TIMEOUT', () => {
  const never = createAnalysisTracker();
  assert.deepEqual(never.observe(null, T0), [], 'never readable: no state, and that is not an all-clear');
  assert.deepEqual(never.observe(null, T0 + 600_000), []);
  const tracker = createAnalysisTracker();
  tracker.observe(entriesFor(parseAutosandbox(entry('19:20:27', EXE, 'Sandboxing')), EXE, local(19, 20, 26)), T0);
  const blind = tracker.observe(null, T0 + 30_000);
  assert.deepEqual(blind.map((item) => [item.state, item.lost === true]), [['PENDING', false]], 'not seen is not the same as gone');
  assert.deepEqual(states(tracker.observe(null, T0 + 60_000)), ['TIMEOUT']);
  const snapshot = securitySnapshot({ logs: { autosandbox: 'a', detections: 'b' }, executable: EXE, sinceMs: 0, read: () => ({ ok: false, text: '', reason: 'EBUSY' }), nowMs: T0 });
  assert.equal(snapshot.available, false);
  assert.deepEqual([snapshot.autosandbox.analyses, snapshot.autosandbox.pending, snapshot.autosandbox.timeout], [[], [], []]);
});

// ---- the same on the watching thread and real temporary files ----

test('the watching thread, E07 on a file: the entry is rewritten IN PLACE to "(no custody)" before its time is over: no flag, no STOP file, and the change is on record', async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-secwatch-'));
  const watcher = await watch(folder, local(19, 20, 26), 1_500);
  try {
    await writeFile(watcher.file, Buffer.from(`\uFEFF${entry('19:20:27', EXE, 'Sandboxing')}\r\n`, 'utf16le'));
    assert.equal(await watcher.until(async () => (await watcher.seen()).some((line) => line.analyses[0]?.state === 'PENDING')), true);
    // the whole file is written again with the completed entry and two new ones (not an append)
    await writeFile(watcher.file, Buffer.from(`\uFEFF${[entry('19:20:27', EXE, 'Sandboxing (no custody)'), entry('19:20:55', EXE, 'Sandboxing (no custody)'), entry('19:20:57', EXE, 'Sandboxing (no custody)')].join('\r\n')}\r\n`, 'utf16le'));
    assert.equal(await watcher.until(async () => (await watcher.seen()).some((line) => line.analyses.length === 3 && line.analyses.every((item) => item.state === 'COMPLETED'))), true);
    await new Promise((resolve) => setTimeout(resolve, 1_800));
    assert.equal(Atomics.load(watcher.view, 0), 0, 'no stop signal, also after the limit has passed');
    assert.equal(await readFile(watcher.stopFile, 'utf8').catch(() => null), null, 'no STOP file');
    const record = await watcher.seen();
    assert.deepEqual(record.map((line) => line.analyses.map((item) => item.state).join(',')).filter(Boolean), ['PENDING', 'COMPLETED,COMPLETED,COMPLETED'], 'what the thread saw, each change once');
  } finally { await watcher.end(); await rm(folder, { recursive: true, force: true }); }
});

test('the watching thread: the log is rotated away, or becomes unreadable, while an analysis is PENDING: TIMEOUT and the STOP file all the same', async () => {
  for (const how of ['rotated', 'unreadable']) {
    const folder = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-secwatch-'));
    const watcher = await watch(folder, local(19, 20, 26), 500);
    try {
      await writeFile(watcher.file, Buffer.from(`\uFEFF${entry('19:20:27', EXE, 'Sandboxing')}\r\n`, 'utf16le'));
      assert.equal(await watcher.until(async () => (await watcher.seen()).some((line) => line.analyses[0]?.state === 'PENDING')), true, how);
      if (how === 'rotated') await writeFile(watcher.file, Buffer.from('\uFEFF', 'utf16le')); else await rm(watcher.file);
      assert.equal(await watcher.until(() => Atomics.load(watcher.view, 0) === 1), true, `${how}: the flag is raised`);
      await watcher.exited;
      const stop = JSON.parse(await readFile(watcher.stopFile, 'utf8'));
      assert.equal(stop.state, 'TIMEOUT', how);
      if (how === 'rotated') assert.match(stop.summary, /no longer in the log/u);
      if (how === 'unreadable') assert.ok((await watcher.seen()).some((line) => /not available \(ENOENT\)/u.test(line.log)), 'the record says that the log could not be read');
    } finally { await watcher.end(); await rm(folder, { recursive: true, force: true }); }
  }
});
