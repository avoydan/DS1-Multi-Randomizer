import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

/**
 * The spoiler vault (docs/HINT_SHEET.md, "Protected storage"): authenticated encryption of the files that tell where things are, with keys derived from ONE random master key
 * per installation. The master key is made and protected by the desktop shell (Windows DPAPI through Electron `safeStorage`) and arrives here over the private IPC channel of
 * the backend process; it is never in a file of ours, an argument, the environment of a packaged build, a log, the renderer or a support bundle. Nothing here is a custom algorithm:
 * AES-256-GCM and HKDF-SHA-256 of Node's `crypto`.
 *
 * An envelope is `magic | version | algorithm | key id | nonce | ciphertext | tag`. Everything before the ciphertext and the context of the file (what it is and which world it
 * belongs to) is authenticated as associated data, so an envelope cannot be opened under another kind, another world, another version or another key: moving `hints.enc` of one
 * world into the folder of another fails to authenticate. The nonce is 96 random bits per message under a key that only ever encrypts a few files per world.
 *
 * This is an application-level protection against reading the files by accident or with a text editor. It is not DRM and not anti-cheat: a modified application, a debugger or a
 * person with the master key can read everything the application can.
 */

export const ENVELOPE_MAGIC = Buffer.from('DS1TRSEC', 'ascii');
export const ENVELOPE_VERSION = 1;
export const ALGORITHM_AES_256_GCM = 1;
export const MASTER_KEY_BYTES = 32;
const KEY_ID_BYTES = 4;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = ENVELOPE_MAGIC.length + 1 + 1 + KEY_ID_BYTES;

/** What a sealed file is. The ledger has a key of its own; the rest share the storage key and are told apart by their context. */
export type SealedKind = 'hints' | 'fog-connections' | 'raw-spoiler' | 'fog-host-log' | 'ledger';
export const SEALED_KINDS: readonly SealedKind[] = ['hints', 'fog-connections', 'raw-spoiler', 'fog-host-log', 'ledger'];
type Purpose = 'storage' | 'ledger';
const purposeOf = (kind: SealedKind): Purpose => (kind === 'ledger' ? 'ledger' : 'storage');

export type OpenFailure = 'malformed' | 'unsupported' | 'wrong-key' | 'authentication';
export type OpenResult = { ok: true; data: Buffer } | { ok: false; reason: OpenFailure };

const derive = (master: Buffer, info: string, length: number): Buffer =>
  Buffer.from(hkdfSync('sha256', master, Buffer.from('ds1tr-spoiler-vault-v1', 'utf8'), Buffer.from(info, 'utf8'), length));

export class SpoilerVault {
  readonly #keys: Record<Purpose, { key: Buffer; id: Buffer }>;

  /** @param master 32 random bytes. The caller owns the buffer; the vault keeps only derived keys. */
  constructor(master: Buffer) {
    if (!Buffer.isBuffer(master) || master.length !== MASTER_KEY_BYTES) throw new Error('the master key must be 32 bytes');
    this.#keys = {
      storage: { key: derive(master, 'ds1tr/spoiler-storage/v1', 32), id: derive(master, 'ds1tr/spoiler-storage/v1/key-id', KEY_ID_BYTES) },
      ledger: { key: derive(master, 'ds1tr/integrity-ledger/v1', 32), id: derive(master, 'ds1tr/integrity-ledger/v1/key-id', KEY_ID_BYTES) },
    };
  }

  /** A fresh master key. Only the desktop shell makes one; the backend never invents a key of its own. */
  static newMasterKey(): Buffer { return randomBytes(MASTER_KEY_BYTES); }

  #header(purpose: Purpose): Buffer {
    return Buffer.concat([ENVELOPE_MAGIC, Buffer.from([ENVELOPE_VERSION, ALGORITHM_AES_256_GCM]), this.#keys[purpose].id]);
  }

  /** What the envelope is bound to: its kind and the world (the canonical Seed Code; empty for the installation-wide ledger). */
  static #context(kind: SealedKind, worldKey: string): Buffer {
    return Buffer.from(`${kind}\u0000${worldKey}`, 'utf8');
  }

  seal(kind: SealedKind, worldKey: string, plaintext: Buffer | string): Buffer {
    const purpose = purposeOf(kind);
    const header = this.#header(purpose);
    const nonce = randomBytes(NONCE_BYTES);
    const cipher = createCipheriv('aes-256-gcm', this.#keys[purpose].key, nonce, { authTagLength: TAG_BYTES });
    cipher.setAAD(Buffer.concat([header, SpoilerVault.#context(kind, worldKey)]));
    const body = Buffer.concat([cipher.update(typeof plaintext === 'string' ? Buffer.from(plaintext, 'utf8') : plaintext), cipher.final()]);
    return Buffer.concat([header, nonce, body, cipher.getAuthTag()]);
  }

  open(kind: SealedKind, worldKey: string, envelope: Buffer): OpenResult {
    const purpose = purposeOf(kind);
    if (!Buffer.isBuffer(envelope) || envelope.length < HEADER_BYTES + NONCE_BYTES + TAG_BYTES) return { ok: false, reason: 'malformed' };
    if (!envelope.subarray(0, ENVELOPE_MAGIC.length).equals(ENVELOPE_MAGIC)) return { ok: false, reason: 'malformed' };
    const version = envelope[ENVELOPE_MAGIC.length];
    const algorithm = envelope[ENVELOPE_MAGIC.length + 1];
    if (version !== ENVELOPE_VERSION || algorithm !== ALGORITHM_AES_256_GCM) return { ok: false, reason: 'unsupported' };
    const header = envelope.subarray(0, HEADER_BYTES);
    if (!header.subarray(HEADER_BYTES - KEY_ID_BYTES).equals(this.#keys[purpose].id)) return { ok: false, reason: 'wrong-key' };
    const nonce = envelope.subarray(HEADER_BYTES, HEADER_BYTES + NONCE_BYTES);
    const tag = envelope.subarray(envelope.length - TAG_BYTES);
    const body = envelope.subarray(HEADER_BYTES + NONCE_BYTES, envelope.length - TAG_BYTES);
    try {
      const decipher = createDecipheriv('aes-256-gcm', this.#keys[purpose].key, nonce, { authTagLength: TAG_BYTES });
      decipher.setAAD(Buffer.concat([header, SpoilerVault.#context(kind, worldKey)]));
      decipher.setAuthTag(tag);
      return { ok: true, data: Buffer.concat([decipher.update(body), decipher.final()]) };
    } catch { return { ok: false, reason: 'authentication' }; }
  }

  /** Whether an envelope claims to be made under this vault's key for the purpose of the kind (a cheap check before the authenticated one). */
  keyIdMatches(kind: SealedKind, envelope: Buffer): boolean {
    return envelope.length >= HEADER_BYTES && envelope.subarray(HEADER_BYTES - KEY_ID_BYTES, HEADER_BYTES).equals(this.#keys[purposeOf(kind)].id);
  }
}

/** True for a buffer that starts like an envelope of this format (whatever its key): used to tell sealed files from plaintext leftovers. */
export const looksSealed = (data: Buffer): boolean => data.length >= HEADER_BYTES && data.subarray(0, ENVELOPE_MAGIC.length).equals(ENVELOPE_MAGIC);
