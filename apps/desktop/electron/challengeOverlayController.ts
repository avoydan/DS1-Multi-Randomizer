import type { AppliedWorldResult, ChallengeOverlaySettings, ChallengeOverlayView } from '@ds1tr/contracts';
import { buildOverlayView } from './challengeOverlayModel.js';
import { computeOverlayPlacement, type Rect } from './challengeOverlayGeometry.js';
import type { GameWindowState, GameWindowTracker, GameWindowTrackerFactory } from './gameWindowTracker.js';

/**
 * The lifecycle of the Challenge Overlay (docs/CHALLENGE_OVERLAY.md). Everything that touches Electron or Windows is injected, so the rules below are tested without a window, a game or a clock.
 *
 *  - Off (or the application not ready, or no way to follow the game window): there is NO overlay window, NO window tracker and NO timer. Switching off releases all three.
 *  - The overlay window is created only after the backend is ready and the main window is shown (`setReady(true)`), only while the setting is on, and only when the tracker reports a game window
 *    that is visible and in the foreground. It is destroyed when the game window disappears, hidden while the game is minimized or in the background.
 *  - The applied world is fetched when the card is about to appear (again when it returns after more than `SHOW_REFRESH_MS`), AT ONCE after an application event (`worldChanged`: Apply,
 *    Restore, a reveal) whether the card is visible or not, and once a minute while the card is visible (the status is never trusted for longer than the TTL). From the moment of such an event the card shows
 *    no status until the new answer is in, an answer that was asked for before the event is discarded, a failed answer is "unavailable", and an answer older than the TTL is "unavailable" too:
 *    a status that may have changed is never shown. No polling when nothing is visible.
 *  - A tracker that cannot work (the native binding is missing, reads keep failing) reports a failure: the overlay is torn down, the reason is kept for the interface and the log, and the next
 *    `configure` tries again. Nothing else in the application is affected.
 *  - It starts no process and takes no focus or input: that is the job of the injected window (focusable false, click-through) and of the tracker (passive).
 */
export interface OverlayWindow {
  /** Moves and sizes the window; the rectangle is in physical screen pixels. */
  setPhysicalBounds(rect: Rect): void;
  /** Draws the card; `view.scale` is the zoom to apply. */
  render(view: ChallengeOverlayView): void;
  /** Shows without taking the focus. */
  showInactive(): void;
  hide(): void;
  destroy(): void;
  /** The interface language changed: the card is localized again without being recreated. */
  setLanguage(language: string): void;
}

