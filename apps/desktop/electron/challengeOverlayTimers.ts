import type { OverlayTimers } from './challengeOverlayController.js';
import type { TrackerTimers } from './windowsGameWindowTracker.js';

/**
 * The real timer of the Challenge Overlay, kept out of main.ts on purpose (the application has no periodic timer of its own, electron/updateCheckerRemoved.test.mjs). The controller starts it only
 * while the card is visible (one tick a minute to look at the applied world again) and clears it at once when the card is hidden, the overlay is switched off or the application quits.
 */
export const realOverlayTimers: OverlayTimers = {
  setInterval: (callback, ms) => setInterval(callback, ms),
  clearInterval: (handle) => clearInterval(handle as ReturnType<typeof setInterval>),
};

/** The timer of the game window tracker: one pending timeout at a time (the next read is scheduled when the previous one has finished), cleared when the tracker stops. */
export const realTrackerTimers: TrackerTimers = {
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};
