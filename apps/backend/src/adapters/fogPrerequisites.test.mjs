import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { defaultFogHostExecutable, resolveFogPrerequisites, worldDataOptionsForProfile } from '../../dist/adapters/fogPrerequisites.js';
import * as fogPrerequisitesModule from '../../dist/adapters/fogPrerequisites.js';
import { compactRuntimeWorldDataId, compactRuntimeWorldDataManifest, compactRuntimeWorldDataV2Id, compactRuntimeWorldDataV3Id, upstreamV7WorldDataId, upstreamV7WorldDataManifest } from '../../dist/adapters/worldData.js';
import { resolveGenerationProfile, supportedGenerationProfiles } from '../../dist/core/generationProfiles.js';

const tmp = () => mkdtemp(path.join(os.tmpdir(), 'ds1tr-fogprereq-'));
const compactRuntime = { hostVersion: '0.6.0', schemaVersion: 3, annotationSource: 'compact-v1' };
const retiredRuntime = { hostVersion: '0.5.0', schemaVersion: 2, annotationSource: 'legacy-fogmod' };

async function fakeHost() {
  const dir = await tmp();
  const host = path.join(dir, 'FogHost.exe');
  await writeFile(host, 'not really an executable');
  return host;
}

async function fakeDataRoot() {
  const root = await tmp();
  await mkdir(path.join(root, 'dist', 'DS1R', 'event'), { recursive: true });
  await mkdir(path.join(root, 'dist', 'DS1R', 'map', 'MapStudio'), { recursive: true });
  await writeFile(path.join(root, 'dist', 'DS1R', 'event', 'common.emevd.dcx'), 'x');
  await writeFile(path.join(root, 'dist', 'DS1R', 'event', 'm10_00_00_00.emevd.dcx'), 'x');
  await writeFile(path.join(root, 'dist', 'DS1R', 'map', 'MapStudio', 'm10_00_00_00.msb'), 'x');
  return root;
}

test('without a way to prepare the data nothing is resolved', async () => {
  assert.equal(await resolveFogPrerequisites('ENGLISH', {}), null);
});

test('normal use: the data root comes from the application preparation, nothing is configured by the person', async () => {
  const host = await fakeHost();
  const root = await fakeDataRoot();
  const seen = [];
  const result = await resolveFogPrerequisites('ENGLISH', { DS1TR_FOG_HOST: host }, {
    pristineDirectory: 'C:\\pristine', fogRuntime: compactRuntime,
    cacheRoot: 'C:\\cache',
    prepare: async (options) => { seen.push(options); return { ok: true, root, reused: true, derived: 0 }; },
    // The Compact projection needs a real host: this test stops before it, so only the options that were handed to the preparation matter.
  }).catch((error) => ({ thrown: error }));
  assert.deepEqual(seen.map((o) => [o.pristineDirectory, o.cacheRoot]), [['C:\\pristine', 'C:\\cache']]);
  assert.equal('allowUpstreamDownloads' in seen[0], false, 'the preparation options carry no download switch');
  assert.equal(seen[0].manifest, compactRuntimeWorldDataManifest);
  assert.equal(seen[0].id, compactRuntimeWorldDataId);
  assert.equal(typeof seen[0].reconstructFiles, 'function');
  // The host is a placeholder file, so reading the projection fails closed with a plain failure, never with a stale data root.
  assert.ok('failure' in result || 'thrown' in result);
});

test('no distribution value changes what is prepared: the build flavor has no say in world data', async () => {
  const host = await fakeHost();
  const root = await fakeDataRoot();
  const preparations = [];
  for (const distribution of ['github', 'nexus', 'invalid', undefined]) {
    const seen = [];
    await resolveFogPrerequisites('ENGLISH', { DS1TR_FOG_HOST: host, ...(distribution ? { DS1TR_DISTRIBUTION: distribution } : {}) }, {
      pristineDirectory: 'C:\\pristine', fogRuntime: compactRuntime,
      prepare: async (options) => { seen.push(options); return { ok: true, root, reused: true, derived: 0 }; },
    });
    preparations.push(JSON.stringify(seen[0], (key, value) => (typeof value === 'function' ? 'function' : value)));
  }
  assert.equal(new Set(preparations).size, 1, 'the same options for every distribution value');
});

