import type { ChallengeOverlaySettings } from '@ds1tr/contracts';
import { normalizeOverlaySettings } from './challengeOverlaySettings.js';
import { normalizeLanguageSetting, type LanguageSetting } from './language.js';

/** Application settings kept in userData/settings.json. */
export interface StoredSettings {
  /** The Dark Souls Remastered folder the person chose by hand and that passed the installation check; it wins over detection. */
  gamePath?: string;
  /** The language the person chose (Auto follows the operating system). Absent means Auto. Never part of a world. */
  language?: LanguageSetting;
  /** Local starting-character convenience; never used by RandomizerConfig, presets, or Seed Codes. Absent means off. */
  skillIssueMode?: boolean;
  /** The Challenge Overlay (docs/CHALLENGE_OVERLAY.md). Absent means the defaults (off). Never part of a world, a preset or a Seed Code. */
  challengeOverlay?: ChallengeOverlaySettings;
}

/**
 * Keys written by builds that had removed features: the "free cursor" convenience and the in-app update check (docs/DECISIONS.md). They are ignored when a file is read and are NOT a reason to
 * rewrite the file: an old settings.json that still carries them is left exactly as it is, and the keys disappear the next time the file is saved for another reason.
 */
const REMOVED_SETTING_KEYS: readonly string[] = ['freeCursorInMenus', 'freeCursorShortcut', 'updates'];

/**
 * The canonical form of a folder the person chose: absolute, normalized separators, no trailing separator. Anything else is not a
 * usable installation folder and is not remembered.
 */
export function normalizeGamePath(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!/^[A-Za-z]:[\\/]/u.test(trimmed) && !trimmed.startsWith('\\\\')) return null;
  const normalized = trimmed.replace(/\//gu, '\\').replace(/\\+$/u, '');
  return normalized.length > 3 ? normalized : null;
}

/**
 * Reads a settings file of any older version. Earlier builds stored a `fogDataRoot` folder the person had to pick; the
 * application now prepares that data itself, so the key is dropped (`changed` tells the caller to rewrite the file).
 * Unknown keys and malformed values are discarded; the result never carries a machine-specific tool path.
 */
export function migrateSettings(raw: unknown): { settings: StoredSettings; changed: boolean } {
  const source = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const settings: StoredSettings = {};
  if (typeof source.gamePath === 'string' && source.gamePath.trim() !== '') settings.gamePath = source.gamePath;
  const language = normalizeLanguageSetting(source.language);
  if (language && language !== 'auto') settings.language = language;
  if (typeof source.skillIssueMode === 'boolean') settings.skillIssueMode = source.skillIssueMode;
  if (typeof source.challengeOverlay === 'object' && source.challengeOverlay !== null && !Array.isArray(source.challengeOverlay)) settings.challengeOverlay = normalizeOverlaySettings(source.challengeOverlay);
  const keptKeys = Object.keys(settings);
  const present = Object.keys(source).filter((key) => !REMOVED_SETTING_KEYS.includes(key));
  const changed = present.length !== keptKeys.length || present.some((key) => !keptKeys.includes(key));
  return { settings, changed };
}
