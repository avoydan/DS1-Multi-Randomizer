import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  DEFAULT_FOG_FILTER, DEFAULT_FOG_HINT_MODE, DEFAULT_HINT_LEVEL, FOG_HINT_MODES, FOG_SCOPES, HINT_LEVELS, areaLabel, buildHintExport, describeEntry, filterFogConnections, filterHints, fogAreaHints, fogArrow,
  gateLabel, hintFileName, hintSections, searchFogAreaHints, searchFogConnections, searchHints, summarizeWorld,
  type FogConnectionRecord, type FogConnectionsDocument, type FogFilter, type FogGate, type FogHintMode, type FogHintsState, type HintDocument, type HintExportFormat, type HintExportLanguage, type HintLevel,
  type FogScope, type Translate,
} from '@ds1tr/contracts';
import { api } from './api';
import { currentLanguage, i18n } from './i18n';
import { LANGUAGES, LANGUAGES_FOR_SELECTOR, type AppLanguage } from './i18n/languages';
import { formatDateTime } from './i18n/format';
import { shortSeedCode } from './SeedPanel';

interface Props {
  /** The history entry whose hint sheet is shown. */
  entryId: string;
  /** Open with the export options expanded (the "Export hints" action). */
  exportFirst?: boolean;
  onClose: () => void;
}

type ExportChoice = 'current' | AppLanguage;
type ItemsState = 'available' | 'disabled' | 'unavailable';
type Status =
  | { kind: 'loading' }
  | { kind: 'unavailable' }
  | { kind: 'unreadable' }
  | { kind: 'notRevealed' }
  | { kind: 'ready'; document: HintDocument; itemsState: ItemsState; fog: FogConnectionsDocument | null; fogState: FogHintsState };
type Tab = 'items' | 'fog';

/** The technical line of a side: the area id, the entrance id and FogMod's own text of the gate, exactly as the data holds them. */
function technicalSide(gate: FogGate): string {
  return `${gate.area}${gate.id ? ` (${gate.id})` : ''}${gate.text ? ` \u201c${gate.text}\u201d` : ''}`;
}

/** One side of a connection: the area (the id read as words) and, when the gate has a readable name, that name. */
function Side({ gate }: { gate: FogGate }) {
  const label = gateLabel(gate);
  return <span className="fog-side"><strong>{areaLabel(gate.area)}</strong>{label && <span className="fog-gate"> / {label}</span>}</span>;
}

/**
 * The hint sheet (docs/HINT_SHEET.md): a read-only report of where this world put things and where its gates lead. It is opened only after the world was revealed (the interface asks first,
 * and the backend refuses the data until the reveal is recorded). Items has three spoiler levels; World / Fog lists the connections of the Fog graph the generator accepted. Switching a
 * level, view or filter only filters, and nothing here can change a world. Exports (HTML, TXT, JSON) are made in the language chosen for the export and contain both parts.
 */
