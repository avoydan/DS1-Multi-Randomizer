import { createHash } from 'node:crypto';
import { applyOwnerQaLoadout, ownerQaLoadoutEnabled } from '../adapters/ownerQaLoadout.js';
import type { OwnerQaLoadoutResult } from '../adapters/ownerQaLoadout.js';
import { access, copyFile, cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { EnemyPlacementAlgorithm, FogLanguage, RandomizerConfig } from '@ds1tr/contracts';
import { executeCombinedGeneration, type CombinedGenerationResult } from '../adapters/combinedRandomizerBridge.js';
import { buildFogCompatibility, decideFogRetry, defaultFogRetryBounds, planFogStaging } from '../adapters/fogCompatibility.js';
import { FogHostProcess, fogHostSchemaVersion, type FogHostRequest, type FogHostResponse } from '../adapters/fogHostProcess.js';
import { userMessageFor } from './userMessages.js';
import { trackedItemsFromCompactProjection, type FogTrackedItems } from '../adapters/fogItemRules.js';
import { trackedItemsFromUpstreamProjection } from '../adapters/upstreamFogProjection.js';
import { loadProgressionModel, type ProgressionModel, type ProgressionModelResult, type ProgressionModelVariant } from '../adapters/progressionModel.js';
import { resolveFogPrerequisites, type FogPreparationContext, type FogPrerequisiteFailure, type FogPrerequisites } from '../adapters/fogPrerequisites.js';
import { effectiveCombinedEnabled, validateRandomizerConfig } from './configValidation.js';
import { validateInstallation } from './installation.js';
import { deriveAttemptSeeds } from './seeds.js';
import { checkProfileComponents, currentGenerationProfile, fogHostRuntimeForProfile, type GenerationProfile } from './generationProfiles.js';
import type { PlacementSummary } from './placementDiagnostics.js';

/** Set to `detail` to add one record per slot to the sampling-v1 diagnostics in randomizer.json (debugging only). */
const placementDiagnosticsVariable = 'DS1TR_PLACEMENT_DIAGNOSTICS';

export interface GenerationRequest {
  config: RandomizerConfig;
  workspacePath: string;
  /**
   * The generation profile this run reproduces (seed derivation, retry bounds, engine versions). When given, the run also
   * stops if an engine is not one the profile lists, so a changed component can never silently change a Seed Code's world.
   * Without it the current profile's derivation and retries apply and the components are not checked (unit tests with stubs).
   */
  profile?: GenerationProfile;
  /** The Seed Code of this run, recorded in the manifest. */
  seedCode?: string;
  /** Local gameplay convenience. It is outside RandomizerConfig and world identity. */
  skillIssueMode?: boolean;
}

export type GenerationEvent =
  | { type: 'progress'; stage: string; progress: number; message: string }
  | { type: 'log'; stage: string; level: 'info' | 'warning' | 'error'; message: string; component?: 'data-tool' | 'fog-host' };

export interface GenerationManifest {
  schemaVersion: 1;
  appVersion: string;
  /** Generation profile and Seed Code of the run (null when the caller did not use a Seed Code). */
  generationProfile: string | null;
  seedCode: string | null;
  game: 'DSR';
  masterSeed: string;
  /** Snapshot the package was generated from; activation refuses any other. */
  pristineSnapshotId: string | null;
  /** Package-relative directory mirroring the game root ('' = package root). */
  gameTreeRoot: string;
  /** True only for a launcher-only run that activates without writing game files. */
  noRandomization?: boolean;
  /** Present only when the local Skill Issue Mode post-generation overlay was applied. */
  ownerQaLoadout?: true;
  options: Omit<RandomizerConfig, 'gamePath' | 'masterSeed'>;
  /** Which enemy placement algorithm produced the layout, and the RNG version of its own streams (null: the frozen engine version). */
  enemyPlacement: {
    algorithm: EnemyPlacementAlgorithm;
    rngVersion: string | null;
    /** Hash of the derived class table the sampler used (sampling-v1 only). */
    classTableHash: string | null;
    /** Planner counters of the last combined attempt (sampling-v1 only). */
    summary: PlacementSummary | null;
    /** The placement validation summary of the last combined attempt: what was placed, wake-up events, own rows, retries, fallbacks and safety exclusions. */
    validation: Record<string, unknown> | null;
  };
  /** Key placement (Part H): null unless it ran. Counters and the model identity only; the locations are in the placements file and the spoiler. */
  keyPlacement: { mode: 'shuffled' | 'race' | 'race-plus' | 'vanilla'; effectiveMode: string; itemDifficulty: string; lordvessel: boolean; lordSouls: boolean; modelAnnotationSha256: string | null; summary: Record<string, unknown> | null } | null;
  attempts: Array<{ combinedAttempt: number; fogAttempt: number; combinedSeed: string; fogSeed: number; result: string }>;
  engines: { combined?: string; fog?: string };
  validation: string[];
  files: Array<{ path: string; size: number; sha256: string }>;
}

export type GenerationResult =
  | { ok: true; packagePath: string; manifestPath: string; manifest: GenerationManifest }
  | { ok: false; code: string; message: string; stage: string; manifest: GenerationManifest };

export interface PristineSource { directory: string; snapshotId?: string }
export type { FogPrerequisites } from '../adapters/fogPrerequisites.js';

export interface GenerationDependencies {
  /** Must return an independently verified, backend-owned pristine snapshot. */
  getPristineSource: (gamePath: string) => Promise<PristineSource | null>;
  /** Why the saved original files may not feed a generation (unverified, mismatching, unsupported game version); null when they may. Optional: tests and QA tools that bring their own pristine source omit it. */
  pristineBlock?: (gamePath: string) => Promise<{ code: string; message: string } | null>;
  /** The read set depends on the Fog message language. */
  getFogPrerequisites: (language: FogLanguage, context?: FogPreparationContext) => Promise<FogPrerequisites | FogPrerequisiteFailure | null>;
  combined: typeof executeCombinedGeneration;
  fog: FogHostProcess;
  /** The progression model of the prepared world data (key placement only). */
  progressionModel: (prerequisites: FogPrerequisites, variant: ProgressionModelVariant) => Promise<ProgressionModelResult>;
  ownerQaLoadoutEnabled: () => boolean;
  ownerQaLoadout: (gameRoot: string, packagePath: string, onLog: (stream: 'stdout' | 'stderr', message: string) => void) => Promise<OwnerQaLoadoutResult>;
  /** Recorded in the manifest only; it never influences the output (a Seed Code does not depend on the app version). */
  appVersion: string;
}

const defaults: GenerationDependencies = {
  // A caller-supplied directory is never accepted as proof of pristine data.
  getPristineSource: async () => null,
  // FogHost from tools/fog-host plus the world data the application prepares itself, locally (worldData.ts). Nothing is downloaded and there is no override.
  getFogPrerequisites: (language, context) => resolveFogPrerequisites(language, process.env, context),
  combined: executeCombinedGeneration,
  fog: new FogHostProcess(),
  progressionModel: (prerequisites, variant) => loadProgressionModel(prerequisites, undefined, variant),
  ownerQaLoadoutEnabled: () => ownerQaLoadoutEnabled(),
  ownerQaLoadout: (gameRoot, packagePath, onLog) => applyOwnerQaLoadout(gameRoot, packagePath, { onLog }),
  appVersion: '0.46.2',
};

async function fingerprint(file: string): Promise<{ size: number; sha256: string }> {
  const content = await readFile(file);
  return { size: content.length, sha256: createHash('sha256').update(content).digest('hex') };
}

function contained(parent: string, child: string): boolean {
  const relative = path.relative(path.resolve(parent), path.resolve(child));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

async function requireFile(file: string): Promise<void> { await access(file); }

async function collectFiles(root: string, directory = root): Promise<GenerationManifest['files']> {
  const files: GenerationManifest['files'] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await collectFiles(root, target));
    else if (entry.isFile() && entry.name !== 'run-manifest.json') {
      files.push({ path: path.relative(root, target).replaceAll('\\', '/'), ...await fingerprint(target) });
    } else if (!entry.isFile()) throw new Error(`Unsupported package entry: ${target}`);
  }
  return files.sort((a, b) => a.path.localeCompare(b.path, 'en'));
}