test('world-data preflight selects the Seed Code profile and every supported profile prepares its own complete, locally obtainable set', () => {
  const v3 = resolveGenerationProfile('ds1tr-gen-v3');
  const v5 = resolveGenerationProfile('ds1tr-gen-v5');
  const v6 = resolveGenerationProfile('ds1tr-gen-v6');
  const v7 = resolveGenerationProfile('ds1tr-gen-v7');
  assert.ok(v3 && v5 && v6 && v7);
  const env = { DS1TR_FOG_HOST: 'C:\\FogHost.exe' };
  const compact = worldDataOptionsForProfile(v3, 'C:\\Pristine', env, 'C:\\Cache');
  assert.equal(compact.id, compactRuntimeWorldDataId);
  assert.equal(compact.manifest, compactRuntimeWorldDataManifest);
  assert.equal(typeof compact.reconstructFiles, 'function');
  assert.equal('allowUpstreamDownloads' in compact, false);
  const compactV2 = worldDataOptionsForProfile(v5, 'C:\\Pristine', env, 'C:\\Cache');
  assert.equal(compactV2.id, compactRuntimeWorldDataV2Id);
  assert.equal(compactV2.id, v5.fogEngine.worldDataId);
  assert.equal(compactV2.manifest, compactRuntimeWorldDataManifest);
  const compactV3 = worldDataOptionsForProfile(v6, 'C:\\Pristine', env, 'C:\\Cache');
  assert.equal(compactV3.id, compactRuntimeWorldDataV3Id);
  assert.equal(compactV3.id, v6.fogEngine.worldDataId, 'v6 reads its own prepared world data, never the v5 one');
  assert.notEqual(compactV3.id, compactRuntimeWorldDataV2Id);
  const upstream = worldDataOptionsForProfile(v7, 'C:\\Pristine', env, 'C:\\Cache');
  assert.equal(upstream.id, upstreamV7WorldDataId);
  assert.equal(upstream.id, v7.fogEngine.worldDataId);
  assert.equal(upstream.manifest, upstreamV7WorldDataManifest);
  // Nothing a supported profile prepares may need a file that only exists in FogMod's repository: all of it is game data, reconstructed locally or bundled.
  for (const id of supportedGenerationProfiles()) {
    const options = worldDataOptionsForProfile(resolveGenerationProfile(id), 'C:\\Pristine', env, 'C:\\Cache');
    assert.ok(Array.isArray(options.manifest) && options.manifest.length > 0 && typeof options.id === 'string', `${id}: the manifest and the id are always given`);
    assert.equal(options.manifest.some((entry) => entry.origin === 'upstream'), false, `${id} needs no file that cannot be obtained locally`);
    assert.equal(typeof options.reconstructFiles, 'function', id);
  }
  assert.throws(() => worldDataOptionsForProfile({ ...v3, fogAnnotationSource: 'legacy-fogmod', fogItemTracking: 'fog-item-tracking-v1' }, 'C:\\Pristine', env, 'C:\\Cache'), /no supported FogHost runtime contract/u,
    'the retired legacy annotation source maps to no runtime at all');
});

test('there is no developer override for the Fog data: DS1TR_FOG_DATA_ROOT is ignored and the application always prepares its own copy', async () => {
  const host = await fakeHost();
  const stray = await fakeDataRoot();
  const prepared = [];
  await resolveFogPrerequisites('ENGLISH', { DS1TR_FOG_HOST: host, DS1TR_FOG_DATA_ROOT: stray }, {
    pristineDirectory: 'C:\\pristine', fogRuntime: compactRuntime,
    prepare: async (options) => { prepared.push(options); return { ok: true, root: stray, reused: true, derived: 0 }; },
  });
  assert.equal(prepared.length, 1, 'the preparation still ran: an environment variable cannot replace it');
  const source = await readFile(fileURLToPath(new URL('../../dist/adapters/fogPrerequisites.js', import.meta.url)), 'utf8');
  assert.doesNotMatch(source, /DS1TR_FOG_DATA_ROOT|DS1TR_FOG_HOST_LEGACY|fog-host-legacy/u);
});

