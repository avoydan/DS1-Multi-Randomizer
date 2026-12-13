import { access, readdir } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { FogLanguage } from '@ds1tr/contracts';
import { fogOtherMessageFiles, fogReadSet } from './fogCompatibility.js';
import {
  compactRuntimeWorldDataId, compactRuntimeWorldDataV2Id, compactRuntimeWorldDataV3Id, compactRuntimeWorldDataManifest, prepareWorldData,
  upstreamV7AnnotationSha256, upstreamV7WorldDataId, upstreamV7WorldDataManifest,
  type WorldDataOptions, type WorldDataProgress, type WorldDataResult,
} from './worldData.js';
import { loadUpstreamFogProjection, type UpstreamFogProjection } from './upstreamFogProjection.js';
import { COMPACT_FOG_CATALOG_V1_VERSION, COMPACT_FOG_CATALOG_V2_VERSION, COMPACT_FOG_CATALOG_V3_VERSION, loadCompactFogProjection, type CompactFogProjection } from './compactFogProjection.js';
import { defaultStateRoot } from '../core/gameState.js';
import { fogHostRuntimeForProfile, type FogHostRuntimeContract, type GenerationProfile } from '../core/generationProfiles.js';

const repoRoot = process.env.DS1TR_RUNTIME_ROOT ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../');

/** Optional override for the FogHost executable (developers and tests). The world data has no override: the application prepares it itself, locally (worldData.ts). */
export const fogHostVariable = 'DS1TR_FOG_HOST';
export const defaultFogHostExecutable = process.env.DS1TR_RUNTIME_ROOT
  ? path.join(repoRoot, 'tools', 'fog-host', 'FogHost.exe')
  : path.join(repoRoot, 'tools', 'fog-host', 'bin', 'Release', 'net8.0', 'FogHost.exe');

export interface FogPrerequisites {
  executablePath: string;
  dataRoot: string;
  readSet: string[];
  annotationSource: 'compact-v1' | 'compact-v2' | 'compact-v3' | 'upstream-v7';
  /** The host that exports the progression graph (the same FogHost as `executablePath`). */
  progressionModelExecutablePath: string;
  pristineGameDirectory?: string;
  compactProjection?: CompactFogProjection;
  /** ds1tr-gen-v7: the key items and item lots the upstream fog.txt declares (the item model the Items randomizer follows). */
  upstreamProjection?: UpstreamFogProjection;
  /** Id of the application-prepared world data set. */
  worldDataId?: string;
}

/** Why the fog randomizer cannot run: a plain-language message for the person and the exact reason for diagnostics. */
export interface FogPrerequisiteFailure {
  failure: { code: string; userMessage: string; technical: string };
}

export interface FogPreparationContext {
  /** Verified clean snapshot of the installation (source of the game-derived files). */
  pristineDirectory: string;
  /** Exact, profile-derived protocol/runtime pair used for this generation profile. */
  fogRuntime: FogHostRuntimeContract;
  cacheRoot?: string;
  reconstructCompactData?: (pristineDirectory: string, outputRoot: string) => Promise<void>;
  onProgress?: (progress: WorldDataProgress) => void;
  prepare?: (options: Parameters<typeof prepareWorldData>[0]) => Promise<WorldDataResult>;
}

const execFileAsync = promisify(execFile);

async function reconstructCompactData(executablePath: string, pristineDirectory: string, outputRoot: string, upstreamLayout = false): Promise<void> {
  try {
    await execFileAsync(executablePath, [
      'reconstruct-compact-data', '--pristine-root', pristineDirectory, '--output-root', outputRoot,
      ...(upstreamLayout ? ['--upstream-layout'] : []),
    ], { windowsHide: true, timeout: 600_000, maxBuffer: 2 * 1024 * 1024 });
  } catch (error) {
    const detail = error !== null && typeof error === 'object' && 'stderr' in error && typeof error.stderr === 'string'
      ? error.stderr.trim() : '';
    throw new Error(detail || (error instanceof Error ? error.message : String(error)));
  }
}

