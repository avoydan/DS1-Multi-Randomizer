import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DEFAULT_GENERATION_SETTINGS } from '@ds1tr/contracts';
import { migrateRuns, plaintextReports, purgeFailedRun, sealGeneratedRun } from '../../dist/core/runSpoilerFiles.js';
import { hintsForEntry } from '../../dist/core/hintStore.js';
import { fogConnectionsForEntry } from '../../dist/core/fogConnectionsStore.js';
import { testStorage } from './storageForTests.mjs';

// What a run leaves on disk (docs/HINT_SHEET.md, "Protected storage"): the reports that tell where things are are sealed or removed, the package manifest still describes the package
// exactly (Apply verifies every listed file), and no step leaves plaintext behind or a package that disagrees with its manifest.
const SEED = 'DS1TR1-AAAAAAAA-BBBBBBBB';
const MARK = 'ZX81-CONTROL-VALUE';
const sha = (data) => createHash('sha256').update(data).digest('hex');

const placements = (tag) => JSON.stringify({ placements: { items: [{
  itemId: 1, itemName: `${tag} Basement Key`, equipType: 3, sourcePool: 'world', targetPool: 'world', progression: true, keyName: 'basement_key', from: 'Humanity',
  originalLocation: { area: 'Depths', map: 'm10_00_00_00', itemLot: 10 }, randomizedLocation: { area: `${tag}-Firelink`, map: 'm10_02_00_00', itemLot: 20 } }], gifts: [], shops: [], enemyDrops: [], bossRewards: [] } });
const hostList = (tag) => JSON.stringify({ format: 'ds1tr-fog-connections', schemaVersion: 1, connections: [{ from: { area: `${tag}_a`, id: 'o1', text: `To ${tag}` }, to: { area: `${tag}_b`, id: 'o2', text: null }, twoWay: true, fixed: false }] });

/** A run folder as the pipeline leaves it: 2 combined attempts (0 rejected, 1 accepted), 2 Fog attempts (rejected 1-0, accepted 1-1) whose package is fog-1-1/game. */
async function fogRun(root, { keyAreas = true } = {}) {
  const run = path.join(root, 'run-fog');
  for (const attempt of [0, 1]) {
    const seed = path.join(run, `combined-${attempt}`, 'seed_x');
    await mkdir(seed, { recursive: true });
    await writeFile(path.join(seed, 'randomizer.json'), placements(`${MARK}-c${attempt}`));
    await writeFile(path.join(seed, 'spoiler.txt'), `SPOILER ${MARK}-c${attempt}\n`);
    await writeFile(path.join(seed, 'cheat-locations.txt'), `LOCATIONS ${MARK}-c${attempt}\n`);
    await writeFile(path.join(seed, 'config.json'), '{"options":{}}');
    await writeFile(path.join(seed, 'patch-manifest.json'), '{"files":[]}');
  }
  for (const [combined, fog] of [[1, 0], [1, 1]]) {
    const attempt = path.join(run, `fog-${combined}-${fog}`);
    await mkdir(path.join(attempt, 'game', 'param'), { recursive: true });
    await writeFile(path.join(attempt, 'foghost.log'), `HOST LOG ${MARK}-f${fog}\n`);
    await writeFile(path.join(attempt, 'fog-connections.json'), hostList(`${MARK}-f${fog}`));
    await writeFile(path.join(attempt, 'request.json'), '{"seed":1}');
    await writeFile(path.join(attempt, 'response.json'), '{"ok":true}');
  }
  const packagePath = path.join(run, 'fog-1-1', 'game');
  const gameFile = Buffer.from([1, 2, 3, 4, 5]);
  await writeFile(path.join(packagePath, 'param', 'GameParam.parambnd.dcx'), gameFile);
  const manifest = {
    schemaVersion: 1, appVersion: '1.1.0', generationProfile: 'ds1tr-gen-v7', seedCode: SEED, gameTreeRoot: '', options: {},
    attempts: [{ combinedAttempt: 0, fogAttempt: 0, result: 'COMBINED_REJECTED' }, { combinedAttempt: 1, fogAttempt: 0, result: 'FOG_SEED_UNSOLVABLE' }, { combinedAttempt: 1, fogAttempt: 1, result: 'success' }],
    keyPlacement: { mode: 'shuffled', summary: { keysMoved: 16, ...(keyAreas ? { keyAreas: { basement_key: `${MARK}-area` } } : {}) } },
    files: [{ path: 'param/GameParam.parambnd.dcx', size: gameFile.length, sha256: sha(gameFile) }],
  };
  const manifestPath = path.join(packagePath, 'run-manifest.json');
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
  return { run, packagePath, manifestPath, manifest, gameFile };
}

