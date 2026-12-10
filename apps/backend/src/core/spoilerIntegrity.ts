import { copyFile, mkdir, open, readFile, rename } from 'node:fs/promises';
import path from 'node:path';
import type { SpoilerIntegrityInfo, SpoilerStatus, SpoilerSurface } from '@ds1tr/contracts';
import { SPOILER_LEDGER_FORMAT, SPOILER_LEDGER_SCHEMA_VERSION, isSpoilerStatus, isSpoilerSurface } from '@ds1tr/contracts';

/**
 * The Spoiler Integrity ledger (docs/HINT_SHEET.md, "Spoiler Integrity"): which worlds this installation has revealed. It is an application-level trust indicator for challenge runs,
 * not a cryptographic proof, DRM or anti-cheat. Rules that hold everywhere in this file:
 *
 *   - The identity of a world is its full Seed Code. Not the history entry, the run folder, the package path or a time: deleting an entry, clearing the history, regenerating the files
 *     or restarting never forgets a world.
 *   - The ledger is a file of its own under the state root, apart from the run history (which clears and is capped), written atomically and flushed before anything is revealed.
 *   - Nothing here can turn a world back into UNSPOILED. A record can become SPOILED and its first-view time is written once. A file that is missing or unreadable never reads as
 *     UNSPOILED: a world with no record, a corrupt ledger and a read error all read as UNKNOWN.
 *   - A world is UNSPOILED only when this installation generated it AFTER the ledger existed and had never seen its Seed Code. Worlds already in the history when the ledger was first
 *     created are recorded UNKNOWN (their past is not known), and so is every world generated while the ledger is degraded (it was damaged and replaced).
 */

export const SPOILER_LEDGER_FILE = path.join('spoiler-integrity', 'spoiler-integrity.json');

interface WorldRecord {
  status: SpoilerStatus;
  /** When this installation first recorded the world (ISO 8601 UTC). */
  recordedAt: string;
  spoilerFirstViewedAt?: string;
  spoilerLastViewedAt?: string;
  firstSurface?: SpoilerSurface;
  /** What the record was before it became SPOILED, for the report (`UNKNOWN` worlds stay distinguishable). */
  statusBeforeSpoiled?: SpoilerStatus;
}

interface Ledger {
  format: typeof SPOILER_LEDGER_FORMAT;
  schemaVersion: number;
  /** True once the ledger was found damaged and replaced: worlds recorded from then on are UNKNOWN, because the lost records cannot be told apart from new ones. */
  degraded: boolean;
  worlds: Record<string, WorldRecord>;
}

type Loaded = { kind: 'ok'; ledger: Ledger } | { kind: 'unreadable'; reason: string };

export type RevealResult =
  | { ok: true; info: SpoilerIntegrityInfo }
  | { ok: false; code: 'LEDGER_UNREADABLE' | 'LEDGER_WRITE_FAILED'; detail: string };

export interface SpoilerIntegrityOptions {
  /** Seed Codes of the worlds the application already knows (the run history): they are recorded UNKNOWN when the ledger is first created. */
  knownSeedCodes: () => Promise<readonly string[]>;
  now?: () => Date;
  /** Diagnostics only: why a record could not be read or written. */
  onProblem?: (message: string) => void;
}

/** The identity of a world: its Seed Code without whitespace, in upper case (the application only ever produces and stores the canonical form). */
export const worldKeyOf = (seedCode: string): string => String(seedCode ?? '').replace(/\s+/gu, '').toUpperCase();

const UNKNOWN_INFO: SpoilerIntegrityInfo = { status: 'UNKNOWN' };

function infoOf(record: WorldRecord | undefined): SpoilerIntegrityInfo {
  if (!record) return { ...UNKNOWN_INFO };
  if (record.status !== 'SPOILED') return { status: record.status };
  return { status: 'SPOILED', firstViewedAt: record.spoilerFirstViewedAt ?? null, lastViewedAt: record.spoilerLastViewedAt ?? record.spoilerFirstViewedAt ?? null, firstSurface: record.firstSurface ?? null };
}

