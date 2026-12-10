/**
 * Spoiler Integrity (docs/HINT_SHEET.md, "Spoiler Integrity"): an application-level record of whether this installation of DS1 Multi Randomizer has ever shown the spoilers
 * of a world. It is a trust indicator for challenge runs, not a cryptographic proof, DRM or anti-cheat: a person can always read the game files, ask someone else or delete the
 * record. It is kept per Seed Code (the world), in a ledger that outlives the run history, and it never decides anything about generation.
 */

export const SPOILER_LEDGER_FORMAT = 'ds1tr-spoiler-integrity';
export const SPOILER_LEDGER_SCHEMA_VERSION = 1;

/**
 * `UNSPOILED`: this installation generated the world and has revealed nothing about it since.
 * `SPOILED`: something that tells where things are was revealed (permanent in the application).
 * `UNKNOWN`: the history of the world is not known: it was made before the record existed, or the record itself could not be trusted.
 */
export type SpoilerStatus = 'UNSPOILED' | 'SPOILED' | 'UNKNOWN';

/** What revealed it: the Hint Sheet (Items or World / Fog, at any level), the raw spoiler log, the FogHost log, or an export of spoilers. */
export type SpoilerSurface = 'hints' | 'raw-spoiler' | 'fog-host-log' | 'export';
export const SPOILER_SURFACES: readonly SpoilerSurface[] = ['hints', 'raw-spoiler', 'fog-host-log', 'export'];

/** What the interface says about the protected spoiler storage of this installation: nothing when `ready`, else why spoiler data or the status of worlds cannot be relied on (docs/HINT_SHEET.md). */
export type SpoilerStorageNotice = 'ready' | 'degraded' | 'unavailable';

export interface SpoilerIntegrityInfo {
  status: SpoilerStatus;
  /** ISO 8601 UTC. Written once, never changed. */
  firstViewedAt?: string | null;
  /** ISO 8601 UTC. */
  lastViewedAt?: string | null;
  /** The surface that made the world SPOILED. */
  firstSurface?: SpoilerSurface | null;
}

export function isSpoilerStatus(value: unknown): value is SpoilerStatus {
  return value === 'UNSPOILED' || value === 'SPOILED' || value === 'UNKNOWN';
}

export function isSpoilerSurface(value: unknown): value is SpoilerSurface {
  return typeof value === 'string' && (SPOILER_SURFACES as readonly string[]).includes(value);
}

/** Whether a world's Hint Sheet has anything to reveal: only Items and Fog hints exist, so a world with neither randomized shows no warning and records nothing. */
export function hintsHaveSomethingToReveal(settings: { items: { enabled: boolean }; fog: { enabled: boolean } }): boolean {
  return settings.items.enabled || settings.fog.enabled;
}
