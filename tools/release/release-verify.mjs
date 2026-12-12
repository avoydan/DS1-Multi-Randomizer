// Release verification: what a DS1 Multi Randomizer release contains, what is signed, and whether it is ready for the public.
//
//   node tools/release/release-verify.mjs [--unpacked <dir>] [--installer <file>] [--portable <file>] [--manifest <out.json>]
//                                          [--require-signature] [--expected-publisher <text>] [--allow-untrusted-root] [--publication] [--tag vX.Y.Z] [--json]
//
// DEVELOPMENT mode (the default): structure problems fail, an unsigned build is reported as UNSIGNED and does not fail.
// PUBLIC mode (--require-signature): every DS1TR-authored executable and artifact must carry a valid, trusted Authenticode signature with a
// timestamp whose signer matches --expected-publisher (or DS1TR_EXPECTED_PUBLISHER); anything else fails.
// --allow-untrusted-root exists to test the signing pipeline with a throwaway certificate: it accepts a signature that is cryptographically
// intact but chains to no trusted root and labels the result TEST-SIGNED, never TRUSTED SIGNED.
//
// --publication: the build is going to be PUBLISHED (unsigned or not). The update checks (docs/RELEASING.md) then become failures: the update source must be set, the
// channel must be public, latest.yml must match the installer. --require-signature implies it. --tag vX.Y.Z fails unless the tag is the packaged version.
//
// Nothing here signs, uploads or changes anything: it reads files, hashes them and asks Windows for their Authenticode state.

import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';
import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import {
  asarEntryProblem, exists, internalInstructionFiles, listFiles, parseArguments, readAsarEntry, readJson, readSignatures, readVersionInfo, repositoryRoot, sha256File, trackedFiles,
} from './release-lib.mjs';
import { checkLatestYml, findSecrets, findUpdaterTraces, isConfiguredSource, parseBuilderPublish, parseFlatYaml, sha512Base64, versionOfTag } from './update-lib.mjs';
import { FORBIDDEN_EVERYWHERE, findJsOfflineViolations } from './offline-lib.mjs';
import { pathToFileURL } from 'node:url';

const { flags, values } = parseArguments(process.argv.slice(2));
const requireSignature = flags.has('require-signature');
const allowUntrustedRoot = flags.has('allow-untrusted-root');
const publication = requireSignature || flags.has('publication');
const distribution = values.get('distribution') ?? 'github';
if (!['github', 'nexus'].includes(distribution)) throw new Error('--distribution must be github or nexus.');
const requestedTag = values.get('tag') ?? null;
const expectedPublisher = values.get('expected-publisher') ?? process.env.DS1TR_EXPECTED_PUBLISHER ?? '';
const releaseDirectory = path.join(repositoryRoot, 'apps', 'desktop', 'release');
const unpacked = path.resolve(values.get('unpacked') ?? path.join(releaseDirectory, 'win-unpacked'));
const artifactDirectory = distribution === 'nexus' ? path.dirname(unpacked) : releaseDirectory;
const policy = await readJson(path.join(repositoryRoot, 'tools', 'release', 'release-policy.json'));
const desktopPackage = await readJson(path.join(repositoryRoot, 'apps', 'desktop', 'package.json'));
const version = desktopPackage.version;

const findings = [];
const fail = (area, message) => findings.push({ level: 'FAIL', area, message });
const warn = (area, message) => findings.push({ level: 'WARN', area, message });
const note = (area, message) => findings.push({ level: 'INFO', area, message });
if (distribution === 'nexus' && publication) fail('distribution', 'Nexus staging builds must not be marked for GitHub publication.');

// ---- structure ---------------------------------------------------------------------------------------------------------------------
if (!(await exists(unpacked))) {
  console.error(`The unpacked app folder does not exist: ${unpacked}. Build first (npm run package:win -w @ds1tr/desktop).`);
  process.exit(2);
}
const files = await listFiles(unpacked);
const lower = new Map(files.map((file) => [file.toLowerCase(), file]));
const has = (relative) => lower.has(relative.toLowerCase());

