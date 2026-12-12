import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { GameStateAuthority } from '../../dist/core/gameState.js';
import { baseFiles, exeV1, makeReference } from './gameReferenceSupport.mjs';

/*
 * The trust rules of the original game files (docs/GAME_REFERENCE.md): a reference-verified, automatic restore point; a refused
 * known-modified game; confirmation only for what cannot be verified; the transactional replacement and its recovery. Everything
 * runs on synthetic games in temporary folders; no real game, snapshot or user data is touched.
 */

const sha = (value) => createHash('sha256').update(value).digest('hex');
const PARAM = 'param/GameParam/GameParam.parambnd.dcx';
const vanillaA = { 'DarkSoulsRemastered.exe': exeV1, ...baseFiles };
const filesB = { ...baseFiles, [PARAM]: 'param-v2' };
const vanillaB = { 'DarkSoulsRemastered.exe': 'exe-v2', ...filesB };
const refA = makeReference();
const refB = makeReference({ exe: 'exe-v2', files: filesB, depots: [{ depotId: 1, manifestId: '101' }, { depotId: 2, manifestId: '201' }], buildIds: ['2'] });
const depotsA = { 1: '100', 2: '200' };
const depotsB = { 1: '101', 2: '201' };

async function writeTree(root, files) {
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(root, ...relative.split('/'));
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  }
}

async function readTree(root, directory = root) {
  const result = {};
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) Object.assign(result, await readTree(root, target));
    else result[path.relative(root, target).replaceAll('\\', '/')] = (await readFile(target)).toString('utf8');
  }
  return result;
}

const exists = async (target) => { try { await stat(target); return true; } catch { return false; } };

/** A fresh synthetic world: a game folder, a state folder, and authorities that share them (a "restart" is a new authority). */
async function world(fn, { games = vanillaA, references = [refA] } = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-trust-'));
  const game = path.join(root, 'game');
  const state = path.join(root, 'state');
  await writeTree(game, games);
  const context = { root, game, state, steam: null, running: false, retired: { count: 0 } };
  context.make = (options = {}) => new GameStateAuthority({
    stateRoot: state, references, isGameRunning: async () => context.running, readSteamInfo: async () => context.steam,
    onActivationRetired: async () => { context.retired.count++; }, appVersion: 'test', ...options,
  });
  context.authority = context.make();
  context.install = () => context.authority.installDirectory(game);
  context.setGame = async (files, target = game) => { await rm(target, { recursive: true, force: true }); await writeTree(target, files); };
  try { await fn(context); } finally { await rm(root, { recursive: true, force: true }); }
}

/** A generated Fog-layout package bound to a snapshot. */
async function packageFor(root, snapshotId, files, name = 'package') {
  const directory = path.join(root, name);
  await writeTree(directory, files);
  await writeFile(path.join(directory, 'run-manifest.json'), JSON.stringify({
    schemaVersion: 1, appVersion: 'test', game: 'DSR', masterSeed: 'seed', pristineSnapshotId: snapshotId, gameTreeRoot: '', options: {}, attempts: [], engines: {}, validation: [],
    files: Object.entries(files).map(([file, content]) => ({ path: file, size: content.length, sha256: sha(content) })),
  }));
  return directory;
}

const provenanceOf = async (c) => JSON.parse(await readFile(path.join(c.install(), 'provenance.json'), 'utf8'));
const noTransactionLeftovers = async (c) => {
  const names = await readdir(c.install());
  assert.ok(!names.includes('txn.json') && !names.includes('pristine.new') && !names.some((name) => name.endsWith('.next.json')), `leftovers: ${names.join(',')}`);
};

test('a clean installation is verified against the reference and saved without asking', async () => world(async (c) => {
  const result = await c.authority.importPristine(c.game);
  assert.equal(result.ok, true);
  assert.equal(result.level, 'reference');
  const record = await provenanceOf(c);
  assert.equal(record.level, 'reference');
  assert.equal(record.referenceId, refA.id);
  assert.equal(record.snapshotId, result.snapshot.snapshotId);
  assert.equal(record.confirmedAt, null);
  const report = await c.authority.detectState(c.game);
  assert.equal(report.state, 'vanilla');
  assert.deepEqual(report.snapshotTrust, { level: 'reference', verdict: 'ok', referenceId: refA.id, generation: 'supported', buildId: '1' });
  assert.equal(report.snapshotProblem, undefined);
  await noTransactionLeftovers(c);
  // The snapshot id keeps its definition: the SHA-256 of the executable and the files, as before 1.2.0.
  const { executable, files } = result.snapshot;
  assert.equal(result.snapshot.snapshotId, sha(JSON.stringify({ executable, files })));
  assert.equal(result.snapshot.provenance.referenceHashesVerified, true);
  assert.equal(await c.authority.generationBlock(c.game), null);
  assert.ok(await c.authority.getPristineSource(c.game));
}));

