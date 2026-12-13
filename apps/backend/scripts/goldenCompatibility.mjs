// Golden compatibility fixtures for generation profiles (docs/GENERATION_COMPATIBILITY.md).
//
// A fixture is a Seed Code created today together with the package it generates. A future application that still supports the
// profile must reproduce the same package from the Seed Code alone. This script drives the real pipeline (real engines, real
// FogHost) against a clean copy of Dark Souls Remastered:
//
//   verify   regenerate every fixture from its Seed Code and compare the package digests
//   record   create the fixtures of a NEW profile (refuses to touch an existing profile file)
//   probe    generate one fixture twice into different workspaces and list the files that differ (to pick the digest rules)
//
// RULE: never re-record a fixture file to make `verify` pass. If the output of an existing profile changed, the change is a
// compatibility break: restore the old behavior or add a NEW generation profile (docs/GENERATION_COMPATIBILITY.md).
//
// Usage (after `npm run build`; needs a clean game copy and the built helpers, like fogHostE2e.mjs):
//   DS1TR_GOLDEN_GAME_SOURCE=<clean game dir> node apps/backend/scripts/goldenCompatibility.mjs verify [--app-version 9.9.9]
//   DS1TR_GOLDEN_GAME_SOURCE=<clean game dir> node apps/backend/scripts/goldenCompatibility.mjs record ds1tr-gen-v3 compact-fog
//   DS1TR_GOLDEN_GAME_SOURCE=<clean game dir> node apps/backend/scripts/goldenCompatibility.mjs record ds1tr-gen-v4 roaming-boss-fit
//   DS1TR_GOLDEN_GAME_SOURCE=<clean game dir> node apps/backend/scripts/goldenCompatibility.mjs record ds1tr-gen-v6 compact-fog
//   DS1TR_GOLDEN_GAME_SOURCE=<clean game dir> node apps/backend/scripts/goldenCompatibility.mjs record ds1tr-gen-v7 upstream-fog
//   (set DS1TR_STATE_DIR to an empty folder to prepare the world data there; DS1TR_FOG_HOST / DS1TR_DATA_TOOL_EXE as usual)
//
// The profiles ds1tr-gen-v1 and ds1tr-gen-v2 were retired in 1.0.0: their fixture files were deleted (the one legitimate removal of fixtures; nothing was re-recorded) and
// `verify` covers exactly the fixture files that exist. The number of cases is counted, never hard-coded.

import { createHash } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, writeFile, mkdir, access } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { GameStateAuthority, executableName, managedRoots } from '../dist/core/gameState.js';
import { generateRun } from '../dist/core/generationPipeline.js';
import { prepareRun } from '../dist/core/seededRun.js';
import { encodeSeedCode } from '../dist/core/seedCode.js';
import { canonicalSettingsJson } from '../dist/core/canonicalSettings.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtureDirectory = path.join(here, '..', 'fixtures', 'golden');

/**
 * Files of a package that are not part of a world's identity: they embed the temporary workspace path or a per-run
 * attempt directory (the combined engine's own config and patch manifest). Everything else - including the placement plan
 * `randomizer.json` and every game file - is hashed.
 */
export const volatilePackageFiles = new Set(['config.json', 'patch-manifest.json', 'run-manifest.json']);

/**
 * The placement plan `randomizer.json` embeds the temporary workspace paths of its run, so it is hashed by what it decides:
 * its placement hash and the placements themselves.
 */
async function stablePlanHash(packagePath) {
  const plan = JSON.parse(await readFile(path.join(packagePath, 'randomizer.json'), 'utf8'));
  return createHash('sha256').update(JSON.stringify({ placementHash: plan.placementHash, placements: plan.placements })).digest('hex');
}

/**
 * The fog randomizer's own texts in the game languages other than the Seed Code's `fog.language` (FogHost adds them since 1.2.1 so the
 * game shows them whatever language it runs in). They are outside a world's recorded identity: the frozen fixtures predate them, they
 * decide nothing about the world, and the file of `fog.language` itself - the one FogMod writes - stays in the digest with its recorded hash.
 */
export function isLocalizedFogMessageCopy(filePath, fogLanguage) {
  const match = /^msg\/([A-Z]+)\/menu\.msgbnd\.dcx$/u.exec(filePath);
  return Boolean(fogLanguage) && match !== null && match[1] !== fogLanguage;
}

