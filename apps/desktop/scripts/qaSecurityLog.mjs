// A passive reading of the text logs a security product keeps on this machine, for the QA launch gate (docs/RELEASE_GATE.md, "The launch gate"). Build-time QA tooling only.
//
// What it is: the tail of two log files is READ (shared, read-only, a bounded number of bytes) and two facts are looked for about ONE executable path since ONE moment:
//   * the STATE of every analysis the product began for that executable (one automatic-sandbox entry each; owner decision of 2026-12-12 after experiment E07):
//       PENDING    an entry with the result "Sandboxing" appeared (or an entry whose result line is not there yet): the analysis is in progress. Not a reason to stop.
//       COMPLETED  the same entry reads "Sandboxing (no custody)": the analysis has ended.
//       TIMEOUT    60 seconds later there is still no such confirmation: a STOP, and no later start.
//     Why: the product writes the result in two steps. Seen directly in E07: the entry read "Sandboxing" two seconds after it appeared and "Sandboxing (no custody)" once the product had let
//     the new process go, about 28 s later. The entry of the E06 system stall never got its "(no custody)" (the process creation was held for 122 s). In the crash analyses of this project an
//     entry without it was the last one before every system stall that had any entry at all; that is a correlation, not a mechanism, and TIMEOUT is a reason to STOP, not a diagnosis.
//     The log is NOT assumed to be append-only: an entry is identified by its time and file and its result is read again at every look, so an entry that is completed in place is seen as
//     completed, and an entry that disappears before it was completed (a rotated log) has no confirmation and runs into TIMEOUT like any other;
//   * a scan that the product reported as started and never reported as finished.
// What it is not: no process is started, listed or inspected; no database of the product is opened; nothing of the product is written, configured or asked. A log that is missing, late or unreadable
// is reported as "not available". The ABSENCE of a warning entry never means that a start is safe, and nothing in the tools treats it that way. The 60 seconds belong to this detector alone:
// no other reaction of the tools (the limits of a start, the driver's own stall detection) waits for them.
import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import path from 'node:path';

/** How much of a log is read from its end. The files grow to tens of megabytes; the entries of one start are a few kilobytes. */
export const SECURITY_LOG_TAIL_BYTES = 512 * 1024;

/** The standard location of the product's logs on Windows, or null when the machine has no such folder variable. Nothing is configured and nothing can be switched off by an argument. */
export function defaultSecurityLogs(env = process.env) {
  if (!env.ProgramData) return null;
  const root = path.join(env.ProgramData, 'Norton', 'Antivirus', 'log');
  return { autosandbox: path.join(root, 'autosandbox.log'), detections: path.join(root, 'detections.log') };
}

/** Reads at most `maxBytes` from the end of a file, without changing anything. Never throws. */
export function readTail(file, maxBytes = SECURITY_LOG_TAIL_BYTES, encoding = 'utf8') {
  let handle;
  try {
    handle = openSync(file, 'r');
    const stats = fstatSync(handle);
    if (!stats.isFile()) return { ok: false, text: '', reason: 'not-a-file' };
    const size = stats.size;
    let start = Math.max(0, size - maxBytes);
    if (encoding === 'utf16le' && start % 2 === 1) start += 1;
    const buffer = Buffer.alloc(size - start);
    let read = 0;
    while (read < buffer.length) { const got = readSync(handle, buffer, read, buffer.length - read, start + read); if (got <= 0) break; read += got; }
    return { ok: true, text: buffer.subarray(0, read).toString(encoding), truncated: start > 0 };
  } catch (error) {
    return { ok: false, text: '', reason: error && error.code ? String(error.code) : 'unreadable' };
  } finally {
    if (handle !== undefined) { try { closeSync(handle); } catch { /* nothing to do */ } }
  }
}

