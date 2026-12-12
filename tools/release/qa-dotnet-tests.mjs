// The .NET test programs of stage 5 (docs/RELEASE_GATE.md). They are EXECUTABLE projects (OutputType Exe): `dotnet test` on them only restores and reports success without running a single
// test, so they are RUN (`dotnet run -c Release`) and their own summary line is read. The stage fails on a non-zero exit code, on any failed test, on a missing summary (nothing was
// executed) and on fewer passed tests than the floor below (the number of tests the project had when the gate was fixed; it may only be raised).
//
// Usage: node tools/release/qa-dotnet-tests.mjs <dsrdatatool|foghost|qa-telemetry>
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const PROJECTS = {
  dsrdatatool: { project: 'engines/combined/tests/DsrDataTool.Tests/DsrDataTool.Tests.csproj', minPassed: 14, prebuild: [] },
  // FogHost.Tests runs the packaged-style host built in Release; the data tests of the retired legacy data root (DS1TR_FOG_DATA_ROOT) stay skipped, as they did in 1.0.0 (docs/GENERATION_COMPATIBILITY.md).
  foghost: { project: 'tools/fog-host/tests/FogHost.Tests.csproj', minPassed: 127, prebuild: [['build', 'tools/fog-host/FogHost.csproj', '-c', 'Release']] },
  'qa-telemetry': { project: 'tools/qa-telemetry/tests/QaTelemetry.SelfTest.csproj', minPassed: 59, prebuild: [] },
};

/** Reads "N passed, M failed[, K skipped]" from the program's output (the last such line). */
export function parseSummary(output) {
  const matches = [...String(output).matchAll(/(\d+) passed, (\d+) failed(?:, (\d+) skipped)?/gu)];
  const last = matches.at(-1);
  return last ? { passed: Number(last[1]), failed: Number(last[2]), skipped: last[3] === undefined ? 0 : Number(last[3]) } : null;
}

/** The verdict of one run: { ok, reason }. Never "ok" without an executed summary. */
export function evaluateRun({ exitCode, output, minPassed }) {
  const summary = parseSummary(output);
  if (summary === null) return { ok: false, reason: 'no test summary in the output: no test was executed', summary };
  if (summary.failed > 0) return { ok: false, reason: `${summary.failed} test(s) failed`, summary };
  if (summary.passed < minPassed) return { ok: false, reason: `only ${summary.passed} tests passed, at least ${minPassed} are expected: tests were not executed`, summary };
  if (exitCode !== 0) return { ok: false, reason: `the program exited with code ${exitCode}`, summary };
  return { ok: true, reason: `${summary.passed} passed, ${summary.failed} failed, ${summary.skipped} skipped (at least ${minPassed} expected)`, summary };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const entry = PROJECTS[process.argv[2]];
  if (!entry) { console.error(`usage: qa-dotnet-tests.mjs <${Object.keys(PROJECTS).join('|')}>`); process.exit(2); }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  const env = { ...process.env };
  // The FogHost tests that read the game need a clean copy (read only) and the packaged host.
  if (process.argv[2] === 'foghost') { env.DS1TR_PRISTINE_DSR_ROOT ??= env.DS1TR_GOLDEN_GAME_SOURCE; env.DS1TR_TEST_GAME_ROOT ??= env.DS1TR_GOLDEN_GAME_SOURCE; delete env.DS1TR_FOG_DATA_ROOT; }
  for (const args of entry.prebuild) {
    const built = spawnSync('dotnet', args, { cwd: root, env, encoding: 'utf8', shell: true });
    process.stdout.write(`${built.stdout}${built.stderr}`);
    if (built.status !== 0) { console.error(`RESULT: FAIL  the build "dotnet ${args.join(' ')}" failed (exit ${built.status})`); process.exit(1); }
  }
  const run = spawnSync('dotnet', ['run', '-c', 'Release', '--project', entry.project], { cwd: root, env, encoding: 'utf8', shell: true, maxBuffer: 64 * 1024 * 1024 });
  const output = `${run.stdout ?? ''}${run.stderr ?? ''}`;
  process.stdout.write(output);
  const verdict = evaluateRun({ exitCode: run.status, output, minPassed: entry.minPassed });
  console.log(`RESULT: ${verdict.ok ? 'PASS' : 'FAIL'}  ${process.argv[2]}: ${verdict.reason}`);
  process.exit(verdict.ok ? 0 : 1);
}
