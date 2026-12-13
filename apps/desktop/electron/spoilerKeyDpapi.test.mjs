import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// The installation key through the REAL Windows DPAPI (Electron `safeStorage` in a real, headless Electron main process): no mock.
// It starts an Electron process, so it runs ONLY when scripts/dpapiGated.mjs started it: that program takes the start through the QA launch gate (at least 90 seconds between starts) and
// treats a skipped run as a failure. Run on its own (the package's test script) it is skipped, as it is where Electron or DPAPI is not available.
const here = path.dirname(fileURLToPath(import.meta.url));
const electron = path.resolve(here, '..', '..', '..', 'node_modules', 'electron', 'dist', 'electron.exe');

test('the installation key is wrapped by the real DPAPI: new, then ok with the same key, never stored in the clear; a tampered, garbage or short wrapped key is replaced loudly, not silently', { skip: process.platform !== 'win32' || !existsSync(electron) || process.env.DS1TR_DPAPI_GATED !== '1' }, async () => {
  const userData = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-dpapi-'));
  try {
    const run = spawnSync(electron, [path.join(here, 'spoilerKeyProbe.cjs'), userData], { encoding: 'utf8', timeout: 90_000, windowsHide: true });
    const line = (run.stdout ?? '').split(/\r?\n/u).find((entry) => entry.startsWith('PROBE '));
    assert.ok(line, `the probe printed its result (${run.stderr?.slice(-300)})`);
    const result = JSON.parse(line.slice(6));
    assert.equal(result.error, undefined);
    assert.equal(result.available, true, 'DPAPI is available to this user');
    assert.deepEqual([result.first, result.second, result.sameKey, result.keyBytes], ['new', 'ok', true, 32]);
    assert.equal(result.fileFormat, 'electron-safeStorage');
    assert.equal(result.fileHasKey, false, 'the key file never holds the key itself');
    assert.deepEqual([result.replaced, result.replacedDifferent, result.keptAside], ['replaced', true, true], 'a key that cannot be opened is kept aside and replaced loudly');
    assert.equal(result.garbage, 'replaced');
    assert.equal(result.shortKey, 'replaced');
  } finally { await rm(userData, { recursive: true, force: true }); }
});
