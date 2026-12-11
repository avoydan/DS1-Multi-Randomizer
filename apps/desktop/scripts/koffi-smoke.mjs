// A real load of the pinned Koffi binding and the ten passive Win32 prototypes the window tracker uses (docs/CHALLENGE_OVERLAY.md, "Koffi").
// It needs no game files and no interactive desktop: it only reads the image path of THIS process and asks about a window handle that does not exist.
// Run after `npm run build -w @ds1tr/desktop`. On a platform other than Windows x64 it prints SKIP and exits 0. Exit codes: 0 PASS or SKIP, 1 FAIL.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const fail = (message) => { console.error(`KOFFI SMOKE: FAIL - ${message}`); process.exit(1); };

if (process.platform !== 'win32' || process.arch !== 'x64') {
  console.log(`KOFFI SMOKE: SKIP - the tracker exists for Windows x64 only (this is ${process.platform}-${process.arch}).`);
  process.exit(0);
}

const pin = JSON.parse(readFileSync(path.join(here, 'koffi-pin.json'), 'utf8'));
const koffi = createRequire(path.join(root, 'package.json'))('koffi');
if (koffi.version !== pin.version) fail(`the installed Koffi is ${koffi.version}, the pin says ${pin.version}`);

const { loadWin32Api } = await import(pathToFileURL(path.join(root, 'dist-electron', 'win32Loader.js')).href);
let api;
try { api = loadWin32Api(); } catch (error) { fail(`loading the API: ${error instanceof Error ? error.message : String(error)}`); }
try {
  const foreground = api.foregroundWindow();
  if (foreground !== null && !(Number.isSafeInteger(foreground) && foreground > 0)) fail(`GetForegroundWindow returned ${String(foreground)}`);
  if (api.isWindow(0x7ffffff0) !== false) fail('IsWindow accepted a handle that cannot exist');
  const own = api.processImagePath(process.pid);
  if (typeof own !== 'string' || path.basename(own).toLowerCase() !== path.basename(process.execPath).toLowerCase()) fail(`the image path of this process was read as ${String(own)}`);
  if (api.handles.opened !== 1 || api.handles.closed !== 1 || api.handles.closeFailed !== 0) fail(`handles opened/closed/failed: ${JSON.stringify(api.handles)}`);
  if (foreground !== null) { api.isWindowVisible(foreground); api.isIconic(foreground); api.windowProcessId(foreground); api.clientRect(foreground); }
} catch (error) {
  fail(`a call failed: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  api.dispose();
}
console.log(`KOFFI SMOKE: PASS - Koffi ${koffi.version} loaded, the passive Win32 prototypes declared and called, every handle closed.`);
