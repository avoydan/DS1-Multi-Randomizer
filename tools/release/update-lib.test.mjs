import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import {
  checkLatestYml, findSecrets, findUpdaterTraces, isConfiguredSource, parseBuilderPublish, parseFlatYaml, sha512Base64, versionOfTag,
} from './update-lib.mjs';
import { repositoryRoot, windowsPowerShellEnvironment } from './release-lib.mjs';

// The release-metadata rules of the release tooling: pure checks over text and numbers, plus structural checks of the committed workflow and configuration. The application itself has no
// update mechanism (docs/DECISIONS.md, 2026-12-08); the GitHub release flow still publishes latest.yml and the blockmap with the installer.
// Nothing here builds, signs, uploads or contacts GitHub.

const read = (...parts) => readFile(path.join(repositoryRoot, ...parts), 'utf8');
const requireFromRoot = createRequire(path.join(repositoryRoot, 'package.json'));

test('the release repository is named once, in the publish block of electron-builder.yml, and the workflow compares the upload target with it', async () => {
  const builder = parseBuilderPublish(await read('apps', 'desktop', 'electron-builder.yml'));
  assert.deepEqual({ provider: builder.provider, owner: builder.owner, repo: builder.repo }, { provider: 'github', owner: 'avoydan', repo: 'DS1-Multi-Randomizer' });
  assert.equal(builder.releaseType, 'release');
  assert.equal(isConfiguredSource(builder), true);
  assert.equal(isConfiguredSource({ ...builder, owner: 'REPLACE_WITH_GITHUB_OWNER' }), false, 'the placeholder owner is never a configured repository');
  assert.equal(Object.keys(builder).some((key) => /token|private/iu.test(key)), false, 'no token or private flag in the publish block');
});

test('the application has no update mechanism: the detector finds every kind of trace and the committed sources have none', async () => {
  assert.deepEqual(findUpdaterTraces(await read('apps', 'desktop', 'electron', 'main.ts')), []);
  assert.deepEqual(findUpdaterTraces("import electronUpdater from 'electron-updater';"), ['electron-updater']);
  assert.deepEqual(findUpdaterTraces('autoUpdater.checkForUpdates()'), ['autoUpdater', 'checkForUpdates']);
  assert.deepEqual(findUpdaterTraces("ipcMain.handle('updates:check', () => null)"), ['updates: IPC channel']);
  assert.deepEqual(findUpdaterTraces('fetch("https://api.github.com/repos/x/y/releases/latest")'), ['api.github.com']);
  assert.deepEqual(findUpdaterTraces("import { UPDATE_SOURCE } from './updateSource.js';"), ['updateSource']);
  assert.deepEqual(findUpdaterTraces('nothing to see'), []);
  for (const gone of [['apps', 'desktop', 'electron', 'updater.ts'], ['apps', 'desktop', 'electron', 'updateRuntime.ts'], ['apps', 'desktop', 'electron', 'githubReleaseApi.ts'], ['apps', 'desktop', 'electron', 'updateSource.ts'],
    ['apps', 'desktop', 'src', 'ui', 'UpdatePanel.tsx'], ['apps', 'desktop', 'src', 'ui', 'useUpdates.ts']]) assert.equal(existsSync(path.join(repositoryRoot, ...gone)), false, gone.join('/'));
  assert.equal(JSON.parse(await read('apps', 'desktop', 'package.json')).dependencies['electron-updater'], undefined, 'the desktop package does not depend on the updater library');
  assert.doesNotMatch(await read('package-lock.json'), /node_modules\/electron-updater/u, 'the lockfile does not carry it');
});

