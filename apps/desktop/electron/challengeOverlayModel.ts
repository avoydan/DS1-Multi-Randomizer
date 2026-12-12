import { createHash } from 'node:crypto';
import type { AppliedWorldResult, ChallengeOverlaySettings, ChallengeOverlayView, OverlayPreviewResult, OverlayTag } from '@ds1tr/contracts';
import { cardSize, computeOverlayPlacement } from './challengeOverlayGeometry.js';

/**
 * What the Challenge Overlay card shows, as pure functions (docs/CHALLENGE_OVERLAY.md). No clock, no file and no process is read here: the caller passes the time and the world.
 */

/** How long an answer is trusted when no newer one arrives: 1.5 refresh intervals, so a missed refresh (never a failed one: that shows "unavailable" at once) cannot leave an old status up for long. */
export const WORLD_TTL_MS = 90 * 1000;
/** The longest Seed Code the card shows (real codes are about 150 characters; the card grows with the code). A longer one is replaced by the compact World ID, labeled as such, never cut off. */
export const FULL_ID_MAX_LENGTH = 300;
export const BASE32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** The fixed order of the tags on the card. */
export const TAG_ORDER: readonly OverlayTag[] = ['items', 'enemies', 'bosses', 'fog'];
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

/** Earlier than any world this application could have generated, and how far ahead of the clock a time may be: the same bounds the backend applies (`reliableGeneratedAt`). */
const GENERATED_AT_MIN = Date.parse('2018-01-01T00:00:00Z');
const GENERATED_AT_MAX_AHEAD_MS = 24 * 60 * 60 * 1000;

/**
 * The generation time of the applied world as `YYYY-MM-DD HH:mm` in the LOCAL time zone of this computer (the same text in every language), or `null` when there is no reliable time: the card
 * then says there is no data. The time itself is the world's own record (never the Apply time, the start of the game or the clock); `now` is only used to reject a time from the future.
 */
export function formatGeneratedAt(iso: string | null | undefined, now: number): string | null {
  if (typeof iso !== 'string') return null;
  const time = Date.parse(iso);
  if (!Number.isFinite(time) || time < GENERATED_AT_MIN || time > now + GENERATED_AT_MAX_AHEAD_MS) return null;
  const date = new Date(time);
  const two = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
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
  const base = { backgroundOpacity: settings.backgroundOpacity / 100, scale: settings.scale / 100, appVersion: input.appVersion, layout: settings.layout };
  const unavailable = (reason: ChallengeOverlayView['reason']): ChallengeOverlayView => ({ kind: 'unavailable', reason, world: null, size: cardSize(settings.layout, 'none', 0), ...base });
  if (!world || input.fetchedAt === null) return unavailable('error');
  if (!world.ok && (world.reason === 'none' || world.reason === 'not-active')) return null;
  if (!world.ok) return unavailable(world.reason);
  if (input.now - input.fetchedAt > (input.ttlMs ?? WORLD_TTL_MS) || input.now < input.fetchedAt) return unavailable('stale');
  const applied = world.world;
  // A Seed Code too long to show whole is never cut: the card shows the World ID instead.
  const seedFits = applied.seedCode.length <= FULL_ID_MAX_LENGTH;
  const id = settings.idMode === 'seed' && seedFits ? { kind: 'seed' as const, value: applied.seedCode } : { kind: 'world' as const, value: compactWorldId(applied.seedCode) };
  // The tags come from the applied world's own record, never from the settings being edited; unknown means no tags.
  const tags = settings.showRandomizers && applied.activeRandomizers ? TAG_ORDER.filter((tag) => applied.activeRandomizers?.[tag] === true) : [];
  return {
    kind: 'world', reason: null, ...base, world: { status: applied.status, id, tags, generated: formatGeneratedAt(applied.generatedAt, input.now) },
    size: cardSize(settings.layout, id.kind, id.kind === 'seed' ? id.value.length : 0, tags.length),
  };
}

/** The sample world of the settings preview: an invented Seed Code of a realistic length (about 150 characters), clearly not the person's. */
export const PREVIEW_SEED_CODE = `DS1TR1-${'PREVIEW0-SAMPLE00-NOT0A0W0-0RLD0000-'.repeat(4)}EXAMPLE0`;

/** A sample card for the settings preview: an invented world, never the applied one. */
export function previewView(settings: ChallengeOverlaySettings, now: number, appVersion: string, status: 'UNSPOILED' | 'SPOILED' | 'UNKNOWN' = 'UNSPOILED'): ChallengeOverlayView {
  const view = buildOverlayView({
    settings, now, appVersion, fetchedAt: now,
    world: { ok: true, world: { seedCode: PREVIEW_SEED_CODE, masterSeed: 'preview-seed', profile: 'ds1tr-gen-v7', status, firstViewedAt: status === 'SPOILED' ? new Date(now).toISOString() : null, generatedAt: new Date(now).toISOString(), appVersion, activeRandomizers: { items: true, enemies: true, bosses: true, fog: true } } },
  });
  return view as ChallengeOverlayView;
}

/** The sample game areas of the preview, in pixels at 100% DPI. */
export const PREVIEW_AREAS = { '16:9': { width: 1920, height: 1080 }, '16:10': { width: 1920, height: 1200 }, '21:9': { width: 2560, height: 1080 } } as const;

/**
 * The preview of the settings page: the card and where THE SAME placement code that positions the real overlay puts it inside a sample game area. Pure: it starts no tracker, no window and loads
 * no native code, so it works while the game is not running.
 */
export function buildOverlayPreview(settings: ChallengeOverlaySettings, ratio: keyof typeof PREVIEW_AREAS, status: 'UNSPOILED' | 'SPOILED' | 'UNKNOWN', now: number, appVersion: string): OverlayPreviewResult {
  const area = PREVIEW_AREAS[ratio] ?? PREVIEW_AREAS['16:9'];
  const view = previewView(settings, now, appVersion, status);
  const placement = computeOverlayPlacement({
    clientRect: { x: 0, y: 0, width: area.width, height: area.height }, anchor: settings.anchor, offsetX: settings.offsetX, offsetY: settings.offsetY,
    scalePercent: settings.scale, scaleFactor: 1, base: view.size,
  });
  return {
    view: { ...view, scale: placement.visible ? placement.scale : view.scale }, area: { ...area },
    placement: placement.visible ? { visible: true, x: placement.rect.x, y: placement.rect.y, width: placement.rect.width, height: placement.rect.height, scale: placement.scale } : placement,
  };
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
  // A time that is not a date is no time at all (the card says so); it never turns the whole answer into an error.
  const generatedAt = typeof world.generatedAt === 'string' && world.generatedAt.length <= 64 && !Number.isNaN(Date.parse(world.generatedAt)) ? world.generatedAt : null;
  const active = typeof world.activeRandomizers === 'object' && world.activeRandomizers !== null && !Array.isArray(world.activeRandomizers) ? world.activeRandomizers as Record<string, unknown> : null;
  const activeRandomizers = active && TAG_ORDER.every((tag) => typeof active[tag] === 'boolean') ? { items: active.items === true, enemies: active.enemies === true, bosses: active.bosses === true, fog: active.fog === true } : undefined;
  return { ok: true, world: { ...(activeRandomizers ? { activeRandomizers } : {}), generatedAt, seedCode: world.seedCode, masterSeed: world.masterSeed, profile: world.profile, status, firstViewedAt: status === 'SPOILED' ? firstViewedAt : null, appVersion: typeof world.appVersion === 'string' ? world.appVersion.slice(0, 32) : null } };
}
