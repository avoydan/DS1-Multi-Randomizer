import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DEFAULT_GENERATION_SETTINGS } from '@ds1tr/contracts';
import { buildHintDocument, findPlacementsFile, hintsAvailableFor, hintsForEntry, locateRunFolder, persistHints, readHintDocument, runFolderOfPackage } from '../../dist/core/hintStore.js';
import { testStorage } from './storageForTests.mjs';

// Hint data persistence (docs/HINT_SHEET.md): sealed once at generation next to the run, opened in memory by the viewer; nothing is invented, and no plaintext copy is ever written.
const placement = (name, overrides = {}) => ({
  itemId: 1, itemName: name, equipType: 3, sourcePool: 'world', targetPool: 'world', progression: false, from: 'Estus Flask',
  originalLocation: { area: 'Depths', map: 'm10_00_00_00', itemLot: 10 }, randomizedLocation: { area: 'Firelink Shrine', map: 'm10_02_00_00', itemLot: 20 }, ...overrides,
});
const placementsDocument = { placements: { items: [placement('Basement Key', { progression: true, keyName: 'basement_key' }), placement('Humanity')], gifts: [], shops: [], enemyDrops: [], bossRewards: [] } };
const source = { seedCode: 'DS1TR1-AAAA-BBBB', profile: 'ds1tr-gen-v7', createdAt: '2026-10-07T10:00:00.000Z', appVersion: '0.43.0', settings: structuredClone(DEFAULT_GENERATION_SETTINGS) };

async function runFolder(root, { withPlacements = true } = {}) {
  const folder = await mkdtemp(path.join(root, 'run-'));
  const seed = path.join(folder, 'combined-0', 'seed_x');
  await mkdir(seed, { recursive: true });
  if (withPlacements) await writeFile(path.join(seed, 'randomizer.json'), JSON.stringify(placementsDocument));
  return { folder, seed };
}

test('the hint data is built from the placements document, with the clean-game item at the destination', () => {
  const document = buildHintDocument(source, placementsDocument);
  assert.equal(document.format, 'ds1tr-hint-data');
  assert.equal(document.schemaVersion, 1);
  assert.equal(document.seedCode, source.seedCode);
  assert.equal(document.records.length, 2);
  assert.equal(document.records[0].placedAt, 'Estus Flask');
  assert.equal(document.records[0].importance, 'key');
  assert.equal(buildHintDocument(source, {}), null);
  assert.equal(buildHintDocument(source, null), null);
});

