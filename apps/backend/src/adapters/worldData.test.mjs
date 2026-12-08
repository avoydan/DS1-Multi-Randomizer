import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  compactRuntimeWorldDataId, compactRuntimeWorldDataManifest, hashWorldDataContent, prepareWorldData, verifyWorldDataRoot,
  worldDataId, worldDataManifest,
} from '../../dist/adapters/worldData.js';

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const dir = () => mkdtemp(path.join(os.tmpdir(), 'ds1tr-worlddata-'));

// Synthetic data: two files derived from the game, one file that ships with the application, one rebuilt locally.
const GAME_FILE_A = Buffer.from('map-a');
const GAME_FILE_B = Buffer.from('param-b');
const BUNDLED = Buffer.from('bundled-line1\nbundled-line2\n');
const RECONSTRUCTED = Buffer.from('event-common');
const localManifest = [
  { path: 'dist/DS1R/map/MapStudio/m10_00_00_00.msb', sha256: sha(GAME_FILE_A), text: false, size: 5, kind: 'map', origin: 'game', gamePath: 'map/MapStudio/m10_00_00_00.msb' },
  { path: 'dist/DS1R/param/GameParam/GameParam.parambnd.dcx', sha256: sha(GAME_FILE_B), text: false, size: 7, kind: 'param', origin: 'game', gamePath: 'param/GameParam/GameParam.parambnd.dcx' },
  { path: 'dist/DS1R/event/common.emevd.dcx', sha256: sha(RECONSTRUCTED), text: false, size: 12, kind: 'event', origin: 'reconstructed' },
  { path: 'dist/fog.txt', sha256: sha(BUNDLED), text: true, size: 28, kind: 'fog-annotations', origin: 'bundled', bundledPath: 'tools/fog-host/upstream/fog.txt' },
];
// The legacy shape: the same files, but three of them exist only upstream (they are never fetched, never bundled).
const LEGACY_FILES = {
  'dist/DS1R/event/common.emevd.dcx': Buffer.from('event-common'),
  'dist/DS1R/script/talk/m10_00_00_00.talkesdbnd.dcx': Buffer.from('talk-10'),
  'dist/fog.txt': Buffer.from('line1\nline2\n'),
};
const legacyManifest = [
  localManifest[0],
  localManifest[1],
  { path: 'dist/DS1R/event/common.emevd.dcx', sha256: sha(LEGACY_FILES['dist/DS1R/event/common.emevd.dcx']), text: false, size: 12, kind: 'event', origin: 'upstream' },
  { path: 'dist/DS1R/script/talk/m10_00_00_00.talkesdbnd.dcx', sha256: sha(LEGACY_FILES['dist/DS1R/script/talk/m10_00_00_00.talkesdbnd.dcx']), text: false, size: 7, kind: 'talk', origin: 'upstream' },
  { path: 'dist/fog.txt', sha256: sha(LEGACY_FILES['dist/fog.txt']), text: true, size: 12, kind: 'fog-annotations', origin: 'upstream' },
];

async function pristineWith(overrides = {}) {
  const root = await dir();
  const files = { 'map/MapStudio/m10_00_00_00.msb': GAME_FILE_A, 'param/GameParam/GameParam.parambnd.dcx': GAME_FILE_B, ...overrides };
  for (const [relative, content] of Object.entries(files)) {
    if (content === null) continue;
    await mkdir(path.dirname(path.join(root, relative)), { recursive: true });
    await writeFile(path.join(root, relative), content);
  }
  return root;
}

async function bundledRootWith(content = BUNDLED) {
  const root = await dir();
  await mkdir(path.join(root, 'tools', 'fog-host', 'upstream'), { recursive: true });
  await writeFile(path.join(root, 'tools', 'fog-host', 'upstream', 'fog.txt'), content);
  return root;
}

/** The local builder stand-in: writes the one reconstructed file, counts its runs. */
function reconstructor(content = RECONSTRUCTED) {
  const state = { runs: 0, args: [] };
  state.reconstructFiles = async (inputRoot, outputRoot) => {
    state.runs += 1;
    state.args.push([inputRoot, outputRoot]);
    const target = path.join(outputRoot, 'dist', 'DS1R', 'event', 'common.emevd.dcx');
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  };
  return state;
}

async function localOptions(cacheRoot, pristineDirectory, extra = {}) {
  return { cacheRoot, pristineDirectory, manifest: localManifest, id: 'test-set', bundledRoot: await bundledRootWith(), reconstructFiles: reconstructor().reconstructFiles, ...extra };
}