test('a modified installation without any .bak is refused, and confirming cannot override a known version', async () => world(async (c) => {
  await writeFile(path.join(c.game, ...PARAM.split('/')), 'randomized-by-another-tool');
  for (const options of [{}, { userConfirmed: true }]) {
    const before = await readTree(c.game);
    const result = await c.authority.importPristine(c.game, options);
    assert.equal(result.ok, false);
    assert.equal(result.code, 'NOT_VANILLA');
    assert.ok(result.problems.some((line) => line.includes(PARAM)));
    assert.deepEqual(await readTree(c.game), before, 'the game is never written');
    assert.equal(await exists(path.join(c.install(), 'snapshot.json')), false);
  }
  c.steam = { buildId: '1', depots: depotsA };
  assert.equal((await c.authority.importPristine(c.game, { userConfirmed: true })).code, 'NOT_VANILLA');
}));

test('missing files, extra files and backup chains are all deviations', async () => world(async (c) => {
  await rm(path.join(c.game, 'sfx', 'FRPG_SfxBnd_CommonEffects.ffxbnd.dcx'));
  let result = await c.authority.importPristine(c.game, { userConfirmed: true });
  assert.equal(result.code, 'NOT_VANILLA');
  assert.ok(result.problems.some((line) => line.startsWith('Missing file:')));
  await writeFile(path.join(c.game, 'sfx', 'FRPG_SfxBnd_CommonEffects.ffxbnd.dcx'), 'ffx');
  await writeFile(path.join(c.game, 'event', 'extra-mod.emevd.dcx'), 'mod');
  result = await c.authority.importPristine(c.game, { userConfirmed: true });
  assert.equal(result.code, 'NOT_VANILLA');
  assert.ok(result.problems.some((line) => line === 'Extra file: event/extra-mod.emevd.dcx'));
  await rm(path.join(c.game, 'event', 'extra-mod.emevd.dcx'));
  await writeFile(path.join(c.game, ...`${PARAM}.bak`.split('/')), 'backup');
  assert.equal((await c.authority.importPristine(c.game, { userConfirmed: true })).code, 'LEGACY_ARTIFACTS_DETECTED');
}));

test('an unknown executable needs confirmation; a confirmed restore point is user confirmed and never opens generation', async () => world(async (c) => {
  await writeFile(path.join(c.game, 'DarkSoulsRemastered.exe'), 'exe-patched');
  const asked = await c.authority.importPristine(c.game);
  assert.equal(asked.ok, false);
  assert.equal(asked.code, 'SNAPSHOT_CONFIRMATION_REQUIRED');
  assert.equal((await c.authority.detectState(c.game)).state, 'no-snapshot');
  const result = await c.authority.importPristine(c.game, { userConfirmed: true });
  assert.equal(result.ok, true);
  assert.equal(result.level, 'user-confirmed');
  const record = await provenanceOf(c);
  assert.equal(record.level, 'user-confirmed');
  assert.equal(record.referenceId, null);
  assert.equal(record.recognition, 'partial');
  assert.ok(record.confirmedAt);
  const report = await c.authority.detectState(c.game);
  assert.equal(report.state, 'vanilla');
  assert.equal(report.snapshotTrust.level, 'user-confirmed');
  assert.equal(report.snapshotTrust.generation, 'unsupported');
  assert.equal((await c.authority.generationBlock(c.game)).code, 'GENERATION_UNSUPPORTED_VERSION');
  assert.equal(await c.authority.getPristineSource(c.game), null);
  // Apply and Restore stay open for a user-confirmed snapshot (a package that was generated for it can still be applied).
  const directory = await packageFor(c.root, result.snapshot.snapshotId, { [PARAM]: 'randomized' });
  assert.equal((await c.authority.activate(c.game, directory)).ok, true);
  assert.equal((await c.authority.restore(c.game)).ok, true);
}));

