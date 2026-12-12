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

export async function appliedWorld(input: {
  entries: readonly RunHistoryEntry[];
  activation: ActivationRecord | null;
  integrity: (seedCode: string) => Promise<SpoilerIntegrityInfo>;
  appVersionOf?: (entry: RunHistoryEntry) => string | null;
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
      firstViewedAt: info.status === 'SPOILED' ? info.firstViewedAt ?? null : null, appVersion: input.appVersionOf?.(entry) ?? entry.appVersion ?? null,
      ...(activeRandomizers(entry.settings) ? { activeRandomizers: activeRandomizers(entry.settings) } : {}),
    },
  };
}
