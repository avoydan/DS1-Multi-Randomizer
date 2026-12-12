import { useTranslation } from 'react-i18next';
import type { ChallengeOverlayView } from '@ds1tr/contracts';

/**
 * The card of the Challenge Overlay (docs/CHALLENGE_OVERLAY.md). One drawing, used by the overlay window and by the preview in the settings. It only draws what the main process computed;
 * it decides nothing (the status and the token are already in the view) and shows no secret. The status is told by its text first and by its colour second.
 */
export function ChallengeOverlayCard({ view }: { view: ChallengeOverlayView }) {
  const { t } = useTranslation();
  const world = view.world;
  const style = { background: `rgba(10, 13, 19, ${view.backgroundOpacity})` };
  if (view.kind !== 'world' || !world) {
    return <div className="overlay-card overlay-card-unavailable" style={style} role="status"><span className="overlay-dot overlay-status-UNKNOWN" aria-hidden="true" /><span className="overlay-unavailable">{t('app.overlay.unavailable')}</span></div>;
  }
  const full = world.idKind === 'full';
  return (
    <div className={`overlay-card${full ? ' overlay-card-full' : ''}`} style={style} role="status">
      <div className="overlay-head">
        <span className={`overlay-status overlay-status-${world.status}`}><span className="overlay-dot" aria-hidden="true" /><strong>{t(`hints.integrity.badge.${world.status}`)}</strong></span>
        <span className="overlay-version">v{world.appVersion}</span>
      </div>
      <div className={`overlay-token${full ? ' overlay-token-full' : ''}`}><span className="overlay-token-label">{t('app.overlay.tokenLabel')}:</span> <strong className="overlay-id">{world.id}</strong></div>
    </div>
  );
}