test('a snapshot made before 1.2.0 from an original game is recognized without writing anything', async () => world(async (c) => {
  const legacy = new GameStateAuthority({ stateRoot: c.state, isGameRunning: async () => false });
  const made = await legacy.importPristine(c.game);
  assert.equal(made.ok, true);
  const before = await readdir(c.install());
  const report = await c.authority.detectState(c.game);
  assert.equal(report.state, 'vanilla');
  assert.equal(report.snapshotTrust.level, 'reference');
  assert.equal(report.snapshotTrust.referenceId, refA.id);
  const full = await c.authority.gameFiles(c.game);
  assert.equal(full.snapshot.level, 'reference');
  assert.equal(full.snapshot.integrity, 'intact');
  assert.deepEqual(await readdir(c.install()), before, 'nothing was written by the check');
  assert.equal(await exists(path.join(c.install(), 'provenance.json')), false);
}));

test('a snapshot of a modified game is a mismatch: Generate, Apply and Restore close until the original is saved again', async () => world(async (c) => {
  await writeFile(path.join(c.game, ...PARAM.split('/')), 'randomized-by-another-tool');
  const legacy = new GameStateAuthority({ stateRoot: c.state, isGameRunning: async () => false });
  const bad = await legacy.importPristine(c.game);
  assert.equal(bad.ok, true, 'a 1.0.0 / 1.1.0 snapshot could be made from a modified game');
  const report = await c.authority.detectState(c.game);
  assert.equal(report.snapshotTrust.verdict, 'mismatch');
  assert.equal(report.snapshotTrust.level, 'unverified');
  assert.equal((await c.authority.generationBlock(c.game)).code, 'SNAPSHOT_MISMATCH');
  assert.equal(await c.authority.getPristineSource(c.game), null);
  const directory = await packageFor(c.root, bad.snapshot.snapshotId, { [PARAM]: 'another' });
  assert.equal((await c.authority.activate(c.game, directory)).code, 'SNAPSHOT_MISMATCH');
  assert.equal((await c.authority.restore(c.game)).code, 'SNAPSHOT_MISMATCH');
  // The installed game is still the modified one: saving again is refused. After a Steam verification it is allowed.
  assert.equal((await c.authority.recreateSnapshot(c.game, { userConfirmed: true })).code, 'NOT_VANILLA');
  await writeFile(path.join(c.game, ...PARAM.split('/')), 'param');
  const files = await c.authority.gameFiles(c.game);
  assert.equal(files.recreate.mode, 'reference');
  assert.equal(files.snapshot.verdict, 'mismatch');
  const fixed = await c.authority.recreateSnapshot(c.game);
  assert.equal(fixed.ok, true);
  assert.equal(fixed.level, 'reference');
  assert.notEqual(fixed.snapshot.snapshotId, bad.snapshot.snapshotId);
  assert.equal((await c.authority.detectState(c.game)).snapshotTrust.verdict, 'ok');
  assert.ok(await c.authority.getPristineSource(c.game));
  const archived = JSON.parse(await readFile(path.join(c.install(), 'archive', 'previous', 'snapshot.json'), 'utf8'));
  assert.equal(archived.snapshotId, bad.snapshot.snapshotId, 'the previous generation is kept');
}));

test('an unverified snapshot closes Generate and Apply but not Restore; confirming the files again opens it', async () => world(async (c) => {
  await writeFile(path.join(c.game, 'DarkSoulsRemastered.exe'), 'exe-unknown');
  const legacy = new GameStateAuthority({ stateRoot: c.state, isGameRunning: async () => false });
  const made = await legacy.importPristine(c.game);
  const directory = await packageFor(c.root, made.snapshot.snapshotId, { [PARAM]: 'randomized' });
  assert.equal((await legacy.activate(c.game, directory)).ok, true, 'a world applied by an older version');
  const report = await c.authority.detectState(c.game);
  assert.equal(report.state, 'active');
  assert.equal(report.snapshotTrust.level, 'unverified');
  assert.equal(report.snapshotTrust.verdict, 'ok');
  assert.equal((await c.authority.generationBlock(c.game)).code, 'SNAPSHOT_UNVERIFIED');
  assert.equal((await c.authority.activate(c.game, directory)).code, 'SNAPSHOT_UNVERIFIED');
  // Saving again while the world is applied is refused: an applied world is never the original.
  assert.equal((await c.authority.recreateSnapshot(c.game, { userConfirmed: true })).code, 'ACTIVE_WORLD_PRESENT');
  const restored = await c.authority.restore(c.game);
  assert.equal(restored.ok, true, 'the person is never trapped in an applied world');
  const again = await c.authority.recreateSnapshot(c.game, { userConfirmed: true });
  assert.equal(again.ok, true);
  assert.equal(again.snapshot.snapshotId, made.snapshot.snapshotId, 'same files, same id');
  assert.equal((await c.authority.detectState(c.game)).snapshotTrust.level, 'user-confirmed');
}));

