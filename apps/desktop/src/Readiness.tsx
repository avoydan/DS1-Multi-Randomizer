import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DEFAULT_GENERATION_SETTINGS, decideStartupInstallation, joinConfig } from '@ds1tr/contracts';
import type { GameStateReport } from '@ds1tr/contracts';
import { api, type DetectedInstallation } from './api';
import { useErrorText } from './ErrorNotice';
import { engineCheck, summarizeReadiness, type ComponentCheck } from './ui/readiness';

interface Props {
  gamePath: string;
  /** The engine of the application: null while it starts, false when it did not come up. */
  backend: boolean | null;
  onPath: (path: string) => void;
  onState: (state: GameStateReport | null) => void;
  /** Bumped by the parent after it changed the game files (apply / restore) so the status is re-read. */
  refreshKey: number;
  busy: boolean;
}

/** `problem` holds a key of `game.problem.*` or `game.state.*`, never a sentence: the text is chosen at render time in the current language. */
type GameStatus =
  | { kind: 'searching' }
  | { kind: 'choose'; options: DetectedInstallation[] }
  | { kind: 'missing' }
  | { kind: 'checking' }
  | { kind: 'ready' }
  | { kind: 'problem'; problem: 'notComplete' | 'notVerified' | 'cannotCheck' | 'needsRestorePoint' | 'snapshotMismatch' | 'snapshotUnverified' | 'unsupportedVersion' | 'snapshotProblem' | Exclude<GameStateReport['state'], 'vanilla' | 'active'> };

/**
 * The one status a state answer means for the person. The original files are saved by themselves only when they equal a known original;
 * every other case is shown here and settled in the Original game files card (docs/GAME_REFERENCE.md), never by a silent snapshot.
 */
export function gameStatusOf(state: GameStateReport): GameStatus {
  if (state.snapshotProblem) return { kind: 'problem', problem: 'snapshotProblem' };
  const trust = state.snapshotTrust;
  if (trust?.verdict === 'mismatch') return { kind: 'problem', problem: 'snapshotMismatch' };
  if (state.state === 'vanilla' && trust) {
    if (trust.level === 'unverified') return { kind: 'problem', problem: 'snapshotUnverified' };
    if (trust.generation === 'unsupported') return { kind: 'problem', problem: 'unsupportedVersion' };
  }
  return state.state === 'vanilla' || state.state === 'active' ? { kind: 'ready' } : { kind: 'problem', problem: state.state };
}

/**
 * First-run readiness: finds Dark Souls Remastered, checks it, and then reports ONE global status for all randomizers
 * (`ui/readiness.ts`: the engine, the packaged components, the local fog data), all without asking the person for anything
 * but, at most, which installation to use. Technical details stay in the backend log.
 */
