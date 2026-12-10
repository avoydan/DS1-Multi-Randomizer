import { access, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { GenerationSettings, HintDocument, RunHistoryEntry } from '@ds1tr/contracts';
import { HINT_DATA_SCHEMA_VERSION } from '@ds1tr/contracts';
import { hintRecords, type PlacementLike } from './hintData.js';
import type { SpoilerStorage } from './spoilerStorage.js';
import { worldKeyOf } from './spoilerIntegrity.js';

/**
 * Persistence of the hint data (docs/HINT_SHEET.md). Generation produces the placement document once; the hint data is built from it right after
 * a successful run and written NEXT TO the run (never into the package, which is hashed and applied to the game) as a SEALED file: encrypted with the installation key and bound to the
 * Seed Code of the world (`spoilerVault.ts`), so it is not a text anyone can open. It is decrypted in memory, for the viewer, after the reveal was recorded, and never written back as
 * plaintext. The viewer and the exports read this one file; nothing re-reads modified game files.
 */

export const HINT_FILE_NAME = 'hints.enc';
/** The plaintext file of 1.1.0 and earlier: only the startup migration reads it (`runSpoilerFiles.ts`). */
export const LEGACY_HINT_FILE_NAME = 'hints.json';

/** What a lookup of sealed data found: the data, nothing (never made, or its file is gone), or a file that cannot be opened (damaged, another installation's key, no key at all). */
export type Lookup<T> = { kind: 'ok'; value: T } | { kind: 'none' } | { kind: 'unreadable' };

const exists = (target: string): Promise<boolean> => access(target).then(() => true, () => false);

/** The highest combined attempt of a run folder that holds a placements document (combined-N, then the seed folder, then randomizer.json). */
export async function findPlacementsFile(workspacePath: string): Promise<string | null> {
  try {
    const attempts = (await readdir(workspacePath)).filter((name) => /^combined-\d+$/u.test(name)).sort((a, b) => Number(b.slice(9)) - Number(a.slice(9)));
    for (const attempt of attempts) {
      const seeds = (await readdir(path.join(workspacePath, attempt))).filter((name) => name.startsWith('seed_'));
      for (const seed of seeds) {
        const candidate = path.join(workspacePath, attempt, seed, 'randomizer.json');
        if (await exists(candidate)) return candidate;
      }
    }
  } catch { /* no combined attempt */ }
  return null;
}

export interface HintSource {
  seedCode: string;
  profile: string;
  createdAt: string;
  appVersion: string;
  settings: GenerationSettings;
}

/** Builds the hint data from a placements document (`randomizer.json`); null when the document has no placement lists. */
export function buildHintDocument(source: HintSource, placementsDocument: unknown): HintDocument | null {
  const placements = (placementsDocument as { placements?: Record<string, PlacementLike[]> } | null)?.placements;
  if (!placements || typeof placements !== 'object') return null;
  const { records, unhintable } = hintRecords(placements);
  return {
    format: 'ds1tr-hint-data', schemaVersion: HINT_DATA_SCHEMA_VERSION, seedCode: source.seedCode, generationProfile: source.profile,
    createdAt: source.createdAt, appVersion: source.appVersion, settings: source.settings, records, unhintable,
  };
}

/** A sheet with no item hints: what a Fog-only world (or one whose item data is gone) shows on its Items tab, so the viewer has one shape to read. */
export function emptyHintDocument(entry: RunHistoryEntry, appVersion: string): HintDocument {
  return {
    format: 'ds1tr-hint-data', schemaVersion: HINT_DATA_SCHEMA_VERSION, seedCode: entry.seedCode, generationProfile: entry.profile, createdAt: entry.createdAt,
    appVersion: entry.appVersion ?? appVersion, settings: entry.settings, records: [], unhintable: 0,
  };
}

/** Seals the hint data into the run folder; returns the path of the sealed file, or null when the run has no placements document or the data could not be sealed (no key, no space). */
export async function persistHints(workspacePath: string, source: HintSource, storage: SpoilerStorage): Promise<string | null> {
  const placementsFile = await findPlacementsFile(workspacePath);
  if (!placementsFile) return null;
  let document: HintDocument | null;
  try { document = buildHintDocument(source, JSON.parse(await readFile(placementsFile, 'utf8'))); } catch { return null; }
  if (!document) return null;
  const target = path.join(workspacePath, HINT_FILE_NAME);
  return await storage.seal(target, 'hints', worldKeyOf(source.seedCode), JSON.stringify(document)) ? target : null;
}

export function parseHintDocument(text: string): HintDocument | null {
  try {
    const parsed = JSON.parse(text) as Partial<HintDocument>;
    if (parsed.format !== 'ds1tr-hint-data' || parsed.schemaVersion !== HINT_DATA_SCHEMA_VERSION || !Array.isArray(parsed.records) || typeof parsed.seedCode !== 'string') return null;
    return parsed as HintDocument;
  } catch { return null; }
}

/** Opens a sealed hint file in memory. */
export async function readHintDocument(file: string, storage: SpoilerStorage, seedCode: string): Promise<Lookup<HintDocument>> {
  const opened = await storage.open(file, 'hints', worldKeyOf(seedCode));
  if (!opened.ok) return opened.reason === 'missing' ? { kind: 'none' } : { kind: 'unreadable' };
  const document = parseHintDocument(opened.data.toString('utf8'));
  return document && worldKeyOf(document.seedCode) === worldKeyOf(seedCode) ? { kind: 'ok', value: document } : { kind: 'unreadable' };
}

/** The run folder of a package: the folder directly under the run root that holds it (a combined-only package is `<run>/combined-N/seed_x`, a Fog package `<run>/fog-N-M/game`). */
export function runFolderOfPackage(packagePath: string, runRoot: string): string | null {
  const root = path.resolve(runRoot);
  const relative = path.relative(root, path.resolve(packagePath));
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) return null;
  return path.join(root, relative.split(path.sep)[0] ?? '');
}

/** The run folder (the one with the `combined-<n>` attempts) that a package belongs to, looking upward from the package, never above `runRoot`. */
export async function locateRunFolder(packagePath: string, runRoot: string): Promise<string | null> {
  const root = path.resolve(runRoot);
  let current = path.resolve(packagePath);
  for (let depth = 0; depth < 6; depth += 1) {
    const relative = path.relative(root, current);
    if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) return null;
    try {
      if ((await readdir(current)).some((name) => /^combined-\d+$/u.test(name))) return current;
    } catch { /* not a folder */ }
    current = path.dirname(current);
  }
  return null;
}

/**
 * The hint data of a history entry, opened in memory from the sealed file of its run folder. A world with no such file has no hint data (a world from before the hint sheet existed whose
 * placements are gone, or one made while this installation had no key): nothing is invented for it. Plaintext files of earlier versions are sealed or removed at startup, never served.
 */
export async function hintsForEntry(entry: RunHistoryEntry, runRoot: string, storage: SpoilerStorage): Promise<Lookup<HintDocument>> {
  const folder = runFolderOfPackage(entry.packagePath, runRoot);
  if (!folder) return { kind: 'none' };
  return readHintDocument(path.join(folder, HINT_FILE_NAME), storage, entry.seedCode);
}

export async function hintsAvailableFor(entry: RunHistoryEntry, runRoot: string): Promise<boolean> {
  const folder = runFolderOfPackage(entry.packagePath, runRoot);
  return folder !== null && await exists(path.join(folder, HINT_FILE_NAME));
}