/** `fogLanguage` is given when a package is compared with a recorded fixture (record, verify); callers that compare two packages with each other omit it and hash every file. */
export async function packageDigest(files, packagePath, { fogLanguage = null } = {}) {
  const entries = files.filter((file) => !volatilePackageFiles.has(file.path) && !isLocalizedFogMessageCopy(file.path, fogLanguage)).map((file) => ({ path: file.path, sha256: file.sha256 }));
  for (const entry of entries) {
    if (entry.path === 'randomizer.json') entry.sha256 = await stablePlanHash(packagePath);
  }
  const lines = entries.map((entry) => `${entry.path}:${entry.sha256}`).sort();
  return { fileCount: lines.length, digest: createHash('sha256').update(lines.join(String.fromCharCode(10))).digest('hex'), files: Object.fromEntries(lines.map((line) => line.split(/:(?=[0-9a-f]{64}$)/u))) };
}

const defaults = {
  items: { enabled: true, randomizeWorldItems: true, randomizeProtectedItems: false, progressionLogic: true, guaranteeEarlyWeapon: true, balancedEarlyLoot: true,
    randomizeStartingClass: false, randomizeStartingEquipment: false, randomizeGifts: false, randomizeEnemyDrops: false, guaranteedEnemyDrops: false,
    randomizeShops: false, fashionSouls: true, soulItems: 'shuffled', startingItems: 'shield-2h' },
  enemies: { enabled: true, randomizeRegularEnemies: true, randomizeBosses: true, scaling: 'area', replaceMimics: true, replaceRespawningMosquitoes: true,
    preventSameEnemy: false, pinwheelChaos: false, gwynNerf: 'medium', secondGargoyle: 'replace',
    placement: { algorithm: 'permutation-v1', replacementChance: 100, normalReplacement: 'normals', fit: 'anywhere', difficultyMode: 'random',
      difficultyStrictness: 'loose', typeReplacement: 'disabled', customPool: null, bossReplacement: 'classic', uniqueBosses: false } },
  fog: { enabled: true, traversableFogs: true, bossFogs: true, areaWarps: true, majorPvpFogs: false, minorPvpFogs: false, lordvesselGates: false,
    randomStart: false, disconnectedFogs: false, noFallBedOfChaos: false, scaling: true, glitchedLogic: false, requireLordSouls: true,
    pacifistMode: false, language: 'ENGLISH' },
  output: { includeDlc: true, generateSpoilerLog: false },
};

const merge = (base, patch) => {
  if (patch === undefined) return structuredClone(base);
  const out = structuredClone(base);
  for (const [key, value] of Object.entries(patch)) {
    out[key] = value && typeof value === 'object' && !Array.isArray(value) ? merge(base[key] ?? {}, value) : value;
  }
  return out;
};

/** Compact Fog is a new generation profile because its project catalog and item tracking change generated worlds. */
export const v3ExtraCaseSets = {
  'compact-fog': [
    { name: 'v3-compact-full-triple', masterSeed: 'golden-v3-compact-full-triple', patch: {} },
  ],
};

/** Owner-approved roaming-boss fit rules are isolated to v4; v3 retains its exact historical candidate/fit behavior. */
export const v4ExtraCaseSets = {
  'roaming-boss-fit': [
    { name: 'v4-bosses-only-100-anywhere', masterSeed: 'golden-v2-bosses-only-100', patch: { items: { enabled: false }, fog: { enabled: false },
      enemies: { randomizeBosses: false, placement: { algorithm: 'sampling-v1', replacementChance: 100, normalReplacement: 'bosses', fit: 'anywhere', difficultyMode: 'random' } } } },
    { name: 'v4-both-100-boss-share', masterSeed: 'golden-v2-both-100', patch: { items: { enabled: false }, fog: { enabled: false },
      enemies: { randomizeBosses: false, placement: { algorithm: 'sampling-v1', replacementChance: 100, normalReplacement: 'both', bossChanceInNormalSlots: 100, fit: 'anywhere', difficultyMode: 'random' } } } },
    { name: 'v4-bosses-only-100-stay-dead', masterSeed: 'golden-v2-bosses-stay-dead', patch: { items: { enabled: false }, fog: { enabled: false },
      enemies: { randomizeBosses: false, placement: { algorithm: 'sampling-v1', replacementChance: 100, normalReplacement: 'bosses', roamingBossesStayDead: true, fit: 'anywhere', difficultyMode: 'random' } } } },
  ],
};

