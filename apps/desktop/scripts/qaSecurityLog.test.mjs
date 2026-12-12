// The passive reading of a security product's text logs (qaSecurityLog.mjs) and the watching thread of the launch gate (qaSecurityWatch.mjs), on text fixtures and temporary files only: no log of
// the machine is read by these tests, no process is started, and nothing of any product is touched. The fixtures have the layout of the real logs (the times, identifiers and verdicts of the
// experiments E06, E07 and E08 are the real ones); the paths are placeholders.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rename, rm, writeFile, appendFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Worker } from 'node:worker_threads';
import { ANALYSIS, ANALYSIS_TIMEOUT_MS, ANALYSIS_TIMEOUT_TEXT, createScanTracker, defaultSecurityLogs, entriesFor, normalizePath, parseAutosandbox, parseDetections, readTail, scanStates, securitySnapshot } from './qaSecurityLog.mjs';

const EXE = 'C:\\QA\\variant\\DS1 Multi Randomizer.exe';
const OTHER = 'C:\\Other\\tool.exe';
const utc = (text) => Date.parse(`2026-12-12T${text}Z`);
const clock = (ms) => new Date(ms).toISOString().replace('T', ' ').replace('Z', '');
/** A line of the detection log as the product writes it. `at` is "HH:MM:SS.mmm" of 2026-12-12 (UTC) or a time in milliseconds. */
const line = (at, text, writer = '24132:29800') => `[${typeof at === 'number' ? clock(at) : `2026-12-12 ${at}`}] [info   ] [cli_logic  ] [${writer}] [BF599D: 143] ${text}`;
const started = (at, id, file = EXE, writer) => line(at, `snx scan started '${id}', '${file}'`, writer);
const finished = (at, id, verdict = '1', writer) => line(at, `snx scan finished (notify) '${id}', '${verdict}'`, writer);
const noise = (at, id) => [line(at, 'create_detection | Detection doesn\'t exist - creating a new one'), line(at, `remove_detection | Going to remove detection with ID '${id}'`)];
const states = (list) => list.map((item) => item.state);
/** The log as it stood at a moment: only the lines written until then (every line carries its own time). */
const logAt = (lines, ms) => lines.filter((text) => Date.parse(`${text.slice(1, 11)}T${text.slice(12, 24)}Z`) <= ms).join('\n');

// E07 (2026-12-12, one start, healthy): the first analysis took 26 s, five short ones followed.
const E07_BEGIN = utc('18:20:26.744');
const E07 = [
  started('18:20:29.245', '1993178334'), ...noise('18:20:29.245', '1993178334'), line('18:20:30.260', 'dd_window_displayed: 5968086064400', '24132:24128'),
  finished('18:20:55.203', '1993178334'),
  started('18:20:57.005', '2272077008'), started('18:20:57.025', '2272335256'), finished('18:20:57.129', '2272077008'), finished('18:20:57.152', '2272335256'),
  started('18:20:58.777', '2289336724'), started('18:20:58.797', '2289568178'), finished('18:20:58.894', '2289336724'), finished('18:20:58.927', '2289568178'),
  line('18:21:26.222', 'dd_window_closed: 5968086064400 reason: 1', '24132:24128'),
  started('18:22:57.014', '3472299123'), finished('18:22:57.144', '3472299123'),
];
// E06 (three starts 1.2 s apart): the scans of the second start ended, the scan of the third start never did (the process creation was held for 122 s, then the system stalled).
const E06_THIRD_BEGIN = utc('16:34:34.800');
const E06 = [
  started('16:34:27.973', '2806537335'), started('16:34:28.010', '2806810876'), finished('16:34:28.145', '2806537335'), finished('16:34:28.186', '2806810876'),
  started('16:34:29.727', '2823573778'), started('16:34:29.739', '2823850791'), finished('16:34:29.886', '2823573778'), finished('16:34:29.922', '2823850791'),
  started('16:34:36.542', '2891811754'),
];
// E08 (one start of the executable E07 had started 25 minutes earlier): the scan was never reported finished; the product's window opened and closed, its detection entry was removed.
const E08_BEGIN = utc('18:45:44.233');
const E08 = [
  started('18:45:47.192', '4285526324'), line('18:45:47.192', 'create_detection | Detection doesn\'t exist - creating a new one'), line('18:45:48.241', 'dd_window_displayed: 7483833863400', '24132:24128'),
  line('18:46:49.180', 'dd_window_closed: 7483833863400 reason: 1', '24132:24128'), line('18:46:49.181', 'remove_detection | Going to remove detection with ID \'4285526324\''),
];

