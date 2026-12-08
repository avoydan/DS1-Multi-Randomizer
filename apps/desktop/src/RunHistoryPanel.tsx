import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CURRENT_GENERATION_PROFILE, isRetiredGenerationProfile, type GameStateReport, type RunHistoryEntry } from '@ds1tr/contracts';
import { SummaryChips, shortSeedCode } from './SeedPanel';
import { currentLanguage } from './i18n';
import { formatDateTime } from './i18n/format';
import { PopupMenu } from './ui/PopupMenu';

/** The creation time in the current app language (display only; the entry keeps the ISO time). */
export const formatRunTime = (iso: string): string => formatDateTime(iso, currentLanguage());

interface Props {
  entries: RunHistoryEntry[];
  gameState: GameStateReport | null;
  busy: boolean;
  onApply: (entry: RunHistoryEntry) => void;
  onRegenerate: (entry: RunHistoryEntry) => void;
  onCopy: (entry: RunHistoryEntry) => void;
  onLaunch: () => void;
  onDelete: (entry: RunHistoryEntry) => void;
  /** Ask to clear the whole history (the application confirms first, then asks the backend). */
  onClear: () => void;
  /** Ask to remove the runs of older generation profiles. */
  onRemoveOld: () => void;
  onSpoiler: (entry: RunHistoryEntry) => Promise<string>;
  onHints: (entry: RunHistoryEntry, exportFirst: boolean) => void;
  onSolverRoute: (entry: RunHistoryEntry) => void;
  onDiagnostics: (entry: RunHistoryEntry) => void;
  onSupportBundle: (entry: RunHistoryEntry) => void;
}

