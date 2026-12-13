import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { coveringExclusion, describeRuntimeContext, nexusProblems, prepareRuntime, runtimeLayout, withSdkFirst } from './qa-runtime.mjs';
import { HARNESS_CHECKS, findMakensis, judgeHarness } from './installer-harness.mjs';
import { CONSENT_SWITCH, INSTALLER_OWN_FILES, inventoryProblems } from './installer-ci-test.mjs';
import { DEFAULT_USER_DATA_NAME } from '../../apps/desktop/scripts/qaLaunchGate.mjs';
import { asarEntryProblem, INTERNAL_INSTRUCTION_FILE, internalInstructionFiles, parseArguments, readAsarEntry, readSignatures, readJson, repositoryRoot, trackedFiles } from './release-lib.mjs';

// The release tooling's own guarantees (docs/RELEASE_TRUST.md): none of these builds or signs anything.

const read = (...parts) => readFile(path.join(repositoryRoot, ...parts), 'utf8');

test('the release policy is well-formed: the DS1TR executables are unique, the elevation helper is forbidden, every pattern is a valid expression', async () => {
  const policy = await readJson(path.join(repositoryRoot, 'tools', 'release', 'release-policy.json'));
  const paths = policy.ds1trExecutables.map((entry) => entry.path);
  assert.equal(new Set(paths).size, paths.length);
  assert.equal(paths.length, 3, 'the application, DsrDataTool and FogHost (the legacy FogHost was removed in 1.0.0)');
  assert.ok(!paths.some((entry) => /legacy/iu.test(entry)));
  assert.ok(policy.forbiddenBinaries.some((entry) => /elevate\.exe$/u.test(entry.path)));
  for (const pattern of policy.forbiddenPatterns) assert.doesNotThrow(() => new RegExp(pattern, 'u'));
  assert.ok(policy.forbiddenPatterns.some((pattern) => /pfx/u.test(pattern)), 'a certificate file inside a package fails the verification');
  assert.ok(policy.ds1trArtifacts.length === 2, 'installer and portable');
});

test('the release policy lists exactly the three DS1TR executables (neither the removed free-cursor helper nor the removed legacy FogHost is one of them)', async () => {
  const packager = await read('apps', 'desktop', 'scripts', 'package-win.mjs');
  const policy = await readJson(path.join(repositoryRoot, 'tools', 'release', 'release-policy.json'));
  assert.deepEqual(policy.ds1trExecutables.map((entry) => entry.path), [
    'DS1 Multi Randomizer.exe',
    'resources/runtime/engines/combined/vendor/tools/DsrDataTool/DsrDataTool.exe',
    'resources/runtime/tools/fog-host/FogHost.exe',
  ]);
  assert.doesNotMatch(packager, /fog-host-legacy|legacyFogHost/u, 'the packager no longer builds or ships the legacy FogHost');
  for (const project of ['DsrDataTool.csproj', 'tools/fog-host/FogHost.csproj']) assert.ok(packager.includes(project), project);
  assert.match(packager, /\['--self-test'\]|\['--help'\]/u);
});

test('the packager is per-user, never elevates, does not ship an elevation helper and signs only in release mode', async () => {
  const config = await read('apps', 'desktop', 'electron-builder.yml');
  assert.match(config, /requestedExecutionLevel:\s*asInvoker/u);
  assert.match(config, /perMachine:\s*false/u);
  assert.match(config, /allowElevation:\s*false/u);
  assert.match(config, /packElevateHelper:\s*false/u);
  assert.match(config, /signExecutable:\s*false/u, 'development and test builds are never signed by accident');
  assert.match(config, /signingHashAlgorithms:\s*\n\s*-\s*sha256/u, 'an array, as the electron-builder schema requires');
  const active = config.split(/\r?\n/u).filter((line) => !line.trim().startsWith('#')).join('\n');
  assert.doesNotMatch(active, /(password|CSC_|\.pfx)/iu, 'no credential material in the configuration (comments only name the variables)');
});

test('Nexus packaging is a separate unsigned local target with no inherited GitHub publish metadata', async () => {
  const packageJson = JSON.parse(await read('apps', 'desktop', 'package.json'));
  const nexusConfig = await read('apps', 'desktop', 'electron-builder.nexus.yml');
  const packager = await read('apps', 'desktop', 'scripts', 'package-win.mjs');
  const verifier = await read('tools', 'release', 'release-verify.mjs');
  assert.match(packageJson.version, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/u, 'a release version, or an internal prerelease identity such as 0.42.1-qa.1');
  assert.equal(packageJson.scripts['package:win:github'], 'node scripts/package-win.mjs --distribution=github');
  assert.equal(packageJson.scripts['package:win:nexus'], 'node scripts/package-win.mjs --distribution=nexus');
  assert.match(nexusConfig, /^extends: electron-builder\.yml$/mu);
  assert.match(nexusConfig, /^publish: null$/mu);
  assert.match(packager, /mode: distribution === 'nexus' \? 'nexus-local-unsigned'/u);
  assert.match(packager, /release\/nexus/u);
  assert.match(packager, /Nexus-Setup-x64/u);
  assert.match(verifier, /Nexus package contains resources\/app-update\.yml/u);
  assert.match(verifier, /networkDisabled: true/u);
});

const releaseVersion = JSON.parse(await read('apps', 'desktop', 'package.json')).version;
const nexusManifestPath = path.join(repositoryRoot, 'apps', 'desktop', 'release', 'nexus', `release-manifest-${releaseVersion}-nexus.json`);
const nexusManifestBuilt = await readFile(nexusManifestPath).then(() => true, () => false);
test('a built Nexus manifest records the actual current Seed Code generation profile', { skip: !nexusManifestBuilt }, async () => {
  const source = await read('packages', 'contracts', 'src', 'generation.ts');
  const currentSymbol = /export const CURRENT_GENERATION_PROFILE\s*=\s*(GENERATION_PROFILE_[A-Z0-9_]+)/u.exec(source)?.[1];
  const currentProfile = [...source.matchAll(/export const (GENERATION_PROFILE_[A-Z0-9_]+)\s*=\s*['"]([^'"]+)['"]/gu)]
    .find(([, symbol]) => symbol === currentSymbol)?.[2];
  const manifest = JSON.parse(await readFile(nexusManifestPath, 'utf8'));
  assert.ok(currentProfile, 'the source declares a known current profile');
  assert.equal(manifest.generationProfile, currentProfile);
});