/** Corrected Compact Fog topology and boss-side arrival are frozen only in v5. */
export const v5ExtraCaseSets = {
  'compact-fog': [
    { name: 'v5-support-reproduction', masterSeed: '332055808', patch: {
      items: { enabled: false, randomizeStartingEquipment: true, randomizeGifts: true, randomizeEnemyDrops: true,
        randomizeShops: true, fashionSouls: true, soulItems: 'shuffled', startingItems: 'mixed-pool', keyPlacement: 'vanilla', laundromat: true },
      enemies: { enabled: false, randomizeBosses: true, scaling: 'area', replaceMimics: true, replaceRespawningMosquitoes: true,
        gwynNerf: 'medium', secondGargoyle: 'replace', placement: { algorithm: 'sampling-v1', replacementChance: 100,
          normalReplacement: 'both', fit: 'fits', difficultyMode: 'random', difficultyStrictness: 'loose', bossReplacement: 'bosses',
          bossChanceInNormalSlots: 10, roamingBossSouls: 100, roamingBossesStayDead: true, bossChanceInBossSlots: 90 } },
      fog: { traversableFogs: true, bossFogs: true, areaWarps: true, scaling: true, requireLordSouls: true, language: 'POLISH' },
      output: { generateSpoilerLog: true },
    } },
    { name: 'v5-compact-full-triple', masterSeed: 'golden-v5-route-search-7', patch: {} },
  ],
};

/**
 * ds1tr-gen-v6 (Compact Fog v3): a physically sound Asylum start and the general start-reachability rule instead of the Ceaseless post-boss check.
 * The cases pin the three worlds that motivated it, under the same master seeds and settings they had before:
 *  - the original confirmed hard-lock (master 332055808, Fog seed 4009337993: the Asylum hallway wall paired with the Ceaseless pocket);
 *  - the owner V5 smoke code (master 13825956), whose accepted V5 world traps the start in a four-area region;
 *  - a master seed whose five Fog attempts were all rejected by the V5 Ceaseless rule (golden-v5-route-search-2) and now generates;
 *  - the Triple defaults.
 */
export const v6ExtraCaseSets = {
  'compact-fog': [
    { name: 'v6-original-hardlock-reproduction', masterSeed: '332055808', patch: {
      items: { enabled: false, randomizeStartingEquipment: true, randomizeGifts: true, randomizeEnemyDrops: true,
        randomizeShops: true, fashionSouls: true, soulItems: 'shuffled', startingItems: 'mixed-pool', keyPlacement: 'vanilla', laundromat: true },
      enemies: { enabled: false, randomizeBosses: true, scaling: 'area', replaceMimics: true, replaceRespawningMosquitoes: true,
        gwynNerf: 'medium', secondGargoyle: 'replace', placement: { algorithm: 'sampling-v1', replacementChance: 100,
          normalReplacement: 'both', fit: 'fits', difficultyMode: 'random', difficultyStrictness: 'loose', bossReplacement: 'bosses',
          bossChanceInNormalSlots: 10, roamingBossSouls: 100, roamingBossesStayDead: true, bossChanceInBossSlots: 90 } },
      fog: { traversableFogs: true, bossFogs: true, areaWarps: true, scaling: true, requireLordSouls: true, language: 'POLISH' },
      output: { generateSpoilerLog: true },
    } },
    { name: 'v6-owner-smoke-start-trap', masterSeed: '13825956', patch: {
      items: { keyPlacement: 'vanilla', randomizeLordvessel: false, randomizeLordSouls: false, itemDifficulty: 'fair', laundromat: false },
      enemies: { placement: { bossChanceInNormalSlots: 10, roamingBossSouls: 50, roamingBossesStayDead: false, bossChanceInBossSlots: 90, hostileNpcs: false } },
    } },
    { name: 'v6-v5-rejected-route-search-2', masterSeed: 'golden-v5-route-search-2', patch: {} },
    { name: 'v6-compact-full-triple', masterSeed: 'golden-v6-compact-full-triple', patch: {} },
  ],
};

/**
 * ds1tr-gen-v7 (upstream FogMod world model): the original fog.txt is the whole physical Fog model, the item model is the upstream KeyItems/LotLocations, and the
 * data set is built offline (bundled fog.txt + inputs rebuilt from the installed game). The cases pin: the Triple defaults, Fog alone (the physical model without any
 * combined engine), and shuffled progression items with Lord Souls (the Items overlay moving upstream key items while the physical route stays upstream).
 */
export const v7ExtraCaseSets = {
  'upstream-fog': [
    { name: 'v7-upstream-triple', masterSeed: 'golden-v7-upstream-triple', patch: {} },
    { name: 'v7-upstream-fog-only', masterSeed: 'golden-v7-upstream-fog-only', patch: { items: { enabled: false }, enemies: { enabled: false } } },
    { name: 'v7-upstream-keys-shuffled-triple', masterSeed: 'golden-v7-keys-shuffled', patch: { items: { keyPlacement: 'shuffled', randomizeLordSouls: true } } },
  ],
};

