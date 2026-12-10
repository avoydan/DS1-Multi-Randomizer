import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { stageKoffi, verifyKoffiPackage } from './stage-koffi.mjs';

// Packaging of the one native dependency (Koffi). Static: it reads and hashes files, copies them into temporary folders and loads NOTHING native. Whether the packaged application
// finds and loads the module is checked by the runtime QA on an isolated Windows machine, not here.

const here = path.dirname(fileURLToPath(import.meta.url));
const desktop = path.join(here, '..');
const repository = path.join(desktop, '..', '..');
const pinFile = path.join(here, 'koffi-pin.json');
const installed = path.join(repository, 'node_modules', 'koffi');
const read = (...parts) => readFile(path.join(repository, ...parts), 'utf8');
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

async function scratch() { return mkdtemp(path.join(os.tmpdir(), 'ds1tr-koffi-test-')); }
async function copyPackage(target) {
  await mkdir(path.join(target, 'build', 'koffi', 'win32_x64'), { recursive: true });
  for (const file of ['package.json', 'index.js', 'LICENSE.txt']) await cp(path.join(installed, file), path.join(target, file));
  await cp(path.join(installed, 'build', 'koffi', 'win32_x64', 'koffi.node'), path.join(target, 'build', 'koffi', 'win32_x64', 'koffi.node'));
}

test('Koffi is pinned to one exact version in package.json, the lockfile and the pin file, with the registry integrity', async () => {
  const pin = JSON.parse(await readFile(pinFile, 'utf8'));
  const desktopPackage = JSON.parse(await read('apps', 'desktop', 'package.json'));
  assert.equal(desktopPackage.dependencies.koffi, pin.version, 'an exact version, no range');
  assert.match(pin.version, /^\d+\.\d+\.\d+$/u);
  assert.equal(desktopPackage.devDependencies?.koffi, undefined);
  const lock = JSON.parse(await read('package-lock.json'));
  assert.equal(lock.packages['node_modules/koffi'].version, pin.version);
  assert.equal(lock.packages['node_modules/koffi'].integrity, pin.tarballIntegrity);
  assert.equal(lock.packages['node_modules/koffi'].resolved, pin.source);
  assert.equal(lock.packages['node_modules/koffi'].license, 'MIT');
  assert.equal(lock.packages['apps/desktop'].dependencies.koffi, pin.version);
  assert.deepEqual(Object.keys(lock.packages).filter((name) => /koffi/u.test(name)), ['node_modules/koffi'], 'no platform packages or other Koffi copies');
});

test('the installed package is exactly the pinned one (the wrapper, the licence and the Windows x64 module match their SHA-256)', async () => {
  const pin = await verifyKoffiPackage({ packageDirectory: installed, pinFile });
  assert.equal(pin.version, '2.16.4');
  const installedManifest = JSON.parse(await readFile(path.join(installed, 'package.json'), 'utf8'));
  assert.equal(installedManifest.dependencies, undefined, 'Koffi brings no dependencies');
  assert.equal(installedManifest.optionalDependencies, undefined);
});

