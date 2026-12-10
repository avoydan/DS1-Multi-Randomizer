import { randomBytes } from 'node:crypto';
import { access, open, readdir, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import type { GenerationSettings, RunHistoryEntry } from '@ds1tr/contracts';
import { isFogConnectionsDocument } from '@ds1tr/contracts';
import { buildHintDocument, findPlacementsFile, HINT_FILE_NAME, LEGACY_HINT_FILE_NAME, parseHintDocument, persistHints, runFolderOfPackage } from './hintStore.js';
import {
  acceptedFogAttempt, attemptFolderOfPackage, buildFogConnectionsDocument, FOG_CONNECTIONS_FILE_NAME, HOST_FOG_CONNECTIONS_FILE_NAME, HOST_LOG_FILE_NAME, LEGACY_FOG_CONNECTIONS_FILE_NAME,
  persistFogConnections, readHostConnections, SEALED_HOST_LOG_FILE_NAME, type FogAttemptLike,
} from './fogConnectionsStore.js';
import { withoutPlacementAreas } from './manifestRedaction.js';
import { worldKeyOf } from './spoilerIntegrity.js';
import type { SpoilerStorage, StorageState } from './spoilerStorage.js';

/**
 * What a run leaves on disk, and what of it may stay (docs/HINT_SHEET.md, "Protected storage"). The engines write reports that tell where things are: the combined engine's
 * `randomizer.json` (every placement), `spoiler.txt` and `cheat-locations.txt`, FogHost's `fog-connections.json` and `foghost.log`. They are not game files and nothing needs them once the
 * run is accepted, so after a generation:
 *
 *   - what the application shows is SEALED (encrypted with the installation key, bound to the world and the kind): the hint data, the Fog connections, the raw spoiler, the FogHost logs;
 *   - the reports themselves are REMOVED (the placement plan and the location report; every one of the rejected attempts too);
 *   - the package manifest is rewritten without the removed files and without the area of every key (\`keyPlacement.summary.keyAreas\`), so it still describes the package exactly.
 *
 * The order never leaves a package that disagrees with its manifest: seal, then rewrite the manifest, then delete. There is no fallback that keeps plaintext when sealing fails: the
 * data is then unavailable and the world is unaffected (its game files are not touched here). Failures to delete are retried at the next start (\`migrateRuns\`).
 *
 * Game files, \`patch-manifest.json\`, \`config.json\` and the other files of a package are never touched: a sealed package has the same game bytes as the one the generator wrote.
 */

export const REPORT_FILE_NAMES = ['randomizer.json', 'spoiler.txt', 'cheat-locations.txt'] as const;
export const SEALED_RAW_SPOILER_FILE_NAME = 'spoiler.enc';
const RAW_SPOILER_FILE_NAME = 'spoiler.txt';
const MANIFEST_FILE_NAME = 'run-manifest.json';

const exists = (target: string): Promise<boolean> => access(target).then(() => true, () => false);
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function subdirectories(parent: string, pattern: RegExp): Promise<string[]> {
  try { return (await readdir(parent, { withFileTypes: true })).filter((entry) => entry.isDirectory() && pattern.test(entry.name)).map((entry) => path.join(parent, entry.name)); } catch { return []; }
}

/** Every `combined-N/seed_*` folder of a run (accepted and rejected attempts alike). */
export async function combinedSeedDirectories(workspacePath: string): Promise<string[]> {
  const result: string[] = [];
  for (const attempt of await subdirectories(workspacePath, /^combined-\d+$/u)) result.push(...await subdirectories(attempt, /^seed_/u));
  return result;
}

/** Every `fog-N-M` attempt folder of a run. */
export const fogAttemptDirectories = (workspacePath: string): Promise<string[]> => subdirectories(workspacePath, /^fog-\d+-\d+$/u);

/** Deletes a file, retrying a few times (a scanner or indexer may hold it for a moment on Windows). Returns whether it is gone. */
export async function removeFile(file: string): Promise<boolean> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try { await rm(file, { force: true }); return !await exists(file); } catch { /* try again */ }
    await sleep(75 * (attempt + 1));
  }
  return !await exists(file);
}