export function buildSettings(patch) {
  const merged = merge(defaults, patch);
  return JSON.parse(JSON.stringify(merged));
}

/** Encode a fixture with its declared profile without promoting the profile used for ordinary new runs. */
export function seedCodeForProfile(profile, masterSeed, settings) {
  const normalized = prepareRun({ masterSeed, ...settings });
  if (!normalized.ok) throw new Error(`${profile}/${masterSeed}: ${normalized.code}: ${normalized.technical}`);
  return encodeSeedCode({ ...normalized.envelope, profile });
}

async function reconstruct(source, temp) {
  const game = path.join(temp, 'game');
  await cp(path.join(source, executableName), path.join(game, executableName));
  for (const managed of managedRoots) await cp(path.join(source, ...managed.split('/')), path.join(game, ...managed.split('/')), { recursive: true });
  const authority = new GameStateAuthority({ stateRoot: path.join(temp, 'state'), isGameRunning: async () => false });
  const imported = await authority.importPristine(game);
  if (!imported.ok) throw new Error(`pristine import failed: ${imported.code}`);
  return { game, authority };
}

async function run({ authority, game, temp }, request, label, appVersion) {
  const prepared = prepareRun({ gamePath: game, ...request });
  if (!prepared.ok) throw new Error(`${label}: ${prepared.code}: ${prepared.technical}`);
  const workspacePath = path.join(temp, `run-${label}-${Math.random().toString(16).slice(2)}`);
  await mkdir(workspacePath, { recursive: true });
  const result = await generateRun({ config: prepared.config, workspacePath, profile: prepared.profile, seedCode: prepared.seedCode }, (event) => {
    // DS1TR_GOLDEN_VERBOSE=1 prints the warnings and failures of the helpers (a failing case says why).
    if (process.env.DS1TR_GOLDEN_VERBOSE && event.type === 'log' && (event.level === 'warning' || /fail|error|exception|Details/iu.test(event.message))) console.error(`[${label}] ${event.message.slice(0, 600)}`);
  }, {
    getPristineSource: (gamePath) => authority.getPristineSource(gamePath),
    ...(appVersion ? { appVersion } : {}),
  });
  return { prepared, result };
}

