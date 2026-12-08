import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { access, mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { generateRun as runGeneration } from '../../dist/core/generationPipeline.js';
import { resolveGenerationProfile } from '../../dist/core/generationProfiles.js';
import { COMPACT_FOG_PROJECTION_FORMAT } from '../../dist/adapters/compactFogProjection.js';
import { trackedItemsFromCompactProjection } from '../../dist/adapters/fogItemRules.js';
import { AppLogger } from '../../dist/core/appLog.js';
import { GameStateAuthority } from '../../dist/core/gameState.js';
import { OperationTracker, readOperationStore } from '../../dist/core/operations.js';

const sha = (value) => createHash('sha256').update(value).digest('hex');

// These behavior tests exercise the pipeline with stubbed engines on the Compact Fog contract of the oldest supported profile (v3). The stub host reports
// itself as 'host-test' with the pinned commit 'pin', and the stubbed prerequisites carry the Compact projection the real preparation would load from FogHost.
const baseProfile = resolveGenerationProfile('ds1tr-gen-v3');
const stubProfile = {
  ...baseProfile,
  combinedEngine: { randomizerVersions: ['0.5.66', 'test-engine'] },
  fogEngine: { ...baseProfile.fogEngine, hostVersions: [...baseProfile.fogEngine.hostVersions, 'host-test'], fogModCommit: 'pin' },
};
const stubProjection = {
  format: COMPACT_FOG_PROJECTION_FORMAT,
  catalogVersion: baseProfile.fogEngine.compactCatalogVersion,
  catalogFingerprint: baseProfile.fogEngine.compactCatalogFingerprint,
  items: [{ equipType: 2, itemId: 149, required: true }, { equipType: 3, itemId: 2510, required: true }],
  lotStarts: [1300020, 1090],
};
function generateRun(request, onEvent, services) {
  const profile = request.profile ?? stubProfile;
  const getFogPrerequisites = services?.getFogPrerequisites;
  const testServices = getFogPrerequisites && profile.id === stubProfile.id
    ? { ...services, getFogPrerequisites: async (...args) => {
      const prepared = await getFogPrerequisites(...args);
      if (!prepared || 'failure' in prepared) return prepared;
      return { ...prepared, annotationSource: 'compact-v1', worldDataId: prepared.worldDataId ?? baseProfile.fogEngine.worldDataId, compactProjection: stubProjection };
    } }
    : services;
  return runGeneration({ ...request, profile }, onEvent, testServices);
}

function config(gamePath, fog = false) {
  return {
    gamePath, masterSeed: 'pipeline-test',
    items: { enabled: true, randomizeWorldItems: true, randomizeProtectedItems: false,
      progressionLogic: true, guaranteeEarlyWeapon: true, balancedEarlyLoot: true,
      randomizeStartingClass: false, randomizeStartingEquipment: false,
      randomizeGifts: false, randomizeEnemyDrops: false, guaranteedEnemyDrops: false,
      randomizeShops: false, fashionSouls: true, soulItems: 'shuffled', startingItems: 'shield-2h' },
    enemies: { enabled: false, randomizeRegularEnemies: false, randomizeBosses: false, scaling: 'vanilla', replaceMimics: true, replaceRespawningMosquitoes: true, preventSameEnemy: false, pinwheelChaos: false, gwynNerf: 'medium', secondGargoyle: 'replace', placement: { algorithm: 'permutation-v1', replacementChance: 100, normalReplacement: 'normals', fit: 'anywhere', difficultyMode: 'random', difficultyStrictness: 'loose', typeReplacement: 'disabled', customPool: null } },
    fog: { enabled: fog, traversableFogs: true, bossFogs: false, areaWarps: false,
      majorPvpFogs: false, minorPvpFogs: false, lordvesselGates: false,
      randomStart: false, disconnectedFogs: false, noFallBedOfChaos: false,
      scaling: false, glitchedLogic: false, requireLordSouls: true,
      pacifistMode: false, language: 'ENGLISH' },
    output: { includeDlc: true, generateSpoilerLog: false },
  };
}

async function installation(directory) {
  for (const item of ['param/GameParam', 'map/MapStudio', 'script', 'event']) {
    await mkdir(path.join(directory, item), { recursive: true });
  }
  await writeFile(path.join(directory, 'DarkSoulsRemastered.exe'), 'exe');
  await writeFile(path.join(directory, 'param/GameParam/GameParam.parambnd.dcx'), 'param');
}

async function fixture(fn) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-pipeline-'));
  const game = path.join(root, 'game');
  const pristine = path.join(root, 'pristine');
  const workspace = path.join(root, 'workspace');
  await installation(game);
  await installation(pristine);
  try { await fn({ root, game, pristine, workspace }); }
  finally { await rm(root, { recursive: true, force: true }); }
}


const FOG_TXT = 'KeyItems:\n- Name: darkmoon_seance_ring\n  ID: 2:149\nWarps:\nLotLocations:\n  1300020: catacombs\nDefaultFlagCols:\n';
async function fogData(root) {
  const dataRoot = path.join(root, 'fog-data');
  await mkdir(path.join(dataRoot, 'dist'), { recursive: true });
  await writeFile(path.join(dataRoot, 'dist', 'fog.txt'), FOG_TXT);
  return dataRoot;
}

function combinedStub() {
  return async (request, onEvent) => {
    const seedDirectory = path.join(request.workspacePath, `seed_${request.combinedSeed}`);
    await mkdir(path.join(seedDirectory, 'mod'), { recursive: true });
    const placementsPath = path.join(seedDirectory, 'randomizer.json');
    const patchManifestPath = path.join(seedDirectory, 'patch-manifest.json');
    await writeFile(placementsPath, '{}');
    await writeFile(patchManifestPath, JSON.stringify({ schemaVersion: 2,
      patchedMaps: [], events: [], gameParam: null }));
    await writeFile(path.join(seedDirectory, 'mod', 'items.bin'), 'combined');
    onEvent({ type: 'progress', progress: 1, message: 'done' });
    return { ok: true, seedDirectory, workspaceDirectory: request.workspacePath,
      catalogPath: '', placementsPath, patchManifestPath, randomizerVersion: 'test-engine',
      placementHash: '', seed: request.combinedSeed, catalogScanned: false };
  };
}