/** Every plaintext report a run may hold (the paths that exist), for the cleanup and for the leakage checks. */
export async function plaintextReports(workspacePath: string): Promise<string[]> {
  const candidates: string[] = [];
  for (const seed of await combinedSeedDirectories(workspacePath)) for (const name of REPORT_FILE_NAMES) candidates.push(path.join(seed, name));
  for (const attempt of await fogAttemptDirectories(workspacePath)) candidates.push(path.join(attempt, HOST_LOG_FILE_NAME), path.join(attempt, HOST_FOG_CONNECTIONS_FILE_NAME));
  candidates.push(path.join(workspacePath, LEGACY_HINT_FILE_NAME), path.join(workspacePath, LEGACY_FOG_CONNECTIONS_FILE_NAME));
  const present: string[] = [];
  for (const candidate of candidates) if (await exists(candidate)) present.push(candidate);
  return present;
}

async function writeJsonAtomically(file: string, value: unknown): Promise<void> {
  const temporary = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  const handle = await open(temporary, 'w');
  try { await handle.writeFile(`${JSON.stringify(value, null, 2)}\n`); await handle.sync(); } finally { await handle.close(); }
  try { await rename(temporary, file); } catch (error) { await rm(temporary, { force: true }).catch(() => undefined); throw error; }
}

interface ManifestLike {
  files?: Array<{ path: string; size: number; sha256: string }>;
  keyPlacement?: unknown;
  sealedAuxiliary?: Array<{ path: string; size: number; sha256: string }>;
  [key: string]: unknown;
}

/**
 * Rewrites the manifest of a package: the entries of the report files that are about to be removed move to `sealedAuxiliary` (so the manifest still accounts for them), and the area
 * of each key is dropped. Returns the manifest that was written. Only the package root is considered: a Fog package has no reports in it.
 */
export async function rewritePackageManifest(manifestPath: string, manifest: ManifestLike, removing: readonly string[]): Promise<ManifestLike> {
  const removed = new Set(removing);
  const files = manifest.files ?? [];
  const moved = files.filter((file) => removed.has(file.path));
  const next: ManifestLike = { ...(withoutPlacementAreas(manifest) as ManifestLike), files: files.filter((file) => !removed.has(file.path)) };
  if (moved.length > 0 || manifest.sealedAuxiliary) next.sealedAuxiliary = [...(manifest.sealedAuxiliary ?? []), ...moved.filter((file) => !(manifest.sealedAuxiliary ?? []).some((known) => known.path === file.path))];
  await writeJsonAtomically(manifestPath, next);
  return next;
}

async function readText(file: string): Promise<string | null> { try { return await readFile(file, 'utf8'); } catch { return null; } }

/** The raw spoiler of a run: in a combined-only package, else in the seed folder of the accepted combined attempt (never copied into the package). */
async function findRawSpoiler(workspacePath: string, packagePath: string, acceptedCombined: number | null): Promise<string | null> {
  const inPackage = path.join(packagePath, RAW_SPOILER_FILE_NAME);
  if (await exists(inPackage)) return inPackage;
  const attempts = (await subdirectories(workspacePath, /^combined-\d+$/u)).sort((a, b) => Number(path.basename(b).slice(9)) - Number(path.basename(a).slice(9)));
  for (const attempt of attempts) {
    if (acceptedCombined !== null && Number(path.basename(attempt).slice(9)) !== acceptedCombined) continue;
    for (const seed of await subdirectories(attempt, /^seed_/u)) {
      const candidate = path.join(seed, RAW_SPOILER_FILE_NAME);
      if (await exists(candidate)) return candidate;
    }
  }
  return null;
}

export type SealedArtifact = 'hints' | 'fog-connections' | 'raw-spoiler' | 'fog-host-log';
export interface SealReport {
  storage: StorageState;
  sealed: SealedArtifact[];
  /** Plaintext reports that are gone. */
  removed: string[];
  /** Plaintext reports that could not be deleted (retried at the next start). */
  undeletable: string[];
  manifestRewritten: boolean;
}

export interface SealOptions {
  workspacePath: string;
  packagePath: string;
  manifestPath: string;
  seedCode: string;
  profile: string;
  appVersion: string;
  settings: GenerationSettings;
  createdAt?: string;
  /** The attempts of the accepted run (the manifest's own list). */
  attempts: readonly FogAttemptLike[];
  /** The manifest the generator returned: updated in step with the file on disk, so everything that reads it sees the package as it is now. */
  manifest: ManifestLike;
  storage: SpoilerStorage;
}