for (const required of policy.requiredFiles) if (!has(required)) fail('structure', `a required file is missing: ${required}`);
for (const forbidden of policy.forbiddenBinaries) if (has(forbidden.path)) fail('structure', `${forbidden.path} must not be shipped: ${forbidden.why}`);
for (const pattern of policy.forbiddenPatterns) {
  const expression = new RegExp(pattern, 'iu');
  for (const file of files) if (expression.test(file)) fail('baggage', `a file that must not be shipped: ${file}`);
}
const known = new Set([...policy.ds1trExecutables, ...policy.thirdPartyBinaries].map((entry) => entry.path.toLowerCase()));
const binaries = files.filter((file) => /\.(exe|dll|node)$/iu.test(file));
for (const binary of binaries) if (!known.has(binary.toLowerCase()) && !policy.forbiddenBinaries.some((entry) => entry.path.toLowerCase() === binary.toLowerCase())) fail('structure', `an executable or library the policy does not know: ${binary}`);
for (const entry of policy.ds1trExecutables) if (!has(entry.path)) fail('structure', `a DS1TR executable is missing: ${entry.path}`);
note('structure', `${files.length} files, ${binaries.length} executables or libraries (${policy.ds1trExecutables.length} authored by DS1TR, ${policy.thirdPartyBinaries.length} third-party)`);

// ---- the internal instruction file (docs/DECISIONS.md, 2026-12-12) ---------------------------------------------------------------------
// AGENTS.md is not public material: Git must not track it (a tracked file is in every pushed commit and in every source archive of a tag) and no package may contain it.
const tracked = await trackedFiles(repositoryRoot);
if (tracked === null) (publication ? fail : warn)('internal-file', 'Git could not list the tracked files, so it is not known whether AGENTS.md is tracked');
else for (const file of internalInstructionFiles(tracked)) fail('internal-file', `${file} is tracked by Git: it is an internal file and must stay untracked (git rm --cached, and keep it in .gitignore)`);
for (const file of internalInstructionFiles(files)) fail('internal-file', `the package contains ${file}: the internal instruction file must not be shipped`);

