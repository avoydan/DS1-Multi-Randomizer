import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { GameFilesReport, GameStateReport } from '@ds1tr/contracts';
import { api } from '../api';
import { ConfirmDialog } from '../ConfirmDialog';
import { useErrorText } from '../ErrorNotice';

interface Props {
  gamePath: string;
  gameState: GameStateReport | null;
  busy: boolean;
  /** Bumped by the parent after it changed the game files, so the full check is read again. */
  refreshKey: number;
  /** The existing Restore of the application (one restore authority); the card only offers the button. */
  onRestore: () => void;
  /** Called after a new restore point was saved: the parent re-reads the state, the history and the readiness. */
  onChanged: () => void;
}

type Chip = 'reference' | 'user-confirmed' | 'unverified' | 'mismatch' | 'none' | 'damaged';

const MEGABYTE = 1024 * 1024;

/**
 * "Original game files" (docs/GAME_REFERENCE.md): where the saved restore point comes from, whether the saved copy is intact,
 * what is installed now and whether the randomizers support this version. A click on "Verify in Steam" is never treated as proof:
 * the files are compared again when the person presses Check files. The card never deletes anything by itself.
 */
export function GameFilesCard({ gamePath, gameState, busy, refreshKey, onRestore, onChanged }: Props) {
  const { t, i18n } = useTranslation();
  const errorText = useErrorText();
  const trust = gameState?.snapshotTrust ?? null;
  const [report, setReport] = useState<GameFilesReport | null>(null);
  const [checking, setChecking] = useState(false);
  const [open, setOpen] = useState(false);
  const [showSteps, setShowSteps] = useState(false);
  const [steamNote, setSteamNote] = useState<'none' | 'asked' | 'failed'>('none');
  const [dialog, setDialog] = useState(false);
  const [agree, setAgree] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<{ code: string; detail: string } | null>(null);
  const [saved, setSaved] = useState(false);

  const needsAttention = Boolean(gameState && (
    gameState.snapshotProblem
    || gameState.state === 'no-snapshot' || gameState.state === 'version-changed' || gameState.state === 'modified'
    || trust?.verdict === 'mismatch' || trust?.level === 'unverified' || trust?.generation === 'unsupported'
  ));

  const check = useCallback(async () => {
    if (!gamePath) return;
    setChecking(true);
    try { setReport(await api.gameFiles(gamePath)); } catch { setReport(null); } finally { setChecking(false); }
  }, [gamePath]);

  useEffect(() => { setReport(null); setSaved(false); setSteamNote('none'); }, [gamePath]);
  // The attention cases open the card by themselves; a person who closed it keeps it closed until the situation changes.
  useEffect(() => { if (needsAttention) setOpen(true); }, [needsAttention]);
  useEffect(() => { if (open && gamePath) void check(); }, [open, gamePath, refreshKey, check]);

  const chip: Chip = !gameState ? 'none'
    : report?.snapshot?.integrity === 'damaged' ? 'damaged'
    : trust?.verdict === 'mismatch' ? 'mismatch'
    : trust ? trust.level
    : gameState.state === 'no-snapshot' ? 'none' : 'unverified';
  const tone = chip === 'reference' ? 'ok' : chip === 'user-confirmed' ? 'info' : 'warn';

  const verifyInSteam = async () => {
    setShowSteps(true);
    const outcome = await window.desktop?.verifyGameInSteam?.();
    setSteamNote(outcome?.ok ? 'asked' : 'failed');
  };

  const openDialog = () => { setAgree(false); setSaveError(null); setDialog(true); };
  const save = async () => {
    if (!report) return;
    setSaving(true);
    setSaveError(null);
    try {
      const result = await api.recreateSnapshot(gamePath, report.recreate.mode === 'confirmation');
      if (result.ok) {
        setDialog(false);
        setSaved(true);
        onChanged();
        await check();
      } else {
        setSaveError({ code: result.code, detail: result.message });
      }
    } catch (error) {
      setSaveError({ code: 'REQUEST_FAILED', detail: error instanceof Error ? error.message : String(error) });
    } finally { setSaving(false); }
  };

  const snapshot = report?.snapshot ?? null;
  const installed = report?.installed ?? null;
  const date = (iso: string) => { try { return new Date(iso).toLocaleString(i18n.language); } catch { return iso; } };
  const fixLists: Array<['changed' | 'missing' | 'extra', string[]]> = installed
    ? [['changed', installed.differingFiles], ['missing', installed.missingFiles], ['extra', installed.extraFiles]]
    : [];
  const hasFixes = fixLists.some(([, files]) => files.length > 0);
  const canRestore = Boolean(snapshot) && trust?.verdict !== 'mismatch' && gameState && gameState.state !== 'vanilla' && gameState.state !== 'version-changed' && gameState.state !== 'invalid';
  const blockedReason = report?.recreate.mode === 'blocked' ? (report.recreate.reason ?? '') : '';
  const blockedKeys = ['known-modified', 'active-world', 'legacy-artifacts', 'snapshot-problem', 'invalid'] as const;
  const blockedText = (blockedKeys as readonly string[]).includes(blockedReason) ? t(`game.files.blocked.${blockedReason as typeof blockedKeys[number]}`) : '';

  return (
    <section className={`card game-files-card ${needsAttention ? 'attention' : ''}`} aria-label={t('game.files.title')}>
      <button type="button" className="game-files-head" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <h2>{t('game.files.title')}</h2>
        <span className={`files-chip ${tone}`}>{t(`game.files.chip.${chip}`)}</span>
        <span className="game-files-caret" aria-hidden="true">{open ? '▾' : '▸'}</span>
      </button>

      {open && (
        <div className="game-files-body">
          {checking && !report && <p className="field-note">{t('game.files.checking')}</p>}
          {report && (
            <dl className="game-files-rows">
              <dt>{t('game.files.row.installed')}</dt>
              <dd>
                {installed ? t(`game.files.recognition.${installed.recognition}`, { id: installed.referenceId ?? '' }) : '-'}
                <small>{installed?.buildId ? t('game.files.buildId', { id: installed.buildId }) : t('game.files.buildUnknown')}</small>
                {installed && <small>{t('game.files.counts', { matching: installed.matching, differing: installed.differing, missing: installed.missing, extra: installed.extra })}</small>}
              </dd>
              <dt>{t('game.files.row.restorePoint')}</dt>
              <dd>
                {snapshot ? (
                  <>
                    {t(`game.files.level.${snapshot.level}`)}
                    {snapshot.verdict === 'mismatch' && <small className="files-warn">{t('game.files.mismatchNote')}</small>}
                    <small>{snapshot.referenceId ? t('game.files.referenceId', { id: snapshot.referenceId }) : ''}{snapshot.buildId ? ` ${t('game.files.buildId', { id: snapshot.buildId })}` : ''}</small>
                    <small>{t('game.files.created', { date: date(snapshot.createdAt) })} · {t('game.files.size', { size: (snapshot.sizeBytes / MEGABYTE).toFixed(1) })} · {snapshot.fileCount}</small>
                  </>
                ) : t('game.files.noRestorePoint')}
              </dd>
              {snapshot && (
                <>
                  <dt>{t('game.files.row.integrity')}</dt>
                  <dd className={snapshot.integrity === 'damaged' ? 'files-warn' : ''}>
                    {snapshot.integrity === 'damaged' ? t('game.files.integrity.damaged', { count: snapshot.damagedFiles }) : t('game.files.integrity.intact')}
                  </dd>
                  <dt>{t('game.files.row.version')}</dt>
                  <dd>{report.versionRelation === 'same' ? t('game.files.version.same') : report.versionRelation === 'different' ? t('game.files.version.different') : t('game.files.version.unknown')}</dd>
                  <dt>{t('game.files.row.randomizers')}</dt>
                  <dd>{snapshot.generation === 'supported' ? t('game.files.randomizers.supported') : t('game.files.randomizers.unsupported')}</dd>
                </>
              )}
            </dl>
          )}

          {report?.block && <p className="notice" role="status">{errorText({ code: report.block.code, detail: report.block.message })}</p>}
          {report?.snapshotProblem && <p className="notice error" role="alert">{t('game.problem.snapshotProblem')}</p>}

          {hasFixes && (
            <div className="game-files-fix">
              <strong>{t('game.files.fix.title')}</strong>
              <p className="field-note">{t('game.files.fix.note')}</p>
              {fixLists.filter(([, files]) => files.length > 0).map(([kind, files]) => (
                <details key={kind} open={kind === 'extra'}>
                  <summary>{t(`game.files.fix.${kind}`)} ({files.length})</summary>
                  <ul>{files.map((file) => <li key={file}><code>{file}</code></li>)}</ul>
                </details>
              ))}
            </div>
          )}

          {saved && <p className="notice" role="status">{t('game.files.saved')}</p>}

          <div className="run-actions game-files-actions">
            <button className="secondary" onClick={() => void check()} disabled={checking || busy || !gamePath}>{checking ? t('game.files.checking') : t('game.files.check')}</button>
            {canRestore && <button className="secondary" onClick={onRestore} disabled={busy || report?.gameRunning === true}>{t('game.files.restore')}</button>}
            <button className="secondary" onClick={() => void verifyInSteam()} disabled={busy}>{t('game.files.verifySteam')}</button>
            <button className="secondary" onClick={openDialog} disabled={busy || !report || report.recreate.mode === 'blocked' || report.gameRunning}>{t('game.files.recreate')}</button>
          </div>
          {steamNote === 'asked' && <p className="field-note">{t('game.files.verifySteamNote')}</p>}
          {steamNote === 'failed' && <p className="field-note files-warn">{t('game.files.steamOpenFailed')}</p>}
          {blockedText && <p className="field-note">{blockedText}</p>}

          <details open={showSteps} onToggle={(event) => setShowSteps((event.currentTarget as HTMLDetailsElement).open)}>
            <summary>{t('game.files.howTitle')}</summary>
            <ol className="game-files-how">
              {(['how1', 'how2', 'how3', 'how4', 'how5'] as const).map((key) => <li key={key}>{t(`game.files.${key}`)}</li>)}
            </ol>
          </details>
        </div>
      )}

      {dialog && report && (
        <ConfirmDialog
          title={t('game.files.dialog.title')}
          confirmLabel={saving ? t('game.files.dialog.saving') : t('game.files.dialog.save')}
          cancelLabel={t('game.files.dialog.cancel')}
          busy={saving}
          confirmDisabled={report.recreate.mode === 'confirmation' && !agree}
          onConfirm={() => void save()}
          onCancel={() => setDialog(false)}
        >
          <p>{report.recreate.mode === 'confirmation' ? t('game.files.dialog.confirmation') : t('game.files.dialog.reference')}</p>
          <p className="field-note">{t('game.files.dialog.checks')}</p>
          <ul className="game-files-checks">
            <li>✓ {t('game.files.dialog.closed')}</li>
            <li>✓ {t('game.files.dialog.noWorld')}</li>
            <li>✓ {t('game.files.dialog.clean')}</li>
          </ul>
          {report.recreate.mode === 'confirmation' && (
            <label className="game-files-agree">
              <input type="checkbox" checked={agree} onChange={(event) => setAgree(event.target.checked)} />
              <span>{t('game.files.dialog.agree')}</span>
            </label>
          )}
          {saveError && <p className="notice error" role="alert">{errorText(saveError)}</p>}
        </ConfirmDialog>
      )}
    </section>
  );
}
