import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OVERLAY_OPACITY_MAX, OVERLAY_OPACITY_MIN, OVERLAY_POSITIONS, OVERLAY_SIZES, type ChallengeOverlayCapabilities, type ChallengeOverlaySettings, type ChallengeOverlayView, type OverlayPosition } from '@ds1tr/contracts';
import { ChallengeOverlayCard } from './ChallengeOverlayCard';

type State = { settings: ChallengeOverlaySettings; capabilities: ChallengeOverlayCapabilities };
const ROW = { top: 'top', middle: 'middle', bottom: 'bottom' } as const;
const COLUMN = { left: 'left', center: 'center', right: 'right' } as const;

/** The position as the two words of its row and column (`top-right` -> top, right; `center` -> middle, center). */
function parts(position: OverlayPosition): [keyof typeof ROW, keyof typeof COLUMN] {
  if (position === 'center') return ['middle', 'center'];
  const [row, column] = position.split('-') as [string, string];
  return [row as keyof typeof ROW, column as keyof typeof COLUMN];
}

/** Settings of the Challenge Overlay (an application setting, not part of any world). The window tracker the overlay needs may be missing in a build: then the switch is off and says why. */
export function ChallengeOverlaySettingsCard() {
  const { t } = useTranslation();
  const [state, setState] = useState<State | null>(null);
  const [preview, setPreview] = useState<ChallengeOverlayView | null>(null);
  const [busy, setBusy] = useState(false);
  const bridge = window.desktop?.overlay;

  useEffect(() => {
    let active = true;
    void bridge?.get().then((result) => { if (active && result) setState(result); }).catch(() => undefined);
    return () => { active = false; };
  }, [bridge]);

  const update = useCallback(async (change: Partial<ChallengeOverlaySettings>) => {
    if (!bridge) return;
    setBusy(true);
    try { const next = await bridge.set(change); if (next) setState(next); } catch { /* keep the last saved values */ } finally { setBusy(false); }
  }, [bridge]);

  const settings = state?.settings;
  useEffect(() => {
    if (!bridge || !settings) { setPreview(null); return undefined; }
    let active = true;
    void bridge.preview({}).then((view) => { if (active) setPreview(view); }).catch(() => undefined);
    return () => { active = false; };
  }, [bridge, settings]);

  if (!bridge || !state || !settings) return null;
  const tracking = state.capabilities.tracking;
  const label = (position: OverlayPosition): string => { const [row, column] = parts(position); return t('app.overlay.positionAria', { vertical: t(`app.overlay.${row}`), horizontal: t(`app.overlay.${column}`) }); };

  return (
    <section className="card overlay-settings-card">
      <h2>{t('app.overlay.title')}</h2>
      <p>{t('app.overlay.note')}</p>
      <label className="update-auto">
        <input type="checkbox" role="switch" className="switch" checked={settings.enabled} disabled={busy || (!tracking && !settings.enabled)} onChange={(event) => { void update({ enabled: event.target.checked }); }} />
        <span><strong>{t('app.overlay.enable')}</strong><small>{t('app.overlay.enableDescription')}</small></span>
      </label>
      {state.capabilities.reason === 'unsupported-platform' && <p className="notice" role="note">{t('app.overlay.trackerMissing')}</p>}
      {state.capabilities.reason === 'native-tracker-failed' && <p className="notice" role="alert">{t('app.overlay.trackerFailed', { detail: state.capabilities.detail ?? '?' })}</p>}

      <div className="overlay-setting">
        <span className="overlay-setting-label" id="overlay-position-label">{t('app.overlay.position')}</span>
        <div className="overlay-position-grid" role="radiogroup" aria-labelledby="overlay-position-label">
          {OVERLAY_POSITIONS.map((position) => (
            <button key={position} type="button" role="radio" aria-checked={settings.position === position} aria-label={label(position)} title={label(position)}
              className={`overlay-position${settings.position === position ? ' selected' : ''}`} disabled={busy} onClick={() => { void update({ position }); }}><span /></button>
          ))}
        </div>
      </div>

      <div className="overlay-setting">
        <span className="overlay-setting-label" id="overlay-size-label">{t('app.overlay.size')}</span>
        <div className="overlay-sizes" role="radiogroup" aria-labelledby="overlay-size-label">
          {OVERLAY_SIZES.map((size) => (
            <button key={size} type="button" role="radio" aria-checked={settings.size === size} className={`secondary${settings.size === size ? ' selected' : ''}`} disabled={busy} onClick={() => { void update({ size }); }}>{size}%</button>
          ))}
        </div>
      </div>

      <label className="overlay-setting">
        <span className="overlay-setting-label">{t('app.overlay.opacity')}: {settings.backgroundOpacity}%</span>
        <input type="range" min={OVERLAY_OPACITY_MIN} max={OVERLAY_OPACITY_MAX} step={5} value={settings.backgroundOpacity} disabled={busy} onChange={(event) => { void update({ backgroundOpacity: Number(event.target.value) }); }} />
      </label>

      <div className="overlay-setting">
        <span className="overlay-setting-label" id="overlay-id-label">{t('app.overlay.idMode')}</span>
        <div className="overlay-sizes" role="radiogroup" aria-labelledby="overlay-id-label">
          <button type="button" role="radio" aria-checked={settings.idMode === 'compact'} className={`secondary${settings.idMode === 'compact' ? ' selected' : ''}`} disabled={busy} onClick={() => { void update({ idMode: 'compact' }); }}>{t('app.overlay.idCompact')}</button>
          <button type="button" role="radio" aria-checked={settings.idMode === 'full'} className={`secondary${settings.idMode === 'full' ? ' selected' : ''}`} disabled={busy} onClick={() => { void update({ idMode: 'full' }); }}>{t('app.overlay.idFull')}</button>
        </div>
      </div>

      <label className="update-auto">
        <input type="checkbox" role="switch" className="switch" checked={settings.dynamicWatermark} disabled={busy} onChange={(event) => { void update({ dynamicWatermark: event.target.checked }); }} />
        <span><strong>{t('app.overlay.watermark')}</strong><small>{t('app.overlay.watermarkNote')}</small></span>
      </label>
      <label className="update-auto">
        <input type="checkbox" role="switch" className="switch" checked={settings.tray} disabled={busy || !settings.enabled} onChange={(event) => { void update({ tray: event.target.checked }); }} />
        <span><strong>{t('app.overlay.tray')}</strong><small>{t('app.overlay.trayNote')}</small></span>
      </label>

      <h3>{t('app.overlay.preview')}</h3>
      <p>{t('app.overlay.previewNote')}</p>
      {preview && <div className="overlay-preview"><ChallengeOverlayCard view={preview} /></div>}
    </section>
  );
}