/** After a successful generation: seal what the application shows, rewrite the manifest, delete the plaintext reports (every attempt). Never throws: a problem is in the report. */
export async function sealGeneratedRun(options: SealOptions): Promise<SealReport> {
  const { workspacePath, storage } = options;
  const worldKey = worldKeyOf(options.seedCode);
  const report: SealReport = { storage: await storage.state(), sealed: [], removed: [], undeletable: [], manifestRewritten: false };
  const acceptedFog = acceptedFogAttempt(options.attempts);
  const acceptedCombined = acceptedFog?.combinedAttempt ?? ([...options.attempts].reverse().find((attempt) => attempt.result === 'success')?.combinedAttempt ?? null);

  try {
    if (await persistHints(workspacePath, { seedCode: options.seedCode, profile: options.profile, createdAt: options.createdAt ?? new Date().toISOString(), appVersion: options.appVersion, settings: options.settings }, storage)) report.sealed.push('hints');
    if (await persistFogConnections(workspacePath, { seedCode: options.seedCode, profile: options.profile, appVersion: options.appVersion, attempts: options.attempts }, storage)) report.sealed.push('fog-connections');
    const spoilerFile = await findRawSpoiler(workspacePath, options.packagePath, acceptedCombined);
    const spoilerText = spoilerFile ? await readText(spoilerFile) : null;
    if (spoilerText !== null && await storage.seal(path.join(workspacePath, SEALED_RAW_SPOILER_FILE_NAME), 'raw-spoiler', worldKey, spoilerText)) report.sealed.push('raw-spoiler');
    for (const attempt of await fogAttemptDirectories(workspacePath)) {
      const log = await readText(path.join(attempt, HOST_LOG_FILE_NAME));
      if (log !== null && await storage.seal(path.join(attempt, SEALED_HOST_LOG_FILE_NAME), 'fog-host-log', worldKey, log) && !report.sealed.includes('fog-host-log')) report.sealed.push('fog-host-log');
    }
  } catch { /* a sealing problem leaves that artifact unavailable; the reports are removed below all the same */ }

  const reports = await plaintextReports(workspacePath);
  // The package manifest first (atomically): after this it describes the package without the reports, so deleting them can be interrupted at any point.
  const removedFromPackage = reports.filter((file) => path.dirname(file) === path.resolve(options.packagePath) || path.dirname(file) === options.packagePath).map((file) => path.basename(file));
  try {
    const next = await rewritePackageManifest(options.manifestPath, options.manifest, removedFromPackage);
    options.manifest.files = next.files;
    if (next.sealedAuxiliary) options.manifest.sealedAuxiliary = next.sealedAuxiliary;
    options.manifest.keyPlacement = next.keyPlacement;
    report.manifestRewritten = true;
  } catch { /* the reports in the package stay listed (and present) when the manifest cannot be rewritten */ }
  for (const file of reports) {
    const inPackageRoot = path.dirname(file) === path.resolve(options.packagePath) || path.dirname(file) === options.packagePath;
    if (inPackageRoot && !report.manifestRewritten) { report.undeletable.push(file); continue; }
    if (await removeFile(file)) report.removed.push(file); else report.undeletable.push(file);
  }
  return report;
}

/** Every package manifest a run holds (a Fog attempt's `game/run-manifest.json`, a combined seed folder's `run-manifest.json`) that still carries the area of a key is rewritten without it. */
export async function redactRunManifests(workspacePath: string): Promise<number> {
  const candidates = [
    ...(await fogAttemptDirectories(workspacePath)).map((attempt) => path.join(attempt, 'game', MANIFEST_FILE_NAME)),
    ...(await combinedSeedDirectories(workspacePath)).map((seed) => path.join(seed, MANIFEST_FILE_NAME)),
  ];
  let rewritten = 0;
  for (const file of candidates) {
    try {
      const manifest = JSON.parse(await readFile(file, 'utf8')) as ManifestLike;
      if (JSON.stringify(withoutPlacementAreas(manifest)) === JSON.stringify(manifest)) continue;
      await writeJsonAtomically(file, withoutPlacementAreas(manifest));
      rewritten += 1;
    } catch { /* no readable manifest here */ }
  }
  return rewritten;
}

/** After a failed generation: no report of any attempt stays readable. The Fog logs are sealed first (a failure is worth keeping the log of), then every plaintext report is deleted. */
export async function purgeFailedRun(workspacePath: string, seedCode: string, storage: SpoilerStorage): Promise<{ removed: string[]; undeletable: string[] }> {
  const worldKey = worldKeyOf(seedCode);
  for (const attempt of await fogAttemptDirectories(workspacePath)) {
    const log = await readText(path.join(attempt, HOST_LOG_FILE_NAME));
    if (log !== null) await storage.seal(path.join(attempt, SEALED_HOST_LOG_FILE_NAME), 'fog-host-log', worldKey, log);
  }
  const removed: string[] = []; const undeletable: string[] = [];
  for (const file of await plaintextReports(workspacePath)) (await removeFile(file) ? removed : undeletable).push(file);
  await redactRunManifests(workspacePath).catch(() => 0);
  return { removed, undeletable };
}

