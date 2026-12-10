import type { Rect } from './challengeOverlayGeometry.js';

/**
 * Following the Dark Souls Remastered window (docs/CHALLENGE_OVERLAY.md, "Following the game window"). The overlay controller depends only on this interface, so it is tested with a mock.
 *
 * A tracker is PASSIVE: it reads the state of the foreground window and of the game window it has identified (a light poll, see `windowsGameWindowTracker.ts`), and reports a state only when it
 * changes. It never starts a process, never injects into or reads the memory of the game, never changes the game window, never installs a hook, never sends a message to a window and never
 * needs administrator rights. A tracker that cannot work (the native binding is missing, a read keeps failing) says so through `onFailure` and stops; the application keeps working.
 */
export type GameWindowState =
  | { kind: 'absent' }
  | { kind: 'minimized' }
  | { kind: 'visible'; /** The client area, physical screen pixels. */ clientRect: Rect; foreground: boolean };

export interface GameWindowTracker {
  /** Starts reporting (only a CHANGED state is reported). `onFailure` is told once, with a short diagnostic code, when the tracker cannot work; it has then stopped. */
  start(listener: (state: GameWindowState) => void, onFailure?: (reason: string) => void): void;
  /** Releases every subscription and handle. Safe to call twice. */
  stop(): void;
}

export interface GameWindowTrackerFactory {
  /** Whether this build can follow the game window at all. */
  readonly available: boolean;
  create(): GameWindowTracker;
}

/** The tracker of a build or platform that cannot follow the game window (not Windows x64): the overlay cannot be switched on there. */
export const noGameWindowTracker: GameWindowTrackerFactory = {
  available: false,
  create: () => ({ start: () => undefined, stop: () => undefined }),
};