// ---- artifacts ---------------------------------------------------------------------------------------------------------------------
const artifactNames = await readdir(artifactDirectory);
for (const name of internalInstructionFiles(artifactNames)) fail('internal-file', `the release folder contains ${name}: the internal instruction file must not be among the release files`);
const pick = (pattern) => artifactNames.filter((name) => new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/gu, '\\$&').replace(/\*/gu, '.*')}$`, 'u').test(name));
const installerSuffix = distribution === 'nexus' ? 'Nexus-Setup' : 'Setup';
const portableSuffix = distribution === 'nexus' ? 'Nexus-Portable' : 'Portable';
const installerName = values.get('installer') ?? pick(`DS1-Multi-Randomizer-${version}-${installerSuffix}-x64.exe`)[0];
const portableName = values.get('portable') ?? pick(`DS1-Multi-Randomizer-${version}-${portableSuffix}-x64.exe`)[0];
const artifacts = [];
for (const [kind, name] of [['installer', installerName], ['portable', portableName]]) {
  if (!name) { (kind === 'installer' ? fail : warn)('artifacts', `no ${kind} for version ${version} in ${releaseDirectory}`); continue; }
  const full = path.isAbsolute(name) ? name : path.join(artifactDirectory, name);
  if (!(await exists(full))) { fail('artifacts', `${kind} not found: ${full}`); continue; }
  const relative = path.basename(full);
  const expected = `DS1-Multi-Randomizer-${version}-${kind === 'installer' ? installerSuffix : portableSuffix}-x64.exe`;
  if (distribution === 'nexus' && relative !== expected) fail('artifacts', `Nexus ${kind} name must be ${expected}, found ${relative}`);
  artifacts.push({ kind, file: full, relative });
}

// ---- versions and metadata -------------------------------------------------------------------------------------------------------
const mainExe = path.join(unpacked, policy.ds1trExecutables[0].path);
const dataToolExe = path.join(unpacked, policy.ds1trExecutables[1].path);
const fogHostExe = path.join(unpacked, policy.ds1trExecutables[2].path);
const present = [mainExe, dataToolExe, fogHostExe, ...artifacts.map((artifact) => artifact.file)].filter((file) => files.length > 0);
const infos = await readVersionInfo(present.filter((file) => /\.exe$/iu.test(file)));
const infoOf = (file) => infos.find((entry) => entry.file === file);
const fogCsproj = await readFile(path.join(repositoryRoot, 'tools', 'fog-host', 'FogHost.csproj'), 'utf8');
const fogVersion = /<Version>([^<]+)<\/Version>/u.exec(fogCsproj)?.[1];
const randomizerVersion = (await readJson(path.join(repositoryRoot, 'engines', 'combined', 'vendor', 'package.json'))).version;
const fileVersionOf = (info) => (info?.fileVersion ?? '').split('.').slice(0, 3).join('.');
// A prerelease identity (0.42.1-qa.1, the internal diagnostic builds) is written in full into the executable's version string; a numeric one is compared by its first three parts.
if (infoOf(mainExe) && infoOf(mainExe).fileVersion !== version && fileVersionOf(infoOf(mainExe)) !== version) fail('versions', `the application executable says ${infoOf(mainExe).fileVersion}, package.json says ${version}`);
if (infoOf(fogHostExe) && fileVersionOf(infoOf(fogHostExe)) !== fogVersion) fail('versions', `FogHost.exe says ${infoOf(fogHostExe).fileVersion}, FogHost.csproj says ${fogVersion}`);
for (const [label, file] of [['application', mainExe], ['DsrDataTool', dataToolExe], ['FogHost', fogHostExe]]) {
  const info = infoOf(file);
  if (!info) continue;
  if (/GitHub, Inc\.|^$/u.test(info.company ?? '')) fail('metadata', `${label}: the company name is "${info.company ?? ''}" (it must name this project, not the toolchain)`);
  if (!info.description) fail('metadata', `${label}: no file description`);
  if (!info.copyright || !info.copyright.trim()) fail('metadata', `${label}: no copyright text`);
  if (/FromSoftware|Bandai/iu.test(`${info.company} ${info.product} ${info.copyright}`)) fail('metadata', `${label}: the metadata names the game's publisher`);
}
// The pinned world data: the commit the world-data inventory is derived from must be the commit of the FogHost pin.
const pin = await readFile(path.join(repositoryRoot, 'tools', 'fog-host', 'vendor', 'UPSTREAM_PIN.md'), 'utf8');
const pinCommit = /Pinned commit: `([0-9a-f]{40})`/u.exec(pin)?.[1];
const worldData = await readFile(path.join(repositoryRoot, 'apps', 'backend', 'src', 'adapters', 'worldData.ts'), 'utf8');
const worldDataCommit = /worldDataSourceCommit = '([0-9a-f]{40})'/u.exec(worldData)?.[1];
if (!pinCommit || pinCommit !== worldDataCommit) fail('provenance', `the Fog pin (${pinCommit}) and the world data commit (${worldDataCommit}) differ`);
const shippedPin = lower.get('resources/runtime/licenses/foghost-upstream-pin.md');
if (shippedPin && (await readFile(path.join(unpacked, shippedPin), 'utf8')).replace(/\r\n/gu, '\n') !== pin.replace(/\r\n/gu, '\n')) fail('provenance', 'the pin file shipped in the package is not the pin file of the repository');
// The channel (docs/RELEASE_TRUST.md): a public release must be a public-channel build (the internal test worlds hidden); development builds report theirs.
const buildInfoFile = path.join(unpacked, 'resources', 'runtime', 'build-info.json');
let channel = null;
let buildDistribution = 'unavailable';
let buildMode = null;
if (await exists(buildInfoFile)) {
  try {
    const info = JSON.parse(await readFile(buildInfoFile, 'utf8'));
    channel = info.channel ?? null;
    buildMode = info.mode ?? null;
    buildDistribution = info.distribution === undefined ? 'github' : info.distribution;
  } catch { channel = null; }
}
// The legacy FogHost (0.5.0, profiles v1 and v2) was removed in 1.0.0: neither its executable nor any record of it may be in a package.
if (await exists(buildInfoFile)) {
  try {
    const info = JSON.parse(await readFile(buildInfoFile, 'utf8'));
    if (Object.keys(info.versions ?? {}).some((key) => /legacy/iu.test(key))) fail('provenance', 'build-info.json still records a legacy FogHost source identity');
  } catch { fail('provenance', 'build-info.json cannot be read'); }
}
if (files.some((file) => /fog-host-legacy|foghost-legacy/iu.test(file))) fail('structure', 'the package still contains the removed legacy FogHost');
if (requireSignature && channel !== 'public') fail('channel', `a public release must be a public-channel build; build-info.json says ${channel ?? 'nothing'}`);
if (buildDistribution !== distribution) fail('distribution', `requested ${distribution} verification but build-info.json says ${buildDistribution}`);
if (distribution === 'nexus' && channel !== 'public') fail('channel', `a Nexus package must use the public channel; build-info.json says ${channel ?? 'nothing'}`);
// The packaged application has no menu bar and no telemetry: checked in the source it was built from.
const main = await readFile(path.join(repositoryRoot, 'apps', 'desktop', 'electron', 'main.ts'), 'utf8');
if (!/setApplicationMenu\(null\)|removeMenu\(\)|autoHideMenuBar/u.test(main)) fail('ui', 'the Electron menu is no longer removed in the packaged application (main.ts)');
const builderConfig = await readFile(path.join(repositoryRoot, 'apps', 'desktop', 'electron-builder.yml'), 'utf8');
if (!/requestedExecutionLevel:\s*asInvoker/u.test(builderConfig)) fail('privilege', 'electron-builder.yml no longer pins requestedExecutionLevel: asInvoker');
if (!/perMachine:\s*false/u.test(builderConfig)) fail('privilege', 'the installer is no longer per-user (nsis.perMachine: false)');
if (distribution === 'nexus') {
  const nexusConfig = await readFile(path.join(repositoryRoot, 'apps', 'desktop', 'electron-builder.nexus.yml'), 'utf8');
  if (!/^publish:\s*null\s*$/mu.test(nexusConfig)) fail('distribution', 'the Nexus builder config must clear GitHub publishing metadata');
  if (buildMode !== 'nexus-local-unsigned') fail('distribution', `Nexus build mode must be nexus-local-unsigned, build-info.json says ${buildMode ?? 'nothing'}`);
}