// ---------------------------------------------------------------- reading the detection log

test('the detection log is parsed into the scans that were started, the ends that were reported and the moments its writer announced itself (UTC, with the writing process)', () => {
  const parsed = parseDetections(`\uFEFF${[line('18:00:00.000', 'initialize | Initializing detection manager with product id \'av\'', '24132:24136'), ...E07].join('\r\n')}\r\n`);
  assert.equal(parsed.started.length, 6);
  assert.equal(parsed.finished.length, 6);
  assert.deepEqual(parsed.started[0], { id: '1993178334', atMs: utc('18:20:29.245'), file: EXE, writerPid: 24132 });
  assert.deepEqual(parsed.finished[0], { id: '1993178334', atMs: utc('18:20:55.203'), verdict: '1', writerPid: 24132 });
  assert.deepEqual(parsed.restarts, [{ atMs: utc('18:00:00.000'), writerPid: 24132 }], 'the byte order mark of the first line does not hide it');
  assert.deepEqual(parseDetections(''), { started: [], finished: [], restarts: [] });
  assert.deepEqual(parseDetections(null), { started: [], finished: [], restarts: [] });
});

test('INCOMPLETE DATA: a line that is cut off is not a line yet, a line without a time is nothing, and an end without a start gives no analysis', () => {
  const whole = started('18:20:29.245', '11');
  const half = parseDetections(`${whole.slice(0, whole.length - 20)}`);
  assert.equal(half.started.length, 0, 'the path is not closed: the line is still being written');
  assert.equal(parseDetections(`${whole}\n`).started.length, 1, 'the same line, complete');
  assert.equal(parseDetections(`snx scan started '12', '${EXE}'`).started.length, 0);
  const orphan = parseDetections([finished('18:20:55.203', '99'), started('18:21:00.000', '100')].join('\n'));
  assert.deepEqual(states(scanStates(orphan, EXE, 0, utc('18:21:05.000'))), ['PENDING'], 'the end of scan 99 belongs to no start in this log (the start was rotated away): it completes nothing');
});

test('only the scans of the executable under test since the start count: another file, or an older scan of the same file, is not about this start', () => {
  const parsed = parseDetections([started('18:20:00.000', '1'), finished('18:20:01.000', '1'), started('18:20:29.245', '2', OTHER), started('18:20:30.000', '3', 'c:/qa/VARIANT/DS1 Multi Randomizer.exe')].join('\n'));
  assert.deepEqual(scanStates(parsed, EXE, utc('18:20:26.744'), utc('18:20:31.000')).map((item) => item.id), ['3'], 'the path is compared without regard to case and slashes');
  assert.deepEqual(scanStates(parsed, EXE, 0, utc('18:20:31.000')).map((item) => item.id), ['1', '3']);
  assert.deepEqual(scanStates(parsed, OTHER, 0, utc('18:20:31.000')).map((item) => item.id), ['2']);
  assert.equal(normalizePath('C:/QA/Variant\\'), 'c:\\qa\\variant');
});

// ---------------------------------------------------------------- the states of an analysis on the three experiments as they happened

test('E07 as it happened: the first analysis is PENDING for 26 seconds and COMPLETED when its end is reported; the five short scans that follow complete; at no second is there a TIMEOUT', () => {
  const look = (ms) => scanStates(parseDetections(logAt(E07, ms)), EXE, E07_BEGIN, ms);
  assert.deepEqual(look(utc('18:20:28.000')), [], 'before the product began: nothing, which is not a statement about the start');
  assert.deepEqual(states(look(utc('18:20:31.000'))), ['PENDING'], 'two seconds in: an analysis in progress is not a signal (the E07 false stop)');
  const done = look(utc('18:20:55.300'))[0];
  assert.deepEqual({ state: done.state, seconds: done.seconds, verdict: done.verdict, finishedAt: done.finishedAt }, { state: 'COMPLETED', seconds: 26, verdict: '1', finishedAt: '2026-12-12T18:20:55.203Z' });
  for (let ms = E07_BEGIN; ms <= E07_BEGIN + 400_000; ms += 1_000) assert.ok(!states(look(ms)).includes('TIMEOUT'), `no TIMEOUT at ${clock(ms)}`);
  assert.deepEqual(states(look(utc('18:30:00.000'))), Array(6).fill('COMPLETED'));
});

