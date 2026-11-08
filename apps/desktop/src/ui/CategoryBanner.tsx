import { BANNER_ART, BANNER_FOCUS } from './art';
import type { BannerId } from './layout';

/**
 * THE header of every category (one component for all of them; the six tabs and the Progress group differ only in the art they pass): the illustration on the left, the title and
 * the one-line description in the middle, the ruins backdrop on the right. The text is drawn here, never baked into a picture, so both languages, scaling and screen readers work.
 * Cropping on narrow windows is CSS (`.category-banner`: the illustration is dropped first, the backdrop keeps its anchor), per-category anchors are `BANNER_FOCUS`.
 */
export function CategoryBanner({ id, title, note, compact = false }: { id: BannerId; title: string; note: string; compact?: boolean }) {
  const art = BANNER_ART[id];
  const focus = BANNER_FOCUS[id];
  const style = { ['--artwork-position' as string]: focus?.artwork ?? 'center', ['--backdrop-position' as string]: focus?.backdrop ?? 'right center' };
  return (
    <header className={`category-banner${compact ? ' is-compact' : ''}`} data-banner={id} style={style}>
      <span className="banner-artwork" style={{ backgroundImage: art.artwork ? `url(${art.artwork})` : undefined }} aria-hidden="true" />
      <span className="banner-backdrop" style={{ backgroundImage: art.backdrop ? `url(${art.backdrop})` : undefined }} aria-hidden="true" />
      <div className="banner-text">{compact ? <h3>{title}</h3> : <h2>{title}</h2>}<p>{note}</p></div>
    </header>
  );
}
