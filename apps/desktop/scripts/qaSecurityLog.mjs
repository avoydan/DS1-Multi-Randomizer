// A passive reading of the text logs a security product keeps on this machine, for the QA launch gate (docs/RELEASE_GATE.md, "The launch gate"). Build-time QA tooling only.
//
// What it is: the tail of the product's DETECTION log is READ (shared, read-only, a bounded number of bytes) and one thing is followed about ONE executable path since ONE moment: every analysis
// the product began for that executable, and whether the product reported its end. The two events are separate lines of that log and are joined by the identifier the product gives a scan:
//       ... snx scan started '<id>', '<path of the executable>'
//       ... snx scan finished (notify) '<id>', '<verdict>'
//   The STATE of an analysis (owner decision of 2026-12-12 after experiment E08, which replaces the reading of the automatic-sandbox log's result text):
//       PENDING    the scan was started and its end is not in the log yet: the analysis is in progress. Not a reason to stop.
//       COMPLETED  the end of the same scan was reported, less than 90 seconds after its start.
//       TIMEOUT    90 seconds after its start there is no reported end (or the end came later than that): a STOP, and no later start.
//     Why these two lines: in the product's log of this project's machine (several hundred analyses over months) every analysis that ended did so within 61 seconds, and every analysis that was
//     never reported finished belonged to a start that went wrong; the result text of the automatic-sandbox log ("Sandboxing" / "Sandboxing (no custody)") turned out NOT to be a reliable sign
//     (healthy starts leave "Sandboxing" there for good). The numbers and their limits are in docs/DIAGNOSTICS.md.
//     What TIMEOUT is: a WARNING and a lock on further starts. It is a correlation, not a mechanism, it does not prevent anything that has already begun, and it is not a diagnosis.
//     Several analyses of one executable run at the same time (a start is followed by the scans of its child processes): each is followed by its own identifier and one TIMEOUT is enough.
//     The log is not trusted to be complete: a start line that is gone again (a rotated log) and a log that cannot be read leave an analysis on its clock, without a confirmation; a line that is
//     only half written is not a line yet; an end without a start is ignored. The process that writes the log is identified in every line: when it was replaced by a new one after a scan had
//     started, that is written down (`writerRestarted`), and the missing end still counts as missing.
//     The lines do NOT name the process that is being analysed, only the path of its executable: two starts of the same path are told apart by the time since which the log is read.
//   The automatic-sandbox log is still read, as CONTEXT for the record of a start (how many entries, the last result text). It decides nothing.
// What it is not: no process is started, listed or inspected; no database of the product is opened; nothing of the product is written, configured or asked. A log that is missing, late or unreadable
// is reported as "not available". The ABSENCE of a warning never means that a start is safe, and nothing in the tools treats it that way. The 90 seconds belong to this detector alone: no other
// reaction of the tools (the limits of a start, the driver's own stall detection) waits for them.
import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import path from 'node:path';

/** How much of a log is read from its end. The files grow to tens of megabytes; the lines of one start are a few kilobytes. */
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

/** The automatic-sandbox log (context only): an entry is a head line (local time, the candidate file) and indented lines, one of them the result. */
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
 * How long an analysis may stay without a reported end: the diagnostic limit of an unfinished analysis (owner decision of 2026-12-12). The analyses that ended in this project's logs took at most
 * 60.9 seconds (the product itself seems to end an analysis at about 60); the ones that went wrong were never reported finished at all. A constant: no tool can pass another value to the gate.
 */
export const ANALYSIS_TIMEOUT_MS = 90_000;

/** The one sentence every tool uses for the stop signal. */
export const ANALYSIS_TIMEOUT_TEXT = `the security product did not report the end of its analysis of the executable under test within ${ANALYSIS_TIMEOUT_MS / 1000} s (state TIMEOUT: a scan it started has no "finished" entry in its detection log)`;

/**
 * The detection log (UTC, one event per line): the scans that were started ({ id, atMs, file, writerPid }), the ends that were reported ({ id, atMs, verdict, writerPid }) and the moments the
 * writing process announced itself ({ atMs, writerPid }). A line without a complete time stamp, or one that is cut off, gives nothing.
 */
export function parseDetections(text) {
  const started = [];
  const finished = [];
  const restarts = [];
  for (const raw of String(text ?? '').split(/\r?\n/u)) {
    const line = raw.replace(/^\uFEFF/u, '');
    const head = /^\[(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d\.\d{3})\]/u.exec(line);
    if (!head) continue;
    const atMs = Date.parse(`${head[1]}T${head[2]}Z`);
    if (!Number.isFinite(atMs)) continue;
    const writer = /\] \[\s*(\d+):\s*\d+\] \[/u.exec(line);
    const writerPid = writer ? Number(writer[1]) : null;
    let match = /snx scan started '(\d+)', '(.*)'\s*$/u.exec(line);
    if (match) { started.push({ id: match[1], atMs, file: match[2], writerPid }); continue; }
    match = /snx scan finished \(notify\) '(\d+)'(?:, '([^']*)')?/u.exec(line);
    if (match) { finished.push({ id: match[1], atMs, verdict: match[2] ?? null, writerPid }); continue; }
    if (/initialize \| Initializing detection manager/u.test(line)) restarts.push({ atMs, writerPid });
  }
  return { started, finished, restarts };
}

const stamp = (ms) => new Date(ms).toISOString();