// ---- no application updater (docs/DECISIONS.md, 2026-12-08) -----------------------------------------------------------------------------
// The application has no built-in check for, download of or installation of updates, and it makes no request of its own for them. The GitHub release flow still publishes
// latest.yml and the blockmap with the installer, and electron-builder still writes resources/app-update.yml for it: inert metadata that nothing in the application reads.
// The Nexus package must not carry app-update.yml (it would name the GitHub release repository).
const builderPublish = parseBuilderPublish(builderConfig);
const appUpdateFile = path.join(unpacked, 'resources', 'app-update.yml');
const appUpdate = (await exists(appUpdateFile)) ? parseFlatYaml(await readFile(appUpdateFile, 'utf8')) : null;
for (const trace of findUpdaterTraces(main)) fail('updates', `the Electron main process source has an update mechanism (${trace})`);
if (distribution === 'nexus' && appUpdate) fail('updates', 'Nexus package contains resources/app-update.yml, which would advertise the GitHub release repository');
if (distribution === 'github' && appUpdate) note('updates', 'resources/app-update.yml is inert electron-builder metadata of the GitHub release flow: the application has no updater that reads it');
if (requestedTag !== null && versionOfTag(requestedTag) !== version) fail('version', `the requested tag ${requestedTag} is not v${version}: a release must carry the version that is packaged`);
if (publication && channel !== 'public') fail('channel', `a build to be published must be a public-channel build; build-info.json says ${channel ?? 'nothing'}`);
const buildInfoText = (await exists(buildInfoFile)) ? await readFile(buildInfoFile, 'utf8') : '';
try { if (buildInfoText && JSON.parse(buildInfoText).version !== version) fail('version', `build-info.json says ${JSON.parse(buildInfoText).version}, package.json says ${version}`); } catch { /* an unreadable build-info is reported by the channel check */ }