test('requires a verified pristine source before invoking either engine', async () => fixture(async ({ game, workspace }) => {
  let called = false;
  const result = await generateRun({ config: config(game), workspacePath: workspace }, () => {}, {
    combined: async () => { called = true; throw new Error('unexpected'); },
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'PRISTINE_IMPORT_REQUIRED');
  assert.equal(called, false);
}));

test('generates a launcher-only run without invoking a randomizer or writing game files', async () => fixture(async ({ game, pristine, workspace }) => {
  const noRandomization = config(game, false);
  noRandomization.items.enabled = false;
  noRandomization.items.randomizeWorldItems = false;
  noRandomization.enemies.enabled = false;
  noRandomization.enemies.randomizeRegularEnemies = false;
  noRandomization.enemies.randomizeBosses = false;
  let engineCalls = 0;
  const result = await generateRun({ config: noRandomization, workspacePath: workspace }, () => {}, {
    getPristineSource: async () => ({ directory: pristine, snapshotId: 'launcher-only-snapshot' }),
    combined: async () => { engineCalls++; throw new Error('the combined randomizer must not run'); },
    getFogPrerequisites: async () => { engineCalls++; throw new Error('Fog data must not be requested'); },
  });
  assert.equal(result.ok, true, result.message);
  assert.equal(result.manifest.noRandomization, true);
  assert.equal(result.manifest.gameTreeRoot, '');
  assert.deepEqual(result.manifest.files, []);
  assert.equal(engineCalls, 0);
  assert.deepEqual(JSON.parse(await readFile(result.manifestPath, 'utf8')).files, []);
  assert.equal(await readFile(path.join(game, 'param/GameParam/GameParam.parambnd.dcx'), 'utf8'), 'param');
}));

test('generation profile selects its frozen roaming-boss destination and fit policies before the combined engine runs', async () => fixture(async ({ game, pristine, root }) => {
  const seen = [];
  const stub = combinedStub();
  for (const [id, destinationPolicy, fitPolicy] of [
    ['ds1tr-gen-v3', 'safe-handlers-v2', 'legacy-v1'],
    ['ds1tr-gen-v4', 'safe-handlers-v2', 'owner-approved-v1'],
    ['ds1tr-gen-v5', 'safe-handlers-v2', 'owner-approved-v1'],
    ['ds1tr-gen-v6', 'safe-handlers-v2', 'owner-approved-v1'],
  ]) {
    const result = await generateRun({ config: config(game), workspacePath: path.join(root, id), profile: resolveGenerationProfile(id) }, () => {}, {
      getPristineSource: async () => ({ directory: pristine }),
      combined: async (request, onEvent) => {
        seen.push([request.roamingBossDestinationPolicy, request.roamingBossFitPolicy]);
        const generated = await stub(request, onEvent);
        return { ...generated, randomizerVersion: '0.5.66' };
      },
    });
    assert.equal(result.ok, true, result.message);
    assert.deepEqual(seen.at(-1), [destinationPolicy, fitPolicy], id);
  }
}));

test('reports absent FogHost prerequisites before combined generation', async () => fixture(async ({ game, pristine, workspace }) => {
  let called = false;
  const result = await generateRun({ config: config(game, true), workspacePath: workspace }, () => {}, {
    getPristineSource: async () => ({ directory: pristine }),
    getFogPrerequisites: async () => null,
    combined: async () => { called = true; throw new Error('unexpected'); },
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'FOG_PREREQUISITES_MISSING');
  assert.equal(called, false);
}));

test('a sampling placement that is infeasible for this seed is retried with a new combined seed and logged', async () => fixture(async ({ game, pristine, workspace }) => {
  const stub = combinedStub();
  let calls = 0;
  const result = await generateRun({ config: config(game), workspacePath: workspace }, () => {}, {
    getPristineSource: async () => ({ directory: pristine }),
    combined: async (request, onEvent) => {
      calls += 1;
      if (calls === 1) return { ok: false, code: 'ENEMY_PLACEMENT_INFEASIBLE', message: 'no placement', retryable: true };
      return stub(request, onEvent);
    },
  });
  assert.equal(result.ok, true);
  assert.equal(calls, 2);
  assert.deepEqual(result.manifest.attempts.map((a) => a.result), ['ENEMY_PLACEMENT_INFEASIBLE', 'success']);
}));

test('a structural placement failure is reported with its own code and is not retried', async () => fixture(async ({ game, pristine, workspace }) => {
  let calls = 0;
  const result = await generateRun({ config: config(game), workspacePath: workspace }, () => {}, {
    getPristineSource: async () => ({ directory: pristine }),
    combined: async () => { calls += 1; return { ok: false, code: 'ENEMY_PLACEMENT_BUDGET_UNSATISFIABLE', message: 'structural', retryable: false }; },
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'ENEMY_PLACEMENT_BUDGET_UNSATISFIABLE');
  assert.equal(calls, 1);
}));

test('writes a validated combined package, manifest and progress', async () => fixture(async ({ game, pristine, workspace }) => {
  const events = [];
  const result = await generateRun({ config: config(game), workspacePath: workspace },
    (event) => events.push(event), {
      getPristineSource: async () => ({ directory: pristine, snapshotId: 'snapshot-1' }), combined: combinedStub(),
    });
  assert.equal(result.ok, true);
  assert.equal(result.manifest.engines.combined, 'test-engine');
  assert.equal(result.manifest.pristineSnapshotId, 'snapshot-1');
  assert.equal(result.manifest.ownerQaLoadout, undefined, 'ordinary packages omit the QA-only manifest marker');
  assert.deepEqual(result.manifest.enemyPlacement, { algorithm: 'permutation-v1', rngVersion: null, classTableHash: null, summary: null, validation: null });
  assert.equal(result.manifest.gameTreeRoot, 'mod');
  assert.equal(result.manifest.attempts[0].result, 'success');
  assert.equal(result.manifest.files.some((file) => file.path === 'mod/items.bin'), true);
  assert.equal(JSON.parse(await readFile(result.manifestPath, 'utf8')).masterSeed, 'pipeline-test');
  assert.equal(events.at(-1).progress, 1);
}));

test('owner QA overlay is opt-in, runs after Fog output, and leaves world seeds, profile, and Fog request unchanged', async () => fixture(async ({ root, game, pristine }) => {
  const executablePath = path.join(root, 'FogHost.exe');
  await writeFile(executablePath, 'host');
  const dataRoot = await fogData(root);
  const runs = [];
  for (const enabled of [false, true]) {
    const workspacePath = path.join(root, enabled ? 'qa-on' : 'qa-off');
    const order = [];
    let combinedRequest;
    let fogRequest;
    const fog = { execute: async (execution) => {
      order.push('fog');
      fogRequest = execution.request;
      const relative = 'param/GameParam/GameParam.parambnd.dcx';
      const content = 'fogged';
      await writeFile(path.join(execution.request.stagingDirectory, relative), content);
      return { schemaVersion: 3, ok: true, hostVersion: 'host-test', fogModCommit: 'pin',
        annotationSha256: '', mode: 'write', seed: execution.request.seed, fogOptions: '',
        keyItems: { randomized: false, hash: '' },
        files: [{ path: relative, size: content.length, sha256: sha(content) }], error: null };
    } };
    const result = await generateRun({ config: config(game, true), workspacePath, seedCode: 'qa-test-seed-code', skillIssueMode: enabled }, () => {}, {
      getPristineSource: async () => ({ directory: pristine, snapshotId: 'qa-snapshot' }),
      getFogPrerequisites: async () => ({ executablePath, dataRoot, readSet: ['param/GameParam/GameParam.parambnd.dcx'] }),
      combined: async (request, onEvent) => { combinedRequest = request; return combinedStub()(request, onEvent); },
      fog,
      ownerQaLoadoutEnabled: () => false,
      ownerQaLoadout: async (gameRoot, packagePath) => {
        order.push('qa');
        assert.equal(gameRoot, pristine);
        const paramPath = path.join(packagePath, 'param/GameParam/GameParam.parambnd.dcx');
        assert.equal(await readFile(paramPath, 'utf8'), 'fogged', 'overlay sees completed Fog output');
        await writeFile(paramPath, 'owner-qa-fogged');
        return { ok: true, stdout: 'invariants passed', stderr: '' };
      },
    });
    assert.equal(result.ok, true, result.message);
    assert.equal(result.manifest.ownerQaLoadout, enabled ? true : undefined);
    assert.equal(result.manifest.seedCode, 'qa-test-seed-code');
    assert.equal(result.manifest.generationProfile, 'ds1tr-gen-v3');
    assert.deepEqual(order, enabled ? ['fog', 'qa'] : ['fog']);
    runs.push({ result, combinedRequest, fogRequest, file: await readFile(path.join(result.packagePath, 'param/GameParam/GameParam.parambnd.dcx'), 'utf8') });
  }
  assert.equal(runs[0].combinedRequest.masterSeed, runs[1].combinedRequest.masterSeed);
  assert.equal(runs[0].combinedRequest.combinedSeed, runs[1].combinedRequest.combinedSeed);
  assert.deepEqual(runs[0].combinedRequest.config, runs[1].combinedRequest.config);
  assert.equal(runs[0].fogRequest.seed, runs[1].fogRequest.seed);
  assert.equal(runs[0].fogRequest.seed, runs[1].fogRequest.seed);
  assert.equal(runs[0].fogRequest.language, runs[1].fogRequest.language);
  assert.deepEqual(runs[0].fogRequest.options, runs[1].fogRequest.options);
  assert.equal(runs[0].file, 'fogged');
  assert.equal(runs[1].file, 'owner-qa-fogged');
}));

test('Skill Issue Mode overlays every supported randomizer combination, including launcher-only output', async () => fixture(async ({ root, game, pristine }) => {
  const executablePath = path.join(root, 'FogHost.exe');
  await writeFile(executablePath, 'host');
  const dataRoot = await fogData(root);
  const cases = [
    { name: 'items-enemies-fog', fog: true, items: true, enemies: true, combined: true },
    { name: 'fog-only', fog: true, items: false, enemies: false, combined: false },
    { name: 'items-only', fog: false, items: true, enemies: false, combined: true },
    { name: 'enemies-only', fog: false, items: false, enemies: true, combined: true },
    { name: 'launcher-only', fog: false, items: false, enemies: false, combined: false },
  ];
  for (const item of cases) {
    const input = config(game, item.fog);
    input.items.enabled = item.items;
    input.items.randomizeWorldItems = item.items;
    input.enemies.enabled = item.enemies;
    input.enemies.randomizeRegularEnemies = item.enemies;
    let combinedCalls = 0;
    let fogCalls = 0;
    let overlayCalls = 0;
    const fog = { execute: async () => {
      fogCalls++;
      return { schemaVersion: 3, ok: true, hostVersion: 'host-test', fogModCommit: 'pin',
        annotationSha256: '', mode: 'write', seed: 1, fogOptions: '', keyItems: { randomized: false, hash: '' }, files: [], error: null };
    } };
    const result = await generateRun({ config: input, workspacePath: path.join(root, item.name), skillIssueMode: true }, () => {}, {
      getPristineSource: async () => ({ directory: pristine, snapshotId: 'skill-issue-matrix' }),
      getFogPrerequisites: async () => ({ executablePath, dataRoot, readSet: [] }),
      combined: async (...args) => { combinedCalls++; return combinedStub()(...args); },
      fog,
      ownerQaLoadoutEnabled: () => false,
      ownerQaLoadout: async (_gameRoot, packagePath) => {
        overlayCalls++;
        let gameRoot = packagePath;
        try { await access(path.join(packagePath, 'mod')); gameRoot = path.join(packagePath, 'mod'); } catch { /* Fog-only and launcher-only packages use their root. */ }
        const output = path.join(gameRoot, 'param/GameParam/GameParam.parambnd.dcx');
        await mkdir(path.dirname(output), { recursive: true });
        await writeFile(output, 'skill-issue-charainit');
        return { ok: true, stdout: '', stderr: '' };
      },
    });
    assert.equal(result.ok, true, `${item.name}: ${result.message}`);
    assert.equal(combinedCalls > 0, item.combined, `${item.name} combined invocation`);
    assert.equal(fogCalls > 0, item.fog, `${item.name} Fog invocation`);
    assert.equal(overlayCalls, 1, `${item.name} overlay invocation`);
    assert.equal(result.manifest.ownerQaLoadout, true, `${item.name} manifest marker`);
    assert.equal(result.manifest.noRandomization, false, `${item.name} package is not launcher-only when it writes a starting loadout`);
    assert.equal(result.manifest.files.some((file) => file.path.endsWith('GameParam.parambnd.dcx')), true, `${item.name} GameParam output`);
  }
}));

test('owner QA overlay failure is typed and does not create a successful manifest', async () => fixture(async ({ game, pristine, workspace }) => {
  const result = await generateRun({ config: config(game), workspacePath: workspace }, () => {}, {
    getPristineSource: async () => ({ directory: pristine }),
    combined: combinedStub(),
    ownerQaLoadoutEnabled: () => true,
    ownerQaLoadout: async () => ({ ok: false, code: 'OWNER_QA_TOOL_FAILED', message: 'item lookup failed', stdout: '', stderr: 'invalid FMG name' }),
  });
  assert.equal(result.ok, false);
  assert.equal(result.stage, 'package');
  assert.equal(result.code, 'OWNER_QA_TOOL_FAILED');
  assert.match(result.manifest.validation.at(-1), /OWNER_QA_TOOL_FAILED.*invalid FMG name/u);
}));

test('retries a Fog seed and retains combined files outside the Fog read set', async () => fixture(async ({ root, game, pristine, workspace }) => {
  const executablePath = path.join(root, 'FogHost.exe');
  await writeFile(executablePath, 'host');
  const dataRoot = await fogData(root);
  let calls = 0;
  const fog = { execute: async (execution) => {
    calls++;
    if (calls === 1) return { schemaVersion: 3, ok: false,
      error: { code: 'FOG_SEED_UNSOLVABLE', retryable: true, retryScope: 'fog', message: 'bad graph' } };
    const relative = 'param/GameParam/GameParam.parambnd.dcx';
    const content = 'fogged';
    await writeFile(path.join(execution.request.stagingDirectory, relative), content);
    return { schemaVersion: 3, ok: true, hostVersion: 'host-test', fogModCommit: 'pin',
      annotationSha256: '', mode: 'write', seed: execution.request.seed, fogOptions: '',
      keyItems: { randomized: false, hash: '' },
      files: [{ path: relative, size: content.length, sha256: sha(content) }], error: null };
  } };
  const result = await generateRun({ config: config(game, true), workspacePath: workspace }, () => {}, {
    getPristineSource: async () => ({ directory: pristine }),
    getFogPrerequisites: async () => ({ executablePath, dataRoot,
      readSet: ['param/GameParam/GameParam.parambnd.dcx'] }),
    combined: combinedStub(), fog,
  });
  assert.equal(result.ok, true);
  assert.equal(calls, 2);
  assert.equal(result.manifest.attempts[0].result, 'FOG_SEED_UNSOLVABLE');
  assert.equal(result.manifest.attempts[1].result, 'success');
  assert.equal(result.manifest.gameTreeRoot, '');
  assert.equal(await readFile(path.join(result.packagePath, 'items.bin'), 'utf8'), 'combined');
  assert.equal(await readFile(path.join(result.packagePath, 'param/GameParam/GameParam.parambnd.dcx'), 'utf8'), 'fogged');
}));

test('boss randomization together with Fog is supported (no rejection; proceeds to Fog prerequisites)', async () => fixture(async ({ game, pristine, workspace }) => {
  const bossesAndFog = config(game, true);
  bossesAndFog.enemies = { enabled: true, randomizeRegularEnemies: false, randomizeBosses: true, scaling: 'vanilla', replaceMimics: true, replaceRespawningMosquitoes: true, preventSameEnemy: false, pinwheelChaos: false, gwynNerf: 'medium', secondGargoyle: 'replace', placement: { algorithm: 'permutation-v1', replacementChance: 100, normalReplacement: 'normals', fit: 'anywhere', difficultyMode: 'random', difficultyStrictness: 'loose', typeReplacement: 'disabled', customPool: null } };
  const result = await generateRun({ config: bossesAndFog, workspacePath: workspace }, () => {}, {
    getPristineSource: async () => ({ directory: pristine }),
    getFogPrerequisites: async () => null,
    combined: async () => { throw new Error('unexpected'); },
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'FOG_PREREQUISITES_MISSING');
  assert.equal(result.manifest.options.enemies.randomizeBosses, true);
}));

test('passes the Fog message language to the prerequisite provider', async () => fixture(async ({ game, pristine, workspace }) => {
  const polish = config(game, true);
  polish.fog.language = 'POLISH';
  let requested = null;
  const result = await generateRun({ config: polish, workspacePath: workspace }, () => {}, {
    getPristineSource: async () => ({ directory: pristine }),
    getFogPrerequisites: async (language) => { requested = language; return null; },
    combined: async () => { throw new Error('unexpected'); },
  });
  assert.equal(result.code, 'FOG_PREREQUISITES_MISSING');
  assert.equal(requested, 'POLISH');
}));

test('a fog randomizer preparation failure is shown in plain language; the exact reason goes to the log and the manifest', async () => fixture(async ({ game, pristine, workspace }) => {
  const events = [];
  const result = await generateRun({ config: config(game, true), workspacePath: workspace }, (event) => events.push(event), {
    getPristineSource: async () => ({ directory: pristine }),
    getFogPrerequisites: async () => ({ failure: { code: 'WORLD_DATA_GAME_VERSION', userMessage: 'This version of Dark Souls Remastered is not supported by the fog randomizer yet. Verify the game files in Steam, or turn the fog randomizer off.', technical: 'dist/DS1R/map/MapStudio/m10_00_00_00.msb does not match the expected content (sha256 abc, expected def).' } }),
    combined: async () => { throw new Error('unexpected'); },
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'WORLD_DATA_GAME_VERSION');
  assert.match(result.message, /not supported by the fog randomizer/u);
  assert.doesNotMatch(result.message, /dist\/|githubusercontent|FogMod|FogHost|sha256/u);
  assert.ok(events.some((event) => event.type === 'log' && /m10_00_00_00\.msb does not match/u.test(event.message)), 'details are logged');
  assert.ok(result.manifest.validation.some((line) => /WORLD_DATA_GAME_VERSION.*m10_00_00_00\.msb does not match/u.test(line)), 'details are kept in the manifest');
}));

test('the preparation step receives the verified pristine snapshot and reports progress in plain language', async () => fixture(async ({ game, pristine, workspace }) => {
  const events = [];
  let context = null;
  await generateRun({ config: config(game, true), workspacePath: workspace }, (event) => events.push(event), {
    getPristineSource: async () => ({ directory: pristine }),
    getFogPrerequisites: async (_language, received) => { context = received; received.onProgress({ fraction: 0.5, message: 'Preparing fog randomizer data...' }); return null; },
    combined: async () => { throw new Error('unexpected'); },
  });
  assert.equal(context.pristineDirectory, pristine);
  assert.ok(events.some((event) => event.type === 'progress' && event.stage === 'fog' && /Preparing fog randomizer data/u.test(event.message)));
}));

test('technical failures are turned into plain messages while the code and detail stay available', async () => fixture(async ({ game, pristine, workspace }) => {
  const events = [];
  const result = await generateRun({ config: config(game, false), workspacePath: workspace }, (event) => events.push(event), {
    getPristineSource: async () => ({ directory: pristine }),
    combined: async () => ({ ok: false, code: 'COMBINED_PROCESS_CRASHED', message: 'DsrDataTool.exe exited with 0xC0000005 at C:/Users/x/runtime' }),
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'COMBINED_PROCESS_CRASHED');
  assert.doesNotMatch(result.message, /DsrDataTool|0xC0000005|C:/u);
  assert.match(result.message, /Something went wrong/u);
  assert.ok(events.some((event) => /0xC0000005/u.test(event.message)));
}));

test('Fog runs hand the combined engine the items the fog randomizer follows and the lots it can follow them in', async () => fixture(async ({ root, game, pristine, workspace }) => {
  const executablePath = path.join(root, 'FogHost.exe');
  await writeFile(executablePath, 'host');
  const dataRoot = await fogData(root);
  const requests = [];
  const stub = combinedStub();
  await generateRun({ config: config(game, true), workspacePath: workspace }, () => {}, {
    getPristineSource: async () => ({ directory: pristine }),
    getFogPrerequisites: async () => ({ executablePath, dataRoot, readSet: [] }),
    combined: async (request, onEvent) => { requests.push(request); return stub(request, onEvent); },
    fog: { execute: async () => ({ schemaVersion: 3, ok: false, error: { code: 'FOG_ENGINE_FAILED', retryable: false, retryScope: 'none', message: 'stop here' } }) },
  });
  assert.deepEqual(requests[0].fogTrackedItems, trackedItemsFromCompactProjection(stubProjection));
  // Without the fog randomizer nothing is constrained.
  const plain = [];
  await generateRun({ config: config(game, false), workspacePath: path.join(root, 'plain') }, () => {}, {
    getPristineSource: async () => ({ directory: pristine }),
    combined: async (request, onEvent) => { plain.push(request); return stub(request, onEvent); },
  });
  assert.equal(plain[0].fogTrackedItems ?? null, null);
}));

test('a key item outside the fog randomizer lots is structural: one attempt, no reseeding, plain message without internals', async () => fixture(async ({ root, game, pristine, workspace }) => {
  const executablePath = path.join(root, 'FogHost.exe');
  await writeFile(executablePath, 'host');
  const dataRoot = await fogData(root);
  let combinedCalls = 0;
  let fogCalls = 0;
  const stub = combinedStub();
  const events = [];
  const result = await generateRun({ config: config(game, true), workspacePath: workspace }, (event) => events.push(event), {
    getPristineSource: async () => ({ directory: pristine }),
    getFogPrerequisites: async () => ({ executablePath, dataRoot, readSet: [] }),
    combined: async (request, onEvent) => { combinedCalls += 1; return stub(request, onEvent); },
    fog: { execute: async () => {
      fogCalls += 1;
      return { schemaVersion: 3, ok: false, error: { code: 'FOG_UPSTREAM_INCOMPATIBLE', retryable: true, retryScope: 'combined', message: "Couldn't find darkmoon_seance_ring in item lots" } };
    } },
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'FOG_UPSTREAM_INCOMPATIBLE');
  assert.equal(combinedCalls, 1, 'the combined engine is not run again');
  assert.equal(fogCalls, 1);
  assert.equal(result.manifest.attempts.length, 1);
  assert.match(result.message, /cannot be combined yet/u);
  assert.doesNotMatch(result.message, /darkmoon|ItemLot|item lots|FOG_UPSTREAM|try another seed/iu);
  assert.ok(events.some((event) => event.type === 'log' && /darkmoon_seance_ring/u.test(event.message)), 'the exact reason is in the log');
  assert.ok(result.manifest.validation.some((line) => /darkmoon_seance_ring/u.test(line)), 'and in the manifest');
}));

// ---- key placement (Part H) -------------------------------------------------------------------------------------------------------------

const keysConfig = (game, fog = false, items = {}) => {
  const base = config(game, fog);
  return { ...base, items: { ...base.items, keyPlacement: 'shuffled', randomizeLordvessel: false, randomizeLordSouls: false, ...items } };
};
const fakeModel = { format: 'ds1tr-progression-model-1', annotationSha256: 'pinned' };

test('key placement without the fog randomizer still needs the prepared world data, and hands the combined engine the progression model', async () => fixture(async ({ root, game, pristine, workspace }) => {
  const executablePath = path.join(root, 'FogHost.exe');
  await writeFile(executablePath, 'host');
  const dataRoot = await fogData(root);
  const requests = [];
  const stub = combinedStub();
  let prepared = 0;
  const result = await generateRun({ config: keysConfig(game), workspacePath: workspace }, () => {}, {
    getPristineSource: async () => ({ directory: pristine }),
    getFogPrerequisites: async () => { prepared += 1; return { executablePath, dataRoot, readSet: [] }; },
    progressionModel: async () => ({ ok: true, model: fakeModel, fromCache: true }),
    combined: async (request, onEvent) => { requests.push(request); return stub(request, onEvent); },
  });
  assert.equal(result.ok, true, result.message);
  assert.equal(prepared, 1, 'world data is prepared although the fog randomizer is off');
  assert.equal(requests[0].progressionModel, fakeModel);
  assert.equal(result.manifest.keyPlacement.mode, 'shuffled');
  assert.equal(result.manifest.attempts.length, 1);
}));

test('a neutral run never prepares world data or a model for key placement, and its manifest says so', async () => fixture(async ({ game, pristine, workspace }) => {
  const stub = combinedStub();
  const requests = [];
  const result = await generateRun({ config: config(game), workspacePath: workspace }, () => {}, {
    getPristineSource: async () => ({ directory: pristine }),
    getFogPrerequisites: async () => { throw new Error('unexpected'); },
    progressionModel: async () => { throw new Error('unexpected'); },
    combined: async (request, onEvent) => { requests.push(request); return stub(request, onEvent); },
  });
  assert.equal(result.ok, true, result.message);
  assert.equal(result.manifest.keyPlacement, null);
  assert.equal(requests[0].progressionModel ?? null, null);
}));

test('the DLC choice reaches the combined engine request: on and off, and the manifest settings say which', async () => fixture(async ({ game, pristine, workspace }) => {
  for (const includeDlc of [true, false]) {
    const stub = combinedStub();
    const requests = [];
    const input = config(game);
    input.fog.enabled = false;
    input.output.includeDlc = includeDlc;
    const result = await generateRun({ config: input, workspacePath: path.join(workspace, String(includeDlc)) }, () => {}, {
      getPristineSource: async () => ({ directory: pristine }),
      getFogPrerequisites: async () => { throw new Error('unexpected'); },
      combined: async (request, onEvent) => { requests.push(request); return stub(request, onEvent); },
    });
    assert.equal(result.ok, true, result.message);
    assert.equal(requests[0].includeDlc, includeDlc);
  }
}));

test('key placement needs the world data: when it cannot be prepared the run stops with a typed code and a plain message', async () => fixture(async ({ game, pristine, workspace }) => {
  let combined = 0;
  const missing = await generateRun({ config: keysConfig(game), workspacePath: workspace }, () => {}, {
    getPristineSource: async () => ({ directory: pristine }),
    getFogPrerequisites: async () => null,
    combined: async () => { combined += 1; throw new Error('unexpected'); },
  });
  assert.equal(missing.ok, false);
  assert.equal(missing.code, 'KEY_PLACEMENT_MODEL_UNAVAILABLE');
  assert.doesNotMatch(missing.message, /FogHost|json|annotation/iu);
  const failed = await generateRun({ config: keysConfig(game), workspacePath: `${workspace}-b` }, () => {}, {
    getPristineSource: async () => ({ directory: pristine }),
    getFogPrerequisites: async () => ({ failure: { code: 'FOG_DATA_UNAVAILABLE', userMessage: 'x', technical: 'download failed' } }),
    combined: async () => { combined += 1; throw new Error('unexpected'); },
  });
  assert.equal(failed.code, 'KEY_PLACEMENT_MODEL_UNAVAILABLE');
  assert.equal(combined, 0);
}));

test('an unusable progression model is a typed stop before the combined engine is called', async () => fixture(async ({ root, game, pristine, workspace }) => {
  const executablePath = path.join(root, 'FogHost.exe');
  await writeFile(executablePath, 'host');
  const dataRoot = await fogData(root);
  let combined = 0;
  const result = await generateRun({ config: keysConfig(game), workspacePath: workspace }, () => {}, {
    getPristineSource: async () => ({ directory: pristine }),
    getFogPrerequisites: async () => ({ executablePath, dataRoot, readSet: [] }),
    progressionModel: async () => ({ ok: false, code: 'KEY_PLACEMENT_MODEL_UNAVAILABLE', message: 'm', technical: 'exit 3' }),
    combined: async () => { combined += 1; throw new Error('unexpected'); },
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'KEY_PLACEMENT_MODEL_UNAVAILABLE');
  assert.equal(combined, 0);
  assert.ok(result.manifest.validation.some((line) => line.includes('exit 3')), 'the exact reason stays in the manifest');
}));

test('an unsatisfiable key placement is retried with a new combined seed, within the bound, and recorded', async () => fixture(async ({ root, game, pristine, workspace }) => {
  const executablePath = path.join(root, 'FogHost.exe');
  await writeFile(executablePath, 'host');
  const dataRoot = await fogData(root);
  const stub = combinedStub();
  const seeds = [];
  const result = await generateRun({ config: keysConfig(game), workspacePath: workspace }, () => {}, {
    getPristineSource: async () => ({ directory: pristine }),
    getFogPrerequisites: async () => ({ executablePath, dataRoot, readSet: [] }),
    progressionModel: async () => ({ ok: true, model: fakeModel, fromCache: true }),
    combined: async (request, onEvent) => {
      seeds.push(request.combinedSeed);
      if (seeds.length < 3) return { ok: false, code: 'KEY_PLACEMENT_UNSATISFIABLE', message: 'No safe place', retryable: true };
      return stub(request, onEvent);
    },
  });
  assert.equal(result.ok, true, result.message);
  assert.equal(new Set(seeds).size, 3, 'every attempt has its own derived seed');
  assert.deepEqual(result.manifest.attempts.map((attempt) => attempt.result), ['KEY_PLACEMENT_UNSATISFIABLE', 'KEY_PLACEMENT_UNSATISFIABLE', 'success']);
}));

test('a fog layout that cannot be found around the shuffled keys is the typed FOG_KEY_CONFLICT, with the fog retries bounded', async () => fixture(async ({ root, game, pristine, workspace }) => {
  const executablePath = path.join(root, 'FogHost.exe');
  await writeFile(executablePath, 'host');
  const dataRoot = await fogData(root);
  let fogCalls = 0;
  const unsolvable = { execute: async () => { fogCalls += 1; return { schemaVersion: 3, ok: false, error: { code: 'FOG_SEED_UNSOLVABLE', retryable: true, retryScope: 'fog', message: 'bad graph' } }; } };
  const result = await generateRun({ config: keysConfig(game, true), workspacePath: workspace }, () => {}, {
    getPristineSource: async () => ({ directory: pristine }),
    getFogPrerequisites: async () => ({ executablePath, dataRoot, readSet: [] }),
    progressionModel: async () => ({ ok: true, model: fakeModel, fromCache: true }),
    combined: combinedStub(),
    fog: unsolvable,
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'FOG_KEY_CONFLICT');
  assert.ok(fogCalls >= 2 && fogCalls <= 40, `bounded (${fogCalls} calls)`);
  assert.doesNotMatch(result.message, /FOG_SEED_UNSOLVABLE|graph/u);
  // The same failure without key placement keeps its own code.
  const plain = await generateRun({ config: config(game, true), workspacePath: `${workspace}-plain` }, () => {}, {
    getPristineSource: async () => ({ directory: pristine }),
    getFogPrerequisites: async () => ({ executablePath, dataRoot, readSet: [] }),
    combined: combinedStub(),
    fog: unsolvable,
  });
  assert.equal(plain.code, 'FOG_RETRIES_EXHAUSTED');
}));

test('with the fog randomizer off, exhausted key placement retries report the key placement itself, never a fog conflict', async () => fixture(async ({ root, game, pristine, workspace }) => {
  const executablePath = path.join(root, 'FogHost.exe');
  await writeFile(executablePath, 'host');
  const dataRoot = await fogData(root);
  let calls = 0;
  const result = await generateRun({ config: keysConfig(game), workspacePath: workspace }, () => {}, {
    getPristineSource: async () => ({ directory: pristine }),
    getFogPrerequisites: async () => ({ executablePath, dataRoot, readSet: [] }),
    progressionModel: async () => ({ ok: true, model: fakeModel, fromCache: true }),
    combined: async () => { calls += 1; return { ok: false, code: 'KEY_PLACEMENT_UNSATISFIABLE', message: 'No safe place', retryable: true }; },
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'KEY_PLACEMENT_UNSATISFIABLE');
  assert.ok(calls >= 2 && calls <= 20, `bounded (${calls} attempts)`);
  assert.equal(result.manifest.attempts.length, calls, 'every attempt is recorded');
}));

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------
// Generation state semantics (1.0.0 gate, docs/GENERATION_STATE.md): a generation is atomic. A run that succeeds after rejected attempts is a plain success; only a run whose every
// allowed attempt failed is a failure, and then there is no world, no package, no Apply and the applied game is untouched. A later success makes an earlier failure history.
// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------
const gsVanilla = {
  'DarkSoulsRemastered.exe': 'exe-v1',
  'param/GameParam/GameParam.parambnd.dcx': 'param',
  'map/MapStudio/m10_00_00_00.msb': 'msb-a',
  'event/m10_00_00_00.emevd.dcx': 'event-a',
  'script/aiCommon.luabnd.dcx': 'lua',
};
async function gsWriteTree(rootDirectory, files) {
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(rootDirectory, ...relative.split('/'));
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  }
}
async function gsTreeHashes(directory, base = directory) {
  const result = {};
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) Object.assign(result, await gsTreeHashes(target, base));
    else result[path.relative(base, target).replaceAll('\\', '/')] = sha(await readFile(target));
  }
  return result;
}
async function gsFindFiles(directory, name) {
  const found = [];
  for (const entry of await readdir(directory, { withFileTypes: true }).catch(() => [])) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) found.push(...await gsFindFiles(target, name));
    else if (entry.name === name) found.push(target);
  }
  return found;
}
async function gsFogPackage(rootDirectory, snapshotId, files) {
  const directory = path.join(rootDirectory, 'package-a');
  await gsWriteTree(directory, files);
  const manifest = {
    schemaVersion: 1, appVersion: 'test', game: 'DSR', masterSeed: 'seed-a', pristineSnapshotId: snapshotId, gameTreeRoot: '', options: {}, attempts: [], engines: {}, validation: [],
    files: Object.entries(files).map(([file, content]) => ({ path: file, size: content.length, sha256: sha(content) })),
  };
  await writeFile(path.join(directory, 'run-manifest.json'), JSON.stringify(manifest));
  return directory;
}

/** A fog service that rejects its first `rejections` attempts (a layout that cannot be solved) and accepts the next; `Infinity` rejects every attempt. */
function fogAfter(rejections, counter = { calls: 0 }) {
  return {
    counter,
    execute: async (execution) => {
      counter.calls += 1;
      if (counter.calls <= rejections) return { schemaVersion: 3, ok: false, error: { code: 'FOG_SEED_UNSOLVABLE', retryable: true, retryScope: 'fog', message: 'bad graph' } };
      const relative = 'param/GameParam/GameParam.parambnd.dcx';
      const content = 'fogged';
      await writeFile(path.join(execution.request.stagingDirectory, relative), content);
      return { schemaVersion: 3, ok: true, hostVersion: 'host-test', fogModCommit: 'pin', annotationSha256: '', mode: 'write', seed: execution.request.seed, fogOptions: '', keyItems: { randomized: false, hash: '' },
        files: [{ path: relative, size: content.length, sha256: sha(content) }], error: null };
    },
  };
}
const fogServices = async (root, pristine, fog) => {
  const executablePath = path.join(root, 'FogHost.exe');
  await writeFile(executablePath, 'host');
  const dataRoot = await fogData(root);
  return { getPristineSource: async () => ({ directory: pristine }), getFogPrerequisites: async () => ({ executablePath, dataRoot, readSet: ['param/GameParam/GameParam.parambnd.dcx'] }), combined: combinedStub(), fog };
};

test('state: a fog layout accepted after rejected attempts is a plain success: no error event, the retries are information, and the run has its manifest', async () => fixture(async ({ root, game, pristine, workspace }) => {
  const events = [];
  const fog = fogAfter(2);
  const result = await generateRun({ config: config(game, true), workspacePath: workspace }, (event) => events.push(event), await fogServices(root, pristine, fog));
  assert.equal(result.ok, true);
  assert.equal(fog.counter.calls, 3);
  assert.deepEqual(result.manifest.attempts.map((attempt) => attempt.result), ['FOG_SEED_UNSOLVABLE', 'FOG_SEED_UNSOLVABLE', 'success']);
  assert.deepEqual(events.filter((event) => event.type === 'log' && event.level === 'error'), [], 'no rejected attempt is reported as an error');
  assert.ok(!events.some((event) => event.type === 'log' && /RETRIES_EXHAUSTED|retries exhausted/iu.test(event.message)), 'nothing says the retries were exhausted');
  const info = events.filter((event) => event.type === 'log' && event.level === 'info' && /succeeded after/u.test(event.message));
  assert.equal(info.length, 1);
  assert.equal(info[0].message, 'Fog generation succeeded after 3 attempts (2 rejected and retried).');
  assert.ok((await gsFindFiles(workspace, 'run-manifest.json')).length === 1, 'exactly one finished run');
  // A first-try success says nothing about retries.
  const quiet = [];
  const first = await generateRun({ config: config(game, true), workspacePath: `${workspace}-first` }, (event) => quiet.push(event), await fogServices(root, pristine, fogAfter(0)));
  assert.equal(first.ok, true);
  assert.ok(!quiet.some((event) => event.type === 'log' && /succeeded after/u.test(event.message)));
}));

test('state: when every allowed attempt fails the generation is a FAILURE: one error, no run manifest, no package, nothing that can be applied', async () => fixture(async ({ root, game, pristine, workspace }) => {
  const events = [];
  const fog = fogAfter(Infinity);
  const result = await generateRun({ config: config(game, true), workspacePath: workspace }, (event) => events.push(event), await fogServices(root, pristine, fog));
  assert.equal(result.ok, false);
  assert.equal(result.code, 'FOG_RETRIES_EXHAUSTED');
  assert.ok(fog.counter.calls >= 2 && fog.counter.calls <= 40, `bounded (${fog.counter.calls} attempts)`);
  assert.equal(events.filter((event) => event.type === 'log' && event.level === 'error').length, 1, 'the failure is reported once, after the last attempt');
  assert.ok(!('packagePath' in result), 'no package is offered');
  assert.deepEqual(await gsFindFiles(workspace, 'run-manifest.json'), [], 'no run-manifest.json exists anywhere in the run: the run is not a world');
  assert.ok(!events.some((event) => event.type === 'log' && /succeeded after/u.test(event.message)));
}));

test('state: a failed generation leaves the applied world exactly as it was, and its folder can never be applied', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-state-world-'));
  try {
    const gameDirectory = path.join(root, 'game');
    const pristine = path.join(root, 'pristine');
    const workspace = path.join(root, 'workspace-b');
    await gsWriteTree(gameDirectory, gsVanilla);
    await installation(pristine);
    const authority = new GameStateAuthority({ stateRoot: path.join(root, 'state'), isGameRunning: async () => false });
    const imported = await authority.importPristine(gameDirectory);
    assert.equal(imported.ok, true, JSON.stringify(imported));
    // World A is applied.
    const packageA = await gsFogPackage(root, imported.snapshot.snapshotId, { 'map/MapStudio/m10_00_00_00.msb': 'fog-msb-a', 'event/m10_00_00_00.emevd.dcx': 'fog-event-a' });
    const applied = await authority.activate(gameDirectory, packageA);
    assert.equal(applied.ok, true, JSON.stringify(applied));
    const before = await gsTreeHashes(gameDirectory);
    // World B fails after every attempt.
    const result = await generateRun({ config: config(gameDirectory, true), workspacePath: workspace }, () => {}, await fogServices(root, pristine, fogAfter(Infinity)));
    assert.equal(result.ok, false);
    assert.equal(result.code, 'FOG_RETRIES_EXHAUSTED');
    assert.deepEqual(await gsTreeHashes(gameDirectory), before, 'not one byte of the game changed');
    const state = await authority.detectState(gameDirectory);
    assert.equal(state.state, 'active');
    assert.equal(state.activePackage, path.resolve(packageA), 'world A is still the applied world');
    // The failed run is not a package: it cannot be applied now (a world is active) and not after restoring either.
    assert.equal((await authority.activate(gameDirectory, workspace)).ok, false);
    const restored = await authority.restore(gameDirectory);
    assert.equal(restored.ok, true, JSON.stringify(restored));
    const refused = await authority.activate(gameDirectory, workspace);
    assert.equal(refused.ok, false);
    assert.equal(refused.code, 'PACKAGE_INVALID');
    for (const directory of await readdir(workspace, { withFileTypes: true })) {
      if (directory.isDirectory()) assert.equal((await authority.activate(gameDirectory, path.join(workspace, directory.name))).ok, false, `${directory.name} is not applicable`);
    }
    assert.deepEqual(await gsTreeHashes(gameDirectory), Object.fromEntries(Object.entries(gsVanilla).map(([file, content]) => [file, sha(content)])), 'restored to vanilla, and the refused activations changed nothing');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('state: a success after an earlier failure clears the active error; the failure is kept only as history', async () => fixture(async ({ root, game, pristine, workspace }) => {
  const tracker = new OperationTracker(path.join(root, 'state'), new AppLogger(path.join(root, 'state', 'logs', 'backend.log')));
  const run = async (name, fog) => {
    const operation = tracker.begin('generate', { workspacePath: `${workspace}-${name}` });
    const result = await generateRun({ config: config(game, true), workspacePath: `${workspace}-${name}` }, (event) => operation.event(event), await fogServices(root, pristine, fog));
    operation.finish(result.ok ? { ok: true } : { ok: false, code: result.code, stage: result.stage });
    return { operation, result };
  };
  const failed = await run('first', fogAfter(Infinity));
  assert.equal(failed.result.ok, false);
  let store = readOperationStore(tracker.file);
  assert.equal(store.lastFailure.code, 'FOG_RETRIES_EXHAUSTED', 'the failure is the active error until something makes it good');
  assert.equal(store.generate.ok, false);
  // The next generation succeeds, after rejected attempts.
  const worked = await run('second', fogAfter(2));
  assert.equal(worked.result.ok, true);
  store = readOperationStore(tracker.file);
  assert.equal(store.generate.ok, true);
  assert.equal(store.generate.code, null);
  assert.equal(store.generate.counts.error, 0, 'the successful run logged no error');
  assert.equal(store.lastFailure, undefined, 'no active error remains');
  assert.equal(store.resolvedFailure.code, 'FOG_RETRIES_EXHAUSTED', 'the earlier failure is history');
  // A failure after a success is active again, and the next success clears it again.
  assert.equal((await run('third', fogAfter(Infinity))).result.ok, false);
  assert.equal(readOperationStore(tracker.file).lastFailure.code, 'FOG_RETRIES_EXHAUSTED');
  assert.equal((await run('fourth', fogAfter(0))).result.ok, true);
  assert.equal(readOperationStore(tracker.file).lastFailure, undefined);
}));
