import type { Rect } from './challengeOverlayGeometry.js';

/**
 * The passive Windows reads the game window tracker needs (docs/CHALLENGE_OVERLAY.md, "Following the game window"), and nothing else. This is the ONLY module that declares native functions.
 *
 * Approved set (owner decision, 2026-12-11): GetForegroundWindow, GetWindowThreadProcessId, OpenProcess with PROCESS_QUERY_LIMITED_INFORMATION only, QueryFullProcessImageNameW, CloseHandle,
 * IsWindow, IsWindowVisible, IsIconic, GetClientRect, ClientToScreen. Every one of them only READS the state of a window or the name of a process. Nothing here reads the memory of another
 * process, changes a window, installs a hook, sends a message, enumerates processes or starts one.
 *
 * Handles and window handles are 64-bit on Windows x64: they are passed as `intptr_t` and every value that comes back is checked (type, range) before it is used; a value that is not what the
 * documentation promises is an error (`Win32Error`), and the tracker answers an error by hiding the overlay.
 */

/** The only access right ever requested for another process. */
export const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
/** QueryFullProcessImageNameW: the Win32 path format. */
const PATH_FORMAT_WIN32 = 0;
/** Characters of the buffer that receives the image path (a path longer than that is not a Dark Souls installation: the process is not identified). */
export const IMAGE_PATH_CAPACITY = 4096;
/** A window larger than this in either direction is not a screen the application knows about. */
const MAX_EXTENT = 32768;
const MAX_COORDINATE = 1 << 20;

export class Win32Error extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.name = 'Win32Error'; this.code = code; }
}

/** The passive reads, already validated. A window handle is a positive safe integer; `null` means "there is none" (never an error). */
export interface Win32Api {
  foregroundWindow(): number | null;
  isWindow(hwnd: number): boolean;
  isWindowVisible(hwnd: number): boolean;
  isIconic(hwnd: number): boolean;
  /** The id of the process that owns the window; `null` when the window does not exist (any more). */
  windowProcessId(hwnd: number): number | null;
  /** The full image path of a process, read with the query-limited right; the handle is always closed. `null` when it cannot be read. */
  processImagePath(pid: number): string | null;
  /** The client area of a window in physical screen pixels; `null` when it has no usable client area. */
  clientRect(hwnd: number): Rect | null;
  /** Handles opened and closed so far (diagnostics and tests: they must end equal). */
  readonly handles: { opened: number; closed: number; closeFailed: number };
  /** Releases the library handles. The functions must not be used afterwards. */
  dispose(): void;
}

/** The part of Koffi this module uses: loading a system library and declaring a function by its C prototype. */
export interface KoffiLibrary {
  func(prototype: string): (...args: unknown[]) => unknown;
  unload?(): void;
}
export interface KoffiLike { load(name: string): KoffiLibrary }

const PROTOTYPES = {
  user32: {
    GetForegroundWindow: 'intptr_t __stdcall GetForegroundWindow()',
    IsWindow: 'int __stdcall IsWindow(intptr_t hwnd)',
    IsWindowVisible: 'int __stdcall IsWindowVisible(intptr_t hwnd)',
    IsIconic: 'int __stdcall IsIconic(intptr_t hwnd)',
    GetWindowThreadProcessId: 'uint32_t __stdcall GetWindowThreadProcessId(intptr_t hwnd, _Out_ void *processId)',
    GetClientRect: 'int __stdcall GetClientRect(intptr_t hwnd, _Out_ void *rect)',
    ClientToScreen: 'int __stdcall ClientToScreen(intptr_t hwnd, _Inout_ void *point)',
  },
  kernel32: {
    OpenProcess: 'intptr_t __stdcall OpenProcess(uint32_t desiredAccess, int inheritHandle, uint32_t processId)',
    QueryFullProcessImageNameW: 'int __stdcall QueryFullProcessImageNameW(intptr_t process, uint32_t flags, _Out_ void *exeName, _Inout_ void *size)',
    CloseHandle: 'int __stdcall CloseHandle(intptr_t handle)',
  },
} as const;

/** A window or process handle as a positive safe integer, or `null` for "none" (0). Anything else is not a handle. */
export function toHandle(value: unknown, what: string): number | null {
  const number = typeof value === 'bigint' ? (value <= BigInt(Number.MAX_SAFE_INTEGER) && value >= -BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : Number.NaN) : value;
  if (typeof number !== 'number' || !Number.isSafeInteger(number)) throw new Win32Error(`bad-handle:${what}`);
  return number > 0 ? number : null;
}

/** A Windows BOOL / int result: 0 is false, any other integer is true. */
export function toBool(value: unknown, what: string): boolean {
  const number = typeof value === 'bigint' ? Number(value) : value;
  if (typeof number !== 'number' || !Number.isSafeInteger(number)) throw new Win32Error(`bad-bool:${what}`);
  return number !== 0;
}

function toWindowHandle(hwnd: number, what: string): number {
  if (typeof hwnd !== 'number' || !Number.isSafeInteger(hwnd) || hwnd <= 0) throw new Win32Error(`bad-argument:${what}`);
  return hwnd;
}