export function HintSheetPanel({ entryId, exportFirst = false, onClose }: Props) {
  const { t } = useTranslation();
  const [status, setStatus] = useState<Status>({ kind: 'loading' });
  const [tab, setTab] = useState<Tab>('items');
  const [level, setLevel] = useState<HintLevel>(DEFAULT_HINT_LEVEL);
  const [query, setQuery] = useState('');
  const [fogMode, setFogMode] = useState<FogHintMode>(DEFAULT_FOG_HINT_MODE);
  const [fogScope, setFogScope] = useState<FogScope>(DEFAULT_FOG_FILTER.scope);
  const [oneWayOnly, setOneWayOnly] = useState(DEFAULT_FOG_FILTER.oneWayOnly);
  const [fogQuery, setFogQuery] = useState('');
  const [exportLanguage, setExportLanguage] = useState<ExportChoice>('current');
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setStatus({ kind: 'loading' });
    api.hints(entryId)
      .then((result) => {
        if (cancelled) return;
        if (result.ok) {
          setStatus({ kind: 'ready', document: result.document, itemsState: result.itemsState, fog: result.fog, fogState: result.fogState });
          // A world without item hints opens on the part that has something to show.
          if (result.itemsState !== 'available' && result.fogState === 'available') setTab('fog');
        } else setStatus(result.code === 'SPOILER_NOT_REVEALED' ? { kind: 'notRevealed' } : result.code === 'SPOILER_DATA_UNREADABLE' ? { kind: 'unreadable' } : { kind: 'unavailable' });
      })
      .catch(() => { if (!cancelled) setStatus({ kind: 'unavailable' }); });
    return () => { cancelled = true; };
  }, [entryId]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const translate: Translate = (key, params) => t(key as never, params as never) as unknown as string;
  const ready = status.kind === 'ready' ? status : null;
  const document = ready?.document ?? null;
  const fog = ready?.fog ?? null;
  const fogFilter: FogFilter = useMemo(() => ({ scope: fogScope, oneWayOnly }), [fogScope, oneWayOnly]);
  const entries = useMemo(() => (document ? filterHints(document.records, level) : []), [document, level]);
  const shown = useMemo(() => searchHints(entries, query), [entries, query]);
  const sections = useMemo(() => hintSections(shown), [shown]);
  const fogRecords = useMemo(() => (fog ? filterFogConnections(fog.connections, fogFilter) : []), [fog, fogFilter]);
  const fogShown = useMemo(() => searchFogConnections(fogRecords, fogQuery), [fogRecords, fogQuery]);
  const fogAreas = useMemo(() => searchFogAreaHints(fogAreaHints(fogRecords), fogQuery), [fogRecords, fogQuery]);

  const exportAs = async (format: HintExportFormat) => {
    if (!document || !ready) return;
    const language: HintExportLanguage = exportLanguage === 'current' ? currentLanguage() : exportLanguage;
    const exportTranslate: Translate = (key, params) => i18n.getFixedT(language)(key as never, params as never) as unknown as string;
    const content = buildHintExport(format, {
      document, level, language, languageName: LANGUAGES.find((entry) => entry.code === language)?.endonym, translate: exportTranslate,
      fog: { state: ready.fogState, document: fog, mode: fogMode, filter: fogFilter },
    });
    try {
      const result = await window.desktop?.saveFile({ kind: format, defaultName: hintFileName(document.seedCode, level, format), content });
      if (result?.ok) setExportMessage(t('hints.viewer.exported', { name: result.name ?? '' }));
      else setExportMessage(result?.canceled ? t('hints.viewer.exportCancelled') : t('hints.viewer.exportFailed'));
    } catch { setExportMessage(t('hints.viewer.exportFailed')); }
  };

  const itemsPanel = ready && document && (
    <div role="tabpanel" id="hint-panel-items" aria-labelledby="hint-tab-items">
      {ready.itemsState === 'disabled' && <p className="field-note">{t('hints.items.disabled')}</p>}
      {ready.itemsState === 'unavailable' && <p className="field-note">{t('hints.items.unavailable')}</p>}
      {ready.itemsState === 'available' && (
        <>
          <div className="hint-levels" role="radiogroup" aria-label={t('hints.viewer.level')}>
            {HINT_LEVELS.map((candidate) => (
              <button key={candidate} role="radio" aria-checked={candidate === level} className={candidate === level ? 'primary' : 'secondary'} onClick={() => setLevel(candidate)}>
                {t(`hints.levels.${candidate}.name`)}
              </button>
            ))}
          </div>
          <p className="field-note">{t(`hints.levels.${level}.description`)}</p>
          <div className="hint-search">
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('hints.viewer.searchPlaceholder')} aria-label={t('hints.viewer.search')} />
            <span className="field-note">{t('hints.viewer.count', { count: shown.length })}</span>
          </div>
          {document.unhintable > 0 && <p className="field-note">{t('hints.viewer.unhintable', { count: document.unhintable })}</p>}
          {entries.length === 0 && <p className="field-note">{document.records.length === 0 ? t('hints.empty') : t('hints.noProgression')}</p>}
          {entries.length > 0 && shown.length === 0 && <p className="field-note">{t('hints.viewer.noMatch')}</p>}
          <div className="hint-list">
            {sections.map((section) => (
              <section key={section.id}>
                <h3>{t(`hints.sections.${section.id}`)}</h3>
                <ul>
                  {section.entries.map((entry, index) => {
                    const text = describeEntry(entry, level, translate);
                    return (
                      <li key={`${entry.itemName}-${index}`}>
                        <strong>{text.item}</strong>
                        <span>{text.where}</span>
                        {text.before && <small>{t('hints.cleanGame', { place: text.before })}</small>}
                        {text.note && <small>{text.note}</small>}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );

  const fogLines = fogMode === 'areas' ? fogAreas.length : fogShown.length;
  const fogPanel = ready && (
    <div role="tabpanel" id="hint-panel-fog" aria-labelledby="hint-tab-fog">
      {ready.fogState === 'disabled' && <p className="field-note">{t('hints.fog.disabled')}</p>}
      {ready.fogState === 'unavailable' && <p className="field-note">{t('hints.fog.unavailable')}</p>}
      {ready.fogState === 'available' && fog && (
        <>
          <p className="field-note">{t('hints.fog.intro')}</p>
          <div className="hint-levels" role="radiogroup" aria-label={t('hints.fog.modes.label')}>
            {FOG_HINT_MODES.map((candidate) => (
              <button key={candidate} role="radio" aria-checked={candidate === fogMode} className={candidate === fogMode ? 'primary' : 'secondary'} onClick={() => setFogMode(candidate)}>
                {t(`hints.fog.modes.${candidate}.name`)}
              </button>
            ))}
          </div>
          <p className="field-note">{t(`hints.fog.modes.${fogMode}.description`)}</p>
          <div className="fog-filters">
            <label className="fog-filter">
              <span>{t('hints.fog.scope.label')}</span>
              <select value={fogScope} onChange={(event) => setFogScope(event.target.value as FogScope)}>
                {FOG_SCOPES.map((candidate) => <option key={candidate} value={candidate}>{t(`hints.fog.scope.${candidate}`)}</option>)}
              </select>
            </label>
            <label className="fog-filter fog-check">
              <input type="checkbox" checked={oneWayOnly} onChange={(event) => setOneWayOnly(event.target.checked)} />
              <span>{t('hints.fog.oneWayOnly')}</span>
            </label>
          </div>
          <div className="hint-search">
            <input value={fogQuery} onChange={(event) => setFogQuery(event.target.value)} placeholder={t('hints.fog.searchPlaceholder')} aria-label={t('hints.fog.search')} />
            <span className="field-note">{t('hints.fog.count', { count: fogLines })}</span>
          </div>
          {fogRecords.length === 0 && <p className="field-note">{t('hints.fog.empty')}</p>}
          {fogRecords.length > 0 && fogLines === 0 && <p className="field-note">{t('hints.fog.noMatch')}</p>}
          {fogMode === 'connections' && fogShown.length > 0 && (
            <ul className="fog-list">
              {fogShown.map((record: FogConnectionRecord, index) => (
                <li key={`${record.from.area}|${record.from.id}|${record.to.area}|${record.to.id}|${index}`}>
                  <div className="fog-connection">
                    <Side gate={record.from} />
                    <span className="fog-arrow" role="img" aria-label={record.twoWay ? t('hints.fog.twoWay') : t('hints.fog.oneWay')} title={record.twoWay ? t('hints.fog.twoWay') : t('hints.fog.oneWay')}>{fogArrow(record.twoWay)}</span>
                    <Side gate={record.to} />
                    {record.fixed && <span className="fog-tag">{t('hints.fog.fixedTag')}</span>}
                    {!record.twoWay && <span className="fog-tag">{t('hints.fog.oneWay')}</span>}
                  </div>
                  <details className="fog-technical">
                    <summary>{t('hints.fog.technical')}</summary>
                    <code>{technicalSide(record.from)} {fogArrow(record.twoWay)} {technicalSide(record.to)}</code>
                  </details>
                </li>
              ))}
            </ul>
          )}
          {fogMode === 'areas' && fogAreas.length > 0 && (
            <ul className="fog-list">
              {fogAreas.map((hint) => (
                <li key={`${hint.from}|${hint.to}|${hint.twoWay}`}>
                  <div className="fog-connection">
                    <span className="fog-side"><strong>{areaLabel(hint.from)}</strong></span>
                    <span className="fog-arrow" role="img" aria-label={hint.twoWay ? t('hints.fog.twoWay') : t('hints.fog.oneWay')} title={hint.twoWay ? t('hints.fog.twoWay') : t('hints.fog.oneWay')}>{fogArrow(hint.twoWay)}</span>
                    <span className="fog-side"><strong>{areaLabel(hint.to)}</strong></span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="modal hint-sheet" role="dialog" aria-modal="true" aria-labelledby="hint-sheet-title">
        <div className="modal-header">
          <h2 id="hint-sheet-title">{t('hints.viewer.title')}</h2>
          <button className="secondary" onClick={onClose}>{t('hints.viewer.close')}</button>
        </div>
        {status.kind === 'loading' && <p className="field-note">{t('hints.viewer.loading')}</p>}
        {status.kind === 'unavailable' && <div className="notice">{t('hints.viewer.unavailable')}</div>}
        {status.kind === 'notRevealed' && <div className="notice">{t('hints.integrity.notRevealed')}</div>}
        {status.kind === 'unreadable' && <div className="notice error" role="alert">{t('hints.integrity.unreadable')}</div>}
        {ready && document && (
          <>
            <p className="hint-warning">{t('hints.viewer.spoilerWarning')}</p>
            <dl className="hint-meta">
              <dt>{t('hints.export.seedCode')}</dt><dd><code title={document.seedCode}>{shortSeedCode(document.seedCode)}</code></dd>
              <dt>{t('hints.export.profile')}</dt><dd><code>{document.generationProfile}</code></dd>
              <dt>{t('hints.export.created')}</dt><dd>{formatDateTime(document.createdAt, currentLanguage())}</dd>
            </dl>
            <details className="hint-world">
              <summary>{t('hints.export.settings')}</summary>
              <dl className="hint-meta">
                {summarizeWorld(document.settings).map((line) => (
                  <div key={line.id} className="hint-meta-row">
                    <dt>{t(`hints.summary.${line.id}`)}</dt>
                    <dd>{typeof line.value === 'boolean' ? t(line.value ? 'hints.on' : 'hints.off') : translate(`settings.${line.optionPath}.options.${line.value}`)}</dd>
                  </div>
                ))}
              </dl>
            </details>
            <div className="hint-tabs" role="tablist" aria-label={t('hints.tabs.label')}>
              {(['items', 'fog'] as const).map((candidate) => (
                <button key={candidate} role="tab" id={`hint-tab-${candidate}`} aria-selected={tab === candidate} aria-controls={`hint-panel-${candidate}`} className={tab === candidate ? 'hint-tab active' : 'hint-tab'} onClick={() => setTab(candidate)}>
                  {t(`hints.tabs.${candidate}`)}
                </button>
              ))}
            </div>
            {tab === 'items' ? itemsPanel : fogPanel}
            <details className="hint-export" open={exportFirst}>
              <summary>{t('hints.viewer.exportTitle')}</summary>
              <label className="field-label" htmlFor="hint-export-language">{t('hints.viewer.exportLanguage')}</label>
              <select id="hint-export-language" value={exportLanguage} onChange={(event) => setExportLanguage(event.target.value as ExportChoice)}>
                <option value="current">{t('hints.viewer.exportCurrent', { language: LANGUAGES.find((entry) => entry.code === currentLanguage())?.endonym ?? 'English' })}</option>
                {LANGUAGES_FOR_SELECTOR.map((entry) => <option key={entry.code} value={entry.code} lang={entry.code}>{entry.endonym}</option>)}
              </select>
              <div className="run-actions">
                <button className="secondary" onClick={() => void exportAs('html')}>{t('hints.viewer.exportHtml')}</button>
                <button className="secondary" onClick={() => void exportAs('txt')}>{t('hints.viewer.exportTxt')}</button>
                <button className="secondary" onClick={() => void exportAs('json')}>{t('hints.viewer.exportJson')}</button>
              </div>
              <p className="field-note">{t('hints.viewer.exportNote')}</p>
              {ready?.fogState === 'available' && <p className="field-note">{t('hints.fog.exportNote')}</p>}
              {exportMessage && <p className="field-note" role="status">{exportMessage}</p>}
            </details>
          </>
        )}
      </div>
    </div>
  );
}