/**
 * One look, without memory: the state of every analysis the log shows for the executable since a moment, at `nowMs`. A pure function of the log and the clock:
 * [{ id, at, state, finishedAt?, verdict?, seconds?, writerPid, writerRestarted? }], in the order the scans were started.
 * An end belongs to the latest start of its identifier that is not later than it; an end without a start gives nothing. The clock of an analysis is the time of its own start line.
 */
export function scanStates(parsed, executable, sinceMs, nowMs = Date.now(), timeoutMs = ANALYSIS_TIMEOUT_MS) {
  const wanted = normalizePath(executable);
  const mine = (parsed?.started ?? []).filter((scan) => normalizePath(scan.file) === wanted && scan.atMs >= sinceMs - 2_000).map((scan) => ({ ...scan, end: null }));
  for (const end of parsed?.finished ?? []) {
    const owner = mine.filter((scan) => scan.id === end.id && scan.atMs <= end.atMs && scan.end === null).at(-1);
    if (owner) owner.end = end;
  }
  return mine.map((scan) => {
    const elapsed = (scan.end ? scan.end.atMs : nowMs) - scan.atMs;
    const state = elapsed >= timeoutMs ? ANALYSIS.TIMEOUT : scan.end ? ANALYSIS.COMPLETED : ANALYSIS.PENDING;
    const restarted = !scan.end && (parsed?.restarts ?? []).some((entry) => entry.atMs > scan.atMs && entry.writerPid !== scan.writerPid);
    return { id: scan.id, at: stamp(scan.atMs), state, ...(scan.end ? { finishedAt: stamp(scan.end.atMs), verdict: scan.end.verdict, seconds: Math.round((scan.end.atMs - scan.atMs) / 100) / 10 } : {}), writerPid: scan.writerPid, ...(restarted ? { writerRestarted: true } : {}) };
  });
}

/**
 * Follows the analyses of ONE executable over several looks at the log (the watching thread). `observe(parsed, nowMs)` takes the parsed log as it is NOW, or null when it could not be read, and
 * returns every analysis seen so far. It adds to `scanStates` only what needs a memory:
 *   * TIMEOUT is final: an end that reaches the log later is written down (`finishedAt`) and changes nothing.
 *   * No confirmation is no confirmation: a start line that is gone from the log before its end was seen (`lost`), and a log that cannot be read any more, leave a PENDING analysis on its clock.
 */
export function createScanTracker({ executable, sinceMs, timeoutMs = ANALYSIS_TIMEOUT_MS }) {
  const records = new Map();
  return {
    observe(parsed, nowMs) {
      const present = new Set();
      if (parsed) {
        for (const seen of scanStates(parsed, executable, sinceMs, nowMs, timeoutMs)) {
          const key = `${seen.id}@${seen.at}`;
          present.add(key);
          const known = records.get(key);
          if (known && known.state === ANALYSIS.TIMEOUT) { if (seen.finishedAt && !known.finishedAt) { known.finishedAt = seen.finishedAt; known.verdict = seen.verdict; } delete known.lost; continue; }
          records.set(key, seen);
        }
      }
      for (const [key, record] of records) {
        if (record.state !== ANALYSIS.PENDING) continue;
        if (parsed && !present.has(key)) record.lost = true;
        if (nowMs - Date.parse(record.at) >= timeoutMs) record.state = ANALYSIS.TIMEOUT;
      }
      return [...records.values()].map((record) => ({ ...record }));
    },
  };
}

/**
 * What the logs say about one executable since one moment. Never throws; `available: false` (with the reason) when the detection log could not be read, which is NOT a statement that nothing
 * happened.
 * @returns { available, reason?, scans: { read, started, analyses: [{ id, at, state, ... }], pending: [...], timeout: [...], open: [id] }, autosandbox: { read, entries, last } }
 *   `scans.timeout` is the stop signal; `scans.pending` is an analysis still in progress at `nowMs` and has to be read again; `open` names both. `autosandbox` is context and decides nothing.
 */
export function securitySnapshot({ logs, executable, sinceMs, read = readTail, nowMs = Date.now() }) {
  const empty = { scans: { read: false, started: 0, analyses: [], pending: [], timeout: [], open: [] }, autosandbox: { read: false, entries: 0, last: null } };
  if (!logs) return { available: false, reason: 'no log location on this machine', ...empty };
  const out = { available: false, ...empty };
  const reasons = [];
  const detections = read(logs.detections, SECURITY_LOG_TAIL_BYTES, 'utf8');
  if (detections.ok) {
    const analyses = scanStates(parseDetections(detections.text), executable, sinceMs, nowMs);
    const pending = analyses.filter((entry) => entry.state === ANALYSIS.PENDING);
    const timeout = analyses.filter((entry) => entry.state === ANALYSIS.TIMEOUT);
    out.scans = { read: true, started: analyses.length, analyses, pending, timeout, open: [...pending, ...timeout].map((entry) => entry.id) };
  } else reasons.push(`detection log: ${detections.reason}`);
  const sandbox = read(logs.autosandbox, SECURITY_LOG_TAIL_BYTES, 'utf16le');
  if (sandbox.ok) {
    const mine = entriesFor(parseAutosandbox(sandbox.text), executable, sinceMs);
    out.autosandbox = { read: true, entries: mine.length, last: mine.at(-1)?.result ?? null };
  } else reasons.push(`autosandbox log: ${sandbox.reason}`);
  out.available = out.scans.read;
  if (reasons.length > 0) out.reason = reasons.join('; ');
  return out;
}
