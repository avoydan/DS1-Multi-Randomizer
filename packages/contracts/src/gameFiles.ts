/**
 * The original-game-files model (docs/GAME_REFERENCE.md): where a saved restore point comes from, whether the saved copy is
 * intact, what the installed files are, and whether this game version may drive the generators. These are separate facts on
 * purpose: a correct SHA-256 of our own copy proves the copy, never that the game was original.
 */

/**
 * Where the restore point (the "pristine snapshot") comes from.
 * `reference`: the files match a bundled manifest of a known original build (the app verified it, nothing was taken on trust).
 * `user-confirmed`: the person declared the files original after a fresh install or a Steam verification; nothing independent proves it.
 * `unverified`: a snapshot without a trustworthy origin (made before 1.2.0 and not recognized, or its record is missing).
 */
export type SnapshotProvenance = 'reference' | 'user-confirmed' | 'unverified';

/**
 * What the files under the managed folders and the executable are, compared with the bundled references.
 * `known`: exactly a known original build. `known-modified`: a build the references (and, when present, Steam) say is installed, but the files differ.
 * `partial`: every managed data file is a known original, the executable is not known. `new-build`: Steam reports a build the references do not know.
 * `unknown`: nothing recognizable (another version, a patched executable, no Steam information).
 */
export type GameRecognition = 'known' | 'known-modified' | 'partial' | 'new-build' | 'unknown';

/** `intact`: every stored copy matches its recorded SHA-256. `damaged`: at least one does not. `unchecked`: not hashed in this answer. */
export type SnapshotIntegrity = 'intact' | 'damaged' | 'unchecked';

/** Whether the saved snapshot is consistent with the references: `mismatch` means it is a known build whose files differ from the original. */
export type SnapshotVerdict = 'ok' | 'mismatch';

/** Whether the generators may use this game version. A restore point the person confirmed for an unsupported version never unlocks generation. */
export type GenerationSupport = 'supported' | 'unsupported';

/** The trust summary carried by every game state answer (cheap: no hashing of the stored copies). */
export interface SnapshotTrust {
  level: SnapshotProvenance;
  verdict: SnapshotVerdict;
  /** The id of the bundled reference the snapshot equals (level `reference`), else null. */
  referenceId: string | null;
  generation: GenerationSupport;
  /** Steam Build ID recorded when the snapshot was made, when it was available (auxiliary only). */
  buildId: string | null;
}

/** Why Generate and Apply are not available right now (null when they are). */
export interface GameFilesBlock {
  code: string;
  message: string;
}

export interface GameFilesInstalled {
  recognition: GameRecognition;
  /** The reference the installed files equal (`known`) or come closest to; null when none is plausible. */
  referenceId: string | null;
  /** Steam Build ID from the local Steam app manifest (auxiliary: the hashes decide), or null. */
  buildId: string | null;
  executableSha256: string | null;
  /** Managed files compared with the closest reference. */
  matching: number;
  differing: number;
  missing: number;
  extra: number;
  /** At most 20 of each, for the person to see what to fix. */
  differingFiles: string[];
  missingFiles: string[];
  extraFiles: string[];
}

export interface GameFilesSnapshot {
  snapshotId: string;
  createdAt: string;
  fileCount: number;
  sizeBytes: number;
  level: SnapshotProvenance;
  verdict: SnapshotVerdict;
  referenceId: string | null;
  buildId: string | null;
  integrity: SnapshotIntegrity;
  damagedFiles: number;
  generation: GenerationSupport;
  /** When the person confirmed it (level `user-confirmed`), else null. */
  confirmedAt: string | null;
}

/**
 * How a new restore point can be made right now: `reference` (the files are a known original: no question asked),
 * `confirmation` (the person must confirm), or `blocked` (see `reason`).
 */
export interface GameFilesRecreate {
  mode: 'reference' | 'confirmation' | 'blocked';
  reason: string | null;
}

export interface GameFilesReport {
  gamePath: string;
  state: 'invalid' | 'no-snapshot' | 'version-changed' | 'vanilla' | 'active' | 'interrupted' | 'modified';
  problems: string[];
  gameRunning: boolean;
  installed: GameFilesInstalled | null;
  snapshot: GameFilesSnapshot | null;
  /** How the installed game relates to the snapshot's game: the same files, a different version, or not known. */
  versionRelation: 'same' | 'different' | 'unknown' | 'no-snapshot';
  recreate: GameFilesRecreate;
  /** Null when Generate and Apply are open. */
  block: GameFilesBlock | null;
  /** A half-finished snapshot replacement, when the previous run was interrupted and could not be completed. */
  snapshotProblem: string | null;
}

/** What the person has to confirm before a restore point is made from files nobody can verify (the application checks the rest itself). */
export interface RestorePointRequest {
  gamePath: string;
  /** The person's own confirmation that the files are original (fresh install or Steam verification, no mods). */
  userConfirmed?: boolean;
}