test('a public release build refuses to start without signing credentials, before it builds anything', async () => {
  const environment = { ...process.env };
  for (const name of Object.keys(environment)) if (/^(CSC_|WIN_CSC_|DS1TR_SIGN_|DS1TR_ARTIFACT_SIGNING|DS1TR_EXPECTED_PUBLISHER|AZURE_)/u.test(name)) delete environment[name];
  const result = spawnSync(process.execPath, [path.join(repositoryRoot, 'apps', 'desktop', 'scripts', 'package-win.mjs'), '--release'], { env: environment, encoding: 'utf8', timeout: 60000, windowsHide: true });
  assert.notEqual(result.status, 0);
  assert.match(`${result.stderr}${result.stdout}`, /PUBLIC RELEASE refused: no signing credentials/u);
});

test('without an expected publisher a release build refuses even with credentials', async () => {
  const environment = { ...process.env, CSC_LINK: 'C:/does/not/exist.pfx' };
  delete environment.DS1TR_EXPECTED_PUBLISHER;
  const result = spawnSync(process.execPath, [path.join(repositoryRoot, 'apps', 'desktop', 'scripts', 'package-win.mjs'), '--release'], { env: environment, encoding: 'utf8', timeout: 60000, windowsHide: true });
  assert.notEqual(result.status, 0);
  assert.match(`${result.stderr}${result.stdout}`, /DS1TR_EXPECTED_PUBLISHER is not set/u);
});

test('signing material can never be committed by accident', async () => {
  const ignore = await read('.gitignore');
  for (const pattern of ['*.pfx', '*.p12', '*.pem', '*.key', '.env']) assert.ok(ignore.split(/\r?\n/u).includes(pattern), `${pattern} is ignored`);
  assert.ok(ignore.split(/\r?\n/u).includes('!/tools/release/'), 'the release tooling itself is tracked although "release/" is ignored');
});

test('arguments: flags, valued options and positionals', () => {
  const { flags, values, positional } = parseArguments(['--public', '--expected-publisher', 'ACME', '--distribution', 'nexus', 'file.exe', '--allow-untrusted-root']);
  assert.ok(flags.has('public') && flags.has('allow-untrusted-root'));
  assert.equal(values.get('expected-publisher'), 'ACME');
  assert.equal(values.get('distribution'), 'nexus');
  assert.deepEqual(positional, ['file.exe']);
});

