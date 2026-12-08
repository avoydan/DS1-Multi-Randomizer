import { execFileSync, spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, rm, writeFile, access, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Modes (docs/RELEASE_TRUST.md):
//   npm run package:win -w @ds1tr/desktop                 development / test build: the installer and the portable build, NOT signed
//   npm run package:win -w @ds1tr/desktop -- --release    PUBLIC release: signing is mandatory and the credentials come from the environment
//                                                          (CSC_LINK + CSC_KEY_PASSWORD, or DS1TR_SIGN_CERT_SHA1 / DS1TR_SIGN_CERT_SUBJECT for a certificate in the
//                                                          Windows store such as a hardware token, or DS1TR_ARTIFACT_SIGNING=1 with the Azure variables); without
//                                                          them the build stops before it starts. Nothing is ever read from the repository.
//   npm run package:win -w @ds1tr/desktop -- --channel=public --unsigned-release
//                                                          an UNSIGNED build meant to be published (docs/AUTO_UPDATE.md): public channel, the update source must be set, and the
//                                                          release verification runs with --publication. It is never reported as signed; the owner decides whether to publish it.
const releaseMode = process.argv.includes('--release');
const unsignedRelease = process.argv.includes('--unsigned-release');
const distributionFlag = process.argv.find((argument) => argument.startsWith('--distribution='))?.slice('--distribution='.length);
if (distributionFlag !== undefined && distributionFlag !== 'github' && distributionFlag !== 'nexus') throw new Error('--distribution must be github or nexus.');
const distribution = distributionFlag ?? 'github';
// The CHANNEL decides what internal tools the interface shows and which GitHub releases the updater can inspect (docs/AUTO_UPDATE.md): `public` hides internal test worlds and ignores prereleases; `internal` shows them and opts into prerelease checks for QA. It is independent of signing: a --release build is always
// public; unsigned publication builds must also pass --channel=public. The channel never reaches a world.
const channelFlag = process.argv.find((argument) => argument.startsWith('--channel='))?.slice('--channel='.length);
if (channelFlag !== undefined && channelFlag !== 'public' && channelFlag !== 'internal') throw new Error('--channel must be public or internal.');
if (releaseMode && channelFlag === 'internal') throw new Error('A --release build is a public build: it cannot use the internal channel.');
if (unsignedRelease && releaseMode) throw new Error('--unsigned-release and --release exclude each other: --release signs, --unsigned-release is the honest name of a public build without a signature.');
if (unsignedRelease && channelFlag !== 'public') throw new Error('--unsigned-release is a public build: pass --channel=public.');
if (distribution === 'nexus' && (releaseMode || unsignedRelease)) throw new Error('Nexus packages are local unsigned staging artifacts and cannot use GitHub publication modes.');
if (distribution === 'nexus' && channelFlag !== undefined && channelFlag !== 'public') throw new Error('Nexus distribution currently supports only --channel=public.');
const channel = distribution === 'nexus' ? 'public' : releaseMode ? 'public' : (channelFlag ?? 'internal');
const configuredNexusPageUrl = distribution === 'nexus' ? process.env.DS1TR_NEXUS_PAGE_URL?.trim() || null : null;
let nexusPageUrl = null;
if (configuredNexusPageUrl) {
  let parsedNexusUrl;
  try { parsedNexusUrl = new URL(configuredNexusPageUrl); } catch { throw new Error('DS1TR_NEXUS_PAGE_URL must be a canonical Nexus Mods DSR page URL.'); }
  if (parsedNexusUrl.protocol !== 'https:' || parsedNexusUrl.origin !== 'https://www.nexusmods.com' || parsedNexusUrl.username || parsedNexusUrl.password || parsedNexusUrl.search || parsedNexusUrl.hash || !/^\/darksoulsremastered\/mods\/\d+\/?$/u.test(parsedNexusUrl.pathname)) {
    throw new Error('DS1TR_NEXUS_PAGE_URL must be an official https://www.nexusmods.com/darksoulsremastered/mods/<id> URL without query or fragment.');
  }
  nexusPageUrl = parsedNexusUrl.href;
}
const appVersion = JSON.parse(await readFile(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8')).version;
const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = path.resolve(desktop, '../..');
const runtime = path.join(desktop, 'release', 'runtime');
const npmCli = process.env.npm_execpath ?? path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
// The project-owned .NET SDK (docs/WORKSPACE.md): `.workspace/sdk` inside the repository, git-ignored. DS1TR_DOTNET_SDK overrides; otherwise `dotnet` from PATH.
const localSdk = path.join(root, '.workspace', 'sdk', 'dotnet.exe');
const dotnet = process.env.DS1TR_DOTNET_SDK ?? (await access(localSdk).then(() => localSdk, () => 'dotnet'));
const run = (command, args, cwd = root, env = process.env) => new Promise((resolve, reject) => {
  const child = spawn(command, args, { cwd, env, stdio: 'inherit', shell: false, windowsHide: true });
  child.on('error', reject);
  child.on('exit', (code) => code === 0 ? resolve() : reject(new Error(`${command} exited with ${code}`)));
});
const copy = async (source, destination) => {
  await mkdir(path.dirname(destination), { recursive: true });
  await cp(source, destination, { recursive: true });
};

if (process.platform !== 'win32') throw new Error('Windows packaging must run on Windows.');
if (releaseMode) {
  const certificate = process.env.CSC_LINK || process.env.WIN_CSC_LINK;
  const artifactSigning = process.env.DS1TR_ARTIFACT_SIGNING === '1' && process.env.AZURE_TENANT_ID && process.env.AZURE_CLIENT_ID && process.env.AZURE_CLIENT_SECRET
    && process.env.DS1TR_ARTIFACT_SIGNING_ENDPOINT && process.env.DS1TR_ARTIFACT_SIGNING_ACCOUNT && process.env.DS1TR_ARTIFACT_SIGNING_PROFILE;
  const storeCertificate = process.env.DS1TR_SIGN_CERT_SHA1 || process.env.DS1TR_SIGN_CERT_SUBJECT;
  if (!certificate && !storeCertificate && !artifactSigning) {
    throw new Error('PUBLIC RELEASE refused: no signing credentials in the environment. Set CSC_LINK (and CSC_KEY_PASSWORD) for a code-signing certificate file, DS1TR_SIGN_CERT_SHA1 or DS1TR_SIGN_CERT_SUBJECT for a certificate in the Windows certificate store (a hardware token), or DS1TR_ARTIFACT_SIGNING=1 with the Azure Artifact Signing variables (docs/RELEASE_TRUST.md). A public release is never built unsigned.');
  }
  if (!process.env.DS1TR_EXPECTED_PUBLISHER) {
    throw new Error('PUBLIC RELEASE refused: DS1TR_EXPECTED_PUBLISHER is not set (the text the certificate subject must contain), so the signer could not be verified after the build.');
  }
}
await rm(runtime, { recursive: true, force: true });
await mkdir(runtime, { recursive: true });
const buildAppData = path.join(desktop, 'release', 'build-appdata');
await mkdir(buildAppData, { recursive: true });
const workspaceNuget = path.join(root, '.workspace', 'nuget');
const dotnetEnv = { ...process.env, APPDATA: buildAppData, ...(dotnet === localSdk ? { NUGET_PACKAGES: process.env.NUGET_PACKAGES ?? workspaceNuget, DOTNET_CLI_HOME: process.env.DOTNET_CLI_HOME ?? path.join(root, '.workspace', 'tooling', 'dotnet-cli-home') } : {}) };
const nugetConfig = path.join(desktop, 'release', 'NuGet.Config');
await writeFile(nugetConfig, '<configuration><packageSources><clear /><add key="nuget.org" value="https://api.nuget.org/v3/index.json" /></packageSources></configuration>');
await run(process.execPath, [npmCli, 'run', 'build', '-w', '@ds1tr/contracts']);
await run(process.execPath, [npmCli, 'run', 'build', '-w', '@ds1tr/backend']);
await rm(path.join(desktop, 'dist-electron'), { recursive: true, force: true });
await run(process.execPath, [npmCli, 'run', 'build', '-w', '@ds1tr/desktop']);
// The helpers are published self-contained for win-x64, so a computer without any .NET installation can run them.
// Nothing at run time uses the dotnet CLI, PATH or a global runtime. Single file, NOT compressed: a compressed single-file bundle is one
// 34 MB block of 7.8 bits-per-byte data, the profile antivirus heuristics associate with packed executables, and it is decompressed at every start (DsrDataTool started in 1,054 ms against 373 ms, FogHost in 315 ms against 384 ms). The uncompressed bundle (6.7 bits per byte, like the Electron executable itself) is 32 MB larger on disk and signs the same
// (docs/RELEASE_TRUST.md, "Helper packaging experiment"; tools/release/helper-format-experiment.mjs reproduces the numbers).
const publishArgs = ['-c', 'Release', '-r', 'win-x64', '--self-contained', 'true', '--no-restore',
  '-p:PublishSingleFile=true', '-p:DebugType=None', '-p:DebugSymbols=false'];
const dataTool = path.join(runtime, 'engines', 'combined', 'vendor', 'tools', 'DsrDataTool');
const fogHost = path.join(runtime, 'tools', 'fog-host');
const legacyFogHost = path.join(runtime, 'tools', 'fog-host-legacy');
for (const [project, output, probe] of [
  ['engines/combined/vendor/tools/DsrDataTool/DsrDataTool.csproj', dataTool, ['--help']],
  ['tools/fog-host/FogHost.csproj', fogHost, []],
]) {
  await run(dotnet, ['restore', project, '-r', 'win-x64', '--configfile', nugetConfig, '--ignore-failed-sources'], root, dotnetEnv);
  await run(dotnet, ['publish', project, ...publishArgs, '-o', output], root, dotnetEnv);
  // Smoke test with every .NET location hidden: the helper must start from its own bundled runtime.
  const hidden = { SystemRoot: process.env.SystemRoot, PATH: path.join(process.env.SystemRoot ?? 'C:\Windows', 'System32'), DOTNET_MULTILEVEL_LOOKUP: '0' };
  const exe = path.join(output, path.basename(project, '.csproj') + '.exe');
  await new Promise((resolve, reject) => {
    const child = spawn(exe, probe, { env: hidden, stdio: 'ignore', windowsHide: true });
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 || code === 2 ? resolve() : reject(new Error(`${exe} did not start on its own (exit ${code}).`))));
  });
}
const legacyFogHostPin = JSON.parse(await readFile(path.join(root, 'tools', 'fog-host-legacy', 'source-pin.json'), 'utf8'));
const legacyFogHostTree = execFileSync('git', ['rev-parse', `${legacyFogHostPin.commit}:${legacyFogHostPin.subtree}`], { cwd: root, windowsHide: true }).toString().trim();
if (legacyFogHostTree !== legacyFogHostPin.tree) throw new Error(`Legacy FogHost source tree changed: expected ${legacyFogHostPin.tree}, got ${legacyFogHostTree}.`);
const legacyBuildRoot = await mkdtemp(path.join(tmpdir(), 'ds1tr-foghost-legacy-build-'));
try {
  const archivePath = path.join(legacyBuildRoot, 'source.tar');
  const archive = execFileSync('git', ['archive', '--format=tar', legacyFogHostPin.commit, legacyFogHostPin.subtree], {
    cwd: root, windowsHide: true, maxBuffer: 128 * 1024 * 1024,
  });
  await writeFile(archivePath, archive);
  const sourceRoot = path.join(legacyBuildRoot, 'source');
  await mkdir(sourceRoot, { recursive: true });
  const tarExe = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
  await run(tarExe, ['-xf', archivePath, '-C', sourceRoot], root);
  const legacyFogHostProject = path.join(sourceRoot, legacyFogHostPin.subtree, 'FogHost.csproj');
  const historicalProject = await readFile(legacyFogHostProject, 'utf8');
  const historicalProgram = await readFile(path.join(sourceRoot, legacyFogHostPin.subtree, 'src', 'Program.cs'), 'utf8');
  if (!historicalProject.includes(`<Version>${legacyFogHostPin.version}</Version>`)
    || !historicalProgram.includes(`HostVersion = "${legacyFogHostPin.version}"`)) {
    throw new Error(`Pinned legacy FogHost source does not declare version ${legacyFogHostPin.version}.`);
  }
  await run(dotnet, ['restore', legacyFogHostProject, '-r', 'win-x64', '--configfile', nugetConfig, '--ignore-failed-sources'], root, dotnetEnv);
  await run(dotnet, ['publish', legacyFogHostProject, ...publishArgs, '-o', legacyFogHost], root, dotnetEnv);
  const legacyExe = path.join(legacyFogHost, 'FogHost.exe');
  const hidden = { SystemRoot: process.env.SystemRoot, PATH: path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32'), DOTNET_MULTILEVEL_LOOKUP: '0' };
  await new Promise((resolve, reject) => {
    const child = spawn(legacyExe, ['generate'], { env: hidden, stdio: 'ignore', windowsHide: true });
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 || code === 2 ? resolve() : reject(new Error(`${legacyExe} did not start on its own (exit ${code}).`))));
  });
} finally {
  const tempRoot = path.resolve(legacyBuildRoot).toLowerCase();
  const allowedRoot = `${path.resolve(tmpdir()).toLowerCase()}${path.sep.toLowerCase()}`;
  if (!tempRoot.startsWith(allowedRoot)) throw new Error(`Refusing to remove unexpected legacy build directory ${legacyBuildRoot}.`);
  await rm(legacyBuildRoot, { recursive: true, force: true });
}
await copy(path.join(root, 'apps/backend/dist'), path.join(runtime, 'apps/backend/dist'));
// The backend imports @ds1tr/contracts at run time; the packaged runtime has no workspace node_modules, so it is staged where Node resolves it.
await copy(path.join(root, 'packages/contracts/dist'), path.join(runtime, 'node_modules/@ds1tr/contracts/dist'));
await copy(path.join(root, 'packages/contracts/package.json'), path.join(runtime, 'node_modules/@ds1tr/contracts/package.json'));
await copy(path.join(root, 'engines/combined/vendor/src'), path.join(runtime, 'engines/combined/vendor/src'));
// Generation profile ds1tr-gen-v7 reads FogMod's own annotation file, shipped unmodified (Apache-2.0; tools/fog-host/upstream/PROVENANCE.md records why it may be) so that V7 works offline in every distribution.
await copy(path.join(root, 'tools/fog-host/upstream'), path.join(fogHost, 'upstream'));
await copy(path.join(root, 'engines/combined/vendor/package.json'), path.join(runtime, 'engines/combined/vendor/package.json'));
const notices = path.join(runtime, 'licenses');
await mkdir(notices, { recursive: true });
for (const [source, target] of [
  ['engines/combined/vendor/LICENSE', 'combined-engine-GPL-3.0.txt'],
  ['engines/combined/vendor/THIRD_PARTY_NOTICES.md', 'combined-engine-THIRD_PARTY_NOTICES.md'],
  ['tools/fog-host/vendor/FogMod/LICENSE', 'FogMod-Apache-2.0.txt'],
  ['tools/fog-host/vendor/SoulsIds/LICENSE', 'SoulsIds-license.txt'],
  ['tools/fog-host/vendor/UPSTREAM_PIN.md', 'FogHost-upstream-pin.md'],
  ['docs/LICENSING.md', 'distribution-policy.md'],
  ['docs/FOG_DATA_PROVENANCE.md', 'world-randomizer-data-provenance.md'],
  ['tools/fog-host/upstream/PROVENANCE.md', 'FogMod-fog.txt-provenance.md'],
  ['node_modules/react/LICENSE', 'React-MIT.txt'],
  ['node_modules/react-dom/LICENSE', 'React-DOM-MIT.txt'],
  ['node_modules/scheduler/LICENSE', 'Scheduler-MIT.txt'],
  // The project's own full GPL-3.0 text and the third-party notices travel with every package (GPL-3.0 sections 4 and 6; docs/PRE_NEXUS_AUDIT.md gaps G1 to G4).
  ['LICENSE', 'LICENSE-GPL-3.0.txt'],
  ['THIRD_PARTY_NOTICES.md', 'THIRD_PARTY_NOTICES.md'],
  ['node_modules/i18next/LICENSE', 'i18next-MIT.txt'],
  ['node_modules/react-i18next/LICENSE', 'react-i18next-MIT.txt'],
  ['node_modules/html-parse-stringify/LICENSE', 'html-parse-stringify-MIT.txt'],
  ['node_modules/use-sync-external-store/LICENSE', 'use-sync-external-store-MIT.txt'],
  ['node_modules/@babel/runtime/LICENSE', 'babel-runtime-MIT.txt'],
  ['apps/desktop/licenses/dotnet-runtime-8.0.31-LICENSE.txt', 'dotnet-runtime-LICENSE.txt'],
  ['apps/desktop/licenses/dotnet-runtime-8.0.31-THIRD-PARTY-NOTICES.txt', 'dotnet-runtime-THIRD-PARTY-NOTICES.txt'],
  ['apps/desktop/licenses/YamlDotNet-MIT.txt', 'YamlDotNet-MIT.txt'],
  ['apps/desktop/licenses/Newtonsoft.Json-MIT.md', 'Newtonsoft.Json-MIT.md'],
  ['apps/desktop/licenses/ZstdSharp.Port-MIT.txt', 'ZstdSharp.Port-MIT.txt'],
]) await copy(path.join(root, source), path.join(notices, target));
await writeFile(path.join(notices, 'FogHost-legacy-0.5.0-source.txt'), `Frozen legacy FogHost ${legacyFogHostPin.version} source\nGit commit: ${legacyFogHostPin.commit}\nSubtree: ${legacyFogHostPin.subtree}\nSubtree tree: ${legacyFogHostPin.tree}\nWire schema: ${legacyFogHostPin.schemaVersion}\nThe package builds this exact historical tree at packaging time; no legacy source copy is maintained in the current source tree.\n`);
await copy(path.join(root, 'engines/combined/vendor/UPSTREAM_PIN.md'), path.join(notices, 'combined-engine-upstream-pin.md'));
const fogDataNotice = distribution === 'nexus'
  ? 'Nexus builds never download FogMod static data: v1/v2 require a complete hash-verified local cache, while v3 to v7 reconstruct their 58 inputs locally from the player’s own game files; v7 additionally reads FogMod’s unmodified fog.txt (Apache-2.0) that ships with the application.'
  : 'GitHub builds can download FogMod static data over HTTPS only for legacy v1/v2, verify every file against its pinned SHA-256, and keep it in the app cache; v3 to v7 reconstruct their 58 inputs locally from the player’s own game files, and v7 additionally reads FogMod’s unmodified fog.txt (Apache-2.0) that ships with the application.';
