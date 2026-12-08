import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { placeOverlay } from './overlay';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The accessible name of the trigger button. */
  label: string;
  /** The look of the trigger button (`icon-button`, `secondary`). */
  triggerClassName?: string;
  /** The content of the trigger button: an icon or a character. */
  trigger: ReactNode;
  /** The items: `<button role="menuitem">` elements. They close the menu themselves (`onOpenChange(false)`) when they act. */
  children: ReactNode;
}

const sameStyle = (a: CSSProperties | null, b: CSSProperties): boolean => a !== null && a.left === b.left && a.top === b.top && a.maxWidth === b.maxWidth && a.maxHeight === b.maxHeight;

/**
 * THE popup menu of the application (the Seed "…" menu in both states of the run panel, the "…" menu of every history entry). One positioning model (`ui/overlay.ts`):
 * the menu is rendered in a portal on the document body with `position: fixed`, so its place never takes part in the width of the document; it opens below the trigger,
 * flips to the left / above when there is no room, is shifted to stay 8px inside the window, is never wider than the window (its text wraps) and scrolls inside itself if it
 * is taller than the window. It follows its trigger while the page scrolls or the window is resized, and closes on Escape or a click outside.
 */
export function PopupMenu({ open, onOpenChange, label, triggerClassName, trigger, children }: Props) {
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  const [style, setStyle] = useState<CSSProperties | null>(null);

  const place = useCallback(() => {
    const anchor = button.current;
    const popup = menu.current;
    if (!anchor || !popup) return;
    const box = anchor.getBoundingClientRect();
    // The natural height: the content height even when a max-height is applied; the width is `max-content` (independent of the position), borders included.
    const size = { width: popup.offsetWidth, height: popup.scrollHeight + (popup.offsetHeight - popup.clientHeight) };
    const result = placeOverlay({
      trigger: { left: box.left, top: box.top, width: box.width, height: box.height },
      size,
      viewport: { width: document.documentElement.clientWidth, height: window.innerHeight },
      margin: 8,
      gap: 4,
    });
    const next: CSSProperties = { left: result.left, top: result.top, maxWidth: result.maxWidth, maxHeight: result.maxHeight };
    setStyle((current) => (sameStyle(current, next) ? current : next));
  }, []);

  // Before the first paint of an open menu (and after every change of its content): measure and place, so it is never seen in a wrong place.
  useLayoutEffect(() => {
    if (open) place();
    else setStyle(null);
  });

  useEffect(() => {
    if (!open) return undefined;
    const close = (focusTrigger: boolean) => { onOpenChange(false); if (focusTrigger) button.current?.focus(); };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && (menu.current?.contains(target) || button.current?.contains(target))) return;
      close(false);
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') close(true); };
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
    if (menu.current) observer?.observe(menu.current);
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      observer?.disconnect();
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, onOpenChange, place]);

  return (
    <>
      <button ref={button} type="button" className={triggerClassName} aria-label={label} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => onOpenChange(!open)}>{trigger}</button>
      {open && createPortal(
        <div ref={menu} id={id} className="menu" role="menu" style={{ ...(style ?? { left: 0, top: 0, visibility: 'hidden' }) }}>{children}</div>,
        document.body,
      )}
    </>
  );
}