test('preparation failures keep the plain message for the person and the exact reason for diagnostics', async () => {
  const host = await fakeHost();
  const result = await resolveFogPrerequisites('ENGLISH', { DS1TR_FOG_HOST: host }, {
    pristineDirectory: 'C:\\pristine', fogRuntime: compactRuntime,
    prepare: async () => ({ ok: false, code: 'WORLD_DATA_GAME_VERSION', userMessage: 'This version of Dark Souls Remastered is not supported.', technical: 'dist/DS1R/map/MapStudio/m10_00_00_00.msb does not match the expected content.' }),
  });
  assert.deepEqual(result.failure, { code: 'WORLD_DATA_GAME_VERSION', userMessage: 'This version of Dark Souls Remastered is not supported.', technical: 'dist/DS1R/map/MapStudio/m10_00_00_00.msb does not match the expected content.' });
});

test('a missing packaged host fails closed and nothing is prepared without it', async () => {
  const missing = path.join(os.tmpdir(), 'no-such-host', 'FogHost.exe');
  const result = await resolveFogPrerequisites('ENGLISH', { DS1TR_FOG_HOST: missing }, {
    pristineDirectory: 'C:\\pristine', fogRuntime: compactRuntime,
    prepare: async () => { throw new Error('must not prepare without the component'); },
  });
  assert.equal(result.failure.code, 'FOG_HOST_MISSING');
  assert.doesNotMatch(result.failure.userMessage, /FogHost|exe|path|dotnet|\.NET/iu);
  assert.match(result.failure.technical, /FogHost executable not found/u);
});

test('the retired legacy runtime is refused: no host, no data and no preparation is attempted for it', async () => {
  const result = await resolveFogPrerequisites('ENGLISH', { DS1TR_FOG_HOST: await fakeHost() }, {
    pristineDirectory: 'C:\\pristine', fogRuntime: retiredRuntime,
    prepare: async () => { throw new Error('must not prepare'); },
  });
  assert.equal(result.failure.code, 'FOG_PROFILE_RUNTIME_INVALID');
});

test('packaged layout: the single FogHost is found next to the runtime root and no legacy host is looked for', () => {
  const runtime = path.join(os.tmpdir(), 'runtime-root');
  const modulePath = fileURLToPath(new URL('../../dist/adapters/fogPrerequisites.js', import.meta.url));
  const script = `import('${pathToFileURL(modulePath).href}').then((m) => console.log(JSON.stringify([m.defaultFogHostExecutable, Object.keys(m).filter((name) => /legacy/iu.test(name))])))`;
  const run = spawnSync(process.execPath, ['-e', script], { encoding: 'utf8', env: { ...process.env, DS1TR_RUNTIME_ROOT: runtime, PATH: '' } });
  assert.deepEqual(JSON.parse(run.stdout.trim()), [path.join(runtime, 'tools', 'fog-host', 'FogHost.exe'), []]);
  assert.equal(typeof defaultFogHostExecutable, 'string');
  assert.equal('defaultLegacyFogHostExecutable' in fogPrerequisitesModule, false);
});

test('the shared configuration has no Fog data folder setting; the old desktop setting is gone from the renderer API', async () => {
  const contracts = await readFile(new URL('../../../../packages/contracts/src/index.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(contracts, /fogDataRoot|dataRoot|dist\/DS1R/iu);
  const app = await readFile(new URL('../../../desktop/src/App.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(app, /FogMod data root|dist\/DS1R|selectFogDataRoot|fogDataRoot/u);
});

test('Fog texts in every game language: the other languages\' menu files are staged when the game copy has them, and only then', async () => {
  const pristine = await tmp();
  for (const language of ['ENGLISH', 'POLISH', 'GERMAN']) {
    await mkdir(path.join(pristine, 'msg', language), { recursive: true });
    await writeFile(path.join(pristine, 'msg', language, 'menu.msgbnd.dcx'), language);
  }
  // The language of the Seed Code is FogMod's own file and is never listed among the others.
  assert.deepEqual(await fogPrerequisitesModule.presentOtherMessageFiles(pristine, 'ENGLISH'), ['msg/GERMAN/menu.msgbnd.dcx', 'msg/POLISH/menu.msgbnd.dcx']);
  assert.deepEqual(await fogPrerequisitesModule.presentOtherMessageFiles(pristine, 'POLISH'), ['msg/ENGLISH/menu.msgbnd.dcx', 'msg/GERMAN/menu.msgbnd.dcx']);
  // A copy without the other languages stages none of them: the run is what it was before.
  assert.deepEqual(await fogPrerequisitesModule.presentOtherMessageFiles(await tmp(), 'ENGLISH'), []);
});
