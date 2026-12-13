// The isolated runtime-QA environment of the final release QA (docs/RELEASE_GATE.md, "Where runtime tests run"). Build-time and QA tooling only: nothing here ships in the application.
//
// WHY. Security software can be configured with excluded locations, and the repository and its build output are usually among them. A runtime test that starts the application, its backend, the helper
// programs and the native library from an excluded folder says little about a user whose files are all scanned. So the application under test is copied, unchanged and hash-verified, to a
// QA root OUTSIDE every known exclusion, and the processes of the runtime stages use temp, user-data and workspace folders under that root.
//
//   node tools/release/qa-runtime.mjs prepare      copy win-unpacked, Setup and Portable of the current commit (never the Nexus package: it is built and verified in stage 6) to <runtimeRoot>/artifacts/<commit>/, verify every file by SHA-256
//   node tools/release/qa-runtime.mjs verify-nexus  confirm the Nexus package in the release folder belongs to the current commit and matches its manifest (stage 6)
//   node tools/release/qa-runtime.mjs context      print the coverage of the planned runtime locations (no copying)
//
// Configuration is local and git-ignored: .workspace/final-qa/config.json
//   { "gameSource": "<clean game copy>", "runtimeRoot": "<folder outside every exclusion>",
//     "antivirus": { "product": "<name>", "state": "active", "exclusions": ["<folder>\\*", ...] } }
// "exclusions" are the owner's own list, written down by the owner; this tool never reads the product's settings and never changes them. Nothing of that file goes into the repository or a report except the
// verdicts it produces here (a component is "under a known exclusion" or "not under a known exclusion").
//
// WHAT THE VERDICTS MEAN. "Under a known exclusion" means a listed pattern matches the path. It does NOT prove the product skipped the file. "Not under a known exclusion" does NOT prove the product
// scanned it: real-time protection decides that, and no verdict here is a measurement of what was scanned.
import { cp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { exists, listFiles, readJson, repositoryRoot, sha256File } from './release-lib.mjs';

export const RUNTIME_FOLDERS = ['artifacts', 'temp', 'userdata', 'workspace', 'installed'];

const normalize = (value) => path.resolve(value).replace(/[\\/]+$/u, '').toLowerCase();

/** Which known exclusion pattern covers `target`, or null. A pattern is a folder, optionally ending in `\*` or `/*` (the folder and everything below it); there is no other wildcard. */
export function coveringExclusion(target, exclusions = []) {
  const wanted = normalize(target);
  for (const pattern of exclusions) {
    const folder = normalize(String(pattern).replace(/[\\/]\*+$/u, ''));
    if (wanted === folder || wanted.startsWith(`${folder}${path.sep}`)) return pattern;
  }
  return null;
}

/**
 * The environment of a step with the project's own .NET SDK FIRST on the search path, whatever the shell that started the runner. On Windows the variable is one variable whatever its
 * spelling (`Path` from PowerShell, `PATH` from Git Bash), but an object can hold both spellings, and the one a child process gets is then not the one that was meant: started from Git Bash
 * the caller's `PATH` replaced the runner's and `dotnet` found no SDK. Here every spelling is folded into ONE entry that begins with the SDK folder, and DOTNET_ROOT names the same folder.
 */
export function withSdkFirst(env, sdkFolder, { caseInsensitive = process.platform === 'win32', delimiter = path.delimiter } = {}) {
  const same = (key, name) => (caseInsensitive ? key.toLowerCase() === name.toLowerCase() : key === name);
  const result = {};
  const searchPaths = [];
  for (const [key, value] of Object.entries(env)) {
    if (same(key, 'PATH')) { if (value) searchPaths.push(value); } else if (!same(key, 'DOTNET_ROOT')) result[key] = value;
  }
  return { ...result, [caseInsensitive ? 'Path' : 'PATH']: [sdkFolder, ...searchPaths].join(delimiter), DOTNET_ROOT: sdkFolder };
}

/** The standard layout under the QA root. */
export function runtimeLayout(root, commit12) {
  return {
    root, artifacts: path.join(root, 'artifacts', commit12), temp: path.join(root, 'temp'), userdata: path.join(root, 'userdata'),
    workspace: path.join(root, 'workspace'), installed: path.join(root, 'installed'),
  };
}

/**
 * The record every runtime result carries: where each component really runs from, whether a known exclusion covers it, whether the product is attested active, and a verdict on how
 * representative the test is of a user without exclusions. `components` is { name: absolutePath }.
 */
export function describeRuntimeContext({ components, antivirus = {}, variant = 'isolated' }) {
  const exclusions = Array.isArray(antivirus.exclusions) ? antivirus.exclusions : [];
  const rows = Object.entries(components).map(([name, location]) => {
    const pattern = coveringExclusion(location, exclusions);
    return { component: name, location, underKnownExclusion: pattern !== null };
  });
  const covered = rows.filter((row) => row.underKnownExclusion).map((row) => row.component);
  const attestedActive = typeof antivirus.product === 'string' && antivirus.product.length > 0 && /^active/iu.test(String(antivirus.state ?? ''));
  let verdict;
  if (!attestedActive) verdict = 'NOT ASSESSED: the owner did not attest an active security product, so nothing is claimed about scanning';
  else if (exclusions.length === 0) verdict = 'UNKNOWN COVERAGE: no exclusion list was supplied, so coverage cannot be judged';
  else if (covered.length === 0) verdict = 'NO KNOWN EXCLUSION COVERS ANY RUNTIME COMPONENT (the product is attested active; whether it scanned each file is not measured)';
  else verdict = `PARTLY NOT REPRESENTATIVE: under a known exclusion: ${covered.join(', ')}`;
  return { variant, antivirusProduct: antivirus.product ?? null, antivirusState: antivirus.state ?? null, knownExclusions: exclusions.length, components: rows, verdict };
}

export async function loadQaConfig(base = path.join(repositoryRoot, '.workspace', 'final-qa')) {
  try { return JSON.parse(await readFile(path.join(base, 'config.json'), 'utf8')); } catch { return {}; }
}

async function treeHashes(directory) {
  const out = new Map();
  for (const relative of await listFiles(directory)) out.set(relative.split('\\').join('/'), await sha256File(path.join(directory, relative)));
  return out;
}

async function copyVerified(source, target) {
  const info = await stat(source);
  await cp(source, target, { recursive: true, force: false, errorOnExist: true });
  if (info.isDirectory()) {
    const [a, b] = [await treeHashes(source), await treeHashes(target)];
    if (a.size !== b.size) throw new Error(`${source}: ${a.size} files in the source, ${b.size} in the copy`);
    for (const [name, hash] of a) if (b.get(name) !== hash) throw new Error(`${source}: ${name} differs after the copy`);
    return { kind: 'directory', files: a.size, tree: [...a.entries()].map(([name, hash]) => `${hash}  ${name}`).sort() };
  }
  const [a, b] = [await sha256File(source), await sha256File(target)];
  if (a !== b) throw new Error(`${source} differs after the copy`);
  return { kind: 'file', bytes: info.size, sha256: a };
}

/** Stage 6: is the Nexus package in the release folder the one of THIS candidate? Returns a list of problems (empty = it belongs to `commit`). Never trusts a file name or a folder date. */
export async function nexusProblems({ commit, version, release = path.join(repositoryRoot, 'apps', 'desktop', 'release') }) {
  const folder = path.join(release, 'nexus');
  if (!(await exists(folder))) return [`there is no Nexus package folder: build it first (package:win:nexus)`];
  const manifestFile = path.join(folder, `release-manifest-${version}-nexus.json`);
  if (!(await exists(manifestFile))) return [`there is no release-manifest-${version}-nexus.json: the folder holds no ${version} Nexus build`];
  const manifest = await readJson(manifestFile);
  const problems = [];
  if (manifest.provenance?.gitCommit !== commit) problems.push(`the Nexus manifest belongs to commit ${String(manifest.provenance?.gitCommit).slice(0, 12)}, not ${commit.slice(0, 12)}`);
  if (manifest.provenance?.workingTreeClean !== true) problems.push('the Nexus manifest says the build was made from a tree with uncommitted changes');
  if (manifest.version !== version || manifest.distribution !== 'nexus') problems.push(`the Nexus manifest is for ${manifest.version}/${manifest.distribution}, not ${version}/nexus`);
  const artifacts = Array.isArray(manifest.artifacts) ? manifest.artifacts : [];
  if (artifacts.length === 0) problems.push('the Nexus manifest lists no files');
  for (const artifact of artifacts) {
    const file = path.join(folder, String(artifact.file));
    if (!(await exists(file))) { problems.push(`${artifact.file} is listed in the manifest but missing`); continue; }
    if ((await sha256File(file)) !== artifact.sha256) problems.push(`${artifact.file} does not match the SHA-256 in the manifest`);
  }
  return problems;
}

/** Copies the built artifacts of `commit` to the QA root. Refuses a root inside the repository or under a known exclusion, and a build that is not the one of this commit. */
export async function prepareRuntime({ commit, version, config, release = path.join(repositoryRoot, 'apps', 'desktop', 'release') }) {
  const root = config.runtimeRoot;
  if (!root || !path.isAbsolute(root)) throw new Error('runtimeRoot is not configured (an absolute folder outside every exclusion, in .workspace/final-qa/config.json)');
  if (normalize(root).startsWith(normalize(repositoryRoot))) throw new Error('the QA root must not be inside the repository');
  const exclusions = config.antivirus?.exclusions ?? [];
  const covering = coveringExclusion(root, exclusions);
  if (covering !== null) throw new Error('the QA root is under a known exclusion; choose a folder outside every exclusion');
  const manifestFile = path.join(release, 'release-manifest.json');
  if (!(await exists(manifestFile))) throw new Error('there is no release-manifest.json: stage 1 (the build and its verification) has not produced one');
  const manifest = await readJson(manifestFile);
  if (manifest.provenance?.gitCommit !== commit) throw new Error(`release-manifest.json belongs to commit ${String(manifest.provenance?.gitCommit).slice(0, 12)}, not ${commit.slice(0, 12)}: it is a leftover of another build`);
  if (manifest.provenance?.workingTreeClean !== true) throw new Error('release-manifest.json says the build was made from a tree with uncommitted changes');
  const layout = runtimeLayout(root, commit.slice(0, 12));
  if (await exists(layout.artifacts)) throw new Error(`${layout.artifacts} already exists; it is never overwritten (artifacts of one commit are copied once)`);
  for (const name of ['temp', 'userdata', 'workspace', 'installed']) await mkdir(layout[name], { recursive: true });
  await mkdir(layout.artifacts, { recursive: true });
  const wanted = ['win-unpacked', `DS1-Multi-Randomizer-${version}-Setup-x64.exe`, `DS1-Multi-Randomizer-${version}-Setup-x64.exe.blockmap`, `DS1-Multi-Randomizer-${version}-Portable-x64.exe`, 'release-manifest.json'];
  const copied = {};
  try {
    for (const name of wanted) copied[name] = await copyVerified(path.join(release, name), path.join(layout.artifacts, name));
  } catch (error) {
    await rm(layout.artifacts, { recursive: true, force: true });
    throw error;
  }
  const record = { schema: 1, commit, version, createdAt: new Date().toISOString(), verified: 'every file compared by SHA-256 between the source and the copy', nexusIncluded: false, nexus: 'not part of the stage 1 artifacts: built and verified in stage 6', entries: copied };
  await writeFile(path.join(layout.artifacts, 'ARTIFACTS.json'), `${JSON.stringify(record, null, 2)}\n`);
  return { layout, record };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const command = process.argv[2];
  const config = await loadQaConfig();
  const { execFileSync } = await import('node:child_process');
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repositoryRoot, encoding: 'utf8' }).trim();
  const version = (await readJson(path.join(repositoryRoot, 'apps', 'desktop', 'package.json'))).version;
  if (command === 'prepare') {
    const { layout, record } = await prepareRuntime({ commit, version, config });
    console.log(`Prepared ${layout.artifacts}`);
    for (const [name, entry] of Object.entries(record.entries)) console.log(`  ${entry.kind === 'directory' ? `${entry.files} files` : `${entry.bytes} bytes`}  ${name}`);
    console.log(`Every copied file was compared by SHA-256 with its source.The Nexus package is not part of this set: it is built and verified in stage 6.`);
  } else if (command === 'verify-nexus') {
    const problems = await nexusProblems({ commit, version });
    if (problems.length > 0) { for (const problem of problems) console.error(`FAIL  ${problem}`); process.exit(1); }
    console.log(`Nexus package: built from commit ${commit.slice(0, 12)}, clean tree, every listed file matches its SHA-256.`);
  } else if (command === 'context') {
    const layout = runtimeLayout(config.runtimeRoot ?? path.join(os.tmpdir(), 'ds1tr-qa'), commit.slice(0, 12));
    console.log(JSON.stringify(describeRuntimeContext({ components: { artifacts: layout.artifacts, temp: layout.temp, userdata: layout.userdata, workspace: layout.workspace, installed: layout.installed }, antivirus: config.antivirus }), null, 2));
  } else { console.error('usage: qa-runtime.mjs prepare | verify-nexus | context'); process.exit(2); }
}
void fileURLToPath;
