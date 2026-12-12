import type { EnemyOptions, FogOptions, ItemOptions, RandomizerConfig } from './index.js';
import type { FogHintsState } from './fogHints.js';
import type { SpoilerIntegrityInfo } from './spoilerIntegrity.js';

/**
 * Seed Codes, generation profiles, run history and persisted settings (docs/SEED_FORMAT.md,
 * docs/GENERATION_COMPATIBILITY.md).
 *
 * A generation profile is an immutable compatibility contract: it names the exact deterministic behavior (seed derivation,
 * combined engine, Fog engine, retry rules) that turns a master seed and a canonical configuration into a world. The
 * application version is not part of it. A Seed Code carries the profile id, so any later application that still supports the
 * profile reproduces the same world.
 */

/**
 * Profiles that existed in the 0.x releases and were RETIRED in 1.0.0: `ds1tr-gen-v1` (desktop 0.16.1 behavior) and `ds1tr-gen-v2` (roaming-boss destination safety fixes).
 * They needed the original FogMod data files, which cannot be bundled or hosted, and the application downloaded them from the Internet. 1.0.0 does not make automatic
 * Internet connections, so both profiles, their frozen FogHost 0.5.0 and their data are gone: a Seed Code naming one of them is refused as RETIRED_PROFILE (never as "a newer
 * version"). This list is the ids only; there is no behavior behind them (docs/GENERATION_COMPATIBILITY.md, "Retired profiles").
 */
export const RETIRED_GENERATION_PROFILES: readonly string[] = Object.freeze(['ds1tr-gen-v1', 'ds1tr-gen-v2']);
export const isRetiredGenerationProfile = (id: unknown): boolean => typeof id === 'string' && RETIRED_GENERATION_PROFILES.includes(id);
/** Compact Fog catalog and item-tracking boundary (the oldest profile this application can still run). */
export const GENERATION_PROFILE_V3 = 'ds1tr-gen-v3';
/** Owner-approved roaming-boss fit behavior, with all earlier profiles kept byte-compatible. */
export const GENERATION_PROFILE_V4 = 'ds1tr-gen-v4';
/** Compact Fog boss-completion model for new worlds; existing codes remain pinned to their own profile. */
export const GENERATION_PROFILE_V5 = 'ds1tr-gen-v5';
/** Compact Fog v3: a physically sound Undead Asylum start and a general start-reachability rule instead of the Ceaseless post-boss check. */
export const GENERATION_PROFILE_V6 = 'ds1tr-gen-v6';
/**
 * Upstream FogMod world model: the original `fog.txt` (Areas, links, Entrances, sides, Warps, conditions, key items, lot locations) is the only source of the
 * physical Fog/world model. No route is inferred from map metadata. Works offline in every distribution (the annotation is bundled, the other inputs are rebuilt
 * from the player's installed game).
 */
export const GENERATION_PROFILE_V7 = 'ds1tr-gen-v7';
/** The profile new runs use. A later profile may replace it here; older profiles stay runnable. */
export const CURRENT_GENERATION_PROFILE = GENERATION_PROFILE_V7;

export const SEED_CODE_PREFIX = 'DS1TR';
/** Version of the Seed Code container itself (encoding, checksum, envelope layout). */
export const SEED_FORMAT_VERSION = 1;
export const SEED_ENVELOPE_FORMAT = 'ds1tr-seed';

/**
 * Everything about a run that changes the generated world, with all defaults resolved. There is no "difference from the
 * defaults": an old Seed Code restores every option explicitly, whatever the current defaults are.
 */
export interface GenerationSettings {
  items: ItemOptions;
  enemies: EnemyOptions;
  fog: FogOptions;
  output: { includeDlc: boolean };
}

/** What a Seed Code decodes to (before it is validated for the running application). */
export interface SeedEnvelope {
  format: typeof SEED_ENVELOPE_FORMAT;
  formatVersion: number;
  profile: string;
  /** The internal master seed; the existing seed derivation (named streams) runs from it unchanged. */
  masterSeed: string;
  settings: GenerationSettings;
}