export const normalizePath = (value) => String(value ?? '').trim().replace(/\//gu, '\\').replace(/\\+$/u, '').toLowerCase();

/** "Sandboxing" without "(no custody)": an analysis whose end is not confirmed. "Not sandboxing (...)" and "Sandboxing (no custody)" are not. */
export const isCustodyResult = (result) => /^sandboxing\b/iu.test(String(result ?? '').trim()) && !/no custody/iu.test(String(result));

/** The automatic-sandbox log: an entry is a head line (local time, the candidate file) and indented lines, one of them the result. */
export function parseAutosandbox(text) {
  const entries = [];
  let current = null;
  for (const line of String(text ?? '').replace(/^\uFEFF/u, '').split(/\r?\n/u)) {
    const head = /^(\d\d)\.(\d\d)\.(\d{4}) (\d\d):(\d\d):(\d\d)\tAutosandbox candidate: (.*)$/u.exec(line);
    if (head) {
      current = { atMs: new Date(Number(head[3]), Number(head[2]) - 1, Number(head[1]), Number(head[4]), Number(head[5]), Number(head[6])).getTime(), file: head[7].trim(), result: null };
      entries.push(current);
      continue;
    }
    const result = current && /-->\s*Result:\s*(.*)$/u.exec(line);
    if (result && current.result === null) current.result = result[1].trim();
  }
  return entries;
}

/** The entries of one executable since a moment (two seconds of tolerance: the log has whole seconds). */
export const entriesFor = (entries, executable, sinceMs) => entries.filter((entry) => normalizePath(entry.file) === normalizePath(executable) && entry.atMs >= sinceMs - 2_000);

/** The states of one analysis (see the head of this file). */
export const ANALYSIS = Object.freeze({ PENDING: 'PENDING', COMPLETED: 'COMPLETED', TIMEOUT: 'TIMEOUT' });

/**
 * How long an analysis may stay PENDING. The completed holds of a new executable in this project's logs took 25 to 42 seconds; the one of the E06 stall lasted 122 seconds and was never
 * completed. A constant: no tool can pass another value to the gate.
 */
export const ANALYSIS_TIMEOUT_MS = 60_000;

/** An entry that is an analysis: its result begins with "Sandboxing", or its result line is not there (yet). "Not sandboxing (...)" is a decision not to analyse and has no state. */
export const isAnalysisEntry = (entry) => entry.result === null || /^sandboxing\b/iu.test(String(entry.result).trim());

/** The confirmation that an analysis has ended: "(no custody)" on a "Sandboxing" result. */
export const isCompletedResult = (result) => /^sandboxing\b/iu.test(String(result ?? '').trim()) && /no custody/iu.test(String(result));

/**
 * Follows the analyses of ONE executable over several looks at the log. `observe(entries, nowMs)` takes the entries of that executable as they are in the log NOW (entriesFor), or null when the
 * log could not be read, and returns every analysis seen so far: [{ at, result, state, pendingSince, completedSeenAt?, lost? }].
 *   * An entry is identified by its time, its file and its position among entries of the same second, never by where it stands in the file: a result that is completed in place is seen.
 *   * The clock of an analysis starts when this tracker first saw it (`clock: 'observed'`, for a thread that looks every few seconds: an entry that reaches the log late still gets its whole
 *     time) or at the entry's own time (`clock: 'entry'`, for a single look afterwards, which has no memory).
 *   * TIMEOUT is final: a confirmation that arrives later is written down (`completedSeenAt`) and changes nothing. COMPLETED is final as well.
 *   * No confirmation is no confirmation: an entry that is gone from the log (`lost`), and a log that cannot be read any more, leave a PENDING analysis on its clock.
 */
export function createAnalysisTracker({ timeoutMs = ANALYSIS_TIMEOUT_MS, clock = 'observed' } = {}) {
  const records = new Map();
  const stamp = (ms) => new Date(ms).toISOString();
  const view = (record) => ({ at: stamp(record.atMs), result: record.result, state: record.state, pendingSince: stamp(record.sinceMs), ...(record.completedSeenMs !== null ? { completedSeenAt: stamp(record.completedSeenMs) } : {}), ...(record.lost ? { lost: true } : {}) });
  return {
    observe(entries, nowMs) {
      const present = new Set();
      if (Array.isArray(entries)) {
        const ordinals = new Map();
        for (const entry of entries) {
          if (!isAnalysisEntry(entry)) continue;
          const base = `${entry.atMs}|${normalizePath(entry.file)}`;
          const ordinal = ordinals.get(base) ?? 0;
          ordinals.set(base, ordinal + 1);
          const key = `${base}|${ordinal}`;
          present.add(key);
          let record = records.get(key);
          if (!record) { record = { key, atMs: entry.atMs, sinceMs: clock === 'entry' ? entry.atMs : nowMs, result: entry.result, state: ANALYSIS.PENDING, completedSeenMs: null, lost: false }; records.set(key, record); }
          record.result = entry.result;
          record.lost = false;
          if (isCompletedResult(entry.result)) {
            if (record.completedSeenMs === null) record.completedSeenMs = nowMs;
            if (record.state === ANALYSIS.PENDING) record.state = ANALYSIS.COMPLETED;
          }
        }
      }
      for (const record of records.values()) {
        if (record.state !== ANALYSIS.PENDING) continue;
        if (Array.isArray(entries) && !present.has(record.key)) record.lost = true;
        if (nowMs - record.sinceMs >= timeoutMs) record.state = ANALYSIS.TIMEOUT;
      }
      return [...records.values()].map(view);
    },
  };
}

/** One look, without memory: the state of every analysis of the executable since a moment, on the clock of the entries themselves. */
export const analysisStates = (entries, executable, sinceMs, nowMs = Date.now()) => createAnalysisTracker({ clock: 'entry' }).observe(entriesFor(entries, executable, sinceMs), nowMs);

/** The detection log (UTC): which scans of a file were started and which were reported finished. */
export function parseDetections(text) {
  const started = [];
  const finished = new Set();
  for (const line of String(text ?? '').split(/\r?\n/u)) {
    let match = /^\[(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d\.\d{3})\].*snx scan started '(\d+)', '(.*)'\s*$/u.exec(line);
    if (match) { started.push({ id: match[3], atMs: Date.parse(`${match[1]}T${match[2]}Z`), file: match[4] }); continue; }
    match = /snx scan finished \(notify\) '(\d+)'/u.exec(line);
    if (match) finished.add(match[1]);
  }
  return { started, finished };
}

export function openScans(parsed, executable, sinceMs) {
  return parsed.started.filter((scan) => normalizePath(scan.file) === normalizePath(executable) && scan.atMs >= sinceMs - 2_000 && !parsed.finished.has(scan.id)).map((scan) => scan.id);
}

/**
 * What the logs say about one executable since one moment. Never throws; `available: false` (with the reason) when nothing could be read, which is NOT a statement that nothing happened.
 * @returns { available, reason?, autosandbox: { read, entries, last, analyses: [{ at, result, state, ... }], pending: [...], timeout: [...] }, scans: { read, started, open: [id] } }
 *   `timeout` is the stop signal; `pending` is an analysis still in progress at `nowMs` and has to be read again. A single look has no memory: its clock is the entry's own time.
 */
export function securitySnapshot({ logs, executable, sinceMs, read = readTail, nowMs = Date.now() }) {
  const empty = { autosandbox: { read: false, entries: 0, last: null, analyses: [], pending: [], timeout: [] }, scans: { read: false, started: 0, open: [] } };
  if (!logs) return { available: false, reason: 'no log location on this machine', ...empty };
  const out = { available: false, ...empty };
  const reasons = [];
  const sandbox = read(logs.autosandbox, SECURITY_LOG_TAIL_BYTES, 'utf16le');
  if (sandbox.ok) {
    const mine = entriesFor(parseAutosandbox(sandbox.text), executable, sinceMs);
    const analyses = createAnalysisTracker({ clock: 'entry' }).observe(mine, nowMs);
    out.autosandbox = { read: true, entries: mine.length, last: mine.at(-1)?.result ?? null, analyses, pending: analyses.filter((entry) => entry.state === ANALYSIS.PENDING), timeout: analyses.filter((entry) => entry.state === ANALYSIS.TIMEOUT) };
  } else reasons.push(`autosandbox log: ${sandbox.reason}`);
  const detections = read(logs.detections, SECURITY_LOG_TAIL_BYTES, 'utf8');
  if (detections.ok) {
    const parsed = parseDetections(detections.text);
    const mine = parsed.started.filter((scan) => normalizePath(scan.file) === normalizePath(executable) && scan.atMs >= sinceMs - 2_000);
    out.scans = { read: true, started: mine.length, open: openScans(parsed, executable, sinceMs) };
  } else reasons.push(`detection log: ${detections.reason}`);
  out.available = out.autosandbox.read || out.scans.read;
  if (reasons.length > 0) out.reason = reasons.join('; ');
  return out;
}