/** Writes a complete legacy data root straight into the cache, the way a pre-existing local cache looks. */
async function seedLegacyCache(cacheRoot, id = 'legacy-set') {
  const root = path.join(cacheRoot, id);
  const files = { ...LEGACY_FILES, 'dist/DS1R/map/MapStudio/m10_00_00_00.msb': GAME_FILE_A, 'dist/DS1R/param/GameParam/GameParam.parambnd.dcx': GAME_FILE_B };
  for (const [relative, content] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, relative)), { recursive: true });
    await writeFile(path.join(root, relative), content);
  }
  return root;
}

test('the real manifest is the 59 files FogHost reads: 19 derived from the game, 40 only in the pinned upstream commit', async () => {
  assert.equal(worldDataManifest.length, 59);
  assert.equal(new Set(worldDataManifest.map((entry) => entry.path)).size, 59);
  assert.equal(worldDataManifest.filter((entry) => entry.origin === 'game').length, 19);
  assert.equal(worldDataManifest.filter((entry) => entry.origin === 'upstream').length, 40);
  for (const entry of worldDataManifest.filter((e) => e.origin === 'game')) assert.ok(entry.kind === 'map' || entry.kind === 'param');
  for (const entry of worldDataManifest.filter((e) => e.origin === 'upstream')) assert.ok(['event', 'talk', 'layout', 'fog-annotations'].includes(entry.kind));
  assert.match(worldDataId, /^[0-9a-f]{16}$/u);
});

