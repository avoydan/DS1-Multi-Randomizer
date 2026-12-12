import path from 'node:path';
import type { AppliedWorldResult, AppliedWorldSummary, RunHistoryEntry, SpoilerIntegrityInfo } from '@ds1tr/contracts';

/**
 * The world that is applied to the game right now, for the Challenge Overlay (docs/CHALLENGE_OVERLAY.md). Never "the last generated" or "the selected in Run History".
 *
 * A world counts as applied only when ALL of these agree: the run history marks exactly one entry `applied`, and the activation journal of the game state authority says the
 * activation FINISHED (`active`) and names that entry's package. Anything else (no entry, an unfinished or interrupted activation, a journal that names another package, two entries
 * marked applied) is "unavailable": the overlay then hides or says so, it never shows a world it cannot vouch for. The status comes from the Spoiler Integrity ledger (the caller reads it),
 * not from a copy.
 *
 * The check reads one small journal file. It does not hash the game files (that is what the state check of the application does, on request), so a game folder changed by hand after
 * Apply is not noticed here; this is a documented limit.
 */
export interface ActivationRecord { status: 'activating' | 'active'; packagePath: string }

export function resolveAppliedEntry(entries: readonly RunHistoryEntry[], activation: ActivationRecord | null):
  { ok: true; entry: RunHistoryEntry } | { ok: false; reason: 'none' | 'not-active' | 'unreliable' } {
  const applied = entries.filter((entry) => entry.status === 'applied');
  if (applied.length === 0) return { ok: false, reason: activation ? 'unreliable' : 'none' };
  if (applied.length > 1) return { ok: false, reason: 'unreliable' };
  if (!activation) return { ok: false, reason: 'not-active' };
  if (activation.status !== 'active') return { ok: false, reason: 'not-active' };
  const [entry] = applied;
  const same = path.resolve(entry.packagePath).toLowerCase() === path.resolve(activation.packagePath).toLowerCase();
  return same ? { ok: true, entry } : { ok: false, reason: 'unreliable' };
}

/** The four randomizers a person recognizes, from the settings RECORDED WITH the applied world (the same rule as the chips of the run history), or undefined when the record has none. */
export function activeRandomizers(settings: RunHistoryEntry['settings'] | undefined): AppliedWorldSummary['activeRandomizers'] {
  if (!settings?.items || !settings.enemies || !settings.fog) return undefined;
  return {
    items: settings.items.enabled === true,
    enemies: settings.enemies.enabled === true && settings.enemies.randomizeRegularEnemies === true,
    bosses: settings.enemies.enabled === true && settings.enemies.randomizeBosses === true,
    fog: settings.fog.enabled === true,
  };
}

/** Earlier than any world this application could have generated: a record with an older time has a wrong clock or a damaged field, so the card shows "no data" instead. */
export const GENERATED_AT_MIN = Date.parse('2018-01-01T00:00:00Z');
/** A time this far ahead of the clock is not a generation time (a wrong clock when the world was made). */
export const GENERATED_AT_MAX_AHEAD_MS = 24 * 60 * 60 * 1000;

/**
 * The time the applied world was generated, for the Challenge Overlay: the creation time of its run-history record (written once when the world was generated; a repeated Apply, a Restore
 * or a regeneration of the same Seed Code never rewrites it). Returned as a canonical ISO 8601 UTC string, or null when the record has no reliable time (missing, not a date, before
 * 2018, more than a day in the future): the card then says there is no data; a date is never made up from the Apply time, the game start or the clock.
 */
export function reliableGeneratedAt(value: unknown, now: number): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/u.test(value)) return null;
  const time = Date.parse(value);
  if (!Number.isFinite(time) || time < GENERATED_AT_MIN || time > now + GENERATED_AT_MAX_AHEAD_MS) return null;
  return new Date(time).toISOString();
}

export async function appliedWorld(input: {
  entries: readonly RunHistoryEntry[];
  activation: ActivationRecord | null;
  integrity: (seedCode: string) => Promise<SpoilerIntegrityInfo>;
  appVersionOf?: (entry: RunHistoryEntry) => string | null;
  /** The clock used to reject a time from the future; the system clock by default. */
  now?: () => number;
}): Promise<AppliedWorldResult> {
  const resolved = resolveAppliedEntry(input.entries, input.activation);
  if (!resolved.ok) return resolved;
  const { entry } = resolved;
  let info: SpoilerIntegrityInfo;
  try { info = await input.integrity(entry.seedCode); } catch { return { ok: false, reason: 'error' }; }
  return {
    ok: true,
    world: {
      seedCode: entry.seedCode, masterSeed: entry.masterSeed, profile: entry.profile, status: info.status,
      firstViewedAt: info.status === 'SPOILED' ? info.firstViewedAt ?? null : null, generatedAt: reliableGeneratedAt(entry.createdAt, (input.now ?? Date.now)()), appVersion: input.appVersionOf?.(entry) ?? entry.appVersion ?? null,
      ...(activeRandomizers(entry.settings) ? { activeRandomizers: activeRandomizers(entry.settings) } : {}),
    },
  };
}
