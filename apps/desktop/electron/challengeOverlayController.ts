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
 *  - The applied world is fetched when the card is about to appear, after an application event (`worldChanged`: Apply, Restore, a reveal) and once a minute while the card is visible (this is
 *    also what rotates the watermark). An answer older than the TTL is shown as "unavailable", never as a stale status. No polling when nothing is visible.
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
}

export const REFRESH_INTERVAL_MS = 60 * 1000;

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
  /** What the window shows now: a move or a resize of the game window must not repeat the same drawing. */
  #drawn: string | null = null;

  constructor(deps: OverlayDeps) { this.#deps = deps; }

  /** What exists right now (tests and diagnostics). */
  get resources(): { tracker: boolean; window: boolean; timer: boolean } { return { tracker: this.#tracker !== null, window: this.#window !== null, timer: this.#timer !== null }; }

  configure(settings: ChallengeOverlaySettings): void { this.#settings = settings; this.#reconcile(); void this.#update(false); }

  /** The backend is ready and the main window is shown (true), or the application is closing (false). */
  setReady(ready: boolean): void { this.#ready = ready; this.#reconcile(); }

  /** Something changed in the application that can change the card: Apply, Restore, a reveal. */
  worldChanged(): void { if (this.#tracker) void this.#update(true); }

  dispose(): void { this.#settings = null; this.#ready = false; this.#reconcile(); }

  #wanted(): boolean { return Boolean(this.#settings?.enabled) && this.#ready && this.#deps.tracker.available; }

  #reconcile(): void {
    if (!this.#wanted()) { this.#teardown(); return; }
    if (this.#tracker) return;
    const tracker = this.#deps.tracker.create();
    this.#tracker = tracker;
    this.#game = { kind: 'absent' };
    const generation = this.#generation;
    tracker.start((state) => { if (generation === this.#generation) { this.#game = state; void this.#update(false); } });
  }

  #teardown(): void {
    this.#generation += 1;
    const tracker = this.#tracker;
    this.#tracker = null;
    try { tracker?.stop(); } catch (error) { this.#deps.log(`overlay: the window tracker did not stop cleanly: ${String(error)}`); }
    this.#stopTimer();
    this.#destroyWindow();
    this.#world = null;
    this.#game = { kind: 'absent' };
  }

  #stopTimer(): void { if (this.#timer !== null) { this.#deps.clearInterval(this.#timer); this.#timer = null; } }
  #destroyWindow(): void { const window = this.#window; this.#window = null; this.#drawn = null; try { window?.destroy(); } catch { /* already gone */ } }

  async #load(): Promise<void> {
    if (this.#loading) return this.#loading;
    const generation = this.#generation;
    this.#loading = (async () => {
      let result: AppliedWorldResult;
      try { result = await this.#deps.fetchWorld(); } catch { result = { ok: false, reason: 'error' }; }
      if (generation === this.#generation) this.#world = { result, fetchedAt: this.#deps.now() };
    })().finally(() => { this.#loading = null; });
    return this.#loading;
  }

  /** Brings the window in line with the game window. `refresh`: ask the backend again first. */
  async #update(refresh: boolean): Promise<void> {
    const settings = this.#settings;
    if (!this.#tracker || !settings) return;
    const generation = this.#generation;
    const game = this.#game;
    if (game.kind === 'absent') { this.#stopTimer(); this.#destroyWindow(); return; }
    if (game.kind === 'minimized' || !game.foreground) { this.#stopTimer(); this.#window?.hide(); return; }

    const needsWorld = refresh || !this.#window || this.#world === null;
    if (needsWorld) { await this.#load(); if (generation !== this.#generation) return; }
    // The game window may have changed while the answer was awaited: use the latest state.
    const latest = this.#game;
    if (latest.kind !== 'visible' || !latest.foreground) { this.#stopTimer(); this.#window?.hide(); return; }
    this.#present(settings, latest.clientRect);
  }

  #present(settings: ChallengeOverlaySettings, clientRect: Rect): void {
    const now = this.#deps.now();
    const view = this.#world ? buildOverlayView({ settings, world: this.#world.result, fetchedAt: this.#world.fetchedAt, now, appVersion: this.#deps.appVersion }) : null;
    if (!view) { this.#stopTimer(); this.#destroyWindow(); return; }
    const placement = computeOverlayPlacement({ clientRect, position: settings.position, sizePercent: settings.size, scaleFactor: this.#deps.scaleFactorAt(clientRect), card: view.world?.idKind === 'full' ? 'full' : 'compact' });
    if (!placement.visible) { this.#window?.hide(); return; }
    if (!this.#window) { this.#window = this.#deps.createWindow(); this.#drawn = null; }
    this.#window.setPhysicalBounds(placement.rect);
    const drawing = { ...view, scale: placement.scale };
    const key = JSON.stringify(drawing);
    if (key !== this.#drawn) { this.#window.render(drawing); this.#drawn = key; }
    this.#window.showInactive();
    if (this.#timer === null) this.#timer = this.#deps.setInterval(() => { void this.#update(true); }, REFRESH_INTERVAL_MS);
  }
}
