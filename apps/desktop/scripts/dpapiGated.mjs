// The real-DPAPI test of the installation key, started THROUGH THE LAUNCH GATE. Build-time and QA tooling only: nothing here ships in the application.
//
//   node apps/desktop/scripts/dpapiGated.mjs
//
// The test (electron/spoilerKeyDpapi.test.mjs) starts a real, headless development Electron. That is a start of an Electron process on this computer, so it takes its turn at the launch gate
// like every start of the application: at least 90 seconds after the end of the previous start, never while the gate refuses a start, and on the ledger, so that the next start waits 90
// seconds after it. The test itself runs only when this program started it; on its own it is skipped.
//
// Exit codes: 0 the test ran and passed; 1 it failed, was skipped, or the development binary is missing (a required test that did not run has NOT passed); 4 the gate refused the start.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { judgeDpapiRun } from './qaDpapi.mjs';
import { productionLaunchGate } from './qaLaunchGate.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const desktop = path.resolve(here, '..');
const electron = path.resolve(desktop, '..', '..', 'node_modules', 'electron', 'dist', 'electron.exe');
const testFile = path.join(desktop, 'electron', 'spoilerKeyDpapi.test.mjs');

if (process.platform !== 'win32') { console.error('FAIL: the real-DPAPI test needs Windows. A required test that cannot run here has not passed.'); process.exit(1); }
if (!existsSync(electron)) { console.error(`FAIL: the development Electron binary is missing (${electron}); the real-DPAPI test cannot run, and a required test that did not run has not passed. Install the dependencies (npm ci) and run this again.`); process.exit(1); }

const gate = productionLaunchGate();
let run;
try {
  run = await gate.external({ tool: 'dpapi-gated', kind: 'dev-electron-headless', detail: 'electron/spoilerKeyDpapi.test.mjs: a headless development Electron for the real-DPAPI test' }, async () => (
    spawnSync(process.execPath, ['--test', '--test-reporter=tap', testFile], { cwd: desktop, env: { ...process.env, DS1TR_DPAPI_GATED: '1' }, encoding: 'utf8', timeout: 180_000, windowsHide: true })
  ));
} catch (error) {
  if (error?.name === 'LaunchRefused') { console.error(String(error.message)); process.exit(4); }
  throw error;
}
process.stdout.write(run.stdout ?? '');
process.stderr.write(run.stderr ?? '');
const verdict = judgeDpapiRun({ status: run.status, stdout: run.stdout });
console.log(`real-DPAPI test: ${verdict.tests ?? '?'} test(s), ${verdict.pass ?? '?'} passed, ${verdict.fail ?? '?'} failed, ${verdict.skipped ?? '?'} skipped`);
if (!verdict.ok) { console.error(`FAIL: ${verdict.reason}`); process.exit(1); }
console.log('PASS: the real-DPAPI test ran and passed.');