export interface MigrationReport {
  skipped: 'no-key' | null;
  runs: number;
  /** Runs of the history whose plaintext was sealed and removed. */
  migrated: number;
  /** Run folders no history entry knows: their plaintext reports were deleted. */
  purged: number;
  /** Runs whose plaintext is still there because something could not be sealed or deleted (tried again at the next start). */
  pending: number;
}

async function entryManifestVersion(entry: RunHistoryEntry, fallback: string): Promise<string> {
  try { return (JSON.parse(await readFile(entry.manifestPath, 'utf8')) as { appVersion?: string }).appVersion ?? entry.appVersion ?? fallback; } catch { return entry.appVersion ?? fallback; }
}

/** Seals what a run of the history still holds as plaintext (1.1.0 and earlier, an interrupted generation) and removes it, only after the sealed copy was read back. */
async function migrateRun(entry: RunHistoryEntry, runFolder: string, storage: SpoilerStorage, appVersion: string): Promise<'migrated' | 'pending' | 'clean'> {
  const reports = await plaintextReports(runFolder);
  const worldKey = worldKeyOf(entry.seedCode);
  let complete = true;

  // Hints: the plaintext file, else rebuilt from the placement plan the run still holds (the same fallback the viewer used to have).
  const hintsFile = path.join(runFolder, HINT_FILE_NAME);
  if (!await exists(hintsFile)) {
    let document = parseHintDocument(await readText(path.join(runFolder, LEGACY_HINT_FILE_NAME)) ?? '');
    if (document && worldKeyOf(document.seedCode) !== worldKey) document = null;
    const placements = document ? null : await findPlacementsFile(runFolder);
    if (!document && placements) {
      try { document = buildHintDocument({ seedCode: entry.seedCode, profile: entry.profile, createdAt: entry.createdAt, appVersion: await entryManifestVersion(entry, appVersion), settings: entry.settings }, JSON.parse(await readFile(placements, 'utf8'))); } catch { document = null; }
    }
    if (document && !await storage.seal(hintsFile, 'hints', worldKey, JSON.stringify(document))) complete = false;
  }

  // Fog connections: the run-level plaintext list, else the host's own list in the attempt the package was staged in.
  const fogFile = path.join(runFolder, FOG_CONNECTIONS_FILE_NAME);
  if (entry.settings.fog.enabled !== false && !await exists(fogFile)) {
    let document: unknown = null;
    try { document = JSON.parse(await readText(path.join(runFolder, LEGACY_FOG_CONNECTIONS_FILE_NAME)) ?? 'null'); } catch { document = null; }
    if (!isFogConnectionsDocument(document) || worldKeyOf(document.seedCode) !== worldKey) {
      document = null;
      const attemptFolder = attemptFolderOfPackage(entry.packagePath, path.dirname(runFolder));
      const connections = attemptFolder ? readHostConnections(await readText(path.join(attemptFolder, HOST_FOG_CONNECTIONS_FILE_NAME)) ?? '') : null;
      const match = attemptFolder ? /^fog-(\d+)-(\d+)$/u.exec(path.basename(attemptFolder)) : null;
      if (connections) document = buildFogConnectionsDocument({ seedCode: entry.seedCode, profile: entry.profile, appVersion: entry.appVersion ?? appVersion, attempts: [] }, connections, match ? { combinedAttempt: Number(match[1]), fogAttempt: Number(match[2]), result: 'success' } : null);
    }
    if (document && !await storage.seal(fogFile, 'fog-connections', worldKey, JSON.stringify(document))) complete = false;
  }

  // The raw spoiler and the FogHost logs.
  const spoilerSealed = path.join(runFolder, SEALED_RAW_SPOILER_FILE_NAME);
  if (!await exists(spoilerSealed)) {
    const candidate = (entry.spoilerPath && await exists(entry.spoilerPath) ? entry.spoilerPath : null) ?? await findRawSpoiler(runFolder, entry.packagePath, null);
    const text = candidate ? await readText(candidate) : null;
    if (text !== null && !await storage.seal(spoilerSealed, 'raw-spoiler', worldKey, text)) complete = false;
  }
  for (const attempt of await fogAttemptDirectories(runFolder)) {
    const sealed = path.join(attempt, SEALED_HOST_LOG_FILE_NAME);
    const log = await exists(sealed) ? null : await readText(path.join(attempt, HOST_LOG_FILE_NAME));
    if (log !== null && !await storage.seal(sealed, 'fog-host-log', worldKey, log)) complete = false;
  }

  if (reports.length === 0 && complete) {
    // Nothing plaintext is left; still make sure the manifest of the package does not carry the key areas (an earlier start may have been interrupted before this step).
    await rewriteManifestIfNeeded(entry);
    return 'clean';
  }
  if (!complete) return 'pending';

  // Sealed and read back: the manifest next, the plaintext last.
  const packageRoot = path.resolve(entry.packagePath);
  const inPackage = reports.filter((file) => path.dirname(file) === packageRoot).map((file) => path.basename(file));
  try {
    const manifest = JSON.parse(await readFile(entry.manifestPath, 'utf8')) as ManifestLike;
    await rewritePackageManifest(entry.manifestPath, manifest, inPackage);
  } catch { if (inPackage.length > 0) return 'pending'; }
  let pending = false;
  for (const file of reports) if (!await removeFile(file)) pending = true;
  return pending ? 'pending' : 'migrated';
}