test('the manifest equals the hash manifest compiled into FogHost (tools/fog-host/src/DataRoot.cs)', async () => {
  const source = await readFile(new URL('../../../../tools/fog-host/src/DataRoot.cs', import.meta.url), 'utf8');
  const hostEntries = [...source.matchAll(/new\("([^"]+)", "([0-9a-f]{64})", (true|false)\)/gu)].map((m) => `${m[1]}|${m[2]}|${m[3]}`);
  assert.equal(hostEntries.length, 59);
  assert.deepEqual(worldDataManifest.map((entry) => `${entry.path}|${entry.sha256}|${entry.text}`).sort(), [...hostEntries].sort());
});

test('the Compact runtime has 58 offline inputs while v1/v2 retain the pinned 59-file manifest', () => {
  assert.equal(worldDataManifest.length, 59);
  assert.equal(worldDataManifest.filter((entry) => entry.origin === 'upstream').length, 40);
  assert.equal(compactRuntimeWorldDataManifest.length, 58);
  assert.equal(compactRuntimeWorldDataManifest.filter((entry) => entry.origin === 'game').length, 19);
  assert.equal(compactRuntimeWorldDataManifest.filter((entry) => entry.origin === 'reconstructed').length, 39);
  assert.equal(compactRuntimeWorldDataManifest.filter((entry) => entry.origin === 'upstream').length, 0);
  assert.ok(!compactRuntimeWorldDataManifest.some((entry) => entry.path === 'dist/fog.txt'));
  assert.match(compactRuntimeWorldDataId, /^[0-9a-f]{16}$/u);
});

test('text content is hashed after CRLF normalization, binary content as is', () => {
  assert.equal(hashWorldDataContent(Buffer.from('a\r\nb\r\n'), true), hashWorldDataContent(Buffer.from('a\nb\n'), true));
  assert.notEqual(hashWorldDataContent(Buffer.from('a\r\nb\r\n'), false), hashWorldDataContent(Buffer.from('a\nb\n'), false));
});

test('preparing world data never touches the network: not fetch, not http, not https, not a raw socket', async () => {
  const touched = [];
  const original = { fetch: globalThis.fetch, http: http.request, httpGet: http.get, https: https.request, httpsGet: https.get, connect: net.connect, createConnection: net.createConnection };
  const trap = (name) => () => { touched.push(name); throw new Error(`network access is forbidden in this test (${name})`); };
  globalThis.fetch = trap('fetch');
  http.request = trap('http.request'); http.get = trap('http.get');
  https.request = trap('https.request'); https.get = trap('https.get');
  net.connect = trap('net.connect'); net.createConnection = trap('net.createConnection');
  try {
    const local = await prepareWorldData(await localOptions(await dir(), await pristineWith()));
    assert.equal(local.ok, true);
    const legacyCold = await prepareWorldData({ cacheRoot: await dir(), pristineDirectory: await pristineWith(), manifest: legacyManifest, id: 'legacy-set' });
    assert.equal(legacyCold.ok, false);
    const cache = await dir();
    await seedLegacyCache(cache);
    const legacyWarm = await prepareWorldData({ cacheRoot: cache, pristineDirectory: await pristineWith(), manifest: legacyManifest, id: 'legacy-set' });
    assert.equal(legacyWarm.ok, true);
  } finally {
    globalThis.fetch = original.fetch;
    http.request = original.http; http.get = original.httpGet;
    https.request = original.https; https.get = original.httpsGet;
    net.connect = original.connect; net.createConnection = original.createConnection;
  }
  assert.deepEqual(touched, []);
});

test('cache miss: game files are copied from the pristine snapshot, bundled files from the application, the rest is built locally', async () => {
  const cache = await dir();
  const pristine = await pristineWith();
  const builder = reconstructor();
  const events = [];
  const result = await prepareWorldData(await localOptions(cache, pristine, { reconstructFiles: builder.reconstructFiles, onProgress: (p) => events.push(p) }));
  assert.equal(result.ok, true);
  assert.equal(result.reused, false);
  assert.equal('downloaded' in result, false, 'the result has no notion of a download any more');
  assert.equal(result.derived, 4);
  assert.equal(result.root, path.join(cache, 'test-set'));
  assert.equal(builder.runs, 1);
  assert.equal(builder.args[0][0], pristine);
  assert.equal(path.dirname(builder.args[0][1]), cache);
  assert.match(path.basename(builder.args[0][1]), /^\.preparing-/u);
  assert.deepEqual(await verifyWorldDataRoot(result.root, localManifest), { ok: true, missing: [], altered: [], unexpected: [] });
  assert.ok(events.length > 2 && events.at(-1).fraction === 1 && events.every((e) => !/FogMod|dist|sha|\.NET|download/iu.test(e.message)), 'progress text is plain language and never mentions a download');
  assert.deepEqual((await readdir(cache)).sort(), ['test-set'], 'no temporary folder is left behind');
});

test('legacy Seed Codes: a complete verified local cache is reused; a cold, partial or damaged cache is refused and left untouched', async () => {
  const cold = await dir();
  const pristine = await pristineWith();
  const legacy = (cache) => prepareWorldData({ cacheRoot: cache, pristineDirectory: pristine, manifest: legacyManifest, id: 'legacy-set' });

  const missing = await legacy(cold);
  assert.equal(missing.ok, false);
  assert.equal(missing.code, 'WORLD_DATA_LEGACY_UNAVAILABLE');
  assert.match(missing.userMessage, /never downloaded/u);
  assert.doesNotMatch(missing.userMessage, /internet|GitHub|Retry|dist\/|sha256/iu);
  assert.deepEqual(await readdir(cold), [], 'a cold request does not create or repair a cache');

  const cache = await dir();
  const root = await seedLegacyCache(cache);
  const reused = await legacy(cache);
  assert.equal(reused.ok, true);
  assert.equal(reused.reused, true);
  assert.equal(reused.root, root);

  await rm(path.join(root, 'dist', 'DS1R', 'script', 'talk', 'm10_00_00_00.talkesdbnd.dcx'));
  const partial = await legacy(cache);
  assert.equal(partial.ok, false);
  assert.equal(partial.code, 'WORLD_DATA_LEGACY_UNAVAILABLE');
  assert.match(partial.technical, /missing dist\/DS1R\/script\/talk\/m10_00_00_00\.talkesdbnd\.dcx/u);

  await writeFile(path.join(root, 'dist', 'fog.txt'), 'corrupt');
  const corrupted = await legacy(cache);
  assert.equal(corrupted.ok, false);
  assert.equal(corrupted.code, 'WORLD_DATA_LEGACY_UNAVAILABLE');
  assert.match(corrupted.technical, /altered dist\/fog\.txt/u);
  assert.equal(await readFile(path.join(root, 'dist', 'fog.txt'), 'utf8'), 'corrupt', 'an invalid legacy cache is not repaired or replaced');
  assert.deepEqual((await readdir(cache)).sort(), ['legacy-set'], 'no staging folder is created for a legacy request');
});

test('reconstructed inputs are built locally from the verified pristine snapshot', async () => {
  const cache = await dir();
  const pristine = await dir();
  const content = Buffer.from('locally reconstructed input');
  const reconstructedManifest = [{
    path: 'dist/DS1R/event/common.emevd.dcx', sha256: sha(content), text: false, size: content.length,
    kind: 'event', origin: 'reconstructed',
  }];
  const builder = reconstructor(content);
  const result = await prepareWorldData({ cacheRoot: cache, pristineDirectory: pristine, manifest: reconstructedManifest, id: 'compact-local-test', reconstructFiles: builder.reconstructFiles });
  assert.equal(result.ok, true);
  assert.equal(result.derived, 1);
  assert.equal(builder.args[0][0], pristine);
  assert.deepEqual(await verifyWorldDataRoot(result.root, reconstructedManifest), { ok: true, missing: [], altered: [], unexpected: [] });
});

test('cache hit: a verified cache is used without any game read', async () => {
  const cache = await dir();
  const pristine = await pristineWith();
  const options = await localOptions(cache, pristine);
  assert.equal((await prepareWorldData(options)).ok, true);
  const builder = reconstructor();
  const again = await prepareWorldData({ ...options, pristineDirectory: '/does/not/exist', reconstructFiles: builder.reconstructFiles });
  assert.equal(again.ok, true);
  assert.equal(again.reused, true);
  assert.equal(builder.runs, 0);
});

test('a corrupted local cache is rebuilt: damaged or missing files are derived again and stray files are dropped', async () => {
  const cache = await dir();
  const pristine = await pristineWith();
  const options = await localOptions(cache, pristine);
  const first = await prepareWorldData(options);
  await writeFile(path.join(first.root, 'dist', 'DS1R', 'event', 'common.emevd.dcx'), 'tampered');
  await rm(path.join(first.root, 'dist', 'DS1R', 'param', 'GameParam', 'GameParam.parambnd.dcx'));
  await writeFile(path.join(first.root, 'dist', 'DS1R', 'event', 'extra.emevd.dcx'), 'unexpected');
  const builder = reconstructor();
  const rebuilt = await prepareWorldData({ ...options, reconstructFiles: builder.reconstructFiles });
  assert.equal(rebuilt.ok, true);
  assert.equal(rebuilt.reused, false);
  assert.equal(builder.runs, 1);
  assert.equal(rebuilt.derived, 2, 'the missing game file and the tampered reconstructed file; the intact bundled file is kept');
  assert.deepEqual(await verifyWorldDataRoot(rebuilt.root, localManifest), { ok: true, missing: [], altered: [], unexpected: [] });
  assert.deepEqual((await readdir(cache)).sort(), ['test-set']);
});

test('a prepared set that fails verification is refused with a plain message; nothing is installed', async () => {
  const cache = await dir();
  const result = await prepareWorldData(await localOptions(cache, await pristineWith(), { reconstructFiles: reconstructor(Buffer.from('not the expected content')).reconstructFiles }));
  assert.equal(result.ok, false);
  assert.equal(result.code, 'WORLD_DATA_RECONSTRUCTION_FAILED');
  assert.match(result.technical, /altered dist\/DS1R\/event\/common\.emevd\.dcx/u);
  assert.doesNotMatch(result.userMessage, /internet|download|dist\/|sha256/iu);
  assert.deepEqual(await readdir(cache), [], 'no cache folder and no temporary leftovers');
});

test('a missing application file and a damaged application file are reported as such', async () => {
  const missingRoot = await dir();
  const missing = await prepareWorldData(await localOptions(await dir(), await pristineWith(), { bundledRoot: missingRoot }));
  assert.equal(missing.ok, false);
  assert.equal(missing.code, 'WORLD_DATA_RECONSTRUCTION_FAILED');
  assert.match(missing.technical, /Cannot read the bundled tools\/fog-host\/upstream\/fog\.txt/u);
  const damaged = await prepareWorldData(await localOptions(await dir(), await pristineWith(), { bundledRoot: await bundledRootWith(Buffer.from('tampered')) }));
  assert.equal(damaged.ok, false);
  assert.equal(damaged.code, 'WORLD_DATA_RECONSTRUCTION_FAILED');
  assert.match(damaged.technical, /does not match the pinned content/u);
});

test('a missing source game file and an unsupported game build are distinct, plain-language failures', async () => {
  const missing = await prepareWorldData(await localOptions(await dir(), await pristineWith({ 'param/GameParam/GameParam.parambnd.dcx': null })));
  assert.equal(missing.ok, false);
  assert.equal(missing.code, 'WORLD_DATA_GAME_FILES');
  assert.match(missing.userMessage, /Verify the game files in Steam/u);
  const other = await prepareWorldData(await localOptions(await dir(), await pristineWith({ 'map/MapStudio/m10_00_00_00.msb': Buffer.from('another build') })));
  assert.equal(other.ok, false);
  assert.equal(other.code, 'WORLD_DATA_GAME_VERSION');
  assert.match(other.userMessage, /not supported/u);
  assert.match(other.technical, /map\/MapStudio\/m10_00_00_00\.msb does not match/u);
});

test('concurrent requests for the same cache share one preparation', async () => {
  const cache = await dir();
  const pristine = await pristineWith();
  const builder = reconstructor();
  const options = await localOptions(cache, pristine, { reconstructFiles: builder.reconstructFiles });
  const [a, b] = await Promise.all([prepareWorldData(options), prepareWorldData(options)]);
  assert.equal(a.ok && b.ok, true);
  assert.equal(builder.runs, 1);
});

test('the live installation is only read: preparation writes nothing outside the cache', async () => {
  const cache = await dir();
  const pristine = await pristineWith();
  const before = (await readdir(pristine, { recursive: true })).sort();
  assert.equal((await prepareWorldData(await localOptions(cache, pristine))).ok, true);
  assert.deepEqual((await readdir(pristine, { recursive: true })).sort(), before);
});
