import { access, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { FogConnectionRecord, FogConnectionsDocument, FogHintsState, RunHistoryEntry } from '@ds1tr/contracts';
import { FOG_CONNECTIONS_SCHEMA_VERSION, isFogConnectionsDocument } from '@ds1tr/contracts';
import { locateRunFolder } from './hintStore.js';

/**
 * Persistence of the World / Fog hint data (docs/HINT_SHEET.md). FogHost writes the connection list of the graph it ACCEPTED next to its log, inside the Fog attempt folder
 * (`<run>/fog-<combined>-<fog>/fog-connections.json`, outside the package that is hashed and applied). After a successful run the backend copies the list of the accepted attempt
 * (the last attempt of the manifest with result `success`; a rejected attempt is never read) to the run folder with the context of the world. Like `hints.json` it is never part
 * of the package, so it cannot change a world, its package digest or the files the game gets.
 */
export const FOG_CONNECTIONS_FILE_NAME = 'fog-connections.json';
export const HOST_FOG_CONNECTIONS_FILE_NAME = 'fog-connections.json';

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
function readHostConnections(text: string): FogConnectionRecord[] | null {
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

async function writeAtomically(target: string, contents: string): Promise<void> {
  const temporary = `${target}.${process.pid}.tmp`;
  await writeFile(temporary, contents);
  await rename(temporary, target);
}

/** Copies the connection list of the accepted attempt to the run folder; null when there is none (no Fog in the world, or a host from before the list existed). */
export async function persistFogConnections(workspacePath: string, source: FogConnectionsSource): Promise<string | null> {
  const accepted = acceptedFogAttempt(source.attempts);
  if (!accepted) return null;
  let connections: FogConnectionRecord[] | null;
  try { connections = readHostConnections(await readFile(path.join(fogAttemptFolder(workspacePath, accepted), HOST_FOG_CONNECTIONS_FILE_NAME), 'utf8')); } catch { return null; }
  if (!connections) return null;
  const target = path.join(workspacePath, FOG_CONNECTIONS_FILE_NAME);
  await mkdir(workspacePath, { recursive: true });
  await writeAtomically(target, `${JSON.stringify(buildFogConnectionsDocument(source, connections, accepted), null, 2)}\n`);
  return target;
}

async function readStored(file: string): Promise<FogConnectionsDocument | null> {
  try {
    const parsed: unknown = JSON.parse(await readFile(file, 'utf8'));
    return isFogConnectionsDocument(parsed) ? parsed : null;
  } catch { return null; }
}

/** The attempt folder a package lives in (`<run>/fog-N-M/game`), when it is one and lies inside the run root. */
function attemptFolderOfPackage(packagePath: string, runRoot: string): string | null {
  const folder = path.dirname(path.resolve(packagePath));
  const relative = path.relative(path.resolve(runRoot), folder);
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) return null;
  return /^fog-\d+-\d+$/u.test(path.basename(folder)) ? folder : null;
}

/**
 * The Fog connections of a history entry: the file kept at generation, else the host's own list in the attempt folder the package was staged in (that attempt IS the accepted one:
 * the package is its staging folder). A world from before the list existed has neither, and nothing is invented for it.
 */
export async function fogConnectionsForEntry(entry: RunHistoryEntry, runRoot: string): Promise<FogConnectionsDocument | null> {
  if (entry.settings.fog.enabled === false) return null;
  const runFolder = await locateRunFolder(entry.packagePath, runRoot);
  if (runFolder) {
    const stored = await readStored(path.join(runFolder, FOG_CONNECTIONS_FILE_NAME));
    if (stored && stored.seedCode === entry.seedCode) return stored;
  }
  const attemptFolder = attemptFolderOfPackage(entry.packagePath, runRoot);
  if (!attemptFolder) return null;
  let connections: FogConnectionRecord[] | null;
  try { connections = readHostConnections(await readFile(path.join(attemptFolder, HOST_FOG_CONNECTIONS_FILE_NAME), 'utf8')); } catch { return null; }
  if (!connections) return null;
  const match = /^fog-(\d+)-(\d+)$/u.exec(path.basename(attemptFolder));
  return buildFogConnectionsDocument({ seedCode: entry.seedCode, profile: entry.profile, appVersion: entry.appVersion ?? '', attempts: [] }, connections,
    match ? { combinedAttempt: Number(match[1]), fogAttempt: Number(match[2]), result: 'success' } : null);
}

/** What the World / Fog tab can show for an entry: nothing when Fog was off for the world, the data when it is there, else the older-world notice. */
export async function fogHintsStateFor(entry: RunHistoryEntry, runRoot: string): Promise<FogHintsState> {
  if (entry.settings.fog.enabled === false) return 'disabled';
  const runFolder = await locateRunFolder(entry.packagePath, runRoot);
  if (runFolder && await exists(path.join(runFolder, FOG_CONNECTIONS_FILE_NAME))) return 'available';
  const attemptFolder = attemptFolderOfPackage(entry.packagePath, runRoot);
  return attemptFolder && await exists(path.join(attemptFolder, HOST_FOG_CONNECTIONS_FILE_NAME)) ? 'available' : 'unavailable';
}

/** The FogHost log of the attempt a package was staged in, when it still exists (a technical artifact of the accepted attempt; see Diagnostics). */
export async function fogHostLogFor(entry: RunHistoryEntry, runRoot: string): Promise<string | null> {
  const attemptFolder = attemptFolderOfPackage(entry.packagePath, runRoot);
  if (!attemptFolder) return null;
  const log = path.join(attemptFolder, 'foghost.log');
  return await exists(log) ? log : null;
}
