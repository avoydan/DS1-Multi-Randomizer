import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  DEFAULT_CHALLENGE_OVERLAY_SETTINGS, OVERLAY_ANCHORS, OVERLAY_ID_MODES, OVERLAY_LAYOUTS, OVERLAY_OFFSET_MAX, OVERLAY_OFFSET_MIN, OVERLAY_OFFSET_STEP, OVERLAY_OPACITY_MAX, OVERLAY_OPACITY_MIN, OVERLAY_PREVIEW_RATIOS,
  OVERLAY_SCALE_MAX, OVERLAY_SCALE_MIN, OVERLAY_SCALE_STEP,
  type ChallengeOverlayCapabilities, type ChallengeOverlaySettings, type OverlayAnchor, type OverlayIdMode, type OverlayLayout, type OverlayPreviewRatio, type OverlayPreviewResult,
} from '@ds1tr/contracts';
import { ChallengeOverlayCard } from './ChallengeOverlayCard';

type State = { settings: ChallengeOverlaySettings; capabilities: ChallengeOverlayCapabilities };
/** Changes are sent to the main process at most this often while a slider moves; the main process writes the file later still (once the movement stops). */
const SEND_INTERVAL_MS = 90;
const CORNER_KEY = { 'top-left': 'app.overlay.cornerTopLeft', 'top-right': 'app.overlay.cornerTopRight', 'bottom-left': 'app.overlay.cornerBottomLeft', 'bottom-right': 'app.overlay.cornerBottomRight' } as const satisfies Record<OverlayAnchor, string>;

const ID_MODE_KEY = { world: 'app.overlay.idWorld', seed: 'app.overlay.idSeed' } as const satisfies Record<OverlayIdMode, string>;
const LAYOUT_KEY = { horizontal: 'app.overlay.layoutHorizontal', vertical: 'app.overlay.layoutVertical', minimal: 'app.overlay.layoutMinimal' } as const satisfies Record<OverlayLayout, string>;

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));
const round = (value: number, step: number): number => { const decimals = step < 1 ? 1 : 0; return Number(value.toFixed(decimals)); };