export type SeedCodeProblem =
  | 'MALFORMED'
  | 'CHECKSUM'
  | 'UNSUPPORTED_FORMAT'
  | 'UNSUPPORTED_PROFILE'
  /** The Seed Code names a profile that was retired in 1.0.0 (ds1tr-gen-v1 / v2): it can no longer be reproduced. Not "a newer version". */
  | 'RETIRED_PROFILE'
  | 'INVALID_SETTINGS';

/** The answer of the decode endpoint (what the app needs to load a Seed Code). */
export type DecodedSeedPayload =
  | { ok: true; seedCode: string; profile: string; masterSeed: string; settings: GenerationSettings }
  | { ok: false; code: SeedCodeProblem; message: string; technical: string };

export type DecodedSeed =
  | { ok: true; envelope: SeedEnvelope; seedCode: string }
  | { ok: false; code: SeedCodeProblem; message: string; technical: string };

/** Key order of the canonical settings. The serialization is stable because it never depends on object insertion order. */
export const CANONICAL_ITEM_KEYS = [
  'enabled', 'randomizeWorldItems', 'randomizeProtectedItems', 'progressionLogic', 'guaranteeEarlyWeapon', 'balancedEarlyLoot',
  'randomizeStartingClass', 'randomizeStartingEquipment', 'randomizeGifts', 'randomizeEnemyDrops', 'guaranteedEnemyDrops',
  'randomizeShops', 'fashionSouls', 'soulItems', 'startingItems',
] as const;
/**
 * Item options added after format 1 (Part H): complete in memory, stored in a Seed Code only when they differ from their neutral value, so every earlier
 * code keeps its exact text (the same rule as the placement extension keys below). Keys are appended in this order and a neutral value never changes.
 */
export const CANONICAL_ITEM_EXTENSION_KEYS = [
  { key: 'keyPlacement', neutral: 'vanilla' },
  { key: 'randomizeLordvessel', neutral: false },
  { key: 'randomizeLordSouls', neutral: false },
  { key: 'itemDifficulty', neutral: 'fair' },
  { key: 'laundromat', neutral: false },
] as const;
export const CANONICAL_ENEMY_KEYS = [
  'enabled', 'randomizeRegularEnemies', 'randomizeBosses', 'scaling', 'replaceMimics', 'replaceRespawningMosquitoes',
  'preventSameEnemy', 'pinwheelChaos', 'gwynNerf', 'secondGargoyle', 'placement',
] as const;
export const CANONICAL_PLACEMENT_KEYS = [
  'algorithm', 'replacementChance', 'normalReplacement', 'fit', 'difficultyMode', 'difficultyStrictness', 'typeReplacement', 'customPool',
] as const;
/**
 * Placement options added after format 1 existed (Part D). They are complete in memory (UI, history, settings file) but a Seed Code
 * stores one only when it differs from its neutral value, so every code that was made before the option existed keeps its exact
 * text, and decoding fills the neutral value back in. The neutral value of a key is frozen forever: it is "what the world did before
 * this option existed". Keys are appended in this order.
 */
export const CANONICAL_PLACEMENT_EXTENSION_KEYS = [
  { key: 'bossReplacement', neutral: 'classic' },
  { key: 'uniqueBosses', neutral: false },
  // Part E1: bosses in regular slots. The neutral values are the legacy defaults; they matter only with Normal enemy replacement
  // "bosses" / "both", which an older code cannot contain, so no existing code changes.
  { key: 'bossChanceInNormalSlots', neutral: 10 },
  { key: 'roamingBossSouls', neutral: 50 },
  { key: 'roamingBossesStayDead', neutral: false },
  // Part E2: a normal enemy in a boss slot. The neutral value is the legacy default; it matters only with Boss replacement "normals" /
  // "both", which an earlier code cannot contain, so no existing code changes.
  { key: 'bossChanceInBossSlots', neutral: 90 },
  // Part F1: hostile NPCs as normal enemy sources. Off is the world before the option existed; an earlier code cannot contain it.
  { key: 'hostileNpcs', neutral: false },
] as const;
export const CANONICAL_FOG_KEYS = [
  'enabled', 'traversableFogs', 'bossFogs', 'areaWarps', 'majorPvpFogs', 'minorPvpFogs', 'lordvesselGates', 'randomStart',
  'disconnectedFogs', 'noFallBedOfChaos', 'scaling', 'glitchedLogic', 'requireLordSouls', 'pacifistMode', 'language',
] as const;
export const CANONICAL_OUTPUT_KEYS = ['includeDlc'] as const;

