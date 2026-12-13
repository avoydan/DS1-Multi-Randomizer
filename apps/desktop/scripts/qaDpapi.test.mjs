// The verdict of the real-DPAPI test run (qaDpapi.mjs) on text only: no Electron and no test process is started here.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { judgeDpapiRun } from './qaDpapi.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const tap = ({ tests = 1, pass = 1, fail = 0, skipped = 0, cancelled = 0, todo = 0 } = {}) => ['TAP version 13', 'ok 1 - the installation key', `1..${tests}`, `# tests ${tests}`, '# suites 0', `# pass ${pass}`, `# fail ${fail}`, `# cancelled ${cancelled}`, `# skipped ${skipped}`, `# todo ${todo}`, '# duration_ms 4321.5'].join('\r\n');

test('A REQUIRED TEST THAT WAS SKIPPED HAS NOT PASSED: exit code 0 with a skipped test is a failure, and so is every run whose counts cannot be read', () => {
  assert.deepEqual(judgeDpapiRun({ status: 0, stdout: tap() }), { ok: true, tests: 1, pass: 1, fail: 0, skipped: 0, reason: null });
  const skipped = judgeDpapiRun({ status: 0, stdout: tap({ pass: 0, skipped: 1 }) });
  assert.equal(skipped.ok, false);
  assert.match(skipped.reason, /SKIPPED/u);
  assert.equal(judgeDpapiRun({ status: 1, stdout: tap({ pass: 0, fail: 1 }) }).ok, false);
  assert.equal(judgeDpapiRun({ status: 0, stdout: tap({ pass: 0, cancelled: 1 }) }).ok, false);
  assert.equal(judgeDpapiRun({ status: 0, stdout: tap({ pass: 0, todo: 1 }) }).ok, false);
  assert.equal(judgeDpapiRun({ status: 0, stdout: tap({ tests: 0, pass: 0 }) }).ok, false, 'no test ran at all');
  assert.equal(judgeDpapiRun({ status: 0, stdout: tap({ tests: 2, pass: 1 }) }).ok, false);
  assert.equal(judgeDpapiRun({ status: 1, stdout: tap() }).ok, false, 'a non-zero exit code is never a pass');
  assert.equal(judgeDpapiRun({ status: null, stdout: tap() }).ok, false, 'a run that was ended from outside');
  assert.equal(judgeDpapiRun({ status: 0, stdout: '' }).ok, false);
  assert.equal(judgeDpapiRun({ status: 0, stdout: null }).ok, false);
  assert.equal(judgeDpapiRun({ status: 0, stdout: tap(), required: 2 }).ok, false);
});

test('the real-DPAPI test starts its headless Electron only through the launch gate: on its own it is skipped, the gated program is the one the release QA runs, and a missing binary is a failure there', async () => {
  const testSource = await readFile(path.join(here, '..', 'electron', 'spoilerKeyDpapi.test.mjs'), 'utf8');
  assert.match(testSource, /skip: process\.platform !== 'win32' \|\| !existsSync\(electron\) \|\| process\.env\.DS1TR_DPAPI_GATED !== '1'/u);
  const driver = await readFile(path.join(here, 'dpapiGated.mjs'), 'utf8');
  assert.match(driver, /gate\.external\(\{ tool: 'dpapi-gated', kind: 'dev-electron-headless'/u);
  assert.match(driver, /DS1TR_DPAPI_GATED: '1'/u);
  assert.match(driver, /if \(!existsSync\(electron\)\) \{ console\.error\(`FAIL:/u);
  assert.match(driver, /if \(!verdict\.ok\) \{ console\.error\(`FAIL: \$\{verdict\.reason\}`\); process\.exit\(1\); \}/u);
  const runner = await readFile(path.join(here, '..', '..', '..', 'tools', 'release', 'final-qa.mjs'), 'utf8');
  assert.match(runner, /argv: \(\) => \['apps\/desktop\/scripts\/dpapiGated\.mjs'\]/u, 'stage 3 runs the gated program');
  assert.doesNotMatch(runner, /--test electron\/spoilerKeyDpapi\.test\.mjs/u, 'the runner never starts the test directly');
});
