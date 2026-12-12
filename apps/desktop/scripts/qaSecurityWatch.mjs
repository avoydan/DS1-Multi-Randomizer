// A worker thread of the QA launch gate (qaLaunchGate.mjs). While an application is being started, the call that creates its process can block the driver's own thread for a long time (the
// E06 incident: 122 s). This thread keeps running during that time and does ONE thing: every few seconds it reads the tail of the automatic-sandbox log (read-only, qaSecurityLog.mjs) and, when
// an entry "Sandboxing" without "(no custody)" appears for the executable under test, it writes the STOP file of the gate, prints one line to the error stream and raises a flag that the driver
// reads. It starts no process, lists nothing and never touches the security product. Build-time QA tooling only.
import { writeFileSync, writeSync } from 'node:fs';
import { workerData } from 'node:worker_threads';
import { SECURITY_LOG_TAIL_BYTES, custodySignals, parseAutosandbox, readTail } from './qaSecurityLog.mjs';

const { file, executable, sinceMs, stopFile, launchId, flag, intervalMs } = workerData;
// [0] the signal was seen; [1] the driver asked this thread to end
const view = new Int32Array(flag);

for (;;) {
  if (Atomics.load(view, 1) === 1) break;
  const tail = readTail(file, SECURITY_LOG_TAIL_BYTES, 'utf16le');
  if (tail.ok) {
    const found = custodySignals(parseAutosandbox(tail.text), executable, sinceMs);
    if (found.length > 0) {
      const record = {
        schema: 1, at: new Date().toISOString(), launchId, class: 'SECURITY_SANDBOX_SIGNAL',
        summary: `the security product logged "${found[0].result}" (without "no custody") for the executable under test at ${new Date(found[0].atMs).toISOString()}`,
        note: 'absolute STOP: nothing else is started, no process is created or listed; only the owner clears this file',
      };
      try { writeFileSync(stopFile, `${JSON.stringify(record, null, 2)}\n`, { flag: 'wx' }); } catch { /* a STOP file that already exists stays as it is */ }
      try { writeSync(2, `\nSTOP  SECURITY_SANDBOX_SIGNAL  ${record.summary}. Nothing else will be started. Tell the owner now.\n`); } catch { /* no error stream */ }
      Atomics.store(view, 0, 1);
      break;
    }
  }
  Atomics.wait(view, 1, 0, intervalMs);
}
