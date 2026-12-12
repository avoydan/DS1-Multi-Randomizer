import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { GameRecognition } from '@ds1tr/contracts';

/**
 * Bundled references of known original Dark Souls Remastered builds (docs/GAME_REFERENCE.md). A reference is metadata only: the
 * path, size and SHA-256 of the executable and of every managed game file, the Steam depot manifest ids and the Steam Build IDs
 * it was taken from. No game file is ever shipped. Several references can coexist (a game update adds one; the files in
 * `apps/backend/data/game-references/` are all loaded). Matching never relies on the executable hash alone.
 */

export interface GameReferenceFile { path: string; size: number; sha256: string }

export interface GameReference {
  schemaVersion: 1;
  /** `dsr-` plus the first 12 hex digits of the SHA-256 of the content (executable and managed files); recomputed on load. */
  id: string;
  /** Steam Build IDs this content was seen under. Auxiliary: a Build ID changes when any depot of the app changes. */
  steamBuildIds: string[];
  /** The Steam depots (id and manifest id) of this content: what Steam's own app manifest reports for an installed build. */
  depots: Array<{ depotId: number; manifestId: string }>;
  executable: GameReferenceFile;
  managedRoots: string[];
  files: GameReferenceFile[];
  /** Whether the generators are known to work on exactly this build. */
  generationCompatible: boolean;
}

/** What is observed in an installation: the executable and every file under the managed roots. */
export interface ObservedGame {
  executable: { sha256: string } | null;
  files: Array<{ path: string; size: number; sha256: string }>;
}

/** What Steam's local app manifest says is installed (read offline; never contacted). */
export interface SteamBuildInfo {
  buildId: string | null;
  /** Installed depot id -> manifest id. */
  depots: Record<string, string>;
}

export interface RecognitionResult {
  recognition: GameRecognition;
  /** The reference the match is against: the exact one, or the closest candidate (null when there are no references). */
  reference: GameReference | null;
  exeMatches: boolean;
  matching: number;
  differing: string[];
  missing: string[];
  extra: string[];
  /** Steam's installed depot manifests equal this reference's (true / false), or Steam says nothing usable (null). */
  steamSameBuild: boolean | null;
  /** Depots Steam lists as installed that this reference does not cover (their files cannot be judged). */
  unlistedDepots: string[];
}

const hex64 = /^[0-9a-f]{64}$/u;
const lower = (value: string): string => value.toLowerCase();
const executableName = 'DarkSoulsRemastered.exe';

function safeRelative(value: string): boolean {
  if (!value || value.includes('\\') || value.includes(':') || value.startsWith('/')) return false;
  return value.split('/').every((part) => part !== '' && part !== '.' && part !== '..');
}

/** The content identity of a reference: it does not depend on a Build ID, a date or the name of a file. */
export function referenceContentId(executable: { sha256: string }, files: ReadonlyArray<{ path: string; sha256: string }>): string {
  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path, 'en'));
  const text = `${executable.sha256}\n${sorted.map((file) => `${file.path}:${file.sha256}`).join('\n')}`;
  return `dsr-${createHash('sha256').update(text).digest('hex').slice(0, 12)}`;
}

function entry(value: unknown): GameReferenceFile | null {
  const item = value as Record<string, unknown> | null;
  if (!item || typeof item.path !== 'string' || !safeRelative(item.path)) return null;
  if (!Number.isInteger(item.size) || (item.size as number) < 0) return null;
  if (typeof item.sha256 !== 'string' || !hex64.test(item.sha256)) return null;
  return { path: item.path, size: item.size as number, sha256: item.sha256 };
}