/** A slider with an editable number next to it. The number can be typed freely; it is clamped and rounded when it is complete (on leaving the field), the slider already moves while typing. */
function NumberSlider({ id, label, value, min, max, step, unit, disabled, onChange }: {
  id: string; label: string; value: number; min: number; max: number; step: number; unit: string; disabled: boolean; onChange: (value: number) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? String(value);
  const commit = (raw: string): void => {
    const parsed = Number(raw.replace(',', '.'));
    if (raw.trim() !== '' && Number.isFinite(parsed)) onChange(round(clamp(parsed, min, max), step));
  };
  return (
    <div className="overlay-setting overlay-slider">
      <label className="overlay-setting-label" htmlFor={`${id}-number`}>{label}</label>
      <div className="overlay-slider-row">
        <input type="range" aria-label={label} min={min} max={max} step={step} value={value} disabled={disabled} onChange={(event) => { setText(null); onChange(round(Number(event.target.value), step)); }} />
        <span className="overlay-number">
          <input id={`${id}-number`} type="text" inputMode="decimal" value={shown} disabled={disabled} aria-label={label}
            onChange={(event) => { setText(event.target.value); commit(event.target.value); }}
            onBlur={() => setText(null)} />
          <span aria-hidden="true">{unit}</span>
        </span>
      </div>
    </div>
  );
}

/** The sample game area with a simplified HUD and the card where the overlay would put it: the SAME placement code the real overlay uses (main process), nothing started. */
function OverlayPreview({ result, ratio }: { result: OverlayPreviewResult | null; ratio: OverlayPreviewRatio }) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [factor, setFactor] = useState(0.3);
  useEffect(() => {
    const box = boxRef.current;
    if (!box || !result) return undefined;
    const measure = (): void => { if (box.clientWidth > 0) setFactor(box.clientWidth / result.area.width); };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [result]);
  if (!result) return <div className="overlay-stage" data-ratio={ratio} ref={boxRef} />;
  const { area, placement, view } = result;
  return (
    <div className="overlay-stage" data-ratio={ratio} ref={boxRef} style={{ aspectRatio: `${area.width} / ${area.height}` }}>
      <div className="overlay-stage-area" style={{ width: area.width, height: area.height, transform: `scale(${factor})` }} aria-hidden="true">
        <div className="hud hud-bars"><span className="hud-hp" /><span className="hud-mp" /><span className="hud-stamina" /></div>
        <div className="hud hud-souls">12 345</div>
        <div className="hud hud-slots"><span /><span /><span /><span /></div>
        {placement.visible && (
          <div className="overlay-stage-card" style={{ left: placement.x, top: placement.y, width: placement.width / placement.scale, height: placement.height / placement.scale, transform: `scale(${placement.scale})` }}>
            <ChallengeOverlayCard view={view} />
          </div>
        )}
      </div>
    </div>
  );
}

/** Settings of the Challenge Overlay (an application setting, not part of any world), in "Your game" -> Extras. The window tracker the overlay needs may be missing in a build: then the switch is off and says why. */
export function ChallengeOverlaySettingsCard() {
  const { t } = useTranslation();
  const bridge = window.desktop?.overlay;
  const [state, setState] = useState<State | null>(null);
  const [draft, setDraft] = useState<ChallengeOverlaySettings | null>(null);
  const [ratio, setRatio] = useState<OverlayPreviewRatio>('16:9');
  const [preview, setPreview] = useState<OverlayPreviewResult | null>(null);
  const pending = useRef<Partial<ChallengeOverlaySettings>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let active = true;
    void bridge?.get().then((result) => { if (active && result) { setState(result); setDraft(result.settings); } }).catch(() => undefined);
    return () => { active = false; };
  }, [bridge]);

  const flush = useCallback((): void => {
    timer.current = null;
    const change = pending.current;
    pending.current = {};
    if (!bridge || Object.keys(change).length === 0) return;
    void bridge.set(change).then((next) => {
      if (!next) return;
      setState(next);
      // Nothing newer is waiting: take the settings as the main process holds them (it refuses the switch when the game window cannot be followed).
      if (!timer.current && Object.keys(pending.current).length === 0) setDraft(next.settings);
    }).catch(() => undefined);
  }, [bridge]);
  // Whatever is still waiting when the page is left goes out at once.
  useEffect(() => () => { if (timer.current) { clearTimeout(timer.current); flush(); } }, [flush]);

  const change = useCallback((next: Partial<ChallengeOverlaySettings>): void => {
    setDraft((current) => (current ? { ...current, ...next } : current));
    pending.current = { ...pending.current, ...next };
    if (!timer.current) timer.current = setTimeout(flush, SEND_INTERVAL_MS);
  }, [flush]);

  // The preview is the pure placement of the main process for the values on screen (also the not yet saved ones). It starts nothing.
  useEffect(() => {
    if (!bridge || !draft) return undefined;
    let active = true;
    const id = setTimeout(() => { void bridge.preview({ settings: draft, ratio, status: 'UNSPOILED' }).then((result) => { if (active) setPreview(result); }).catch(() => undefined); }, 40);
    return () => { active = false; clearTimeout(id); };
  }, [bridge, draft, ratio]);

  if (!bridge || !state || !draft) return null;
  const tracking = state.capabilities.tracking;
  // "Restore defaults" is about where and how the card looks: position, scale and background. It leaves the switch, the layout and the identifiers alone.
  const DEFAULT_LOOK = { anchor: DEFAULT_CHALLENGE_OVERLAY_SETTINGS.anchor, offsetX: DEFAULT_CHALLENGE_OVERLAY_SETTINGS.offsetX, offsetY: DEFAULT_CHALLENGE_OVERLAY_SETTINGS.offsetY, scale: DEFAULT_CHALLENGE_OVERLAY_SETTINGS.scale, backgroundOpacity: DEFAULT_CHALLENGE_OVERLAY_SETTINGS.backgroundOpacity };
  const resetPosition = (): void => change(DEFAULT_LOOK);
  const atDefaults = (Object.keys(DEFAULT_LOOK) as Array<keyof typeof DEFAULT_LOOK>).every((key) => draft[key] === DEFAULT_LOOK[key]);

  return (
    <section className="card overlay-settings-card">
      <h2>{t('app.overlay.title')}</h2>
      <p>{t('app.overlay.note')}</p>
      <label className="update-auto">
        <input type="checkbox" role="switch" className="switch" checked={draft.enabled} disabled={!tracking && !draft.enabled} onChange={(event) => { change({ enabled: event.target.checked }); }} />
        <span><strong>{t('app.overlay.enable')}</strong><small>{t('app.overlay.enableDescription')}</small></span>
      </label>
      <p className="overlay-state" role="status">{draft.enabled && tracking ? t('app.overlay.stateOn') : t('app.overlay.stateOff')}</p>
      {state.capabilities.reason === 'unsupported-platform' && <p className="notice" role="note">{t('app.overlay.trackerMissing')}</p>}
      {state.capabilities.reason === 'native-tracker-failed' && <p className="notice" role="alert">{t('app.overlay.trackerFailed', { detail: state.capabilities.detail ?? '?' })}</p>}

      <div className="overlay-config">
        <div className="overlay-controls">
          <div className="overlay-setting">
            <span className="overlay-setting-label" id="overlay-anchor-label">{t('app.overlay.position')}</span>
            <div className="overlay-anchor-grid" role="radiogroup" aria-labelledby="overlay-anchor-label">
              {OVERLAY_ANCHORS.map((anchor) => {
                const name = t(CORNER_KEY[anchor]);
                return (
                  <button key={anchor} type="button" role="radio" aria-checked={draft.anchor === anchor} aria-label={name} title={name} data-anchor={anchor}
                    className={`overlay-anchor${draft.anchor === anchor ? ' selected' : ''}`} onClick={() => { change({ anchor }); }}><span /></button>
                );
              })}
            </div>
          </div>
          <NumberSlider id="overlay-x" label={t('app.overlay.offsetX')} value={draft.offsetX} min={OVERLAY_OFFSET_MIN} max={OVERLAY_OFFSET_MAX} step={OVERLAY_OFFSET_STEP} unit="%" disabled={false} onChange={(offsetX) => { change({ offsetX }); }} />
          <NumberSlider id="overlay-y" label={t('app.overlay.offsetY')} value={draft.offsetY} min={OVERLAY_OFFSET_MIN} max={OVERLAY_OFFSET_MAX} step={OVERLAY_OFFSET_STEP} unit="%" disabled={false} onChange={(offsetY) => { change({ offsetY }); }} />
          <NumberSlider id="overlay-scale" label={t('app.overlay.scale')} value={draft.scale} min={OVERLAY_SCALE_MIN} max={OVERLAY_SCALE_MAX} step={OVERLAY_SCALE_STEP} unit="%" disabled={false} onChange={(scale) => { change({ scale }); }} />
          <div className="overlay-setting">
            <button type="button" className="secondary" disabled={atDefaults} onClick={resetPosition}>{t('app.overlay.resetDefaults')}</button>
          </div>
        </div>

        <div className="overlay-preview-column">
          <h3>{t('app.overlay.preview')}</h3>
          <div className="overlay-sizes" role="radiogroup" aria-label={t('app.overlay.ratio')}>
            {OVERLAY_PREVIEW_RATIOS.map((option) => (
              <button key={option} type="button" role="radio" aria-checked={ratio === option} className={`secondary${ratio === option ? ' selected' : ''}`} onClick={() => setRatio(option)}>{option}</button>
            ))}
          </div>
          <OverlayPreview result={preview} ratio={ratio} />
          <p className="overlay-preview-note">{t('app.overlay.previewNote')}</p>
        </div>
      </div>

      <label className="update-auto overlay-setting">
        <input type="checkbox" role="switch" className="switch" checked={draft.showRandomizers} onChange={(event) => { change({ showRandomizers: event.target.checked }); }} />
        <span><strong>{t('app.overlay.showRandomizers')}</strong></span>
      </label>

      <div className="overlay-setting">
        <span className="overlay-setting-label" id="overlay-layout-label">{t('app.overlay.layout')}</span>
        <div className="overlay-sizes" role="radiogroup" aria-labelledby="overlay-layout-label">
          {OVERLAY_LAYOUTS.map((layout) => (
            <button key={layout} type="button" role="radio" aria-checked={draft.layout === layout} className={`secondary${draft.layout === layout ? ' selected' : ''}`} onClick={() => { change({ layout }); }}>{t(LAYOUT_KEY[layout])}</button>
          ))}
        </div>
      </div>

      <div className="overlay-setting">
        <span className="overlay-setting-label"><span id="overlay-id-label">{t('app.overlay.idMode')}</span> <span className="overlay-info" tabIndex={0} role="img" aria-label={t('app.overlay.idHint')} title={t('app.overlay.idHint')}>?</span></span>
        <div className="overlay-sizes" role="radiogroup" aria-labelledby="overlay-id-label">
          {OVERLAY_ID_MODES.map((mode) => (
            <button key={mode} type="button" role="radio" aria-checked={draft.idMode === mode} className={`secondary${draft.idMode === mode ? ' selected' : ''}`} title={mode === 'seed' ? undefined : t('app.overlay.idHint')} onClick={() => { change({ idMode: mode }); }}>{t(ID_MODE_KEY[mode])}</button>
          ))}
        </div>
      </div>

      <label className="overlay-setting">
        <span className="overlay-setting-label">{t('app.overlay.opacity')}: {draft.backgroundOpacity}%</span>
        <input type="range" min={OVERLAY_OPACITY_MIN} max={OVERLAY_OPACITY_MAX} step={5} value={draft.backgroundOpacity} disabled={draft.layout === 'minimal'} onChange={(event) => { change({ backgroundOpacity: Number(event.target.value) }); }} />
        {draft.layout === 'minimal' && <small className="overlay-preview-note">{t('app.overlay.opacityMinimal')}</small>}
      </label>
    </section>
  );
}

/** The tray option is an application setting: it lives with the other application settings, is independent of the overlay and is the only thing this card owns. */
export function TraySettingsCard() {
  const { t } = useTranslation();
  const bridge = window.desktop?.overlay;
  const [tray, setTray] = useState<boolean | null>(null);
  useEffect(() => {
    let active = true;
    void bridge?.get().then((result) => { if (active && result) setTray(result.settings.tray); }).catch(() => undefined);
    return () => { active = false; };
  }, [bridge]);
  if (!bridge || tray === null) return null;
  return (
    <section className="card">
      <h2>{t('app.views.settings.trayTitle')}</h2>
      <label className="update-auto">
        <input type="checkbox" role="switch" className="switch" checked={tray} onChange={(event) => { const next = event.target.checked; setTray(next); void bridge.set({ tray: next }).catch(() => undefined); }} />
        <span><strong>{t('app.views.settings.trayLabel')}</strong><small>{t('app.views.settings.trayNote')}</small></span>
      </label>
    </section>
  );
}