export const defaultWorldDataCacheRoot = (): string => path.join(defaultStateRoot(), 'world-data');

/** Prepares the data selected by the Seed Code profile (or current profile for a new run). */
export function worldDataOptionsForProfile(
  profile: Pick<GenerationProfile, 'fogAnnotationSource' | 'fogEngine' | 'fogItemTracking'>,
  pristineDirectory: string,
  env: NodeJS.ProcessEnv = process.env,
  cacheRoot = defaultWorldDataCacheRoot(),
): WorldDataOptions {
  const upstream = profile.fogAnnotationSource === 'upstream-v7';
  const compactDataId = upstream ? upstreamV7WorldDataId
    : profile.fogAnnotationSource === 'compact-v3' ? compactRuntimeWorldDataV3Id
    : profile.fogAnnotationSource === 'compact-v2' ? compactRuntimeWorldDataV2Id : compactRuntimeWorldDataId;
  const runtime = fogHostRuntimeForProfile(profile);
  if (!runtime) throw new Error('The selected generation profile has no supported FogHost runtime contract.');
  const executablePath = path.resolve(env[fogHostVariable] || defaultFogHostExecutable);
  return {
    cacheRoot,
    pristineDirectory,
    manifest: upstream ? upstreamV7WorldDataManifest : compactRuntimeWorldDataManifest,
    id: compactDataId,
    reconstructFiles: (source: string, output: string) => reconstructCompactData(executablePath, source, output, upstream),
  };
}

/** The other languages' menu files that this game copy has (all of them in a complete copy); a missing one is simply not staged. */
export async function presentOtherMessageFiles(pristineDirectory: string, language: FogLanguage): Promise<string[]> {
  const present: string[] = [];
  for (const relative of fogOtherMessageFiles(language)) {
    try { await access(path.join(pristineDirectory, ...relative.split('/'))); present.push(relative); } catch { /* not in this copy */ }
  }
  return present;
}

async function names(directory: string): Promise<string[]> {
  try {
    return (await readdir(directory, { withFileTypes: true })).filter((entry) => entry.isFile()).map((entry) => entry.name);
  } catch {
    // FogHost verifies the data root file by file and reports FOG_DATA_MISSING with details.
    return [];
  }
}

/**
 * Resolves FogHost and its data root: the application's own prepared copy, derived locally from the pristine snapshot and the files that ship with the
 * application (nothing is downloaded and nothing external is read, see worldData.ts); the user chooses nothing.
 * FogHost still verifies the data against its pinned hash manifest on every run.
 * Returns null only when there is no preparation context (callers that cannot prepare).
 */
