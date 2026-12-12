import { useTranslation } from 'react-i18next';
import type { ChallengeOverlayView } from '@ds1tr/contracts';

/**
 * The card of the Challenge Overlay (docs/CHALLENGE_OVERLAY.md). One drawing, used by the overlay window and by the preview in the settings. It only draws what the main process computed;
 * it decides nothing (the status and the identifier are already in the view) and shows no secret.
 */
export function ChallengeOverlayCard({ view }: { view: ChallengeOverlayView }) {
  const { t, i18n } = useTranslation();
  const world = view.world;
  const when = world?.firstViewedAt ? new Date(world.firstViewedAt).toLocaleDateString(i18n.language, { year: 'numeric', month: 'short', day: 'numeric' }) : null;
  return (
    <div className={`overlay-card${view.kind === 'unavailable' ? ' overlay-card-unavailable' : ''}${world?.idKind === 'full' ? ' overlay-card-full' : ''}`} style={{ background: `rgba(10, 13, 19, ${view.backgroundOpacity})` }} role="status">
      {view.kind === 'world' && world ? (
        <>
          <div className="overlay-title">{world.title}</div>
          <div className="overlay-line"><span>{t('app.overlay.seedLabel')}</span><strong>{world.masterSeed}</strong></div>
          {world.idKind === 'full'
            ? <div className="overlay-id-block"><span>{t('app.overlay.idFull')}</span><strong className="overlay-id overlay-id-full">{world.id}</strong></div>
            : <div className="overlay-line"><span>{t('app.overlay.idCompact')}</span><strong className="overlay-id">{world.id}</strong></div>}
          <div className="overlay-line"><span>{world.profile}</span>
            <strong className={`overlay-status overlay-status-${world.status}`}>{t(`hints.integrity.badge.${world.status}`)}</strong></div>
          {when && <div className="overlay-sub">{t('hints.integrity.firstViewed', { when })}</div>}
        </>
      ) : (
        <>
          <div className="overlay-title">{t('app.overlay.title')}</div>
          <div className="overlay-sub">{t('app.overlay.unavailable')}</div>
        </>
      )}
    </div>
  );
}