test('latest.yml must describe the installer it was generated with, byte for byte', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-update-lib-'));
  try {
    const installer = path.join(directory, 'DS1-Multi-Randomizer-0.36.0-Setup-x64.exe');
    const bytes = Buffer.from('not a real installer but with stable content');
    await writeFile(installer, bytes);
    const sha512 = await sha512Base64(installer);
    assert.equal(sha512, createHash('sha512').update(bytes).digest('base64'));
    const text = [
      'version: 0.36.0', 'files:', '  - url: DS1-Multi-Randomizer-0.36.0-Setup-x64.exe', `    sha512: ${sha512}`, `    size: ${bytes.length}`,
      'path: DS1-Multi-Randomizer-0.36.0-Setup-x64.exe', `sha512: ${sha512}`, "releaseDate: '2026-10-10T10:00:00.000Z'", '',
    ].join('\n');
    const latest = parseFlatYaml(text);
    const base = { latest, version: '0.36.0', installerName: 'DS1-Multi-Randomizer-0.36.0-Setup-x64.exe', installerSha512: sha512, installerSize: bytes.length, tag: 'v0.36.0', blockmapPresent: true };
    assert.deepEqual(checkLatestYml(base), []);
    const failing = (patch) => checkLatestYml({ ...base, ...patch }).map((entry) => entry.message).join(' | ');
    assert.match(failing({ installerSha512: 'other' }), /sha512 of the installer does not match/u);
    assert.match(failing({ installerSize: bytes.length + 1 }), /size .* is not the installer size/u);
    assert.match(failing({ version: '0.36.1' }), /says version 0\.36\.0/u);
    assert.match(failing({ tag: 'v0.35.1' }), /requested tag v0\.35\.1 is not v0\.36\.0/u);
    assert.match(failing({ installerName: 'DS1-Multi-Randomizer-0.36.1-Setup-x64.exe' }), /lists no file named/u);
    assert.match(failing({ blockmapPresent: false }), /blockmap.*missing/u);
    assert.match(failing({ latest: { ...latest, releaseDate: undefined } }), /no valid releaseDate/u);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('a tag is a plain version with an optional v; nothing else is a release', () => {
  assert.equal(versionOfTag('v0.36.0'), '0.36.0');
  assert.equal(versionOfTag('0.36.0'), '0.36.0');
  for (const bad of ['v0.36', 'v0.36.0-beta.1', 'latest', '', null, 'v0.36.0 ', 'vv0.36.0']) assert.equal(versionOfTag(bad), null, String(bad));
});

test('tokens and private keys are recognised in anything that is packaged', () => {
  assert.deepEqual(findSecrets('nothing to see'), []);
  assert.equal(findSecrets(`token = ghp_${'a'.repeat(36)}`).length, 1);
  assert.equal(findSecrets(`github_pat_${'A1_'.repeat(20)}`).length, 1);
  assert.equal(findSecrets('-----BEGIN PRIVATE KEY-----').length, 1);
  assert.equal(findSecrets('-----BEGIN RSA PRIVATE KEY-----').length, 1);
});

test('the release workflow is manual, creates a DRAFT only, attests the staged files, asks for the least privilege and never takes untrusted text into a script', async () => {
  const yaml = requireFromRoot('js-yaml');
  const text = await read('.github', 'workflows', 'release.yml');
  const workflow = yaml.load(text);
  assert.deepEqual(Object.keys(workflow.on), ['workflow_dispatch'], 'it runs only when started by hand: not on push, pull request, tag or schedule');
  assert.deepEqual(workflow.permissions, { contents: 'read' }, 'read-only by default');
  const job = workflow.jobs.release;
  assert.deepEqual(job.permissions, { contents: 'write', 'id-token': 'write', attestations: 'write' }, 'the one job raises only what the draft and the attestation need (no artifact-metadata, packages or actions)');
  assert.equal(Object.keys(workflow.jobs).length, 1);
  assert.equal(job['runs-on'], 'windows-latest');
  const steps = job.steps;
  const runs = steps.map((step) => step.run ?? '');
  for (const run of runs) assert.doesNotMatch(run, /\$\{\{\s*(inputs|github\.event)/u, 'inputs reach scripts only through env variables');
  assert.deepEqual(steps.filter((step) => step.uses).map((step) => step.uses.split('@')[0]).sort(), ['actions/attest', 'actions/checkout', 'actions/setup-dotnet', 'actions/setup-node', 'actions/upload-artifact'], 'only first-party actions');
  for (const step of steps.filter((candidate) => candidate.uses)) assert.match(step.uses, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/u, `${step.uses} is pinned to a full commit SHA`);
  assert.equal(steps.find((step) => step.uses?.startsWith('actions/checkout')).with['persist-credentials'], false, 'the checkout does not leave a token in .git/config');
  const index = (pattern) => steps.findIndex((step) => pattern.test(`${step.name ?? ''} ${step.run ?? ''}`));
  assert.ok(index(/npm ci/u) >= 0 && index(/npm test -w @ds1tr\/backend/u) > index(/npm ci/u), 'locked install, then backend tests');
  assert.ok(index(/npm run typecheck/u) > index(/npm test -w @ds1tr\/backend/u));
  assert.ok(index(/npm test -w @ds1tr\/desktop/u) > index(/npm run typecheck/u));
  assert.ok(index(/package:win/u) > index(/npm test -w @ds1tr\/desktop/u), 'the tests come before the build');
  assert.ok(index(/release-assets\.mjs/u) > index(/package:win/u));
  assert.ok(index(/gh release create/u) > index(/release-assets\.mjs/u), 'the draft is created last, after verification');
  const attest = steps.findIndex((step) => step.uses?.startsWith('actions/attest@'));
  assert.ok(attest > index(/release-assets\.mjs/u) && attest < index(/gh release create/u), 'the attestation covers the verified, staged files and comes before the draft, so a failed attestation leaves no draft');
  assert.equal(steps[attest].if, '${{ inputs.create_draft }}', 'a dry run writes no public attestation');
  assert.equal(steps[attest].with['push-to-registry'], undefined, 'no registry or storage-record use');
  const subjects = String(steps[attest].with['subject-path']).split(/\r?\n/u).filter(Boolean);
  for (const kind of ['Setup-x64.exe', 'Portable-x64.exe']) assert.ok(subjects.some((line) => line.endsWith(`-\${{ inputs.version }}-${kind}`) && line.startsWith('apps/desktop/release/assets/')), `${kind} is an attested subject`);
  assert.ok(subjects.every((line) => line.startsWith('apps/desktop/release/assets/') && !line.includes('*')), 'subjects are explicit staged files, not a glob');
  const create = runs.find((run) => /gh release create/u.test(run));
  assert.match(create, /--draft/u);
  assert.doesNotMatch(text, /--prerelease|--latest|release edit|draft=false|--discussion/u, 'it can neither publish nor mark a release');
  assert.match(runs.find((run) => /package:win/u.test(run)), /--channel=public --unsigned-release/u);
  assert.match(runs.find((run) => /release-verify\.mjs/u.test(run)), /--publication --tag "v\$VERSION"/u);
  const secrets = [...text.matchAll(/secrets\.([A-Z_]+)/gu)].map((match) => match[1]);
  assert.deepEqual([...new Set(secrets)], ['RELEASE_REPO_TOKEN'], 'the only secret is the optional token for a separate release repository');
  assert.match(text, /update-source\.mjs/u, 'the upload target is compared with the repository named in electron-builder.yml');
});

test('the application and the release metadata never carry a token or a private flag', async () => {
  const builder = await read('apps', 'desktop', 'electron-builder.yml');
  const active = builder.split(/\r?\n/u).filter((line) => !line.trim().startsWith('#')).join('\n');
  assert.doesNotMatch(active, /(token|GH_TOKEN|private:\s*true)/iu);
  const main = await read('apps', 'desktop', 'electron', 'main.ts');
  assert.equal(findSecrets(`${main}\n${builder}`).length, 0);
  assert.doesNotMatch(main, /requestHeaders|setFeedURL/u);
});

test('Windows PowerShell started from PowerShell 7 gets no inherited PSModulePath (the hosted runner failed to load Get-AuthenticodeSignature with it)', () => {
  const environment = windowsPowerShellEnvironment({ Path: 'C:/x', PSModulePath: 'C:/Program Files/PowerShell/7/Modules', psmodulepath: 'again' }, { DS1TR_RELEASE_LIST: 'list.json' });
  assert.deepEqual(environment, { Path: 'C:/x', DS1TR_RELEASE_LIST: 'list.json' });
});