await writeFile(path.join(notices, 'README.txt'), `DS1 Multi Randomizer is GPL-3.0-only: the full licence text is LICENSE-GPL-3.0.txt in this folder and THIRD_PARTY_NOTICES.md lists every component with its licence. Third-party notices and pinned source details are in this folder. Electron and Chromium licenses are in the application root. JuicerMV.SoulsFormats 0.1.3 declares GPL-3.0-only; ZstdSharp.Port 0.8.1, YamlDotNet 7.0.0, and Newtonsoft.Json 13.0.3 declare MIT. FogMod static data (annotations, layouts, and event and talk scripts edited by its author) is never bundled. ${fogDataNotice} The map and parameter files the world randomizer needs are copied from the player’s own Dark Souls Remastered installation (see world-randomizer-data-provenance.md). The .NET helper programs are published self-contained and include the .NET runtime (MIT, Microsoft; dotnet-runtime-LICENSE.txt and dotnet-runtime-THIRD-PARTY-NOTICES.txt). The renderer bundles React, i18next, react-i18next, html-parse-stringify, use-sync-external-store and @babel/runtime (MIT; their notices are in this folder). Corresponding source of every release: https://github.com/avoydan/DS1-Multi-Randomizer at the tag of that version.\n`);
// Build information the running application can report in its diagnostics and support bundle (docs/DIAGNOSTICS.md). The signing state is NOT recorded as a
// fact here: a public build (--release) is only accepted after tools/release/release-verify.mjs required a trusted signature, a development build is unsigned.
const readVersion = async (file) => JSON.parse(await readFile(path.join(root, file), 'utf8')).version;
const fogHostProject = /<Version>([^<]+)<\/Version>/u.exec(await readFile(path.join(root, 'tools/fog-host/FogHost.csproj'), 'utf8'))?.[1] ?? null;
let commit = null;
try { commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, windowsHide: true }).toString().trim(); } catch { commit = null; }
await writeFile(path.join(runtime, 'build-info.json'), `${JSON.stringify({
  schema: 'ds1tr-build-info-1', version: appVersion, commit,
  mode: distribution === 'nexus' ? 'nexus-local-unsigned' : releaseMode ? 'public' : unsignedRelease ? 'unsigned-release' : 'development',
  channel, distribution, nexusPageUrl: distribution === 'nexus' ? nexusPageUrl : null,
  versions: { desktop: appVersion, backend: await readVersion('apps/backend/package.json'), contracts: await readVersion('packages/contracts/package.json'), foghostProject: fogHostProject,
    legacyFogHost: legacyFogHostPin.version, legacyFogHostSourceCommit: legacyFogHostPin.commit, legacyFogHostSourceTree: legacyFogHostPin.tree },
  builtAt: new Date().toISOString(),
}, null, 2)}\n`);
const packageApp = path.join(desktop, 'release', 'package-app');
await rm(packageApp, { recursive: true, force: true });
await copy(path.join(desktop, 'dist'), path.join(packageApp, 'dist'));
await copy(path.join(desktop, 'dist-electron'), path.join(packageApp, 'dist-electron'));
// No productName here on purpose: Electron derives the user data folder (settings, history, presets, state) from this package name, and it must not move (docs/RELEASE_TRUST.md).
await writeFile(path.join(packageApp, 'package.json'), JSON.stringify({
  name: 'ds1-triple-randomizer-desktop', version: appVersion, main: 'dist-electron/main.js', author: { name: 'DS1 Multi Randomizer project' },
  type: 'module', license: 'GPL-3.0-only', description: 'Dark Souls Remastered multi randomizer',
}, null, 2));
const signingOverrides = !releaseMode ? [] : [
  '-c.win.signExecutable=true', '-c.win.forceCodeSigning=true',
  ...(process.env.DS1TR_SIGN_CERT_SHA1 ? [`-c.win.signtoolOptions.certificateSha1=${process.env.DS1TR_SIGN_CERT_SHA1}`] : []),
  ...(process.env.DS1TR_SIGN_CERT_SUBJECT ? [`-c.win.signtoolOptions.certificateSubjectName=${process.env.DS1TR_SIGN_CERT_SUBJECT}`] : []),
  ...(process.env.DS1TR_TIMESTAMP_URL ? [`-c.win.signtoolOptions.rfc3161TimeStampServer=${process.env.DS1TR_TIMESTAMP_URL}`] : []),
  ...(process.env.DS1TR_ARTIFACT_SIGNING === '1' ? [
    `-c.win.azureSignOptions.endpoint=${process.env.DS1TR_ARTIFACT_SIGNING_ENDPOINT}`, `-c.win.azureSignOptions.codeSigningAccountName=${process.env.DS1TR_ARTIFACT_SIGNING_ACCOUNT}`,
    `-c.win.azureSignOptions.certificateProfileName=${process.env.DS1TR_ARTIFACT_SIGNING_PROFILE}`] : []),
];
const builderConfig = distribution === 'nexus' ? 'electron-builder.nexus.yml' : 'electron-builder.yml';
const nexusBuilderOverrides = distribution === 'nexus' ? [
  '-c.directories.output=release/nexus',
  '-c.artifactName=DS1-Multi-Randomizer-${version}-Nexus-${arch}.${ext}',
  '-c.nsis.artifactName=DS1-Multi-Randomizer-${version}-Nexus-Setup-x64.${ext}',
  '-c.portable.artifactName=DS1-Multi-Randomizer-${version}-Nexus-Portable-x64.${ext}',
] : [];
await run(process.execPath, [path.join(root, 'node_modules', 'electron-builder', 'cli.js'), '--win', '--x64', '--config', builderConfig, '--publish', 'never', ...nexusBuilderOverrides, ...signingOverrides], desktop,
  { ...process.env, ELECTRON_BUILDER_CACHE: path.join(desktop, 'release', 'builder-cache') });
// Whatever was built is verified at once: structure, versions, metadata, and (public mode) the signatures. Development builds report UNSIGNED and pass.
if (distribution === 'nexus') {
  const nexusOutput = path.join(desktop, 'release', 'nexus');
  await run(process.execPath, [path.join(root, 'tools', 'release', 'release-verify.mjs'), '--distribution', 'nexus', '--unpacked', path.join(nexusOutput, 'win-unpacked'),
    '--installer', path.join(nexusOutput, `DS1-Multi-Randomizer-${appVersion}-Nexus-Setup-x64.exe`),
    '--portable', path.join(nexusOutput, `DS1-Multi-Randomizer-${appVersion}-Nexus-Portable-x64.exe`),
    '--manifest', path.join(nexusOutput, `release-manifest-${appVersion}-nexus.json`)], root);
} else {
  await run(process.execPath, [path.join(root, 'tools', 'release', 'release-verify.mjs'), '--manifest', path.join(desktop, 'release', 'release-manifest.json'), ...(releaseMode ? ['--require-signature'] : []), ...(unsignedRelease ? ['--publication'] : [])], root);
}