test('an applied world cannot become the original; after a Steam verification the stale journal is retired with the swap and the history', async () => world(async (c) => {
  const first = await c.authority.importPristine(c.game);
  const directory = await packageFor(c.root, first.snapshot.snapshotId, { [PARAM]: 'randomized' });
  assert.equal((await c.authority.activate(c.game, directory)).ok, true);
  assert.equal((await c.authority.detectState(c.game)).state, 'active');
  const refused = await c.authority.recreateSnapshot(c.game);
  assert.equal(refused.code, 'ACTIVE_WORLD_PRESENT');
  assert.equal((await c.authority.gameFiles(c.game)).recreate.reason, 'active-world');
  // Steam verification puts the original file back and leaves the activation journal behind.
  await writeFile(path.join(c.game, ...PARAM.split('/')), 'param');
  const stale = await c.authority.detectState(c.game);
  assert.equal(stale.state, 'interrupted');
  const result = await c.authority.recreateSnapshot(c.game);
  assert.equal(result.ok, true);
  assert.equal(result.retiredActivation, true);
  assert.equal(c.retired.count, 1, 'the history is told exactly once');
  assert.equal(result.snapshot.snapshotId, first.snapshot.snapshotId, 'identical files keep the snapshot id');
  assert.equal(await exists(path.join(c.install(), 'activation.json')), false);
  assert.equal(await exists(path.join(c.install(), 'archive', 'previous', 'activation.json')), true);
  assert.equal((await c.authority.detectState(c.game)).state, 'vanilla');
  await noTransactionLeftovers(c);
  // The package generated before is still valid for the same snapshot.
  assert.equal((await c.authority.activate(c.game, directory)).ok, true);
}));

test('a partly applied world is ambiguous and blocks saving again', async () => world(async (c) => {
  const first = await c.authority.importPristine(c.game);
  const directory = await packageFor(c.root, first.snapshot.snapshotId, { [PARAM]: 'randomized', 'event/m10_00_00_00.emevd.dcx': 'event-randomized' });
  assert.equal((await c.authority.activate(c.game, directory)).ok, true);
  await writeFile(path.join(c.game, 'event', 'm10_00_00_00.emevd.dcx'), 'event-a');
  assert.equal((await c.authority.recreateSnapshot(c.game)).code, 'GAME_STATE_AMBIGUOUS');
}));

test('lost application data cannot turn an applied world into the original; a moved original game is recognized again', async () => world(async (c) => {
  const first = await c.authority.importPristine(c.game);
  const directory = await packageFor(c.root, first.snapshot.snapshotId, { [PARAM]: 'randomized' });
  assert.equal((await c.authority.activate(c.game, directory)).ok, true);
  // The application data is gone (a clean state folder), the world is still applied.
  const lost = new GameStateAuthority({ stateRoot: path.join(c.root, 'state-lost'), references: [refA], isGameRunning: async () => false, readSteamInfo: async () => null });
  assert.equal((await lost.detectState(c.game)).state, 'no-snapshot');
  const attempt = await lost.importPristine(c.game, { userConfirmed: true });
  assert.equal(attempt.code, 'NOT_VANILLA', 'the randomized files are not accepted as original');
  // The original game moved to another folder: nothing is carried over, the files equal the reference, so it is saved again by itself.
  const moved = path.join(c.root, 'moved', 'game');
  await c.setGame(vanillaA, moved);
  const again = await lost.importPristine(moved);
  assert.equal(again.ok, true);
  assert.equal(again.level, 'reference');
  assert.equal(again.snapshot.snapshotId, first.snapshot.snapshotId);
}));

