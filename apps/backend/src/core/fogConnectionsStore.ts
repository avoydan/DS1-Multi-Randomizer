import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { FogConnectionRecord, FogConnectionsDocument, FogHintsState, RunHistoryEntry } from '@ds1tr/contracts';
import { FOG_CONNECTIONS_SCHEMA_VERSION, isFogConnectionsDocument } from '@ds1tr/contracts';
import { runFolderOfPackage, type Lookup } from './hintStore.js';
import type { SpoilerStorage } from './spoilerStorage.js';
import { worldKeyOf } from './spoilerIntegrity.js';

/**
 * Persistence of the World / Fog hint data (docs/HINT_SHEET.md). FogHost writes the connection list of the graph it ACCEPTED next to its log, inside the Fog attempt folder
 * (`<run>/fog-<combined>-<fog>/fog-connections.json`, outside the package that is hashed and applied). That file is a transient plaintext: after a successful run the backend seals the
 * list of the accepted attempt (the last attempt of the manifest with result `success`; a rejected attempt is never read) into the run folder with the context of the world, and the
 * plaintext copies are removed (`runSpoilerFiles.ts`). The sealed file is decrypted in memory after the reveal was recorded and never written back as plaintext. Like the hint data
 * it is never part of the package, so it cannot change a world, its package digest or the files the game gets.
 */
export const FOG_CONNECTIONS_FILE_NAME = 'fog-connections.enc';
/** The plaintext run-level file of 1.1.0 and earlier: only the startup migration reads it. */
export const LEGACY_FOG_CONNECTIONS_FILE_NAME = 'fog-connections.json';
/** What FogHost itself writes into an attempt folder (transient plaintext). */
export const HOST_FOG_CONNECTIONS_FILE_NAME = 'fog-connections.json';
export const HOST_LOG_FILE_NAME = 'foghost.log';
export const SEALED_HOST_LOG_FILE_NAME = 'foghost.log.enc';

const exists = (target: string): Promise<boolean> => access(target).then(() => true, () => false);

export interface FogAttemptLike { combinedAttempt: number; fogAttempt: number; result: string }

export interface FogConnectionsSource {
  seedCode: string;
  profile: string;
  appVersion: string;
  attempts: readonly FogAttemptLike[];
}

/** The attempt the generator accepted: the last one of the manifest that succeeded. */
export function acceptedFogAttempt(attempts: readonly FogAttemptLike[]): FogAttemptLike | null {
  return [...attempts].reverse().find((attempt) => attempt.result === 'success') ?? null;
}

/** The attempt folder of a Fog attempt inside a run folder (the same naming the pipeline uses). */
export const fogAttemptFolder = (workspacePath: string, attempt: Pick<FogAttemptLike, 'combinedAttempt' | 'fogAttempt'>): string =>
  path.join(workspacePath, `fog-${attempt.combinedAttempt}-${attempt.fogAttempt}`);

/** What FogHost wrote: a format, a schema version and the connections (no world context). Anything else is not trusted. */
export function readHostConnections(text: string): FogConnectionRecord[] | null {
  try {
    const parsed = JSON.parse(text) as { format?: unknown; schemaVersion?: unknown; connections?: unknown };
    if (parsed.format !== 'ds1tr-fog-connections' || parsed.schemaVersion !== FOG_CONNECTIONS_SCHEMA_VERSION || !Array.isArray(parsed.connections)) return null;
    const probe = { format: 'ds1tr-fog-connections', schemaVersion: FOG_CONNECTIONS_SCHEMA_VERSION, seedCode: '', connections: parsed.connections };
    return isFogConnectionsDocument(probe) ? parsed.connections as FogConnectionRecord[] : null;
  } catch { return null; }
}

export function buildFogConnectionsDocument(source: FogConnectionsSource, connections: FogConnectionRecord[], attempt: FogAttemptLike | null): FogConnectionsDocument {
  return {
    format: 'ds1tr-fog-connections', schemaVersion: FOG_CONNECTIONS_SCHEMA_VERSION, seedCode: source.seedCode, generationProfile: source.profile, appVersion: source.appVersion,
    acceptedAttempt: attempt ? { combinedAttempt: attempt.combinedAttempt, fogAttempt: attempt.fogAttempt } : null, connections,
  };
}