test('a changed or missing file, or another version, stops the staging and says which', async () => {
  const dir = await scratch();
  try {
    await copyPackage(dir);
    await verifyKoffiPackage({ packageDirectory: dir, pinFile });
    const module = path.join(dir, 'build', 'koffi', 'win32_x64', 'koffi.node');
    const bytes = await readFile(module);
    bytes[100] ^= 0xff;
    await writeFile(module, bytes);
    await assert.rejects(verifyKoffiPackage({ packageDirectory: dir, pinFile }), /koffi\.node does not match its pinned SHA-256/u);
    await cp(path.join(installed, 'build', 'koffi', 'win32_x64', 'koffi.node'), module);
    await writeFile(path.join(dir, 'index.js'), `${await readFile(path.join(dir, 'index.js'), 'utf8')}\n// patched`);
    await assert.rejects(verifyKoffiPackage({ packageDirectory: dir, pinFile }), /index\.js/u);
    await cp(path.join(installed, 'index.js'), path.join(dir, 'index.js'));
    const manifest = JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8'));
    await writeFile(path.join(dir, 'package.json'), JSON.stringify({ ...manifest, version: '2.16.5' }));
    await assert.rejects(verifyKoffiPackage({ packageDirectory: dir, pinFile }), /2\.16\.5/u);
    await rm(path.join(dir, 'LICENSE.txt'));
    await assert.rejects(verifyKoffiPackage({ packageDirectory: dir, pinFile }), /LICENSE\.txt is missing/u);
    await assert.rejects(verifyKoffiPackage({ packageDirectory: path.join(dir, 'nowhere'), pinFile }), /not installed/u);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('staging puts the wrapper in the application and the native module outside it, with the same bytes, and nothing under node_modules', async () => {
  const dir = await scratch();
  try {
    const wrapperDirectory = path.join(dir, 'package-app', 'dist-electron', 'vendor', 'koffi');
    const nativeDirectory = path.join(dir, 'release', 'koffi');
    await stageKoffi({ packageDirectory: installed, pinFile, wrapperDirectory, nativeDirectory });
    const pin = JSON.parse(await readFile(pinFile, 'utf8'));
    assert.equal(sha256(await readFile(path.join(wrapperDirectory, 'index.cjs'))), pin.files['index.js'].sha256);
    assert.equal(sha256(await readFile(path.join(nativeDirectory, 'win32_x64', 'koffi.node'))), pin.files['build/koffi/win32_x64/koffi.node'].sha256);
    assert.equal(sha256(await readFile(path.join(wrapperDirectory, 'LICENSE.txt'))), pin.files['LICENSE.txt'].sha256);
    assert.equal(wrapperDirectory.includes('node_modules'), false);
    // staging again replaces what was there: no stale files
    await writeFile(path.join(nativeDirectory, 'stale.txt'), 'x');
    await stageKoffi({ packageDirectory: installed, pinFile, wrapperDirectory, nativeDirectory });
    await assert.rejects(readFile(path.join(nativeDirectory, 'stale.txt')));
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('the packaging configuration ships exactly that: extraResources for the module, the staging in package-win, no asarUnpack, no electron-builder dependency collection of Koffi', async () => {
  const builder = (await read('apps', 'desktop', 'electron-builder.yml')).replace(/^\s*#.*$/gmu, '');
  assert.match(builder, /extraResources:[\s\S]*- from: release\/koffi\s+to: koffi/u);
  assert.equal(/asarUnpack/u.test(builder), false, 'the module is outside the archive by extraResources; nothing is unpacked');
  assert.match(builder, /beforeBuild: \.\/scripts\/skip-node-modules\.cjs/u);
  const nexus = await read('apps', 'desktop', 'electron-builder.nexus.yml');
  assert.match(nexus, /extends: electron-builder\.yml/u, 'the Nexus package inherits the same resources');
  assert.equal(/extraResources/u.test(nexus), false, 'and does not replace them');
  const packaging = await read('apps', 'desktop', 'scripts', 'package-win.mjs');
  assert.match(packaging, /await stageKoffi\(\{/u);
  assert.match(packaging, /Koffi-MIT\.txt/u);
  assert.ok(packaging.indexOf("await copy(path.join(desktop, 'dist-electron')") < packaging.indexOf('await stageKoffi({'), 'staged after the application files are copied, so it is not overwritten');
  assert.match(packaging, /wrapperDirectory: path\.join\(packageApp, 'dist-electron', 'vendor', 'koffi'\)/u);
});

test('the release policy knows the module (third-party, not re-signed, required) and the release check compares it with the pin', async () => {
  const policy = JSON.parse(await read('tools', 'release', 'release-policy.json'));
  assert.ok(policy.thirdPartyBinaries.some((entry) => entry.path === 'resources/koffi/win32_x64/koffi.node' && /Koffi 2\.16\.4/u.test(entry.owner)));
  assert.ok(policy.requiredFiles.includes('resources/koffi/win32_x64/koffi.node'));
  assert.ok(policy.requiredFiles.includes('resources/runtime/licenses/Koffi-MIT.txt'));
  assert.equal(policy.ds1trExecutables.some((entry) => /koffi/iu.test(entry.path)), false, 'the module is not a DS1TR-authored executable: no new signing requirement');
  const verify = await read('tools', 'release', 'release-verify.mjs');
  assert.match(verify, /koffi-pin\.json/u);
  assert.match(verify, /resources', 'koffi', 'win32_x64', 'koffi\.node'/u);
  assert.match(verify, /dist-electron\/vendor\/koffi\/index\.cjs/u);
});

test('the third-party notices name Koffi, its licence file ships, and the licence is the one the pin says', async () => {
  const notices = await read('THIRD_PARTY_NOTICES.md');
  assert.match(notices, /Koffi 2\.16\.4/u);
  assert.match(notices, /Koffi-MIT\.txt/u);
  assert.match(await readFile(path.join(installed, 'LICENSE.txt'), 'utf8'), /^MIT License/u);
});
