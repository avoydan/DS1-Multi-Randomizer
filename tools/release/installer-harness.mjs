// Compiles and runs the test program of the installer's clean-reinstall code (apps/desktop/build/installer.nsh; tools/release/installer-harness/harness.nsi). Build-time QA only.
//
//   node tools/release/installer-harness.mjs          compile only (proves that the script compiles with warnings as errors, as the packaging compiles it)
//   node tools/release/installer-harness.mjs --run    compile, run the program ONCE through the QA launch gate, and judge the result it wrote
//
// The program runs the installer's own functions against a scratch folder next to itself and a scratch registry key (HKCU\Software\ds1tr-qa-harness*). It touches no installed
// application, no real installation entry and no user data. It is compiled with the NSIS compiler electron-builder has already downloaded (no download happens here).
//
// Exit codes: 0 PASS (every check ran and passed); 1 FAIL (a check failed: a defect of the installer code); 3 INTERRUPTED (the program did not finish: it was ended from outside, for
// example by security software, or it crashed; that is NOT a pass and NOT a verdict about the installer code); 2 it could not be compiled or the compiler was not found; 4 the launch
// gate refused the start.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { productionLaunchGate } from '../../apps/desktop/scripts/qaLaunchGate.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** The number of checks the program makes. A run that reports fewer did not run all of it. */
export const HARNESS_CHECKS = 76;

/**
 * The verdict of one run, from the result file the program wrote and its exit code:
 *   PASS         the summary line is there, it counts at least `minimumChecks` checks, none failed, every check line is a PASS line, and the exit code is 0;
 *   FAIL         a check failed, or the counts do not agree (a defect of the installer code or of the test program);
 *   INTERRUPTED  there is no result file or no summary line: the program did not reach its end. Never a pass.
 */
export function judgeHarness({ exitCode, logText, minimumChecks = HARNESS_CHECKS }) {
  const lines = String(logText ?? '').split(/\r?\n/u).filter((line) => line.trim());
  const failures = lines.filter((line) => line.startsWith('FAIL '));
  const passes = lines.filter((line) => line.startsWith('PASS ')).length;
  const summary = /^SUMMARY checks (\d+) failed (\d+)$/u.exec(lines.at(-1) ?? '');
  if (!summary) return { outcome: 'INTERRUPTED', checks: passes + failures.length, failures, reason: `the program did not write its summary (exit code ${exitCode ?? 'none'}): it was ended before its last step, or could not start` };
  const checks = Number(summary[1]); const failed = Number(summary[2]);
  if (failed > 0 || failures.length > 0) return { outcome: 'FAIL', checks, failures, reason: `${Math.max(failed, failures.length)} check(s) failed` };
  if (checks !== passes) return { outcome: 'FAIL', checks, failures, reason: `the summary counts ${checks} check(s) but ${passes} passed line(s) were written` };
  if (checks < minimumChecks) return { outcome: 'FAIL', checks, failures, reason: `only ${checks} of at least ${minimumChecks} checks ran` };
  if (exitCode !== 0) return { outcome: 'FAIL', checks, failures, reason: `every check passed but the program ended with exit code ${exitCode}` };
  return { outcome: 'PASS', checks, failures, reason: null };
}

/** The NSIS compiler in electron-builder's cache (the packaging puts it there): the newest `makensis.exe` inside a `Bin` folder, or null. Nothing is downloaded. */
export function findMakensis(cacheRoot = process.env.ELECTRON_BUILDER_CACHE ?? (process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'electron-builder', 'Cache') : null)) {
  if (!cacheRoot || !existsSync(cacheRoot)) return null;
  const found = [];
  const walk = (folder, depth) => {
    let entries = [];
    try { entries = readdirSync(folder, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory() && depth < 4) walk(full, depth + 1);
      else if (entry.isFile() && entry.name.toLowerCase() === 'makensis.exe' && path.basename(folder).toLowerCase() === 'bin') found.push(full);
    }
  };
  for (const entry of readdirSync(cacheRoot, { withFileTypes: true })) if (entry.isDirectory() && entry.name.toLowerCase().startsWith('nsis')) walk(path.join(cacheRoot, entry.name), 0);
  return found.sort().at(-1) ?? null;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  if (process.platform !== 'win32') { console.error('The installer test program is a Windows program.'); process.exit(2); }
  const makensis = findMakensis();
  if (!makensis) { console.error('No NSIS compiler in electron-builder\'s cache. Package the application once (npm run package:win -w @ds1tr/desktop): the packaging downloads it.'); process.exit(2); }
  const stampNow = new Date().toISOString().replace(/[:.]/gu, '-');
  const folder = path.join(root, '.workspace', 'tmp', 'installer-harness', stampNow);
  mkdirSync(folder, { recursive: true });
  const program = path.join(folder, 'ds1tr-installer-harness.exe');
  const compile = spawnSync(makensis, ['-WX', '-INPUTCHARSET', 'UTF8', '-V2', `-DOUT=${program}`, `-DINSTALLER_NSH=${path.join(root, 'apps', 'desktop', 'build', 'installer.nsh')}`, path.join(root, 'tools', 'release', 'installer-harness', 'harness.nsi')], { encoding: 'utf8', env: { ...process.env, NSISDIR: path.dirname(path.dirname(makensis)) }, windowsHide: true });
  if (compile.status !== 0 || !existsSync(program)) { console.error(`${compile.stdout ?? ''}${compile.stderr ?? ''}\nFAIL: the installer script does not compile (warnings are errors).`); process.exit(2); }
  console.log(`compiled: ${path.relative(root, program)} (warnings are errors: none)`);
  if (!process.argv.includes('--run')) process.exit(0);

  let run;
  try {
    run = await productionLaunchGate().external({ tool: 'installer-harness', kind: 'installer-test-program', detail: 'the test program of the installer\'s clean-reinstall code, on a scratch folder and a scratch registry key' }, async () => (
      spawnSync(program, [], { cwd: folder, encoding: 'utf8', timeout: 180_000, windowsHide: true, env: { ...process.env, TEMP: os.tmpdir(), TMP: os.tmpdir() } })
    ));
  } catch (error) {
    if (error?.name === 'LaunchRefused') { console.error(String(error.message)); process.exit(4); }
    throw error;
  }
  const resultFile = path.join(folder, 'harness-result.log');
  const logText = existsSync(resultFile) ? readFileSync(resultFile, 'utf8') : null;
  const verdict = judgeHarness({ exitCode: run.status, logText });
  for (const line of verdict.failures) console.log(`  ${line}`);
  console.log(`installer test program: ${verdict.outcome}, ${verdict.checks} check(s)${verdict.reason ? `: ${verdict.reason}` : ''}`);
  console.log(`result file: ${path.relative(root, resultFile)}`);
  if (verdict.outcome === 'INTERRUPTED') {
    console.error(`The program did not finish${run.error ? ` (${run.error.code ?? run.error.message})` : ''}. This is NOT a pass. Its scratch folder (${path.relative(root, path.join(folder, 'work'))}) and the scratch registry key HKCU\\Software\\ds1tr-qa-harness may still exist; nothing else was touched. Look at the security software's log for this file before deciding what happened.`);
    process.exit(3);
  }
  process.exit(verdict.outcome === 'PASS' ? 0 : 1);
}
