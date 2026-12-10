import { createHash } from 'node:crypto';
import type { AppliedWorldResult, ChallengeOverlaySettings, ChallengeOverlayView, WatermarkSpec } from '@ds1tr/contracts';

/**
 * What the Challenge Overlay card shows, as pure functions (docs/CHALLENGE_OVERLAY.md). No clock, no file and no process is read here: the caller passes the time and the world.
 */

/** How long an answer is trusted when no newer one arrives: 1.5 refresh intervals, so a missed refresh (never a failed one: that shows "unavailable" at once) cannot leave an old status up for long. */
export const WORLD_TTL_MS = 90 * 1000;
/** The watermark pattern changes every bucket. */
export const WATERMARK_BUCKET_MS = 60 * 1000;
/** The longest Seed Code the full card shows (real codes are about 150 characters; seven wrapped lines hold about 300). A longer one is shown as the compact World ID, labeled as such, never cut off. */
export const FULL_ID_MAX_LENGTH = 300;
export const BASE32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

const canonicalSeed = (seedCode: string): string => String(seedCode ?? '').replace(/\s+/gu, '').toUpperCase();

/**
 * A short public fingerprint of a Seed Code for the card: `W-XXXX-XXXX` from the SHA-256 of the canonical Seed Code. It identifies a world to a person who has the Seed Code and cannot be
 * turned back into one. It is not secret, not a proof and not a key.
 */
export function compactWorldId(seedCode: string): string {
  const digest = createHash('sha256').update(canonicalSeed(seedCode), 'utf8').digest();
  let out = '';
  for (let index = 0; index < 8; index += 1) out += BASE32[digest[index] % 32];
  return `W-${out.slice(0, 4)}-${out.slice(4)}`;
}

/**
 * The watermark: a few faint dots on a small grid, a pure function of PUBLIC values only (Seed Code, status, application version, time bucket). No key, no DPAPI secret, no user or hardware
 * identifier, no random state, no shared secret: anybody with the source can recompute it. It makes a still image of an old or edited card harder to pass off as current; it is not a
 * cryptographic proof of anything.
 */
export function watermarkFor(input: { seedCode: string; status: string; appVersion: string; now: number }): WatermarkSpec {
  const bucket = Math.floor(input.now / WATERMARK_BUCKET_MS);
  const hash = createHash('sha256').update(`ds1tr-overlay-watermark-v1|${canonicalSeed(input.seedCode)}|${input.status}|${input.appVersion}|${bucket}`, 'utf8').digest();
  const size = 48;
  const cells: WatermarkSpec['cells'] = [];
  for (let index = 0; index < 12; index += 1) {
    const a = hash[index * 2];
    const b = hash[index * 2 + 1];
    cells.push({
      x: Math.round(((index % 4) * 12 + 2 + (a % 8)) * 100) / 100,
      y: Math.round((Math.floor(index / 4) * 16 + 2 + (b % 12)) * 100) / 100,
      radius: Math.round((0.7 + (a >> 3) / 40) * 100) / 100,
      opacity: Math.round((0.05 + (b >> 4) / 160) * 1000) / 1000,
    });
  }
  return { size, cells, token: hash.subarray(30, 32).toString('hex') };
}

export interface ViewInput {
  settings: ChallengeOverlaySettings;
  /** The last answer of the backend, or null when none arrived yet. */
  world: AppliedWorldResult | null;
  /** When that answer was fetched (ms since the epoch). */
  fetchedAt: number | null;
  now: number;
  appVersion: string;
  ttlMs?: number;
}

/**
 * `null` means: show no card at all (nothing is applied, so there is nothing to attest). A world that cannot be vouched for (an unclear state, an error, an answer older than the TTL) is a
 * card that says so, never an old status.
 */
