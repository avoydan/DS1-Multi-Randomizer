// A worker thread of the QA launch gate (qaLaunchGate.mjs). While an application is being started, the call that creates its process can block the driver's own thread for a long time (the
// E06 and E08 incidents: 122 s). This thread keeps running during that time and does ONE thing: every few seconds it reads the tail of the security product's detection log (read-only,
// qaSecurityLog.mjs) and follows every analysis the product began for a file of the attempt (the started executable; a file in its application folder; what a Portable launcher unpacked into
// the attempt's temp folder: `attemptScope` in qaSecurityLog.mjs, and nothing outside it): PENDING while a started scan has no reported end, COMPLETED once the end of the same scan is in
// the log, TIMEOUT when 90 seconds after its start there is still none. PENDING stops nothing. On TIMEOUT it writes the STOP file of the gate, prints one line to the error stream and raises a
// flag that the driver reads. What it sees is also written down whenever it changes (`watchFile`, a few lines per start). It starts no process, lists nothing and never touches the security
// product. It is a warning and a lock on further starts: it cannot undo or prevent what the start it watches has already begun. Build-time QA tooling only.
import { appendFileSync, writeFileSync, writeSync } from 'node:fs';
import { workerData } from 'node:worker_threads';
import { ANALYSIS, ANALYSIS_TIMEOUT_MS, SECURITY_LOG_TAIL_BYTES, createScanTracker, describeAnalysed, parseAutosandbox, parseDetections, readTail, sourcedFiles } from './qaSecurityLog.mjs';

// `timeoutMs` is given only by this module's own tests (the gate never passes it: no tool can change the 90 seconds).
// `scope` is the attempt's set of files; without one only the executable itself is followed. `sandboxFile` is the product's automatic-sandbox log: read only when the attempt has a temp
// folder, and only for the files it names as coming from the started executable.
const { file, executable, scope = null, sandboxFile = null, sinceMs, stopFile, launchId, flag, intervalMs, watchFile = null, timeoutMs = ANALYSIS_TIMEOUT_MS } = workerData;
// [0] the stop signal was seen; [1] the driver asked this thread to end
const view = new Int32Array(flag);
const tracker = createScanTracker({ executable, scope, sinceMs, timeoutMs });
const readsSources = Boolean(sandboxFile && scope && (scope.tempFolders ?? []).length > 0);
let written = '';

for (;;) {
  if (Atomics.load(view, 1) === 1) break;
  const tail = readTail(file, SECURITY_LOG_TAIL_BYTES, 'utf8');
  // A log that cannot be read gives nothing new: an analysis that was already PENDING stays on its clock (no confirmation is no confirmation).
  let sourced = null;
  if (readsSources) { const sandbox = readTail(sandboxFile, SECURITY_LOG_TAIL_BYTES, 'utf16le'); if (sandbox.ok) sourced = sourcedFiles(parseAutosandbox(sandbox.text), scope, sinceMs); }
  const analyses = tracker.observe(tail.ok ? parseDetections(tail.text) : null, Date.now(), sourced);
  if (watchFile) {
    const seen = JSON.stringify({ log: tail.ok ? 'read' : `not available (${tail.reason})`, analyses });
    if (seen !== written) { written = seen; try { appendFileSync(watchFile, `${JSON.stringify({ launchId, seenAt: new Date().toISOString(), ...JSON.parse(seen) })}\n`); } catch { /* the record is a help, not a condition */ } }
  }
  const late = analyses.find((entry) => entry.state === ANALYSIS.TIMEOUT);
  if (late) {
    const record = {
      schema: 1, at: new Date().toISOString(), launchId, class: 'SECURITY_SANDBOX_SIGNAL', state: ANALYSIS.TIMEOUT,
      summary: `the security product did not report the end of its analysis of ${describeAnalysed(late)} within ${Math.round(timeoutMs / 1000)} s: scan ${late.id}, started ${late.at}, has no "finished" entry in its detection log${late.lost ? ' (its start line is no longer in the log)' : ''}${late.writerRestarted ? ' (the process that writes the log was replaced meanwhile)' : ''}`,
      note: 'absolute STOP: nothing else is started, no process is created or listed; only the owner clears this file. A warning and a lock, not a diagnosis.',
    };
    try { writeFileSync(stopFile, `${JSON.stringify(record, null, 2)}\n`, { flag: 'wx' }); } catch { /* a STOP file that already exists stays as it is */ }
    try { writeSync(2, `\nSTOP  SECURITY_SANDBOX_SIGNAL  ${record.summary}. Nothing else will be started. Tell the owner now.\n`); } catch { /* no error stream */ }
    Atomics.store(view, 0, 1);
    break;
  }
  Atomics.wait(view, 1, 0, intervalMs);
}
