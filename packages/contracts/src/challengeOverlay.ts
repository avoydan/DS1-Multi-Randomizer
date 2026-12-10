import type { SpoilerStatus } from './spoilerIntegrity.js';

/**
 * Challenge Overlay (docs/CHALLENGE_OVERLAY.md): a small, click-through card above the Dark Souls Remastered window that shows the APPLIED world and its Spoiler Integrity status.
 * These are the shared types; the settings are application settings (never part of a world, a Seed Code or the settings registry).
 */
export const OVERLAY_POSITIONS = ['top-left', 'top-center', 'top-right', 'middle-left', 'center', 'middle-right', 'bottom-left', 'bottom-center', 'bottom-right'] as const;
export type OverlayPosition = (typeof OVERLAY_POSITIONS)[number];
export const OVERLAY_SIZES = [75, 100, 125, 150] as const;
export type OverlaySize = (typeof OVERLAY_SIZES)[number];
export type OverlayIdMode = 'compact' | 'full';
export const OVERLAY_OPACITY_MIN = 20;
export const OVERLAY_OPACITY_MAX = 100;

export interface ChallengeOverlaySettings {
  /** Default OFF: with it off there is no overlay window, no window tracking and no timer. */
  enabled: boolean;
  position: OverlayPosition;
  /** Percent of the base card size. */
  size: OverlaySize;
  /** Background opacity in percent. */
  backgroundOpacity: number;
  /** A short World ID or the full Seed Code. */
  idMode: OverlayIdMode;
  dynamicWatermark: boolean;
  /** Keep the application in the system tray when its window is closed (only while the overlay is on). */
  tray: boolean;
}

export const DEFAULT_CHALLENGE_OVERLAY_SETTINGS: ChallengeOverlaySettings = {
  enabled: false, position: 'top-right', size: 100, backgroundOpacity: 85, idMode: 'compact', dynamicWatermark: true, tray: false,
};

/** The world whose package is applied to the game right now, with the status the Spoiler Integrity ledger holds for it. */
export interface AppliedWorldSummary {
  seedCode: string;
  masterSeed: string;
  profile: string;
  status: SpoilerStatus;
  /** ISO 8601 UTC, only for SPOILED. */
  firstViewedAt: string | null;
  appVersion: string | null;
}

/** Why there is no applied world to show. `unreliable`: the application cannot tell reliably which world is applied (an unfinished or foreign change, a record that does not match). */
export type AppliedWorldUnavailable = 'none' | 'not-active' | 'unreliable' | 'error';
export type AppliedWorldResult = { ok: true; world: AppliedWorldSummary } | { ok: false; reason: AppliedWorldUnavailable };

/** A small geometric pattern, a pure function of public values (docs/CHALLENGE_OVERLAY.md). A visual hindrance for a static fake, not a proof. */
export interface WatermarkSpec {
  /** The side of the square the cells are drawn in. */
  size: number;
  cells: Array<{ x: number; y: number; radius: number; opacity: number }>;
  /** A short, public token of the inputs (Seed Code, status, version, time bucket). */
  token: string;
}

export interface ChallengeOverlayView {
  /** `world`: an applied world is shown; `unavailable`: the card says so (never a stale status). */
  kind: 'world' | 'unavailable';
  reason: AppliedWorldUnavailable | 'stale' | null;
  world: {
    title: string;
    masterSeed: string;
    id: string;
    idKind: OverlayIdMode;
    profile: string;
    status: SpoilerStatus;
    firstViewedAt: string | null;
  } | null;
  watermark: WatermarkSpec | null;
  /** 0..1 */
  backgroundOpacity: number;
  /** 0.75..1.5 */
  scale: number;
}

/** Whether the overlay can follow the game window right now (the window tracker, docs/CHALLENGE_OVERLAY.md). */
export interface ChallengeOverlayCapabilities {
  tracking: boolean;
  /** `unsupported-platform`: not Windows x64. `native-tracker-failed`: the native binding could not be loaded or kept failing (see `detail`). */
  reason: 'unsupported-platform' | 'native-tracker-failed' | null;
  /** The short diagnostic code the log has too (for `native-tracker-failed`). */
  detail: string | null;
}
