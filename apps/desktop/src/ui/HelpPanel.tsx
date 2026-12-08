import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import type { RandomizerConfig } from '@ds1tr/contracts';
import { settingById, settingState, settingValue } from '@ds1tr/contracts';
import { Icon } from './icons';
import { placeOverlay } from './overlay';
import { helpChoiceKey, helpKey, settingChoiceKey, settingLabelKey, useTx } from './text';

/**
 * Contextual help (docs/SETTINGS_INVENTORY.md). The help of an option is read from the translation resources by its setting id; this file only decides how it is shown.
 * Opening or closing help is interface state: it never touches the configuration.
 */
interface HelpState { openId: string | null; open: (id: string) => void; toggle: (id: string) => void; close: () => void }
const HelpContext = createContext<HelpState>({ openId: null, open: () => undefined, toggle: () => undefined, close: () => undefined });
export const useHelp = (): HelpState => useContext(HelpContext);

export function HelpProvider({ children }: { children: ReactNode }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const value = useMemo<HelpState>(() => ({
    openId,
    open: (id) => setOpenId(id),
    toggle: (id) => setOpenId((current) => (current === id ? null : id)),
    close: () => setOpenId(null),
  }), [openId]);
  return <HelpContext.Provider value={value}>{children}</HelpContext.Provider>;
}

/**
 * The `?` next to an option: hover or keyboard focus shows the short explanation, a click (or Enter / Space) opens the full panel. It stays usable on a disabled option.
 * The short explanation is a popup like the menus: rendered in a portal with `position: fixed` and placed by `ui/overlay.ts` (opens below the `?`, flips left / above when
 * there is no room, stays 8px inside the window), so it can neither widen the document nor be cut off by a card.
 */
export function HelpButton({ id }: { id: string }) {
  const { tx } = useTx();
  const help = useHelp();
  const open = help.openId === id;
  const name = tx(settingLabelKey(id));
  const anchor = useRef<HTMLButtonElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(false);
  const [style, setStyle] = useState<CSSProperties | null>(null);

  useLayoutEffect(() => {
    const target = anchor.current;
    const popup = tip.current;
    if (!shown || !target || !popup) { setStyle(null); return; }
    const box = target.getBoundingClientRect();
    const result = placeOverlay({
      trigger: { left: box.left - 6, top: box.top, width: box.width + 12, height: box.height },
      size: { width: popup.offsetWidth, height: popup.offsetHeight },
      viewport: { width: document.documentElement.clientWidth, height: window.innerHeight },
      margin: 8,
      gap: 8,
    });
    setStyle({ left: result.left, top: result.top });
  }, [shown]);

  useEffect(() => {
    if (!shown) return undefined;
    const hide = () => setShown(false);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    return () => { window.removeEventListener('scroll', hide, true); window.removeEventListener('resize', hide); };
  }, [shown]);

  return (
    <span className="help-anchor" onMouseEnter={() => setShown(true)} onMouseLeave={() => setShown(false)}>
      <button
        ref={anchor}
        type="button" className={`help-button${open ? ' is-open' : ''}`} data-help-for={id}
        aria-label={tx('help.ui.helpFor', { name })} aria-expanded={open} aria-controls="help-panel" aria-describedby={`tip-${id}`}
        onClick={() => help.toggle(id)} onFocus={() => setShown(true)} onBlur={() => setShown(false)}
      >?</button>
      {createPortal(
        <span role="tooltip" id={`tip-${id}`} className="help-tip" ref={tip} style={shown ? (style ?? { left: 0, top: 0, visibility: 'hidden' }) : { display: 'none' }}>{tx(helpKey(id, 'short'))}</span>,
        document.body,
      )}
    </span>
  );
}

function Part({ title, text, tone }: { title: string; text: string; tone?: 'warn' | 'example' }) {
  return <div className={`help-part${tone ? ` ${tone}` : ''}`}><h4>{title}</h4><p>{text}</p></div>;
}

export function HelpPanel({ config, alwaysVisible = false }: { config: RandomizerConfig; alwaysVisible?: boolean }) {
  const { t } = useTranslation();
  const { tx, exists } = useTx();
  const help = useHelp();
  const id = help.openId;

  useEffect(() => {
    if (!id) return undefined;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') help.close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [id, help]);

  if (!id) {
    return alwaysVisible
      ? <aside id="help-panel" className="help-panel is-empty hint-card" aria-label={t('help.ui.panelTitle')}><span className="hint-mark" aria-hidden="true">?</span><div><strong>{t('app.rightCard.hintTitle')}</strong><p>{t('help.ui.panelEmpty')}</p></div></aside>
      : null;
  }
  const def = settingById(id);
  const state = settingState(config, id);
  const current = def.kind === 'select' ? String(settingValue(config, id) ?? def.choices?.[0]) : null;
  return (
    <aside id="help-panel" className="help-panel" aria-label={t('help.ui.panelTitle')}>
      <div className="help-panel-head">
        <div><span className="eyebrow">{t('help.ui.panelTitle')}</span><h3>{tx(settingLabelKey(id))}</h3></div>
        <button type="button" className="icon-button" aria-label={t('help.ui.close')} onClick={help.close}><Icon name="close" size={18} /></button>
      </div>
      <p className="help-short">{tx(helpKey(id, 'short'))}</p>
      {!state.enabled && state.reason && <div className="help-unavailable" role="note"><strong>{t('help.ui.unavailable')}</strong> {tx(`help.reasons.${state.reason}`)}</div>}
      <Part title={t('help.ui.what')} text={tx(helpKey(id, 'what'))} />
      <Part title={t('help.ui.affects')} text={tx(helpKey(id, 'affects'))} />
      {exists(helpKey(id, 'important')) && <Part title={t('help.ui.important')} text={tx(helpKey(id, 'important'))} />}
      <Part title={t('help.ui.limits')} text={tx(helpKey(id, 'limits'))} tone="warn" />
      {exists(helpKey(id, 'example')) && <Part title={t('help.ui.example')} text={tx(helpKey(id, 'example'))} tone="example" />}
      {def.kind === 'select' && !def.plainChoices && def.choices && (
        <div className="help-part"><h4>{t('help.ui.choices')}</h4>
          <dl className="help-choices">
            {def.choices.map((value) => (
              <div key={value} className={value === current ? 'is-current' : undefined}>
                <dt>{tx(settingChoiceKey(id, value))}{value === current && <span className="pill ready">{t('help.ui.selected')}</span>}</dt>
                <dd>{tx(helpChoiceKey(id, value))}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      {def.evidence === 'partial' && <p className="help-evidence" role="note">{t('help.ui.evidencePartial')}</p>}
    </aside>
  );
}
