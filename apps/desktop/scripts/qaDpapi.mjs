// The verdict of the real-DPAPI test run (dpapiGated.mjs). Build-time and QA tooling only: nothing here ships in the application.
//
// The test (electron/spoilerKeyDpapi.test.mjs) starts a real, headless development Electron. It is a REQUIRED check of the release gate, so the only result that counts as passed is: the test
// ran, and it passed. A run in which the test was skipped (no development binary, another platform, not started through the gate) ended with exit code 0 before, and a runner that only looked
// at the exit code called that PASS. This function reads the counts the test runner itself prints (TAP) and refuses everything but a real pass.

const count = (text, name) => { const found = new RegExp(`^# ${name} (\\d+)\\s*$`, 'mu').exec(text); return found ? Number(found[1]) : null; };

/**
 * { ok, tests, pass, fail, skipped, reason } for the TAP output and exit status of `node --test --test-reporter=tap`. `ok` only when at least `required` tests ran, every one of them passed,
 * none failed, none was skipped, cancelled or left as a to-do, and the process ended with exit code 0. Counts that cannot be read are never a pass.
 */
export function judgeDpapiRun({ status, stdout, required = 1 }) {
  const text = String(stdout ?? '');
  const tests = count(text, 'tests'); const pass = count(text, 'pass'); const fail = count(text, 'fail'); const skipped = count(text, 'skipped'); const cancelled = count(text, 'cancelled'); const todo = count(text, 'todo');
  const facts = { tests, pass, fail, skipped };
  if ([tests, pass, fail, skipped].some((value) => value === null)) return { ok: false, ...facts, reason: 'the test runner did not print its counts (the run was cut short or its output could not be read)' };
  if (skipped > 0) return { ok: false, ...facts, reason: `${skipped} test(s) were SKIPPED: a required test that did not run has not passed` };
  if (fail > 0 || (cancelled ?? 0) > 0) return { ok: false, ...facts, reason: `${fail} failed, ${cancelled ?? 0} cancelled` };
  if ((todo ?? 0) > 0) return { ok: false, ...facts, reason: `${todo} test(s) are marked as to-do` };
  if (tests < required || pass !== tests) return { ok: false, ...facts, reason: `${pass} of ${tests} test(s) passed; at least ${required} must run and every one must pass` };
  if (status !== 0) return { ok: false, ...facts, reason: `the test process ended with exit code ${status}` };
  return { ok: true, ...facts, reason: null };
}
