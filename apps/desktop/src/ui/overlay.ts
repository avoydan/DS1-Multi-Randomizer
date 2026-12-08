/**
 * The one positioning model of every popup of the application (menus, the short help tooltips): collision detection against the visible window.
 *
 * Pure geometry, no DOM: the callers measure the trigger and the popup and apply the answer (`PopupMenu.tsx`, `HelpPanel.tsx`), a test pins the cases
 * (right edge, left edge, bottom edge, a window narrower than the popup). Rules:
 *  - preferred: below the trigger, the popup's start edge aligned with the trigger's start edge (it grows towards the end);
 *  - FLIP: when the preferred side does not fit, the opposite side is used if it fits better (menu opens to the left / above the trigger);
 *  - SHIFT: whatever is left over is clamped, so the popup stays `margin` px inside the window on every side;
 *  - a popup wider or taller than the window is limited (`maxWidth` / `maxHeight`), so it wraps / scrolls inside itself instead of forcing the document wider.
 * All coordinates are viewport coordinates (what `getBoundingClientRect()` returns). The application renders popups with `position: fixed` in a portal,
 * so their position never takes part in the width of the document.
 */
export interface OverlayBox { left: number; top: number; width: number; height: number }

export interface OverlayRequest {
  /** The element the popup belongs to, in viewport coordinates. */
  trigger: OverlayBox;
  /** The natural size of the popup (before any limit). */
  size: { width: number; height: number };
  /** The visible window: `document.documentElement.clientWidth` x `window.innerHeight`. */
  viewport: { width: number; height: number };
  /** The minimum distance from every window edge. */
  margin?: number;
  /** The distance between the trigger and the popup. */
  gap?: number;
  /** `horizontal: 'start'` aligns the popup's left edge with the trigger's left edge (grows to the right); `'end'` aligns the right edges (grows to the left). */
  prefer?: { horizontal?: 'start' | 'end'; vertical?: 'below' | 'above' };
}

export interface OverlayPlacement {
  left: number;
  top: number;
  /** Apply as `max-width` / `max-height` (the popup wraps its text / scrolls inside itself beyond them). */
  maxWidth: number;
  maxHeight: number;
  horizontal: 'start' | 'end';
  vertical: 'below' | 'above';
}

const clamp = (value: number, low: number, high: number): number => Math.min(Math.max(value, low), Math.max(low, high));

export function placeOverlay(request: OverlayRequest): OverlayPlacement {
  const margin = request.margin ?? 8;
  const gap = request.gap ?? 4;
  const { trigger, viewport } = request;
  const maxWidth = Math.max(0, viewport.width - 2 * margin);
  const maxHeight = Math.max(0, viewport.height - 2 * margin);
  const width = Math.min(request.size.width, maxWidth);

  // Horizontal: start-aligned grows right, end-aligned grows left. The side that overflows less wins when the preferred one does not fit.
  const startLeft = trigger.left;
  const endLeft = trigger.left + trigger.width - width;
  const overflowAt = (left: number): number => Math.max(0, margin - left) + Math.max(0, left + width - (viewport.width - margin));
  const wanted = request.prefer?.horizontal ?? 'start';
  const other = wanted === 'start' ? 'end' : 'start';
  const leftOf = (side: 'start' | 'end'): number => (side === 'start' ? startLeft : endLeft);
  const horizontal = overflowAt(leftOf(wanted)) === 0 || overflowAt(leftOf(wanted)) <= overflowAt(leftOf(other)) ? wanted : other;
  const left = clamp(leftOf(horizontal), margin, viewport.width - margin - width);

  // Vertical: the preferred side unless it does not fit and the other side offers a fit or more room; what is left over is shifted into the window.
  const height = Math.min(request.size.height, maxHeight);
  const roomBelow = viewport.height - margin - (trigger.top + trigger.height + gap);
  const roomAbove = trigger.top - gap - margin;
  const fitsBelow = height <= roomBelow;
  const fitsAbove = height <= roomAbove;
  const below = (request.prefer?.vertical ?? 'below') === 'below';
  const vertical: 'below' | 'above' = below
    ? (fitsBelow || (!fitsAbove && roomBelow >= roomAbove) ? 'below' : 'above')
    : (fitsAbove || (!fitsBelow && roomAbove >= roomBelow) ? 'above' : 'below');
  const naturalTop = vertical === 'below' ? trigger.top + trigger.height + gap : trigger.top - gap - height;
  const top = clamp(naturalTop, margin, viewport.height - margin - height);

  return { left, top, maxWidth, maxHeight, horizontal, vertical };
}
