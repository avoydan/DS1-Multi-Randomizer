import type { OverlayAnchor, OverlayLayout } from '@ds1tr/contracts';

/**
 * Where the Challenge Overlay card goes, as pure geometry (docs/CHALLENGE_OVERLAY.md). All rectangles are in PHYSICAL screen pixels (what the window tracker reports for the CLIENT area of
 * the game window: no frame, no title bar, never the whole monitor). The caller converts the result to the device-independent units Electron wants with `screen.screenToDipRect` and gives the
 * card its zoom (`scale`), so the text is laid out again at the new size instead of a bitmap being stretched.
 *
 * The position is an anchor corner plus two offsets in percent of the room the card has left inside the client area:
 *
 *   availableX = max(0, W - w)            availableY = max(0, H - h)
 *   LEFT:   x = availableX * px           RIGHT:  x = availableX * (1 - px)
 *   TOP:    y = availableY * py           BOTTOM: y = availableY * (1 - py)
 *
 * (px, py = the offsets / 100; w, h = the card after the DPI factor and the scale). 0 is at the chosen edge, 100 at the opposite one, so the card never leaves the client area. A card larger
 * than the client area is shrunk to fit (it is only hidden when the client area is degenerate or the card would have to shrink below `MIN_SHRINK` of its size).
 */
export interface Rect { x: number; y: number; width: number; height: number }

export const MIN_SHRINK = 0.25;

/**
 * The size of the card at 100% in device-independent pixels. The window, the placement and the settings preview are all sized from this one function, so the card is exactly as large as its
 * content needs (the CSS of the card uses the same paddings and line heights, and a test pins them): nothing is clipped, whatever the layout and whatever is shown. The full Seed Code
 * (about 150 characters, wrapped over several lines) gets as many lines as its length needs, counted with a character width wider than any monospace font the card can fall back to.
 */
export type OverlayContent = 'world' | 'seed' | 'none';
interface LayoutSpec { width: number; padX: number; padY: number; border: number; /** the name of the application has a row of its own */ stackedHead: boolean }
const LAYOUT_SPECS: Readonly<Record<OverlayLayout, LayoutSpec>> = {
  horizontal: { width: 380, padX: 10, padY: 7, border: 1, stackedHead: false },
  vertical: { width: 232, padX: 10, padY: 7, border: 1, stackedHead: true },
  minimal: { width: 232, padX: 6, padY: 4, border: 0, stackedHead: true },
};
export const ROW_HEIGHT = 17;
export const SEED_LINE_HEIGHT = 13;
export const MESSAGE_HEIGHT = 30;
export const ROW_GAP = 3;
/** The widest a character of the Seed Code (11px monospace) can be, in pixels, and how many characters the label before it takes (the label is on the first line of the code). */
export const SEED_CHAR_WIDTH = 6.7;
export const SEED_LABEL_CHARS = 28;
/** The tags of the active randomizers: a pill is 18 px high and the pills wrap with 4 px between the lines. The horizontal card has room for one line; the narrow cards for one line of up to two tags and two lines for more. */
export const TAG_HEIGHT = 18;
export const TAG_LINE_GAP = 4;
const tagLines = (layout: OverlayLayout, tagCount: number): number => (tagCount <= 0 ? 0 : layout === 'horizontal' || tagCount <= 2 ? 1 : 2);

export function cardSize(layout: OverlayLayout, content: OverlayContent, seedLength: number, tagCount = 0): { width: number; height: number } {
  const spec = LAYOUT_SPECS[layout] ?? LAYOUT_SPECS.horizontal;
  const inner = spec.width - 2 * spec.border - 2 * spec.padX;
  const rows: number[] = spec.stackedHead ? [ROW_HEIGHT, ROW_HEIGHT] : [ROW_HEIGHT];
  if (content === 'none') {
    // The name and the version (one row, or two in the stacked layouts), then the message that says why there is nothing to show.
    rows.push(MESSAGE_HEIGHT);
  }
  // The generation date is always there (a date, or the words that there is no data), in every layout, so it is a row of its own whatever the identifier is.
  if (content !== 'none') rows.push(ROW_HEIGHT);
  if (content === 'world') rows.push(ROW_HEIGHT);
  if (content === 'seed') {
    const perLine = Math.max(1, Math.floor(inner / SEED_CHAR_WIDTH));
    rows.push(Math.max(1, Math.ceil((SEED_LABEL_CHARS + Math.max(0, seedLength)) / perLine)) * SEED_LINE_HEIGHT);
  }
  const lines = content === 'none' ? 0 : tagLines(layout, tagCount);
  if (lines > 0) rows.push(lines * TAG_HEIGHT + (lines - 1) * TAG_LINE_GAP);
  const height = 2 * spec.border + 2 * spec.padY + rows.reduce((sum, row) => sum + row, 0) + ROW_GAP * (rows.length - 1);
  return { width: spec.width, height };
}

/** The default card: the vertical layout with the Seed Fingerprint. */
export const BASE_CARD = cardSize('vertical', 'world', 0);

export interface PlacementInput {
  clientRect: Rect;
  anchor: OverlayAnchor;
  /** 0..100 (percent), measured from the anchor's side towards the inside. */
  offsetX: number;
  offsetY: number;
  /** 50..200 (percent) */
  scalePercent: number;
  /** DPI scale of the monitor the client area is on: 1, 1.25, 1.5, 2 ... */
  scaleFactor: number;
  /** The card at 100% (`cardSize`); the default is the vertical card with the Seed Fingerprint. */
  base?: { width: number; height: number };
}

export type Placement = { visible: true; rect: Rect; scale: number } | { visible: false; reason: 'no-client-area' | 'too-small' };

const valid = (value: number): boolean => Number.isFinite(value);
const fraction = (percent: number): number => (valid(percent) ? Math.min(1, Math.max(0, percent / 100)) : 0);

export function computeOverlayPlacement(input: PlacementInput): Placement {
  const { clientRect: client } = input;
  if (![client.x, client.y, client.width, client.height].every(valid) || client.width <= 0 || client.height <= 0) return { visible: false, reason: 'no-client-area' };
  const dpi = valid(input.scaleFactor) && input.scaleFactor > 0 ? input.scaleFactor : 1;
  const requested = (valid(input.scalePercent) && input.scalePercent > 0 ? input.scalePercent : 100) / 100;
  const base = input.base ?? BASE_CARD;
  const fullWidth = base.width * dpi * requested;
  const fullHeight = base.height * dpi * requested;
  const fit = Math.min(1, client.width / fullWidth, client.height / fullHeight);
  if (fit < MIN_SHRINK) return { visible: false, reason: 'too-small' };
  const width = Math.min(client.width, Math.max(1, Math.round(fullWidth * fit)));
  const height = Math.min(client.height, Math.max(1, Math.round(fullHeight * fit)));
  const availableX = Math.max(0, client.width - width);
  const availableY = Math.max(0, client.height - height);
  const px = fraction(input.offsetX);
  const py = fraction(input.offsetY);
  const right = input.anchor === 'top-right' || input.anchor === 'bottom-right';
  const bottom = input.anchor === 'bottom-left' || input.anchor === 'bottom-right';
  const x = Math.round(client.x + availableX * (right ? 1 - px : px));
  const y = Math.round(client.y + availableY * (bottom ? 1 - py : py));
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