async function main() {
  const [mode, argument] = process.argv.slice(2);
  const source = process.env.DS1TR_GOLDEN_GAME_SOURCE;
  if (!['verify', 'record', 'probe'].includes(mode) || !source) {
    console.error('Usage: DS1TR_GOLDEN_GAME_SOURCE=<clean game dir> goldenCompatibility.mjs verify|record <profile>|probe <case>');
    process.exit(2);
  }
  const appVersionFlag = process.argv.indexOf('--app-version');
  const appVersion = appVersionFlag > 0 ? process.argv[appVersionFlag + 1] : undefined;
  const temp = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-golden-'));
  try {
    const context = { ...(await reconstruct(source, temp)), temp };
    if (mode === 'probe') {
      const specs = [v3ExtraCaseSets, v4ExtraCaseSets, v5ExtraCaseSets, v6ExtraCaseSets, v7ExtraCaseSets].flatMap((sets) => Object.values(sets).flat());
      const spec = specs.find((entry) => entry.name === argument) ?? specs.find((entry) => entry.name === 'v7-upstream-triple');
      const settings = buildSettings(spec.patch);
      const request = { masterSeed: spec.masterSeed, ...settings };
      const first = await run(context, request, 'a', appVersion);
      const second = await run(context, request, 'b', appVersion);
      if (!first.result.ok || !second.result.ok) throw new Error(`probe failed: ${first.result.message ?? ''} ${second.result.message ?? ''}`);
      const a = new Map(Object.entries((await packageDigest(first.result.manifest.files, first.result.packagePath)).files));
      const b = new Map(Object.entries((await packageDigest(second.result.manifest.files, second.result.packagePath)).files));
      const differing = [...a.keys()].filter((key) => a.get(key) !== b.get(key));
      console.log(`files ${a.size}; differing between two workspaces: ${differing.join(', ') || 'none'}`);
      return;
    }
    if (mode === 'record') {
      const profile = argument;
      const setName = process.argv[4] && !process.argv[4].startsWith('--') ? process.argv[4] : null;
      const profileSets = { 'ds1tr-gen-v3': v3ExtraCaseSets, 'ds1tr-gen-v4': v4ExtraCaseSets, 'ds1tr-gen-v5': v5ExtraCaseSets, 'ds1tr-gen-v6': v6ExtraCaseSets, 'ds1tr-gen-v7': v7ExtraCaseSets }[profile];
      if (!profileSets) throw new Error(`${profile} is not a supported generation profile with golden case sets.`);
      const caseList = setName ? profileSets[setName] : [];
      if (!caseList) throw new Error(`Unknown extra case set ${setName}.`);
      const target = path.join(fixtureDirectory, setName ? `${profile}.${setName}.json` : `${profile}.json`);
      const exists = await access(target).then(() => true, () => false);
      if (exists) throw new Error(`${target} exists. Golden fixtures are never re-recorded; a changed output needs a NEW generation profile.`);
      const cases = [];
      for (const spec of caseList) {
        const settings = buildSettings(spec.patch);
        const seedCode = seedCodeForProfile(profile, spec.masterSeed, settings);
        const { prepared, result } = await run(context, { seedCode }, spec.name, appVersion);
        if (!result.ok) throw new Error(`${spec.name}: ${result.code}: ${result.message}`);
        const grace = Object.values(result.manifest.enemyPlacement.summary?.maps ?? {}).filter((map) => map.customPoolModelGrace).length;
        cases.push({
          name: spec.name, seedCode: prepared.seedCode, masterSeed: prepared.config.masterSeed, profile: prepared.profile.id,
          settings: JSON.parse(canonicalSettingsJson(prepared.envelope.settings)),
          expected: {
            ...(await packageDigest(result.manifest.files, result.packagePath, { fogLanguage: prepared.config.fog.language })),
            modelGraceMaps: grace,
            attempts: result.manifest.attempts.map((attempt) => attempt.result),
            fogSeeds: result.manifest.attempts.map((attempt) => attempt.fogSeed),
          },
        });
        console.log(`${spec.name}: ${result.manifest.files.length} files, grace maps ${grace}, attempts ${result.manifest.attempts.map((a) => a.result).join(',')}`);
      }
      await mkdir(fixtureDirectory, { recursive: true });
      await writeFile(target, `${JSON.stringify({ profile, recordedAt: new Date().toISOString(), cases }, null, 2)}\n`);
      console.log(`recorded ${cases.length} cases in ${target}`);
      return;
    }
    // verify
    const { readdir } = await import('node:fs/promises');
    let failed = 0;
    let checked = 0;
    const perProfile = new Map();
    for (const file of (await readdir(fixtureDirectory)).filter((name) => name.endsWith('.json')).sort()) {
      const fixture = JSON.parse(await readFile(path.join(fixtureDirectory, file), 'utf8'));
      for (const entry of fixture.cases) {
        // DS1TR_GOLDEN_ONLY=name,name verifies only those cases.
        if (process.env.DS1TR_GOLDEN_ONLY && !process.env.DS1TR_GOLDEN_ONLY.split(',').includes(entry.name)) continue;
        checked += 1;
        perProfile.set(fixture.profile, (perProfile.get(fixture.profile) ?? 0) + 1);
        const { prepared, result } = await run(context, { seedCode: entry.seedCode }, entry.name, appVersion);
        const actual = result.ok ? await packageDigest(result.manifest.files, result.packagePath, { fogLanguage: prepared.config.fog.language }) : null;
        const good = result.ok && actual.digest === entry.expected.digest && prepared.profile.id === entry.profile
          && prepared.config.masterSeed === entry.masterSeed && canonicalSettingsJson(prepared.envelope.settings) === JSON.stringify(entry.settings);
        if (!good) {
          failed += 1;
          const differing = actual ? Object.keys(entry.expected.files).filter((key) => entry.expected.files[key] !== actual.files[key]) : [];
          console.log(`FAIL ${fixture.profile}/${entry.name}: ${result.ok ? `digest ${actual.digest} != ${entry.expected.digest}; differing: ${differing.join(', ')}` : `${result.code}: ${result.message}`}`);
        } else {
          console.log(`PASS ${fixture.profile}/${entry.name} (${actual.fileCount} files${appVersion ? `, app version ${appVersion}` : ''})`);
        }
      }
    }
    const breakdown = [...perProfile].map(([profileId, count]) => `${profileId}: ${count}`).join(', ');
    console.log(failed === 0 ? `RESULT: PASS (${checked - failed}/${checked} cases; ${breakdown})` : `RESULT: FAIL (${failed} of ${checked} cases; ${breakdown})`);
    if (failed > 0) process.exitCode = 1;
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
