import type { Rect } from './challengeOverlayGeometry.js';
import type { GameWindowState, GameWindowTracker, GameWindowTrackerFactory } from './gameWindowTracker.js';
import { Win32Error, type Win32Api } from './win32Api.js';
import { describeLoadError } from './win32Loader.js';

/**
 * The game window tracker for Windows (docs/CHALLENGE_OVERLAY.md, "Following the game window"): a light, passive poll of the foreground window. Owner decision 2026-12-11: polling replaces the
 * event-driven design (no SetWinEventHook, no native callbacks); the rates are provisional until they are measured.
 *
 *  - Searching (no game window known): one read of the foreground window per `POLL_IDLE_MS`. Only when it belongs to a process the application has not just rejected is the process image asked
 *    for, and the answer must be `DarkSoulsRemastered.exe` (inside the configured game folder when that is known). The title of a window is never used.
 *  - Bound (the game window is known): per `POLL_ACTIVE_MS` while it is in the foreground, per `POLL_IDLE_MS` otherwise, it reads whether the window still exists and still belongs to the same
 *    process (a reused window handle or process id is therefore noticed at once), whether it is minimized or hidden, its client area and whether it is in the foreground. The image path is not
 *    asked again every tick: only when the window returns to the foreground and at most every `IDENTITY_RECHECK_MS` while it stays there.
 *  - Reads never overlap (the next one is scheduled when the previous has finished), a state is reported only when it differs from the last one, and any failed read hides the overlay (`absent`
 *    and the identity is forgotten). `MAX_CONSECUTIVE_ERRORS` failures in a row stop the tracker and report a failure.
 *  - Nothing is read from the memory of the game, no process is enumerated or started, no handle outlives the call that opened it (see win32Api.ts).
 */
export const GAME_EXECUTABLE = 'DarkSoulsRemastered.exe';
export const POLL_ACTIVE_MS = 200;
export const POLL_IDLE_MS = 500;
export const IDENTITY_RECHECK_MS = 30_000;
export const REJECT_CACHE_MS = 10_000;
export const MAX_CONSECUTIVE_ERRORS = 5;