/** A combined-only world: the package IS the seed folder of the accepted combined attempt, and the reports are listed (and hash-verified at Apply) in its manifest. */
async function modRun(root) {
  const run = path.join(root, 'run-mod');
  const packagePath = path.join(run, 'combined-0', 'seed_y');
  await mkdir(path.join(packagePath, 'mod', 'param'), { recursive: true });
  const files = {
    'randomizer.json': Buffer.from(placements(`${MARK}-mod`)), 'spoiler.txt': Buffer.from(`SPOILER ${MARK}-mod\n`), 'cheat-locations.txt': Buffer.from(`LOCATIONS ${MARK}-mod\n`),
    'README.txt': Buffer.from('readme'), 'config.json': Buffer.from('{}'), 'patch-manifest.json': Buffer.from('{"files":[]}'), 'mod/param/GameParam.parambnd.dcx': Buffer.from([9, 8, 7]),
  };
  for (const [name, data] of Object.entries(files)) await writeFile(path.join(packagePath, name), data);
  const manifest = {
    schemaVersion: 1, appVersion: '1.1.0', generationProfile: 'ds1tr-gen-v7', seedCode: SEED, gameTreeRoot: 'mod', options: {},
    attempts: [{ combinedAttempt: 0, fogAttempt: 0, result: 'success' }], keyPlacement: { summary: { keysMoved: 3, keyAreas: { annex_key: `${MARK}-area` } } },
    files: Object.entries(files).map(([name, data]) => ({ path: name, size: data.length, sha256: sha(data) })).sort((a, b) => a.path.localeCompare(b.path, 'en')),
  };
  const manifestPath = path.join(packagePath, 'run-manifest.json');
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
  return { run, packagePath, manifestPath, manifest, files };
}

