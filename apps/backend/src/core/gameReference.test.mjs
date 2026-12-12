import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseAppManifest, readSteamBuildInfo } from '../../dist/core/gameDiscovery.js';
import { defaultReferenceDirectory, loadGameReferences, matchInstallation, parseGameReference } from '../../dist/core/gameReference.js';
import { managedRoots } from '../../dist/core/gameState.js';

const sha = (value) => createHash('sha256').update(value).digest('hex');

import { baseFiles, exeV1, makeReference, observe } from './gameReferenceSupport.mjs';

const steamOf = (depots, buildId = '1') => ({ buildId, depots });
const sameDepots = { 1: '100', 2: '200' };

test('an exact match is a known original, whatever Steam says about other depots', () => {
  const reference = makeReference();
  const found = matchInstallation([reference], observe(), steamOf(sameDepots));
  assert.equal(found.recognition, 'known');
  assert.equal(found.reference.id, reference.id);
  assert.equal(found.matching, Object.keys(baseFiles).length);
  assert.equal(matchInstallation([reference], observe(), null).recognition, 'known');
});

test('a modified file of a known build is known-modified, with Steam or without it, and names what differs', () => {
  const reference = makeReference();
  const changed = observe({ files: { ...baseFiles, 'param/GameParam/GameParam.parambnd.dcx': 'randomized' } });
  for (const steam of [steamOf(sameDepots), null]) {
    const found = matchInstallation([reference], changed, steam);
    assert.equal(found.recognition, 'known-modified');
    assert.deepEqual(found.differing, ['param/GameParam/GameParam.parambnd.dcx']);
  }
});

test('missing and extra files (also without a .bak) are deviations', () => {
  const reference = makeReference();
  const { 'sfx/FRPG_SfxBnd_CommonEffects.ffxbnd.dcx': removed, ...fewer } = baseFiles;
  assert.ok(removed);
  const missing = matchInstallation([reference], observe({ files: fewer }), null);
  assert.equal(missing.recognition, 'known-modified');
  assert.deepEqual(missing.missing, ['sfx/FRPG_SfxBnd_CommonEffects.ffxbnd.dcx']);
  const extra = matchInstallation([reference], observe({ files: { ...baseFiles, 'event/leftover-mod.emevd.dcx': 'x' } }), steamOf(sameDepots));
  assert.equal(extra.recognition, 'known-modified');
  assert.deepEqual(extra.extra, ['event/leftover-mod.emevd.dcx']);
});

test('data of a known original with an unknown executable is only partly recognized', () => {
  const found = matchInstallation([makeReference()], observe({ exe: 'patched-exe' }), null);
  assert.equal(found.recognition, 'partial');
  assert.equal(found.exeMatches, false);
});

test('Steam naming other depot manifests is a new build, even when the executable did not change', () => {
  const reference = makeReference();
  const updated = observe({ files: { ...baseFiles, 'param/GameParam/GameParam.parambnd.dcx': 'param-v2' } });
  const found = matchInstallation([reference], updated, steamOf({ 1: '101', 2: '200' }, '2'));
  assert.equal(found.recognition, 'new-build');
  assert.equal(found.exeMatches, true);
  assert.equal(found.steamSameBuild, false);
});

test('without Steam information an unchanged executable with other data stays known-modified; a different executable and data is unknown', () => {
  const reference = makeReference();
  const updated = observe({ files: { ...baseFiles, 'param/GameParam/GameParam.parambnd.dcx': 'param-v2' } });
  assert.equal(matchInstallation([reference], updated, null).recognition, 'known-modified');
  const other = observe({ exe: 'exe-v9', files: { ...baseFiles, 'param/GameParam/GameParam.parambnd.dcx': 'param-v9' } });
  assert.equal(matchInstallation([reference], other, null).recognition, 'unknown');
  assert.equal(matchInstallation([], observe(), null).recognition, 'unknown');
});

test('extra files next to a build Steam confirms are not called a mod when another depot is installed', () => {
  const reference = makeReference();
  const withExtra = observe({ files: { ...baseFiles, 'msg/JAPANESE/regional.msgbnd.dcx': 'regional' } });
  const found = matchInstallation([reference], withExtra, steamOf({ ...sameDepots, 3: '300' }));
  assert.equal(found.recognition, 'new-build');
  assert.deepEqual(found.unlistedDepots, ['3']);
  assert.equal(matchInstallation([reference], withExtra, steamOf(sameDepots)).recognition, 'known-modified');
});

test('several references coexist: the one Steam names or the exact one wins', () => {
  const a = makeReference();
  const b = makeReference({ exe: 'exe-v2', files: { ...baseFiles, 'param/GameParam/GameParam.parambnd.dcx': 'param-v2' }, depots: [{ depotId: 1, manifestId: '101' }, { depotId: 2, manifestId: '201' }], buildIds: ['2'] });
  assert.notEqual(a.id, b.id);
  assert.equal(matchInstallation([a, b], observe(), null).reference.id, a.id);
  const second = observe({ exe: 'exe-v2', files: { ...baseFiles, 'param/GameParam/GameParam.parambnd.dcx': 'param-v2' } });
  assert.equal(matchInstallation([a, b], second, steamOf({ 1: '101', 2: '201' })).reference.id, b.id);
  // The data of build B with the executable of build A, while Steam names build B: a modified build B, not build A.
  const mixed = observe({ exe: exeV1, files: { ...baseFiles, 'param/GameParam/GameParam.parambnd.dcx': 'param-v2' } });
  const found = matchInstallation([a, b], mixed, steamOf({ 1: '101', 2: '201' }));
  assert.equal(found.reference.id, b.id);
  assert.equal(found.recognition, 'known-modified');
});

