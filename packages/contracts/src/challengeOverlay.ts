import type { SpoilerStatus } from './spoilerIntegrity.js';

/**
 * Challenge Overlay (docs/CHALLENGE_OVERLAY.md): a small, click-through card above the Dark Souls Remastered window that shows the APPLIED world and its Spoiler Integrity status.
 * These are the shared types; the settings are application settings (never part of a world, a Seed Code or the settings registry).
 */
/** The corner of the game's client area the card is anchored to; the offsets are measured from it towards the inside of the game area. */
export const OVERLAY_ANCHORS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;
export type OverlayAnchor = (typeof OVERLAY_ANCHORS)[number];
/** Offsets in percent of the room the card has left (0 = at the chosen edge, 100 = at the opposite edge). */
export const OVERLAY_OFFSET_MIN = 0;
export const OVERLAY_OFFSET_MAX = 100;
export const OVERLAY_OFFSET_STEP = 0.1;
/** Scale of the whole card in percent. */
export const OVERLAY_SCALE_MIN = 50;
export const OVERLAY_SCALE_MAX = 200;
export const OVERLAY_SCALE_STEP = 5;
/** Which identifier the card shows: `world` is the Seed Fingerprint (the short `W-XXXX-XXXX`), `seed` the Full Seed Code. */
export const OVERLAY_ID_MODES = ['world', 'seed'] as const;
export type OverlayIdMode = (typeof OVERLAY_ID_MODES)[number];
/** The randomizers of a world the card can tag, in the order the card shows them. */
export const OVERLAY_TAGS = ['items', 'enemies', 'bosses', 'fog'] as const;
export type OverlayTag = (typeof OVERLAY_TAGS)[number];
/** The layout of the card: a wide compact one, a narrow compact one (the default) and one without a background panel. All three show the same facts. */
export const OVERLAY_LAYOUTS = ['horizontal', 'vertical', 'minimal'] as const;
export type OverlayLayout = (typeof OVERLAY_LAYOUTS)[number];
export const OVERLAY_OPACITY_MIN = 20;
export const OVERLAY_OPACITY_MAX = 100;

export interface ChallengeOverlaySettings {
  /** Default OFF: with it off there is no overlay window, no window tracking and no timer. */
  enabled: boolean;
  anchor: OverlayAnchor;
  /** Horizontal offset from the anchor's side, in percent (0 to 100, step 0.1). */
  offsetX: number;
  /** Vertical offset from the anchor's side, in percent (0 to 100, step 0.1). */
  offsetY: number;
  /** Scale of the whole card in percent (50 to 200). */
  scale: number;
  /** Background opacity in percent (the minimal layout has no background). */
  backgroundOpacity: number;
  /** Which identifier the card shows. */
  idMode: OverlayIdMode;
  layout: OverlayLayout;
  /** Show a small tag for each randomizer that is active in the applied world (never the settings being edited). */
  showRandomizers: boolean;
  /** Keep the application in the system tray when its window is closed. An application setting; it is shown with the other application settings, not with the overlay. */
  tray: boolean;
}

export const DEFAULT_CHALLENGE_OVERLAY_SETTINGS: ChallengeOverlaySettings = {
  enabled: false, anchor: 'bottom-right', offsetX: 2, offsetY: 15, scale: 100, backgroundOpacity: 70, idMode: 'seed', layout: 'vertical', showRandomizers: true, tray: false,
};

/** The world whose package is applied to the game right now, with the status the Spoiler Integrity ledger holds for it. */
export interface AppliedWorldSummary {
  seedCode: string;
  masterSeed: string;
  profile: string;
  status: SpoilerStatus;
  /** ISO 8601 UTC, only for SPOILED. */
  firstViewedAt: string | null;
  /**
   * When the world was generated (ISO 8601 UTC): the creation time of its run-history record, which Apply and Restore never change. `null` (or absent) when the record has no
   * reliable time: the card then says there is no data and never invents a date.
   */
  generatedAt?: string | null;
  appVersion: string | null;
  /** Which randomizers the applied world was generated with (from the settings recorded with that world, not from the settings being edited). Absent when the record has no settings. */
  activeRandomizers?: Record<OverlayTag, boolean>;
}

/** Why there is no applied world to show. `unreliable`: the application cannot tell reliably which world is applied (an unfinished or foreign change, a record that does not match). */
export type AppliedWorldUnavailable = 'none' | 'not-active' | 'unreliable' | 'error';
export type AppliedWorldResult = { ok: true; world: AppliedWorldSummary } | { ok: false; reason: AppliedWorldUnavailable };

export interface ChallengeOverlayView {
  /** `world`: an applied world is shown; `unavailable`: the card says so (never a stale status). */
  kind: 'world' | 'unavailable';
  reason: AppliedWorldUnavailable | 'stale' | null;
  /** The version of the application that draws the card. */
  appVersion: string;
  layout: OverlayLayout;
  /** The card at 100% scale in device-independent pixels, as the main process computed it for this content (the window and the preview are sized from it, so nothing is clipped). */
  size: { width: number; height: number };
  world: {
    status: SpoilerStatus;
    /** What the card shows: the Seed Fingerprint or the Full Seed Code. */
    id: { kind: 'world' | 'seed'; value: string };
    /** The randomizers active in the applied world, in the fixed order items, enemies, bosses, fog; empty when the tags are switched off or unknown. */
    tags: OverlayTag[];
    /** When the world was generated, as `YYYY-MM-DD HH:mm` in the local time zone, or `null` when no reliable time is known (the card says so). The same in every layout. */
    generated: string | null;
  } | null;
  /** 0..1 */
  backgroundOpacity: number;
  /** 0.5..2 */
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

/** The proportions the settings preview can show. The sample game area is drawn at 100% DPI with this size, so the card has its real size relative to it. */
export const OVERLAY_PREVIEW_RATIOS = ['16:9', '16:10', '21:9'] as const;
export type OverlayPreviewRatio = (typeof OVERLAY_PREVIEW_RATIOS)[number];

/** What the settings page asks for: the settings to preview (the saved ones when omitted), the proportions and the status to show. Nothing here starts a tracker or a window. */
export interface OverlayPreviewRequest {
  settings?: Partial<ChallengeOverlaySettings>;
  ratio?: OverlayPreviewRatio;
  status?: SpoilerStatus;
}

/** The preview: the card as the overlay would draw it and where the same placement code puts it inside a sample game area (`area`, in pixels). */
export interface OverlayPreviewResult {
  view: ChallengeOverlayView;
  area: { width: number; height: number };
  placement: { visible: true; x: number; y: number; width: number; height: number; scale: number } | { visible: false; reason: 'no-client-area' | 'too-small' };
}