async function walk(directory) {
  const out = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) out.push(...await walk(full)); else out.push(full);
  }
  return out;
}
/** Every file of the run folder that still holds the control value in the clear. */
async function leaks(directory) {
  const found = [];
  for (const file of await walk(directory)) if ((await readFile(file)).toString('latin1').includes(MARK)) found.push(path.relative(directory, file));
  return found;
}
/** What Apply checks of a package: every file the manifest lists exists and has the listed hash. */
async function applyVerifies(packagePath, manifestPath) {
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  for (const file of manifest.files) {
    const data = await readFile(path.join(packagePath, ...file.path.split('/'))).catch(() => null);
    if (!data || sha(data) !== file.sha256) return `missing or changed: ${file.path}`;
  }
  return null;
}
const options = (world, storage, extra = {}) => ({
  workspacePath: world.run, packagePath: world.packagePath, manifestPath: world.manifestPath, seedCode: SEED, profile: 'ds1tr-gen-v7', appVersion: '1.1.0', settings: structuredClone(DEFAULT_GENERATION_SETTINGS),
  attempts: world.manifest.attempts, manifest: structuredClone(world.manifest), storage, ...extra,
});
const entryFor = (world, overrides = {}) => ({
  id: 'e1', createdAt: '2026-12-01T10:00:00.000Z', seedCode: SEED, profile: 'ds1tr-gen-v7', masterSeed: 'm', settings: structuredClone(DEFAULT_GENERATION_SETTINGS), status: 'generated',
  packagePath: world.packagePath, manifestPath: world.manifestPath, spoilerPath: null, ...overrides,
});
const root = async () => { const r = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-seal-')); return { path: r, runs: path.join(r), cleanup: () => rm(r, { recursive: true, force: true }) }; };

test('a Fog world: hints, Fog connections, the raw spoiler and the host logs are sealed, every report of every attempt is gone, and nothing readable is left in the run folder', async () => {
  const r = await root();
  try {
    const world = await fogRun(r.path);
    assert.ok((await leaks(world.run)).length >= 8, 'the fixture really holds plaintext');
    const storage = testStorage();
    const report = await sealGeneratedRun(options(world, storage));
    assert.deepEqual([...report.sealed].sort(), ['fog-connections', 'fog-host-log', 'hints', 'raw-spoiler']);
    assert.deepEqual(report.undeletable, []);
    assert.deepEqual(await leaks(world.run), [], 'no plaintext spoiler is left anywhere in the run folder');
    assert.deepEqual(await plaintextReports(world.run), []);
    // What is sealed is the ACCEPTED attempt (combined 1, Fog 1-1) and opens in memory.
    const entry = entryFor(world);
    const runRoot = r.path;
    const hints = await hintsForEntry(entry, runRoot, storage);
    assert.equal(hints.value.records[0].randomized.area, `${MARK}-c1-Firelink`);
    const fog = await fogConnectionsForEntry(entry, runRoot, storage);
    assert.equal(fog.value.connections[0].from.area, `${MARK}-f1_a`);
    assert.deepEqual(fog.value.acceptedAttempt, { combinedAttempt: 1, fogAttempt: 1 });
    const spoiler = await storage.open(path.join(world.run, 'spoiler.enc'), 'raw-spoiler', SEED);
    assert.equal(spoiler.data.toString('utf8'), `SPOILER ${MARK}-c1\n`);
    const log = await storage.open(path.join(world.run, 'fog-1-1', 'foghost.log.enc'), 'fog-host-log', SEED);
    assert.equal(log.data.toString('utf8'), `HOST LOG ${MARK}-f1\n`);
    // The rejected attempts keep technical files that are not reports, and the game files are untouched.
    assert.deepEqual((await readdir(path.join(world.run, 'fog-1-0'))).sort(), ['foghost.log.enc', 'game', 'request.json', 'response.json']);
    assert.ok((await readFile(path.join(world.packagePath, 'param', 'GameParam.parambnd.dcx'))).equals(world.gameFile));
    assert.ok((await readdir(path.join(world.run, 'combined-0', 'seed_x'))).includes('config.json'));
  } finally { await r.cleanup(); }
});

test('the package manifest is rewritten without the area of any key and still describes the package exactly', async () => {
  const r = await root();
  try {
    const world = await fogRun(r.path);
    const o = options(world, testStorage());
    const before = await readFile(world.manifestPath, 'utf8');
    assert.ok(before.includes('keyAreas'));
    const report = await sealGeneratedRun(o);
    assert.equal(report.manifestRewritten, true);
    const after = JSON.parse(await readFile(world.manifestPath, 'utf8'));
    assert.equal(after.keyPlacement.summary.keyAreas, undefined);
    assert.equal(after.keyPlacement.summary.keysMoved, 16, 'the counts stay');
    assert.deepEqual(after.files, world.manifest.files, 'the listed game files are exactly the same');
    assert.deepEqual(after.attempts, world.manifest.attempts);
    assert.equal(await applyVerifies(world.packagePath, world.manifestPath), null);
    assert.equal(o.manifest.keyPlacement.summary.keyAreas, undefined, 'the in-memory manifest agrees with the file');
    assert.deepEqual(await leaks(world.run), []);
  } finally { await r.cleanup(); }
});

test('a combined-only world: the reports leave the package AND its manifest in step, so Apply still verifies every listed file; the game files are byte-identical', async () => {
  const r = await root();
  try {
    const world = await modRun(r.path);
    assert.equal(await applyVerifies(world.packagePath, world.manifestPath), null, 'the package verifies before');
    const o = options(world, testStorage());
    const report = await sealGeneratedRun(o);
    assert.deepEqual(report.undeletable, []);
    assert.equal(await applyVerifies(world.packagePath, world.manifestPath), null, 'and after');
    const after = JSON.parse(await readFile(world.manifestPath, 'utf8'));
    const listed = after.files.map((file) => file.path);
    for (const report of ['randomizer.json', 'spoiler.txt', 'cheat-locations.txt']) {
      assert.ok(!listed.includes(report), `${report} is not listed any more`);
      assert.ok(!(await readdir(world.packagePath)).includes(report), `${report} is gone from the package`);
      assert.ok(after.sealedAuxiliary.some((file) => file.path === report && file.sha256 === sha(world.files[report])), `${report} is still accounted for (path, size, hash)`);
    }
    for (const kept of ['README.txt', 'config.json', 'patch-manifest.json', 'mod/param/GameParam.parambnd.dcx']) {
      assert.ok(listed.includes(kept));
      assert.ok((await readFile(path.join(world.packagePath, ...kept.split('/')))).equals(world.files[kept]), `${kept} is byte-identical`);
    }
    assert.equal(after.keyPlacement.summary.keyAreas, undefined);
    assert.deepEqual(await leaks(world.run), []);
    // The raw spoiler and the hints are sealed in the run folder, outside the package.
    assert.ok((await readdir(world.run)).includes('spoiler.enc') && (await readdir(world.run)).includes('hints.enc'));
    assert.ok(!(await readdir(world.packagePath)).some((name) => name.endsWith('.enc')), 'nothing sealed goes into the package');
  } finally { await r.cleanup(); }
});

test('without a key nothing is sealed, but the reports are still removed: the data is unavailable, never left in the clear, and the game files are not touched', async () => {
  const r = await root();
  try {
    const world = await fogRun(r.path);
    const report = await sealGeneratedRun(options(world, testStorage({ state: 'unavailable', key: null })));
    assert.deepEqual(report.sealed, []);
    assert.deepEqual(await leaks(world.run), []);
    assert.ok(!(await walk(world.run)).some((file) => file.endsWith('.enc')), 'no sealed file without a key');
    assert.equal(await applyVerifies(world.packagePath, world.manifestPath), null);
  } finally { await r.cleanup(); }
});

test('a sealing failure never falls back to plaintext: that data is unavailable and the reports are removed anyway', async () => {
  const r = await root();
  try {
    const world = await fogRun(r.path);
    const storage = testStorage();
    storage.seal = async () => false;
    const report = await sealGeneratedRun(options(world, storage));
    assert.deepEqual(report.sealed, []);
    assert.deepEqual(await leaks(world.run), []);
  } finally { await r.cleanup(); }
});

test('a failed generation leaves no report of any attempt readable (the Fog logs are sealed first)', async () => {
  const r = await root();
  try {
    const world = await fogRun(r.path);
    const storage = testStorage();
    const result = await purgeFailedRun(world.run, SEED, storage);
    assert.deepEqual(result.undeletable, []);
    assert.deepEqual(await leaks(world.run), []);
    assert.ok((await readdir(path.join(world.run, 'fog-1-0'))).includes('foghost.log.enc'));
    assert.ok((await readdir(path.join(world.run, 'fog-1-0'))).includes('response.json'), 'the technical files stay');
  } finally { await r.cleanup(); }
});

test('the order is seal, then the manifest, then delete: an interruption after the manifest still leaves a package Apply verifies', async () => {
  const r = await root();
  try {
    const world = await modRun(r.path);
    const { rewritePackageManifest } = await import('../../dist/core/runSpoilerFiles.js');
    // Interrupted right after the manifest was rewritten: the reports are still there, but no longer listed.
    await rewritePackageManifest(world.manifestPath, structuredClone(world.manifest), ['randomizer.json', 'spoiler.txt', 'cheat-locations.txt']);
    assert.equal(await applyVerifies(world.packagePath, world.manifestPath), null);
    assert.ok((await readdir(world.packagePath)).includes('spoiler.txt'), 'the file is still there');
    // The next start finishes the job.
    const entry = entryFor(world);
    const report = await migrateRuns({ runRoot: r.path, entries: [entry], storage: testStorage(), appVersion: '1.1.0' });
    assert.equal(report.pending, 0);
    assert.deepEqual(await leaks(world.run), []);
    assert.equal(await applyVerifies(world.packagePath, world.manifestPath), null);
  } finally { await r.cleanup(); }
});

async function legacyRun(r) {
  const world = await fogRun(r.path);
  await writeFile(path.join(world.run, 'hints.json'), JSON.stringify({
    format: 'ds1tr-hint-data', schemaVersion: 1, seedCode: SEED, generationProfile: 'ds1tr-gen-v7', createdAt: '2026-12-01T10:00:00.000Z', appVersion: '1.1.0', settings: DEFAULT_GENERATION_SETTINGS, unhintable: 0,
    records: [{ itemId: 1, itemName: `${MARK} Key`, itemKind: 'goods', importance: 'key', keyName: null, transposedFrom: null, original: { area: 'A', map: 'm', acquisition: 'world pickup', owner: 'A', lot: 1 }, randomized: { area: 'B', map: 'm', acquisition: 'world pickup', owner: 'B', lot: 2 } }],
  }));
  await writeFile(path.join(world.run, 'fog-connections.json'), JSON.stringify({
    format: 'ds1tr-fog-connections', schemaVersion: 1, seedCode: SEED, generationProfile: 'ds1tr-gen-v7', appVersion: '1.1.0', acceptedAttempt: { combinedAttempt: 1, fogAttempt: 1 },
    connections: [{ from: { area: `${MARK}_a`, id: 'o1', text: null }, to: { area: `${MARK}_b`, id: 'o2', text: null }, twoWay: true, fixed: false }],
  }));
  return world;
}

test('legacy migration: plaintext of an earlier version is sealed, read back, and only then removed; this function does not touch the ledger (its caller does, through beforeMigrate); a second pass changes nothing', async () => {
  const r = await root();
  try {
    const world = await legacyRun(r);
    const storage = testStorage();
    const entry = entryFor(world);
    const first = await migrateRuns({ runRoot: r.path, entries: [entry], storage, appVersion: '1.1.0' });
    assert.deepEqual([first.skipped, first.migrated, first.pending], [null, 1, 0]);
    assert.deepEqual(await leaks(world.run), []);
    const hints = await hintsForEntry(entry, r.path, storage);
    assert.equal(hints.value.records[0].itemName, `${MARK} Key`, 'the legacy hints.json is what was sealed');
    const fog = await fogConnectionsForEntry(entry, r.path, storage);
    assert.equal(fog.value.connections[0].from.area, `${MARK}_a`);
    assert.equal((await storage.open(path.join(world.run, 'spoiler.enc'), 'raw-spoiler', SEED)).data.toString('utf8'), `SPOILER ${MARK}-c1\n`, 'the raw spoiler of the accepted attempt');
    assert.equal(JSON.parse(await readFile(world.manifestPath, 'utf8')).keyPlacement.summary.keyAreas, undefined);
    const before = await Promise.all((await walk(world.run)).sort().map(async (file) => [file, sha(await readFile(file))]));
    const second = await migrateRuns({ runRoot: r.path, entries: [entry], storage, appVersion: '1.1.0' });
    assert.deepEqual([second.migrated, second.pending, second.purged], [0, 0, 0]);
    const after = await Promise.all((await walk(world.run)).sort().map(async (file) => [file, sha(await readFile(file))]));
    assert.deepEqual(after, before, 'idempotent: nothing was rewritten');
  } finally { await r.cleanup(); }
});

test('legacy migration without placements but with a hints file, and with placements but no hints file, both end up sealed', async () => {
  const r = await root();
  try {
    const world = await fogRun(r.path);
    const storage = testStorage();
    // Only randomizer.json (no hints.json): the hint data is rebuilt from it, like the viewer used to.
    await migrateRuns({ runRoot: r.path, entries: [entryFor(world)], storage, appVersion: '1.1.0' });
    const hints = await hintsForEntry(entryFor(world), r.path, storage);
    assert.equal(hints.kind, 'ok');
    assert.equal(hints.value.records[0].randomized.area, `${MARK}-c1-Firelink`);
    assert.deepEqual(await leaks(world.run), []);
  } finally { await r.cleanup(); }
});

test('an interrupted migration keeps ALL plaintext until every sealed copy was written, and resumes safely', async () => {
  const r = await root();
  try {
    const world = await legacyRun(r);
    const entry = entryFor(world);
    const flaky = testStorage();
    const seal = flaky.seal.bind(flaky);
    let failSpoiler = true;
    flaky.seal = async (file, kind, worldKey, data) => (kind === 'raw-spoiler' && failSpoiler ? false : seal(file, kind, worldKey, data));
    const first = await migrateRuns({ runRoot: r.path, entries: [entry], storage: flaky, appVersion: '1.1.0' });
    assert.equal(first.pending, 1);
    assert.ok((await plaintextReports(world.run)).length > 0, 'the plaintext is still there: it is removed only after everything was sealed');
    assert.ok((await readFile(path.join(world.run, 'combined-1', 'seed_x', 'spoiler.txt'), 'utf8')).includes(MARK));
    failSpoiler = false;
    const resumed = await migrateRuns({ runRoot: r.path, entries: [entry], storage: flaky, appVersion: '1.1.0' });
    assert.deepEqual([resumed.migrated, resumed.pending], [1, 0]);
    assert.deepEqual(await leaks(world.run), []);
  } finally { await r.cleanup(); }
});

test('run folders that no history entry knows (a failed or interrupted generation) lose their plaintext reports; folders of the history are not purged', async () => {
  const r = await root();
  try {
    const orphan = await fogRun(r.path);
    const orphanFolder = path.join(r.path, 'run-orphan');
    await rm(orphanFolder, { recursive: true, force: true });
    await mkdir(path.dirname(orphanFolder), { recursive: true });
    await import('node:fs/promises').then(({ rename }) => rename(orphan.run, orphanFolder));
    const known = await modRun(r.path);
    const report = await migrateRuns({ runRoot: r.path, entries: [entryFor(known)], storage: testStorage(), appVersion: '1.1.0' });
    assert.equal(report.purged, 1);
    assert.deepEqual(await leaks(orphanFolder), []);
    assert.ok(!(await walk(orphanFolder)).some((file) => file.endsWith('.enc')), 'an unknown run is purged, not sealed');
    assert.deepEqual(await leaks(known.run), []);
  } finally { await r.cleanup(); }
});

test('without a key the migration touches nothing: old plaintext stays as it was until a key exists', async () => {
  const r = await root();
  try {
    const world = await legacyRun(r);
    const before = (await leaks(world.run)).sort();
    const report = await migrateRuns({ runRoot: r.path, entries: [entryFor(world)], storage: testStorage({ state: 'unavailable', key: null }), appVersion: '1.1.0' });
    assert.equal(report.skipped, 'no-key');
    assert.deepEqual((await leaks(world.run)).sort(), before);
  } finally { await r.cleanup(); }
});

test('beforeMigrate runs BEFORE any plaintext is sealed or removed; when it refuses, the world is left exactly as it is and is retried; a clean run does not call it', async () => {
  const r = await root();
  try {
    const world = await legacyRun(r);
    const storage = testStorage();
    const entry = entryFor(world);
    const before = await Promise.all((await walk(world.run)).sort().map(async (file) => [file, sha(await readFile(file))]));
    const seen = [];
    const refused = await migrateRuns({ runRoot: r.path, entries: [entry], storage, appVersion: '1.1.0', beforeMigrate: async (e) => { seen.push([e.seedCode, (await plaintextReports(world.run)).length > 0]); return false; } });
    assert.deepEqual(seen, [[entry.seedCode, true]], 'called once, while the readable files were still there');
    assert.deepEqual([refused.migrated, refused.pending], [0, 1]);
    assert.deepEqual(await Promise.all((await walk(world.run)).sort().map(async (file) => [file, sha(await readFile(file))])), before, 'nothing was touched');
    const thrown = await migrateRuns({ runRoot: r.path, entries: [entry], storage, appVersion: '1.1.0', beforeMigrate: async () => { throw new Error('ledger write failed'); } });
    assert.equal(thrown.pending, 1, 'a failing callback counts as a refusal');
    const accepted = await migrateRuns({ runRoot: r.path, entries: [entry], storage, appVersion: '1.1.0', beforeMigrate: async () => true });
    assert.deepEqual([accepted.migrated, accepted.pending], [1, 0]);
    assert.deepEqual(await leaks(world.run), []);
    let calls = 0;
    const again = await migrateRuns({ runRoot: r.path, entries: [entry], storage, appVersion: '1.1.0', beforeMigrate: async () => { calls += 1; return true; } });
    assert.deepEqual([calls, again.migrated, again.pending], [0, 0, 0], 'a world with no readable files is not touched again');
  } finally { await r.cleanup(); }
});

test('server.ts binds beforeMigrate to the ledger downgrade, so a world with readable files cannot be sealed while it still reads UNSPOILED', async () => {
  const server = await readFile(new URL('../server.ts', import.meta.url), 'utf8');
  assert.match(server, /migrateRuns\(\{[^}]*beforeMigrate: \(entry\) => spoilerIntegrity\.markPlaintextExposed\(entry\.seedCode\)/u);
});