test('E06 as it happened: the scan of the third start is PENDING, and TIMEOUT 90 seconds after it began; the scans of the earlier starts are not about this start', () => {
  const look = (ms) => scanStates(parseDetections(logAt(E06, ms)), EXE, E06_THIRD_BEGIN, ms);
  assert.deepEqual(look(utc('16:34:40.000')).map((item) => [item.id, item.state]), [['2891811754', 'PENDING']]);
  assert.deepEqual(states(look(utc('16:36:06.541'))), ['PENDING']);
  assert.deepEqual(states(look(utc('16:36:06.542'))), ['TIMEOUT']);
  assert.equal(look(utc('16:36:06.542'))[0].finishedAt, undefined, 'there is no end to name');
});

test('E08 as it happened: one start, the scan never reported finished: PENDING, then TIMEOUT at 18:47:17 (30 seconds before the process creation returned); the product closing its window is not an end', () => {
  const look = (ms) => scanStates(parseDetections(logAt(E08, ms)), EXE, E08_BEGIN, ms);
  assert.deepEqual(states(look(utc('18:45:46.671'))), [], 'the scan line was not written yet');
  assert.deepEqual(states(look(utc('18:45:49.000'))), ['PENDING']);
  assert.deepEqual(states(look(utc('18:46:50.000'))), ['PENDING'], 'the window was closed and the detection entry removed: neither is a reported end');
  assert.deepEqual(states(look(utc('18:47:17.191'))), ['PENDING']);
  assert.deepEqual(states(look(utc('18:47:17.192'))), ['TIMEOUT']);
  assert.deepEqual(states(look(utc('18:57:03.000'))), ['TIMEOUT'], 'eleven minutes later: still no end');
});