test('a game update that changes the executable closes Restore with a clear code and is repaired by saving the originals again', async () => world(async (c) => {
  const first = await c.authority.importPristine(c.game);
  await c.setGame(vanillaB);
  const report = await c.authority.detectState(c.game);
  assert.equal(report.state, 'version-changed');
  assert.equal((await c.authority.restore(c.game)).code, 'SNAPSHOT_STALE');
  // Build B is not known yet: the data differs and the executable is unknown.
  const files = await c.authority.gameFiles(c.game);
  assert.equal(files.versionRelation, 'different');
  assert.equal(files.installed.recognition, 'unknown');
  assert.equal(files.recreate.mode, 'confirmation');
  assert.equal((await c.authority.recreateSnapshot(c.game)).code, 'SNAPSHOT_CONFIRMATION_REQUIRED');
  // A later application version ships the reference of build B: it is saved by itself, the old generation is archived.
  const updated = c.make({ references: [refA, refB] });
  const fixed = await updated.recreateSnapshot(c.game);
  assert.equal(fixed.ok, true);
  assert.equal(fixed.level, 'reference');
  assert.notEqual(fixed.snapshot.snapshotId, first.snapshot.snapshotId);
  assert.equal((await updated.detectState(c.game)).state, 'vanilla');
  // An old package of the old snapshot is refused for the new one.
  const old = await packageFor(c.root, first.snapshot.snapshotId, { [PARAM]: 'randomized' });
  assert.equal((await updated.activate(c.game, old)).code, 'PACKAGE_SNAPSHOT_MISMATCH');
}));

test('a data-only update (the executable is unchanged) is a new build when Steam says so, and a modification when nobody does', async () => world(async (c) => {
  c.steam = { buildId: '1', depots: depotsA };
  const first = await c.authority.importPristine(c.game);
  assert.deepEqual((await provenanceOf(c)).steamDepots, depotsA);
  await writeFile(path.join(c.game, ...PARAM.split('/')), 'param-v2');
  // Without Steam information the data differs from a known build: a modification, never confirmable.
  c.steam = null;
  assert.equal((await c.authority.detectState(c.game)).state, 'modified');
  assert.equal((await c.authority.recreateSnapshot(c.game, { userConfirmed: true })).code, 'NOT_VANILLA');
  // Steam reports other depot manifests: the game was updated.
  c.steam = { buildId: '2', depots: depotsB };
  const report = await c.authority.detectState(c.game);
  assert.equal(report.state, 'version-changed');
  assert.equal((await c.authority.restore(c.game)).code, 'SNAPSHOT_STALE', 'older data is never written onto a newer build');
  const files = await c.authority.gameFiles(c.game);
  assert.equal(files.installed.recognition, 'new-build');
  assert.equal(files.installed.buildId, '2');
  assert.equal(files.recreate.mode, 'confirmation');
  assert.equal((await c.authority.recreateSnapshot(c.game)).code, 'SNAPSHOT_CONFIRMATION_REQUIRED');
  const confirmed = await c.authority.recreateSnapshot(c.game, { userConfirmed: true });
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.level, 'user-confirmed');
  assert.notEqual(confirmed.snapshot.snapshotId, first.snapshot.snapshotId);
  assert.deepEqual((await provenanceOf(c)).steamDepots, depotsB);
  assert.equal((await c.authority.detectState(c.game)).state, 'vanilla');
  assert.equal((await c.authority.generationBlock(c.game)).code, 'GENERATION_UNSUPPORTED_VERSION');
}));

