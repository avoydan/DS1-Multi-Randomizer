import type { Rect } from './challengeOverlayGeometry.js';

/**
 * Following the Dark Souls Remastered window (docs/CHALLENGE_OVERLAY.md, "Window tracking"). The overlay controller depends only on this interface, so it can be tested with a mock and the
 * real implementation can be added (or refused) without touching it.
 *
 * A tracker is passive and event-driven: it reports the state of the game window when it changes (the game starts or ends, the window moves, resizes, changes monitor or DPI, is minimized or
 * restored, gains or loses the foreground) and does nothing in between. It never starts a process, never injects into or reads the game, never changes the game window, never installs a
 * global keyboard or mouse hook and never needs administrator rights.
 */
export type GameWindowState =
  | { kind: 'absent' }
  | { kind: 'minimized' }
  | { kind: 'visible'; /** The client area, physical screen pixels. */ clientRect: Rect; foreground: boolean };

export interface GameWindowTracker {
  /** Starts reporting; the first state is reported at once. */
  start(listener: (state: GameWindowState) => void): void;
  /** Releases every subscription and handle. Safe to call twice. */
  stop(): void;
}

export interface GameWindowTrackerFactory {
  /** Whether this build can follow the game window at all. */
  readonly available: boolean;
  create(): GameWindowTracker;
}

/**
 * The tracker of this build: none. Electron has no API for another process's window, and following it needs native Windows calls (a user32 binding), which is not part of the application
 * yet (docs/CHALLENGE_OVERLAY.md lists the options and the decision that is needed). Until then the overlay cannot appear over the game; the settings and the preview work.
 */
export const noGameWindowTracker: GameWindowTrackerFactory = {
  available: false,
  create: () => ({ start: () => undefined, stop: () => undefined }),
};