/**
 * Every leaf of RandomizerConfig and what the Seed Code does with it. A new option that is not listed here fails the
 * coverage test, so a setting that changes the world can never be forgotten in the Seed Code.
 *   'seed'     - part of the canonical settings inside the Seed Code
 *   'envelope' - stored next to the settings in the Seed Code envelope
 *   {excluded} - deliberately not part of a world's identity, with the reason
 */
export type GenerationFieldPolicy = 'seed' | 'envelope' | { excluded: string };

export const GENERATION_FIELD_POLICY: Readonly<Record<string, GenerationFieldPolicy>> = {
  gamePath: { excluded: 'machine-specific installation path; the world does not depend on where the game is installed' },
  masterSeed: 'envelope',
  ...Object.fromEntries(CANONICAL_ITEM_KEYS.map((key) => [`items.${key}`, 'seed' as const])),
  ...Object.fromEntries(CANONICAL_ITEM_EXTENSION_KEYS.map(({ key }) => [`items.${key}`, 'seed' as const])),
  ...Object.fromEntries(CANONICAL_ENEMY_KEYS.filter((key) => key !== 'placement').map((key) => [`enemies.${key}`, 'seed' as const])),
  ...Object.fromEntries(CANONICAL_PLACEMENT_KEYS.map((key) => [`enemies.placement.${key}`, 'seed' as const])),
  ...Object.fromEntries(CANONICAL_PLACEMENT_EXTENSION_KEYS.map(({ key }) => [`enemies.placement.${key}`, 'seed' as const])),
  ...Object.fromEntries(CANONICAL_FOG_KEYS.map((key) => [`fog.${key}`, 'seed' as const])),
  'output.includeDlc': 'seed',
  'output.generateSpoilerLog': { excluded: 'only decides whether spoiler.txt is written; every placement is identical with or without it' },
};

export function splitConfig(config: RandomizerConfig): { settings: GenerationSettings; generateSpoilerLog: boolean } {
  return {
    settings: { items: config.items, enemies: config.enemies, fog: config.fog, output: { includeDlc: config.output.includeDlc } },
    generateSpoilerLog: config.output.generateSpoilerLog,
  };
}

/** Joins loaded or stored settings with the machine and output preferences of this installation. */
export function joinConfig(settings: GenerationSettings, gamePath: string, masterSeed: string, generateSpoilerLog: boolean): RandomizerConfig {
  return {
    gamePath, masterSeed, items: settings.items, enemies: settings.enemies, fog: settings.fog,
    output: { includeDlc: settings.output.includeDlc, generateSpoilerLog },
  };
}

/**
 * A loaded Seed Code is authoritative for the world's settings. Once any of them is changed the original identity no
 * longer applies: the comparison is on the generation settings only, never on the machine or output preferences.
 */
export function isLoadedSeedModified(loaded: GenerationSettings, current: GenerationSettings): boolean {
  return JSON.stringify(byMeaning(loaded)) !== JSON.stringify(byMeaning(current));
}

/** The settings by their meaning: the order of the keys (the interface builds them in its own order, a Seed Code in the canonical one) and the order of a custom enemy pool do not matter. */
function byMeaning(value: unknown, key = ''): unknown {
  if (Array.isArray(value)) {
    const items = value.map((item) => byMeaning(item));
    return key === 'customPool' ? (items as string[]).sort() : items;
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return Object.fromEntries(Object.keys(record).sort().map((name) => [name, byMeaning(record[name], name)]));
  }
  return value;
}

export type RunStatus = 'generated' | 'applied' | 'restored';