export async function resolveFogPrerequisites(
  language: FogLanguage,
  env: NodeJS.ProcessEnv = process.env,
  context?: FogPreparationContext,
): Promise<FogPrerequisites | FogPrerequisiteFailure | null> {
  if (!context) return null;
  const runtime = context.fogRuntime;
  if (!runtime || !((runtime.hostVersion === '0.6.0' && runtime.schemaVersion === 3 && runtime.annotationSource === 'compact-v1')
    || (runtime.hostVersion === '0.7.3' && runtime.schemaVersion === 3 && (runtime.annotationSource === 'compact-v2' || runtime.annotationSource === 'compact-v3' || runtime.annotationSource === 'upstream-v7')))) {
    return { failure: {
      code: 'FOG_PROFILE_RUNTIME_INVALID',
      userMessage: 'The fog randomizer cannot run for this generation profile. Please update or reinstall DS1 Multi Randomizer.',
      technical: 'No supported profile-derived FogHost runtime contract was supplied.',
    } };
  }
  const executablePath = path.resolve(env[fogHostVariable] || defaultFogHostExecutable);
  const progressionModelExecutablePath = executablePath;
  try { await access(executablePath); } catch {
    return { failure: {
      code: 'FOG_HOST_MISSING',
      userMessage: 'A part of the fog randomizer is missing from this installation. Please download DS1 Multi Randomizer again.',
      technical: `FogHost executable not found: ${executablePath}`,
    } };
  }
  const annotationSource = runtime.annotationSource;
  const prepared = await (context.prepare ?? prepareWorldData)({
    cacheRoot: context.cacheRoot ?? defaultWorldDataCacheRoot(),
    pristineDirectory: context.pristineDirectory,
    manifest: annotationSource === 'upstream-v7' ? upstreamV7WorldDataManifest : compactRuntimeWorldDataManifest,
    id: annotationSource === 'upstream-v7' ? upstreamV7WorldDataId
      : annotationSource === 'compact-v3' ? compactRuntimeWorldDataV3Id
      : annotationSource === 'compact-v2' ? compactRuntimeWorldDataV2Id : compactRuntimeWorldDataId,
    reconstructFiles: context.reconstructCompactData
      ?? ((pristineDirectory: string, outputRoot: string) => reconstructCompactData(executablePath, pristineDirectory, outputRoot, annotationSource === 'upstream-v7')),
    onProgress: context.onProgress,
  });
  if (!prepared.ok) return { failure: { code: prepared.code, userMessage: prepared.userMessage, technical: prepared.technical } };
  const dataRoot = prepared.root;
  const worldDataId = annotationSource === 'compact-v1' ? 'compact-runtime-offline-v1'
    : annotationSource === 'upstream-v7' ? upstreamV7WorldDataId
    : annotationSource === 'compact-v3' ? compactRuntimeWorldDataV3Id
    : annotationSource === 'compact-v2' ? compactRuntimeWorldDataV2Id : path.basename(prepared.root);
  const events = await names(path.join(dataRoot, 'dist', 'DS1R', 'event'));
  const maps = await names(path.join(dataRoot, 'dist', 'DS1R', 'map', 'MapStudio'));
  if (annotationSource === 'upstream-v7') {
    if (!context.pristineDirectory) return null;
    try {
      const upstreamProjection = await loadUpstreamFogProjection(executablePath, dataRoot, upstreamV7AnnotationSha256);
      return {
        executablePath,
        progressionModelExecutablePath,
        dataRoot,
        readSet: fogReadSet(events, maps, language, await presentOtherMessageFiles(context.pristineDirectory, language)),
        annotationSource,
        pristineGameDirectory: path.resolve(context.pristineDirectory),
        upstreamProjection,
        ...(worldDataId ? { worldDataId } : {}),
      };
    } catch (error) {
      return { failure: {
        code: 'FOG_UPSTREAM_PROJECTION_UNAVAILABLE',
        userMessage: 'The fog randomizer data could not be read. Try again, or check the game files.',
        technical: error instanceof Error ? error.message : String(error),
      } };
    }
  }
  if (!context.pristineDirectory) return null;
  try {
    const catalogVersion = runtime.annotationSource === 'compact-v3' ? COMPACT_FOG_CATALOG_V3_VERSION
      : runtime.annotationSource === 'compact-v2' ? COMPACT_FOG_CATALOG_V2_VERSION : COMPACT_FOG_CATALOG_V1_VERSION;
    const compactProjection = await loadCompactFogProjection(executablePath, dataRoot, context.pristineDirectory, catalogVersion);
    return {
      executablePath,
      progressionModelExecutablePath,
      dataRoot,
      readSet: fogReadSet(events, maps, language, await presentOtherMessageFiles(context.pristineDirectory, language)),
      annotationSource,
      pristineGameDirectory: path.resolve(context.pristineDirectory),
      compactProjection,
      ...(worldDataId ? { worldDataId } : {}),
    };
  } catch (error) {
    const technical = error instanceof Error ? error.message : String(error);
    return { failure: {
      code: 'FOG_COMPACT_PROJECTION_UNAVAILABLE',
      userMessage: 'The local fog randomizer catalog could not be prepared. Try again, or check the game files.',
      technical,
    } };
  }
}
