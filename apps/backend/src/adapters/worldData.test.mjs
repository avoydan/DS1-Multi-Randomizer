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
  compactRuntimeWorldDataId, compactRuntimeWorldDataManifest, hashWorldDataContent, prepareWorldData, upstreamV7WorldDataManifest, verifyWorldDataRoot,
  worldDataManifest,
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

test('the base manifest is the 59 files FogHost reads: 19 derived from the game, 40 that exist upstream (and are rebuilt locally or bundled, never fetched)', async () => {
  assert.equal(worldDataManifest.length, 59);
  assert.equal(new Set(worldDataManifest.map((entry) => entry.path)).size, 59);
  assert.equal(worldDataManifest.filter((entry) => entry.origin === 'game').length, 19);
  assert.equal(worldDataManifest.filter((entry) => entry.origin === 'upstream').length, 40);
  for (const entry of worldDataManifest.filter((e) => e.origin === 'game')) assert.ok(entry.kind === 'map' || entry.kind === 'param');
  for (const entry of worldDataManifest.filter((e) => e.origin === 'upstream')) assert.ok(['event', 'talk', 'layout', 'fog-annotations'].includes(entry.kind));
});

test('the manifest equals the hash manifest compiled into FogHost (tools/fog-host/src/DataRoot.cs)', async () => {
  const source = await readFile(new URL('../../../../tools/fog-host/src/DataRoot.cs', import.meta.url), 'utf8');
  const hostEntries = [...source.matchAll(/new\("([^"]+)", "([0-9a-f]{64})", (true|false)\)/gu)].map((m) => `${m[1]}|${m[2]}|${m[3]}`);
  assert.equal(hostEntries.length, 59);
  assert.deepEqual(worldDataManifest.map((entry) => `${entry.path}|${entry.sha256}|${entry.text}`).sort(), [...hostEntries].sort());
});

test('the Compact runtime has 58 offline inputs and no supported manifest contains a file that only exists upstream', () => {
  assert.equal(worldDataManifest.length, 59);
  assert.equal(worldDataManifest.filter((entry) => entry.origin === 'upstream').length, 40);
  assert.equal(compactRuntimeWorldDataManifest.length, 58);
  assert.equal(compactRuntimeWorldDataManifest.filter((entry) => entry.origin === 'game').length, 19);
  assert.equal(compactRuntimeWorldDataManifest.filter((entry) => entry.origin === 'reconstructed').length, 39);
  assert.equal(compactRuntimeWorldDataManifest.filter((entry) => entry.origin === 'upstream').length, 0);
  assert.ok(!compactRuntimeWorldDataManifest.some((entry) => entry.path === 'dist/fog.txt'));
  assert.match(compactRuntimeWorldDataId, /^[0-9a-f]{16}$/u);
  assert.equal(upstreamV7WorldDataManifest.length, 59);
  assert.equal(upstreamV7WorldDataManifest.filter((entry) => entry.origin === 'upstream').length, 0, 'the v7 manifest bundles fog.txt and rebuilds the rest locally');
});

test('a world-data export that names the retired legacy cache no longer exists', async () => {
  const module = await import('../../dist/adapters/worldData.js');
  assert.equal('worldDataId' in module, false, 'the id of the 59-file upstream set (legacy cache f394fa536ba9b66d) is gone');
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
    // A set that needs a file which exists only upstream cannot be satisfied locally: it fails, and still never reaches for the network.
    const upstreamOnly = await prepareWorldData({ cacheRoot: await dir(), pristineDirectory: await pristineWith(), manifest: worldDataManifest, id: 'upstream-only-set' });
    assert.equal(upstreamOnly.ok, false);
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

test('a manifest that still needs a file that exists only upstream is refused with a plain failure: nothing is fetched, nothing is installed, no legacy code is reported', async () => {
  const cache = await dir();
  const result = await prepareWorldData({ cacheRoot: cache, pristineDirectory: await pristineWith(), manifest: worldDataManifest, id: 'upstream-only-set', reconstructFiles: async () => undefined });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'WORLD_DATA_GAME_VERSION', 'the first unsatisfiable file is reported; there is no special "legacy unavailable" outcome any more');
  assert.doesNotMatch(result.userMessage, /internet|GitHub|dist\/|sha256|legacy|older Fog data/iu);
  assert.deepEqual(await readdir(cache), [], 'no cache folder and no temporary leftovers');
});

test('a leftover cache of a retired profile (for example the 0.43.0 folder f394fa536ba9b66d) is neither read nor touched nor required', async () => {
  const cache = await dir();
  const orphan = path.join(cache, 'f394fa536ba9b66d');
  await mkdir(path.join(orphan, 'dist'), { recursive: true });
  await writeFile(path.join(orphan, 'dist', 'fog.txt'), 'old upstream data');
  const result = await prepareWorldData(await localOptions(cache, await pristineWith()));
  assert.equal(result.ok, true, 'a fresh set is prepared locally whether or not the orphan exists');
  assert.equal(await readFile(path.join(orphan, 'dist', 'fog.txt'), 'utf8'), 'old upstream data', 'the orphan is left exactly as it was');
  assert.deepEqual((await readdir(cache)).sort(), ['f394fa536ba9b66d', 'test-set']);
  const empty = await dir();
  assert.equal((await prepareWorldData(await localOptions(empty, await pristineWith()))).ok, true, 'and the same set is prepared when no legacy cache ever existed (a fresh machine)');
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