test('a reference is rejected when its id does not match its content or its roots differ', () => {
  const reference = makeReference();
  const raw = JSON.parse(JSON.stringify({ ...reference, steam: { depots: reference.depots }, aliases: { steamBuildIds: reference.steamBuildIds } }));
  assert.equal(parseGameReference(raw, managedRoots).ok, true);
  assert.equal(parseGameReference({ ...raw, id: 'dsr-000000000000' }, managedRoots).ok, false);
  const edited = JSON.parse(JSON.stringify(raw));
  edited.files[0].sha256 = sha('edited');
  assert.equal(parseGameReference(edited, managedRoots).ok, false, 'a hand-edited hash no longer matches the content id');
  assert.equal(parseGameReference(raw, ['event']).ok, false);
  assert.equal(parseGameReference({ ...raw, files: [...raw.files, { path: 'chr/other.bnd', size: 1, sha256: sha('o') }] }, managedRoots).ok, false);
  assert.equal(parseGameReference({ ...raw, files: [...raw.files, { path: '../escape/x', size: 1, sha256: sha('o') }] }, managedRoots).ok, false);
});

test('the shipped references load, are self-consistent and carry metadata only', async () => {
  const loaded = await loadGameReferences(managedRoots);
  assert.deepEqual(loaded.problems, []);
  assert.ok(loaded.references.length >= 1);
  const known = loaded.references.find((reference) => reference.id === 'dsr-55ea3c5bd887');
  assert.ok(known, 'the reference of the Steam-verified installation of 2026-12-12');
  assert.equal(known.files.length, 198);
  assert.equal(known.executable.sha256, 'a45aaa36dd2f6cc151670a639ea5547043cf38ea79ff4178b963c6ed71f98d7b');
  assert.ok(known.steamBuildIds.includes('10943698'));
  assert.deepEqual(known.depots.map((depot) => depot.depotId).sort(), [570941, 570943]);
  assert.equal(known.generationCompatible, true);
  const raw = await readFile(path.join(defaultReferenceDirectory(), 'dsr-55ea3c5bd887.json'), 'utf8');
  assert.ok(raw.length < 200_000, 'metadata only, no game data');
  assert.doesNotMatch(raw, /[A-Za-z]:\\\\|\\\\Users\\\\/u, 'no private path');
  assert.equal(JSON.parse(raw).gameVersionLabel, null, 'the game version is not guessed: the executable resource carries none');
});

test('a broken reference file is skipped and reported; the rest still loads', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-refs-'));
  try {
    const good = makeReference();
    await writeFile(path.join(directory, 'good.json'), JSON.stringify({ ...good, steam: { depots: good.depots }, aliases: { steamBuildIds: good.steamBuildIds } }));
    await writeFile(path.join(directory, 'broken.json'), '{ not json');
    await writeFile(path.join(directory, 'tampered.json'), JSON.stringify({ ...good, id: 'dsr-ffffffffffff' }));
    const loaded = await loadGameReferences(managedRoots, directory);
    assert.deepEqual(loaded.references.map((reference) => reference.id), [good.id]);
    assert.equal(loaded.problems.length, 2);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

const acf = (flags = '4', build = '10943698', target = '10943698') => `"AppState"\n{\n\t"appid"\t\t"570940"\n\t"StateFlags"\t\t"${flags}"\n\t"buildid"\t\t"${build}"\n\t"TargetBuildID"\t\t"${target}"\n\t"InstalledDepots"\n\t{\n\t\t"570941"\n\t\t{\n\t\t\t"manifest"\t\t"2900566705832487094"\n\t\t\t"size"\t\t"7316141051"\n\t\t}\n\t\t"570943"\n\t\t{\n\t\t\t"manifest"\t\t"2385633508013979570"\n\t\t\t"size"\t\t"50286344"\n\t\t}\n\t}\n\t"SharedDepots"\n\t{\n\t\t"228986"\t\t"228980"\n\t}\n}\n`;

test('Steam\'s app manifest gives the Build ID and the installed depot manifests; a half-updated game gives nothing', async () => {
  assert.deepEqual(parseAppManifest(acf()).depots, { 570941: '2900566705832487094', 570943: '2385633508013979570' });
  const reads = (text) => async (file) => { assert.match(file, /appmanifest_570940\.acf$/u); return text; };
  const game = path.join('X:', 'Steam', 'steamapps', 'common', 'DARK SOULS REMASTERED');
  assert.deepEqual(await readSteamBuildInfo(game, reads(acf())), { buildId: '10943698', depots: { 570941: '2900566705832487094', 570943: '2385633508013979570' } });
  assert.equal(await readSteamBuildInfo(game, reads(acf('1026'))), null, 'updating');
  assert.equal(await readSteamBuildInfo(game, reads(acf('4', '1', '2'))), null, 'a pending build');
  assert.equal(await readSteamBuildInfo(game, async () => null), null, 'no manifest');
  assert.equal(await readSteamBuildInfo(path.join('X:', 'Games', 'DSR'), reads(acf())), null, 'not inside a Steam library');
});

test('the application always starts the authority with the bundled references', async () => {
  const source = await readFile(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'server.ts'), 'utf8');
  assert.match(source, /loadGameReferences\(managedRoots\)/u);
  assert.match(source, /references: gameReferences\.references/u);
  assert.match(source, /pristineBlock: \(gamePath: string\) => authority\.generationBlock\(gamePath\)/u);
  assert.match(source, /onActivationRetired: \(\) => history\.markRestored\(\)/u);
});