/** Generation never writes to the game installation or pristine source. */
export async function generateRun(
  request: GenerationRequest,
  onEvent: (event: GenerationEvent) => void = () => {},
  dependencies: Partial<GenerationDependencies> = {},
): Promise<GenerationResult> {
  const services = { ...defaults, ...dependencies };
  validateRandomizerConfig(request.config);
  const config = request.config;
  const skillIssueMode = request.skillIssueMode === true || services.ownerQaLoadoutEnabled();
  const noRandomization = !effectiveCombinedEnabled(config) && !config.fog.enabled;
  const profile = request.profile ?? currentGenerationProfile();
  const fogRuntime = fogHostRuntimeForProfile(profile);
  const bounds = profile.retryBounds;
  const drift = (observed: Parameters<typeof checkProfileComponents>[1]): string | null =>
    (request.profile ? checkProfileComponents(request.profile, observed) : null);
  const workspace = typeof request.workspacePath === 'string' && request.workspacePath
    ? path.resolve(request.workspacePath) : '';
  const manifest: GenerationManifest = {
    schemaVersion: 1, appVersion: services.appVersion, generationProfile: request.profile?.id ?? null, seedCode: request.seedCode ?? null,
    game: 'DSR', masterSeed: config.masterSeed,
    pristineSnapshotId: null, gameTreeRoot: '', noRandomization: noRandomization && !skillIssueMode,
    options: { items: config.items, enemies: config.enemies, fog: config.fog, output: config.output },
    enemyPlacement: {
      algorithm: config.enemies.placement.algorithm,
      rngVersion: config.enemies.placement.algorithm === 'sampling-v1' ? 'enemy-placement-v1' : null,
      classTableHash: null, summary: null, validation: null,
    },
    keyPlacement: null,
    attempts: [], engines: {}, validation: [], files: [],
  };
  // The primary message is plain language; the exact reason stays in the log and the manifest.
  const fail = (stage: string, code: string, technical: string): GenerationResult => {
    const message = userMessageFor(code, technical);
    if (message !== technical) {
      manifest.validation.push(`${stage}: ${code}: ${technical}`);
      onEvent({ type: 'log', stage, level: 'info', message: `Details: ${code}: ${technical}` });
    }
    onEvent({ type: 'log', stage, level: 'error', message });
    return { ok: false, stage, code, message, manifest };
  };
  const progress = (stage: string, value: number, message: string): void =>
    onEvent({ type: 'progress', stage, progress: value, message });
  /**
   * The run is accepted. A run is atomic: it is either this success (a written run-manifest.json) or `fail` (none). The attempts the engines rejected before the accepted one were
   * RETRIES that worked: they are information for the log, never an error, and never visible to the person as one (docs/ARCHITECTURE.md).
   */
  const succeeded = (result: GenerationResult): GenerationResult => {
    const attempts = manifest.attempts.length;
    if (result.ok && attempts > 1) {
      onEvent({ type: 'log', stage: 'package', level: 'info', message: `${config.fog.enabled ? 'Fog generation' : 'Generation'} succeeded after ${attempts} attempts (${attempts - 1} rejected and retried).` });
    }
    return result;
  };

  if (!workspace || contained(config.gamePath, workspace)) {
    return fail('verify', 'WORKSPACE_UNSAFE', 'Choose a workspace outside the game installation.');
  }
  const installation = await validateInstallation(config.gamePath);
  if (!installation.valid) return fail('verify', 'GAME_INVALID', installation.problems.join(' '));
  progress('verify', 0.05, 'DSR installation verified.');

  const closed = services.pristineBlock ? await services.pristineBlock(config.gamePath) : null;
  if (closed) return fail('import', closed.code, closed.message);
  const pristine = await services.getPristineSource(config.gamePath);
  if (!pristine) return fail('import', 'PRISTINE_IMPORT_REQUIRED',
    'Import and verify a clean DSR snapshot with the backend pristine-data authority before generation.');
  if (contained(config.gamePath, pristine.directory) || contained(pristine.directory, config.gamePath)
    || contained(pristine.directory, workspace) || contained(workspace, pristine.directory)) {
    return fail('import', 'PRISTINE_SOURCE_UNSAFE', 'The verified pristine source, game installation and workspace must be separate.');
  }
  const cleanInstallation = await validateInstallation(pristine.directory);
  if (!cleanInstallation.valid) return fail('import', 'PRISTINE_SOURCE_INVALID', cleanInstallation.problems.join(' '));
  manifest.pristineSnapshotId = pristine.snapshotId ?? null;
  progress('import', 0.1, 'Verified pristine source available.');

  const applyQaOverlay = async (packagePath: string): Promise<GenerationResult | null> => {
    if (!skillIssueMode) return null;
    progress('package', 0.92, 'Applying Skill Issue Mode starting loadout.');
    const result = await services.ownerQaLoadout(pristine.directory, packagePath, (stream, message) => {
      onEvent({ type: 'log', stage: 'package', level: stream === 'stderr' ? 'warning' : 'info', message, component: 'data-tool' });
    });
    if (!result.ok) {
      const detail = [result.message, result.stderr].filter(Boolean).join(' ');
      return fail('package', result.code, detail);
    }
    manifest.ownerQaLoadout = true;
    manifest.validation.push('Skill Issue Mode starting loadout applied and CharaInitParam invariants verified.');
    return null;
  };

  // Key placement evaluates FogMod's own world graph, so it needs the prepared world data even when the fog randomizer itself is off.
  const keyMode = config.items.keyPlacement ?? 'vanilla';
  // Race Mode + differs from Race Mode only by the skips of its graph; with the fog randomizer on, the world is rebuilt around the key pickups and FogMod
  // (which assumes no skips unless its own glitched logic is on) is the authority, so the skips would only make FogMod's layout impossible: the run is planned as Race Mode.
  const engineKeyMode = keyMode === 'race-plus' && config.fog.enabled ? 'race' : keyMode;
  const keysOn = effectiveCombinedEnabled(config) && config.items.enabled && config.items.randomizeWorldItems && keyMode !== 'vanilla';
  // Item difficulty orders the candidate locations by depth in the world graph, so it needs the same model (the vanilla variant) as key placement.
  const difficultyOn = effectiveCombinedEnabled(config) && config.items.enabled && (config.items.itemDifficulty ?? 'fair') !== 'fair';
  const keysShuffled = keysOn || difficultyOn;
  if ((config.fog.enabled || keysShuffled) && !fogRuntime) {
    return fail('fog', 'GENERATION_PROFILE_MISMATCH', `Generation profile ${profile.id} has no supported FogHost runtime contract.`);
  }
  let fogReady: FogPrerequisites | null = null;
  if (config.fog.enabled || keysShuffled) {
    progress('fog', 0.12, config.fog.enabled ? 'Preparing fog randomizer...' : 'Preparing world data for key placement...');
    const prerequisites = await services.getFogPrerequisites(config.fog.language, {
      pristineDirectory: pristine.directory,
      fogRuntime: fogRuntime!,
      onProgress: (event) => progress('fog', 0.12 + 0.03 * event.fraction, event.message),
    });
    if (!prerequisites) {
      return config.fog.enabled
        ? fail('fog', 'FOG_PREREQUISITES_MISSING', 'The fog randomizer is not available in this installation. Turn it off, or download DS1 Multi Randomizer again.')
        : fail('combined', 'KEY_PLACEMENT_MODEL_UNAVAILABLE', 'World data for key placement is not available in this installation.');
    }
    if ('failure' in prerequisites) {
      const { code, userMessage, technical } = prerequisites.failure;
      manifest.validation.push(`fog randomizer: ${code}: ${technical}`);
      onEvent({ type: 'log', stage: 'fog', level: 'info', message: `Details: ${code}: ${technical}` });
      if (!config.fog.enabled) return fail('combined', 'KEY_PLACEMENT_MODEL_UNAVAILABLE', `${code}: ${technical}`);
      return fail('fog', code === 'FOG_HOST_MISSING' ? 'FOG_PREREQUISITES_MISSING' : code, userMessage);
    }
    fogReady = prerequisites;
    const dataDrift = drift({
      worldDataId: prerequisites.worldDataId,
      compactCatalogVersion: prerequisites.compactProjection?.catalogVersion,
      compactCatalogFingerprint: prerequisites.compactProjection?.catalogFingerprint,
      upstreamAnnotationSha256: prerequisites.upstreamProjection?.annotationSha256,
    });
    if (dataDrift) return fail('fog', 'GENERATION_PROFILE_MISMATCH', dataDrift);
    try { await requireFile(fogReady.executablePath); await access(fogReady.dataRoot); }
    catch { return fail('fog', 'FOG_PREREQUISITES_MISSING', 'The fog randomizer files could not be found. Click Retry; if it keeps failing, download DS1 Multi Randomizer again.'); }
  }

  // The fog randomizer follows items by lot, through the same projection FogHost reads: the Compact catalog (v3 to v6) or the bundled upstream fog.txt (v7).
  let fogTrackedItems: FogTrackedItems | null = null;
  if (fogReady) {
    if (profile.fogAnnotationSource === 'upstream-v7') {
      // The semantic source is the upstream fog.txt (every KeyItem, every LotLocation); the Items randomizer then decides where the items go and FogMod's ItemReader reads that placement.
      if (!fogReady.upstreamProjection) return fail('fog', 'FOG_UPSTREAM_PROJECTION_UNAVAILABLE', 'The upstream fog projection is missing.');
      fogTrackedItems = trackedItemsFromUpstreamProjection(fogReady.upstreamProjection);
    } else {
      if (!fogReady.compactProjection) return fail('fog', 'FOG_COMPACT_PROJECTION_UNAVAILABLE', 'The Compact catalog projection is missing.');
      fogTrackedItems = trackedItemsFromCompactProjection(fogReady.compactProjection);
    }
  }

  let progressionModel: ProgressionModel | null = null;
  if (keysShuffled && fogReady) {
    const loaded = await services.progressionModel(fogReady, engineKeyMode === 'race-plus' ? 'race-plus' : 'vanilla');
    if (!loaded.ok) {
      manifest.validation.push(`key placement: ${loaded.code}: ${loaded.technical}`);
      onEvent({ type: 'log', stage: 'combined', level: 'info', message: `Details: ${loaded.code}: ${loaded.technical}` });
      return fail('combined', loaded.code, loaded.technical);
    }
    progressionModel = loaded.model;
    manifest.keyPlacement = {
      mode: keyMode, effectiveMode: engineKeyMode, itemDifficulty: config.items.itemDifficulty ?? 'fair', lordvessel: config.items.randomizeLordvessel ?? false, lordSouls: config.items.randomizeLordSouls ?? false,
      modelAnnotationSha256: loaded.model.annotationSha256, summary: null,
    };
  }

  const combinedEnabled = !noRandomization && effectiveCombinedEnabled(config);
  let combinedAttempt = 0;
  let fogAttempt = 0;
  while (combinedAttempt < bounds.maxCombinedAttempts) {
    const seeds = deriveAttemptSeeds(config.masterSeed, combinedAttempt, 0, profile.seedDerivation);
    const attemptWorkspace = path.join(workspace, `combined-${combinedAttempt}`);
    let combined: CombinedGenerationResult | null = null;
    if (combinedEnabled) {
      progress('combined', 0.15, 'Generating items and enemies.');
      combined = await services.combined({
        gamePath: pristine.directory, workspacePath: attemptWorkspace,
        masterSeed: config.masterSeed, combinedSeed: seeds.combined,
        items: engineKeyMode === keyMode ? config.items : { ...config.items, keyPlacement: engineKeyMode }, enemies: config.enemies,
        roamingBossDestinationPolicy: profile.roamingBossDestinationPolicy,
        roamingBossFitPolicy: profile.roamingBossFitPolicy,
        generateSpoilerLog: config.output.generateSpoilerLog,
        includeDlc: config.output.includeDlc,
        placementDiagnosticsLevel: process.env[placementDiagnosticsVariable] === 'detail' ? 'detail' : 'summary',
        fogTrackedItems,
        progressionModel,
      }, (event) => {
        if (event.type === 'log') onEvent({ ...event, stage: 'combined' });
        else progress('combined', 0.15 + event.progress * 0.4, event.message ?? 'Combined generation.');
      });
      if (!combined.ok) {
        manifest.attempts.push({ combinedAttempt, fogAttempt: 0, combinedSeed: seeds.combined, fogSeed: seeds.fog, result: combined.code });
        if (combined.retryable && combinedAttempt + 1 < bounds.maxCombinedAttempts) {
          combinedAttempt++;
          continue;
        }
        return fail('combined', combined.code, combined.message);
      }
      manifest.engines.combined = combined.randomizerVersion;
      const combinedDrift = drift({ combinedRandomizerVersion: combined.randomizerVersion });
      if (combinedDrift) return fail('validation', 'GENERATION_PROFILE_MISMATCH', combinedDrift);
      manifest.enemyPlacement.classTableHash = combined.placementDiagnostics?.classTableHash ?? null;
      manifest.enemyPlacement.summary = combined.placementDiagnostics?.summary ?? null;
      manifest.enemyPlacement.validation = combined.placementValidation ?? null;
      if (manifest.keyPlacement) manifest.keyPlacement.summary = combined.keyPlacement ?? null;
    }
    const packagePath = combined?.ok ? combined.seedDirectory : path.join(attemptWorkspace, 'fog-only');
    if (combined?.ok) {
      try {
        const patch = JSON.parse(await readFile(combined.patchManifestPath, 'utf8')) as unknown;
        const placements = JSON.parse(await readFile(combined.placementsPath, 'utf8')) as unknown;
        const base = path.join(workspace, `fog-${combinedAttempt}-0`, 'base');
        const bridge = buildFogCompatibility(patch, placements, base);
        if (!bridge.ok) return fail('validation', bridge.code, bridge.problems.join(' '));
        for (const file of bridge.value.combinedFiles) {
          const output = path.join(packagePath, 'mod', file.path);
          const actual = await fingerprint(output);
          if (actual.sha256 !== file.combinedSha256) {
            return fail('validation', 'COMBINED_OUTPUT_MISMATCH', `Combined output hash mismatch: ${file.path}`);
          }
        }
        manifest.validation.push('Combined shared output hashes verified.');
      } catch (error) {
        return fail('validation', 'COMBINED_OUTPUT_INVALID', `Cannot validate combined package: ${String(error)}`);
      }
    }
    progress('validation', 0.6, 'Combined package validated.');

    if (!config.fog.enabled) {
      manifest.attempts.push({ combinedAttempt, fogAttempt: 0, combinedSeed: seeds.combined, fogSeed: seeds.fog, result: 'success' });
      // Combined-only packages mirror the game root under mod/.
      manifest.gameTreeRoot = combined?.ok ? 'mod' : '';
      const qaFailure = await applyQaOverlay(packagePath);
      if (qaFailure) return qaFailure;
      return succeeded(await finish(packagePath, manifest, progress, fail));
    }
    let retryCombined = false;
    // With shuffled keys a fog layout that cannot be found is a conflict between the key placement and the fog options (typed FOG_KEY_CONFLICT).
    const fogFailureCode = (code: string): string => (manifest.keyPlacement ? 'FOG_KEY_CONFLICT' : code);
    for (fogAttempt = 0; fogAttempt < bounds.maxFogAttempts; fogAttempt++) {
      const attemptSeeds = deriveAttemptSeeds(config.masterSeed, combinedAttempt, fogAttempt, profile.seedDerivation);
      const attemptDirectory = path.join(workspace, `fog-${combinedAttempt}-${fogAttempt}`);
      let compatibility;
      try {
        const patch = combined?.ok ? JSON.parse(await readFile(combined.patchManifestPath, 'utf8')) as unknown
          : { schemaVersion: 2, patchedMaps: [], events: [], gameParam: null };
        const placements = combined?.ok ? JSON.parse(await readFile(combined.placementsPath, 'utf8')) as unknown : {};
        const bridge = buildFogCompatibility(patch, placements, path.join(attemptDirectory, 'base'));
        if (!bridge.ok) return fail('fog', bridge.code, bridge.problems.join(' '));
        compatibility = bridge.value;
      } catch (error) { return fail('fog', 'FOG_BRIDGE_INPUT_INVALID', String(error)); }
      const staging = planFogStaging({
        pristineDirectory: pristine.directory, packageDirectory: packagePath,
        attemptDirectory, readSet: fogReady!.readSet, combinedFiles: compatibility.combinedFiles,
      });
      if (!staging.ok) return fail('fog', staging.code, staging.problems.join(' '));
      try {
        if (combined?.ok) {
          // Preserve combined outputs FogMod does not read or rewrite.
          await cp(path.join(packagePath, 'mod'), staging.value.stagingDirectory, { recursive: true });
        }
        for (const directory of staging.value.directories) await mkdir(directory, { recursive: true });
        for (const file of staging.value.copies) {
          await mkdir(path.dirname(file.to), { recursive: true });
          await copyFile(file.from, file.to);
        }
        for (const file of compatibility.combinedFiles) {
          const actual = await fingerprint(path.join(staging.value.baseDirectory, file.path));
          if (actual.sha256 !== file.baseSha256) throw new Error(`Pristine merge base hash mismatch: ${file.path}`);
        }
      } catch (error) { return fail('fog', 'FOG_STAGING_FAILED', String(error)); }
      progress('fog', 0.7, 'Generating fog layout.');
      const { enabled: _enabled, language, ...options } = config.fog;
      const commonRequest = {
        game: 'DS1R' as const, mode: 'write' as const, seed: attemptSeeds.fog, options, language,
        fogDataRoot: fogReady!.dataRoot, stagingDirectory: staging.value.stagingDirectory,
        logPath: staging.value.logPath, compatibility,
      };
      const fogRequest: FogHostRequest = { schemaVersion: fogHostSchemaVersion, ...commonRequest,
        annotationSource: fogRuntime!.annotationSource,
        pristineGameDirectory: pristine.directory,
        expectedAnnotationFingerprint: fogReady!.compactProjection?.catalogFingerprint ?? fogReady!.upstreamProjection?.annotationSha256 ?? '' };
      const response: FogHostResponse = await services.fog.execute({
        executablePath: fogReady!.executablePath,
        requestPath: staging.value.requestPath, responsePath: staging.value.responsePath,
        timeoutMs: 300_000,
        request: fogRequest,
      }, (event) => {
        if (event.type === 'log') onEvent({ type: 'log', stage: 'fog', level: event.stream === 'stderr' ? 'warning' : 'info', message: event.message, component: 'fog-host' });
        else progress('fog', 0.75, event.message);
      });
      if (!response.ok) {
        manifest.attempts.push({ combinedAttempt, fogAttempt, combinedSeed: attemptSeeds.combined,
          fogSeed: attemptSeeds.fog, result: response.error.code });
        const decision = decideFogRetry(response.error, { combinedAttempt, fogAttempt }, bounds);
        if (decision.action === 'retry-fog') continue;
        if (decision.action === 'retry-combined') { retryCombined = true; break; }
        const retriesExhausted = /retries exhausted/u.test(decision.reason);
        const failureCode = retriesExhausted ? fogFailureCode('FOG_RETRIES_EXHAUSTED') : response.error.code;
        return fail('fog', failureCode, decision.reason);
      }
      manifest.engines.fog = `${response.hostVersion} / ${response.fogModCommit}`;
      const fogDrift = drift({ fogHostVersion: response.hostVersion, fogModCommit: response.fogModCommit });
      if (fogDrift) return fail('validation', 'GENERATION_PROFILE_MISMATCH', fogDrift);
      try {
        for (const file of response.files) {
          const actual = await fingerprint(path.join(staging.value.stagingDirectory, file.path));
          if (actual.size !== file.size || actual.sha256 !== file.sha256) {
            return fail('validation', 'FOG_OUTPUT_MISMATCH', `Fog output hash mismatch: ${file.path}`);
          }
        }
        manifest.validation.push('Fog output hashes verified.');
        manifest.attempts.push({ combinedAttempt, fogAttempt, combinedSeed: attemptSeeds.combined,
          fogSeed: attemptSeeds.fog, result: 'success' });
        // The staging game tree is the final generated package. Activation is separate.
        const qaFailure = await applyQaOverlay(staging.value.stagingDirectory);
        if (qaFailure) return qaFailure;
        return succeeded(await finish(staging.value.stagingDirectory, manifest, progress, fail));
      } catch (error) { return fail('validation', 'FOG_OUTPUT_INVALID', String(error)); }
    }
    if (!retryCombined) return fail('fog', fogFailureCode('FOG_RETRIES_EXHAUSTED'), 'Fog retries exhausted.');
    combinedAttempt++;
  }
  const fogRejected = manifest.keyPlacement !== null && config.fog.enabled && manifest.attempts.some((attempt) => attempt.result.startsWith('FOG_'));
  return fail('combined', fogRejected ? 'FOG_KEY_CONFLICT' : 'COMBINED_RETRIES_EXHAUSTED', 'Combined retries exhausted.');
}

async function finish(
  packagePath: string,
  manifest: GenerationManifest,
  progress: (stage: string, value: number, message: string) => void,
  fail: (stage: string, code: string, message: string) => GenerationResult,
): Promise<GenerationResult> {
  const manifestPath = path.join(packagePath, 'run-manifest.json');
  try {
    await mkdir(packagePath, { recursive: true });
    manifest.files = await collectFiles(packagePath);
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2), { flag: 'wx' });
  } catch (error) { return fail('package', 'MANIFEST_WRITE_FAILED', String(error)); }
  progress('package', 1, 'Generated package ready.');
  return { ok: true, packagePath, manifestPath, manifest };
}
