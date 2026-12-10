import type { OverlayPosition } from '@ds1tr/contracts';

/**
 * Where the Challenge Overlay card goes, as pure geometry (docs/CHALLENGE_OVERLAY.md). All rectangles are in PHYSICAL screen pixels (what the window tracker reports for the CLIENT area of
 * the game window). The caller converts the result to the device-independent units Electron wants with `screen.screenToDipRect` and gives the card its zoom (`scale`).
 *
 * Rules: the position is relative to the client area, never to a monitor; the card keeps `margin` from the client edges; a card that does not fit shrinks (never below `MIN_SHRINK`
 * of its size) and is hidden when even that does not fit; the DPI scale of the monitor the game is on makes the card the same size relative to the game on every monitor.
 */
export interface Rect { x: number; y: number; width: number; height: number }

/** The card at 100% in device-independent pixels. The full Seed Code (about 150 characters, wrapped over several lines) needs a taller card than the compact World ID. */
export const BASE_CARDS = { compact: { width: 288, height: 128 }, full: { width: 320, height: 200 } } as const;
export const BASE_CARD = BASE_CARDS.compact;
export type CardKind = keyof typeof BASE_CARDS;
export const MARGIN_DIP = 12;
export const MIN_SHRINK = 0.6;

export interface PlacementInput {
  clientRect: Rect;
  position: OverlayPosition;
  /** 75..150 */
  sizePercent: number;
  /** DPI scale of the monitor the client area is on: 1, 1.25, 1.5, 2 ... */
  scaleFactor: number;
  /** Which card is drawn (default compact). */
  card?: CardKind;
}

export type Placement = { visible: true; rect: Rect; scale: number } | { visible: false; reason: 'no-client-area' | 'too-small' };

const FRACTION: Record<OverlayPosition, { x: number; y: number }> = {
  'top-left': { x: 0, y: 0 }, 'top-center': { x: 0.5, y: 0 }, 'top-right': { x: 1, y: 0 },
  'middle-left': { x: 0, y: 0.5 }, center: { x: 0.5, y: 0.5 }, 'middle-right': { x: 1, y: 0.5 },
  'bottom-left': { x: 0, y: 1 }, 'bottom-center': { x: 0.5, y: 1 }, 'bottom-right': { x: 1, y: 1 },
};

const valid = (value: number): boolean => Number.isFinite(value);

export function computeOverlayPlacement(input: PlacementInput): Placement {
  const { clientRect: client } = input;
  if (![client.x, client.y, client.width, client.height].every(valid) || client.width <= 0 || client.height <= 0) return { visible: false, reason: 'no-client-area' };
  const dpi = valid(input.scaleFactor) && input.scaleFactor > 0 ? input.scaleFactor : 1;
  const requested = (valid(input.sizePercent) && input.sizePercent > 0 ? input.sizePercent : 100) / 100;
  const margin = MARGIN_DIP * dpi;
  const availableWidth = client.width - 2 * margin;
  const availableHeight = client.height - 2 * margin;
  const base = BASE_CARDS[input.card ?? 'compact'] ?? BASE_CARDS.compact;
  const fullWidth = base.width * dpi * requested;
  const fullHeight = base.height * dpi * requested;
  if (availableWidth <= 0 || availableHeight <= 0) return { visible: false, reason: 'too-small' };
  const fit = Math.min(1, availableWidth / fullWidth, availableHeight / fullHeight);
  if (fit < MIN_SHRINK) return { visible: false, reason: 'too-small' };
  const width = Math.round(fullWidth * fit);
  const height = Math.round(fullHeight * fit);
  const fraction = FRACTION[input.position] ?? FRACTION['top-right'];
  const x = Math.round(client.x + margin + fraction.x * (availableWidth - width));
  const y = Math.round(client.y + margin + fraction.y * (availableHeight - height));
  return { visible: true, rect: { x, y, width, height }, scale: requested * fit };
}

/** A monitor in PHYSICAL screen pixels (the same space as the client rectangle of the game window) with its DPI scale. */
export interface MonitorInfo { bounds: Rect; scaleFactor: number }

const overlapArea = (a: Rect, b: Rect): number => {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return width > 0 && height > 0 ? width * height : 0;
};

/**
 * The DPI scale of the monitor a window belongs to: the one that holds the LARGEST part of it (the rule Windows itself uses for a window that straddles two monitors), the first of equal parts.
 * A window that is on no monitor takes the monitor nearest to its centre. No monitor known: 1.
 */
export function monitorScaleAt(rect: Rect, monitors: readonly MonitorInfo[]): number {
  const usable = monitors.filter((monitor) => Number.isFinite(monitor.scaleFactor) && monitor.scaleFactor > 0 && [monitor.bounds.x, monitor.bounds.y, monitor.bounds.width, monitor.bounds.height].every(Number.isFinite));
  if (usable.length === 0) return 1;
  let best = usable[0];
  let bestArea = -1;
  for (const monitor of usable) {
    const area = overlapArea(rect, monitor.bounds);
    if (area > bestArea) { best = monitor; bestArea = area; }
  }
  if (bestArea > 0) return best.scaleFactor;
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  const distance = (monitor: MonitorInfo): number => {
    const dx = Math.max(monitor.bounds.x - cx, 0, cx - (monitor.bounds.x + monitor.bounds.width));
    const dy = Math.max(monitor.bounds.y - cy, 0, cy - (monitor.bounds.y + monitor.bounds.height));
    return dx * dx + dy * dy;
  };
  return usable.reduce((nearest, monitor) => (distance(monitor) < distance(nearest) ? monitor : nearest)).scaleFactor;
}
