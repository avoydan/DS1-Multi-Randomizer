// A worker thread of the QA launch gate (qaLaunchGate.mjs). While an application is being started, the call that creates its process can block the driver's own thread for a long time (the
// E06 incident: 122 s). This thread keeps running during that time and does ONE thing: every few seconds it reads the tail of the automatic-sandbox log (read-only, qaSecurityLog.mjs) and
// follows the state of every analysis the security product began for the executable under test: PENDING while an entry reads "Sandboxing", COMPLETED once the same entry reads
// "Sandboxing (no custody)", TIMEOUT when 60 seconds after this thread first saw it there is still no such confirmation. PENDING stops nothing. On TIMEOUT it writes the STOP file of the gate,
// prints one line to the error stream and raises a flag that the driver reads. What it sees is also written down whenever it changes (`watchFile`, a few lines per start). It starts no
// process, lists nothing and never touches the security product. Build-time QA tooling only.
import { appendFileSync, writeFileSync, writeSync } from 'node:fs';
import { workerData } from 'node:worker_threads';
import { ANALYSIS, ANALYSIS_TIMEOUT_MS, SECURITY_LOG_TAIL_BYTES, createAnalysisTracker, entriesFor, parseAutosandbox, readTail } from './qaSecurityLog.mjs';

// `timeoutMs` is given only by this module's own tests (the gate never passes it: no tool can change the 60 seconds).
const { file, executable, sinceMs, stopFile, launchId, flag, intervalMs, watchFile = null, timeoutMs = ANALYSIS_TIMEOUT_MS } = workerData;
// [0] the stop signal was seen; [1] the driver asked this thread to end
const view = new Int32Array(flag);
const tracker = createAnalysisTracker({ timeoutMs, clock: 'observed' });
let written = '';

for (;;) {
  if (Atomics.load(view, 1) === 1) break;
  const tail = readTail(file, SECURITY_LOG_TAIL_BYTES, 'utf16le');
  // A log that cannot be read gives no entries: nothing new is learnt, and an analysis that was already PENDING stays on its clock (no confirmation is no confirmation).
  const analyses = tracker.observe(tail.ok ? entriesFor(parseAutosandbox(tail.text), executable, sinceMs) : null, Date.now());
  if (watchFile) {
    const seen = JSON.stringify({ log: tail.ok ? 'read' : `not available (${tail.reason})`, analyses: analyses.map((entry) => ({ at: entry.at, result: entry.result, state: entry.state, ...(entry.lost ? { lost: true } : {}) })) });
    if (seen !== written) { written = seen; try { appendFileSync(watchFile, `${JSON.stringify({ launchId, seenAt: new Date().toISOString(), ...JSON.parse(seen) })}\n`); } catch { /* the record is a help, not a condition */ } }
  }
  const late = analyses.find((entry) => entry.state === ANALYSIS.TIMEOUT);
  if (late) {
    const record = {
      schema: 1, at: new Date().toISOString(), launchId, class: 'SECURITY_SANDBOX_SIGNAL', state: ANALYSIS.TIMEOUT,
      summary: `the security product's analysis of the executable under test was not confirmed as ended within ${Math.round(timeoutMs / 1000)} s: the entry of ${late.at} still reads "${late.result ?? 'no result line'}" (without "no custody")${late.lost ? ' and is no longer in the log' : ''}`,
      note: 'absolute STOP: nothing else is started, no process is created or listed; only the owner clears this file',
    };
    try { writeFileSync(stopFile, `${JSON.stringify(record, null, 2)}\n`, { flag: 'wx' }); } catch { /* a STOP file that already exists stays as it is */ }
    try { writeSync(2, `\nSTOP  SECURITY_SANDBOX_SIGNAL  ${record.summary}. Nothing else will be started. Tell the owner now.\n`); } catch { /* no error stream */ }
    Atomics.store(view, 0, 1);
    break;
  }
  Atomics.wait(view, 1, 0, intervalMs);
}
