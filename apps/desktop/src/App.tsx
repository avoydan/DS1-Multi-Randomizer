import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { ErrorNotice, useProblemText, type ErrorInfo } from './ErrorNotice';
import { behaviorLabel, behaviorValue } from './planText';
import { HintSheetPanel } from './HintSheetPanel';
import { useSpoilerReveal } from './SpoilerReveal';
import { SolverRoutePanel } from './SolverRoutePanel';
import { DiagnosticsPanel } from './DiagnosticsPanel';
import { exportSupportBundle } from './supportBundle';
import { Readiness } from './Readiness';
import { SummaryChips, shortSeedCode, type LoadedSeed } from './SeedPanel';
import { RunHistoryPanel } from './RunHistoryPanel';
import { ConfirmDialog } from './ConfirmDialog';
import { GameFilesCard } from './ui/GameFilesCard';
import { SmokeTestPanel } from './SmokeTestPanel';
import { DEFAULT_GENERATION_SETTINGS, applySetting, deriveRunPhase, hintsHaveSomethingToReveal, isLoadedSeedModified, joinConfig, splitConfig } from '@ds1tr/contracts';
import type { HistoryCleanupPreview, RunPhase, RunHistoryEntry, GameStateReport, GenerationResult, PipelinePlan, RandomizerConfig, SpoilerStorageNotice } from '@ds1tr/contracts';
import { api } from './api';
import logo from './assets/branding/app-mark.png';
import { HelpPanel, HelpProvider } from './ui/HelpPanel';
import { GameConvenienceSettings } from './ui/GameConvenienceSettings';
import { ChallengeOverlaySettingsCard } from './ui/ChallengeOverlaySettings';
import { AboutView, AppSettingsView, PresetsView, SeedCodeView, TransferView } from './ui/OtherViews';
import { useDevTools } from './ui/devTools';
import { AppHeader } from './ui/AppHeader';
import { DECOR } from './ui/art';
import { CategoryPanel } from './ui/CategoryPanels';
import { Icon } from './ui/icons';
import { type TabId } from './ui/layout';
import { Sidebar, type ViewId } from './ui/Sidebar';
import { PopupMenu } from './ui/PopupMenu';
import { GenerationFailedNotice } from './ui/GenerationFailedNotice';
import { canApplyGeneration, describeGenerationFailure, finishGeneration, startGeneration } from './ui/generationState';

// The same defaults the smoke-test worlds are built from (contracts): one definition, so the screen and the tests cannot drift apart.
// The master seed stays empty on purpose: it is made when Randomize is clicked and travels inside the Seed Code.
const initialConfig: RandomizerConfig = {
  ...joinConfig(structuredClone(DEFAULT_GENERATION_SETTINGS), '', '', true),
};

function stateText(state: GameStateReport | null, t: TFunction): string {
  switch (state?.state) {
    case 'vanilla': case 'active': case 'interrupted': case 'version-changed': case 'modified': case 'invalid': case 'no-snapshot':
      return t(`app.state.${state.state}`);
    default: return t('app.state.looking');
  }
}

function phaseTitle(phase: RunPhase, t: TFunction): string {
  switch (phase) {
    case 'generated': return t('app.phase.generated');
    case 'applied': return t('app.phase.applied');
    case 'repair': return t('app.phase.repair');
    case 'blocked': return t('app.phase.blocked');
    case 'working': return t('app.phase.working');
    default: return t('app.phase.ready');
  }
}

function progressLabel(stage: string, t: TFunction): string {
  switch (stage) {
    case 'verify': case 'import': return t('app.progress.checking');
    case 'combined': return t('app.progress.combined');
    case 'fog': return t('app.progress.fog');
    default: return t('app.progress.working');
  }
}

type WorkKey = 'working' | 'applying' | 'restoring' | 'preparingFog';
type NoticeKey = 'applied' | 'restored';
type LaunchKey = 'steam' | 'executable' | 'failed' | 'noBridge';