// latest.yml, the blockmap and the absence of secrets: the metadata an installed client trusts must describe THIS installer.
const updateAssets = { latest: null, blockmap: null };
const installerArtifact = artifacts.find((artifact) => artifact.kind === 'installer');
// latest.yml sits next to the installer it describes (the build folder, or a folder of downloaded release assets given with --installer).
const latestFile = path.join(installerArtifact ? path.dirname(installerArtifact.file) : releaseDirectory, 'latest.yml');
if (installerArtifact && (await exists(latestFile))) {
  const latest = parseFlatYaml(await readFile(latestFile, 'utf8'));
  const installerSha512 = await sha512Base64(installerArtifact.file);
  const blockmapPresent = await exists(`${installerArtifact.file}.blockmap`);
  for (const finding of checkLatestYml({ latest, version, installerName: installerArtifact.relative, installerSha512, installerSize: (await stat(installerArtifact.file)).size, tag: requestedTag, blockmapPresent })) findings.push(finding);
  updateAssets.latest = { version: latest.version, path: latest.path, sha512: latest.sha512, releaseDate: latest.releaseDate };
  updateAssets.blockmap = blockmapPresent ? `${installerArtifact.relative}.blockmap` : null;
} else if (distribution === 'github' && publication) {
  fail('updates', installerArtifact ? 'latest.yml was not produced next to the installer: the GitHub release metadata is incomplete' : 'no installer, so no latest.yml to check');
} else if (distribution === 'github') {
  warn('updates', 'no latest.yml next to the installer (electron-builder writes it with the installer; a development run without the publish block does not)');
} else if (await exists(latestFile)) {
  note('updates', 'Nexus package has inert electron-builder latest.yml metadata but no app-update.yml or runtime updater initialization');
} else {
  note('updates', 'Nexus package has no latest.yml update metadata');
}
// The package must not contain the updater library or an update mechanism in the main process (both distributions).
const asarFile = path.join(unpacked, 'resources', 'app.asar');
if (await exists(asarFile)) {
  const asar = createRequire(path.join(repositoryRoot, 'package.json'))('@electron/asar');
  const asarEntries = asar.listPackage(asarFile).map((entry) => entry.split('\\').join('/').replace(/^\//u, ''));
  if (asarEntries.some((entry) => /(^|\/)node_modules\/electron-updater\//u.test(entry))) fail('updates', 'app.asar contains the electron-updater library');
  for (const entry of internalInstructionFiles(asarEntries)) fail('internal-file', `app.asar contains ${entry}: the internal instruction file must not be shipped`);
  for (const trace of findUpdaterTraces(readAsarEntry(asar, asarFile, 'dist-electron/main.js').toString('utf8'))) fail('updates', `the packaged main.js has an update mechanism (${trace})`);
  // The one native dependency (Koffi, the optional Challenge Overlay; docs/CHALLENGE_OVERLAY.md): exactly the pinned bytes, the wrapper inside app.asar, the native module outside it, nothing else native.
  const koffiPin = await readJson(path.join(repositoryRoot, 'apps', 'desktop', 'scripts', 'koffi-pin.json'));
  const wrapperPin = koffiPin.files['index.js'].sha256;
  const nativePin = koffiPin.files['build/koffi/win32_x64/koffi.node'].sha256;
  const wrapperProblem = asarEntryProblem(asar, asarFile, 'dist-electron/vendor/koffi/index.cjs', wrapperPin);
  if (wrapperProblem === 'missing') fail('provenance', 'app.asar has no dist-electron/vendor/koffi/index.cjs (the Challenge Overlay could not load its native binding)');
  else if (wrapperProblem === 'mismatch') fail('provenance', 'the Koffi wrapper in app.asar does not match its pin (apps/desktop/scripts/koffi-pin.json)');
  if (asarEntries.some((entry) => /\.node$/iu.test(entry) || /(^|\/)node_modules\/koffi\//u.test(entry))) fail('provenance', 'app.asar contains a native module or a node_modules copy of Koffi (the native module belongs in resources/koffi, outside the archive)');
  const shippedNative = path.join(unpacked, 'resources', 'koffi', 'win32_x64', 'koffi.node');
  if (!(await exists(shippedNative))) fail('provenance', 'resources/koffi/win32_x64/koffi.node is missing');
  else if ((await sha256File(shippedNative)) !== nativePin) fail('provenance', 'resources/koffi/win32_x64/koffi.node does not match its pin (apps/desktop/scripts/koffi-pin.json)');
  else note('provenance', `Koffi ${koffiPin.version}: the native module and the wrapper match their pins`);
} else fail('updates', 'resources/app.asar is missing');

// ---- offline runtime (docs/SECURITY_AND_PRIVACY.md, docs/NETWORK_AUDIT.md) ----------------------------------------------------------------
// The shipped runtime makes no automatic outbound Internet connection, so the package must hold no download code, no remote data URL and no network client, and every file the
// world randomizer needs that is not derived from the player's own game must be inside the package. The same rules as apps/desktop/electron/offlineRuntime.test.mjs, applied to the build.
if (await exists(asarFile)) {
  const asar = createRequire(path.join(repositoryRoot, 'package.json'))('@electron/asar');
  const mainJs = readAsarEntry(asar, asarFile, 'dist-electron/main.js').toString('utf8');
  for (const name of findJsOfflineViolations(mainJs)) fail('offline', `the packaged main.js has an outbound-network trace (${name})`);
  if (!/spellcheck:\s*false/u.test(mainJs) || !/setSpellCheckerEnabled\(\s*false\s*\)/u.test(mainJs)) fail('offline', 'the packaged main.js does not switch the Electron spellchecker off (it would download dictionaries from the Chromium CDN)');
  // The renderer bundle is minified and may call fetch (loopback API only): only hosts and download plumbing are checked in it.
  for (const nativeEntry of asar.listPackage(asarFile).filter((name) => /^dist\/assets\/[^/]+\.js$/u.test(name.split('\\').join('/').replace(/^\//u, '')))) {
    const entry = nativeEntry.split('\\').join('/').replace(/^\//u, '');
    // asar.extractFile wants the archive's own (platform) separators, so the raw listing name is used.
    const bundle = asar.extractFile(asarFile, nativeEntry.replace(/^[\\/]/u, '')).toString('utf8');
    for (const [name, pattern] of FORBIDDEN_EVERYWHERE) if (pattern.test(bundle)) fail('offline', `the packaged renderer bundle ${entry} has an outbound-network trace (${name})`);
  }
}
const runtimeJavaScript = files.filter((relative) => /^resources\/runtime\/(apps\/backend\/dist|engines\/combined\/vendor\/src)\/.*\.(js|mjs|cjs)$/u.test(relative.split('\\').join('/')));
if (runtimeJavaScript.length < 30) fail('offline', `only ${runtimeJavaScript.length} runtime JavaScript files were found to scan; the package layout changed`);
for (const relative of runtimeJavaScript) {
  for (const name of findJsOfflineViolations(await readFile(path.join(unpacked, relative), 'utf8'))) fail('offline', `the packaged ${relative.split('\\').join('/')} has an outbound-network trace (${name})`);
}
{
  const builtWorldData = path.join(repositoryRoot, 'apps', 'backend', 'dist', 'adapters', 'worldData.js');
  const packagedWorldData = path.join(unpacked, 'resources', 'runtime', 'apps', 'backend', 'dist', 'adapters', 'worldData.js');
  if (!(await exists(builtWorldData))) fail('offline', 'apps/backend/dist is not built; build the backend before verifying a package');
  else if (!(await exists(packagedWorldData))) fail('offline', 'the packaged backend has no worldData.js');
  else {
    const built = await import(pathToFileURL(builtWorldData).href);
    if (!(await readFile(builtWorldData)).equals(await readFile(packagedWorldData))) fail('offline', 'the packaged worldData.js differs from the one built from this source tree');
    for (const [label, manifest] of [['Compact runtime (v3 to v6)', built.compactRuntimeWorldDataManifest], ['upstream V7', built.upstreamV7WorldDataManifest]]) {
      const upstream = manifest.filter((entry) => entry.origin === 'upstream');
      if (upstream.length > 0) fail('offline', `the ${label} data set needs ${upstream.length} upstream file(s) that the package cannot contain`);
      for (const entry of manifest.filter((candidate) => candidate.origin === 'bundled')) {
        const shipped = path.join(unpacked, 'resources', 'runtime', ...entry.bundledPath.split('/'));
        if (!(await exists(shipped))) { fail('offline', `the ${label} data set needs ${entry.bundledPath}, which is not in the package`); continue; }
        if (built.hashWorldDataContent(await readFile(shipped), entry.text) !== entry.sha256) fail('offline', `the packaged ${entry.bundledPath} does not match its pinned SHA-256`);
      }
    }
    if (!findings.some((finding) => finding.area === 'offline' && finding.level === 'FAIL')) note('offline', 'the packaged runtime has no outbound-network code; Compact (v3 to v6) and V7 data sets are complete from the package and the player\'s own game files; legacy v1/v2 data is not bundled and never fetched');
  }
}
const secretTargets = [appUpdateFile, buildInfoFile, latestFile, path.join(unpacked, 'resources', 'app.asar')];
for (const target of secretTargets) if (await exists(target)) {
  const hits = findSecrets((await readFile(target)).toString('latin1'));
  if (hits.length > 0) fail('secrets', `${path.basename(target)} contains something that looks like a credential (${hits.length} pattern(s)): no token or key may ever be packaged`);
}

// ---- signatures ---------------------------------------------------------------------------------------------------------------------
const toSign = [
  ...policy.ds1trExecutables.map((entry) => ({ label: entry.path, file: path.join(unpacked, entry.path) })),
  ...artifacts.map((artifact) => ({ label: artifact.relative, file: artifact.file })),
].filter((entry) => true);
const existingToSign = [];
for (const entry of toSign) if (await exists(entry.file)) existingToSign.push(entry);
const thirdParty = policy.thirdPartyBinaries.map((entry) => ({ label: entry.path, file: path.join(unpacked, entry.path), owner: entry.owner })).filter((entry) => has(entry.label));
const signatures = await readSignatures([...existingToSign.map((entry) => entry.file), ...thirdParty.map((entry) => entry.file)]);
const signatureOf = (file) => signatures.find((entry) => entry.file === file);
const trusted = (signature) => signature?.status === 'Valid';
const intact = (signature) => ['Valid', 'UnknownError', 'NotTrusted'].includes(signature?.status) && signature?.signer;
const states = new Map();
let anyUnsigned = false;
let anyTest = false;
for (const entry of existingToSign) {
  const signature = signatureOf(entry.file);
  let state;
  if (!signature || signature.status === 'NotSigned') { state = 'UNSIGNED'; anyUnsigned = true; }
  else if (trusted(signature)) state = 'TRUSTED SIGNED';
  else if (intact(signature) && allowUntrustedRoot) { state = 'TEST-SIGNED (untrusted root)'; anyTest = true; }
  else { state = `INVALID (${signature.status})`; }
  states.set(entry.label, state);
  if (requireSignature) {
    if (state !== 'TRUSTED SIGNED') fail('signature', `${entry.label}: ${state}; a public release needs a valid, trusted signature on every DS1TR executable and artifact`);
    else {
      if (expectedPublisher && !signature.signer.includes(expectedPublisher)) fail('signature', `${entry.label}: signed by "${signature.signer}", expected a subject containing "${expectedPublisher}"`);
      if (!signature.timestamp) fail('signature', `${entry.label}: signed without a trusted timestamp (the signature would stop verifying when the certificate expires)`);
    }
    if (!expectedPublisher) fail('signature', 'no expected publisher was given (--expected-publisher or DS1TR_EXPECTED_PUBLISHER): the signer cannot be checked');
  } else if (state.startsWith('INVALID')) fail('signature', `${entry.label}: ${state}`);
}
const unsignedThirdParty = thirdParty.filter((entry) => !trusted(signatureOf(entry.file))).map((entry) => entry.label);
if (unsignedThirdParty.length > 0) note('signature', `third-party binaries (Electron / Chromium) are shipped as their authors built them and are not re-signed: ${unsignedThirdParty.join(', ')}`);

// ---- report -------------------------------------------------------------------------------------------------------------------------------
const overall = [...states.values()].every((state) => state === 'TRUSTED SIGNED') && states.size > 0 ? 'TRUSTED SIGNED' : anyTest && !anyUnsigned ? 'TEST-SIGNED (untrusted root)' : anyUnsigned && [...states.values()].some((state) => state !== 'UNSIGNED') ? 'PARTLY SIGNED' : 'UNSIGNED';
const failures = findings.filter((entry) => entry.level === 'FAIL');
const missingBeforePublic = [];
if (overall !== 'TRUSTED SIGNED') missingBeforePublic.push('a trusted code-signing identity (see docs/RELEASE_TRUST.md, "What the owner has to do") and a signed build made with --release');
if (!expectedPublisher) missingBeforePublic.push('the expected publisher name (DS1TR_EXPECTED_PUBLISHER) so that the signer can be verified');
if (!installerName) missingBeforePublic.push('an installer built for this version');
const generationSource = await readFile(path.join(repositoryRoot, 'packages', 'contracts', 'src', 'generation.ts'), 'utf8');

const manifest = {
  schema: 'ds1tr-release-manifest-1',
  product: policy.product,
  version,
  generationProfile: (() => {
    const source = generationSource;
    const currentSymbol = /export const CURRENT_GENERATION_PROFILE\s*=\s*(GENERATION_PROFILE_[A-Z0-9_]+)/u.exec(source)?.[1];
    if (!currentSymbol) return 'unknown';
    return [...source.matchAll(/export const (GENERATION_PROFILE_[A-Z0-9_]+)\s*=\s*['"]([^'"]+)['"]/gu)]
      .find(([, symbol]) => symbol === currentSymbol)?.[2] ?? 'unknown';
  })(),
  mode: requireSignature ? 'public' : publication ? 'unsigned-release' : 'development',
  buildMode,
  channel,
  signatureState: overall,
  expectedPublisher: expectedPublisher || null,
  versions: { desktop: version, backend: (await readJson(path.join(repositoryRoot, 'apps', 'backend', 'package.json'))).version, contracts: (await readJson(path.join(repositoryRoot, 'packages', 'contracts', 'package.json'))).version, foghost: fogVersion, randomizer: randomizerVersion },
  fogPin: { foghostPinnedCommit: pinCommit, worldDataCommit },
  distribution,
  electron: desktopPackage.devDependencies.electron,
  updates: distribution === 'github' ? {
    provider: builderPublish?.provider ?? null, owner: builderPublish?.owner ?? null, repo: builderPublish?.repo ?? null, sourceConfigured: isConfiguredSource(builderPublish),
    networkDisabled: false, tag: requestedTag, publication, latestYml: updateAssets.latest, blockmap: updateAssets.blockmap,
    appUpdate: appUpdate ? { provider: appUpdate.provider ?? null, owner: appUpdate.owner ?? null, repo: appUpdate.repo ?? null, publisherName: appUpdate.publisherName ?? null } : null,
  } : {
    provider: null, owner: null, repo: null, sourceConfigured: false, networkDisabled: true,
    tag: null, publication: false, latestYml: null, blockmap: null, appUpdate: null,
  },
  provenance: await provenance(),
  artifacts: [],
  executables: [],
  thirdPartyBinaries: [],
};
for (const artifact of artifacts) {
  const signature = signatureOf(artifact.file);
  manifest.artifacts.push({ kind: artifact.kind, file: artifact.relative, sha256: await sha256File(artifact.file), size: (await stat(artifact.file)).size, signature: states.get(artifact.relative), signer: signature?.signer ?? null, timestamp: signature?.timestamp ?? null });
}
for (const entry of existingToSign.filter((item) => policy.ds1trExecutables.some((exe) => exe.path === item.label))) {
  const signature = signatureOf(entry.file);
  const info = infoOf(entry.file);
  manifest.executables.push({ path: entry.label, sha256: await sha256File(entry.file), size: (await stat(entry.file)).size, fileVersion: info?.fileVersion ?? null, company: info?.company ?? null, signature: states.get(entry.label), signer: signature?.signer ?? null, timestamp: signature?.timestamp ?? null });
}
for (const entry of thirdParty) manifest.thirdPartyBinaries.push({ path: entry.label, owner: entry.owner, sha256: await sha256File(entry.file), signature: trusted(signatureOf(entry.file)) ? 'signed by its author' : 'as built by its author (not re-signed)' });

if (flags.has('json')) console.log(JSON.stringify({ manifest, findings, missingBeforePublic }, null, 2));
else {
  console.log(`DS1 Multi Randomizer ${version} - release verification (${manifest.mode} mode)`);
  console.log(`Distribution: ${distribution}; channel: ${channel ?? 'unknown'}; Electron: ${desktopPackage.devDependencies.electron}`);
  console.log(`Signature state: ${overall}`);
  for (const [label, state] of states) console.log(`  ${state.padEnd(30)} ${label}`);
  for (const artifact of manifest.artifacts) console.log(`  ${artifact.kind.padEnd(10)} ${artifact.file}  ${artifact.size} bytes  sha256 ${artifact.sha256}`);
  for (const level of ['FAIL', 'WARN', 'INFO']) for (const entry of findings.filter((item) => item.level === level)) console.log(`${level.padEnd(5)} [${entry.area}] ${entry.message}`);
  if (missingBeforePublic.length > 0) { console.log('Still missing before a PUBLIC SIGNED RELEASE:'); for (const item of missingBeforePublic) console.log(`  - ${item}`); }
  console.log(failures.length === 0 ? `RESULT: OK for ${manifest.mode} mode${overall === 'TRUSTED SIGNED' ? '' : ' (not signed with a trusted identity)'}` : `RESULT: FAIL (${failures.length})`);
}
if (values.get('manifest')) await writeFile(path.resolve(values.get('manifest')), `${JSON.stringify(manifest, null, 2)}\n`);
process.exitCode = failures.length === 0 ? 0 : 1;

/** Where the build came from: the commit, whether the tree was clean, the toolchain versions. Not a reproducible-build claim. */
async function provenance() {
  const git = (args) => new Promise((resolve) => execFile('git', args, { cwd: repositoryRoot, windowsHide: true }, (error, out) => resolve(error ? null : out.trim())));
  const porcelain = await git(['status', '--porcelain']);
  return {
    gitCommit: await git(['rev-parse', 'HEAD']),
    workingTreeClean: porcelain === '' ? true : porcelain === null ? null : false,
    electron: (await readJson(path.join(repositoryRoot, 'node_modules', 'electron', 'package.json'))).version,
    electronBuilder: (await readJson(path.join(repositoryRoot, 'node_modules', 'electron-builder', 'package.json'))).version,
    node: process.version,
    verifiedAt: new Date().toISOString(),
    note: 'build provenance, not a claim of reproducible builds',
  };
}
