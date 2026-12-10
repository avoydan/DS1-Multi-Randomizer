import { randomBytes } from 'node:crypto';
import { access, mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { SpoilerVault, MASTER_KEY_BYTES, type OpenFailure, type SealedKind } from './spoilerVault.js';
import { buildChannelOf } from './internalQa.js';

/**
 * Protected spoiler storage (docs/HINT_SHEET.md, "Protected storage"): how the backend gets the installation key and how it reads and writes sealed files.
 *
 * The key. The desktop shell makes one random master key per installation, protects it with Windows DPAPI (Electron `safeStorage`) and hands it to the backend once, over the private
 * IPC channel of the child process (`{ type: 'ds1tr-spoiler-key', state, key }`). The backend never makes, stores or guesses a key. The state says what the shell found:
 *   ok          the key of this installation was opened
 *   new         there was none, a new one was made (a first start, or the key file was deleted)
 *   replaced    there was one that could not be opened (another Windows profile or computer, a damaged file); a new one was made and the old file kept aside
 *   unavailable the shell could not protect a key at all (DPAPI unavailable) or the key could not be kept
 * Without a key nothing is sealed and nothing is opened: spoiler data is simply unavailable, and a world still generates and applies. There is NO fallback that writes plaintext.
 *
 * Development from source has no shell. There (and only there: a packaged build never reads it) `DS1TR_DEV_SPOILER_KEY` (64 hex digits) stands in for the key, like
 * `DS1TR_INTERNAL_QA` does for the internal QA mode.
 */

export type StorageState = 'ok' | 'new' | 'replaced' | 'unavailable';
export interface KeyHandoff { state: StorageState; key: Buffer | null }

export const KEY_MESSAGE_TYPE = 'ds1tr-spoiler-key';
export const DEV_KEY_VARIABLE = 'DS1TR_DEV_SPOILER_KEY';
const STATES: readonly StorageState[] = ['ok', 'new', 'replaced', 'unavailable'];

const UNAVAILABLE: KeyHandoff = { state: 'unavailable', key: null };

/** The message of the shell, validated: anything that is not a well-formed 32-byte key is "unavailable", never a guess. */
export function parseKeyMessage(message: unknown): KeyHandoff | null {
  if (message === null || typeof message !== 'object') return null;
  const record = message as { type?: unknown; state?: unknown; key?: unknown };
  if (record.type !== KEY_MESSAGE_TYPE) return null;
  if (!STATES.includes(record.state as StorageState)) return UNAVAILABLE;
  if (record.state === 'unavailable') return UNAVAILABLE;
  if (typeof record.key !== 'string') return UNAVAILABLE;
  const key = Buffer.from(record.key, 'base64');
  return key.length === MASTER_KEY_BYTES ? { state: record.state as StorageState, key } : UNAVAILABLE;
}

/** The development stand-in for the shell's key: honoured only by a backend that is not part of a packaged build. */
export function developmentKey(env: NodeJS.ProcessEnv, runtimeRoot: string | null | undefined): KeyHandoff | null {
  if (buildChannelOf(runtimeRoot) !== 'unpackaged') return null;
  const hex = env[DEV_KEY_VARIABLE];
  if (typeof hex !== 'string' || !/^[0-9a-f]{64}$/iu.test(hex)) return null;
  return { state: 'ok', key: Buffer.from(hex, 'hex') };
}

export interface ProcessLike {
  send?: unknown;
  on(event: 'message', listener: (message: unknown) => void): unknown;
  off?(event: 'message', listener: (message: unknown) => void): unknown;
}

/** Waits for the key message of the shell. A process without an IPC channel has no shell: the development key or nothing. */
export function awaitKeyHandoff(proc: ProcessLike, env: NodeJS.ProcessEnv, runtimeRoot: string | null | undefined, timeoutMs = 30_000): Promise<KeyHandoff> {
  if (typeof proc.send !== 'function') return Promise.resolve(developmentKey(env, runtimeRoot) ?? UNAVAILABLE);
  return new Promise<KeyHandoff>((resolve) => {
    const finish = (handoff: KeyHandoff): void => { clearTimeout(timer); proc.off?.('message', listener); resolve(handoff); };
    const listener = (message: unknown): void => { const parsed = parseKeyMessage(message); if (parsed) finish(parsed); };
    const timer = setTimeout(() => finish(developmentKey(env, runtimeRoot) ?? UNAVAILABLE), timeoutMs);
    timer.unref?.();
    proc.on('message', listener);
  });
}

export type OpenFileResult =
  | { ok: true; data: Buffer }
  | { ok: false; reason: 'missing' | 'unavailable' | 'unreadable' | OpenFailure };

const exists = (file: string): Promise<boolean> => access(file).then(() => true, () => false);

export class SpoilerStorage {
  readonly #handoff: Promise<KeyHandoff>;
  #resolved: { vault: SpoilerVault | null; state: StorageState } | null = null;

  constructor(handoff: Promise<KeyHandoff> | KeyHandoff) {
    this.#handoff = Promise.resolve(handoff);
  }

  async #resolve(): Promise<{ vault: SpoilerVault | null; state: StorageState }> {
    if (this.#resolved) return this.#resolved;
    const handoff = await this.#handoff;
    let vault: SpoilerVault | null = null;
    try { vault = handoff.key ? new SpoilerVault(handoff.key) : null; } catch { vault = null; }
    this.#resolved = { vault, state: vault ? handoff.state : 'unavailable' };
    return this.#resolved;
  }

  /** The vault, or null when this installation has no usable key. Everything that seals or opens goes through it. */
  async vault(): Promise<SpoilerVault | null> { return (await this.#resolve()).vault; }
  async state(): Promise<StorageState> { return (await this.#resolve()).state; }
  async available(): Promise<boolean> { return (await this.#resolve()).vault !== null; }

  /**
   * Seals `data` into `file`: encrypted, flushed, renamed into place and read back. Returns false when there is no key or anything failed; in that case NOTHING readable was written
   * (the temporary file only ever holds ciphertext) and the caller must treat the data as unavailable.
   */
  async seal(file: string, kind: SealedKind, worldKey: string, data: Buffer | string): Promise<boolean> {
    const vault = await this.vault();
    if (!vault) return false;
    let temporary: string | null = null;
    try {
      const envelope = vault.seal(kind, worldKey, data);
      await mkdir(path.dirname(file), { recursive: true });
      temporary = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
      const handle = await open(temporary, 'w');
      try { await handle.writeFile(envelope); await handle.sync(); } finally { await handle.close(); }
      await rename(temporary, file);
      temporary = null;
      const verified = vault.open(kind, worldKey, await readFile(file));
      return verified.ok;
    } catch {
      if (temporary) await rm(temporary, { force: true }).catch(() => undefined);
      return false;
    }
  }

  /** Opens a sealed file in memory. The plaintext is returned to the caller and never written anywhere by the storage. */
  async open(file: string, kind: SealedKind, worldKey: string): Promise<OpenFileResult> {
    const vault = await this.vault();
    let envelope: Buffer;
    try { envelope = await readFile(file); } catch (error) {
      return { ok: false, reason: (error as NodeJS.ErrnoException)?.code === 'ENOENT' ? 'missing' : 'unreadable' };
    }
    if (!vault) return { ok: false, reason: 'unavailable' };
    return vault.open(kind, worldKey, envelope);
  }

  /** Whether a sealed file is there (not whether it can be opened). */
  present(file: string | null | undefined): Promise<boolean> { return file ? exists(file) : Promise.resolve(false); }
}