test('persistHints seals the hint data next to the run (not into the package): no plaintext copy exists and it opens identically in memory', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-hints-'));
  try {
    const storage = testStorage();
    const { folder, seed } = await runFolder(root);
    const written = await persistHints(folder, source, storage);
    assert.equal(written, path.join(folder, 'hints.enc'));
    assert.ok(!(await readdir(folder)).includes('hints.json'), 'no hints.json');
    assert.ok(!(await readFile(path.join(seed, 'randomizer.json'), 'utf8')).includes('ds1tr-hint-data'), 'the package side is untouched');
    const sealedText = (await readFile(written)).toString('latin1');
    assert.ok(!sealedText.includes('Basement Key') && !sealedText.includes('ds1tr-hint-data') && !sealedText.includes(source.seedCode), 'the sealed file is not readable');
    const read = await readHintDocument(written, storage, source.seedCode);
    assert.deepEqual(read, { kind: 'ok', value: buildHintDocument(source, placementsDocument) });
    assert.equal(await persistHints(path.join(root, 'nowhere'), source, storage), null, 'a run without a placements document writes nothing');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('without a key nothing is written: no hints.enc, no hints.json', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-hints-'));
  try {
    const { folder } = await runFolder(root);
    assert.equal(await persistHints(folder, source, testStorage({ state: 'unavailable', key: null })), null);
    assert.ok(!(await readdir(folder)).some((name) => name.startsWith('hints')));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('the newest combined attempt wins, and a damaged, foreign, swapped or plaintext hints file is not trusted', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-hints-'));
  try {
    const storage = testStorage();
    const { folder } = await runFolder(root);
    const second = path.join(folder, 'combined-3', 'seed_y');
    await mkdir(second, { recursive: true });
    await writeFile(path.join(second, 'randomizer.json'), JSON.stringify(placementsDocument));
    assert.equal(await findPlacementsFile(folder), path.join(second, 'randomizer.json'));
    const file = path.join(folder, 'hints.enc');
    await persistHints(folder, source, storage);
    const sealed = await readFile(file);
    await writeFile(file, '{ not json');
    assert.equal((await readHintDocument(file, storage, source.seedCode)).kind, 'unreadable', 'plaintext is not accepted');
    await writeFile(file, JSON.stringify(buildHintDocument(source, placementsDocument)));
    assert.equal((await readHintDocument(file, storage, source.seedCode)).kind, 'unreadable', 'a valid hints document in plaintext is not accepted either');
    const flipped = Buffer.from(sealed); flipped[flipped.length - 30] ^= 1;
    await writeFile(file, flipped);
    assert.equal((await readHintDocument(file, storage, source.seedCode)).kind, 'unreadable');
    await writeFile(file, sealed);
    assert.equal((await readHintDocument(file, storage, 'DS1TR1-OTHER-WORLD')).kind, 'unreadable', 'the hints of another world');
    assert.equal((await readHintDocument(file, testStorage(), source.seedCode)).kind, 'unreadable', 'another installation key');
    assert.equal((await readHintDocument(path.join(folder, 'absent.enc'), storage, source.seedCode)).kind, 'none');
    assert.equal((await readHintDocument(file, storage, source.seedCode)).kind, 'ok');
    // A document of a schema this version does not know is not guessed at, even when it is properly sealed.
    await storage.seal(file, 'hints', 'DS1TR1-AAAA-BBBB', JSON.stringify({ ...buildHintDocument(source, placementsDocument), schemaVersion: 99 }));
    assert.equal((await readHintDocument(file, storage, source.seedCode)).kind, 'unreadable', 'a newer schema is not guessed at');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('a history entry is served from the sealed file of its run folder; a plaintext file of an earlier version is never served, and nothing is invented', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-hints-'));
  try {
    const storage = testStorage();
    const { folder, seed } = await runFolder(root);
    const entry = { id: 'a', createdAt: '2026-01-01T00:00:00.000Z', seedCode: source.seedCode, profile: 'ds1tr-gen-v7', masterSeed: 'm', settings: source.settings, status: 'generated', packagePath: seed, manifestPath: path.join(seed, 'run-manifest.json'), spoilerPath: null };
    assert.equal(await hintsAvailableFor(entry, root), false, 'nothing sealed yet');
    await writeFile(path.join(folder, 'hints.json'), JSON.stringify(buildHintDocument(source, placementsDocument)));
    assert.equal(await hintsAvailableFor(entry, root), false, 'a plaintext hints.json is not a hint sheet');
    assert.equal((await hintsForEntry(entry, root, storage)).kind, 'none');
    await persistHints(folder, source, storage);
    assert.equal(await hintsAvailableFor(entry, root), true);
    const found = await hintsForEntry(entry, root, storage);
    assert.equal(found.kind, 'ok');
    assert.equal(found.value.seedCode, source.seedCode);
    assert.equal(found.value.records.length, 2);
    assert.equal((await hintsForEntry({ ...entry, seedCode: 'DS1TR1-OTHER-ONE' }, root, storage)).kind, 'unreadable', 'an entry of another world must not read these hints');
    assert.equal((await hintsForEntry(entry, root, testStorage({ state: 'unavailable', key: null }))).kind, 'unreadable', 'without a key the data is unavailable, not empty');

    const gone = { ...entry, packagePath: path.join(root, 'cleaned-up', 'seed_z') };
    assert.equal(await hintsAvailableFor(gone, root), false);
    assert.equal((await hintsForEntry(gone, root, storage)).kind, 'none', 'nothing is made up');
    const outside = { ...entry, packagePath: path.join(os.tmpdir(), 'elsewhere', 'seed_x') };
    assert.equal((await hintsForEntry(outside, root, storage)).kind, 'none', 'only the run root is looked at');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('the run folder is only searched inside the run root', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-hints-'));
  try {
    const { seed } = await runFolder(root);
    const elsewhere = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-elsewhere-'));
    await mkdir(path.join(elsewhere, 'combined-0', 'seed_x'), { recursive: true });
    assert.equal(await locateRunFolder(path.join(elsewhere, 'combined-0', 'seed_x'), root), null);
    assert.equal(await locateRunFolder(path.join(root, '..', path.basename(elsewhere)), root), null);
    assert.ok(await locateRunFolder(seed, root));
    assert.equal(runFolderOfPackage(path.join(elsewhere, 'combined-0', 'seed_x'), root), null);
    assert.equal(runFolderOfPackage(root, root), null);
    assert.equal(runFolderOfPackage(seed, root), path.dirname(path.dirname(seed)));
    await rm(elsewhere, { recursive: true, force: true });
  } finally { await rm(root, { recursive: true, force: true }); }
});
