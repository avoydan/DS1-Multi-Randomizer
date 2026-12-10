import { randomBytes } from 'node:crypto';
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';

/**
 * The installation key of the protected spoiler storage (docs/HINT_SHEET.md, "Protected storage").
 *
 * Each installation makes ONE random 32-byte master key on its first protected start. The key is wrapped with Windows DPAPI through Electron `safeStorage` (a key of the current
 * Windows user, kept by the operating system) and the wrapped form is the only thing written: `<userData>/keys/installation-key.json`. The key itself is never in a file, an argument,
 * a log or a setting: the main process unwraps it in memory and hands it to the backend once, over the private IPC channel of the child process. The renderer never sees it.
 *
 * What the state tells the backend:
 *   ok          the key of this installation was opened
 *   new         there was no key: a first start, an upgrade from a version without protected storage, or the key file was deleted
 *   replaced    there was a key file that could not be opened (another Windows profile or computer, a damaged file); it is kept aside and a NEW key was made, so everything sealed with the
 *               old one is unreadable (the backend then treats the record of revealed worlds as lost, never as clean)
 *   unavailable DPAPI is not available, or a new key could not be kept: no key at all, so nothing is sealed and nothing is revealed (worlds still generate and apply)
 *
 * A new key is never made silently over a key that exists but cannot be opened: the old file is moved to `*.unreadable-<time>` and the state says `replaced`. Encrypted data copied to another
 * computer or Windows profile cannot be decrypted there, by design.
 */

export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

export type KeyState = 'ok' | 'new' | 'replaced' | 'unavailable';
/**
 * Why there is no key (state `unavailable` only): a short fixed code, safe to put in the desktop log: no key, no file content, no path, no operating-system message. Optional `:<step>` and
 * `:<ERRNO>` parts say where it failed (for example `key-not-saved:write:EPERM`).
 */
export type KeyUnavailableReason = string;
export interface InstallationKey { state: KeyState; key: Buffer | null; reason?: KeyUnavailableReason }

export const KEY_FILE_FORMAT = 'ds1tr-installation-key';
export const KEY_MESSAGE_TYPE = 'ds1tr-spoiler-key';
export const KEY_BYTES = 32;
export const keyFileOf = (userDataDir: string): string => path.join(userDataDir, 'keys', 'installation-key.json');

export interface PrepareOptions {
  safeStorage: SafeStorageLike;
  keyFile: string;
  random?: (bytes: number) => Buffer;
  now?: () => Date;
}

/** The message the backend waits for: never logged, never sent anywhere else. */
export function keyMessage(installation: InstallationKey): { type: typeof KEY_MESSAGE_TYPE; state: KeyState; key?: string } {
  return installation.key ? { type: KEY_MESSAGE_TYPE, state: installation.state, key: installation.key.toString('base64') } : { type: KEY_MESSAGE_TYPE, state: 'unavailable' };
}

/** An operating-system error code as a safe token, or `ERROR`. Never the message. */
export function errnoToken(error: unknown): string {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return typeof code === 'string' && /^[A-Z0-9_]{2,24}$/u.test(code) ? code : 'ERROR';
}

/** The one line the desktop log gets about the key: the state, and for `unavailable` the reason code. */
export const describeKeyState = (installation: InstallationKey): string => (installation.state === 'unavailable' && installation.reason ? `unavailable (${installation.reason})` : installation.state);

async function writeAtomically(file: string, text: string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  const handle = await open(temporary, 'w');
  try { await handle.writeFile(text); await handle.sync(); } finally { await handle.close(); }
  try { await rename(temporary, file); } catch (error) { await rm(temporary, { force: true }).catch(() => undefined); throw error; }
}

/** Opens a stored key; null for anything that is not a well-formed, openable 32-byte key. */
function unwrap(storage: SafeStorageLike, text: string): Buffer | null {
  try {
    const parsed = JSON.parse(text) as { format?: unknown; version?: unknown; wrapped?: unknown };
    if (parsed.format !== KEY_FILE_FORMAT || parsed.version !== 1 || typeof parsed.wrapped !== 'string') return null;
    const key = Buffer.from(storage.decryptString(Buffer.from(parsed.wrapped, 'base64')), 'base64');
    return key.length === KEY_BYTES ? key : null;
  } catch { return null; }
}

/** Makes, wraps, stores and reads back a new key; a reason code when any step fails (the key is then not used: a key that cannot be kept would seal data nobody can open after a restart). */
async function createKey(options: PrepareOptions): Promise<{ key: Buffer } | { reason: string }> {
  const key = (options.random ?? randomBytes)(KEY_BYTES);
  let wrapped: Buffer;
  try { wrapped = options.safeStorage.encryptString(key.toString('base64')); } catch (error) { return { reason: `key-not-saved:wrap:${errnoToken(error)}` }; }
  try {
    const document = { format: KEY_FILE_FORMAT, version: 1, protection: 'electron-safeStorage', createdAt: (options.now?.() ?? new Date()).toISOString(), wrapped: wrapped.toString('base64') };
    await writeAtomically(options.keyFile, `${JSON.stringify(document, null, 2)}\n`);
  } catch (error) { return { reason: `key-not-saved:write:${errnoToken(error)}` }; }
  try {
    const verified = unwrap(options.safeStorage, await readFile(options.keyFile, 'utf8'));
    return verified && verified.equals(key) ? { key } : { reason: 'key-not-saved:verify:MISMATCH' };
  } catch (error) { return { reason: `key-not-saved:verify:${errnoToken(error)}` }; }
}

export async function prepareInstallationKey(options: PrepareOptions): Promise<InstallationKey> {
  let available = false;
  let checkFailed = false;
  try { available = options.safeStorage.isEncryptionAvailable(); } catch { available = false; checkFailed = true; }
  if (!available) return { state: 'unavailable', key: null, reason: checkFailed ? 'encryption-check-failed' : 'encryption-not-available' };

  let text: string | null = null;
  try { text = await readFile(options.keyFile, 'utf8'); } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') return { state: 'unavailable', key: null, reason: `key-file-unreadable:${errnoToken(error)}` };
  }
  if (text === null) {
    const created = await createKey(options);
    return 'key' in created ? { state: 'new', key: created.key } : { state: 'unavailable', key: null, reason: created.reason };
  }
  const existing = unwrap(options.safeStorage, text);
  if (existing) return { state: 'ok', key: existing };
  // A key file that cannot be opened: keep it aside (best effort) and start over, saying so.
  try { await rename(options.keyFile, `${options.keyFile}.unreadable-${(options.now?.() ?? new Date()).getTime()}`); } catch (error) { return { state: 'unavailable', key: null, reason: `old-key-not-moved:${errnoToken(error)}` }; }
  const created = await createKey(options);
  return 'key' in created ? { state: 'replaced', key: created.key } : { state: 'unavailable', key: null, reason: created.reason };
}
