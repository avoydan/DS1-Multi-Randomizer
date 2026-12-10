import { BrowserWindow, screen } from 'electron';
import path from 'node:path';
import type { ChallengeOverlayView } from '@ds1tr/contracts';
import type { OverlayWindow } from './challengeOverlayController.js';
import type { Rect } from './challengeOverlayGeometry.js';

/**
 * The Electron window of the Challenge Overlay (docs/CHALLENGE_OVERLAY.md): the only place where the overlay touches Electron. A plain, standard BrowserWindow: transparent, frameless, always on top,
 * NOT focusable, ignoring the mouse (click-through), not in the taskbar, with no menu, no developer tools and no navigation. It is created by the controller only when a game window needs it.
 * Its renderer gets the card to draw through a one-way channel (`overlayPreload`); it can call nothing in the application. It never reads or changes the game window, never steals the focus
 * (`showInactive`, never `focus`) and starts no process.
 */
export interface OverlayWindowOptions {
  currentDirectory: string;
  packaged: boolean;
  developmentUrl: string;
  icon?: string;
  /** The interface language at the moment the window is made (the overlay has no channel to the application to ask later). */
  language: string;
}

export function createOverlayWindow(options: OverlayWindowOptions): OverlayWindow {
  const win = new BrowserWindow({
    show: false, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, focusable: false, alwaysOnTop: true, width: 288, height: 128, title: 'DS1 Multi Randomizer overlay', icon: options.icon,
    webPreferences: {
      preload: path.join(options.currentDirectory, 'overlayPreload.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, devTools: false,
    },
  });
  win.setIgnoreMouseEvents(true);
  // Above a borderless-fullscreen game window. Exclusive fullscreen cannot be covered by any ordinary window (docs/CHALLENGE_OVERLAY.md).
  win.setAlwaysOnTop(true, 'screen-saver');
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.on('will-redirect', (event) => event.preventDefault());
  win.webContents.session.setSpellCheckerEnabled(false);
  let loaded = false;
  let pending: ChallengeOverlayView | null = null;
  let pendingLanguage: string | null = null;
  const draw = (view: ChallengeOverlayView): void => {
    if (win.isDestroyed()) return;
    win.webContents.setZoomFactor(view.scale);
    win.webContents.send('overlay:view', view);
  };
  win.webContents.once('did-finish-load', () => {
    loaded = true;
    if (pendingLanguage) { win.webContents.send('overlay:language', pendingLanguage); pendingLanguage = null; }
    if (pending) { draw(pending); pending = null; }
  });
  const language = encodeURIComponent(options.language);
  if (options.packaged) void win.loadFile(path.join(options.currentDirectory, '..', 'dist', 'index.html'), { query: { overlay: '1', lang: options.language } });
  else void win.loadURL(`${options.developmentUrl}${options.developmentUrl.includes('?') ? '&' : '?'}overlay=1&lang=${language}`);

  return {
    setPhysicalBounds(rect: Rect): void {
      if (win.isDestroyed()) return;
      const dip = screen.screenToDipRect(win, { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) });
      win.setBounds(dip);
    },
    render(view: ChallengeOverlayView): void { if (loaded) draw(view); else pending = view; },
    showInactive(): void { if (!win.isDestroyed() && !win.isVisible()) win.showInactive(); },
    hide(): void { if (!win.isDestroyed() && win.isVisible()) win.hide(); },
    destroy(): void { if (!win.isDestroyed()) win.destroy(); },
    setLanguage(language: string): void {
      if (win.isDestroyed()) return;
      if (loaded) win.webContents.send('overlay:language', language); else pendingLanguage = language;
    },
  };
}