test('the Authenticode reader reports an unsigned file as not signed (it never says signed without a signature)', { skip: process.platform !== 'win32' }, async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-release-test-'));
  try {
    const file = path.join(directory, 'unsigned.exe');
    await writeFile(file, 'MZ not a real executable');
    const [row] = await readSignatures([file]);
    assert.equal(row.file, file);
    assert.notEqual(row.status, 'Valid');
    assert.equal(row.signer, null);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

// Needs a built package: prefer the local Nexus package when present, otherwise the normal GitHub package.
const nexusUnpacked = path.join(repositoryRoot, 'apps', 'desktop', 'release', 'nexus', 'win-unpacked');
const githubUnpacked = path.join(repositoryRoot, 'apps', 'desktop', 'release', 'win-unpacked');
const isCurrentBuild = async (unpacked) => {
  try {
    const [asar, buildInfo] = await Promise.all([
      readFile(path.join(unpacked, 'resources', 'app.asar')),
      readFile(path.join(unpacked, 'resources', 'runtime', 'build-info.json'), 'utf8'),
    ]);
    // A package built before the Challenge Overlay's native module was staged (resources/koffi, apps/desktop/scripts/stage-koffi.mjs) is older than the release policy and is not "current":
    // the verifier would correctly reject it, so these checks wait for the next `package:win` instead of failing on a stale local build.
    await readFile(path.join(unpacked, 'resources', 'koffi', 'win32_x64', 'koffi.node'));
    // The same holds for a package built with an Electron before 45: its files (dxil.dll, no electron_wer.dll) are not the ones the policy lists now.
    await readFile(path.join(unpacked, 'electron_wer.dll'));
    return Boolean(asar && JSON.parse(buildInfo).version === releaseVersion);
  } catch {
    return false;
  }
};
const nexusBuilt = await isCurrentBuild(nexusUnpacked);
const githubBuilt = await isCurrentBuild(githubUnpacked);
const verifierTarget = nexusBuilt
  ? { distribution: 'nexus', unpacked: nexusUnpacked }
  : { distribution: 'github', unpacked: githubUnpacked };
const built = nexusBuilt || githubBuilt;
test('the verifier fails an unsigned build in public mode and passes it in development mode (the exit code is what the release script and the gate rely on)', { skip: !built }, () => {
  const verify = path.join(repositoryRoot, 'tools', 'release', 'release-verify.mjs');
  const args = ['--distribution', verifierTarget.distribution, '--unpacked', verifierTarget.unpacked];
  const development = spawnSync(process.execPath, [verify, ...args], { encoding: 'utf8', timeout: 120000, windowsHide: true });
  const strict = spawnSync(process.execPath, [verify, ...args, '--require-signature'], { encoding: 'utf8', timeout: 120000, windowsHide: true });
  assert.equal(development.status, 0, development.stdout);
  assert.notEqual(strict.status, 0, 'an unsigned build must never pass public mode');
  assert.match(strict.stdout, /UNSIGNED/u);
});

// ---- reading nested entries of a REAL app.asar (the first real package with Koffi failed here: "dist-electron/vendor/koffi/index.cjs was not found in this archive" although it was listed) ----
const asarLibrary = createRequire(path.join(repositoryRoot, 'package.json'))('@electron/asar');
const WRAPPER_ENTRY = 'dist-electron/vendor/koffi/index.cjs';
const WRAPPER_BYTES = Buffer.from('module.exports = { wrapper: true };\n');
const sha256Of = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** An archive made by the real library, with entries one and three directories deep. */
async function makeAsar() {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-asar-test-'));
  const app = path.join(directory, 'app');
  const { mkdir } = await import('node:fs/promises');
  await mkdir(path.join(app, 'dist-electron', 'vendor', 'koffi'), { recursive: true });
  await writeFile(path.join(app, 'dist-electron', 'main.js'), 'console.log("main");\n');
  await writeFile(path.join(app, 'dist-electron', 'vendor', 'koffi', 'index.cjs'), WRAPPER_BYTES);
  const archive = path.join(directory, 'app.asar');
  await asarLibrary.createPackage(app, archive);
  return { directory, archive };
}

test('readAsarEntry reads a nested entry of a real asar by its own name, and the exact bytes', async () => {
  const { directory, archive } = await makeAsar();
  try {
    assert.deepEqual(readAsarEntry(asarLibrary, archive, WRAPPER_ENTRY), WRAPPER_BYTES);
    assert.deepEqual(readAsarEntry(asarLibrary, archive, 'dist-electron\\vendor\\koffi\\index.cjs'), WRAPPER_BYTES, 'either separator is accepted for the wanted name');
    assert.equal(readAsarEntry(asarLibrary, archive, 'dist-electron/main.js').toString(), 'console.log("main");\n');
    assert.equal(readAsarEntry(asarLibrary, archive, 'dist-electron/vendor/koffi/missing.cjs'), null, 'an entry that is not there is null, not an exception and not another file');
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('asarEntryProblem: the right hash passes; a wrong hash and a missing entry are problems, never a pass', async () => {
  const { directory, archive } = await makeAsar();
  try {
    assert.equal(asarEntryProblem(asarLibrary, archive, WRAPPER_ENTRY, sha256Of(WRAPPER_BYTES)), null);
    assert.equal(asarEntryProblem(asarLibrary, archive, WRAPPER_ENTRY, sha256Of(Buffer.from('another file'))), 'mismatch');
    assert.equal(asarEntryProblem(asarLibrary, archive, 'dist-electron/vendor/koffi/absent.cjs', sha256Of(WRAPPER_BYTES)), 'missing');
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('the library behaviour this guards against: on Windows a forward-slash path finds a one-level entry but not a nested one', { skip: process.platform !== 'win32' }, async () => {
  const { directory, archive } = await makeAsar();
  try {
    assert.ok(asarLibrary.extractFile(archive, 'dist-electron/main.js').length > 0);
    assert.throws(() => asarLibrary.extractFile(archive, WRAPPER_ENTRY), /was not found in this archive/u, 'the old verifier call');
    assert.ok(asarLibrary.listPackage(archive).some((name) => name.replace(/\\/gu, '/').endsWith(WRAPPER_ENTRY)), 'although the entry is listed');
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('the verifier reads archive entries only through the helper (no extractFile with a forward-slash path)', async () => {
  const source = await read('tools', 'release', 'release-verify.mjs');
  assert.doesNotMatch(source, /asar\.extractFile\(asarFile, '[^']*\//u);
  assert.match(source, /asarEntryProblem\(asar, asarFile, 'dist-electron\/vendor\/koffi\/index\.cjs'/u);
});

// ---- the isolated runtime-QA environment (tools/release/qa-runtime.mjs): synthetic folders only ----
const EXCLUSIONS = ['X:\\Work\\*', 'X:\\Scratch\\app-data\\*', 'X:\\Temp\\tool\\*'];

test('a known exclusion covers its folder and everything below it, nothing else (case-insensitive, no partial names)', () => {
  assert.equal(coveringExclusion('X:\\Work\\repo\\build', EXCLUSIONS), 'X:\\Work\\*');
  assert.equal(coveringExclusion('x:\\work', EXCLUSIONS), 'X:\\Work\\*');
  assert.equal(coveringExclusion('X:\\Workshop\\a', EXCLUSIONS), null, 'a folder that only starts with the same letters is not covered');
  assert.equal(coveringExclusion('X:\\Temp\\other', EXCLUSIONS), null);
  assert.equal(coveringExclusion('X:\\Temp\\tool\\run1', EXCLUSIONS), 'X:\\Temp\\tool\\*');
  assert.equal(coveringExclusion('Y:\\QA\\artifacts', []), null);
});

test('the runtime context says what is under a known exclusion and never claims more than that', () => {
  const layout = runtimeLayout('Y:\\QA', 'abc123abc123');
  const attested = { product: 'Product', state: 'active (attested by the owner)', exclusions: EXCLUSIONS };
  const clean = describeRuntimeContext({ components: { application: layout.artifacts, temp: layout.temp }, antivirus: attested });
  assert.ok(clean.components.every((row) => !row.underKnownExclusion));
  assert.match(clean.verdict, /NO KNOWN EXCLUSION COVERS ANY RUNTIME COMPONENT/u);
  assert.match(clean.verdict, /not measured/u, 'not being excluded is not presented as scanned');
  const mixed = describeRuntimeContext({ components: { application: layout.artifacts, 'test drivers': 'X:\\Work\\repo' }, antivirus: attested });
  assert.match(mixed.verdict, /PARTLY NOT REPRESENTATIVE: under a known exclusion: test drivers/u);
  assert.match(describeRuntimeContext({ components: { application: layout.artifacts }, antivirus: { exclusions: EXCLUSIONS } }).verdict, /NOT ASSESSED/u, 'no attested product: nothing is claimed');
  assert.match(describeRuntimeContext({ components: { application: layout.artifacts }, antivirus: { product: 'Product', state: 'active' } }).verdict, /UNKNOWN COVERAGE/u);
});

test('the QA root is refused inside the repository, under a known exclusion, and for a build that is not the one of this commit', async () => {
  const config = (runtimeRoot, exclusions = []) => ({ runtimeRoot, antivirus: { product: 'Product', state: 'active', exclusions } });
  await assert.rejects(prepareRuntime({ commit: 'a'.repeat(40), version: '1.2.0', config: config(path.join(repositoryRoot, '.workspace', 'qa-root')) }), /inside the repository/u);
  await assert.rejects(prepareRuntime({ commit: 'a'.repeat(40), version: '1.2.0', config: config(path.join(os.tmpdir(), 'ds1tr-qa-root'), [`${os.tmpdir()}\\*`]) }), /under a known exclusion/u);
  await assert.rejects(prepareRuntime({ commit: 'a'.repeat(40), version: '1.2.0', config: {} }), /runtimeRoot is not configured/u);
  const release = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-release-test-'));
  try {
    await writeFile(path.join(release, 'release-manifest.json'), JSON.stringify({ provenance: { gitCommit: 'b'.repeat(40), workingTreeClean: true } }));
    await assert.rejects(prepareRuntime({ commit: 'a'.repeat(40), version: '1.2.0', config: config(path.join(os.tmpdir(), 'ds1tr-qa-root-x')), release }), /leftover of another build/u);
    await writeFile(path.join(release, 'release-manifest.json'), JSON.stringify({ provenance: { gitCommit: 'a'.repeat(40), workingTreeClean: false } }));
    await assert.rejects(prepareRuntime({ commit: 'a'.repeat(40), version: '1.2.0', config: config(path.join(os.tmpdir(), 'ds1tr-qa-root-x')), release }), /uncommitted changes/u);
  } finally { await rm(release, { recursive: true, force: true }); }
});

/** A fake release folder of `commit`, with the files stage 1 produces and (optionally) a leftover Nexus build of an older commit. */
async function fakeRelease(commit, { staleNexus = false } = {}) {
  const release = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-release-test-'));
  await mkdir(path.join(release, 'win-unpacked'));
  await writeFile(path.join(release, 'win-unpacked', 'app.txt'), 'app');
  for (const name of ['DS1-Multi-Randomizer-1.2.0-Setup-x64.exe', 'DS1-Multi-Randomizer-1.2.0-Setup-x64.exe.blockmap', 'DS1-Multi-Randomizer-1.2.0-Portable-x64.exe']) await writeFile(path.join(release, name), name);
  await writeFile(path.join(release, 'release-manifest.json'), JSON.stringify({ provenance: { gitCommit: commit, workingTreeClean: true } }));
  if (staleNexus) {
    const folder = path.join(release, 'nexus');
    await mkdir(path.join(folder, 'win-unpacked'), { recursive: true });
    await writeFile(path.join(folder, 'DS1-Multi-Randomizer-1.1.0-Nexus-Setup-x64.exe'), 'old nexus');
    await writeFile(path.join(folder, 'release-manifest-1.1.0-nexus.json'), JSON.stringify({ version: '1.1.0', distribution: 'nexus', provenance: { gitCommit: 'c'.repeat(40), workingTreeClean: true }, artifacts: [] }));
  }
  return release;
}

test('a leftover Nexus build of an older commit cannot enter the stage 1 artifact set of the QA root', async () => {
  const commit = 'a'.repeat(40);
  const release = await fakeRelease(commit, { staleNexus: true });
  const root = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-qa-root-test-'));
  try {
    const { layout, record } = await prepareRuntime({ commit, version: '1.2.0', config: { runtimeRoot: root, antivirus: {} }, release });
    assert.deepEqual((await readdir(layout.artifacts)).sort(), ['ARTIFACTS.json', 'DS1-Multi-Randomizer-1.2.0-Portable-x64.exe', 'DS1-Multi-Randomizer-1.2.0-Setup-x64.exe', 'DS1-Multi-Randomizer-1.2.0-Setup-x64.exe.blockmap', 'release-manifest.json', 'win-unpacked']);
    assert.equal(record.nexusIncluded, false);
    assert.ok(!('nexus' in record.entries), 'ARTIFACTS.json does not list a Nexus entry');
    const written = JSON.parse(await readFile(path.join(layout.artifacts, 'ARTIFACTS.json'), 'utf8'));
    assert.deepEqual(Object.keys(written.entries).sort(), Object.keys(record.entries).sort(), 'ARTIFACTS.json lists exactly what was copied');
  } finally { await rm(release, { recursive: true, force: true }); await rm(root, { recursive: true, force: true }); }
});

test('every runtime stage hands its executable to the driver explicitly, so a driver cannot fall back to the build folder of the repository', async () => {
  const text = await readFile(path.join(repositoryRoot, 'tools', 'release', 'final-qa.mjs'), 'utf8');
  assert.ok(text.includes("argv: () => ['apps/desktop/scripts/startCloseCycles.mjs', unpacked, '--cycles=3']"), 'stage 2 passes the win-unpacked of the QA copy');
  assert.ok(text.includes("argv: () => ['apps/desktop/scripts/startCloseCycles.mjs', portable(), '--cycles=2']"), 'stage 6 passes the Portable of the QA copy');
  const lines = text.split(/\r?\n/u).filter((line) => line.includes('step(') && /startCloseCycles\.mjs|packagedStorageQa\.mjs/u.test(line));
  assert.equal(lines.length, 5, 'four stage steps and the diagnostic cycle');
  for (const line of lines) assert.ok(/\$\{(unpacked|portable\(\))\}|, (unpacked|portable\(\)),/u.test(line), line.slice(0, 120));
});

test('the runner stops only the driver it started, with its own id and without a process tree, and gives it more time than its worst case', async () => {
  const text = await readFile(path.join(repositoryRoot, 'tools', 'release', 'final-qa.mjs'), 'utf8');
  const driverSteps = text.split(/\r?\n/u).filter((line) => line.includes('step(') && line.includes('inspectable: true'));
  assert.equal(driverSteps.length, 3, 'the stage 2 step, the stage 6 step and the diagnostic cycle are marked as steps whose application may be left running');
  for (const line of driverSteps) assert.match(line, /argv: \(\) =>[\s\S]*minutes: runnerMinutes\(\d\)/u, 'no shell, and a limit derived from the driver\'s own worst case');
  const limit = text.slice(text.indexOf('const limit = setTimeout'), text.indexOf("child.on('exit'"));
  const inspectable = limit.slice(limit.indexOf('if (s.inspectable)'), limit.indexOf('} else {'));
  assert.match(inspectable, /process\.kill\(child\.pid\)/u);
  assert.doesNotMatch(inspectable, /taskkill|\/T/u, 'the driver\'s tree (and whatever it left) is never touched');
  assert.match(text, /direct\s*\?\s*spawn\(process\.execPath, direct, \{[^}]*shell: false/u, 'a driver step runs without a shell: the child is the driver itself');
  assert.match(text, /kind: 'driver-timeout'/u, 'the runner opens an incident when it has to stop a driver');
  const { runnerMinutes, driverWorstCaseMs } = await import(pathToFileURL(path.join(repositoryRoot, 'apps', 'desktop', 'scripts', 'qaStartup.mjs')).href);
  assert.ok(runnerMinutes(3) * 60_000 > driverWorstCaseMs(3));
});

test('the single diagnostic cycle uses the same driver, lock and limits, runs one cycle, and never counts as stage 2', async () => {
  const text = await readFile(path.join(repositoryRoot, 'tools', 'release', 'final-qa.mjs'), 'utf8');
  const start = text.indexOf("if (command === 'diagnostic-cycle') {");
  assert.ok(start > 0);
  const block = text.slice(start, text.indexOf("if (command === 'prepare-runtime') {"));
  assert.ok(text.indexOf("command === 'run' || command === 'prepare-runtime' || command === 'diagnostic-cycle'") < start, 'the STOP lock gate comes before the cycle');
  assert.match(block, /startCloseCycles\.mjs', unpacked, '--cycles=1'/u, 'one cycle, the win-unpacked of the QA copy');
  assert.match(block, /inspectable: true/u, 'the application may be left running for inspection, exactly as in stage 2');
  assert.match(block, /Stage 1 has not passed/u);
  assert.match(block, /ARTIFACTS\.json/u, 'real artifacts of the current commit, copied and verified');
  assert.match(block, /countsAsStage2: false/u);
  assert.doesNotMatch(block, /state\.stages\[2\]|state\.stages\[stage/u, 'the record of stage 2 is never written by it');
  assert.match(text, /argv: \(\) => \['apps\/desktop\/scripts\/startCloseCycles\.mjs', unpacked, '--cycles=3'\]/u, 'stage 2 itself still needs three cycles');
});

test('final-qa refuses `run` and `prepare-runtime` while an incident is open, and the incident commands exist', async () => {
  const text = await readFile(path.join(repositoryRoot, 'tools', 'release', 'final-qa.mjs'), 'utf8');
  assert.match(text, /if \(command === 'run' \|\| command === 'prepare-runtime' \|\| command === 'diagnostic-cycle'\) \{\s*const open = await openIncidents\(incidentsFolder\);\s*if \(open\.length > 0\) \{[^}]*process\.exit\(4\)/u);
  for (const name of ['incidents', 'register-incident', 'resolve-incident']) assert.match(text, new RegExp(`command === '${name}'`, 'u'));
  assert.match(text, /ownerConfirmed: flag\('owner-confirmed'\)/u);
  assert.ok(text.indexOf("command === 'resolve-incident'") < text.indexOf("command === 'run' || command === 'prepare-runtime' || command === 'diagnostic-cycle'"), 'the commands that manage the lock are reachable while it is closed');
});

test('stage 1 purges the Nexus output of earlier builds, and stage 6 accepts a Nexus package only when it is the build of this commit', async () => {
  const text = await readFile(path.join(repositoryRoot, 'tools', 'release', 'final-qa.mjs'), 'utf8');
  assert.match(text, /const purge = [^\n]*'apps\/desktop\/release\/nexus'/u, 'the purge step removes the managed Nexus output folder');
  const commit = 'a'.repeat(40);
  const release = await fakeRelease(commit);
  try {
    assert.match((await nexusProblems({ commit, version: '1.2.0', release })).join(' '), /no Nexus package folder/u);
    const folder = path.join(release, 'nexus');
    await mkdir(folder);
    const file = 'DS1-Multi-Randomizer-1.2.0-Nexus-Setup-x64.exe';
    await writeFile(path.join(folder, file), 'nexus bytes');
    const sha256 = createHash('sha256').update('nexus bytes').digest('hex');
    const manifest = (extra = {}) => JSON.stringify({ version: '1.2.0', distribution: 'nexus', provenance: { gitCommit: commit, workingTreeClean: true }, artifacts: [{ kind: 'installer', file, sha256 }], ...extra });
    await writeFile(path.join(folder, 'release-manifest-1.2.0-nexus.json'), manifest());
    assert.deepEqual(await nexusProblems({ commit, version: '1.2.0', release }), []);
    assert.match((await nexusProblems({ commit: 'b'.repeat(40), version: '1.2.0', release })).join(' '), /not bbbbbbbbbbbb/u, 'a build of another commit is refused');
    await writeFile(path.join(folder, 'release-manifest-1.2.0-nexus.json'), manifest({ provenance: { gitCommit: commit, workingTreeClean: false } }));
    assert.match((await nexusProblems({ commit, version: '1.2.0', release })).join(' '), /uncommitted changes/u);
    await writeFile(path.join(folder, 'release-manifest-1.2.0-nexus.json'), manifest());
    await writeFile(path.join(folder, file), 'tampered');
    assert.match((await nexusProblems({ commit, version: '1.2.0', release })).join(' '), /does not match the SHA-256/u);
    await rm(path.join(folder, file));
    assert.match((await nexusProblems({ commit, version: '1.2.0', release })).join(' '), /missing/u);
    await rm(path.join(folder, 'release-manifest-1.2.0-nexus.json'));
    assert.match((await nexusProblems({ commit, version: '1.2.0', release })).join(' '), /holds no 1\.2\.0 Nexus build/u, 'an older version\'s manifest is not accepted');
  } finally { await rm(release, { recursive: true, force: true }); }
});

test('the helper environment of the engine stages names the packaged DsrDataTool as BOTH the tool and the host, exactly as the application does (a missing host made the leak test run `dotnet scan` and fail with DATA_TOOL_FAILED)', async () => {
  const qa = await readFile(path.join(repositoryRoot, 'tools', 'release', 'final-qa.mjs'), 'utf8');
  const helper = qa.split('\n').find((line) => line.startsWith('const helperEnv = '));
  assert.ok(helper, 'helperEnv exists');
  assert.match(helper, /DS1TR_DATA_TOOL_EXE: find\(unpacked, 'DsrDataTool\.exe'\)/u);
  assert.match(helper, /DS1TR_DOTNET_PATH: find\(unpacked, 'DsrDataTool\.exe'\)/u);
  // the packaged application sets both variables to the same executable (main.ts); the QA must not differ from it
  const main = await readFile(path.join(repositoryRoot, 'apps', 'desktop', 'electron', 'main.ts'), 'utf8');
  assert.match(main, /DS1TR_DOTNET_PATH: dataTool,\s+DS1TR_DATA_TOOL_EXE: dataTool/u);
});

test('the .NET test programs are RUN and counted: no summary, a failure, too few tests or a non-zero exit each fail the step; `dotnet test` is not used', async () => {
  const { PROJECTS, evaluateRun, parseSummary } = await import('./qa-dotnet-tests.mjs');
  assert.deepEqual(parseSummary('171 passed, 16 failed, 0 skipped'), { passed: 171, failed: 16, skipped: 0 });
  assert.deepEqual(parseSummary('QaTelemetry self-tests: 59 passed, 0 failed.'), { passed: 59, failed: 0, skipped: 0 });
  assert.equal(parseSummary('Build succeeded.\n    0 Warning(s)'), null);
  const floor = 14;
  assert.equal(evaluateRun({ exitCode: 0, output: '14 passed, 0 failed', minPassed: floor }).ok, true);
  assert.equal(evaluateRun({ exitCode: 0, output: 'Determining projects to restore...\nBuild succeeded.', minPassed: floor }).ok, false, 'a build that ran nothing is not a pass (what `dotnet test` did)');
  assert.equal(evaluateRun({ exitCode: 0, output: '13 passed, 1 failed', minPassed: floor }).ok, false);
  assert.equal(evaluateRun({ exitCode: 0, output: '3 passed, 0 failed', minPassed: floor }).ok, false, 'fewer tests than the floor: tests were not executed');
  assert.equal(evaluateRun({ exitCode: 1, output: '14 passed, 0 failed', minPassed: floor }).ok, false, 'a non-zero exit code fails whatever the summary says');
  assert.equal(evaluateRun({ exitCode: 0, output: '127 passed, 0 failed, 17 skipped', minPassed: 127 }).ok, true);
  // The projects really are executables: if one stops being an executable, "dotnet run" would no longer be the way to run it.
  for (const entry of Object.values(PROJECTS)) assert.match(await readFile(path.join(repositoryRoot, entry.project), 'utf8'), /<OutputType>Exe<\/OutputType>/u, entry.project);
  const qa = await readFile(path.join(repositoryRoot, 'tools', 'release', 'final-qa.mjs'), 'utf8');
  const qaCode = qa.split('\n').filter((line) => !line.trimStart().startsWith('//')).join('\n');
  assert.doesNotMatch(qaCode, /dotnet test/u);
  for (const key of Object.keys(PROJECTS)) assert.match(qa, new RegExp(`qa-dotnet-tests\\.mjs ${key}`, 'u'), key);
});

test('stage 5 runs the backend files one after the other and starts the backend tests and the golden run from NEW EMPTY state folders (a real cold start, nothing warmed)', async () => {
  const { backendTestArguments } = await import('./qa-backend-tests.mjs');
  const script = JSON.parse(await readFile(path.join(repositoryRoot, 'apps', 'backend', 'package.json'), 'utf8')).scripts.test;
  const args = backendTestArguments(script);
  assert.deepEqual(args.slice(0, 2), ['--test', '--test-concurrency=1']);
  assert.ok(args.length > 20 && args.slice(2).every((file) => /\.mjs$/u.test(file)), 'every file of the package script is run');
  assert.throws(() => backendTestArguments('node --test --test-concurrency=4 a.mjs'), /not of the form/u, 'nothing is guessed for another script shape');
  const qa = await readFile(path.join(repositoryRoot, 'tools', 'release', 'final-qa.mjs'), 'utf8');
  assert.match(qa, /qa-backend-tests\.mjs`, \{ env: helperEnv, freshState: 'backend-tests'/u);
  assert.match(qa, /goldenCompatibility\.mjs verify`, \{ env: helperEnv, freshState: 'golden'/u);
  assert.match(qa, /const freshStateFolder = /u);
  const definition = qa.split('\n').find((line) => line.startsWith('const freshStateFolder = '));
  assert.match(definition, /mkdirSync\(dir, \{ recursive: true \}\)/u);
  assert.doesNotMatch(definition, /rm|unlink|existsSync/u, 'a state folder is always new: never reused, never deleted by the runner');
});

// ---- the internal instruction file (docs/DECISIONS.md, 2026-12-12) ----

test('the internal instruction file is found in any folder, letter case and separator, and nothing else is', () => {
  assert.equal(INTERNAL_INSTRUCTION_FILE, 'AGENTS.md');
  assert.deepEqual(internalInstructionFiles(['README.md', 'AGENTS.md', 'docs/agents.md', 'resources\\runtime\\Agents.MD', '\\AGENTS.md']), ['AGENTS.md', 'docs/agents.md', 'resources\\runtime\\Agents.MD', '\\AGENTS.md']);
  assert.deepEqual(internalInstructionFiles(['MY_AGENTS.md', 'AGENTS.md.bak', 'AGENTS.markdown', 'agents/README.md', 'docs/AGENTS.md/notes.txt', 'CLAUDE.md']), [], 'only this one file name');
  assert.deepEqual(internalInstructionFiles([]), []);
});

test('Git does not track the internal instruction file and ignores it in every folder', { skip: spawnSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: repositoryRoot, windowsHide: true }).status !== 0 }, async () => {
  const tracked = await trackedFiles(repositoryRoot);
  assert.ok(Array.isArray(tracked) && tracked.length > 100, 'the tracked files are listed');
  assert.deepEqual(internalInstructionFiles(tracked), [], 'AGENTS.md is not tracked anywhere');
  assert.match(await read('.gitignore'), /^AGENTS\.md\r?$/mu, 'the rule has no leading slash, so it holds in every folder');
  for (const candidate of ['AGENTS.md', 'docs/AGENTS.md', 'apps/desktop/AGENTS.md']) {
    assert.equal(spawnSync('git', ['check-ignore', '-q', '--no-index', candidate], { cwd: repositoryRoot, windowsHide: true }).status, 0, `${candidate} is ignored`);
  }
});

test('when Git cannot answer, the tracked files are unknown (null), never an empty list', async () => {
  assert.equal(await trackedFiles(path.join(repositoryRoot, 'no-such-folder-for-the-tracked-files-test')), null);
});

test('the verifier applies the internal-file check to the tracked files, the package, the release folder and app.asar, and an unknown answer fails a publication', async () => {
  const verifier = await read('tools', 'release', 'release-verify.mjs');
  assert.match(verifier, /internalInstructionFiles\(tracked\)\) fail\('internal-file'/u);
  assert.match(verifier, /internalInstructionFiles\(files\)\) fail\('internal-file'/u);
  assert.match(verifier, /internalInstructionFiles\(artifactNames\)\) fail\('internal-file'/u);
  assert.match(verifier, /internalInstructionFiles\(asarEntries\)\) fail\('internal-file'/u);
  assert.match(verifier, /tracked === null\) \(publication \? fail : warn\)\('internal-file'/u);
  // The packager copies named folders and files into the package; none of its sources is the repository root as a whole, and it never names the file.
  assert.doesNotMatch(await read('apps', 'desktop', 'scripts', 'package-win.mjs'), /AGENTS/iu);
  assert.doesNotMatch(await read('apps', 'desktop', 'electron-builder.yml'), /AGENTS/iu);
});

test('the project\'s .NET SDK is first on the search path of a QA step WHATEVER THE SHELL: one entry whatever the spelling of the caller\'s variable, and the caller\'s value never replaces it', () => {
  const sdk = 'C:\\repo\\.workspace\\sdk';
  const windows = { caseInsensitive: true, delimiter: ';' };
  // started from PowerShell (the variable is spelled Path), from Git Bash (PATH), and with both spellings in one object (what a merge of two environments can produce)
  for (const caller of [{ Path: 'C:\\a;C:\\b' }, { PATH: 'C:\\a;C:\\b' }, { path: 'C:\\a;C:\\b' }]) {
    const env = withSdkFirst({ KEEP: '1', ...caller, DOTNET_ROOT: 'C:\\other-sdk' }, sdk, windows);
    assert.deepEqual(Object.keys(env).filter((key) => key.toLowerCase() === 'path'), ['Path'], 'exactly one search path variable reaches the child');
    assert.equal(env.Path, `${sdk};C:\\a;C:\\b`);
    assert.equal(env.DOTNET_ROOT, sdk);
    assert.equal(env.KEEP, '1');
  }
  const both = withSdkFirst({ PATH: 'C:\\from-bash', Path: 'C:\\from-powershell', dotnet_root: 'x' }, sdk, windows);
  assert.deepEqual(Object.keys(both).sort(), ['DOTNET_ROOT', 'Path']);
  assert.equal(both.Path, `${sdk};C:\\from-bash;C:\\from-powershell`);
  assert.equal(withSdkFirst({}, sdk, windows).Path, sdk, 'no search path at all: the SDK alone');
  // where names are case-sensitive only PATH is the search path
  const posix = withSdkFirst({ PATH: '/usr/bin', Path: 'unrelated' }, '/sdk', { caseInsensitive: false, delimiter: ':' });
  assert.equal(posix.PATH, '/sdk:/usr/bin');
  assert.equal(posix.Path, 'unrelated');
});

test('the QA runner: the SDK path is set after the caller\'s environment is merged, no stage is begun while the launch gate refuses a start, and a start made outside the tools can be declared', async () => {
  const runner = await readFile(path.join(repositoryRoot, 'tools', 'release', 'final-qa.mjs'), 'utf8');
  assert.match(runner, /const env = existsSync\(path\.join\(sdk, 'dotnet\.exe'\)\) \? withSdkFirst\(merged, sdk\) : merged;/u);
  assert.doesNotMatch(runner, /\$\{process\.env\.PATH\}/u, 'the runner builds no search path from one spelling of the variable');
  const gateCheck = runner.indexOf('const gateNow = await productionLaunchGate().status();');
  assert.ok(gateCheck > 0 && gateCheck < runner.indexOf("const record = { status: 'FAIL', startedAt:"), 'the gate is asked before the stage is recorded as begun');
  assert.match(runner.slice(gateCheck, gateCheck + 600), /if \(gateNow\.refusals\.length > 0\) \{[\s\S]*?process\.exit\(4\);/u);
  assert.match(runner, /if \(command === 'record-external'\) \{[\s\S]*?productionLaunchGate\(\)\.recordExternal\(/u);
});

// ---- the installer: the clean reinstall when the previous version's uninstaller cannot be started (apps/desktop/build/installer.nsh) ----

test('the installer script: the template\'s hooks are defined, consent is asked with "No" as the default, no uninstaller is ever started by it, and nothing is deleted recursively before the link scan', async () => {
  const script = await readFile(path.join(repositoryRoot, 'apps', 'desktop', 'build', 'installer.nsh'), 'utf8');
  const code = script.split(/\r?\n/u).filter((line) => !line.trimStart().startsWith(';')).join('\n');
  for (const macro of ['customHeader', 'customUnInstallCheck', 'customUnInstallCheckCurrentUser', 'customInstall']) assert.match(code, new RegExp(`^!macro ${macro}$`, 'mu'), `the template hook ${macro}`);
  // electron-builder includes build/installer.nsh by itself; the configuration names no other script and no other resources folder
  const config = await readFile(path.join(repositoryRoot, 'apps', 'desktop', 'electron-builder.yml'), 'utf8');
  assert.doesNotMatch(config, /^\s*(include|script|buildResources):/mu);
  // consent: one question, the default button is "No", and a silent run never answers "Yes" by itself
  assert.equal((code.match(/MB_YESNO/gu) ?? []).length, 1);
  assert.match(code, /MessageBox MB_YESNO\|MB_ICONEXCLAMATION\|MB_DEFBUTTON2 "\$ds1trT2" IDYES ds1tr_agreed/u);
  assert.doesNotMatch(code, /\/SD IDYES/u);
  assert.match(code, /\$\{If\} \$\{Silent\}\s+\$\{GetParameters\} \$ds1trA\s+Call ds1trConsentGiven\s+\$\{If\} \$ds1trR != "1"\s+StrCpy \$ds1trR "refused:silent"\s+Call ds1trStop/u, 'a silent installation without the consent switch stops');
  assert.match(script, new RegExp(`!define DS1TR_CONSENT_SWITCH "${CONSENT_SWITCH}"`, 'u'));
  // it starts no uninstaller and no other program but the system's own reg.exe
  assert.doesNotMatch(code, /\bExecWait\b|\bExecShell\b|\bExecShellWait\b|^\s*Exec\s/mu);
  const started = [...code.matchAll(/nsExec::Exec\s+'([^']*)'/gu)].map((found) => found[1].split(' ')[0]);
  assert.deepEqual([...new Set(started)], ['"$SYSDIR\\reg.exe"']);
  // every recursive delete comes right after the scan for links, and only when the scan found none
  const deletes = [...code.matchAll(/Call ds1trTreeHasLink\s+Pop \$ds1trT1\s+\$\{If\} \$ds1trT1 == "0"\s+RMDir \/r "(\$[A-Za-z0-9]+)"/gu)].map((found) => found[1]);
  assert.deepEqual(deletes, ['$ds1trRollbackDir', '$INSTDIR']);
  assert.equal((code.match(/RMDir \/r/gu) ?? []).length, 2, 'no other recursive delete');
  assert.doesNotMatch(code, /\bDelete\b(?!RegKey)[^\n]*\$APPDATA/u, 'the user data is never deleted');
  // an existing rollback folder is refused before anything is renamed
  assert.ok(code.indexOf('StrCpy $ds1trR "refused:earlier-run-unfinished"') < code.indexOf('Rename "$ds1trOldDir" "$ds1trRollbackDir"'));
  // the user data folder the installer protects is the application's own
  assert.match(script, new RegExp(`!define DS1TR_USER_DATA_FOLDER_NAME "${DEFAULT_USER_DATA_NAME}"`, 'u'));
  // the exit codes: 2 with nothing changed or the previous state restored, 3 when the state is inconsistent; never a success after a failed check
  assert.match(code, /StrCpy \$ds1trR "inconsistent:[a-z-]+"/u);
  assert.match(code, /could NOT be restored[^\n]*\n\s+MessageBox[^\n]*\n\s+SetErrorLevel 3\s+Quit/u);
});

test('the installer test program: PASS only when every check ran and passed; a run that did not reach its end is INTERRUPTED, never a pass and never a verdict about the installer', () => {
  const log = (checks, failed, lines = Array.from({ length: checks - failed }, (_, index) => `PASS check ${index}`)) => [...lines, ...Array.from({ length: failed }, (_, index) => `FAIL check x${index}: got [a], expected [b]`), `SUMMARY checks ${checks} failed ${failed}`].join('\r\n') + '\r\n';
  assert.ok(HARNESS_CHECKS >= 70);
  assert.deepEqual(judgeHarness({ exitCode: 0, logText: log(HARNESS_CHECKS, 0) }), { outcome: 'PASS', checks: HARNESS_CHECKS, failures: [], reason: null });
  assert.equal(judgeHarness({ exitCode: 1, logText: log(HARNESS_CHECKS, 2) }).outcome, 'FAIL');
  assert.equal(judgeHarness({ exitCode: 0, logText: log(HARNESS_CHECKS, 1) }).outcome, 'FAIL', 'a failed check is a failure whatever the exit code');
  assert.equal(judgeHarness({ exitCode: 0, logText: log(HARNESS_CHECKS - 1, 0) }).outcome, 'FAIL', 'fewer checks than the program has');
  assert.equal(judgeHarness({ exitCode: 0, logText: log(HARNESS_CHECKS, 0, ['PASS only one']) }).outcome, 'FAIL', 'the summary and the lines do not agree');
  assert.equal(judgeHarness({ exitCode: 5, logText: log(HARNESS_CHECKS, 0) }).outcome, 'FAIL');
  for (const cut of [null, '', 'PASS a\r\nPASS b\r\n', 'PASS a\r\nSUMMARY checks 1']) {
    const verdict = judgeHarness({ exitCode: cut === null ? null : 0, logText: cut });
    assert.equal(verdict.outcome, 'INTERRUPTED', JSON.stringify(cut));
    assert.match(verdict.reason, /did not write its summary/u);
  }
  assert.equal(findMakensis(path.join(os.tmpdir(), 'ds1tr-no-such-cache')), null, 'no compiler is found where there is none, and none is downloaded');
});

test('the installation test of the CI machine: it refuses to run on a person\'s computer, and its inventory accepts exactly the build plus the installer\'s own files', async () => {
  const script = path.join(repositoryRoot, 'tools', 'release', 'installer-ci-test.mjs');
  const refused = spawnSync(process.execPath, [script], { encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: '' } });
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /REFUSED/u);
  const source = await readFile(script, 'utf8');
  assert.match(source, /process\.env\.GITHUB_ACTIONS !== 'true'/u);
  assert.doesNotMatch(source, /process\.argv\.includes|--force|--allow/u, 'no switch lets it run elsewhere');
  const own = INSTALLER_OWN_FILES('DS1 Multi Randomizer');
  const build = { 'app.exe': { bytes: 3, sha256: 'a' }, 'resources/app.asar': { bytes: 9, sha256: 'b' } };
  const installed = { ...build, 'uninstall ds1 multi randomizer.exe': { bytes: 1, sha256: 'u' }, 'uninstallericon.ico': { bytes: 1, sha256: 'i' } };
  assert.deepEqual(inventoryProblems(build, installed, own), []);
  assert.deepEqual(inventoryProblems(build, { ...installed, 'dxil.dll': { bytes: 1, sha256: 'x' } }, own), ['not a file of this version: dxil.dll'], 'a file left from an older version is a problem');
  assert.deepEqual(inventoryProblems(build, { ...installed, 'app.exe': { bytes: 3, sha256: 'other' } }, own), ['different bytes: app.exe']);
  const { 'resources/app.asar': _gone, ...partial } = installed;
  assert.deepEqual(inventoryProblems(build, partial, own), ['missing: resources/app.asar']);
  assert.deepEqual(inventoryProblems(build, build, own), ['missing: uninstall ds1 multi randomizer.exe']);
  const workflow = await readFile(path.join(repositoryRoot, '.github', 'workflows', 'release.yml'), 'utf8');
  const order = ['run: node apps/desktop/scripts/dpapiGated.mjs', 'run: npm run package:win:github', 'run: node tools/release/installer-harness.mjs --run', 'run: node tools/release/installer-ci-test.mjs', 'name: Keep the files as a workflow artifact'].map((text) => workflow.indexOf(text));
  assert.ok(order.every((at, index) => at > 0 && (index === 0 || at > order[index - 1])), 'the installer is tested after it is built and before anything is kept, attested or drafted');
});