/** Seals the connection list of the accepted attempt into the run folder; null when there is none (no Fog in the world, a host from before the list existed) or it could not be sealed. */
export async function persistFogConnections(workspacePath: string, source: FogConnectionsSource, storage: SpoilerStorage): Promise<string | null> {
  const accepted = acceptedFogAttempt(source.attempts);
  if (!accepted) return null;
  let connections: FogConnectionRecord[] | null;
  try { connections = readHostConnections(await readFile(path.join(fogAttemptFolder(workspacePath, accepted), HOST_FOG_CONNECTIONS_FILE_NAME), 'utf8')); } catch { return null; }
  if (!connections) return null;
  const target = path.join(workspacePath, FOG_CONNECTIONS_FILE_NAME);
  const document = buildFogConnectionsDocument(source, connections, accepted);
  return await storage.seal(target, 'fog-connections', worldKeyOf(source.seedCode), JSON.stringify(document)) ? target : null;
}

/** Opens a sealed connection list in memory and checks it belongs to the world it is asked for. */
export async function readSealedFogConnections(file: string, storage: SpoilerStorage, seedCode: string): Promise<Lookup<FogConnectionsDocument>> {
  const opened = await storage.open(file, 'fog-connections', worldKeyOf(seedCode));
  if (!opened.ok) return opened.reason === 'missing' ? { kind: 'none' } : { kind: 'unreadable' };
  try {
    const parsed: unknown = JSON.parse(opened.data.toString('utf8'));
    return isFogConnectionsDocument(parsed) && worldKeyOf(parsed.seedCode) === worldKeyOf(seedCode) ? { kind: 'ok', value: parsed } : { kind: 'unreadable' };
  } catch { return { kind: 'unreadable' }; }
}

/** The attempt folder a package lives in (`<run>/fog-N-M/game`), when it is one and lies inside the run root. */
export function attemptFolderOfPackage(packagePath: string, runRoot: string): string | null {
  const folder = path.dirname(path.resolve(packagePath));
  const relative = path.relative(path.resolve(runRoot), folder);
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) return null;
  return /^fog-\d+-\d+$/u.test(path.basename(folder)) ? folder : null;
}

/**
 * The Fog connections of a history entry, opened in memory from the sealed file of its run folder. A world from before the list existed has none, and nothing is invented for it.
 */
export async function fogConnectionsForEntry(entry: RunHistoryEntry, runRoot: string, storage: SpoilerStorage): Promise<Lookup<FogConnectionsDocument>> {
  if (entry.settings.fog.enabled === false) return { kind: 'none' };
  const folder = runFolderOfPackage(entry.packagePath, runRoot);
  if (!folder) return { kind: 'none' };
  return readSealedFogConnections(path.join(folder, FOG_CONNECTIONS_FILE_NAME), storage, entry.seedCode);
}

/** What the World / Fog tab can show for an entry: nothing when Fog was off for the world, the data when it is there, else the older-world notice. */
export async function fogHintsStateFor(entry: RunHistoryEntry, runRoot: string): Promise<FogHintsState> {
  if (entry.settings.fog.enabled === false) return 'disabled';
  const folder = runFolderOfPackage(entry.packagePath, runRoot);
  return folder && await exists(path.join(folder, FOG_CONNECTIONS_FILE_NAME)) ? 'available' : 'unavailable';
}

/** The sealed FogHost log of the attempt a package was staged in, when it exists (a technical artifact of the accepted attempt; see Diagnostics). */
export async function fogHostLogFor(entry: RunHistoryEntry, runRoot: string): Promise<string | null> {
  const attemptFolder = attemptFolderOfPackage(entry.packagePath, runRoot);
  if (!attemptFolder) return null;
  const log = path.join(attemptFolder, SEALED_HOST_LOG_FILE_NAME);
  return await exists(log) ? log : null;
}
