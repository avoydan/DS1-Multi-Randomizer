import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CURRENT_GENERATION_PROFILE, isRetiredGenerationProfile, type GameStateReport, type RunHistoryEntry, type SpoilerIntegrityInfo, type SpoilerStorageNotice } from '@ds1tr/contracts';
import { SummaryChips, shortSeedCode } from './SeedPanel';
import { currentLanguage } from './i18n';
import { formatDateTime } from './i18n/format';
import { PopupMenu } from './ui/PopupMenu';

/** The creation time in the current app language (display only; the entry keeps the ISO time). */
export const formatRunTime = (iso: string): string => formatDateTime(iso, currentLanguage());

/**
 * The Spoiler Integrity badge of a world (docs/HINT_SHEET.md): a word, never only a colour. SPOILED shows when it was first revealed; the same time in full is in the tooltip and the world details.
 * The words are the status names of the record: UNSPOILED, SPOILED, UNKNOWN (legacy worlds, whose past is not known).
 */
function SpoilerBadge({ info, onClick }: { info: SpoilerIntegrityInfo | undefined; onClick: () => void }) {
  const { t } = useTranslation();
  const status = info?.status ?? 'UNKNOWN';
  const when = status === 'SPOILED' && info?.firstViewedAt ? formatRunTime(info.firstViewedAt) : null;
  const title = `${t(`hints.integrity.help.${status}`)}${when ? ` (${t('hints.integrity.firstViewed', { when })})` : ''}`;
  return (
    <button type="button" className={`spoiler-badge ${status.toLowerCase()}`} title={title} aria-label={`${t('hints.integrity.block.title')}: ${t(`hints.integrity.badge.${status}`)}${when ? `, ${t('hints.integrity.firstViewed', { when })}` : ''}`} onClick={onClick}>
      <span className="spoiler-badge-status">{t(`hints.integrity.badge.${status}`)}</span>
      {when && <span className="spoiler-badge-when">· {t('hints.integrity.firstViewed', { when })}</span>}
    </button>
  );
}

/** The "Spoiler integrity" block of the world details: the status, when and through what it was first revealed, and what the status means. */
function IntegrityBlock({ info }: { info: SpoilerIntegrityInfo | undefined }) {
  const { t } = useTranslation();
  const status = info?.status ?? 'UNKNOWN';
  return (
    <div className="spoiler-integrity">
      <strong>{t('hints.integrity.block.title')}</strong>
      <dl className="hint-meta">
        <dt>{t('hints.integrity.block.status')}</dt><dd>{t(`hints.integrity.badge.${status}`)}</dd>
        {status === 'SPOILED' && info?.firstViewedAt && <><dt>{t('hints.integrity.block.firstRevealed')}</dt><dd>{formatRunTime(info.firstViewedAt)}</dd></>}
        {status === 'SPOILED' && info?.firstSurface && <><dt>{t('hints.integrity.block.revealedThrough')}</dt><dd>{t(`hints.integrity.surface.${info.firstSurface}`)}</dd></>}
      </dl>
      <p className="field-note">{t(`hints.integrity.help.${status}`)}</p>
    </div>
  );
}

interface Props {
  entries: RunHistoryEntry[];
  /** Whether the protected spoiler storage of this installation can be relied on (docs/HINT_SHEET.md): a notice is shown when it cannot. */
  spoilerStorage?: SpoilerStorageNotice;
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
  onHints: (entry: RunHistoryEntry, exportFirst: boolean) => void;
  onSolverRoute: (entry: RunHistoryEntry) => void;
  onDiagnostics: (entry: RunHistoryEntry) => void;
  onSupportBundle: (entry: RunHistoryEntry) => void;
}

/** Persistent run history: collapsed to one row until opened; each world shows only its quick actions, the rest is in the menu. */
export function RunHistoryPanel({ entries, spoilerStorage = 'ready', gameState, busy, onApply, onRegenerate, onCopy, onLaunch, onDelete, onClear, onRemoveOld, onHints, onSolverRoute, onDiagnostics, onSupportBundle }: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [details, setDetails] = useState<{ id: string; text: string } | null>(null);
  const vanilla = gameState?.state === 'vanilla';

  /** The world details: the Spoiler Integrity block and the settings. Opening them reveals nothing and records nothing. */
  const showDetails = (entry: RunHistoryEntry) => { setMenuFor(null); setDetails({ id: entry.id, text: JSON.stringify(entry.settings, null, 2) }); };

  return (
    <div className="history">
      <button className="history-toggle" aria-expanded={open} aria-controls="run-history-list" onClick={() => setOpen((value) => !value)}>
        <span>{t('history.title')}</span><span className="history-count">{entries.length}</span><span className="history-caret" aria-hidden="true">{open ? '▲' : '▼'}</span>
      </button>
      {open && spoilerStorage !== 'ready' && <div className="notice" role="status">{spoilerStorage === 'degraded' ? t('hints.integrity.storage.degraded') : t('hints.integrity.storage.unavailable')}</div>}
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
                  <SpoilerBadge info={entry.spoilerIntegrity} onClick={() => showDetails(entry)} />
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
                    <button role="menuitem" onClick={() => showDetails(entry)}>{t('history.viewSettings')}</button>
                    <button role="menuitem" onClick={() => { setMenuFor(null); onDiagnostics(entry); }}>{t('history.diagnostics')}</button>
                    <button role="menuitem" onClick={() => { setMenuFor(null); onSupportBundle(entry); }}>{t('support.ui.export')}</button>
                    <button role="menuitem" className="danger" disabled={entry.status === 'applied'} title={entry.status === 'applied' ? t('history.deleteApplied') : ''} onClick={() => { setMenuFor(null); onDelete(entry); }}>{t('history.delete')}</button>
                  </PopupMenu>
                </div>
                {details?.id === entry.id && (
                  <div>
                    <IntegrityBlock info={entry.spoilerIntegrity} />
                    <div className="history-details-title"><strong>{t('history.detailsTitle.settings')}</strong><button className="link-button" onClick={() => setDetails(null)}>{t('common.close')}</button></div>
                    <pre className="run-logs" aria-label={t('history.detailsTitle.settings')}>{details.text}</pre>
                  </div>
                )}
              </div>
            );
          })}
        </div>)}
    </div>
  );
}