export function Readiness({ gamePath, backend, onPath, onState, refreshKey, busy }: Props) {
  const backendReady = backend === true;
  const { t } = useTranslation();
  const errorText = useErrorText();
  const [game, setGame] = useState<GameStatus>({ kind: 'searching' });
  const [engines, setEngines] = useState<ComponentCheck>({ kind: 'idle' });
  const [worldData, setWorldData] = useState<ComponentCheck>({ kind: 'idle' });
  const [showFolder, setShowFolder] = useState(false);
  const [draft, setDraft] = useState('');
  const started = useRef(false);
  const checked = useRef('');
  /** The folder the person picked by hand (Browse, Use this folder, one of several copies); remembered once it passed the check. */
  const manual = useRef('');
  const pick = (path: string) => { manual.current = path; checked.current = ''; onPath(path); };

  const checkGame = useCallback(async (path: string) => {
    setGame({ kind: 'checking' });
    setEngines({ kind: 'idle' });
    setWorldData({ kind: 'idle' });
    try {
      const validation = await api.validateInstallation(path);
      if (validation.valid && manual.current === path) void window.desktop?.rememberGamePath(path);
      if (!validation.valid) {
        setGame({ kind: 'problem', problem: 'notComplete' });
        onState(null);
        return;
      }
      let state = await api.state(path);
      if (state.state === 'no-snapshot') {
        const imported = await api.importPristine(path);
        if (!imported.ok) {
          // Files nobody can check against a known original wait for the person's own confirmation in the Original game files card.
          setGame({ kind: 'problem', problem: imported.code === 'SNAPSHOT_CONFIRMATION_REQUIRED' ? 'needsRestorePoint' : 'notVerified' });
          onState(state);
          return;
        }
        state = await api.state(path);
      }
      onState(state);
      setGame(gameStatusOf(state));
    } catch {
      setGame({ kind: 'problem', problem: 'cannotCheck' });
    }
  }, [onState]);

  useEffect(() => {
    if (!backendReady || started.current) return;
    started.current = true;
    void (async () => {
      const saved = (await window.desktop?.connection())?.gamePath ?? '';
      if (gamePath) return;
      try {
        // A copy the person chose by hand wins while it still passes the check; Steam detection is only the fallback.
        let savedValid = false;
        if (saved) {
          try { savedValid = (await api.validateInstallation(saved)).valid; } catch { savedValid = false; }
        }
        const detected = savedValid ? [] : (await api.detectGame()).installations.filter((item) => item.valid);
        const decision = decideStartupInstallation({ saved, savedValid, detected: detected.map((item) => item.gamePath) });
        if (decision.kind === 'saved' || decision.kind === 'detected') onPath(decision.path);
        else if (decision.kind === 'choose') setGame({ kind: 'choose', options: detected });
        else setGame({ kind: 'missing' });
      } catch {
        setGame({ kind: 'missing' });
      }
    })();
  }, [backendReady, gamePath, onPath]);

  useEffect(() => {
    if (!backendReady || !gamePath) return;
    const key = `${gamePath}|${refreshKey}`;
    if (checked.current === key) return;
    checked.current = key;
    void checkGame(gamePath);
  }, [backendReady, gamePath, refreshKey, checkGame]);

  /** The packaged components first (the backend's own engine status, probed with a known-valid default configuration so the person's current switches cannot fail the probe), then the local fog data from the user's game. */
  const prepareComponents = useCallback(async () => {
    setEngines({ kind: 'checking' });
    setWorldData({ kind: 'idle' });
    let found: ComponentCheck;
    try {
      const plan = await api.plan(joinConfig(structuredClone(DEFAULT_GENERATION_SETTINGS), gamePath, 'preview', false));
      found = engineCheck(plan.engineStatus);
    } catch (error) {
      found = { kind: 'failed', code: 'READINESS_CANNOT_CHECK', detail: error instanceof Error ? error.message : String(error) };
    }
    setEngines(found);
    if (found.kind !== 'ready') return;
    setWorldData({ kind: 'checking' });
    try {
      const result = await api.prepareWorldData(gamePath);
      setWorldData(result.ok ? { kind: 'ready' } : { kind: 'failed', code: result.code, detail: result.userMessage });
    } catch (error) {
      setWorldData({ kind: 'failed', code: 'READINESS_CANNOT_CHECK', detail: error instanceof Error ? error.message : String(error) });
    }
  }, [gamePath]);

  useEffect(() => {
    if (game.kind === 'ready' && engines.kind === 'idle') void prepareComponents();
  }, [game.kind, engines.kind, prepareComponents]);

  const readiness = summarizeReadiness({
    backend,
    game: game.kind === 'ready' ? 'ready' : game.kind === 'problem' || game.kind === 'missing' ? 'blocked' : 'pending',
    engines,
    worldData,
  });

  const choose = async () => {
    const selected = await window.desktop?.selectGameDirectory();
    if (selected) { pick(selected); setShowFolder(false); }
  };

  return (
    <div className="readiness" aria-live="polite">
      <div className={`readiness-row ${game.kind}`}>
        <span className="readiness-mark">{game.kind === 'ready' ? '✓' : game.kind === 'problem' || game.kind === 'missing' ? '!' : '…'}</span>
        <div>
          <strong>
            {game.kind === 'ready' && t('game.status.ready')}
            {game.kind === 'searching' && t('game.status.searching')}
            {game.kind === 'checking' && t('game.status.checking')}
            {game.kind === 'choose' && t('game.status.choose')}
            {game.kind === 'missing' && t('game.status.missing')}
            {game.kind === 'problem' && t('game.status.problem')}
          </strong>
          {game.kind === 'problem' && <p>{t(`game.problem.${game.problem}`)}</p>}
          {game.kind === 'choose' && (
            <div className="readiness-choices">
              {game.options.map((item) => <button key={item.gamePath} className="secondary" onClick={() => pick(item.gamePath)}>{t('game.useCopy', { path: item.gamePath })}</button>)}
            </div>
          )}
          {gamePath && game.kind === 'ready' && <small className="field-note">{gamePath}</small>}
        </div>
        <button className="secondary" disabled={busy} onClick={() => (game.kind === 'missing' ? void choose() : setShowFolder((open) => !open))}>
          {game.kind === 'missing' ? t('game.selectFolder') : t('game.changeFolder')}
        </button>
      </div>
      {showFolder && (
        <div className="path-row">
          <input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={t('game.folderPlaceholder')} aria-label={t('game.folderLabel')} />
          <button className="secondary" onClick={() => void choose()}>{t('game.browse')}</button>
          <button className="secondary" disabled={!draft.trim()} onClick={() => { pick(draft.trim()); setShowFolder(false); }}>{t('game.useFolder')}</button>
        </div>
      )}
      {readiness.kind !== 'hidden' && (
        <div className={`readiness-row components ${readiness.kind === 'attention' ? 'failed' : readiness.kind}`} role="status">
          <span className="readiness-mark">{readiness.kind === 'ready' ? '✓' : readiness.kind === 'attention' ? '!' : '…'}</span>
          <div>
            <strong>
              {readiness.kind === 'ready' && t('game.components.ready')}
              {readiness.kind === 'attention' && t('game.components.attention')}
              {readiness.kind === 'checking' && (readiness.preparing ? t('game.components.preparing') : t('game.components.checking'))}
            </strong>
            {readiness.kind === 'ready' && <small>{t('game.components.readyNote')}</small>}
            {readiness.kind === 'attention' && <p>{errorText({ code: readiness.code, detail: readiness.detail })}</p>}
          </div>
          {readiness.kind === 'attention' && readiness.code !== 'READINESS_BACKEND_OFFLINE' && <button className="secondary" onClick={() => void prepareComponents()}>{t('game.components.retry')}</button>}
        </div>
      )}
    </div>
  );
}