/** Persistent run history: collapsed to one row until opened; each world shows only its quick actions, the rest is in the menu. */
export function RunHistoryPanel({ entries, gameState, busy, onApply, onRegenerate, onCopy, onLaunch, onDelete, onClear, onRemoveOld, onSpoiler, onHints, onSolverRoute, onDiagnostics, onSupportBundle }: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [details, setDetails] = useState<{ id: string; kind: 'settings' | 'spoiler'; text: string } | null>(null);
  const vanilla = gameState?.state === 'vanilla';

  const showSettings = (entry: RunHistoryEntry) => { setMenuFor(null); setDetails({ id: entry.id, kind: 'settings', text: JSON.stringify(entry.settings, null, 2) }); };
  const showSpoiler = async (entry: RunHistoryEntry) => {
    setMenuFor(null);
    setDetails({ id: entry.id, kind: 'spoiler', text: await onSpoiler(entry) });
  };

  return (
    <div className="history">
      <button className="history-toggle" aria-expanded={open} aria-controls="run-history-list" onClick={() => setOpen((value) => !value)}>
        <span>{t('history.title')}</span><span className="history-count">{entries.length}</span><span className="history-caret" aria-hidden="true">{open ? '▲' : '▼'}</span>
      </button>
      {open && entries.length > 0 && (
        <div className="history-tools">
          <button className="secondary danger-text" disabled={busy} onClick={onClear}>{t('history.clear')}</button>
          {entries.some((entry) => entry.profile !== CURRENT_GENERATION_PROFILE && entry.status !== 'applied') && (
            <button className="secondary" disabled={busy} title={t('history.removeOldHint')} onClick={onRemoveOld}>{t('history.removeOld')}</button>
          )}
        </div>
      )}
      {open && (entries.length === 0
        ? <p className="field-note" id="run-history-list">{t('history.empty')}</p>
        : <div className="history-list" id="run-history-list">
          {entries.map((entry) => {
            const files = Boolean(entry.packageExists);
            // A world of a retired profile (ds1tr-gen-v1 / v2, removed in 1.0.0) stays in the history: its existing package can still be applied and restored. Its Seed Code can no longer recreate it.
            const retired = isRetiredGenerationProfile(entry.profile);
            return (
              <div className="history-row" key={entry.id}>
                <div className="history-main">
                  <strong>{formatRunTime(entry.createdAt)}</strong>
                  <span className={`history-status ${entry.status}`}>{t(`history.status.${entry.status}`)}</span>
                  <code className="history-seed" title={entry.seedCode}>{shortSeedCode(entry.seedCode)}</code>
                  <SummaryChips settings={entry.settings} />
                  <span className="history-build" title={t('history.buildHint')}>
                    <span className="history-version">{entry.appVersion ? t('history.appVersion', { version: entry.appVersion }) : t('history.appVersionUnknown')}</span>
                    <code className="history-profile">{entry.profile}</code>
                    {retired
                      ? <span className="history-legacy" title={t('history.retiredHint')}>{t('history.retired')}</span>
                      : entry.profile !== CURRENT_GENERATION_PROFILE && <span className="history-legacy" title={t('history.legacyHint')}>{t('history.legacy')}</span>}
                  </span>
                </div>
                <div className="history-actions">
                  {!files
                    ? <button className="primary" disabled={busy || !vanilla || retired} title={retired ? t('history.regenerateRetired') : t('history.regenerateHint')} onClick={() => onRegenerate(entry)}>{t('history.regenerate')}</button>
                    : entry.status === 'applied'
                      ? <button className="primary" disabled={busy} onClick={onLaunch}>{t('common.launchGame')}</button>
                      : <button className="primary" disabled={busy || !vanilla} title={vanilla ? '' : t('history.restoreFirst')} onClick={() => onApply(entry)}>{t('history.applyPlay')}</button>}
                  <button className="secondary" onClick={() => onCopy(entry)}>{t('common.copySeed')}</button>
                  <PopupMenu open={menuFor === entry.id} onOpenChange={(next) => setMenuFor(next ? entry.id : null)} label={t('common.moreActions')} triggerClassName="secondary" trigger="…">
                    <button role="menuitem" disabled={!entry.hintsAvailable} title={entry.hintsAvailable ? '' : t('hints.action.unavailable')} onClick={() => { setMenuFor(null); onHints(entry, false); }}>{t('hints.action.view')}</button>
                    <button role="menuitem" disabled={!entry.hintsAvailable} title={entry.hintsAvailable ? '' : t('hints.action.unavailable')} onClick={() => { setMenuFor(null); onHints(entry, true); }}>{t('hints.action.export')}</button>
                    {/* Internal QA builds only: the backend reports the field at all only then (docs/INTERNAL_QA.md). */}
                    {entry.solverRouteAvailable !== undefined && <button role="menuitem" disabled={!entry.solverRouteAvailable} title={entry.solverRouteAvailable ? '' : t('solver.action.unavailable')} onClick={() => { setMenuFor(null); onSolverRoute(entry); }}>{t('solver.action.view')}</button>}
                    <button role="menuitem" onClick={() => showSettings(entry)}>{t('history.viewSettings')}</button>
                    <button role="menuitem" onClick={() => { setMenuFor(null); onDiagnostics(entry); }}>{t('history.diagnostics')}</button>
                    <button role="menuitem" onClick={() => { setMenuFor(null); onSupportBundle(entry); }}>{t('support.ui.export')}</button>
                    {entry.spoilerPath && <button role="menuitem" onClick={() => void showSpoiler(entry)}>{t('history.viewSpoiler')}</button>}
                    <button role="menuitem" className="danger" disabled={entry.status === 'applied'} title={entry.status === 'applied' ? t('history.deleteApplied') : ''} onClick={() => { setMenuFor(null); onDelete(entry); }}>{t('history.delete')}</button>
                  </PopupMenu>
                </div>
                {details?.id === entry.id && (
                  <div>
                    <div className="history-details-title"><strong>{t(`history.detailsTitle.${details.kind}`)}</strong><button className="link-button" onClick={() => setDetails(null)}>{t('common.close')}</button></div>
                    <pre className="run-logs" aria-label={t(`history.detailsTitle.${details.kind}`)}>{details.text}</pre>
                  </div>
                )}
              </div>
            );
          })}
        </div>)}
    </div>
  );
}
