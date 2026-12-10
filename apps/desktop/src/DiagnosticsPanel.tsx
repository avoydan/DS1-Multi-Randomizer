import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { buildDiagnosticsText, type Diagnostics, type Translate } from '@ds1tr/contracts';
import { exportSupportBundle } from './supportBundle';
import { api, type ArtifactInfo, type ArtifactKind } from './api';
import type { SpoilerIntegrityInfo } from '@ds1tr/contracts';
import { useSpoilerReveal } from './SpoilerReveal';
import { ErrorNotice, useErrorText, type ErrorInfo } from './ErrorNotice';
import { currentLanguage } from './i18n';
import { formatDateTime } from './i18n/format';
import { shortSeedCode } from './SeedPanel';

interface Props {
  gamePath: string;
  /** A world of the history to describe; without it the applied world, else the newest. */
  worldId?: string | null;
  /** Changes when the world or the game changed, so the summary is read again. */
  refreshKey?: string;
  /** Shown as a dialog when given (the history's "Diagnostics"); inline in Advanced otherwise. */
  onClose?: () => void;
  /** Called after a reveal was recorded, so the run history shows the new Spoiler Integrity status. */
  onWorldChanged?: () => unknown;
}

/**
 * The generation artifacts of one world (docs/DIAGNOSTICS.md): the run manifest, the raw combined spoiler and the FogHost log. Diagnostics as a whole is not a spoiler and marks nothing; only
 * opening an artifact that tells where things are asks first (the same warning as the Hint Sheet) and records the reveal. The support bundle is exported with the button below.
 */
function ArtifactsSection({ entryId, onWorldChanged }: { entryId: string; onWorldChanged?: () => unknown }) {
  const { t } = useTranslation();
  const [info, setInfo] = useState<{ spoilerIntegrity: SpoilerIntegrityInfo; artifacts: ArtifactInfo[] } | null>(null);
  const [view, setView] = useState<{ kind: ArtifactKind; text: string } | null>(null);
  const refresh = useCallback(async () => {
    try { const result = await api.historyArtifacts(entryId); setInfo(result.ok ? { spoilerIntegrity: result.spoilerIntegrity, artifacts: result.artifacts } : null); } catch { setInfo(null); }
  }, [entryId]);
  useEffect(() => { setView(null); void refresh(); }, [refresh]);
  const { request, dialog } = useSpoilerReveal(async () => { await refresh(); await onWorldChanged?.(); });
  const show = async (kind: ArtifactKind) => {
    try { const result = await api.historyArtifact(entryId, kind); setView({ kind, text: result.ok ? result.text : result.code === 'SPOILER_DATA_UNREADABLE' ? t('hints.integrity.unreadable') : t('diagnostics.artifacts.unreadable') }); } catch { setView({ kind, text: t('diagnostics.artifacts.unreadable') }); }
  };
  const open = (artifact: ArtifactInfo) => {
    if (!artifact.spoiler) { void show(artifact.kind); return; }
    request({ id: entryId, status: info?.spoilerIntegrity.status }, artifact.kind === 'raw-spoiler' ? 'raw-spoiler' : 'fog-host-log', () => void show(artifact.kind));
  };
  const listed = info?.artifacts.filter((artifact) => artifact.available) ?? [];
  if (!info) return null;
  return (
    <section className="diagnostic-artifacts">
      <h3>{t('diagnostics.artifacts.title')}</h3>
      <p className="field-note">{t('diagnostics.artifacts.intro')}</p>
      <ul className="artifact-list">
        {listed.map((artifact) => (
          <li key={artifact.kind}>
            <span>{t(`diagnostics.artifacts.kind.${artifact.kind}`)}{artifact.spoiler && <span className="fog-tag">{t('diagnostics.artifacts.spoilerTag')}</span>}</span>
            <button className="secondary" onClick={() => open(artifact)}>{t('diagnostics.artifacts.view')}</button>
          </li>
        ))}
        {listed.length === 0 && <li className="field-note">{t('diagnostics.artifacts.none')}</li>}
      </ul>
      {view && (
        <div>
          <div className="history-details-title"><strong>{t(`diagnostics.artifacts.kind.${view.kind}`)}</strong><button className="link-button" onClick={() => setView(null)}>{t('common.close')}</button></div>
          <pre className="run-logs" aria-label={t(`diagnostics.artifacts.kind.${view.kind}`)}>{view.text}</pre>
        </div>
      )}
      {dialog}
    </section>
  );
}

/**
 * Diagnostics and support (docs/DIAGNOSTICS.md, docs/SUPPORT_BUNDLE.md): a friendly summary first, the technical details behind a toggle, "Copy
 * diagnostics" and "Export support bundle". The model comes from the backend already sanitized; the texts are built here in the app language.
 */
