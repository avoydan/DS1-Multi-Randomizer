import { useTranslation } from 'react-i18next';
import type { ChallengeOverlayView, OverlayTag } from '@ds1tr/contracts';

/** The names of the tags are the chips of the run history (the same words in the same 24 languages). */
const TAG_KEY = { items: 'common.chips.items', enemies: 'common.chips.enemies', bosses: 'common.chips.bosses', fog: 'common.chips.fog' } as const satisfies Record<OverlayTag, string>;

/** The product name the card always shows (a proper name: it is not translated). */
export const OVERLAY_PRODUCT_NAME = 'DS1 MULTI RANDOMIZER';

/**
 * The card of the Challenge Overlay (docs/CHALLENGE_OVERLAY.md). One drawing, used by the overlay window and by the preview in the settings. It only draws what the main process computed;
 * it decides nothing (the status, the identifiers, the layout and the size are already in the view) and shows no secret. The status is told by its text first and by its colour second.
 * Whatever the layout, the card shows the name, the version, the status and the identifiers; the size comes from the view, computed for exactly this content, so nothing is clipped.
 */
export function ChallengeOverlayCard({ view }: { view: ChallengeOverlayView }) {
  const { t } = useTranslation();
  const world = view.world;
  const minimal = view.layout === 'minimal';
  const stacked = view.layout !== 'horizontal';
  const style = { width: view.size.width, height: view.size.height, ...(minimal ? {} : { background: `rgba(10, 13, 19, ${view.backgroundOpacity})` }) };
  const className = `overlay-card overlay-layout-${view.layout}`;
  const name = <strong className="overlay-name">{OVERLAY_PRODUCT_NAME}</strong>;
  const version = <span className="overlay-version">v{view.appVersion}</span>;
  if (view.kind !== 'world' || !world) {
    return (
      <div className={`${className} overlay-card-unavailable`} style={style} role="status">
        {stacked ? <>{name}{version}</> : <div className="overlay-head"><span className="overlay-title">{name}{version}</span></div>}
        <span className="overlay-unavailable"><span className="overlay-dot overlay-status-UNKNOWN" aria-hidden="true" /> {t('app.overlay.unavailable')}</span>
      </div>
    );
  }
  const status = <span className={`overlay-status overlay-status-${world.status}`}><span className="overlay-dot" aria-hidden="true" /><strong>{t(`hints.integrity.badge.${world.status}`)}</strong></span>;
  return (
    <div className={className} style={style} role="status">
      {stacked
        ? <>{name}<div className="overlay-head">{status}{version}</div></>
        : <div className="overlay-head"><span className="overlay-title">{name}{version}</span>{status}</div>}
      {world.tags.length > 0 && <div className="overlay-tags">{world.tags.map((tag) => <span key={tag} className="overlay-tag">{t(TAG_KEY[tag])}</span>)}</div>}
      {/* Always shown, in every layout: the generation date of the world, or the words that there is no data (never an invented date). */}
      <div className="overlay-generated">{world.generated ? t('app.overlay.generated', { date: world.generated }) : t('app.overlay.generatedUnknown')}</div>
      {world.id.kind === 'world'
        ? <div className="overlay-id-row"><span className="overlay-id-label">{t('app.overlay.idCompact')}:</span> <strong className="overlay-id">{world.id.value}</strong></div>
        : <div className="overlay-id-row overlay-id-seed"><span className="overlay-id-label">{t('app.overlay.idFull')}:</span> <strong className="overlay-id">{world.id.value}</strong></div>}
    </div>
  );
}