async function rewriteManifestIfNeeded(entry: RunHistoryEntry): Promise<void> {
  try {
    const manifest = JSON.parse(await readFile(entry.manifestPath, 'utf8')) as ManifestLike;
    if (JSON.stringify(withoutPlacementAreas(manifest)) !== JSON.stringify(manifest)) await rewritePackageManifest(entry.manifestPath, manifest, []);
  } catch { /* no readable manifest: nothing to redact */ }
}

/**
 * Startup pass over the application's own run folders (never anything else, never a scan of the computer): runs of the history are migrated, run folders that no entry knows (an interrupted
 * or failed generation) lose their plaintext reports. Idempotent and safe to interrupt at any point: sealed copies are written and read back before any plaintext is removed. Without a key
 * nothing is touched (the old plaintext stays, as it was, until a key exists).
 */
export async function migrateRuns(options: {
  runRoot: string;
  entries: readonly RunHistoryEntry[];
  storage: SpoilerStorage;
  appVersion: string;
  /**
   * Called for a world of the history that still holds readable spoiler files, BEFORE anything of it is sealed or removed. Sealing the files does not show that nobody read them, so the
   * caller marks the world UNKNOWN if it was UNSPOILED. When it answers false the world is left exactly as it is (counted as pending) and tried again at the next start.
   */
  beforeMigrate?: (entry: RunHistoryEntry) => Promise<boolean>;
}): Promise<MigrationReport> {
  const report: MigrationReport = { skipped: null, runs: 0, migrated: 0, purged: 0, pending: 0 };
  if (!await options.storage.available()) { report.skipped = 'no-key'; return report; }
  const root = path.resolve(options.runRoot);
  let folders: string[] = [];
  try { folders = (await readdir(root, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => path.join(root, entry.name)); } catch { return report; }
  const known = new Map<string, RunHistoryEntry>();
  for (const entry of options.entries) { const folder = runFolderOfPackage(entry.packagePath, root); if (folder) known.set(folder.toLowerCase(), entry); }
  for (const folder of folders) {
    report.runs += 1;
    const entry = known.get(folder.toLowerCase());
    if (entry) {
      if (options.beforeMigrate && (await plaintextReports(folder)).length > 0 && !await options.beforeMigrate(entry).catch(() => false)) { report.pending += 1; continue; }
      const outcome = await migrateRun(entry, folder, options.storage, options.appVersion).catch((): 'pending' => 'pending');
      if (outcome === 'migrated') report.migrated += 1; else if (outcome === 'pending') report.pending += 1;
    } else {
      const reports = await plaintextReports(folder);
      const redacted = await redactRunManifests(folder).catch(() => 0);
      if (reports.length === 0 && redacted === 0) continue;
      let allGone = true;
      for (const file of reports) if (!await removeFile(file)) allGone = false;
      if (allGone) report.purged += 1; else report.pending += 1;
    }
  }
  return report;
}

/** Whether the application holds any run folder (used to tell a lost ledger from a fresh installation). */
export async function hasRunFolders(runRoot: string): Promise<boolean> {
  try { return (await readdir(runRoot, { withFileTypes: true })).some((entry) => entry.isDirectory()); } catch { return false; }
}
