import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createKoffiWin32Api, Win32Error, type KoffiLike, type Win32Api } from './win32Api.js';

/**
 * The lazy loader of the native binding (docs/CHALLENGE_OVERLAY.md, "Koffi"). Koffi is required HERE and only when `loadWin32Api` is called, which happens when the Challenge Overlay is switched on
 * and the main window has been shown, never at startup and never while the overlay is off. A missing or broken binding is an error with a short code (`Win32Error`), which the tracker reports
 * and the interface shows; it never stops the application.
 */
export interface LoaderOptions {
  platform?: string;
  arch?: string;
  /** Returns the Koffi module; replaced in tests (nothing native is loaded there). */
  requireKoffi?: () => unknown;
}

/** The native tracker exists for the Windows x64 build only (the only build that is packaged). */
export const trackerSupported = (platform: string = process.platform, arch: string = process.arch): boolean => platform === 'win32' && arch === 'x64';

/**
 * Packaged: the wrapper staged by scripts/stage-koffi.mjs (dist-electron/vendor/koffi/index.cjs, inside app.asar; it finds the native module in resources/koffi). Development: the package in
 * node_modules. Either way it is required here, inside this function, when the overlay is switched on, and never earlier.
 */
const defaultRequire = (): unknown => {
  const vendored = path.join(path.dirname(fileURLToPath(import.meta.url)), 'vendor', 'koffi', 'index.cjs');
  const load = createRequire(import.meta.url);
  return existsSync(vendored) ? load(vendored) : load('koffi');
};

/** A message safe to log and show: no user name in a path, bounded. */
export function describeLoadError(error: unknown): string {
  if (error instanceof Win32Error) return error.code;
  const text = error instanceof Error ? error.message : String(error);
  return `koffi-load-failed: ${text.replace(/[A-Za-z]:\\Users\\[^\\"'\r\n]+/gu, 'C:\\Users\\<user>').replace(/\s+/gu, ' ').slice(0, 160)}`;
}

export function loadWin32Api(options: LoaderOptions = {}): Win32Api {
  if (!trackerSupported(options.platform, options.arch)) throw new Win32Error(`unsupported-platform:${options.platform ?? process.platform}-${options.arch ?? process.arch}`);
  let koffi: unknown;
  try { koffi = (options.requireKoffi ?? defaultRequire)(); } catch (error) { throw new Win32Error(describeLoadError(error)); }
  if (typeof koffi !== 'object' || koffi === null || typeof (koffi as KoffiLike).load !== 'function') throw new Win32Error('koffi-load-failed: unexpected module');
  return createKoffiWin32Api(koffi as KoffiLike);
}