/** Validates one reference file. Strict on purpose: a hand-edited or damaged reference is rejected, never half-used. */
export function parseGameReference(value: unknown, expectedRoots: readonly string[]): { ok: true; reference: GameReference } | { ok: false; problem: string } {
  const raw = value as Record<string, unknown> | null;
  if (!raw || typeof raw !== 'object') return { ok: false, problem: 'not an object' };
  if (raw.schemaVersion !== 1) return { ok: false, problem: 'unsupported schemaVersion' };
  const executable = entry(raw.executable);
  if (!executable || executable.path !== executableName) return { ok: false, problem: 'executable entry is missing or malformed' };
  const roots = Array.isArray(raw.managedRoots) ? raw.managedRoots : null;
  if (!roots || roots.length !== expectedRoots.length || !expectedRoots.every((root, index) => roots[index] === root)) {
    return { ok: false, problem: 'managedRoots differ from the roots this application manages' };
  }
  if (!Array.isArray(raw.files) || raw.files.length === 0) return { ok: false, problem: 'files are missing' };
  const files: GameReferenceFile[] = [];
  const seen = new Set<string>();
  for (const candidate of raw.files) {
    const file = entry(candidate);
    if (!file) return { ok: false, problem: 'a file entry is malformed' };
    if (!expectedRoots.some((root) => lower(file.path).startsWith(`${lower(root)}/`))) return { ok: false, problem: `a file is outside the managed roots: ${file.path}` };
    if (seen.has(lower(file.path))) return { ok: false, problem: `a file is listed twice: ${file.path}` };
    seen.add(lower(file.path));
    files.push(file);
  }
  const steam = (raw.steam ?? {}) as Record<string, unknown>;
  const depots: GameReference['depots'] = [];
  for (const depot of Array.isArray(steam.depots) ? steam.depots : []) {
    const item = depot as Record<string, unknown>;
    if (!Number.isInteger(item?.depotId) || typeof item.manifestId !== 'string' || !/^\d{1,20}$/u.test(item.manifestId)) return { ok: false, problem: 'a depot entry is malformed' };
    depots.push({ depotId: item.depotId as number, manifestId: item.manifestId });
  }
  const aliases = (raw.aliases ?? {}) as Record<string, unknown>;
  const buildIds = (Array.isArray(aliases.steamBuildIds) ? aliases.steamBuildIds : []).filter((id): id is string => typeof id === 'string' && /^\d{1,12}$/u.test(id));
  const id = referenceContentId(executable, files);
  if (raw.id !== id) return { ok: false, problem: `id does not match the content (expected ${id})` };
  return { ok: true, reference: { schemaVersion: 1, id, steamBuildIds: buildIds, depots, executable, managedRoots: [...expectedRoots], files, generationCompatible: raw.generationCompatible === true } };
}

/** Where the references live: `apps/backend/data/game-references` (next to `dist`, also inside the packaged runtime). */
export function defaultReferenceDirectory(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data/game-references');
}