export interface RunHistoryEntry {
  id: string;
  createdAt: string;
  seedCode: string;
  profile: string;
  masterSeed: string;
  settings: GenerationSettings;
  status: RunStatus;
  /** Where the generated package was written; may be gone (the app cleans old runs). */
  packagePath: string;
  manifestPath: string;
  spoilerPath: string | null;
  /** The hint data written at generation (docs/HINT_SHEET.md); absent on entries from before the hint sheet existed. */
  hintsPath?: string | null;
  /** The application version that generated the run (recorded at generation; for older entries read from the run manifest while it exists). */
  appVersion?: string | null;
  /** Computed when the history is read. */
  packageExists?: boolean;
  /** Computed when the history is read: the hint sheet can be shown (the hint data exists, or the run folder still holds the placements). */
  hintsAvailable?: boolean;
  /** Computed when the history is read: the run folder holds the solver witness (docs/SOLVER_WITNESS.md), so the Solver route can be shown. */
  solverRouteAvailable?: boolean;
  /** Computed when the history is read: what the World / Fog tab of the Hint Sheet can show for this world (docs/HINT_SHEET.md). */
  fogHints?: FogHintsState;
  /** Computed when the history is read: whether this installation has revealed the world's spoilers (docs/HINT_SHEET.md, "Spoiler Integrity"). */
  spoilerIntegrity?: SpoilerIntegrityInfo;
}

/** What a history cleanup would remove (docs/SEED_FORMAT.md); nothing is changed by asking. */
export interface HistoryCleanupPreview {
  total: number;
  /** Entries a full clear removes. */
  removable: number;
  /** Entries that stay: the run whose package is applied to the game. */
  protected: number;
  /** Entries "remove old runs" removes: not protected and not generated by the current profile. */
  removableOld: number;
  /** Run folders with no history entry (failed or interrupted runs) that a full clear also deletes. */
  orphanFolders: number;
}

export interface HistoryCleanupResult {
  ok: true;
  removedEntries: number;
  keptEntries: number;
  removedFolders: number;
  failedFolders: number;
}

export type HistoryDeleteResult = { ok: true; removedFolder: boolean } | { ok: false; code: 'RUN_PROTECTED' | 'RUN_NOT_FOUND'; message: string };

/** Settings kept between sessions (not machine state: the game path is managed separately). */
export interface PersistedSettings {
  schemaVersion: number;
  settings: GenerationSettings;
  generateSpoilerLog: boolean;
}

export const PERSISTED_SETTINGS_VERSION = 1;

export interface LaunchGameResult {
  ok: boolean;
  /** How the game was started: through Steam (`steam://rungameid`), or the game executable as a fallback. */
  method: 'steam' | 'executable' | 'none';
  /** Short text for the person. */
  message: string;
  /** Exact reason for the log. */
  technical?: string;
}

/** Steam's id for Dark Souls: Remastered. */
export const DSR_STEAM_APP_ID = '570940';

/** The explicit outcomes the person must see after the game files change (asserted by the desktop tests). */
export const OUTCOME_MESSAGES = {
  applied: { text: 'Randomized game applied successfully.', sub: 'You can now launch Dark Souls Remastered.' },
  restored: { text: 'Original game restored successfully.', sub: 'Dark Souls Remastered is back to its original files.' },
} as const;

/**
 * What the run area of the app shows. The action buttons follow this state, so only what applies right now is offered:
 *   ready      original game: Randomize, Load seed
 *   generated  a world is ready: Apply to game (Copy seed secondary)
 *   applied    a randomized game is in place: Launch game, Restore original game
 *   repair     an interrupted change: Restore original game
 *   blocked    the game cannot be used yet (not found, modified, updated): a message and nothing to click
 *   working    a long operation is running: progress only
 */
export type RunPhase = 'ready' | 'generated' | 'applied' | 'repair' | 'blocked' | 'working';

/** `snapshotBlocked`: the saved original files are unverified or do not match the references, so nothing may be generated or applied (docs/GAME_REFERENCE.md). */
export function deriveRunPhase(input: { busy: boolean; gameState: string | null; hasGeneratedWorld: boolean; snapshotBlocked?: boolean }): RunPhase {
  if (input.busy) return 'working';
  switch (input.gameState) {
    case 'active': return 'applied';
    case 'interrupted': return 'repair';
    case 'vanilla': return input.snapshotBlocked ? 'blocked' : input.hasGeneratedWorld ? 'generated' : 'ready';
    default: return 'blocked';
  }
}