export function App() {
  const { t, i18n } = useTranslation();
  const devTools = useDevTools();
  const problemText = useProblemText();
  const [config, setConfig] = useState(initialConfig);
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null);
  const [startupError, setStartupError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [plan, setPlan] = useState<PipelinePlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [gameState, setGameState] = useState<GameStateReport | null>(null);
  const [generation, setGeneration] = useState<GenerationResult | null>(null);
  const [skillIssueModeEnabled, setSkillIssueModeEnabled] = useState(false);
  const [gameConveniencesReady, setGameConveniencesReady] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressStage, setProgressStage] = useState('');
  const [logs, setLogs] = useState<string[]>([]);
  const [problem, setProblem] = useState<ErrorInfo | null>(null);
  const [presetText, setPresetText] = useState('');
  const [presetProblems, setPresetProblems] = useState<string[]>([]);
  const [lastRun, setLastRun] = useState<{ seedCode: string; profile: string; masterSeed: string } | null>(null);
  const [notice, setNotice] = useState<NoticeKey | null>(null);
  const [history, setHistory] = useState<RunHistoryEntry[]>([]);
  const [spoilerStorage, setSpoilerStorage] = useState<SpoilerStorageNotice>('ready');
  const [settingsReady, setSettingsReady] = useState(false);
  const [settingsWarning, setSettingsWarning] = useState<string | null>(null);
  const [launchMessage, setLaunchMessage] = useState<LaunchKey | null>(null);
  const [copied, setCopied] = useState(false);
  /** A shared world waiting for the game to be original again (restoring is the one thing the person has to do). */
  const [pendingSeed, setPendingSeed] = useState<LoadedSeed | null>(null);
  const [workLabel, setWorkLabel] = useState<WorkKey>('working');
  const [runMenuOpen, setRunMenuOpen] = useState(false);
  /** The world whose hint sheet is open (history entry id), and whether it opened on the export options. */
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  /** The id of the last operation the backend reported: lines the interface logs about it carry the same id. */
  const [lastOperationId, setLastOperationId] = useState<string | undefined>(undefined);
  const [diagnosticsTarget, setDiagnosticsTarget] = useState<string | null>(null);
  const [hintTarget, setHintTarget] = useState<{ id: string; exportFirst: boolean } | null>(null);
  /** The world whose solver route is open (history entry id). */
  const [solverTarget, setSolverTarget] = useState<string | null>(null);
  /** Internal QA builds only (docs/INTERNAL_QA.md): the backend says so; there is no setting for it and a normal build never shows the solver route. */
  const [internalQa, setInternalQa] = useState(false);
  const [view, setView] = useState<ViewId>('game');
  /** The category tab of the main view: interface state of this window, never part of the settings, a preset or a Seed Code. */
  const [tab, setTab] = useState<TabId>('items');
  const [viewMessage, setViewMessage] = useState('');

  useEffect(() => {
    api.health().then(setBackendOnline);
    api.capabilities().then((capabilities) => setInternalQa(capabilities.internalQa === true)).catch(() => setInternalQa(false));
    window.desktop?.connection().then((state) => setStartupError(state.error));
  }, []);

  useEffect(() => {
    setPlan(null);
  }, [config]);

  // The transient status message is text in one language: drop it when the language changes (the plan preview is data and is re-rendered).
  useEffect(() => { setMessage(''); }, [i18n.language]);

  const gamePathRef = useRef(config.gamePath);
  gamePathRef.current = config.gamePath;
  // The overlay (main process) asks for the applied world; the answer comes from this window's own loopback client. A failure is an "error" answer, never a guess.
  useEffect(() => window.desktop?.overlay?.onWorldRequest((request) => {
    // This window's own installation (the one it validated) wins over the path main sends: a path remembered long ago must never decide which installation is read.
    void api.overlayAppliedWorld(gamePathRef.current || request.gamePath)
      .then((result) => window.desktop?.overlay?.answerWorld(request.id, result))
      .catch(() => window.desktop?.overlay?.answerWorld(request.id, { ok: false, reason: 'error' }));
  }), []);
  // Once the installation passed its check, the overlay is told which one this is (the tracker recognizes the game by it and the applied-world request reads its journal).
  const gameChecked = gameState !== null;
  useEffect(() => { if (config.gamePath && gameChecked) window.desktop?.overlay?.gamePath(config.gamePath); }, [config.gamePath, gameChecked]);
  const refreshHistory = useCallback(async () => {
    try { const listed = await api.history(); setHistory(listed.entries); setSpoilerStorage(listed.spoilerStorage ?? 'ready'); } catch { /* the list is a convenience */ }
    // Apply, Restore and a reveal all end here: tell the overlay (a no-op while it is off) to look at the applied world again.
    window.desktop?.overlay?.worldChanged(gamePathRef.current);
  }, []);

  // The Hint Sheet shows where things are, so the first time it is opened for a world the person is asked first (docs/HINT_SHEET.md, "Spoiler Integrity"); the history is refreshed afterwards so the badge is current.
  const { request: requestReveal, dialog: revealDialog } = useSpoilerReveal(refreshHistory);
  const openHints = (id: string, exportFirst: boolean) => {
    const entry = history.find((item) => item.id === id);
    requestReveal({ id, status: entry?.spoilerIntegrity?.status, nothingToReveal: entry ? !hintsHaveSomethingToReveal(entry.settings) : false }, exportFirst ? 'export' : 'hints', () => setHintTarget({ id, exportFirst }));
  };

  // Settings survive a restart: load them once the backend is up, then save every change (debounced).
  useEffect(() => {
    if (backendOnline !== true) return;
    void (async () => {
      try {
        const loaded = await api.loadSettings();
        if (loaded.found && loaded.persisted) {
          const persisted = loaded.persisted;
          setConfig((current) => joinConfig(persisted.settings, current.gamePath, '', persisted.generateSpoilerLog));
        }
        setSettingsWarning(loaded.warning);
      } catch { /* start from the defaults */ }
      setSettingsReady(true);
      await refreshHistory();
    })();
  }, [backendOnline, refreshHistory]);

  const currentSettings = useMemo(() => splitConfig(config).settings, [config]);
  const settingsKey = JSON.stringify(currentSettings);
  useEffect(() => {
    if (!settingsReady) return undefined;
    const timer = setTimeout(() => { void api.saveSettings(currentSettings, config.output.generateSpoilerLog); }, 400);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsReady, settingsKey, config.output.generateSpoilerLog]);

  const appliedEntry = history.find((entry) => entry.status === 'applied') ?? null;
  // Apply exists only for a generation that finished as a complete success (docs/ARCHITECTURE.md).
  // Generate and Apply stay closed while the saved original files are unverified, do not match a known original or the version is not supported (docs/GAME_REFERENCE.md).
  const snapshotTrust = gameState?.snapshotTrust;
  const snapshotBlocked = Boolean(gameState?.snapshotProblem) || snapshotTrust?.verdict === 'mismatch' || snapshotTrust?.level === 'unverified' || snapshotTrust?.generation === 'unsupported';
  const phase = deriveRunPhase({ busy, gameState: gameState?.state ?? null, hasGeneratedWorld: canApplyGeneration(generation), snapshotBlocked });

  const enabledCount = useMemo(
    () => Number(config.items.enabled || config.enemies.enabled) + Number(config.fog.enabled),
    [config],
  );
  const generationDisabled = !config.gamePath || !gameConveniencesReady || (enabledCount === 0 && !skillIssueModeEnabled);

  const reportError = (error: unknown) => {
    const detail = error instanceof Error ? error.message : String(error);
    setLogs((current) => [...current, `error: ${detail}`]);
    void api.log({ level: 'error', stage: 'APP', message: detail, correlationId: lastOperationId });
    setProblem({ kind: 'unexpected', detail });
    setMessage(t('app.message.failed'));
  };

  /** Every control of the settings goes through the registry: the same rules apply in the basic and in the advanced view (packages/contracts/src/settingsRegistry.ts). */
  const changeSetting = useCallback((id: string, value: unknown) => setConfig((current) => applySetting(current, id, value)), []);


  /** `seedCode` reproduces that exact world; without it a new world (a fresh master seed and a new Seed Code) is made. */
  const generateRun = async (seedCode?: string) => {
    setBusy(true);
    setProgress(0);
    setProgressStage('Preparing generation');
    setRunMenuOpen(false);
    setPendingSeed(null);
    setLogs([]);
    const fresh = startGeneration<GenerationResult, ErrorInfo>();
    setGeneration(fresh.generation);
    setProblem(fresh.problem);
    setNotice(null);
    setLaunchMessage(null);
    setCopied(false);
    try {
      const result = await api.generate(config, (event) => {
        if (event.type === 'progress') { setProgress(event.progress); setProgressStage(event.stage); setMessage(progressLabel(event.stage, t)); }
        else setLogs((current) => [...current, `[${event.stage}] ${event.level}: ${event.message}`]);
      }, seedCode, skillIssueModeEnabled);
      // One result per generation: a success (a world, Apply) or a failure after every allowed attempt (no world, no Apply). Retries inside the generator never get here.
      const outcome = finishGeneration<GenerationResult, ErrorInfo>(result, (failure) => ({ code: failure.ok ? undefined : failure.code, detail: failure.ok ? undefined : failure.message }));
      setGeneration(outcome.generation);
      setProblem(outcome.problem);
      if (result.correlationId) setLastOperationId(result.correlationId);
      if (result.ok) {
        const detail = result as typeof result & { masterSeed?: string };
        setLastRun({ seedCode: result.seedCode, profile: result.profile, masterSeed: detail.masterSeed ?? result.manifest.masterSeed });
        void refreshHistory();
      } else {
        setLogs((current) => [...current, `[${result.stage}] failed: ${result.code}`]);
      }
      setMessage(result.ok ? t('app.message.worldReady') : t(`errors.codes.${result.code}` as never, { defaultValue: result.message }) as string);
    } catch (error) { reportError(error); }
    finally { setBusy(false); }
  };

  const applyPackage = async (packagePath: string) => {
    setBusy(true);
    setWorkLabel('applying');
    setProgressStage('');
    setProblem(null);
    setNotice(null);
    setLaunchMessage(null);
    try {
      const result = await api.activate(config.gamePath, packagePath);
      if (result.correlationId) setLastOperationId(result.correlationId);
      if (result.ok) {
        setNotice('applied');
        setMessage(t('app.outcome.applied.text'));
      } else {
        setMessage(t(`errors.codes.${result.code}` as never, { defaultValue: result.message }) as string);
        setProblem({ code: result.code, detail: result.message, problems: result.problems });
      }
      setGameState(await api.state(config.gamePath));
      setRefreshKey((value) => value + 1);
      void refreshHistory();
    } catch (error) { reportError(error); }
    finally { setBusy(false); }
  };

  const activate = async () => {
    if (generation?.ok && canApplyGeneration(generation)) await applyPackage(generation.packagePath);
  };

  const restore = async () => {
    setBusy(true);
    setWorkLabel('restoring');
    setProgressStage('');
    setProblem(null);
    setNotice(null);
    setLaunchMessage(null);
    try {
      const result = await api.restore(config.gamePath);
      if (result.correlationId) setLastOperationId(result.correlationId);
      if (result.ok) {
        setGeneration(null);
        setNotice('restored');
        setMessage(t('app.outcome.restored.text'));
      } else {
        setMessage(t(`errors.codes.${result.code}` as never, { defaultValue: result.message }) as string);
        setProblem({ code: result.code, detail: result.message, problems: result.problems });
      }
      setGameState(await api.state(config.gamePath));
      setRefreshKey((value) => value + 1);
      void refreshHistory();
    } catch (error) { reportError(error); }
    finally { setBusy(false); }
  };

  const launch = async () => {
    setLaunchMessage(null);
    try {
      const result = await window.desktop?.launchGame(config.gamePath);
      if (!result) { setLaunchMessage('noBridge'); return; }
      setLaunchMessage(result.ok ? (result.method === 'steam' ? 'steam' : 'executable') : 'failed');
      if (result.technical) setLogs((current) => [...current, `launch (${result.method}): ${result.technical}`]);
    } catch (error) {
      setLaunchMessage('failed');
      setLogs((current) => [...current, `launch: ${error instanceof Error ? error.message : String(error)}`]);
    }
  };

  const copySeed = async (code: string) => {
    try { await navigator.clipboard.writeText(code); setCopied(true); setMessage(t('app.message.seedCopied')); } catch { setMessage(t('app.message.seedCopyFailed')); }
  };

  /** Puts the settings of a world into the controls and remembers that they came from a Seed Code. */
  const adoptSeed = (seed: LoadedSeed) => {
    setConfig((current) => joinConfig(seed.settings, current.gamePath, '', current.output.generateSpoilerLog));
    setView('game');
  };

  /** Load seed: take over the settings of the code and create that exact world. If the game is not original, restoring comes first. */
  const loadSeed = async (seed: LoadedSeed) => {
    adoptSeed(seed);
    setNotice(null);
    setProblem(null);
    if (gameState?.state === 'vanilla') await generateShared(seed);
    else setPendingSeed(seed);
  };

  /** The Fog data has to be ready before a world that uses it is created; the check is quick when it already is. */
  const generateShared = async (seed: LoadedSeed) => {
    if (seed.settings.fog.enabled) {
      setBusy(true);
      setWorkLabel('preparingFog');
      try {
        const prepared = await api.prepareWorldData(config.gamePath, seed.code);
        if (!prepared.ok) { setProblem({ code: prepared.code, detail: prepared.userMessage }); setBusy(false); return; }
      } catch (error) { setBusy(false); reportError(error); return; }
      setBusy(false);
    }
    await generateRun(seed.code);
  };

  /** Regenerate files: the same world again from its Seed Code. It refreshes the history entry; it is not a new run. */
  const regenerate = async (entry: RunHistoryEntry) => {
    await generateRun(entry.seedCode);
  };

  // A shared world that was waiting for an original game is created as soon as the game is original again.
  useEffect(() => {
    if (pendingSeed && phase === 'ready') {
      const seed = pendingSeed;
      setPendingSeed(null);
      void generateShared(seed);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingSeed, phase]);

  /** Nothing in the history is deleted without this dialog: the action waits here until the person confirms, and cancelling changes nothing. */
  const [historyAction, setHistoryAction] = useState<
    | { kind: 'delete'; entry: RunHistoryEntry }
    | { kind: 'clear' | 'old'; preview: HistoryCleanupPreview }
    | null
  >(null);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [historyNote, setHistoryNote] = useState<string | null>(null);

  const requestDelete = (entry: RunHistoryEntry) => { setHistoryNote(null); setHistoryAction({ kind: 'delete', entry }); };
  const requestClear = async (kind: 'clear' | 'old') => {
    setHistoryNote(null);
    try { setHistoryAction({ kind, preview: await api.historyCleanupPreview() }); } catch { setHistoryNote(t('history.dialog.failed')); }
  };
  const confirmHistoryAction = async () => {
    if (!historyAction) return;
    setHistoryBusy(true);
    try {
      if (historyAction.kind === 'delete') {
        const result = await api.deleteHistoryEntry(historyAction.entry.id);
        setHistoryNote(result.ok ? t('history.dialog.deleted') : result.code === 'RUN_PROTECTED' ? t('history.deleteApplied') : t('history.dialog.failed'));
      } else {
        const result = await api.clearHistory(historyAction.kind === 'old');
        setHistoryNote(t('history.dialog.cleared', { removed: result.removedEntries, kept: result.keptEntries }));
      }
    } catch { setHistoryNote(t('history.dialog.failed')); }
    setHistoryBusy(false);
    setHistoryAction(null);
    await refreshHistory();
  };

  /** Export support bundle for one world of the history: the result is announced in the status line, a refusal shows as an error. */
  const bundleOf = async (entry: RunHistoryEntry) => {
    setProblem(null);
    const outcome = await exportSupportBundle(config.gamePath, entry.id, (key, params) => t(key as never, params as never) as unknown as string);
    if (outcome.kind === 'refused') setProblem({ code: outcome.code });
    else setMessage(outcome.kind === 'saved' ? t('support.ui.saved', { name: outcome.name, count: outcome.count, size: outcome.size }) : outcome.kind === 'cancelled' ? t('support.ui.cancelled') : t('support.ui.failed'));
  };

  const exportPreset = async () => {
    setPresetProblems([]);
    try {
      setPresetText(JSON.stringify(await api.exportPreset({ ...config, masterSeed: 'preset' }), null, 2));
      setMessage(t('app.preset.exported')); setViewMessage(t('app.preset.exported'));
    } catch (error) { reportError(error); }
  };

  const importPreset = async () => {
    setPresetProblems([]);
    try {
      const result = await api.importPreset(presetText);
      if (!result.ok) { setPresetProblems(result.problems); return; }
      const { format: _format, presetVersion: _version, masterSeed: _ignoredSeed, ...settings } = result.preset;
      setConfig((current) => ({ ...current, ...settings }));
      setMessage(t('app.preset.applied')); setViewMessage(t('app.preset.applied'));
    } catch (error) { reportError(error); }
  };

  const resetSettings = () => {
    setConfig((current) => ({ ...initialConfig, gamePath: current.gamePath }));
    setPresetProblems([]);
    setMessage(t('app.preset.resetDone')); setViewMessage(t('app.preset.resetDone'));
  };

  const previewPlan = async () => {
    setBusy(true);
    setProgressStage('');
    setProblem(null);
    try {
      setPlan(await api.plan({ ...config, masterSeed: lastRun?.masterSeed ?? 'preview' }));
      setMessage(t('app.message.planDone'));
    } catch (error) {
      reportError(error);
    } finally {
      setBusy(false);
    }
  };
  const currentSeed = generation?.ok ? generation.seedCode : (appliedEntry?.seedCode ?? lastRun?.seedCode ?? null);

  const worldSummary = (
    <section className="panel summary-panel" style={{ ['--summary-art' as string]: `url(${DECOR.summaryRuins})` }}>
      <header className="panel-head"><Icon name="dice" size={22} /><h3>{t('app.panels.worldSummary')}</h3></header>
      <div className="panel-body">
        <SummaryChips settings={currentSettings} />
        {currentSeed && <p className="seed-line"><Icon name="link" size={16} /><span title={currentSeed}>{shortSeedCode(currentSeed)}</span></p>}
      </div>
    </section>
  );

  // A failed generation is shown as one: its own title, the one action that helps (try again) and, when a world is applied, that this world is untouched.
  const generationFailure = describeGenerationFailure({ generation, problem, gameState: gameState?.state ?? null });
  const canRetryGeneration = phase === 'ready';

  const runPanel = (
    <section className={`card run-card phase-${phase}`} aria-labelledby="run-title">
      <div className="section-title"><h2 id="run-title">{phaseTitle(phase, t)}</h2></div>
      <p className="sr-only" role="status">{message || t('app.run.chooseSettings')}</p>
      {phase === 'working' && (
        <div className="progress-status">
          <span>{progressStage ? `${progressLabel(progressStage, t)}: ${Math.round(progress * 100)}%` : `${t(`app.work.${workLabel}`)}...`}</span>
          {progressStage ? <progress value={progress} max={1} aria-label={t('app.progressAria')} /> : <progress aria-label={t('app.progressAria')} />}
        </div>
      )}
      {phase !== 'working' && <p className="run-state">{stateText(gameState, t)}</p>}
      {generationFailure && problem ? <GenerationFailedNotice failure={generationFailure} error={problem} onRetry={canRetryGeneration ? () => void generateRun() : undefined} retryDisabled={generationDisabled} /> : problem && <ErrorNotice error={problem} />}

      {phase === 'ready' && (
        <>
          {notice && <div className="notice success apply-notice" role="status"><strong>{t(`app.outcome.${notice}.text`)}</strong><span>{t(`app.outcome.${notice}.sub`)}</span></div>}
          <SummaryChips settings={currentSettings} />
          <div className="run-actions stack">
            <button className="primary big" onClick={() => void generateRun()} disabled={generationDisabled}><span>{t('app.run.randomize')}</span><span aria-hidden="true">→</span></button>
            <button className="secondary" onClick={() => setView('transfer')}>{t('common.loadSeed')}</button>
          </div>
        </>
      )}

      {phase === 'generated' && generation?.ok && (
        <>
          <div className="generated-status" role="status">
            <strong>{t('app.run.readyTitle')}</strong>
            <textarea className="run-logs seed-output" readOnly rows={3} aria-label={t('app.run.seedAria')} value={generation.seedCode} onFocus={(event) => event.currentTarget.select()} />
            <SummaryChips settings={generation.settings ?? currentSettings} />
            {generation.settings && isLoadedSeedModified(generation.settings, currentSettings) && <span className="stale-warning">{t('app.run.stale')}</span>}
          </div>
          <div className="run-actions stack">
            <button className="primary launch" onClick={() => void activate()}><Icon name="arrow" size={18} /><span>{t('app.run.apply')}</span></button>
          </div>
          <div className="seed-row-card">
            <button type="button" className="secondary seed-copy" onClick={() => void copySeed(generation.seedCode)}><Icon name="copy" size={18} /><span>{copied ? t('common.copied') : t('common.copySeed')}</span></button>
            <PopupMenu open={runMenuOpen} onOpenChange={setRunMenuOpen} label={t('common.moreActions')} triggerClassName="icon-button" trigger={<Icon name="more" size={18} />}>
              <button role="menuitem" onClick={() => void generateRun()} disabled={generationDisabled}>{t('app.run.randomizeAgain')}</button>
              <button role="menuitem" onClick={() => { setRunMenuOpen(false); setView('transfer'); }}>{t('common.loadSeed')}</button>
              <button role="menuitem" disabled={!generation.historyId} onClick={() => { setRunMenuOpen(false); if (generation.historyId) openHints(generation.historyId, false); }}>{t('hints.action.view')}</button>
              {internalQa && <button role="menuitem" disabled={!generation.historyId} onClick={() => { setRunMenuOpen(false); if (generation.historyId) setSolverTarget(generation.historyId); }}>{t('solver.action.view')}</button>}
            </PopupMenu>
          </div>
        </>
      )}

      {phase === 'applied' && (
        <>
          {notice && <div className="notice success apply-notice" role="status"><strong>{t(`app.outcome.${notice}.text`)}</strong><span>{t(`app.outcome.${notice}.sub`)}</span></div>}
          {launchMessage && <div className="notice" role="status">{t(`app.launch.${launchMessage}`)}</div>}
          {pendingSeed && <div className="notice" role="status">{t('app.run.pendingRestore')}</div>}
          <div className="run-actions stack">
            <button className="primary launch" onClick={() => void launch()} disabled={!config.gamePath}><Icon name="play" size={18} /><span>{t('common.launchGame')}</span></button>
            <button className="secondary restore" onClick={restore}><Icon name="refresh" size={18} /><span>{pendingSeed ? t('app.run.restoreShared') : t('app.run.restore')}</span></button>
          </div>
          <div className="seed-row-card">
            {appliedEntry && <span className="seed-pill" title={appliedEntry.seedCode}><Icon name="link" size={18} /><span>{t('app.rightCard.seedLabel', { seed: shortSeedCode(appliedEntry.seedCode) })}</span></span>}
            {appliedEntry && <button type="button" className="icon-button" aria-label={copied ? t('common.copied') : t('common.copySeed')} title={copied ? t('common.copied') : t('common.copySeed')} onClick={() => void copySeed(appliedEntry.seedCode)}><Icon name="copy" size={18} /></button>}
            <PopupMenu open={runMenuOpen} onOpenChange={setRunMenuOpen} label={t('common.moreActions')} triggerClassName="icon-button" trigger={<Icon name="more" size={18} />}>
              <button role="menuitem" onClick={() => { setRunMenuOpen(false); setView('transfer'); }}>{t('common.loadSeed')}</button>
              <button role="menuitem" disabled={!appliedEntry?.hintsAvailable} onClick={() => { setRunMenuOpen(false); if (appliedEntry) openHints(appliedEntry.id, false); }}>{t('hints.action.view')}</button>
              {/* Internal QA builds only: the backend reports the field at all only then (docs/INTERNAL_QA.md); a normal build renders nothing here. */}
              {appliedEntry?.solverRouteAvailable !== undefined && <button role="menuitem" disabled={!appliedEntry.solverRouteAvailable} title={appliedEntry.solverRouteAvailable ? '' : t('solver.action.unavailable')} onClick={() => { setRunMenuOpen(false); setSolverTarget(appliedEntry.id); }}>{t('solver.action.view')}</button>}
            </PopupMenu>
          </div>
        </>
      )}

      {phase === 'repair' && (
        <>
          {pendingSeed && <div className="notice" role="status">{t('app.run.pendingRepair')}</div>}
          <div className="run-actions"><button className="primary" onClick={restore}>{t('app.run.restore')}</button></div>
        </>
      )}

      {phase === 'blocked' && pendingSeed && <div className="notice" role="status">{t('app.run.pendingBlocked')}</div>}
    </section>
  );

  const toolsCard = (
    <section className="card tools-card">
      <h2>{t('app.advanced.title')}</h2>
      <div className="run-actions">
        <button className="secondary" onClick={previewPlan} disabled={busy}>{t('app.advanced.preview')}</button>
        <button className="secondary" onClick={() => setRefreshKey((value) => value + 1)} disabled={busy || !config.gamePath}>{t('app.advanced.checkAgain')}</button>
      </div>
      {lastRun && <p>{t('app.advanced.internalSeed', { seed: lastRun.masterSeed, profile: lastRun.profile })}</p>}
      {generation?.ok && <p>{t('app.advanced.files', { path: generation.packagePath, count: generation.manifest.files.length })}</p>}
      <details className="log-panel" onToggle={(event) => setDiagnosticsOpen((event.currentTarget as HTMLDetailsElement).open)}><summary>{t('diagnostics.panel.title')}</summary>{diagnosticsOpen && <DiagnosticsPanel gamePath={config.gamePath} refreshKey={`${lastOperationId ?? ''}|${history.length}|${gameState?.state ?? ''}`} onWorldChanged={refreshHistory} />}</details>
      {devTools && <SmokeTestPanel busy={busy} onCreate={(seed) => { setView('game'); void loadSeed(seed); }} />}
      <pre className="run-logs" aria-label={t('app.advanced.detailsAria')}>{logs.length ? logs.join('\n') : t('app.advanced.nothing')}</pre>
      {plan && (
        <div className="plan-card">
          <h3>{t('app.plan.title')}</h3>
          {plan.behaviors && plan.behaviors.length > 0 && <ul className="plan-behaviors" aria-label={t('app.plan.behaviorsAria')}>{plan.behaviors.map((line) => <li key={line.labelKey ?? line.label}><strong>{behaviorLabel(t, line)}</strong><span>{behaviorValue(t, line)}</span></li>)}</ul>}
          <div className="seed-grid">{plan.stages.map((stage) => <div key={stage.engine}><span>{t(`plan.engines.${stage.engine}`)}</span><strong>{stage.enabled ? stage.seed : t('app.plan.disabled')}</strong></div>)}</div>
          <div className="engine-status-list">{plan.engineStatus.map((status) => <div key={status.name} className="engine-status"><strong>{t(`plan.engines.${status.name}`)}</strong><span className={`pill ${status.ready ? 'ready' : ''}`}>{t(`plan.modes.${status.mode}`)}</span><p>{t(`plan.details.${status.mode === 'executable' && status.ready ? 'ready' : status.mode}`)}</p></div>)}</div>
        </div>
      )}
    </section>
  );

  return (
    <HelpProvider>
      <div className="app-shell">
        <AppHeader tabs={view === 'game'} tab={tab} onTab={setTab} config={config} />
        <div className="app-body">
          <Sidebar view={view} onView={(next) => { setView(next); setViewMessage(''); }} version={__APP_VERSION__} />
          <main className="content" id="main">
            {settingsWarning && <div className="notice">{settingsWarning}</div>}
            {startupError && <div className="notice error">{t('app.startupError.text')}<details><summary>{t('app.startupError.details')}</summary>{startupError}</details></div>}

            {view === 'game' && (
              <div className="game-layout">
                <div className="game-main">
                  <section className="setup-strip" aria-label={t('app.sections.game')}>
                    <Readiness
                      gamePath={config.gamePath}
                      backend={backendOnline}
                      busy={busy}
                      refreshKey={refreshKey}
                      onPath={(path) => { setConfig((current) => ({ ...current, gamePath: path })); setGameState(null); setGeneration(null); setProblem(null); }}
                      onState={setGameState}
                    />
                  </section>
                  {config.gamePath && (
                    <GameFilesCard
                      gamePath={config.gamePath} gameState={gameState} busy={busy} refreshKey={refreshKey}
                      onRestore={() => void restore()}
                      onChanged={() => { setGeneration(null); setProblem(null); setRefreshKey((value) => value + 1); void refreshHistory(); }}
                    />
                  )}
                  <CategoryPanel tab={tab} config={config} onChange={changeSetting} onTab={setTab} worldSummary={worldSummary} />
                  {/* Always mounted (it reports whether the game conveniences are ready); shown in the Extras tab. */}
                  <div className="extras-slot" hidden={tab !== 'extras'}>
                    <GameConvenienceSettings onSkillIssueChange={setSkillIssueModeEnabled} onReadyChange={setGameConveniencesReady} />
                    <ChallengeOverlaySettingsCard />
                  </div>
                  <section className="card history-card">
                    <RunHistoryPanel
                      entries={history} spoilerStorage={spoilerStorage} gameState={gameState} busy={busy}
                      onApply={(entry) => void applyPackage(entry.packagePath)} onRegenerate={(entry) => void regenerate(entry)}
                      onCopy={(entry) => void copySeed(entry.seedCode)} onLaunch={() => void launch()}
                      onDelete={requestDelete} onClear={() => void requestClear('clear')} onRemoveOld={() => void requestClear('old')} onHints={(entry, exportFirst) => openHints(entry.id, exportFirst)} onSolverRoute={(entry) => setSolverTarget(entry.id)} onDiagnostics={(entry) => setDiagnosticsTarget(entry.id)} onSupportBundle={(entry) => void bundleOf(entry)}
                    />
                  </section>
                </div>
                <aside className="game-side">
                  {runPanel}
                  <HelpPanel config={config} alwaysVisible />
                  <div className="side-decor" style={{ backgroundImage: `url(${DECOR.soulFlowers})` }} aria-hidden="true" />
                </aside>
              </div>
            )}

          {view === 'saved' && <PresetsView settings={currentSettings} onResetDefaults={resetSettings} onGoGame={() => setView('game')} message={viewMessage} />}
          {view === 'transfer' && (
            <>
              <header className="view-head"><h1>{t('app.views.transfer.title')}</h1><p>{t('app.views.transfer.note')}</p></header>
              <SeedCodeView current={currentSeed} busy={busy} copied={copied} onCopy={(code) => void copySeed(code)} onLoaded={(seed) => void loadSeed(seed)} withHeader={false} />
              <TransferView
                withHeader={false}
                text={presetText} onText={setPresetText} onExport={() => void exportPreset()} onImport={() => void importPreset()} message={viewMessage}
                problems={presetProblems.length > 0 ? <div className="notice error" role="alert">{t('app.preset.problemsLead')}<ul>{presetProblems.map((problem) => <li key={problem} title={problem}>{problemText(problem)}</li>)}</ul></div> : null}
              />
            </>
          )}
          {view === 'settings' && <AppSettingsView>{toolsCard}</AppSettingsView>}
          {view === 'about' && <AboutView version={__APP_VERSION__} logo={logo} />}

          {diagnosticsTarget && <DiagnosticsPanel gamePath={config.gamePath} worldId={diagnosticsTarget} onClose={() => setDiagnosticsTarget(null)} onWorldChanged={refreshHistory} />}
          {revealDialog}
          {hintTarget && <HintSheetPanel entryId={hintTarget.id} exportFirst={hintTarget.exportFirst} onClose={() => setHintTarget(null)} />}
          {internalQa && solverTarget && <SolverRoutePanel entryId={solverTarget} onClose={() => setSolverTarget(null)} />}
          {historyNote && <div className="notice" role="status">{historyNote}</div>}
          {historyAction?.kind === 'delete' && (
            <ConfirmDialog title={t('history.dialog.deleteTitle')} confirmLabel={t('history.dialog.deleteConfirm')} cancelLabel={t('history.dialog.cancel')} danger busy={historyBusy}
              onConfirm={() => void confirmHistoryAction()} onCancel={() => setHistoryAction(null)}>
              <p>{t('history.dialog.deleteBody')}</p>
              <p className="field-note">{t('history.dialog.safety')}</p>
            </ConfirmDialog>
          )}
          {historyAction && historyAction.kind !== 'delete' && (
            <ConfirmDialog title={t(historyAction.kind === 'clear' ? 'history.dialog.clearTitle' : 'history.dialog.oldTitle')}
              confirmLabel={t(historyAction.kind === 'clear' ? 'history.dialog.clearConfirm' : 'history.dialog.oldConfirm', { count: historyAction.kind === 'clear' ? historyAction.preview.removable : historyAction.preview.removableOld })}
              cancelLabel={t('history.dialog.cancel')} danger busy={historyBusy}
              onConfirm={() => void confirmHistoryAction()} onCancel={() => setHistoryAction(null)}>
              <p>{t(historyAction.kind === 'clear' ? 'history.dialog.clearBody' : 'history.dialog.oldBody', { count: historyAction.kind === 'clear' ? historyAction.preview.removable : historyAction.preview.removableOld })}</p>
              {historyAction.preview.protected > 0 && <p className="notice">{t('history.dialog.protected', { count: historyAction.preview.protected })}</p>}
              {historyAction.kind === 'clear' && historyAction.preview.orphanFolders > 0 && <p className="field-note">{t('history.dialog.orphans', { count: historyAction.preview.orphanFolders })}</p>}
              <p className="field-note">{t('history.dialog.safety')}</p>
            </ConfirmDialog>
          )}
          </main>
        </div>
      </div>
    </HelpProvider>
  );
}
