import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { copyFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { GameFilesRecreate, GameFilesReport, GameRecognition, SnapshotIntegrity, SnapshotProvenance, SnapshotTrust } from '@ds1tr/contracts';
import { readSteamBuildInfo } from './gameDiscovery.js';
import { matchInstallation, type GameReference, type ObservedGame, type RecognitionResult, type SteamBuildInfo } from './gameReference.js';
import { validateInstallation } from './installation.js';

/**
 * The single backup/restore authority (docs/DECISIONS.md, "One backend-owned
 * activation/restore authority"). It owns the pristine snapshot, the
 * activation journal and every write into a live DSR installation. No engine
 * or legacy tool backup chain (`.bak`, DsrDataTool `install`/`restore`) is
 * ever consulted or created.
 */

/**
 * Game-relative directories covered by the pristine snapshot. The snapshot is
 * the generation source, so this must include DsrDataTool's whole read set:
 * without `paramdef` its `scan` silently omits item lots and starting data.
 */
export const managedRoots = ['event', 'map/MapStudio', 'msg', 'param/GameParam', 'paramdef', 'script', 'sfx'] as const;
export const executableName = 'DarkSoulsRemastered.exe';
/** Suffix of in-flight atomic copies inside the game directory. */
export const tempSuffix = '.ds1tr-tmp';

export interface SnapshotFile { path: string; size: number; sha256: string }

export interface PristineSnapshot {
  schemaVersion: 1;
  gamePath: string;
  createdAt: string;
  snapshotId: string;
  executable: SnapshotFile;
  roots: string[];
  files: SnapshotFile[];
  provenance: { legacyArtifactsChecked: true; referenceHashesVerified: boolean };
}

/**
 * Where a snapshot comes from (docs/GAME_REFERENCE.md). Stored beside `snapshot.json`, never inside it: `snapshot.json` and the
 * `snapshotId` derived from its content stay exactly as before 1.2.0. A missing or inconsistent record means "unverified".
 */
export interface SnapshotProvenanceRecord {
  schemaVersion: 1;
  snapshotId: string;
  level: 'reference' | 'user-confirmed';
  referenceId: string | null;
  createdAt: string;
  /** When the person confirmed the files (level `user-confirmed`). */
  confirmedAt: string | null;
  appVersion: string | null;
  /** What the installation was recognized as when the snapshot was made. */
  recognition: GameRecognition;
  /** Steam Build ID at that time (auxiliary). */
  buildId: string | null;
  /** The Steam depot manifests that were installed then; a later difference means the game was updated. */
  steamDepots: Record<string, string>;
}

/** The durable record of a snapshot replacement in progress (`txn.json`); it is how an interrupted replacement is completed or undone. */
interface SnapshotTransaction {
  schemaVersion: 1;
  id: string;
  /** `building`: only the candidate exists, nothing was replaced (undone on recovery). `swapping`: committed, completed on recovery. */
  phase: 'building' | 'swapping';
  /** Swap steps already completed. */
  step: number;
  oldSnapshotId: string | null;
  newSnapshotId: string | null;
  /** The stale activation journal is retired together with the swap and the history is updated. */
  retiredActivation: boolean;
}

export interface ActivationJournal {
  schemaVersion: 1;
  status: 'activating' | 'active';
  snapshotId: string;
  packagePath: string;
  masterSeed: string;
  startedAt: string;
  completedAt: string | null;
  files: Array<{ path: string; pristineSha256: string; packageSha256: string }>;
}

export type GameStateKind =
  | 'invalid'          // not a DSR installation
  | 'no-snapshot'      // no pristine snapshot imported yet
  | 'version-changed'  // executable differs from the snapshot (game update)
  | 'vanilla'          // matches the snapshot, nothing active
  | 'active'           // a generated package is fully and exactly active
  | 'interrupted'      // an activation or restore did not finish
  | 'modified';        // changes this authority did not record

export interface GameStateReport {
  state: GameStateKind;
  gamePath: string;
  snapshotId: string | null;
  activePackage: string | null;
  problems: string[];
  snapshotTrust?: SnapshotTrust;
  snapshotProblem?: string;
}

/** What the person has decided when a restore point is saved. */
export interface RestorePointOptions {
  /** The person's own confirmation that the files are original (needed only when the files cannot be verified against a known original). */
  userConfirmed?: boolean;
}

interface StatePaths {
  root: string; snapshot: string; pristine: string; journal: string; lock: string; provenance: string; txn: string;
  candidate: string; snapshotNext: string; provenanceNext: string; archive: string;
}

/** A deliberate refusal inside the snapshot transaction (the candidate is discarded, nothing is replaced). */
class Refusal extends Error {
  constructor(readonly result: { ok: false; code: string; message: string; problems: string[] }) { super(result.message); }
}

export type AuthorityResult<T = object> =
  | ({ ok: true } & T)
  | { ok: false; code: string; message: string; problems: string[] };

export interface GameStateAuthorityOptions {
  /** Backend-owned directory outside every game installation. */
  stateRoot: string;
  isGameRunning?: () => Promise<boolean>;
  /**
   * Optional verification against known vanilla hashes. Returns problems. Superseded by `references`; kept for the isolated tests and tools that bring their own.
   */
  verifyReferenceHashes?: (files: SnapshotFile[], executable: SnapshotFile) => Promise<string[]>;
  /**
   * The bundled references of known original builds (docs/GAME_REFERENCE.md). When given, the trust rules apply: a snapshot is made
   * automatically only from files that equal a reference, anything else needs the person's confirmation, a known build whose files
   * differ is refused, and an unverified or mismatching snapshot blocks Generate and Apply. When omitted (isolated tests and QA
   * tools that manage their own data) the snapshot is made as before and no trust gate applies. The application always passes it.
   */
  references?: readonly GameReference[];
  /** Steam's local view of the installed build (Build ID, depot manifests). Defaults to reading the local app manifest; never online. */
  readSteamInfo?: (gamePath: string) => Promise<SteamBuildInfo | null>;
  /** Recorded with a new snapshot. */
  appVersion?: string;
  /** Called when a stale activation journal was retired with a snapshot replacement (the history must stop showing that world as applied). Idempotent. */
  onActivationRetired?: () => Promise<void>;
  /** Injectable for fault tests; must behave like `fs.rename`. */
  rename?: (from: string, to: string) => Promise<void>;  /** Injectable for fault tests; must behave like `fs.copyFile`. */
  copyFile?: (from: string, to: string) => Promise<void>;
}

interface GameInspection {
  report: GameStateReport;
  snapshot: PristineSnapshot | null;
  journal: ActivationJournal | null;
  trust: TrustEvaluation | null;
  /** Lower-cased snapshot path -> current game SHA-256 (null when missing). */
  current: Map<string, string | null>;
}

const maxListed = 20;

/** The trust of a snapshot plus the reference it equals (internal: the report carries only `SnapshotTrust`). */
interface TrustEvaluation {
  trust: SnapshotTrust;
  reference: GameReference | null;
  provenance: SnapshotProvenanceRecord | null;
  /** Unverified or mismatching: Generate and Apply are closed. */
  blocked: boolean;
}

async function sha256File(file: string): Promise<string> {
  return createHash('sha256').update(await readFile(file)).digest('hex');
}

async function tryHash(file: string): Promise<string | null> {
  try { return await sha256File(file); } catch { return null; }
}

async function exists(target: string): Promise<boolean> {
  try { await stat(target); return true; } catch { return false; }
}

const key = (relative: string): string => relative.toLowerCase();
const toNative = (root: string, relative: string): string => path.join(root, ...relative.split('/'));

function contained(parent: string, child: string): boolean {
  const relative = path.relative(path.resolve(parent), path.resolve(child));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function safeRelative(value: string): boolean {
  if (!value || value.includes('\\') || value.includes(':') || value.startsWith('/')) return false;
  return value.split('/').every((part) => part !== '' && part !== '.' && part !== '..');
}

async function listFiles(root: string, relative: string): Promise<string[]> {
  const directory = toNative(root, relative);
  let entries;
  try { entries = await readdir(directory, { withFileTypes: true }); } catch { return []; }
  const files: string[] = [];
  for (const entry of entries) {
    const child = `${relative}/${entry.name}`;
    if (entry.isDirectory()) files.push(...await listFiles(root, child));
    else if (entry.isFile()) files.push(child);
    else throw new Error(`Unsupported entry in managed game data: ${child}`);
  }
  return files;
}

async function listManaged(root: string, roots: readonly string[]): Promise<string[]> {
  const files: string[] = [];
  for (const managed of roots) files.push(...await listFiles(root, managed));
  return files.sort((a, b) => a.localeCompare(b, 'en'));
}

async function writeJsonAtomic(file: string, value: unknown): Promise<void> {
  const temporary = `${file}.${randomBytes(4).toString('hex')}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx' });
  await rename(temporary, file);
}

async function readJson<T>(file: string): Promise<T | null> {
  try { return JSON.parse(await readFile(file, 'utf8')) as T; } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

/** Steam's installed depot manifests differ from the ones a snapshot was made for: the game was updated. */
function depotsChanged(known: Record<string, string>, steam: SteamBuildInfo): boolean {
  return Object.entries(known).some(([depot, manifest]) => steam.depots[depot] !== undefined && steam.depots[depot] !== manifest);
}

/** Plain lines for the person: what is different from the closest known original. */
function describeDeviation(found: RecognitionResult): string[] {
  const lines: string[] = [];
  if (found.recognition === 'partial') lines.push(`The game data equals a known original but ${executableName} is not a known one.`);
  else if (found.recognition === 'new-build') lines.push('Steam reports a build of the game that this application does not know.');
  else if (found.recognition === 'unknown') lines.push('This version of the game is not known to this application.');
  else if (!found.exeMatches) lines.push(`${executableName} differs from the known original.`);
  for (const file of found.differing) lines.push(`Changed file: ${file}`);
  for (const file of found.missing) lines.push(`Missing file: ${file}`);
  for (const file of found.extra) lines.push(`Extra file: ${file}`);
  return lines;
}

function isLegacyArtifact(relative: string): boolean {
  return /\.bak$/i.test(relative);
}

function failure(code: string, message: string, problems: string[] = []): { ok: false; code: string; message: string; problems: string[] } {
  return { ok: false, code, message, problems: problems.slice(0, maxListed) };
}

async function defaultIsGameRunning(): Promise<boolean> {
  if (process.platform !== 'win32') return false;
  return new Promise((resolve) => {
    execFile('tasklist', ['/FI', `IMAGENAME eq ${executableName}`, '/NH'], { windowsHide: true },
      (error, stdout) => resolve(!error && stdout.toLowerCase().includes(executableName.toLowerCase())));
  });
}

export function defaultStateRoot(): string {
  return process.env.DS1TR_STATE_DIR
    ?? path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), '.local', 'share'), 'ds1-triple-randomizer', 'state');
}

/** Package-relative manifest fields activation relies on. */
interface PackageManifest {
  masterSeed: string;
  pristineSnapshotId: string | null;
  gameTreeRoot: string;
  noRandomization?: boolean;
  files: Array<{ path: string; size: number; sha256: string }>;
}

const patchListKeys = ['patchedMaps', 'luaBundles', 'events'] as const;
const patchSingleKeys = ['ffxBundle', 'gameParam'] as const;

export class GameStateAuthority {
  private readonly stateRoot: string;
  private readonly isGameRunning: () => Promise<boolean>;
  private readonly verifyReferenceHashes?: GameStateAuthorityOptions['verifyReferenceHashes'];
  private readonly copy: (from: string, to: string) => Promise<void>;
  private readonly references: readonly GameReference[] | undefined;
  private readonly readSteamInfo: (gamePath: string) => Promise<SteamBuildInfo | null>;
  private readonly appVersion: string | null;
  private readonly onActivationRetired: (() => Promise<void>) | undefined;
  private readonly renameFile: (from: string, to: string) => Promise<void>;

  constructor(options: GameStateAuthorityOptions) {
    this.stateRoot = path.resolve(options.stateRoot);
    this.isGameRunning = options.isGameRunning ?? defaultIsGameRunning;
    this.verifyReferenceHashes = options.verifyReferenceHashes;
    this.copy = options.copyFile ?? ((from, to) => copyFile(from, to));
    this.references = options.references;
    this.readSteamInfo = options.readSteamInfo ?? ((gamePath) => readSteamBuildInfo(gamePath));
    this.appVersion = options.appVersion ?? null;
    this.onActivationRetired = options.onActivationRetired;
    this.renameFile = options.rename ?? ((from, to) => rename(from, to));
  }

  /** Per-installation state directory, keyed by the normalized game path. */
  installDirectory(gamePath: string): string {
    const id = createHash('sha256').update(path.resolve(gamePath).toLowerCase()).digest('hex').slice(0, 16);
    return path.join(this.stateRoot, 'installs', id);
  }

  private paths(gamePath: string): StatePaths {
    const root = this.installDirectory(gamePath);
    return {
      root,
      snapshot: path.join(root, 'snapshot.json'),
      pristine: path.join(root, 'pristine'),
      journal: path.join(root, 'activation.json'),
      lock: path.join(root, 'lock'),
      provenance: path.join(root, 'provenance.json'),
      txn: path.join(root, 'txn.json'),
      candidate: path.join(root, 'pristine.new'),
      snapshotNext: path.join(root, 'snapshot.next.json'),
      provenanceNext: path.join(root, 'provenance.next.json'),
      archive: path.join(root, 'archive', 'previous'),
    };
  }

  private async withLock<T>(gamePath: string, action: () => Promise<AuthorityResult<T>>): Promise<AuthorityResult<T>> {
    const paths = this.paths(gamePath);
    if (contained(path.resolve(gamePath), this.stateRoot) || contained(this.stateRoot, path.resolve(gamePath))) {
      return failure('STATE_ROOT_UNSAFE', 'The backend state directory and the game installation must be separate.');
    }
    await mkdir(paths.root, { recursive: true });
    try {
      await writeFile(paths.lock, String(process.pid), { flag: 'wx' });
    } catch {
      const holder = Number(await readFile(paths.lock, 'utf8').catch(() => 'NaN'));
      let alive = holder === process.pid;
      if (Number.isInteger(holder) && holder > 0 && holder !== process.pid) {
        try { process.kill(holder, 0); alive = true; } catch { alive = false; }
      }
      if (alive) return failure('STATE_LOCKED', 'Another activation, restore or import is running for this installation.');
      await writeFile(paths.lock, String(process.pid));
    }
    try { return await action(); } finally { await rm(paths.lock, { force: true }); }
  }

  private async inspect(gamePath: string): Promise<GameInspection> {
    const root = path.resolve(gamePath);
    const paths = this.paths(root);
    const report: GameStateReport = { state: 'invalid', gamePath: root, snapshotId: null, activePackage: null, problems: [] };
    const current = new Map<string, string | null>();
    const installation = await validateInstallation(root);
    if (!installation.valid) {
      report.problems = installation.problems;
      return { report, snapshot: null, journal: null, trust: null, current };
    }
    if (await exists(paths.txn)) report.snapshotProblem = 'A snapshot replacement was interrupted and is not completed.';
    const snapshot = await readJson<PristineSnapshot>(paths.snapshot);
    if (!snapshot) {
      report.state = 'no-snapshot';
      return { report, snapshot: null, journal: null, trust: null, current };
    }
    report.snapshotId = snapshot.snapshotId;
    const journal = await readJson<ActivationJournal>(paths.journal);
    report.activePackage = journal?.packagePath ?? null;
    const trust = this.references ? this.evaluateTrust(snapshot, await this.readProvenance(paths.provenance, snapshot)) : null;
    if (trust) report.snapshotTrust = trust.trust;
    if (await tryHash(path.join(root, executableName)) !== snapshot.executable.sha256) {
      report.state = 'version-changed';
      report.problems.push(`${executableName} differs from the pristine snapshot; the game was updated or replaced.`);
      return { report, snapshot, journal, trust, current };
    }
    // A data-only update (the executable did not change): Steam's local app manifest names other depot manifests than the snapshot was made for.
    const steam = this.references ? await this.readSteamInfo(root).catch(() => null) : null;
    const snapshotDepots = trust ? this.snapshotDepots(trust) : null;
    if (steam && snapshotDepots && depotsChanged(snapshotDepots, steam)) {
      report.state = 'version-changed';
      report.problems.push('Steam reports a different build of the game than the one the pristine snapshot was made for.');
      return { report, snapshot, journal, trust, current };
    }

    const known = new Map(snapshot.files.map((file) => [key(file.path), file]));
    const journalFiles = new Map((journal?.files ?? []).map((file) => [key(file.path), file]));
    const unexpected: string[] = [];
    let temporaries = 0;
    for (const relative of await listManaged(root, snapshot.roots)) {
      if (known.has(key(relative))) continue;
      if (relative.endsWith(tempSuffix)) temporaries++;
      else unexpected.push(`Unrecorded file: ${relative}`);
    }
    let atPackage = 0;
    let atPristine = 0;
    for (const file of snapshot.files) {
      const hash = await tryHash(toNative(root, file.path));
      current.set(key(file.path), hash);
      const activated = journalFiles.get(key(file.path));
      if (hash === file.sha256) { if (activated) atPristine++; continue; }
      if (activated && hash === activated.packageSha256) { atPackage++; continue; }
      unexpected.push(hash === null ? `Missing file: ${file.path}` : `Changed file: ${file.path}`);
    }
    report.problems = [...unexpected];
    if (unexpected.length > 0 && trust && trust.trust.level !== 'unverified' && await this.isOtherBuild(root, trust, steam)) {
      report.state = 'version-changed';
      report.problems.push('The game files are another known or newer build than the one the pristine snapshot was made for.');
      return { report, snapshot, journal, trust, current };
    }
    if (journal && journal.snapshotId !== snapshot.snapshotId) {
      report.problems.push('The activation journal belongs to a different snapshot.');
      report.state = 'modified';
    } else if (unexpected.length > 0) {
      report.state = 'modified';
    } else if (!journal) {
      report.state = temporaries > 0 ? 'modified' : 'vanilla';
      if (temporaries > 0) report.problems.push(`${temporaries} leftover ${tempSuffix} file(s) without an activation journal.`);
    } else if (journal.status === 'active' && atPackage === journal.files.length && temporaries === 0) {
      report.state = 'active';
    } else {
      report.state = 'interrupted';
      report.problems.push(`Activation of ${journal.packagePath} did not complete (${atPackage}/${journal.files.length} files applied).`);
    }
    return { report, snapshot, journal, trust, current };
  }

  /**
   * The activation journal only: whether an activation finished and which package it names. One small file read, no hashing of game files, no process. `null` when there is no journal or it
   * cannot be read. The full check is `detectState`; this one is for callers that must stay cheap (the Challenge Overlay).
   */
  async readActivation(gamePath: string): Promise<{ status: 'activating' | 'active'; packagePath: string } | null> {
    try {
      const journal = await readJson<ActivationJournal>(this.paths(path.resolve(gamePath)).journal);
      return journal && (journal.status === 'active' || journal.status === 'activating') && typeof journal.packagePath === 'string' ? { status: journal.status, packagePath: journal.packagePath } : null;
    } catch { return null; }
  }

  /** Read-only state detection. Never writes to the game or the state root. */
  async detectState(gamePath: string): Promise<GameStateReport> {
    await this.recoverIfNeeded(gamePath);
    return (await this.inspect(gamePath)).report;
  }

  // ---- The trust of a snapshot (docs/GAME_REFERENCE.md) -------------------------------------------------------------

  private async readProvenance(file: string, snapshot: PristineSnapshot): Promise<SnapshotProvenanceRecord | null> {
    try {
      const record = await readJson<SnapshotProvenanceRecord>(file);
      if (!record || record.schemaVersion !== 1 || record.snapshotId !== snapshot.snapshotId) return null;
      return record.level === 'reference' || record.level === 'user-confirmed' ? record : null;
    } catch { return null; }
  }

  /**
   * Where the snapshot comes from. A snapshot whose content equals a bundled reference IS reference verified, whatever its record
   * says (so every 1.0.0 / 1.1.0 snapshot of an original game is recognized without writing anything). Otherwise only the person's
   * recorded confirmation counts; a snapshot of a known build with other files is a mismatch; everything else is unverified.
   */
  private evaluateTrust(snapshot: PristineSnapshot, provenance: SnapshotProvenanceRecord | null): TrustEvaluation {
    const match = matchInstallation(this.references ?? [], { executable: { sha256: snapshot.executable.sha256 }, files: snapshot.files }, null);
    let level: SnapshotProvenance = 'unverified';
    let verdict: 'ok' | 'mismatch' = 'ok';
    let reference: GameReference | null = null;
    if (match.recognition === 'known') { level = 'reference'; reference = match.reference; }
    else if (provenance?.level === 'user-confirmed') level = 'user-confirmed';
    else if (match.recognition === 'known-modified') verdict = 'mismatch';
    const trust: SnapshotTrust = {
      level, verdict, referenceId: reference?.id ?? null,
      generation: level === 'reference' && reference?.generationCompatible ? 'supported' : 'unsupported',
      buildId: provenance?.buildId ?? reference?.steamBuildIds[0] ?? null,
    };
    return { trust, reference, provenance, blocked: level === 'unverified' || verdict === 'mismatch' };
  }

  /** The Steam depot manifests the snapshot's game had: recorded with it, or those of the reference it equals. */
  private snapshotDepots(evaluation: TrustEvaluation): Record<string, string> | null {
    const recorded = evaluation.provenance?.steamDepots;
    if (recorded && Object.keys(recorded).length > 0) return recorded;
    if (evaluation.reference && evaluation.reference.depots.length > 0) {
      return Object.fromEntries(evaluation.reference.depots.map((depot) => [String(depot.depotId), depot.manifestId]));
    }
    return null;
  }

  /** Every managed file and the executable as they are on disk now (hashed). */
  private async observeGame(root: string): Promise<ObservedGame> {
    const files: ObservedGame['files'] = [];
    for (const relative of await listManaged(root, managedRoots)) {
      const target = toNative(root, relative);
      const sha256 = await tryHash(target);
      if (sha256) files.push({ path: relative, size: (await stat(target)).size, sha256 });
    }
    const executable = await tryHash(path.join(root, executableName));
    return { executable: executable ? { sha256: executable } : null, files };
  }

  /** The files of the game are another known build (or Steam reports another build) than the snapshot's: an update, not a modification. */
  private async isOtherBuild(root: string, evaluation: TrustEvaluation, steam: SteamBuildInfo | null): Promise<boolean> {
    const found = matchInstallation(this.references ?? [], await this.observeGame(root), steam);
    if (found.recognition === 'known') return found.reference?.id !== evaluation.trust.referenceId;
    return found.recognition === 'new-build' && found.steamSameBuild === false;
  }

  /** How many of the files a stale-or-active activation journal names carry the packaged content right now. */
  private async appliedFileCount(root: string, journal: ActivationJournal | null): Promise<number> {
    let applied = 0;
    for (const file of journal?.files ?? []) {
      if (await tryHash(toNative(root, file.path)) === file.packageSha256) applied++;
    }
    return applied;
  }

  /**
   * The reason Generate, Apply or Restore must not run on this snapshot (null when they may). Restore is only closed for a mismatch
   * (it would put modified files back); an unverified snapshot still restores. Generation additionally needs a supported game version.
   */
  private gate(report: GameStateReport, evaluation: TrustEvaluation | null, purpose: 'generate' | 'apply' | 'restore'): { code: string; message: string } | null {
    if (report.snapshotProblem) return { code: 'SNAPSHOT_INCONSISTENT', message: 'A snapshot replacement was interrupted and could not be completed. Restart the application; if this stays, the original files must be saved again.' };
    if (!evaluation) return null;
    if (evaluation.trust.verdict === 'mismatch') {
      return { code: 'SNAPSHOT_MISMATCH', message: 'The saved original files do not match the known original game. Verify the game files in Steam, then save the original files again.' };
    }
    if (purpose !== 'restore' && evaluation.trust.level === 'unverified') {
      return { code: 'SNAPSHOT_UNVERIFIED', message: 'The saved original files were never verified. Save the original files again after a Steam verification, or confirm them.' };
    }
    if (purpose === 'generate' && evaluation.trust.generation === 'unsupported') {
      return { code: 'GENERATION_UNSUPPORTED_VERSION', message: 'This version of Dark Souls Remastered is not supported by the randomizers. The original files can still be restored.' };
    }
    return null;
  }

  // ---- Snapshot replacement: transaction, recovery -------------------------------------------------------------------

  private async discardCandidate(paths: StatePaths): Promise<void> {
    await rm(paths.candidate, { recursive: true, force: true });
    await rm(paths.snapshotNext, { force: true });
    await rm(paths.provenanceNext, { force: true });
    await rm(paths.txn, { force: true });
  }

  /**
   * Completes the swap of a verified candidate. Every step is idempotent and the finished steps are recorded durably, so a crash
   * at any point is finished by the next run: the new snapshot is committed by renaming `snapshot.json` last.
   */
  private async runSwap(paths: StatePaths, transaction: SnapshotTransaction): Promise<void> {
    const move = async (from: string, to: string): Promise<void> => {
      if (!await exists(from) || await exists(to)) return;
      await mkdir(path.dirname(to), { recursive: true });
      await this.renameFile(from, to);
    };
    const steps: Array<() => Promise<void>> = [
      // The generation before the current one is dropped only now, when the new snapshot is verified and ready.
      async () => { await rm(paths.archive, { recursive: true, force: true }); },
      async () => {
        await move(paths.pristine, path.join(paths.archive, 'pristine'));
        await move(paths.snapshot, path.join(paths.archive, 'snapshot.json'));
        await move(paths.provenance, path.join(paths.archive, 'provenance.json'));
        if (transaction.retiredActivation) await move(paths.journal, path.join(paths.archive, 'activation.json'));
      },
      async () => {
        if (!await exists(paths.candidate)) return;
        if (await exists(paths.pristine)) throw new Error('The pristine folder is still in place; the replacement cannot continue safely.');
        await this.renameFile(paths.candidate, paths.pristine);
      },
      async () => {
        if (await exists(paths.provenanceNext)) await this.renameFile(paths.provenanceNext, paths.provenance);
        // snapshot.json last: its presence commits the new snapshot.
        if (await exists(paths.snapshotNext)) await this.renameFile(paths.snapshotNext, paths.snapshot);
      },
    ];
    for (let index = transaction.step; index < steps.length; index++) {
      await steps[index]();
      transaction.step = index + 1;
      await writeJsonAtomic(paths.txn, transaction);
    }
    if (transaction.retiredActivation) await this.onActivationRetired?.();
    await rm(paths.txn, { force: true });
  }

  /** Undoes a replacement that had not committed, or completes one that had. Throws when it cannot (the state then stays blocked). */
  private async recoverTransaction(paths: StatePaths): Promise<void> {
    const transaction = await readJson<SnapshotTransaction>(paths.txn);
    if (!transaction) return;
    if (transaction.phase === 'building') { await this.discardCandidate(paths); return; }
    await this.runSwap(paths, transaction);
  }

  /** Runs the recovery under the lock when an interrupted replacement is recorded. Silent when another process is working on it. */
  private async recoverIfNeeded(gamePath: string): Promise<void> {
    const paths = this.paths(gamePath);
    if (!await exists(paths.txn)) return;
    await this.withLock(gamePath, async () => {
      try { await this.recoverTransaction(paths); } catch { /* the state stays blocked; the report says so */ }
      return { ok: true as const };
    });
  }

  /** Under the lock: finishes or undoes an interrupted replacement. Returns a message when that was impossible. */
  private async recoverLocked(paths: StatePaths): Promise<string | null> {
    try { await this.recoverTransaction(paths); return null; } catch (error) { return String(error); }
  }

  // ---- Creating, replacing and confirming the snapshot ------------------------------------------------------------

  /**
   * Saves the original game files (docs/GAME_REFERENCE.md). The files are copied into a candidate beside the live snapshot and
   * hash-verified; only then are they swapped in, with the previous generation kept in the archive. Without bundled references the
   * snapshot is made as before. With them: files equal to a known original are accepted by the application itself; files of a known
   * build that differ are refused; anything else needs \`userConfirmed\`.
   */
  async importPristine(gamePath: string, options: RestorePointOptions = {}): Promise<AuthorityResult<{ snapshot: PristineSnapshot; level: SnapshotProvenance; retiredActivation: boolean }>> {
    return this.createSnapshot(gamePath, 'import', options);
  }

  /** Replaces the snapshot with one made from the game as it is now (the game must be original; see \`importPristine\`). */
  async recreateSnapshot(gamePath: string, options: RestorePointOptions = {}): Promise<AuthorityResult<{ snapshot: PristineSnapshot; level: SnapshotProvenance; retiredActivation: boolean }>> {
    return this.createSnapshot(gamePath, 'recreate', options);
  }

  private async createSnapshot(gamePath: string, mode: 'import' | 'recreate', options: RestorePointOptions)
    : Promise<AuthorityResult<{ snapshot: PristineSnapshot; level: SnapshotProvenance; retiredActivation: boolean }>> {
    return this.withLock(gamePath, async () => {
      const root = path.resolve(gamePath);
      const paths = this.paths(root);
      const installation = await validateInstallation(root);
      if (!installation.valid) return failure('GAME_INVALID', 'Not a DSR installation.', installation.problems);
      const recovery = await this.recoverLocked(paths);
      if (recovery) return failure('SNAPSHOT_INCONSISTENT', 'An interrupted snapshot replacement could not be completed.', [recovery]);
      const current = await readJson<PristineSnapshot>(paths.snapshot);
      if (current && mode === 'import') return failure('SNAPSHOT_EXISTS', 'A pristine snapshot already exists for this installation.');
      const journalPresent = await exists(paths.journal);
      if (journalPresent && !current) {
        return failure('GAME_STATE_UNKNOWN', 'An activation journal exists without a snapshot; refusing to import.');
      }
      if ((this.references || mode === 'recreate') && await this.isGameRunning()) {
        return failure('GAME_RUNNING', 'Close Dark Souls Remastered before saving the original files.');
      }
      const relatives = await listManaged(root, managedRoots);
      const artifacts = relatives.filter((relative) => isLegacyArtifact(relative) || relative.endsWith(tempSuffix));
      if (artifacts.length > 0) {
        return failure('LEGACY_ARTIFACTS_DETECTED',
          'The installation contains backup or temporary files left by other randomizers; it is probably not clean. Verify the game files in Steam first.',
          artifacts);
      }
      // A world that is applied right now can never become the "original". A journal is stale only when none of the files it names
      // carries the packaged content (for example after a Steam verification); then it is retired together with the swap.
      let retiredActivation = false;
      if (journalPresent) {
        const journal = await readJson<ActivationJournal>(paths.journal);
        const applied = await this.appliedFileCount(root, journal);
        if (applied > 0) {
          return failure(applied === (journal?.files.length ?? 0) ? 'ACTIVE_WORLD_PRESENT' : 'GAME_STATE_AMBIGUOUS',
            applied === (journal?.files.length ?? 0)
              ? 'A randomized world is applied to the game. Restore the original game first.'
              : 'Some, but not all, files of an applied world are in the game. Restore the original game or verify the game files in Steam first.',
            [`${applied} of ${journal?.files.length ?? 0} files of the applied world are present.`]);
        }
        retiredActivation = true;
      }

      let steam: SteamBuildInfo | null = null;
      let level: SnapshotProvenance = 'unverified';
      let recognition: RecognitionResult | null = null;
      if (this.references) {
        // Decide before copying anything: the files on disk are hashed and recognized first.
        steam = await this.readSteamInfo(root).catch(() => null);
        recognition = matchInstallation(this.references, await this.observeGame(root), steam);
        if (recognition.recognition === 'known') level = 'reference';
        else if (recognition.recognition === 'known-modified') {
          return failure('NOT_VANILLA', 'The installation does not match the known original Dark Souls Remastered files. Verify the game files in Steam first.', describeDeviation(recognition));
        } else if (!options.userConfirmed) {
          return failure('SNAPSHOT_CONFIRMATION_REQUIRED', 'These game files cannot be verified against a known original. Confirm that they are original to save them.', describeDeviation(recognition));
        } else level = 'user-confirmed';
      }

      const transaction: SnapshotTransaction = {
        schemaVersion: 1, id: randomBytes(4).toString('hex'), phase: 'building', step: 0,
        oldSnapshotId: current?.snapshotId ?? null, newSnapshotId: null, retiredActivation,
      };
      await writeJsonAtomic(paths.txn, transaction);
      let snapshot: PristineSnapshot;
      try {
        await rm(paths.candidate, { recursive: true, force: true });
        const copyVerified = async (relative: string): Promise<SnapshotFile> => {
          const from = toNative(root, relative);
          const to = toNative(paths.candidate, relative);
          const sourceHash = await sha256File(from);
          await mkdir(path.dirname(to), { recursive: true });
          await this.copy(from, to);
          const copied = await sha256File(to);
          if (copied !== sourceHash) throw new Error(`Copy verification failed: ${relative}`);
          return { path: relative, size: (await stat(to)).size, sha256: copied };
        };
        for (const managed of managedRoots) await mkdir(toNative(paths.candidate, managed), { recursive: true });
        const executable = await copyVerified(executableName);
        const files: SnapshotFile[] = [];
        for (const relative of relatives) files.push(await copyVerified(relative));
        let referenceHashesVerified = level === 'reference';
        if (!this.references && this.verifyReferenceHashes) {
          const problems = await this.verifyReferenceHashes(files, executable);
          if (problems.length > 0) throw new Refusal(failure('NOT_VANILLA', 'The installation does not match known vanilla DSR data.', problems));
          referenceHashesVerified = true;
        }
        if (recognition) {
          // The decision was made on the files as they were before copying: they must not have changed while being copied.
          const decided = await this.observeGame(root);
          const copiedByPath = new Map([executable, ...files].map((file) => [key(file.path), file.sha256]));
          if (decided.executable?.sha256 !== executable.sha256 || decided.files.length !== files.length
            || decided.files.some((file) => copiedByPath.get(key(file.path)) !== file.sha256)) {
            throw new Refusal(failure('GAME_CHANGED_DURING_SAVE', 'The game files changed while they were being saved. Nothing was replaced; try again.'));
          }
        }
        const damaged = await this.verifyPristineCopies(paths.candidate, [executable, ...files]);
        if (damaged.length > 0) throw new Refusal(failure('PRISTINE_IMPORT_FAILED', 'The new copy failed verification; nothing was replaced.', damaged));
        const snapshotId = createHash('sha256')
          .update(JSON.stringify({ executable, files }))
          .digest('hex');
        const createdAt = new Date().toISOString();
        snapshot = {
          schemaVersion: 1, gamePath: root, createdAt, snapshotId,
          executable, roots: [...managedRoots], files,
          provenance: { legacyArtifactsChecked: true, referenceHashesVerified },
        };
        if (this.references) {
          const record: SnapshotProvenanceRecord = {
            schemaVersion: 1, snapshotId, level: level === 'reference' ? 'reference' : 'user-confirmed',
            referenceId: level === 'reference' ? recognition?.reference?.id ?? null : null,
            createdAt, confirmedAt: level === 'user-confirmed' ? createdAt : null, appVersion: this.appVersion,
            recognition: recognition?.recognition ?? 'unknown', buildId: steam?.buildId ?? null, steamDepots: steam?.depots ?? {},
          };
          await writeJsonAtomic(paths.provenanceNext, record);
        }
        await writeJsonAtomic(paths.snapshotNext, snapshot);
        // Committed to the swap only now: the candidate is complete and verified.
        transaction.phase = 'swapping';
        transaction.newSnapshotId = snapshotId;
        await writeJsonAtomic(paths.txn, transaction);
      } catch (error) {
        await this.discardCandidate(paths).catch(() => undefined);
        if (error instanceof Refusal) return error.result;
        return failure('PRISTINE_IMPORT_FAILED', `Pristine import failed: ${String(error)}`);
      }
      try {
        await this.runSwap(paths, transaction);
      } catch (error) {
        return failure('SNAPSHOT_REPLACE_INTERRUPTED',
          'Saving the original files was interrupted after the new copy was verified. It is completed automatically the next time the application checks the game.', [String(error)]);
      }
      return { ok: true, snapshot, level, retiredActivation };
    });
  }

  /**
   * Why Generate is closed for this installation, or null. A missing snapshot is not reported here (the pipeline asks for the
   * import itself). Used by the generation pipeline before it touches the snapshot.
   */
  async generationBlock(gamePath: string): Promise<{ code: string; message: string } | null> {
    await this.recoverIfNeeded(gamePath);
    const paths = this.paths(gamePath);
    const problem = await exists(paths.txn);
    const snapshot = await readJson<PristineSnapshot>(paths.snapshot);
    const report: GameStateReport = { state: 'vanilla', gamePath, snapshotId: snapshot?.snapshotId ?? null, activePackage: null, problems: [], ...(problem ? { snapshotProblem: 'interrupted' } : {}) };
    if (!snapshot) return problem ? this.gate(report, null, 'generate') : null;
    const evaluation = this.references ? this.evaluateTrust(snapshot, await this.readProvenance(paths.provenance, snapshot)) : null;
    return this.gate(report, evaluation, 'generate');
  }

  /**
   * Trusted pristine-source provider for the generation pipeline. Returns the
   * snapshot directory only when the snapshot is trusted for generation and
   * every stored copy still verifies.
   */
  async getPristineSource(gamePath: string): Promise<{ directory: string; snapshotId: string } | null> {
    if (await this.generationBlock(gamePath)) return null;
    const paths = this.paths(gamePath);
    const snapshot = await readJson<PristineSnapshot>(paths.snapshot);
    if (!snapshot) return null;
    const problems = await this.verifyPristineCopies(paths.pristine, [snapshot.executable, ...snapshot.files]);
    return problems.length === 0 ? { directory: paths.pristine, snapshotId: snapshot.snapshotId } : null;
  }

  /**
   * The full "Game files" check (hashes the managed files of the game and the stored copies): what the installed game is, where the
   * saved restore point comes from, whether its copies are intact and whether a new one can be saved. Read only apart from
   * finishing an interrupted replacement.
   */
  async gameFiles(gamePath: string): Promise<GameFilesReport> {
    await this.recoverIfNeeded(gamePath);
    const root = path.resolve(gamePath);
    const paths = this.paths(root);
    const { report, snapshot, journal, trust } = await this.inspect(root);
    const gameRunning = await this.isGameRunning().catch(() => false);
    const out: GameFilesReport = {
      gamePath: root, state: report.state, problems: report.problems, gameRunning, installed: null, snapshot: null,
      versionRelation: 'no-snapshot', recreate: { mode: 'blocked', reason: 'invalid' }, block: null, snapshotProblem: report.snapshotProblem ?? null,
    };
    if (report.state === 'invalid') return out;

    const steam = this.references ? await this.readSteamInfo(root).catch(() => null) : null;
    const observed = await this.observeGame(root);
    const found = matchInstallation(this.references ?? [], observed, steam);
    out.installed = {
      recognition: found.recognition,
      referenceId: found.recognition === 'unknown' ? null : found.reference?.id ?? null,
      buildId: steam?.buildId ?? null,
      executableSha256: observed.executable?.sha256 ?? null,
      matching: found.matching, differing: found.differing.length, missing: found.missing.length, extra: found.extra.length,
      differingFiles: found.differing.slice(0, maxListed), missingFiles: found.missing.slice(0, maxListed), extraFiles: found.extra.slice(0, maxListed),
    };

    if (snapshot) {
      const copies = await this.verifyPristineCopies(paths.pristine, [snapshot.executable, ...snapshot.files]);
      const integrity: SnapshotIntegrity = copies.length === 0 ? 'intact' : 'damaged';
      out.snapshot = {
        snapshotId: snapshot.snapshotId, createdAt: snapshot.createdAt, fileCount: snapshot.files.length + 1,
        sizeBytes: snapshot.files.reduce((sum, file) => sum + file.size, snapshot.executable.size),
        level: trust?.trust.level ?? 'unverified', verdict: trust?.trust.verdict ?? 'ok', referenceId: trust?.trust.referenceId ?? null,
        buildId: trust?.trust.buildId ?? null, integrity, damagedFiles: copies.length,
        generation: trust?.trust.generation ?? 'supported', confirmedAt: trust?.provenance?.confirmedAt ?? null,
      };
      out.versionRelation = report.state === 'version-changed' ? 'different' : report.state === 'modified' ? 'unknown' : 'same';
    }

    let recreate: GameFilesRecreate = found.recognition === 'known'
      ? { mode: 'reference', reason: null }
      : found.recognition === 'known-modified' ? { mode: 'blocked', reason: 'known-modified' } : { mode: 'confirmation', reason: null };
    const artifacts = observed.files.filter((file) => isLegacyArtifact(file.path) || file.path.endsWith(tempSuffix));
    if (artifacts.length > 0) recreate = { mode: 'blocked', reason: 'legacy-artifacts' };
    else if (journal && await this.appliedFileCount(root, journal) > 0) recreate = { mode: 'blocked', reason: 'active-world' };
    if (report.snapshotProblem) recreate = { mode: 'blocked', reason: 'snapshot-problem' };
    out.recreate = recreate;
    out.block = snapshot ? this.gate(report, trust, 'generate') : null;
    return out;
  }

  private async verifyPristineCopies(pristine: string, files: SnapshotFile[]): Promise<string[]> {
    const problems: string[] = [];
    for (const file of files) {
      if (await tryHash(toNative(pristine, file.path)) !== file.sha256) problems.push(`Pristine copy damaged: ${file.path}`);
    }
    return problems;
  }

  private async readPackage(packagePath: string, snapshot: PristineSnapshot)
    : Promise<AuthorityResult<{ manifest: PackageManifest; files: ActivationJournal['files']; sources: Map<string, string> }>> {
    const packageRoot = path.resolve(packagePath);
    const manifest = await readJson<PackageManifest>(path.join(packageRoot, 'run-manifest.json')).catch(() => null);
    if (!manifest || !Array.isArray(manifest.files) || typeof manifest.gameTreeRoot !== 'string') {
      return failure('PACKAGE_INVALID', 'The package has no readable run-manifest.json with a game tree root.');
    }
    if (manifest.pristineSnapshotId !== snapshot.snapshotId) {
      return failure('PACKAGE_SNAPSHOT_MISMATCH', 'The package was not generated from this installation\'s pristine snapshot.');
    }
    const treeRoot = manifest.gameTreeRoot;
    if (treeRoot !== '' && !safeRelative(treeRoot)) return failure('PACKAGE_INVALID', 'The package game tree root is unsafe.');
    const prefix = treeRoot === '' ? '' : `${treeRoot}/`;
    const known = new Map(snapshot.files.map((file) => [key(file.path), file]));
    const problems: string[] = [];
    const targets = new Map<string, { path: string; pristineSha256: string; packageSha256: string }>();
    const sources = new Map<string, string>();
    for (const file of manifest.files) {
      if (typeof file?.path !== 'string' || !safeRelative(file.path) || typeof file.sha256 !== 'string') {
        problems.push(`Unsafe or malformed manifest entry: ${String(file?.path)}`);
        continue;
      }
      if (await tryHash(toNative(packageRoot, file.path)) !== file.sha256) {
        problems.push(`Package file does not match its manifest hash: ${file.path}`);
        continue;
      }
      sources.set(file.path, file.sha256);
      if (!file.path.startsWith(prefix)) continue;
      const relative = file.path.slice(prefix.length);
      if (isLegacyArtifact(relative) || relative.endsWith(tempSuffix)) {
        problems.push(`Package contains a backup or temporary file: ${file.path}`);
        continue;
      }
      const pristine = known.get(key(relative));
      if (!pristine) { problems.push(`Package file is outside the pristine snapshot: ${relative}`); continue; }
      if (targets.has(key(relative))) { problems.push(`Package lists ${relative} more than once.`); continue; }
      targets.set(key(relative), { path: pristine.path, pristineSha256: pristine.sha256, packageSha256: file.sha256 });
    }
    if (problems.length > 0) return failure('PACKAGE_TAMPERED', 'The generated package failed verification.', problems);
    return { ok: true, manifest, files: [...targets.values()], sources };
  }

  /** Combined-only packages must agree exactly with DsrDataTool's patch-manifest.json. */
  private async verifyPatchManifest(packagePath: string, gameFiles: ActivationJournal['files'], sources: Map<string, string>): Promise<string[]> {
    if (!sources.has('patch-manifest.json')) return ['patch-manifest.json is missing from the package manifest.'];
    const patch = await readJson<Record<string, unknown>>(path.join(path.resolve(packagePath), 'patch-manifest.json'));
    if (!patch) return ['patch-manifest.json is unreadable.'];
    const entries: unknown[] = [];
    for (const name of patchListKeys) {
      if (Array.isArray(patch[name])) entries.push(...patch[name] as unknown[]);
      else return [`patch-manifest.json ${name} must be an array.`];
    }
    for (const name of patchSingleKeys) if (patch[name] !== null && patch[name] !== undefined) entries.push(patch[name]);
    const byPath = new Map(gameFiles.map((file) => [key(file.path), file]));
    const listed = new Set<string>();
    const problems: string[] = [];
    for (const entry of entries) {
      const item = entry as Record<string, unknown>;
      if (typeof item?.source !== 'string' || typeof item.output !== 'string'
        || typeof item.sourceSha256 !== 'string' || typeof item.outputSha256 !== 'string') {
        problems.push('patch-manifest.json contains a malformed entry.');
        continue;
      }
      const target = byPath.get(key(item.source));
      if (item.output !== `mod/${item.source}` || !target) {
        problems.push(`patch-manifest.json entry does not match the package: ${item.source}`);
        continue;
      }
      if (item.outputSha256.toLowerCase() !== target.packageSha256) problems.push(`Output hash mismatch: ${item.source}`);
      if (item.sourceSha256.toLowerCase() !== target.pristineSha256) problems.push(`Source hash differs from the snapshot: ${item.source}`);
      listed.add(key(item.source));
    }
    for (const file of gameFiles) if (!listed.has(key(file.path))) problems.push(`mod file not in patch-manifest.json: ${file.path}`);
    return problems;
  }

  private async replaceVerified(from: string, to: string, sha256: string): Promise<void> {
    const temporary = `${to}${tempSuffix}`;
    await mkdir(path.dirname(to), { recursive: true });
    await this.copy(from, temporary);
    if (await sha256File(temporary) !== sha256) {
      await rm(temporary, { force: true });
      throw new Error(`Copy verification failed: ${to}`);
    }
    await rename(temporary, to);
  }

  /** Applies a validated generated package to a vanilla installation. */
  async activate(gamePath: string, packagePath: string): Promise<AuthorityResult<{ journal: ActivationJournal }>> {
    return this.withLock(gamePath, async () => {
      if (await this.isGameRunning()) return failure('GAME_RUNNING', 'Close Dark Souls Remastered before activating.');
      const root = path.resolve(gamePath);
      if (contained(root, packagePath)) return failure('PACKAGE_INVALID', 'The package must be outside the game installation.');
      const recovery = await this.recoverLocked(this.paths(root));
      if (recovery) return failure('SNAPSHOT_INCONSISTENT', 'An interrupted snapshot replacement could not be completed.', [recovery]);
      const { report, snapshot, trust } = await this.inspect(root);
      if (!snapshot) return failure(report.state === 'invalid' ? 'GAME_INVALID' : 'PRISTINE_IMPORT_REQUIRED',
        'Import a pristine snapshot before activation.', report.problems);
      const closed = this.gate(report, trust, 'apply');
      if (closed) return failure(closed.code, closed.message, report.problems);
      if (report.state !== 'vanilla') {
        return failure('GAME_STATE_NOT_VANILLA',
          `Activation requires a vanilla installation; current state is '${report.state}'. Restore first.`, report.problems);
      }
      const read = await this.readPackage(packagePath, snapshot);
      if (!read.ok) return read;
      if (read.manifest.gameTreeRoot === 'mod') {
        const problems = await this.verifyPatchManifest(packagePath, read.files, read.sources);
        if (problems.length > 0) return failure('PACKAGE_TAMPERED', 'The package disagrees with patch-manifest.json.', problems);
      }
      const files = read.files
        .filter((file) => file.packageSha256 !== file.pristineSha256)
        .sort((a, b) => a.path.localeCompare(b.path, 'en'));
      const launcherOnlyRun = read.manifest.noRandomization === true
        && read.manifest.gameTreeRoot === '' && read.files.length === 0;
      if (files.length === 0 && !launcherOnlyRun) return failure('PACKAGE_EMPTY', 'The package changes no game files.');
      const paths = this.paths(root);
      const damaged = await this.verifyPristineCopies(paths.pristine,
        files.map((file) => ({ path: file.path, size: 0, sha256: file.pristineSha256 })));
      if (damaged.length > 0) return failure('PRISTINE_COPY_DAMAGED', 'The pristine snapshot cannot restore these files.', damaged);

      const journal: ActivationJournal = {
        schemaVersion: 1, status: 'activating', snapshotId: snapshot.snapshotId,
        packagePath: path.resolve(packagePath), masterSeed: read.manifest.masterSeed,
        startedAt: new Date().toISOString(), completedAt: null, files,
      };
      // The journal is durable before the first game write.
      await writeJsonAtomic(paths.journal, journal);
      const prefix = read.manifest.gameTreeRoot === '' ? '' : `${read.manifest.gameTreeRoot}/`;
      const packageNames = new Map([...read.sources.keys()].map((name) => [key(name), name]));
      try {
        for (const file of files) {
          const packageName = packageNames.get(key(`${prefix}${file.path}`))!;
          await this.replaceVerified(toNative(path.resolve(packagePath), packageName), toNative(root, file.path), file.packageSha256);
        }
      } catch (error) {
        const rollback = await this.restoreFiles(root, snapshot, files.map((file) => file.path));
        if (rollback.length === 0) {
          await rm(paths.journal, { force: true });
          return failure('ACTIVATION_FAILED', `Activation failed and was rolled back: ${String(error)}`);
        }
        return failure('ACTIVATION_INTERRUPTED',
          `Activation failed and rollback was incomplete: ${String(error)}. Run restore.`, rollback);
      }
      journal.status = 'active';
      journal.completedAt = new Date().toISOString();
      await writeJsonAtomic(paths.journal, journal);
      return { ok: true, journal };
    });
  }

  /** Copies pristine files back where the game differs; returns problems. */
  private async restoreFiles(root: string, snapshot: PristineSnapshot, relatives: string[]): Promise<string[]> {
    const pristine = this.paths(root).pristine;
    const byKey = new Map(snapshot.files.map((file) => [key(file.path), file]));
    const problems: string[] = [];
    for (const relative of relatives) {
      const file = byKey.get(key(relative));
      if (!file) { problems.push(`Not in snapshot: ${relative}`); continue; }
      const target = toNative(root, file.path);
      try {
        if (await tryHash(target) !== file.sha256) {
          await this.replaceVerified(toNative(pristine, file.path), target, file.sha256);
        }
      } catch (error) { problems.push(`${file.path}: ${String(error)}`); }
    }
    for (const relative of await listManaged(root, snapshot.roots)) {
      if (relative.endsWith(tempSuffix)) await rm(toNative(root, relative), { force: true });
    }
    return problems;
  }

  /**
   * Restores every snapshot file to its pristine content. Unrecorded changes
   * are refused unless the caller explicitly accepts overwriting them.
   */
  async restore(gamePath: string, options: { overwriteUnrecordedChanges?: boolean } = {})
    : Promise<AuthorityResult<{ restored: number; state: GameStateReport }>> {
    return this.withLock(gamePath, async () => {
      if (await this.isGameRunning()) return failure('GAME_RUNNING', 'Close Dark Souls Remastered before restoring.');
      const root = path.resolve(gamePath);
      const recovery = await this.recoverLocked(this.paths(root));
      if (recovery) return failure('SNAPSHOT_INCONSISTENT', 'An interrupted snapshot replacement could not be completed.', [recovery]);
      const { report, snapshot, current, trust } = await this.inspect(root);
      if (report.state === 'invalid') return failure('GAME_INVALID', 'Not a DSR installation.', report.problems);
      if (!snapshot) return failure('PRISTINE_IMPORT_REQUIRED', 'No pristine snapshot exists for this installation.');
      const closed = this.gate(report, trust, 'restore');
      if (closed) return failure(closed.code, closed.message, report.problems);
      if (report.state === 'version-changed') {
        return failure('SNAPSHOT_STALE', 'The game executable changed since the snapshot; restoring old data could break the game. Verify the game files in Steam.', report.problems);
      }
      if (report.state === 'vanilla') return { ok: true, restored: 0, state: report };
      if (report.state === 'modified' && !options.overwriteUnrecordedChanges) {
        return failure('GAME_STATE_UNKNOWN',
          'The installation has changes this application did not make. Confirm overwriting them to restore.', report.problems);
      }
      const paths = this.paths(root);
      const differingFiles = snapshot.files.filter((file) => current.get(key(file.path)) !== file.sha256);
      const differing = differingFiles.map((file) => file.path);
      const damaged = await this.verifyPristineCopies(paths.pristine, differingFiles);
      if (damaged.length > 0) return failure('PRISTINE_COPY_DAMAGED', 'The pristine snapshot is damaged; nothing was restored.', damaged);
      const problems = await this.restoreFiles(root, snapshot, differing);
      if (problems.length > 0) return failure('RESTORE_INCOMPLETE', 'Some files could not be restored. Run restore again.', problems);
      if (report.state === 'modified') {
        // Confirmed overwrite: files other tools added inside managed roots
        // (e.g. legacy .bak chains) are removed so the roots match the snapshot.
        const known = new Set(snapshot.files.map((file) => key(file.path)));
        for (const relative of await listManaged(root, snapshot.roots)) {
          if (!known.has(key(relative))) await rm(toNative(root, relative), { force: true });
        }
      }
      await rm(paths.journal, { force: true });
      const after = await this.detectState(root);
      if (after.state !== 'vanilla') {
        return failure('RESTORE_INCOMPLETE', `Restore finished but the state is '${after.state}'.`, after.problems);
      }
      return { ok: true, restored: differing.length, state: after };
    });
  }
}