export interface OverlayTimers {
  setInterval(callback: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

export interface OverlayDeps extends OverlayTimers {
  tracker: GameWindowTrackerFactory;
  createWindow(): OverlayWindow;
  /** The applied world from the backend; a rejection counts as an error answer. */
  fetchWorld(): Promise<AppliedWorldResult>;
  /** The DPI scale factor of the monitor that holds this physical rectangle. */
  scaleFactorAt(rect: Rect): number;
  now(): number;
  appVersion: string;
  log(message: string): void;
  /** The tracker failed (a short code) or works again (null). */
  onTrackerFailure?(reason: string | null): void;
}

export const REFRESH_INTERVAL_MS = 60 * 1000;
/** A card that comes back after being hidden asks for the world again when the last answer is older than this. */
export const SHOW_REFRESH_MS = 10 * 1000;

export class ChallengeOverlayController {
  readonly #deps: OverlayDeps;
  #settings: ChallengeOverlaySettings | null = null;
  #ready = false;
  #tracker: GameWindowTracker | null = null;
  #game: GameWindowState = { kind: 'absent' };
  #window: OverlayWindow | null = null;
  #timer: unknown = null;
  #world: { result: AppliedWorldResult; fetchedAt: number } | null = null;
  /** Bumped at every teardown: an answer that arrives for an earlier life is ignored. */
  #generation = 0;
  #loading: Promise<void> | null = null;
  /** Bumped when the applied world may have changed: an answer that was asked for before is discarded. */
  #version = 0;
  #failure: string | null = null;
  #shown = false;
  #bounds: string | null = null;
  #language: string | null = null;
  /** What the window shows now: a move or a resize of the game window must not repeat the same drawing. */
  #drawn: string | null = null;

  constructor(deps: OverlayDeps) { this.#deps = deps; }

  /** What exists right now (tests and diagnostics). */
  /** Why the tracker is not working, or null. */
  get failure(): string | null { return this.#failure; }

  get resources(): { tracker: boolean; window: boolean; timer: boolean } { return { tracker: this.#tracker !== null, window: this.#window !== null, timer: this.#timer !== null }; }

  configure(settings: ChallengeOverlaySettings): void { this.#settings = settings; this.#reconcile(); void this.#update(false); }

  /** The backend is ready and the main window is shown (true), or the application is closing (false). */
  setReady(ready: boolean): void { this.#ready = ready; this.#reconcile(); }

  /** Something changed in the application that can change the card: Apply, Restore, a reveal. */
  worldChanged(): void {
    if (!this.#tracker) return;
    const generation = this.#generation;
    this.#version += 1;
    this.#world = null;
    this.#hideWindow();
    void this.#load().then(() => { if (generation === this.#generation) return this.#update(false); return undefined; });
  }

  /** The interface language changed. */
  languageChanged(language: string): void { this.#language = language; this.#window?.setLanguage(language); }

  dispose(): void { this.#settings = null; this.#ready = false; this.#reconcile(); }

  #wanted(): boolean { return Boolean(this.#settings?.enabled) && this.#ready && this.#deps.tracker.available; }

  #reconcile(): void {
    if (!this.#wanted()) { this.#teardown(); this.#setFailure(null); return; }
    if (this.#tracker) return;
    this.#setFailure(null);
    const generation = this.#generation;
    let tracker: GameWindowTracker;
    try { tracker = this.#deps.tracker.create(); } catch (error) { this.#trackerFailed(generation, `create-failed:${error instanceof Error ? error.name : 'error'}`); return; }
    this.#tracker = tracker;
    this.#game = { kind: 'absent' };
    try {
      tracker.start(
        (state) => { if (generation === this.#generation) { this.#game = state; void this.#update(false); } },
        (reason) => { this.#trackerFailed(generation, reason); },
      );
    } catch (error) { this.#trackerFailed(generation, `start-failed:${error instanceof Error ? error.name : 'error'}`); }
  }

  #setFailure(reason: string | null): void {
    if (this.#failure === reason) return;
    this.#failure = reason;
    try { this.#deps.onTrackerFailure?.(reason); } catch { /* the interface is told on a best-effort basis */ }
  }

  #trackerFailed(generation: number, reason: string): void {
    if (generation !== this.#generation) return;
    this.#deps.log(`overlay: the window tracker failed (${reason}); the overlay is off until it is switched on again`);
    this.#teardown();
    this.#setFailure(reason);
  }

  #teardown(): void {
    this.#generation += 1;
    const tracker = this.#tracker;
    this.#tracker = null;
    try { tracker?.stop(); } catch (error) { this.#deps.log(`overlay: the window tracker did not stop cleanly: ${String(error)}`); }
    this.#stopTimer();
    this.#destroyWindow();
    this.#world = null;
    this.#version += 1;
    this.#game = { kind: 'absent' };
  }

  #stopTimer(): void { if (this.#timer !== null) { this.#deps.clearInterval(this.#timer); this.#timer = null; } }
  #destroyWindow(): void { const window = this.#window; this.#window = null; this.#drawn = null; this.#bounds = null; this.#shown = false; try { window?.destroy(); } catch { /* already gone */ } }
  #hideWindow(): void { if (this.#shown) { try { this.#window?.hide(); } catch { /* already gone */ } } this.#shown = false; }

  /** Asks for the applied world until an answer for the CURRENT version is in (an answer asked for before a change is discarded). */
  async #load(): Promise<void> {
    const generation = this.#generation;
    while (generation === this.#generation) {
      const version = this.#version;
      if (!this.#loading) {
        this.#loading = (async () => {
          let result: AppliedWorldResult;
          try { result = await this.#deps.fetchWorld(); } catch { result = { ok: false, reason: 'error' }; }
          if (generation === this.#generation && version === this.#version) this.#world = { result, fetchedAt: this.#deps.now() };
        })().finally(() => { this.#loading = null; });
      }
      await this.#loading;
      if (version === this.#version) return;
    }
  }

  /** Brings the window in line with the game window. `refresh`: ask the backend again first. */
  async #update(refresh: boolean): Promise<void> {
    const settings = this.#settings;
    if (!this.#tracker || !settings) return;
    const generation = this.#generation;
    const game = this.#game;
    if (game.kind === 'absent') { this.#stopTimer(); this.#destroyWindow(); return; }
    if (game.kind === 'minimized' || !game.foreground) { this.#stopTimer(); this.#hideWindow(); return; }

    const needsWorld = refresh || !this.#window || this.#world === null || (!this.#shown && this.#deps.now() - this.#world.fetchedAt > SHOW_REFRESH_MS);
    if (needsWorld) { await this.#load(); if (generation !== this.#generation) return; }
    // The game window may have changed while the answer was awaited: use the latest state.
    const latest = this.#game;
    if (latest.kind !== 'visible' || !latest.foreground) { this.#stopTimer(); this.#hideWindow(); return; }
    this.#present(settings, latest.clientRect);
  }

  #present(settings: ChallengeOverlaySettings, clientRect: Rect): void {
    const now = this.#deps.now();
    const view = this.#world ? buildOverlayView({ settings, world: this.#world.result, fetchedAt: this.#world.fetchedAt, now, appVersion: this.#deps.appVersion }) : null;
    // No answer yet (an event just changed the world): nothing is drawn, the window waits hidden. Nothing applied: no window at all.
    if (!view) { this.#stopTimer(); if (this.#world === null) this.#hideWindow(); else this.#destroyWindow(); return; }
    const placement = computeOverlayPlacement({
      clientRect, anchor: settings.anchor, offsetX: settings.offsetX, offsetY: settings.offsetY, scalePercent: settings.scale,
      scaleFactor: this.#deps.scaleFactorAt(clientRect), card: view.world?.idKind === 'full' ? 'full' : 'compact',
    });
    if (!placement.visible) { this.#hideWindow(); return; }
    if (!this.#window) {
      this.#window = this.#deps.createWindow(); this.#drawn = null; this.#bounds = null; this.#shown = false;
      if (this.#language) this.#window.setLanguage(this.#language);
    }
    // The window is moved only when the rectangle really changed.
    const bounds = `${placement.rect.x},${placement.rect.y},${placement.rect.width},${placement.rect.height}`;
    if (bounds !== this.#bounds) { this.#window.setPhysicalBounds(placement.rect); this.#bounds = bounds; }
    const drawing = { ...view, scale: placement.scale };
    const key = JSON.stringify(drawing);
    if (key !== this.#drawn) { this.#window.render(drawing); this.#drawn = key; }
    this.#window.showInactive();
    this.#shown = true;
    if (this.#timer === null) this.#timer = this.#deps.setInterval(() => { void this.#update(true); }, REFRESH_INTERVAL_MS);
  }
}