/** Builds the passive reads on top of Koffi. Throws `Win32Error('declare-failed:<function>')` when a declaration is refused (no partial API is returned). */
export function createKoffiWin32Api(koffi: KoffiLike): Win32Api {
  const libraries: KoffiLibrary[] = [];
  const declare = <K extends keyof typeof PROTOTYPES>(library: KoffiLibrary, group: K, name: keyof (typeof PROTOTYPES)[K] & string): ((...args: unknown[]) => unknown) => {
    try { return library.func(PROTOTYPES[group][name] as string); } catch { throw new Win32Error(`declare-failed:${name}`); }
  };
  let user32: KoffiLibrary;
  let kernel32: KoffiLibrary;
  try { user32 = koffi.load('user32.dll'); libraries.push(user32); kernel32 = koffi.load('kernel32.dll'); libraries.push(kernel32); } catch { throw new Win32Error('library-load-failed'); }

  const GetForegroundWindow = declare(user32, 'user32', 'GetForegroundWindow');
  const IsWindow = declare(user32, 'user32', 'IsWindow');
  const IsWindowVisible = declare(user32, 'user32', 'IsWindowVisible');
  const IsIconic = declare(user32, 'user32', 'IsIconic');
  const GetWindowThreadProcessId = declare(user32, 'user32', 'GetWindowThreadProcessId');
  const GetClientRect = declare(user32, 'user32', 'GetClientRect');
  const ClientToScreen = declare(user32, 'user32', 'ClientToScreen');
  const OpenProcess = declare(kernel32, 'kernel32', 'OpenProcess');
  const QueryFullProcessImageNameW = declare(kernel32, 'kernel32', 'QueryFullProcessImageNameW');
  const CloseHandle = declare(kernel32, 'kernel32', 'CloseHandle');

  const handles = { opened: 0, closed: 0, closeFailed: 0 };
  let disposed = false;
  const live = (): void => { if (disposed) throw new Win32Error('disposed'); };

  return {
    handles,
    foregroundWindow: () => { live(); return toHandle(GetForegroundWindow(), 'GetForegroundWindow'); },
    isWindow: (hwnd) => { live(); return toBool(IsWindow(toWindowHandle(hwnd, 'IsWindow')), 'IsWindow'); },
    isWindowVisible: (hwnd) => { live(); return toBool(IsWindowVisible(toWindowHandle(hwnd, 'IsWindowVisible')), 'IsWindowVisible'); },
    isIconic: (hwnd) => { live(); return toBool(IsIconic(toWindowHandle(hwnd, 'IsIconic')), 'IsIconic'); },
    windowProcessId: (hwnd) => {
      live();
      const out = Buffer.alloc(4);
      const thread = GetWindowThreadProcessId(toWindowHandle(hwnd, 'GetWindowThreadProcessId'), out);
      if (typeof thread !== 'number' && typeof thread !== 'bigint') throw new Win32Error('bad-return:GetWindowThreadProcessId');
      // 0 means the window does not exist (any more): the process id is then not written.
      if (Number(thread) === 0) return null;
      const pid = out.readUInt32LE(0);
      return pid > 0 ? pid : null;
    },
    processImagePath: (pid) => {
      live();
      if (!Number.isSafeInteger(pid) || pid <= 0 || pid > 0xffffffff) throw new Win32Error('bad-argument:processImagePath');
      const handle = toHandle(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid), 'OpenProcess');
      if (handle === null) return null;
      handles.opened += 1;
      try {
        const name = Buffer.alloc(IMAGE_PATH_CAPACITY * 2);
        const size = Buffer.alloc(4);
        size.writeUInt32LE(IMAGE_PATH_CAPACITY, 0);
        if (!toBool(QueryFullProcessImageNameW(handle, PATH_FORMAT_WIN32, name, size), 'QueryFullProcessImageNameW')) return null;
        const length = size.readUInt32LE(0);
        if (length <= 0 || length >= IMAGE_PATH_CAPACITY) throw new Win32Error('bad-length:QueryFullProcessImageNameW');
        const text = name.toString('utf16le', 0, length * 2);
        if (text.includes('\u0000')) throw new Win32Error('bad-text:QueryFullProcessImageNameW');
        return text;
      } finally {
        let closed = false;
        try { closed = toBool(CloseHandle(handle), 'CloseHandle'); } catch { closed = false; }
        if (closed) handles.closed += 1; else handles.closeFailed += 1;
      }
    },
    clientRect: (hwnd) => {
      live();
      const handle = toWindowHandle(hwnd, 'GetClientRect');
      const rect = Buffer.alloc(16);
      if (!toBool(GetClientRect(handle, rect), 'GetClientRect')) return null;
      const width = rect.readInt32LE(8) - rect.readInt32LE(0);
      const height = rect.readInt32LE(12) - rect.readInt32LE(4);
      if (!(width > 0 && height > 0 && width <= MAX_EXTENT && height <= MAX_EXTENT)) return null;
      const point = Buffer.alloc(8);
      if (!toBool(ClientToScreen(handle, point), 'ClientToScreen')) return null;
      const x = point.readInt32LE(0);
      const y = point.readInt32LE(4);
      if (Math.abs(x) > MAX_COORDINATE || Math.abs(y) > MAX_COORDINATE) return null;
      return { x, y, width, height };
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      for (const library of libraries) { try { library.unload?.(); } catch { /* the library stays loaded until the process ends */ } }
    },
  };
}