export function DiagnosticsPanel({ gamePath, worldId, refreshKey, onClose, onWorldChanged }: Props) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const [diagnostics, setDiagnostics] = useState<Diagnostics | null>(null);
  const [failed, setFailed] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [exportError, setExportError] = useState<ErrorInfo | null>(null);
  const [working, setWorking] = useState(false);

  const translate: Translate = (key, params) => t(key as never, params as never) as unknown as string;
  const formatTime = (iso: string): string => formatDateTime(iso, currentLanguage());

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const result = await api.diagnostics(gamePath, currentLanguage(), worldId ?? undefined);
      setDiagnostics(result.diagnostics);
    } catch { setFailed(true); }
  }, [gamePath, worldId, refreshKey]);

  useEffect(() => { void load(); }, [load]);

  const text = diagnostics ? buildDiagnosticsText(diagnostics, translate, { formatTime }) : '';

  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setMessage(t('diagnostics.panel.copied')); } catch { setMessage(t('diagnostics.panel.copyFailed')); }
  };

  const exportBundle = async () => {
    setWorking(true);
    setMessage(null);
    setExportError(null);
    const outcome = await exportSupportBundle(gamePath, worldId ?? undefined, translate);
    setWorking(false);
    if (outcome.kind === 'refused') setExportError({ code: outcome.code });
    else setMessage(outcome.kind === 'saved' ? t('support.ui.saved', { name: outcome.name, count: outcome.count, size: outcome.size }) : outcome.kind === 'cancelled' ? t('support.ui.cancelled') : t('support.ui.failed'));
  };

  const failure = diagnostics?.generation.lastFailure ?? null;
  const body = (
    <div className="diagnostics">
      <p className="field-note">{t('diagnostics.panel.intro')}</p>
      {!diagnostics && !failed && <p className="field-note">{t('diagnostics.panel.loading')}</p>}
      {failed && <div className="notice error" role="alert">{t('diagnostics.panel.failed')}</div>}
      {diagnostics && (
        <>
          <div className={`notice ${failure ? 'error' : 'success'}`} role="status">
            <strong>{failure ? t('diagnostics.panel.lastFailure') : t('diagnostics.panel.healthy')}</strong>
            {failure?.code && <span>{errorText({ code: failure.code })} <code>{failure.code}</code></span>}
          </div>
          <dl className="hint-meta">
            <dt>{t('diagnostics.field.application')}</dt><dd>DS1 Multi Randomizer {diagnostics.application.desktopVersion ?? diagnostics.application.backendVersion}</dd>
            <dt>{t('diagnostics.field.installMode')}</dt><dd>{t(`diagnostics.installMode.${diagnostics.application.installMode}`)}</dd>
            <dt>{t('diagnostics.field.signing')}</dt><dd>{t(`diagnostics.signing.${diagnostics.release.signing}`)}</dd>
            <dt>{t('diagnostics.field.game')}</dt><dd>{diagnostics.game.state ? t(`diagnostics.gameState.${diagnostics.game.state}`) : t('diagnostics.gameState.unknown')}</dd>
            <dt>{t('diagnostics.field.world')}</dt>
            <dd>{diagnostics.world ? <><code title={diagnostics.world.seedCode}>{shortSeedCode(diagnostics.world.seedCode)}</code> ({t(`diagnostics.worldStatus.${diagnostics.world.status}`)})</> : t('diagnostics.noWorld')}</dd>
          </dl>
          <ArtifactsSection entryId={worldId ?? diagnostics.world?.entryId ?? ''} onWorldChanged={onWorldChanged} />
          <details className="log-panel">
            <summary>{t('diagnostics.panel.technicalToggle')}</summary>
            <pre className="run-logs" aria-label={t('diagnostics.section.technical')}>{text}</pre>
          </details>
        </>
      )}
      {exportError && <ErrorNotice error={exportError} />}
      {message && <p className="field-note" role="status">{message}</p>}
      <div className="run-actions">
        <button className="secondary" onClick={() => void copy()} disabled={!diagnostics}>{t('diagnostics.panel.copy')}</button>
        <button className="secondary" onClick={() => void exportBundle()} disabled={!diagnostics || working}>{working ? t('support.ui.exporting') : t('support.ui.export')}</button>
        <button className="secondary" onClick={() => void load()}>{t('diagnostics.panel.refresh')}</button>
      </div>
      <p className="field-note">{t('support.ui.note')}</p>
    </div>
  );

  if (!onClose) return body;
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="diagnostics-title">
        <div className="modal-header">
          <h2 id="diagnostics-title">{diagnostics?.world ? t('diagnostics.panel.forWorld', { seed: shortSeedCode(diagnostics.world.seedCode) }) : t('diagnostics.panel.title')}</h2>
          <button className="secondary" onClick={onClose}>{t('common.close')}</button>
        </div>
        {body}
      </div>
    </div>
  );
}