test('the full check reports counts, versions, integrity and a damaged copy', async () => world(async (c) => {
  c.steam = { buildId: '1', depots: depotsA };
  const first = await c.authority.importPristine(c.game);
  let files = await c.authority.gameFiles(c.game);
  assert.equal(files.state, 'vanilla');
  assert.equal(files.installed.recognition, 'known');
  assert.equal(files.installed.referenceId, refA.id);
  assert.equal(files.installed.buildId, '1');
  assert.equal(files.installed.matching, Object.keys(baseFiles).length);
  assert.equal(files.installed.differing + files.installed.missing + files.installed.extra, 0);
  assert.equal(files.snapshot.fileCount, Object.keys(baseFiles).length + 1);
  assert.equal(files.snapshot.sizeBytes, Object.values(vanillaA).reduce((sum, content) => sum + Buffer.byteLength(content), 0));
  assert.equal(files.snapshot.integrity, 'intact');
  assert.equal(files.snapshot.createdAt, first.snapshot.createdAt);
  assert.equal(files.versionRelation, 'same');
  assert.equal(files.block, null);
  assert.equal(files.gameRunning, false);
  await writeFile(path.join(c.install(), 'pristine', ...PARAM.split('/')), 'damaged');
  files = await c.authority.gameFiles(c.game);
  assert.equal(files.snapshot.integrity, 'damaged');
  assert.equal(files.snapshot.damagedFiles, 1);
  assert.equal(await c.authority.getPristineSource(c.game), null);
}));

test('saving the originals again refuses while the game runs and never writes the game', async () => world(async (c) => {
  await c.authority.importPristine(c.game);
  c.running = true;
  const before = await readTree(c.game);
  assert.equal((await c.authority.recreateSnapshot(c.game)).code, 'GAME_RUNNING');
  assert.equal((await c.authority.gameFiles(c.game)).gameRunning, true);
  c.running = false;
  assert.equal((await c.authority.recreateSnapshot(c.game)).ok, true);
  assert.deepEqual(await readTree(c.game), before);
}));

test('a failed copy leaves the existing snapshot untouched and no transaction behind', async () => world(async (c) => {
  const first = await c.authority.importPristine(c.game);
  const snapshotBefore = await readFile(path.join(c.install(), 'snapshot.json'), 'utf8');
  await c.setGame(vanillaB);
  let calls = 0;
  const failing = c.make({ references: [refA, refB], copyFile: async (from, to) => { if (++calls === 4) throw new Error('disk full'); await mkdir(path.dirname(to), { recursive: true }); await (await import('node:fs/promises')).copyFile(from, to); } });
  const result = await failing.recreateSnapshot(c.game);
  assert.equal(result.code, 'PRISTINE_IMPORT_FAILED');
  assert.equal(await readFile(path.join(c.install(), 'snapshot.json'), 'utf8'), snapshotBefore);
  assert.equal(await exists(path.join(c.install(), 'archive')), false);
  await noTransactionLeftovers(c);
  const pristine = await readTree(path.join(c.install(), 'pristine'));
  assert.equal(pristine[PARAM], 'param', 'the old copies are intact');
  assert.equal(first.snapshot.snapshotId, JSON.parse(snapshotBefore).snapshotId);
}));

test('an interruption at any step of the swap is completed by the next start; the state is consistent at every point', async () => {
  for (let failAt = 1; failAt <= 6; failAt++) {
    await world(async (c) => {
      const first = await c.authority.importPristine(c.game);
      await c.setGame(vanillaB);
      let renames = 0;
      const crashing = c.make({ references: [refA, refB], rename: async (from, to) => { if (++renames === failAt) throw new Error(`power loss at rename ${failAt}`); await rename(from, to); } });
      const interrupted = await crashing.recreateSnapshot(c.game);
      assert.equal(interrupted.code, 'SNAPSHOT_REPLACE_INTERRUPTED', `rename ${failAt}`);
      // While the replacement is unfinished nothing that writes may run on the half-state.
      const midway = c.make({ references: [refA, refB] });
      assert.equal((await midway.detectState(c.game)).snapshotProblem, undefined, `recovered on first look (rename ${failAt})`);
      const report = await midway.detectState(c.game);
      assert.equal(report.state, 'vanilla', `rename ${failAt}`);
      assert.notEqual(report.snapshotId, first.snapshot.snapshotId);
      assert.ok(await midway.getPristineSource(c.game), `copies verify after recovery (rename ${failAt})`);
      await noTransactionLeftovers(c);
      const archived = JSON.parse(await readFile(path.join(c.install(), 'archive', 'previous', 'snapshot.json'), 'utf8'));
      assert.equal(archived.snapshotId, first.snapshot.snapshotId, `the previous generation is archived (rename ${failAt})`);
      assert.equal(JSON.parse(await readFile(path.join(c.install(), 'provenance.json'), 'utf8')).snapshotId, report.snapshotId, 'snapshot and provenance agree');
    });
  }
});

