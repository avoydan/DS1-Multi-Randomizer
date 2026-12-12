// A passive reading of the text logs a security product keeps on this machine, for the QA launch gate (docs/RELEASE_GATE.md, "The launch gate"). Build-time QA tooling only.
//
// What it is: the tail of two log files is READ (shared, read-only, a bounded number of bytes) and two facts are looked for about ONE executable path since ONE moment:
//   * an automatic-sandbox entry whose result is "Sandboxing" WITHOUT "(no custody)". In the crash analyses of this project that entry was the last one before every system stall that had any
//     entry at all, and "Sandboxing (no custody)" never was. It is a correlation, not a mechanism, and it is treated as a reason to STOP, not as a diagnosis;
//   * a scan that the product reported as started and never reported as finished.
// What it is not: no process is started, listed or inspected; no database of the product is opened; nothing of the product is written, configured or asked. A log that is missing, late or unreadable
// is reported as "not available". The ABSENCE of a warning entry never means that a start is safe, and nothing in the tools treats it that way.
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

/** "Sandboxing" without "(no custody)": the entry that is a reason to stop. "Not sandboxing (...)" and "Sandboxing (no custody)" are not. */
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

export const custodySignals = (entries, executable, sinceMs) => entriesFor(entries, executable, sinceMs).filter((entry) => isCustodyResult(entry.result));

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
 * @returns { available, reason?, autosandbox: { read, entries, last, custody: [{ at, result }] }, scans: { read, started, open: [id] } }
 */
export function securitySnapshot({ logs, executable, sinceMs, read = readTail }) {
  const empty = { autosandbox: { read: false, entries: 0, last: null, custody: [] }, scans: { read: false, started: 0, open: [] } };
  if (!logs) return { available: false, reason: 'no log location on this machine', ...empty };
  const out = { available: false, ...empty };
  const reasons = [];
  const sandbox = read(logs.autosandbox, SECURITY_LOG_TAIL_BYTES, 'utf16le');
  if (sandbox.ok) {
    const mine = entriesFor(parseAutosandbox(sandbox.text), executable, sinceMs);
    out.autosandbox = { read: true, entries: mine.length, last: mine.at(-1)?.result ?? null, custody: mine.filter((entry) => isCustodyResult(entry.result)).map((entry) => ({ at: new Date(entry.atMs).toISOString(), result: entry.result })) };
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