export interface TrackerTimers {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface WindowsTrackerDeps {
  /** Loads the native binding. Called when the tracker starts, never before. */
  loadApi(): Win32Api;
  timers: TrackerTimers;
  now(): number;
  /** The full path of the game executable in the configured game folder, or null when no folder is known. */
  expectedExecutable(): string | null;
  log(message: string): void;
}

/** A path as compared here: case-insensitive, one kind of separator, no trailing separator, no `\\?\` prefix. */
export function comparablePath(value: string): string {
  return value.replace(/^\\\\\?\\/u, '').replace(/\//gu, '\\').replace(/\\+$/u, '').toLowerCase();
}

/** Whether a process image is the game: the executable name, and the configured installation when one is known. */
export function isGameImage(imagePath: string, expected: string | null): boolean {
  const image = comparablePath(imagePath);
  if (image.split('\\').at(-1) !== GAME_EXECUTABLE.toLowerCase()) return false;
  return expected === null || comparablePath(expected) === image;
}

interface Identity { hwnd: number; pid: number; verifiedAt: number; wasForeground: boolean }

class PollingGameWindowTracker implements GameWindowTracker {
  readonly #deps: WindowsTrackerDeps;
  #api: Win32Api | null = null;
  #listener: ((state: GameWindowState) => void) | null = null;
  #onFailure: ((reason: string) => void) | undefined;
  #timer: unknown = null;
  #running = false;
  #stopped = true;
  #errors = 0;
  #identity: Identity | null = null;
  #rejected: { hwnd: number; pid: number; at: number } | null = null;
  #last = JSON.stringify({ kind: 'absent' });

  constructor(deps: WindowsTrackerDeps) { this.#deps = deps; }

  start(listener: (state: GameWindowState) => void, onFailure?: (reason: string) => void): void {
    if (!this.#stopped) return;
    this.#listener = listener;
    this.#onFailure = onFailure;
    try { this.#api = this.#deps.loadApi(); } catch (error) {
      this.#fail(describeLoadError(error));
      return;
    }
    this.#stopped = false;
    this.#tick();
  }

  stop(): void {
    this.#stopped = true;
    if (this.#timer !== null) { this.#deps.timers.clearTimeout(this.#timer); this.#timer = null; }
    this.#identity = null;
    this.#rejected = null;
    this.#listener = null;
    this.#onFailure = undefined;
    const api = this.#api;
    this.#api = null;
    try { api?.dispose(); } catch { /* nothing more to release */ }
  }

  #fail(reason: string): void {
    const report = this.#onFailure;
    this.stop();
    this.#deps.log(`overlay tracker: ${reason}`);
    try { report?.(reason); } catch { /* the reporter must not break the tracker */ }
  }

  #emit(state: GameWindowState): void {
    const key = JSON.stringify(state);
    if (key === this.#last) return;
    this.#last = key;
    this.#listener?.(state);
  }

  #tick(): void {
    if (this.#stopped || this.#running) return;
    this.#running = true;
    let delay = POLL_IDLE_MS;
    try {
      const state = this.#read();
      this.#errors = 0;
      this.#emit(state);
      if (state.kind === 'visible' && state.foreground) delay = POLL_ACTIVE_MS;
    } catch (error) {
      this.#errors += 1;
      this.#identity = null;
      this.#emit({ kind: 'absent' });
      if (this.#errors >= MAX_CONSECUTIVE_ERRORS) {
        this.#running = false;
        this.#fail(`read-failed:${error instanceof Win32Error ? error.code : 'unexpected-error'}`);
        return;
      }
    }
    this.#running = false;
    if (!this.#stopped) this.#timer = this.#deps.timers.setTimeout(() => { this.#timer = null; this.#tick(); }, delay);
  }

  #imageIsGame(pid: number): boolean {
    const api = this.#api;
    if (!api) return false;
    const image = api.processImagePath(pid);
    return image !== null && isGameImage(image, this.#deps.expectedExecutable());
  }

  #read(): GameWindowState {
    const api = this.#api;
    if (!api) return { kind: 'absent' };
    const now = this.#deps.now();
    if (this.#identity === null) {
      const hwnd = api.foregroundWindow();
      if (hwnd === null) return { kind: 'absent' };
      const pid = api.windowProcessId(hwnd);
      if (pid === null) return { kind: 'absent' };
      const rejected = this.#rejected;
      if (rejected && rejected.hwnd === hwnd && rejected.pid === pid && now - rejected.at < REJECT_CACHE_MS) return { kind: 'absent' };
      if (!this.#imageIsGame(pid)) { this.#rejected = { hwnd, pid, at: now }; return { kind: 'absent' }; }
      this.#rejected = null;
      this.#identity = { hwnd, pid, verifiedAt: now, wasForeground: true };
    }
    const identity = this.#identity;
    // The window must still exist and still belong to the process it was identified with (window handles and process ids are reused by Windows).
    if (!api.isWindow(identity.hwnd) || api.windowProcessId(identity.hwnd) !== identity.pid) { this.#identity = null; return { kind: 'absent' }; }
    const foreground = api.foregroundWindow() === identity.hwnd;
    if (foreground && (!identity.wasForeground || now - identity.verifiedAt >= IDENTITY_RECHECK_MS)) {
      if (!this.#imageIsGame(identity.pid)) { this.#identity = null; return { kind: 'absent' }; }
      identity.verifiedAt = now;
    }
    identity.wasForeground = foreground;
    if (api.isIconic(identity.hwnd) || !api.isWindowVisible(identity.hwnd)) return { kind: 'minimized' };
    const clientRect: Rect | null = api.clientRect(identity.hwnd);
    if (clientRect === null) return { kind: 'minimized' };
    return { kind: 'visible', clientRect, foreground };
  }
}

/** The tracker factory of the Windows build. `supported` is whether this platform can run it at all (Windows x64); nothing native is touched until a tracker is started. */
export function createWindowsTrackerFactory(deps: WindowsTrackerDeps, supported: boolean): GameWindowTrackerFactory {
  return { available: supported, create: () => new PollingGameWindowTracker(deps) };
}