export function buildOverlayView(input: ViewInput): ChallengeOverlayView | null {
  const { settings, world } = input;
  const base = { backgroundOpacity: settings.backgroundOpacity / 100, scale: settings.size / 100 };
  if (!world || input.fetchedAt === null) return { kind: 'unavailable', reason: 'error', world: null, watermark: null, ...base };
  if (!world.ok && (world.reason === 'none' || world.reason === 'not-active')) return null;
  if (!world.ok) return { kind: 'unavailable', reason: world.reason, world: null, watermark: null, ...base };
  if (input.now - input.fetchedAt > (input.ttlMs ?? WORLD_TTL_MS) || input.now < input.fetchedAt) return { kind: 'unavailable', reason: 'stale', world: null, watermark: null, ...base };
  const applied = world.world;
  const idKind = settings.idMode === 'full' && applied.seedCode.length <= FULL_ID_MAX_LENGTH ? 'full' : 'compact';
  return {
    kind: 'world', reason: null, ...base,
    world: {
      title: 'DS1 Multi Randomizer', masterSeed: applied.masterSeed,
      id: idKind === 'full' ? applied.seedCode : compactWorldId(applied.seedCode), idKind,
      profile: applied.profile, status: applied.status, firstViewedAt: applied.status === 'SPOILED' ? applied.firstViewedAt : null,
    },
    watermark: settings.dynamicWatermark ? watermarkFor({ seedCode: applied.seedCode, status: applied.status, appVersion: input.appVersion, now: input.now }) : null,
  };
}

/** A sample card for the settings preview: an invented world, clearly not the person's. */
export function previewView(settings: ChallengeOverlaySettings, now: number, appVersion: string): ChallengeOverlayView {
  const seedCode = 'DS1TR1-PREVIEW0-SAMPLE00-NOT0A0W0-0RLD0000';
  const view = buildOverlayView({
    settings, now, appVersion, fetchedAt: now,
    world: { ok: true, world: { seedCode, masterSeed: 'preview-seed', profile: 'ds1tr-gen-v7', status: 'UNSPOILED', firstViewedAt: null, appVersion } },
  });
  return view as ChallengeOverlayView;
}

const STATUSES = ['UNSPOILED', 'SPOILED', 'UNKNOWN'];
const REASONS = ['none', 'not-active', 'unreliable', 'error'];

/** The answer of the backend as a typed value; anything that is not exactly the contract is an `error` answer (the card then says "unavailable"). The text fields are bounded. */
export function parseAppliedWorldResult(value: unknown): AppliedWorldResult {
  const error: AppliedWorldResult = { ok: false, reason: 'error' };
  if (typeof value !== 'object' || value === null) return error;
  const answer = value as Record<string, unknown>;
  if (answer.ok === false) return { ok: false, reason: REASONS.includes(answer.reason as string) ? answer.reason as 'none' | 'not-active' | 'unreliable' | 'error' : 'error' };
  if (answer.ok !== true || typeof answer.world !== 'object' || answer.world === null) return error;
  const world = answer.world as Record<string, unknown>;
  const text = (field: unknown, max: number): field is string => typeof field === 'string' && field.length > 0 && field.length <= max;
  if (!text(world.seedCode, 2000) || !text(world.masterSeed, 200) || !text(world.profile, 64) || !STATUSES.includes(world.status as string)) return error;
  const firstViewedAt = typeof world.firstViewedAt === 'string' && !Number.isNaN(Date.parse(world.firstViewedAt)) ? world.firstViewedAt : null;
  const status = world.status as 'UNSPOILED' | 'SPOILED' | 'UNKNOWN';
  // A SPOILED world without a first-view time is not a record this application writes: the card says unavailable rather than guess.
  if (status === 'SPOILED' && firstViewedAt === null) return error;
  return { ok: true, world: { seedCode: world.seedCode, masterSeed: world.masterSeed, profile: world.profile, status, firstViewedAt: status === 'SPOILED' ? firstViewedAt : null, appVersion: typeof world.appVersion === 'string' ? world.appVersion.slice(0, 32) : null } };
}
