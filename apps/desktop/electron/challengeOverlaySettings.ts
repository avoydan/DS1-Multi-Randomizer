import type { ChallengeOverlaySettings, OverlayIdMode, OverlayPosition, OverlaySize } from '@ds1tr/contracts';

/**
 * The Challenge Overlay settings (docs/CHALLENGE_OVERLAY.md), kept in userData/settings.json with the other application settings. They are never part of a world, a preset, a Seed Code or the
 * settings registry. The electron build does not import runtime values from the shared contracts package, so the constants are repeated here; a test pins them to the contracts.
 */
export const POSITIONS: readonly OverlayPosition[] = ['top-left', 'top-center', 'top-right', 'middle-left', 'center', 'middle-right', 'bottom-left', 'bottom-center', 'bottom-right'];
export const SIZES: readonly OverlaySize[] = [75, 100, 125, 150];
export const OPACITY_MIN = 20;
export const OPACITY_MAX = 100;
export const DEFAULTS: ChallengeOverlaySettings = { enabled: false, position: 'top-right', size: 100, backgroundOpacity: 85, idMode: 'compact', dynamicWatermark: true, tray: false };

const MODES: readonly OverlayIdMode[] = ['compact', 'full'];

/** Any stored value as a valid setting: a missing or malformed field takes its default, a number is clamped, nothing throws. */
export function normalizeOverlaySettings(raw: unknown): ChallengeOverlaySettings {
  const source = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const position = POSITIONS.find((candidate) => candidate === source.position) ?? DEFAULTS.position;
  const size = SIZES.find((candidate) => candidate === source.size) ?? DEFAULTS.size;
  const idMode = MODES.find((candidate) => candidate === source.idMode) ?? DEFAULTS.idMode;
  const opacity = typeof source.backgroundOpacity === 'number' && Number.isFinite(source.backgroundOpacity) ? Math.min(OPACITY_MAX, Math.max(OPACITY_MIN, Math.round(source.backgroundOpacity))) : DEFAULTS.backgroundOpacity;
  return {
    enabled: source.enabled === true,
    position, size, idMode,
    backgroundOpacity: opacity,
    dynamicWatermark: typeof source.dynamicWatermark === 'boolean' ? source.dynamicWatermark : DEFAULTS.dynamicWatermark,
    tray: source.tray === true,
  };
}

const VALID_FIELD: Record<keyof ChallengeOverlaySettings, (value: unknown) => boolean> = {
  enabled: (value) => typeof value === 'boolean',
  position: (value) => POSITIONS.includes(value as OverlayPosition),
  size: (value) => SIZES.includes(value as OverlaySize),
  backgroundOpacity: (value) => typeof value === 'number' && Number.isFinite(value),
  idMode: (value) => MODES.includes(value as OverlayIdMode),
  dynamicWatermark: (value) => typeof value === 'boolean',
  tray: (value) => typeof value === 'boolean',
};

/** A partial change from the interface applied to the current settings: unknown keys are ignored and an invalid value keeps what the person had (it never resets a field). */
export function applyOverlayChange(current: ChallengeOverlaySettings, change: unknown): ChallengeOverlaySettings {
  const patch = typeof change === 'object' && change !== null && !Array.isArray(change) ? change as Record<string, unknown> : {};
  const merged: Record<string, unknown> = { ...current };
  for (const key of Object.keys(VALID_FIELD) as Array<keyof ChallengeOverlaySettings>) if (key in patch && VALID_FIELD[key](patch[key])) merged[key] = patch[key];
  return normalizeOverlaySettings(merged);
}