test('an interruption before the swap commits is undone; a corrupt record blocks every write until it is resolved', async () => world(async (c) => {
  const first = await c.authority.importPristine(c.game);
  const dir = c.install();
  await mkdir(path.join(dir, 'pristine.new'), { recursive: true });
  await writeFile(path.join(dir, 'pristine.new', 'half-copied.bin'), 'x');
  await writeFile(path.join(dir, 'snapshot.next.json'), '{}');
  await writeFile(path.join(dir, 'txn.json'), JSON.stringify({ schemaVersion: 1, id: 'abcd', phase: 'building', step: 0, oldSnapshotId: first.snapshot.snapshotId, newSnapshotId: null, retiredActivation: false }));
  assert.equal((await c.authority.detectState(c.game)).snapshotId, first.snapshot.snapshotId);
  await noTransactionLeftovers(c);
  assert.ok(await c.authority.getPristineSource(c.game), 'the old snapshot is untouched');
  // A record nobody can read: block, do not guess.
  await writeFile(path.join(dir, 'txn.json'), '{ corrupt');
  const report = await c.authority.detectState(c.game);
  assert.ok(report.snapshotProblem);
  assert.equal((await c.authority.generationBlock(c.game)).code, 'SNAPSHOT_INCONSISTENT');
  assert.equal(await c.authority.getPristineSource(c.game), null);
  assert.equal((await c.authority.recreateSnapshot(c.game)).code, 'SNAPSHOT_INCONSISTENT');
  assert.equal((await c.authority.gameFiles(c.game)).recreate.reason, 'snapshot-problem');
  const directory = await packageFor(c.root, first.snapshot.snapshotId, { [PARAM]: 'randomized' });
  assert.equal((await c.authority.activate(c.game, directory)).code, 'SNAPSHOT_INCONSISTENT');
  assert.equal((await c.authority.restore(c.game)).code, 'SNAPSHOT_INCONSISTENT');
}));

test('the history is told again when the application stopped between the swap and the history update', async () => world(async (c) => {
  const first = await c.authority.importPristine(c.game);
  const directory = await packageFor(c.root, first.snapshot.snapshotId, { [PARAM]: 'randomized' });
  assert.equal((await c.authority.activate(c.game, directory)).ok, true);
  await writeFile(path.join(c.game, ...PARAM.split('/')), 'param');
  let attempts = 0;
  const flaky = c.make({ onActivationRetired: async () => { if (++attempts === 1) throw new Error('history locked'); c.retired.count++; } });
  assert.equal((await flaky.recreateSnapshot(c.game)).code, 'SNAPSHOT_REPLACE_INTERRUPTED');
  assert.equal(c.retired.count, 0);
  await c.make().detectState(c.game);
  assert.equal(c.retired.count, 1, 'completed on the next look');
  await noTransactionLeftovers(c);
}));

test('only one previous generation is kept', async () => world(async (c) => {
  const first = await c.authority.importPristine(c.game);
  const updated = c.make({ references: [refA, refB] });
  await c.setGame(vanillaB);
  const second = await updated.recreateSnapshot(c.game);
  assert.equal(second.ok, true);
  await c.setGame(vanillaA);
  const third = await updated.recreateSnapshot(c.game);
  assert.equal(third.ok, true);
  assert.equal(third.snapshot.snapshotId, first.snapshot.snapshotId);
  const archived = JSON.parse(await readFile(path.join(c.install(), 'archive', 'previous', 'snapshot.json'), 'utf8'));
  assert.equal(archived.snapshotId, second.snapshot.snapshotId);
  assert.deepEqual(await readdir(path.join(c.install(), 'archive')), ['previous']);
}));

test('without bundled references the authority behaves as before: no trust gate, no provenance file', async () => world(async (c) => {
  const legacy = new GameStateAuthority({ stateRoot: c.state, isGameRunning: async () => false });
  await writeFile(path.join(c.game, ...PARAM.split('/')), 'anything');
  const made = await legacy.importPristine(c.game);
  assert.equal(made.ok, true);
  assert.equal(await legacy.generationBlock(c.game), null);
  assert.equal((await legacy.detectState(c.game)).snapshotTrust, undefined);
  assert.equal(await exists(path.join(legacy.installDirectory(c.game), 'provenance.json')), false);
}));