function isRecord(value: unknown): value is WorldRecord {
  if (value === null || typeof value !== 'object') return false;
  const record = value as Partial<WorldRecord>;
  if (!isSpoilerStatus(record.status) || typeof record.recordedAt !== 'string') return false;
  if (record.status === 'SPOILED' && typeof record.spoilerFirstViewedAt !== 'string') return false;
  return record.firstSurface === undefined || isSpoilerSurface(record.firstSurface);
}

function isLedger(value: unknown): value is Ledger {
  if (value === null || typeof value !== 'object') return false;
  const ledger = value as Partial<Ledger>;
  return ledger.format === SPOILER_LEDGER_FORMAT && ledger.schemaVersion === SPOILER_LEDGER_SCHEMA_VERSION && typeof ledger.degraded === 'boolean'
    && ledger.worlds !== null && typeof ledger.worlds === 'object' && !Array.isArray(ledger.worlds) && Object.values(ledger.worlds as object).every(isRecord);
}

export class SpoilerIntegrity {
  readonly #file: string;
  readonly #options: SpoilerIntegrityOptions;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(stateRoot: string, options: SpoilerIntegrityOptions) {
    this.#file = path.join(stateRoot, SPOILER_LEDGER_FILE);
    this.#options = options;
  }

  get file(): string { return this.#file; }

  #now(): string { return (this.#options.now?.() ?? new Date()).toISOString(); }
  #problem(message: string): void { try { this.#options.onProblem?.(message); } catch { /* reporting must never break the ledger */ } }

  /** Serializes every operation so two requests never overwrite each other's record. */
  #exclusive<T>(action: () => Promise<T>): Promise<T> {
    const result = this.#queue.then(action, action);
    this.#queue = result.catch(() => undefined);
    return result;
  }

  /** Atomic and durable: the data is written to a temporary file, flushed to disk and renamed over the ledger. A throw means NOTHING was recorded. */
  async #write(ledger: Ledger): Promise<void> {
    await mkdir(path.dirname(this.#file), { recursive: true });
    const temporary = `${this.#file}.${process.pid}.tmp`;
    const handle = await open(temporary, 'w');
    try {
      await handle.writeFile(`${JSON.stringify(ledger, null, 2)}\n`);
      await handle.sync();
    } finally { await handle.close(); }
    await rename(temporary, this.#file);
  }

  async #knownWorlds(): Promise<Record<string, WorldRecord>> {
    const worlds: Record<string, WorldRecord> = {};
    let codes: readonly string[] = [];
    try { codes = await this.#options.knownSeedCodes(); } catch (error) { this.#problem(`the known worlds could not be listed: ${String(error)}`); }
    const now = this.#now();
    for (const code of codes) if (typeof code === 'string' && code !== '') worlds[worldKeyOf(code)] = { status: 'UNKNOWN', recordedAt: now };
    return worlds;
  }

  /** The ledger as it is on disk, a new one when there is none yet, or a degraded replacement when the file is damaged. Never a ledger that makes anything UNSPOILED by accident. */
  async #load(): Promise<Loaded> {
    let text: string;
    try { text = await readFile(this.#file, 'utf8'); } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') { this.#problem(`the ledger could not be read: ${String(error)}`); return { kind: 'unreadable', reason: String(error) }; }
      // No ledger yet: the worlds the application already knows have a past nobody recorded.
      const ledger: Ledger = { format: SPOILER_LEDGER_FORMAT, schemaVersion: SPOILER_LEDGER_SCHEMA_VERSION, degraded: false, worlds: await this.#knownWorlds() };
      try { await this.#write(ledger); } catch (writeError) { this.#problem(`the new ledger could not be written yet: ${String(writeError)}`); }
      return { kind: 'ok', ledger };
    }
    let parsed: unknown;
    try { parsed = JSON.parse(text); } catch { parsed = null; }
    if (isLedger(parsed)) return { kind: 'ok', ledger: parsed };
    // A damaged ledger: keep the evidence, start a replacement that says so. Every world the application knows is UNKNOWN in it; none is ever UNSPOILED by this recovery.
    this.#problem('the ledger is damaged and was replaced; its worlds read as UNKNOWN');
    try { await copyFile(this.#file, `${this.#file}.damaged-${Date.now()}`); } catch { /* the evidence is best effort */ }
    const ledger: Ledger = { format: SPOILER_LEDGER_FORMAT, schemaVersion: SPOILER_LEDGER_SCHEMA_VERSION, degraded: true, worlds: await this.#knownWorlds() };
    try { await this.#write(ledger); } catch (writeError) { this.#problem(`the replacement ledger could not be written yet: ${String(writeError)}`); }
    return { kind: 'ok', ledger };
  }

  /** The status of several worlds at once, from one read. A world with no record, or a ledger that cannot be read, is UNKNOWN. Reading never changes a status. */
  infoMany(seedCodes: readonly string[]): Promise<Map<string, SpoilerIntegrityInfo>> {
    return this.#exclusive(async () => {
      const loaded = await this.#load();
      const result = new Map<string, SpoilerIntegrityInfo>();
      for (const code of seedCodes) result.set(code, loaded.kind === 'ok' ? infoOf(loaded.ledger.worlds[worldKeyOf(code)]) : { ...UNKNOWN_INFO });
      return result;
    });
  }

  async info(seedCode: string): Promise<SpoilerIntegrityInfo> {
    return (await this.infoMany([seedCode])).get(seedCode) ?? { ...UNKNOWN_INFO };
  }

  /**
   * A world was just generated. A Seed Code this installation has never seen starts UNSPOILED; one that is already known keeps its record; one that is in the history without a record,
   * or any world while the ledger is degraded, is UNKNOWN. Failing to write is reported and leaves the world without a record (UNKNOWN), never UNSPOILED.
   */
  recordGenerated(seedCode: string, alreadyInHistory: boolean): Promise<void> {
    return this.#exclusive(async () => {
      const loaded = await this.#load();
      if (loaded.kind !== 'ok') return;
      const key = worldKeyOf(seedCode);
      if (loaded.ledger.worlds[key]) return;
      const status: SpoilerStatus = loaded.ledger.degraded || alreadyInHistory ? 'UNKNOWN' : 'UNSPOILED';
      const ledger: Ledger = { ...loaded.ledger, worlds: { ...loaded.ledger.worlds, [key]: { status, recordedAt: this.#now() } } };
      try { await this.#write(ledger); } catch (error) { this.#problem(`the new world could not be recorded: ${String(error)}`); }
    });
  }

  /**
   * The world is about to be revealed: records it as SPOILED, durably, BEFORE the caller reads or returns anything. The first time is written once and never changed. When the record
   * cannot be written (or the ledger cannot be read, so writing would lose the other records) nothing is revealed: the caller must not show spoilers on `ok: false`.
   */
  reveal(seedCode: string, surface: SpoilerSurface): Promise<RevealResult> {
    return this.#exclusive(async () => {
      const loaded = await this.#load();
      if (loaded.kind !== 'ok') return { ok: false, code: 'LEDGER_UNREADABLE', detail: loaded.reason };
      const key = worldKeyOf(seedCode);
      const existing = loaded.ledger.worlds[key];
      const now = this.#now();
      if (existing?.status === 'SPOILED') {
        // Already spoiled: the permanent facts cannot get worse, so a failure to note the latest view never blocks it.
        const updated: Ledger = { ...loaded.ledger, worlds: { ...loaded.ledger.worlds, [key]: { ...existing, spoilerLastViewedAt: now } } };
        try { await this.#write(updated); } catch (error) { this.#problem(`the latest view could not be noted: ${String(error)}`); }
        return { ok: true, info: infoOf(existing) };
      }
      const record: WorldRecord = {
        status: 'SPOILED', recordedAt: existing?.recordedAt ?? now, spoilerFirstViewedAt: now, spoilerLastViewedAt: now, firstSurface: surface, statusBeforeSpoiled: existing?.status ?? 'UNKNOWN',
      };
      try { await this.#write({ ...loaded.ledger, worlds: { ...loaded.ledger.worlds, [key]: record } }); } catch (error) {
        this.#problem(`the reveal could not be recorded: ${String(error)}`);
        return { ok: false, code: 'LEDGER_WRITE_FAILED', detail: String(error) };
      }
      return { ok: true, info: infoOf(record) };
    });
  }
}