test('the limit is 90 seconds, a constant of this detector; the longest analysis that ended in the product\'s log (60.9 s) is COMPLETED, an end later than the limit is still a TIMEOUT', () => {
  assert.equal(ANALYSIS_TIMEOUT_MS, 90_000);
  assert.match(ANALYSIS_TIMEOUT_TEXT, /within 90 s \(state TIMEOUT/u);
  assert.deepEqual(ANALYSIS, { PENDING: 'PENDING', COMPLETED: 'COMPLETED', TIMEOUT: 'TIMEOUT' });
  const slow = parseDetections([started('10:00:00.000', '1'), finished('10:01:00.926', '1', '2')].join('\n'));
  const view = scanStates(slow, EXE, 0, utc('10:05:00.000'))[0];
  assert.deepEqual({ state: view.state, seconds: view.seconds, verdict: view.verdict }, { state: 'COMPLETED', seconds: 60.9, verdict: '2' });
  assert.deepEqual(states(scanStates(slow, EXE, 0, utc('10:00:59.000'))), ['COMPLETED'], 'the state is a function of the log and the limit, not of when it is read');
  const late = parseDetections([started('10:00:00.000', '1'), finished('10:01:30.000', '1')].join('\n'));
  const lateView = scanStates(late, EXE, 0, utc('10:05:00.000'))[0];
  assert.deepEqual({ state: lateView.state, finishedAt: lateView.finishedAt }, { state: 'TIMEOUT', finishedAt: '2026-12-12T10:01:30.000Z' }, 'the watcher stopped at 90 s; a look afterwards says the same');
  assert.deepEqual(states(scanStates(parseDetections([started('10:00:00.000', '1'), finished('10:01:29.999', '1')].join('\n')), EXE, 0, utc('10:05:00.000'))), ['COMPLETED']);
});

test('SIMULTANEOUS ANALYSES: every scan has its own identifier and its own state; the ends may come in any order, and one scan without an end is enough for TIMEOUT', () => {
  const lines = [started('10:00:00.000', '1'), started('10:00:00.020', '2'), started('10:00:00.030', '7', OTHER), started('10:00:00.040', '3'), finished('10:00:00.150', '3'), finished('10:00:00.200', '1'), finished('10:00:05.000', '7')];
  const parsed = parseDetections(lines.join('\n'));
  assert.deepEqual(scanStates(parsed, EXE, 0, utc('10:00:10.000')).map((item) => [item.id, item.state]), [['1', 'COMPLETED'], ['2', 'PENDING'], ['3', 'COMPLETED']]);
  assert.deepEqual(scanStates(parsed, EXE, 0, utc('10:01:30.020')).map((item) => [item.id, item.state]), [['1', 'COMPLETED'], ['2', 'TIMEOUT'], ['3', 'COMPLETED']]);
  // an identifier that is used again: an end belongs to the latest start that is not later than it
  const reused = parseDetections([started('10:00:00.000', '5'), finished('10:00:01.000', '5'), started('10:10:00.000', '5')].join('\n'));
  assert.deepEqual(scanStates(reused, EXE, 0, utc('10:10:05.000')).map((item) => item.state), ['COMPLETED', 'PENDING']);
});

test('THE WRITING PROCESS: when the process that writes the log was replaced after a scan had started, that is on record, and the missing end is still missing', () => {
  const lines = [line('09:00:00.000', 'initialize | Initializing detection manager with product id \'av\'', '24132:24136'), started('10:00:00.000', '1'), line('10:00:40.000', 'initialize | Initializing detection manager with product id \'av\'', '5500:5504')];
  const view = scanStates(parseDetections(lines.join('\n')), EXE, 0, utc('10:01:00.000'))[0];
  assert.deepEqual({ state: view.state, writerPid: view.writerPid, writerRestarted: view.writerRestarted }, { state: 'PENDING', writerPid: 24132, writerRestarted: true });
  assert.equal(scanStates(parseDetections(lines.join('\n')), EXE, 0, utc('10:01:30.000'))[0].state, 'TIMEOUT', 'no confirmation is no confirmation');
  const same = scanStates(parseDetections(lines.slice(0, 2).join('\n')), EXE, 0, utc('10:01:00.000'))[0];
  assert.equal(same.writerRestarted, undefined, 'an announcement before the scan, by the same process, is not a restart');
});

test('A ROTATED LOG (the watching thread): a start line that disappears before its end was seen has no confirmation and runs into TIMEOUT; one that was completed stays completed', () => {
  const tracker = createScanTracker({ executable: EXE, sinceMs: 0 });
  const t0 = utc('10:00:00.000');
  assert.deepEqual(states(tracker.observe(parseDetections([started('10:00:00.000', '1'), started('10:00:00.500', '2'), finished('10:00:03.000', '1')].join('\n')), t0 + 5_000)), ['COMPLETED', 'PENDING']);
  const rotated = tracker.observe(parseDetections(line('10:00:06.000', 'initialize | Initializing detection manager with product id \'av\'')), t0 + 10_000);
  assert.deepEqual(rotated.map((item) => [item.id, item.state, item.lost ?? false]), [['1', 'COMPLETED', false], ['2', 'PENDING', true]]);
  assert.deepEqual(states(tracker.observe(parseDetections(''), t0 + 90_500)), ['COMPLETED', 'TIMEOUT']);
  // a single look afterwards has no memory: it sees what the log holds now, and says nothing about what is no longer there
  assert.deepEqual(scanStates(parseDetections(''), EXE, 0, t0 + 90_500), []);
});

test('A LOG THAT CANNOT BE READ (the watching thread): nothing is learnt and nothing is "completed"; an analysis that was already PENDING stays on its clock and runs into TIMEOUT', () => {
  const tracker = createScanTracker({ executable: EXE, sinceMs: 0 });
  const t0 = utc('10:00:00.000');
  assert.deepEqual(tracker.observe(null, t0), [], 'an unreadable log before anything was seen: no state at all');
  assert.deepEqual(states(tracker.observe(parseDetections(started('10:00:00.000', '1')), t0 + 2_000)), ['PENDING']);
  assert.deepEqual(states(tracker.observe(null, t0 + 60_000)), ['PENDING']);
  assert.deepEqual(states(tracker.observe(null, t0 + 90_000)), ['TIMEOUT']);
});

test('TIMEOUT is final for the watching thread: an end that reaches the log afterwards is written down and changes nothing', () => {
  const tracker = createScanTracker({ executable: EXE, sinceMs: 0 });
  const t0 = utc('10:00:00.000');
  tracker.observe(parseDetections(started('10:00:00.000', '1')), t0 + 1_000);
  assert.deepEqual(states(tracker.observe(parseDetections(started('10:00:00.000', '1')), t0 + 90_000)), ['TIMEOUT']);
  // a line stamped inside the limit that is only now in the file (a writer that was held)
  const after = tracker.observe(parseDetections([started('10:00:00.000', '1'), finished('10:00:50.000', '1')].join('\n')), t0 + 120_000)[0];
  assert.deepEqual({ state: after.state, finishedAt: after.finishedAt }, { state: 'TIMEOUT', finishedAt: '2026-12-12T10:00:50.000Z' });
});

// ---------------------------------------------------------------- the automatic-sandbox log is context, and decides nothing

const entry = (time, file, result) => [`12.12.2026 ${time}\tAutosandbox candidate: ${file}`, '\t[Source: ]', `\t[Opened by: ${file}]`, '\t[Reason: 0x00020000]', `\t --> Result: ${result}`, '\t --> Instrumentation: Instrumentation inside sandbox requested', ''].join('\r\n');
const local = (h, m, s) => new Date(2026, 11, 12, h, m, s).getTime();
const SANDBOX = [entry('17:30:02', EXE, 'Sandboxing (no custody)'), entry('17:31:00', OTHER, 'Sandboxing'), entry('17:34:28', EXE, 'Sandboxing (no custody)'), entry('17:34:35', EXE, 'Sandboxing')].join('\r\n');

test('the automatic-sandbox log is parsed into entries of one file each, in local time, with the first result line', () => {
  const entries = parseAutosandbox(`\uFEFF${SANDBOX}`);
  assert.equal(entries.length, 4);
  assert.deepEqual(entries.map((item) => item.result), ['Sandboxing (no custody)', 'Sandboxing', 'Sandboxing (no custody)', 'Sandboxing']);
  assert.equal(entries[3].atMs, local(17, 34, 35));
  assert.equal(entries[3].file, EXE);
  assert.deepEqual(entriesFor(entries, EXE, local(17, 34, 30)).map((item) => item.result), ['Sandboxing (no custody)', 'Sandboxing']);
  assert.deepEqual(parseAutosandbox(''), []);
});

test('THE RESULT TEXT OF THE AUTOMATIC-SANDBOX LOG DECIDES NOTHING: "Sandboxing" left for good beside finished scans is no signal, and "(no custody)" beside a scan without an end does not hide it', () => {
  const sinceMs = Math.min(local(10, 0, 0), utc('10:00:00.000')) - 1_000;
  const nowMs = Math.max(local(10, 0, 0), utc('10:00:00.000')) + 600_000;
  const read = (sandboxText, detectionText) => (file) => (file === 'sandbox' ? { ok: true, text: sandboxText } : { ok: true, text: detectionText });
  const logs = { autosandbox: 'sandbox', detections: 'detections' };
  const healthy = securitySnapshot({ logs, executable: EXE, sinceMs, nowMs, read: read(entry('10:00:00', EXE, 'Sandboxing'), [started('10:00:00.500', '1'), finished('10:00:26.500', '1')].join('\n')) });
  assert.deepEqual({ pending: healthy.scans.pending, timeout: healthy.scans.timeout, open: healthy.scans.open }, { pending: [], timeout: [], open: [] }, 'a healthy start whose entry kept the bare text (seen in the saved logs)');
  assert.deepEqual(healthy.autosandbox, { read: true, entries: 1, last: 'Sandboxing' }, 'the text is on record as context');
  const stalled = securitySnapshot({ logs, executable: EXE, sinceMs, nowMs, read: read(entry('10:00:00', EXE, 'Sandboxing (no custody)'), started('10:00:00.500', '1')) });
  assert.deepEqual(stalled.scans.timeout.map((item) => item.id), ['1']);
  assert.deepEqual(stalled.scans.open, ['1']);
});

test('the snapshot of one start: every analysis with its state, what is pending, what is the stop signal, and what was read', () => {
  const read = (file) => (file === 'sandbox' ? { ok: true, text: SANDBOX } : { ok: true, text: E06.join('\n') });
  const query = { logs: { autosandbox: 'sandbox', detections: 'detections' }, executable: EXE, sinceMs: E06_THIRD_BEGIN, read };
  const young = securitySnapshot({ ...query, nowMs: utc('16:34:50.000') });
  assert.equal(young.available, true);
  assert.deepEqual(young.scans, { read: true, started: 1, analyses: [{ id: '2891811754', at: '2026-12-12T16:34:36.542Z', state: 'PENDING', writerPid: 24132 }], pending: [{ id: '2891811754', at: '2026-12-12T16:34:36.542Z', state: 'PENDING', writerPid: 24132 }], timeout: [], open: ['2891811754'] }, 'a young scan is an analysis in progress, not a signal');
  const snapshot = securitySnapshot({ ...query, nowMs: utc('16:36:10.000') });
  assert.deepEqual(snapshot.scans.timeout, [{ id: '2891811754', at: '2026-12-12T16:34:36.542Z', state: 'TIMEOUT', writerPid: 24132 }], '90 seconds after the scan began: the stop signal');
  assert.deepEqual(snapshot.scans.pending, []);
  const earlier = securitySnapshot({ ...query, sinceMs: utc('16:34:00.000'), nowMs: utc('16:36:10.000') });
  assert.deepEqual({ started: earlier.scans.started, states: states(earlier.scans.analyses) }, { started: 5, states: ['COMPLETED', 'COMPLETED', 'COMPLETED', 'COMPLETED', 'TIMEOUT'] });
});

test('A LOG THAT CANNOT BE READ IS "NOT AVAILABLE", NEVER "NOTHING HAPPENED": no location, a missing file, and the detection log alone decides whether the detector could look', () => {
  const none = securitySnapshot({ logs: null, executable: EXE, sinceMs: 0 });
  assert.equal(none.available, false);
  assert.match(none.reason, /no log location/u);
  assert.deepEqual(none.scans.timeout, []);
  assert.deepEqual(none.scans.pending, [], 'nothing was read: no state at all, which is not "completed"');
  const unreadable = securitySnapshot({ logs: { autosandbox: 'a', detections: 'b' }, executable: EXE, sinceMs: 0, read: () => ({ ok: false, text: '', reason: 'EACCES' }) });
  assert.equal(unreadable.available, false);
  assert.match(unreadable.reason, /detection log: EACCES; autosandbox log: EACCES/u);
  const half = securitySnapshot({ logs: { autosandbox: 'a', detections: 'b' }, executable: EXE, sinceMs: 0, read: (file) => (file === 'a' ? { ok: true, text: '' } : { ok: false, text: '', reason: 'EBUSY' }) });
  assert.equal(half.available, false, 'the context log alone is not a look at the analyses');
  assert.equal(half.scans.read, false, 'what was not read is said so');
  assert.match(half.reason, /detection log: EBUSY/u);
  const other = securitySnapshot({ logs: { autosandbox: 'a', detections: 'b' }, executable: EXE, sinceMs: 0, read: (file) => (file === 'b' ? { ok: true, text: '' } : { ok: false, text: '', reason: 'EBUSY' }) });
  assert.equal(other.available, true);
  assert.equal(other.autosandbox.read, false);
  assert.equal(defaultSecurityLogs({}), null, 'a machine without the folder variable has no log location');
  assert.match(defaultSecurityLogs({ ProgramData: 'C:\\ProgramData' }).detections, /detections\.log$/u);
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
    const narrow = path.join(folder, 'narrow.log');
    await writeFile(narrow, `${E07.join('\r\n')}\r\n`);
    const cut = readTail(narrow, 400);
    assert.equal(cut.truncated, true);
    assert.deepEqual(parseDetections(cut.text).finished.map((item) => item.id), ['3472299123'], 'a tail that begins inside a line gives the whole lines after it');
    const missing = readTail(path.join(folder, 'none.log'));
    assert.deepEqual({ ok: missing.ok, reason: missing.reason }, { ok: false, reason: 'ENOENT' });
    assert.equal(readTail(folder).ok, false, 'a folder is not a log');
    assert.equal(await readFile(wide).then((buffer) => buffer.length), Buffer.from(`\uFEFF${SANDBOX}`, 'utf16le').length, 'the file is unchanged');
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test('the modules only read: no process is created, nothing is written to the product, no database is opened, and no option switches the reading off', async () => {
  const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/u, '$1'));
  const reader = await readFile(path.join(here, 'qaSecurityLog.mjs'), 'utf8');
  const code = reader.split('\n').filter((text) => !text.trimStart().startsWith('//') && !text.trimStart().startsWith('*')).join('\n');
  assert.doesNotMatch(code, /child_process|spawn|execFile|execSync|writeFile|writeSync|appendFile|unlink|rename|sqlite|\.db\b|tasklist|Get-Process|wmic/iu);
  assert.match(code, /openSync\(file, 'r'\)/u, 'opened for reading only');
  assert.match(reader, /export const ANALYSIS_TIMEOUT_MS = 90_000;/u);
  const watcher = (await readFile(path.join(here, 'qaSecurityWatch.mjs'), 'utf8')).split('\n').filter((text) => !text.trimStart().startsWith('//')).join('\n');
  assert.doesNotMatch(watcher, /child_process|spawn|execFile|execSync|unlink|rename|sqlite|tasklist|Get-Process|wmic|process\.kill/iu);
  assert.equal((watcher.match(/writeFileSync\(/gu) ?? []).length, 1, 'the only file the watcher creates is the STOP file of the gate');
  assert.equal((watcher.match(/appendFileSync\(/gu) ?? []).length, 1, 'and it appends to one file of its own: the record of what it saw');
  assert.match(watcher, /appendFileSync\(watchFile, /u);
  assert.match(watcher, /writeFileSync\(stopFile, .*\{ flag: 'wx' \}\)/u, 'and it never replaces a STOP file that exists');
  // The line for the person at the terminal goes straight to the error stream of the process: a worker's own stream is forwarded by the main thread, which may be the thread that is blocked.
  assert.match(watcher, /writeSync\(2, `\\nSTOP {2}SECURITY_SANDBOX_SIGNAL/u);
});

// ---------------------------------------------------------------- the watching thread, on a temporary file that a test writes to (the lines carry the time of the test itself)

async function watch(folder, sinceMs, timeoutMs = 600) {
  const flag = new SharedArrayBuffer(8);
  const view = new Int32Array(flag);
  const file = path.join(folder, 'detections.log');
  const stopFile = path.join(folder, 'LAUNCH-STOP.json');
  const watchFile = path.join(folder, 'watch.jsonl');
  const worker = new Worker(new URL('./qaSecurityWatch.mjs', import.meta.url), { workerData: { file, executable: EXE, sinceMs, stopFile, launchId: 'L-TEST', flag, intervalMs: 40, watchFile, timeoutMs }, stderr: true });
  let errorText = '';
  worker.stderr.on('data', (chunk) => { errorText += chunk; });
  const exited = new Promise((resolve) => { worker.once('exit', resolve); });
  const until = async (condition, ms = 5_000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await condition()) return true; await new Promise((resolve) => setTimeout(resolve, 20)); } return condition(); };
  const seen = async () => (await readFile(watchFile, 'utf8').catch(() => '')).split('\n').filter(Boolean).map((text) => JSON.parse(text));
  return { view, file, stopFile, watchFile, worker, exited, until, seen, errorText: () => errorText, end: async () => { Atomics.store(view, 1, 1); Atomics.notify(view, 1); await exited; } };
}

test('the watching thread: nothing for a scan that ended and for another file; a scan without an end is PENDING first, and the STOP file and the flag come only when its time is over', async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-secwatch-'));
  const began = Date.now();
  const watcher = await watch(folder, began);
  try {
    await writeFile(watcher.file, `\uFEFF${[started(began + 10, '1'), finished(began + 30, '1'), started(began + 40, '2', OTHER)].join('\r\n')}\r\n`);
    await new Promise((resolve) => setTimeout(resolve, 250));
    assert.equal(Atomics.load(watcher.view, 0), 0, 'no signal yet');
    const scanAt = Date.now();
    await appendFile(watcher.file, `${started(scanAt, '3')}\r\n`);
    assert.equal(await watcher.until(async () => (await watcher.seen()).some((record) => record.analyses.some((item) => item.id === '3' && item.state === 'PENDING'))), true, 'seen and written down as PENDING');
    assert.equal(await watcher.until(() => Atomics.load(watcher.view, 0) === 1), true, 'the flag is raised');
    assert.ok(Date.now() - scanAt >= 600, 'not before the time of an analysis in progress is over');
    await watcher.exited;
    const stop = JSON.parse(await readFile(watcher.stopFile, 'utf8'));
    assert.equal(stop.class, 'SECURITY_SANDBOX_SIGNAL');
    assert.equal(stop.state, 'TIMEOUT');
    assert.match(stop.summary, /did not report the end of its analysis .* scan 3, started .* has no "finished" entry/u);
    assert.equal(stop.launchId, 'L-TEST');
    assert.match(stop.note, /only the owner clears this file/u);
    const last = (await watcher.seen()).at(-1);
    assert.deepEqual(last.analyses.map((item) => [item.id, item.state]), [['1', 'COMPLETED'], ['3', 'TIMEOUT']]);
  } finally { await watcher.end(); await rm(folder, { recursive: true, force: true }); }
});

test('the watching thread ends when it is asked to, survives a log that does not exist, and never replaces a STOP file that is already there', async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-secwatch-'));
  try {
    const quiet = await watch(folder, Date.now());
    await new Promise((resolve) => setTimeout(resolve, 150));
    assert.equal(Atomics.load(quiet.view, 0), 0, 'a missing log is no signal (and no proof of anything)');
    await quiet.end();
    const began = Date.now();
    const second = await watch(folder, began);
    await writeFile(second.stopFile, '{"owner":"earlier"}\n');
    await writeFile(second.file, `${started(began, '1')}\r\n`);
    assert.equal(await second.until(() => Atomics.load(second.view, 0) === 1), true);
    await second.exited;
    assert.equal(await readFile(second.stopFile, 'utf8'), '{"owner":"earlier"}\n');
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test('the watching thread, a healthy start on a file: the end of every scan is appended before its time is over: no flag, no STOP file, and the states are on record', async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-secwatch-'));
  const began = Date.now();
  const watcher = await watch(folder, began, 1_500);
  try {
    await writeFile(watcher.file, `${started(began + 5, '1')}\r\n`);
    assert.equal(await watcher.until(async () => (await watcher.seen()).some((record) => record.analyses[0]?.state === 'PENDING')), true);
    const now = Date.now();
    await appendFile(watcher.file, `${[finished(now, '1'), started(now + 1, '2'), started(now + 2, '3'), finished(now + 3, '3'), finished(now + 4, '2')].join('\r\n')}\r\n`);
    assert.equal(await watcher.until(async () => (await watcher.seen()).some((record) => record.analyses.length === 3 && record.analyses.every((item) => item.state === 'COMPLETED'))), true);
    await new Promise((resolve) => setTimeout(resolve, 1_700));
    assert.equal(Atomics.load(watcher.view, 0), 0, 'the time has passed and nothing was raised');
    await assert.rejects(readFile(watcher.stopFile, 'utf8'), /ENOENT/u);
  } finally { await watcher.end(); await rm(folder, { recursive: true, force: true }); }
});

test('the watching thread: the log is rotated away, or becomes unreadable, while an analysis is PENDING: TIMEOUT and the STOP file all the same', async () => {
  for (const how of ['rotated', 'unreadable']) {
    const folder = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-secwatch-'));
    const began = Date.now();
    const watcher = await watch(folder, began);
    try {
      await writeFile(watcher.file, `${started(began + 5, '1')}\r\n`);
      assert.equal(await watcher.until(async () => (await watcher.seen()).some((record) => record.analyses[0]?.state === 'PENDING')), true, how);
      if (how === 'rotated') { await rename(watcher.file, `${watcher.file}.old`); await writeFile(watcher.file, `${line(Date.now(), 'initialize | Initializing detection manager with product id \'av\'')}\r\n`); } else await rm(watcher.file);
      assert.equal(await watcher.until(() => Atomics.load(watcher.view, 0) === 1), true, `${how}: the flag is raised`);
      await watcher.exited;
      const stop = JSON.parse(await readFile(watcher.stopFile, 'utf8'));
      assert.equal(stop.state, 'TIMEOUT', how);
      if (how === 'rotated') assert.match(stop.summary, /its start line is no longer in the log/u);
    } finally { await watcher.end(); await rm(folder, { recursive: true, force: true }); }
  }
});