/** Loads every `*.json` of a directory. A broken file is skipped and reported, never fatal: the safe result is "unknown version". */
export async function loadGameReferences(expectedRoots: readonly string[], directory: string = defaultReferenceDirectory())
  : Promise<{ references: GameReference[]; problems: string[] }> {
  const references: GameReference[] = [];
  const problems: string[] = [];
  let names: string[] = [];
  try { names = (await readdir(directory)).filter((name) => name.toLowerCase().endsWith('.json')).sort(); } catch { problems.push(`The reference folder cannot be read: ${directory}`); }
  for (const name of names) {
    try {
      const parsed = parseGameReference(JSON.parse(await readFile(path.join(directory, name), 'utf8')), expectedRoots);
      if (!parsed.ok) problems.push(`${name}: ${parsed.problem}`);
      else if (references.some((existing) => existing.id === parsed.reference.id)) problems.push(`${name}: duplicate reference id ${parsed.reference.id}`);
      else references.push(parsed.reference);
    } catch (error) { problems.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
  }
  return { references, problems };
}

function steamSameBuild(reference: GameReference, steam: SteamBuildInfo | null): boolean | null {
  if (!steam || reference.depots.length === 0) return null;
  let all = true;
  for (const depot of reference.depots) {
    const installed = steam.depots[String(depot.depotId)];
    if (installed === undefined) { all = false; continue; }
    if (installed !== depot.manifestId) return false;
  }
  return all ? true : null;
}

/** Lexicographic: a reference Steam names beats one it does not, then the executable match, then the number of matching files. */
function better(a: number[], b: number[]): boolean {
  for (let index = 0; index < a.length; index++) if (a[index] !== b[index]) return a[index] > b[index];
  return false;
}

function compare(reference: GameReference, observed: ObservedGame): RecognitionResult {
  const byPath = new Map(observed.files.map((file) => [lower(file.path), file]));
  const known = new Set(reference.files.map((file) => lower(file.path)));
  const differing: string[] = [];
  const missing: string[] = [];
  let matching = 0;
  for (const file of reference.files) {
    const found = byPath.get(lower(file.path));
    if (!found) missing.push(file.path);
    else if (found.sha256 !== file.sha256 || found.size !== file.size) differing.push(file.path);
    else matching++;
  }
  const extra = observed.files.filter((file) => !known.has(lower(file.path))).map((file) => file.path).sort((a, b) => a.localeCompare(b, 'en'));
  return { recognition: 'unknown', reference, exeMatches: observed.executable?.sha256 === reference.executable.sha256, matching, differing, missing, extra, steamSameBuild: null, unlistedDepots: [] };
}

/**
 * Recognizes an installation (or the content of a snapshot) against the bundled references.
 *
 * - Exactly a reference (executable and every managed file, nothing extra): `known`.
 * - Steam's local app manifest names the depot manifests of a reference but the files differ: `known-modified` (mods, damage,
 *   a patched executable). No confirmation can override this: Steam verification repairs it.
 * - Steam names depot manifests no reference has (a game update, also one that did not change the executable): `new-build`; it is
 *   not treated as a modified old version.
 * - Without usable Steam information: the executable matches but data differs: `known-modified`; every managed data file is a
 *   known original and only the executable differs: `partial`; anything else: `unknown`.
 */
export function matchInstallation(references: readonly GameReference[], observed: ObservedGame, steam: SteamBuildInfo | null): RecognitionResult {
  if (references.length === 0 || !observed.executable) {
    return { recognition: 'unknown', reference: null, exeMatches: false, matching: 0, differing: [], missing: [], extra: [], steamSameBuild: null, unlistedDepots: [] };
  }
  let best: RecognitionResult | null = null;
  let bestScore: number[] = [];
  for (const reference of references) {
    const result = compare(reference, observed);
    result.steamSameBuild = steamSameBuild(reference, steam);
    const listed = new Set(reference.depots.map((depot) => String(depot.depotId)));
    result.unlistedDepots = steam ? Object.keys(steam.depots).filter((depot) => !listed.has(depot)) : [];
    const exact = result.exeMatches && result.differing.length === 0 && result.missing.length === 0 && result.extra.length === 0;
    if (exact) return { ...result, recognition: 'known' };
    const score = [result.steamSameBuild === true ? 1 : 0, result.exeMatches ? 1 : 0, result.matching];
    if (!best || better(score, bestScore)) { best = result; bestScore = score; }
  }
  const result = best as RecognitionResult;
  const dataExact = result.differing.length === 0 && result.missing.length === 0 && result.extra.length === 0;
  // Extra files next to a build Steam confirms may belong to another installed depot the reference does not cover (a region or language depot): they are not proof of a mod, so they are never accepted silently and never hard-blocked.
  if (result.steamSameBuild === true && result.exeMatches && result.differing.length === 0 && result.missing.length === 0 && result.extra.length > 0 && result.unlistedDepots.length > 0) return { ...result, recognition: 'new-build' };
  if (result.steamSameBuild === true) return { ...result, recognition: 'known-modified' };
  if (result.steamSameBuild === false) return { ...result, recognition: 'new-build' };
  if (result.exeMatches) return { ...result, recognition: 'known-modified' };
  if (dataExact) return { ...result, recognition: 'partial' };
  return { ...result, recognition: 'unknown' };
}
