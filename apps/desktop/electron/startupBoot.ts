import { app } from 'electron';
import { breadcrumb, detectFirstRun, initStartupLog } from './startupLog.js';

/**
 * The very first module of the main process (imported before everything else, docs/STARTUP_DIAGNOSTICS.md): it opens the startup breadcrumb log, records how long the
 * operating system took to run our first line (`loaderDelayMs`) and decides whether this is the first start of this installation. Nothing here does any work beyond
 * a few stat calls and one flushed line each.
 */
export const userDataDir = app.getPath('userData');
initStartupLog(userDataDir, 'main');
const created = typeof process.getCreationTime === 'function' ? process.getCreationTime() : null;
breadcrumb('ELECTRON_BOOT', 'START', {
  version: app.getVersion(), packaged: app.isPackaged, electron: process.versions.electron, loaderDelayMs: created ? Date.now() - created : null,
  ppid: process.ppid, argc: process.argv.length,
});
export const firstRun = detectFirstRun(userDataDir, app.getVersion());
breadcrumb('FIRST_RUN', 'INFO', { firstRun: firstRun.firstRun, reasons: firstRun.reasons.join(',') || 'none', userDataExisted: firstRun.userDataExisted });
