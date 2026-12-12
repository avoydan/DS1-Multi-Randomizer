import type { ChallengeOverlaySettings, OverlayAnchor, OverlayIdMode, OverlayLayout } from '@ds1tr/contracts';

/**
 * The Challenge Overlay settings (docs/CHALLENGE_OVERLAY.md), kept in userData/settings.json with the other application settings. They are never part of a world, a preset, a Seed Code or the
 * settings registry. The electron build does not import runtime values from the shared contracts package, so the constants are repeated here; a test pins them to the contracts.
 */
export const ANCHORS: readonly OverlayAnchor[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
export const OFFSET_MIN = 0;
export const OFFSET_MAX = 100;
export const SCALE_MIN = 50;
export const SCALE_MAX = 200;
export const OPACITY_MIN = 20;
export const OPACITY_MAX = 100;
export const DEFAULTS: ChallengeOverlaySettings = { enabled: false, anchor: 'bottom-right', offsetX: 15, offsetY: 2, scale: 100, backgroundOpacity: 70, idMode: 'seed', layout: 'vertical', showRandomizers: true, tray: false };

const MODES: readonly OverlayIdMode[] = ['world', 'seed'];
const LAYOUTS: readonly OverlayLayout[] = ['horizontal', 'vertical', 'minimal'];
/** Identifier modes of earlier candidates under their current names, so a saved choice is kept: `compact` was the short ID, `full` the whole Seed Code, and `both` (removed) shows the Seed Fingerprint. */
const LEGACY_ID_MODES: Readonly<Record<string, OverlayIdMode>> = { compact: 'world', full: 'seed', both: 'world' };

/** The nine fixed positions of earlier builds (1.2.0 candidates) as an anchor and offsets, so a person who chose one keeps the place (an edge was 12 DIP from the border, about 1%). */
const LEGACY_POSITIONS: Readonly<Record<string, { anchor: OverlayAnchor; offsetX: number; offsetY: number }>> = {
  'top-left': { anchor: 'top-left', offsetX: 1, offsetY: 1 },
  'top-center': { anchor: 'top-left', offsetX: 50, offsetY: 1 },
  'top-right': { anchor: 'top-right', offsetX: 1, offsetY: 1 },
  'middle-left': { anchor: 'top-left', offsetX: 1, offsetY: 50 },
  center: { anchor: 'top-left', offsetX: 50, offsetY: 50 },
  'middle-right': { anchor: 'top-right', offsetX: 1, offsetY: 50 },
  'bottom-left': { anchor: 'bottom-left', offsetX: 1, offsetY: 1 },
  'bottom-center': { anchor: 'bottom-left', offsetX: 50, offsetY: 1 },
  'bottom-right': { anchor: 'bottom-right', offsetX: 1, offsetY: 1 },
};

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
/** An offset in percent: clamped to 0..100 and kept to one decimal (the step of the controls). */
export const normalizeOffset = (value: number): number => Math.round(Math.min(OFFSET_MAX, Math.max(OFFSET_MIN, value)) * 10) / 10;
/** A scale in percent: clamped to 50..200 and whole. */
export const normalizeScale = (value: number): number => Math.round(Math.min(SCALE_MAX, Math.max(SCALE_MIN, value)));

/** Any stored value as a valid setting: a missing or malformed field takes its default, a number is clamped, nothing throws. Settings stored by earlier candidates (`position`, `size`) are converted. */
export function normalizeOverlaySettings(raw: unknown): ChallengeOverlaySettings {
  const source = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const legacy = typeof source.position === 'string' ? LEGACY_POSITIONS[source.position] : undefined;
  const anchor = ANCHORS.find((candidate) => candidate === source.anchor) ?? legacy?.anchor ?? DEFAULTS.anchor;
  // An anchor stored with the new format brings its own offsets; offsets of a legacy position are used only together with the legacy anchor.
  const fromLegacy = legacy !== undefined && !ANCHORS.includes(source.anchor as OverlayAnchor);
  const offsetX = finite(source.offsetX) ? normalizeOffset(source.offsetX) : fromLegacy ? legacy.offsetX : DEFAULTS.offsetX;
  const offsetY = finite(source.offsetY) ? normalizeOffset(source.offsetY) : fromLegacy ? legacy.offsetY : DEFAULTS.offsetY;
  const scale = finite(source.scale) ? normalizeScale(source.scale) : finite(source.size) ? normalizeScale(source.size) : DEFAULTS.scale;
  const idMode = MODES.find((candidate) => candidate === source.idMode) ?? (typeof source.idMode === 'string' ? LEGACY_ID_MODES[source.idMode] : undefined) ?? DEFAULTS.idMode;
  const layout = LAYOUTS.find((candidate) => candidate === source.layout) ?? DEFAULTS.layout;
  const opacity = finite(source.backgroundOpacity) ? Math.min(OPACITY_MAX, Math.max(OPACITY_MIN, Math.round(source.backgroundOpacity))) : DEFAULTS.backgroundOpacity;
  return {
    enabled: source.enabled === true,
    anchor, offsetX, offsetY, scale, idMode, layout,
    // On unless the person switched it off: a missing value (a file from before the tags) is the default.
    showRandomizers: source.showRandomizers !== false,
    backgroundOpacity: opacity,
    tray: source.tray === true,
  };
}

const VALID_FIELD: Record<keyof ChallengeOverlaySettings, (value: unknown) => boolean> = {
  enabled: (value) => typeof value === 'boolean',
  anchor: (value) => ANCHORS.includes(value as OverlayAnchor),
  offsetX: finite,
  offsetY: finite,
  scale: finite,
  backgroundOpacity: finite,
  idMode: (value) => MODES.includes(value as OverlayIdMode),
  layout: (value) => LAYOUTS.includes(value as OverlayLayout),
  showRandomizers: (value) => typeof value === 'boolean',
  tray: (value) => typeof value === 'boolean',
};

/** A partial change from the interface applied to the current settings: unknown keys are ignored and an invalid value keeps what the person had (it never resets a field). */
export function applyOverlayChange(current: ChallengeOverlaySettings, change: unknown): ChallengeOverlaySettings {
  const patch = typeof change === 'object' && change !== null && !Array.isArray(change) ? change as Record<string, unknown> : {};
  const merged: Record<string, unknown> = { ...current };
  for (const key of Object.keys(VALID_FIELD) as Array<keyof ChallengeOverlaySettings>) if (key in patch && VALID_FIELD[key](patch[key])) merged[key] = patch[key];
  return normalizeOverlaySettings(merged);
}
