import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { access, mkdir, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { URL } from 'node:url';
import { hintsHaveSomethingToReveal, isSpoilerSurface, type FogHintsState, type RandomizerConfig, type RunHistoryEntry } from '@ds1tr/contracts';
import { validateInstallation } from './core/installation.js';
import { createPipelinePlan } from './core/pipeline.js';
import { generateRun, type GenerationRequest } from './core/generationPipeline.js';
import { InvalidConfigurationError, validateRandomizerConfig } from './core/configValidation.js';
import { exportPreset, importPreset } from './core/preset.js';
import { GameStateAuthority, defaultStateRoot } from './core/gameState.js';
import { describeEnemyPool } from './adapters/enemyPool.js';
import { discoverGameInstallations } from './core/gameDiscovery.js';
import { userMessageFor } from './core/userMessages.js';
import { worldDataOptionsForProfile } from './adapters/fogPrerequisites.js';
import { prepareWorldData } from './adapters/worldData.js';
import { RunHistory } from './core/runHistory.js';
import { clearHistory, deleteRun, previewCleanup } from './core/historyCleanup.js';
import { loadPersistedSettings, savePersistedSettings } from './core/settingsStore.js';
import { prepareRun, type RunRequestBody } from './core/seededRun.js';
import { decodeSeedCode } from './core/seedCode.js';
import { smokeTestWorlds } from './core/smokeTests.js';
import { currentGenerationProfile, resolveGenerationProfile, supportedGenerationProfiles } from './core/generationProfiles.js';
import { emptyHintDocument, hintsAvailableFor, hintsForEntry, persistHints } from './core/hintStore.js';
import { fogConnectionsForEntry, fogHintsStateFor, fogHostLogFor, persistFogConnections } from './core/fogConnectionsStore.js';
import { SpoilerIntegrity } from './core/spoilerIntegrity.js';
import { manifestTextWithoutPlacementAreas, withoutPlacementAreas } from './core/manifestRedaction.js';
import { backendBoot, breadcrumb, trackRequest } from './core/breadcrumb.js';
import { internalQaEnabled } from './core/internalQa.js';
import { persistSolverWitness, solverRouteAvailableFor, solverRouteForEntry } from './core/solverWitnessStore.js';
import { AppLogger, LOG_STAGES, type LogLevel, type LogStage } from './core/appLog.js';
import { OperationTracker } from './core/operations.js';
import { ACTIVITY_ROUTES, ActivityTracker } from './core/activity.js';
import { createRedactor, redactionContext, redactJson } from './core/redaction.js';
import { assembleSupportBundle, gatherDiagnostics, supportRedaction, type SupportDependencies } from './core/support.js';
import { writeFile } from 'node:fs/promises';

const HOST = process.env.DS1TR_HOST ?? '127.0.0.1';
const PORT = Number(process.env.DS1TR_PORT ?? 43177);
const TOKEN = process.env.DS1TR_API_TOKEN;
// The single backup/restore authority is also the only trusted pristine source.
const authority = new GameStateAuthority({ stateRoot: defaultStateRoot() });
const generationDependencies = {
  getPristineSource: (gamePath: string) => authority.getPristineSource(gamePath),
};
const runRoot = path.join(defaultStateRoot(), 'runs');
const history = new RunHistory(defaultStateRoot());
// Spoiler Integrity (docs/HINT_SHEET.md): which worlds this installation has revealed, keyed by Seed Code, in a ledger of its own that no history cleanup touches.
const spoilerIntegrity = new SpoilerIntegrity(defaultStateRoot(), {
  knownSeedCodes: async () => (await history.list()).map((entry) => entry.seedCode),
  onProblem: (message) => logger.warning('APP', `spoiler integrity: ${message}`),
});
// Support logging (docs/DIAGNOSTICS.md): structured lines with a stage and a correlation id, secrets removed as they are written.
const logger = new AppLogger(path.join(defaultStateRoot(), 'logs', 'backend.log'), { redact: createRedactor(redactionContext({ directories: [] })) });
const operations = new OperationTracker(defaultStateRoot(), logger);
// What is working on files right now: the desktop shell asks before it restarts to install an update (docs/AUTO_UPDATE.md).
const activity = new ActivityTracker();
/**
 * Where the spoiler log of a run is. A combined-only package holds it; a world randomizer package does not, so the log of the
 * item/enemy stage (the last combined attempt of the run folder) is used. Nothing is copied into the package.
 */
async function findSpoiler(workspacePath: string, packagePath: string): Promise<string | null> {
  const exists = (file: string) => access(file).then(() => true, () => false);
  const inPackage = path.join(packagePath, 'spoiler.txt');
  if (await exists(inPackage)) return inPackage;
  try {
    const attempts = (await readdir(workspacePath)).filter((name) => /^combined-\d+$/u.test(name)).sort((a, b) => Number(b.slice(9)) - Number(a.slice(9)));
    for (const attempt of attempts) {
      const seeds = (await readdir(path.join(workspacePath, attempt))).filter((name) => name.startsWith('seed_'));
      for (const seed of seeds) {
        const candidate = path.join(workspacePath, attempt, seed, 'spoiler.txt');
        if (await exists(candidate)) return candidate;
      }
    }
  } catch { /* no spoiler log */ }
  return null;
}

/** Whether this installation has recorded the reveal of the world (the data endpoints that can tell where things are refuse anything else). */
async function isRevealed(entry: RunHistoryEntry): Promise<boolean> {
  return (await spoilerIntegrity.info(entry.seedCode)).status === 'SPOILED';
}
const SPOILER_NOT_REVEALED = { ok: false, code: 'SPOILER_NOT_REVEALED', message: 'This world has not been revealed yet. Confirm the spoiler warning first.' } as const;

const APP_VERSION = '0.46.2';
/** The version the person sees (set by the desktop shell); recorded with every run in the history so an old QA build is recognizable. */
const DESKTOP_VERSION = process.env.DS1TR_DESKTOP_VERSION ?? APP_VERSION;
/** Internal QA (docs/INTERNAL_QA.md): the solver route is written, served and bundled only when this is on. Decided once, from the environment and the build, never by the renderer. */
const INTERNAL_QA = internalQaEnabled(process.env, process.env.DS1TR_RUNTIME_ROOT);
const runDependencies = { ...generationDependencies, appVersion: APP_VERSION };
const supportDependencies: SupportDependencies = {
  stateRoot: defaultStateRoot(), runRoot, userDataDir: process.env.DS1TR_USER_DATA ?? null, appLogPath: process.env.DS1TR_APP_LOG ?? null,
  backendLogPath: logger.file, runtimeRoot: process.env.DS1TR_RUNTIME_ROOT ?? null, appVersion: APP_VERSION, env: process.env,
  listHistory: () => history.list(), detectState: (gamePath) => authority.detectState(gamePath),
};

function send(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, X-DS1TR-Token',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  });
  res.end(JSON.stringify(body));
}

async function readJson<T>(req: http.IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  const raw = Buffer.concat(chunks).toString('utf8');
  return JSON.parse(raw || '{}') as T;
}

backendBoot();

/** Routes that read the game folder or take long even though they are not "activities". */
const BREADCRUMB_ROUTES: ReadonlySet<string> = new Set(['/api/installation/validate', '/api/game/detect', '/api/game/state', '/api/pipeline/plan']);

const server = http.createServer(async (req, res) => {
  // The packaged renderer has a null file origin; Vite uses its local dev origin.
  // Reject ordinary web pages before they can call game-mutating endpoints.
  const origin = req.headers.origin;
  if (origin && origin !== 'null' && origin !== 'http://127.0.0.1:5173') {
    return send(res, 403, { error: 'Origin not allowed' });
  }
  if (req.method === 'OPTIONS') return send(res, 204, null);
  if (TOKEN && req.headers['x-ds1tr-token'] !== TOKEN) return send(res, 403, { error: 'Invalid desktop session token.' });

  try {
    const url = new URL(req.url ?? '/', `http://${HOST}:${PORT}`);
    const activityKind = req.method === 'POST' ? ACTIVITY_ROUTES.get(url.pathname) : undefined;
    if (activityKind) res.once('close', activity.begin(activityKind));
    // The routes that touch the game or take long leave START / DONE breadcrumbs (docs/STARTUP_DIAGNOSTICS.md); the rest are not worth a flushed line.
    if (activityKind || BREADCRUMB_ROUTES.has(url.pathname)) res.once('close', trackRequest(url.pathname));

    if (req.method === 'GET' && url.pathname === '/api/health') {
      return send(res, 200, { ok: true, service: 'ds1-triple-randomizer-backend', version: APP_VERSION });
    }

    // What this build offers beyond the product. The renderer has no setting for it: it only asks (docs/INTERNAL_QA.md).
    if (req.method === 'GET' && url.pathname === '/api/capabilities') {
      return send(res, 200, { ok: true, internalQa: INTERNAL_QA });
    }

    if (req.method === 'GET' && url.pathname === '/api/activity') {
      return send(res, 200, { ok: true, ...activity.snapshot() });
    }

    if (req.method === 'POST' && url.pathname === '/api/installation/validate') {
      const body = await readJson<{ gamePath?: string }>(req);
      return send(res, 200, await validateInstallation(body.gamePath ?? ''));
    }

    if (req.method === 'POST' && url.pathname === '/api/game/detect') {
      return send(res, 200, { installations: await discoverGameInstallations() });
    }

    if (req.method === 'POST' && url.pathname === '/api/world-data/prepare') {
      const body = await readJson<{ gamePath?: string; seedCode?: string }>(req);
      const pristine = body.gamePath ? await authority.getPristineSource(body.gamePath) : null;
      if (!pristine) {
        return send(res, 409, { ok: false, code: 'PRISTINE_IMPORT_REQUIRED', userMessage: 'Dark Souls Remastered has not been checked yet.', technical: 'No verified pristine snapshot for this installation.' });
      }
      let profile = currentGenerationProfile();
      if (body.seedCode !== undefined) {
        const decoded = decodeSeedCode(typeof body.seedCode === 'string' ? body.seedCode : '');
        if (!decoded.ok) return send(res, 400, { ok: false, code: decoded.code, userMessage: decoded.message, technical: decoded.technical });
        const seededProfile = resolveGenerationProfile(decoded.envelope.profile);
        if (!seededProfile) return send(res, 400, { ok: false, code: 'GENERATION_PROFILE_UNSUPPORTED', userMessage: 'This Seed Code uses a generation profile this application cannot run.' });
        profile = seededProfile;
      }
      const result = await prepareWorldData(worldDataOptionsForProfile(profile, pristine.directory));
      return send(res, result.ok ? 200 : 409, result.ok ? { ok: true } : result);
    }

    if (req.method === 'POST' && url.pathname === '/api/pipeline/plan') {
      const config = await readJson<RandomizerConfig>(req);
      return send(res, 200, await createPipelinePlan(config));
    }

    if (req.method === 'POST' && url.pathname === '/api/enemy-pool') {
      const body = await readJson<{ gamePath?: string }>(req);
      const pristine = body.gamePath ? await authority.getPristineSource(body.gamePath) : null;
      const result = await describeEnemyPool(pristine);
      return send(res, result.ok ? 200 : 409, result);
    }

    if (req.method === 'POST' && url.pathname === '/api/preset/export') {
      const config = await readJson<RandomizerConfig>(req);
      validateRandomizerConfig(config);
      return send(res, 200, exportPreset(config));
    }

    if (req.method === 'POST' && url.pathname === '/api/preset/import') {
      const body = await readJson<{ text?: string }>(req);
      const result = importPreset(typeof body.text === 'string' ? body.text : '');
      return send(res, result.ok ? 200 : 400, result);
    }

    if (req.method === 'POST' && url.pathname === '/api/game/state') {
      const body = await readJson<{ gamePath?: string }>(req);
      return send(res, 200, await authority.detectState(body.gamePath ?? ''));
    }

    if (req.method === 'POST' && url.pathname === '/api/game/import') {
      const body = await readJson<{ gamePath?: string }>(req);
      const result = await authority.importPristine(body.gamePath ?? '');
      return send(res, result.ok ? 200 : 409, result);
    }

    if (req.method === 'POST' && url.pathname === '/api/game/activate') {
      const body = await readJson<{ gamePath?: string; packagePath?: string }>(req);
      if (!body.gamePath || !body.packagePath) return send(res, 400, { error: 'Game and package paths are required.' });
      const operation = operations.begin('apply');
      const result = await authority.activate(body.gamePath, body.packagePath);
      if (result.ok) await history.markApplied(body.packagePath).catch(() => undefined);
      if (result.ok) operation.finish({ ok: true });
      else { operation.note('error', 'APPLY', `${result.code}: ${result.message}`, result.code); operation.finish({ ok: false, code: result.code }); }
      return send(res, result.ok ? 200 : 409, { ...result, correlationId: operation.correlationId });
    }

    if (req.method === 'POST' && url.pathname === '/api/game/restore') {
      const body = await readJson<{ gamePath?: string }>(req);
      if (!body.gamePath) return send(res, 400, { error: 'Game path is required.' });
      const operation = operations.begin('restore');
      const result = await authority.restore(body.gamePath);
      if (result.ok) await history.markRestored().catch(() => undefined);
      if (result.ok) operation.finish({ ok: true });
      else { operation.note('error', 'RESTORE', `${result.code}: ${result.message}`, result.code); operation.finish({ ok: false, code: result.code }); }
      return send(res, result.ok ? 200 : 409, { ...result, correlationId: operation.correlationId });
    }

    if (req.method === 'POST' && url.pathname === '/api/seed/decode') {
      const body = await readJson<{ seedCode?: string }>(req);
      const decoded = decodeSeedCode(typeof body.seedCode === 'string' ? body.seedCode : '');
      return send(res, decoded.ok ? 200 : 400, decoded.ok
        ? { ok: true, seedCode: decoded.seedCode, profile: decoded.envelope.profile, masterSeed: decoded.envelope.masterSeed, settings: decoded.envelope.settings }
        : { ok: false, code: decoded.code, message: decoded.message, technical: decoded.technical });
    }

    if (req.method === 'POST' && url.pathname === '/api/smoke/list') {
      return send(res, 200, smokeTestWorlds());
    }

    if (req.method === 'POST' && url.pathname === '/api/history/list') {
      const entries = await history.list();
      const integrity = await spoilerIntegrity.infoMany(entries.map((entry) => entry.seedCode));
      return send(res, 200, { entries: await Promise.all(entries.map(async (entry) => { const fogHints = await fogHintsStateFor(entry, runRoot).catch((): FogHintsState => 'unavailable'); return ({ ...entry, hintsAvailable: fogHints === 'available' || await hintsAvailableFor(entry, runRoot).catch(() => false), fogHints, spoilerIntegrity: integrity.get(entry.seedCode) ?? { status: 'UNKNOWN' as const }, ...(INTERNAL_QA ? { solverRouteAvailable: await solverRouteAvailableFor(entry, runRoot).catch(() => false) } : {}) }); })), supportedProfiles: supportedGenerationProfiles() });
    }

    // Delete one run: its record and the run folder it owns (docs/RUN_HISTORY_CLEANUP.md). The applied run is refused.
    if (req.method === 'POST' && url.pathname === '/api/history/delete') {
      const body = await readJson<{ id?: string }>(req);
      if (typeof body.id !== 'string') return send(res, 200, { ok: false, code: 'RUN_NOT_FOUND', message: 'This run is no longer in the history.' });
      return send(res, 200, await deleteRun(history, body.id, runRoot, defaultStateRoot()));
    }

    // What a cleanup would remove; asking changes nothing.
    if (req.method === 'POST' && url.pathname === '/api/history/cleanup-preview') {
      return send(res, 200, await previewCleanup(await history.list(), runRoot, defaultStateRoot(), currentGenerationProfile().id));
    }

    // "Clear history": every run except the applied one, plus the run folders nothing points at (failed or interrupted runs). "Remove old runs": only runs of an older profile.
    if (req.method === 'POST' && url.pathname === '/api/history/clear') {
      const body = await readJson<{ onlyOldProfiles?: boolean }>(req);
      const current = currentGenerationProfile().id;
      return send(res, 200, await clearHistory(history, runRoot, defaultStateRoot(), {
        includeOrphans: body.onlyOldProfiles !== true, currentProfile: current,
        ...(body.onlyOldProfiles === true ? { select: (entry) => entry.profile !== current } : {}),
      }));
    }

    if (req.method === 'POST' && url.pathname === '/api/history/spoiler') {
      const body = await readJson<{ id?: string }>(req);
      const entry = typeof body.id === 'string' ? await history.get(body.id) : null;
      if (!entry?.spoilerPath) return send(res, 200, { ok: false, code: 'SPOILER_NONE', message: 'This world has no spoiler file.' });
      if (!await isRevealed(entry)) return send(res, 200, SPOILER_NOT_REVEALED);
      try {
        return send(res, 200, { ok: true, text: await readFile(entry.spoilerPath, 'utf8') });
      } catch {
        return send(res, 200, { ok: false, code: 'SPOILER_UNAVAILABLE', message: 'The spoiler file is no longer available. Use Regenerate files to create it again.' });
      }
    }

    if (req.method === 'POST' && url.pathname === '/api/hints/get') {
      const body = await readJson<{ id?: string }>(req);
      const entry = typeof body.id === 'string' ? await history.get(body.id) : null;
      if (!entry) return send(res, 200, { ok: false, code: 'HINTS_UNAVAILABLE' });
      // The hint data is spoilers: it leaves the backend only after this installation has recorded the reveal (a world with nothing to reveal has no spoilers to guard).
      if (hintsHaveSomethingToReveal(entry.settings) && !await isRevealed(entry)) return send(res, 200, SPOILER_NOT_REVEALED);
      const items = await hintsForEntry(entry, runRoot, APP_VERSION).catch(() => null);
      const fogState = await fogHintsStateFor(entry, runRoot).catch((): FogHintsState => 'unavailable');
      const fog = fogState === 'available' ? await fogConnectionsForEntry(entry, runRoot).catch(() => null) : null;
      if (!items && !fog) return send(res, 200, { ok: false, code: 'HINTS_UNAVAILABLE' });
      // A world with no item hints (Fog only, or an older world) still has a sheet: an empty one, with the reason the Items tab gives.
      const itemsState = items ? 'available' : entry.settings.items.enabled ? 'unavailable' : 'disabled';
      const document = items ?? emptyHintDocument(entry, APP_VERSION);
      return send(res, 200, { ok: true, document, itemsState, fog, fogState: fog ? 'available' : fogState === 'available' ? 'unavailable' : fogState });
    }

    // The one place a world becomes SPOILED. The record is written (and flushed) first; only a success lets the caller ask for the data, and every data endpoint checks the record again.
    if (req.method === 'POST' && url.pathname === '/api/spoiler/reveal') {
      const body = await readJson<{ id?: string; surface?: string }>(req);
      const entry = typeof body.id === 'string' ? await history.get(body.id) : null;
      if (!entry) return send(res, 200, { ok: false, code: 'RUN_NOT_FOUND' });
      if (!isSpoilerSurface(body.surface)) return send(res, 200, { ok: false, code: 'SURFACE_INVALID' });
      const result = await spoilerIntegrity.reveal(entry.seedCode, body.surface);
      if (!result.ok) logger.warning('APP', `spoiler reveal refused: ${result.code}`, { code: result.code });
      return send(res, 200, result.ok ? { ok: true, integrity: result.info } : { ok: false, code: result.code });
    }

    // Generation artifacts of one world for Diagnostics: what exists, and which of them reveal the world.
    if (req.method === 'POST' && url.pathname === '/api/history/artifacts') {
      const body = await readJson<{ id?: string }>(req);
      const entry = typeof body.id === 'string' ? await history.get(body.id) : null;
      if (!entry) return send(res, 200, { ok: false, code: 'RUN_NOT_FOUND' });
      const present = (file: string | null | undefined) => (file ? access(file).then(() => true, () => false) : Promise.resolve(false));
      return send(res, 200, {
        ok: true, spoilerIntegrity: await spoilerIntegrity.info(entry.seedCode),
        artifacts: [
          { kind: 'run-manifest', available: await present(entry.manifestPath), spoiler: false },
          { kind: 'raw-spoiler', available: await present(entry.spoilerPath), spoiler: true },
          { kind: 'fog-host-log', available: await present(await fogHostLogFor(entry, runRoot).catch(() => null)), spoiler: true },
        ],
      });
    }

    if (req.method === 'POST' && url.pathname === '/api/history/artifact') {
      const body = await readJson<{ id?: string; kind?: string }>(req);
      const entry = typeof body.id === 'string' ? await history.get(body.id) : null;
      if (!entry) return send(res, 200, { ok: false, code: 'RUN_NOT_FOUND' });
      const file = body.kind === 'run-manifest' ? entry.manifestPath : body.kind === 'raw-spoiler' ? entry.spoilerPath : body.kind === 'fog-host-log' ? await fogHostLogFor(entry, runRoot).catch(() => null) : undefined;
      if (file === undefined) return send(res, 200, { ok: false, code: 'ARTIFACT_UNKNOWN' });
      // The manifest is shown without what tells where a key went (`manifestRedaction.ts`); the raw spoiler and the FogHost log can tell where things are, so they wait for the reveal.
      if (body.kind !== 'run-manifest' && !await isRevealed(entry)) return send(res, 200, SPOILER_NOT_REVEALED);
      if (!file) return send(res, 200, { ok: false, code: 'ARTIFACT_UNAVAILABLE' });
      try {
        // Shown in the interface, so it has been through the same redaction as the support bundle.
        const raw = await readFile(file, 'utf8');
        const shown = body.kind === 'run-manifest' ? manifestTextWithoutPlacementAreas(raw) : raw;
        if (shown === null) return send(res, 200, { ok: false, code: 'ARTIFACT_UNAVAILABLE' });
        return send(res, 200, { ok: true, text: createRedactor(supportRedaction(supportDependencies, undefined))(shown) });
      } catch { return send(res, 200, { ok: false, code: 'ARTIFACT_UNAVAILABLE' }); }
    }

    if (INTERNAL_QA && req.method === 'POST' && url.pathname === '/api/solver-route/get') {
      const body = await readJson<{ id?: string }>(req);
      const entry = typeof body.id === 'string' ? await history.get(body.id) : null;
      const route = entry ? await solverRouteForEntry(entry, runRoot).catch(() => null) : null;
      return send(res, 200, route ? { ok: true, document: route.document, markdown: route.markdown } : { ok: false, code: 'SOLVER_ROUTE_UNAVAILABLE' });
    }

    if (req.method === 'POST' && url.pathname === '/api/diagnostics') {
      const body = await readJson<{ gamePath?: string; language?: string; worldId?: string }>(req);
      const gamePath = typeof body.gamePath === 'string' ? body.gamePath : undefined;
      const diagnostics = await gatherDiagnostics(supportDependencies, { gamePath, language: body.language, worldId: typeof body.worldId === 'string' ? body.worldId : undefined });
      // Everything the interface shows or copies has been through the same redaction as the support bundle.
      return send(res, 200, { ok: true, diagnostics: redactJson(diagnostics, createRedactor(supportRedaction(supportDependencies, gamePath))) });
    }

    if (req.method === 'POST' && url.pathname === '/api/support/bundle') {
      const body = await readJson<{ gamePath?: string; language?: string; worldId?: string; summaryText?: unknown; readmeText?: unknown }>(req);
      const bundle = await assembleSupportBundle(supportDependencies, {
        gamePath: typeof body.gamePath === 'string' ? body.gamePath : undefined, language: body.language, worldId: typeof body.worldId === 'string' ? body.worldId : undefined,
        summaryText: typeof body.summaryText === 'string' ? body.summaryText : '', readmeText: typeof body.readmeText === 'string' ? body.readmeText : '',
      });
      if (!bundle.ok) {
        logger.error('APP', `support bundle refused: ${bundle.code}`, { code: bundle.code });
        return send(res, 200, { ok: false, code: bundle.code });
      }
      logger.info('APP', `support bundle made: ${bundle.report.entries.length} files, ${bundle.report.totalBytes} bytes, ${bundle.report.redactions} redactions`);
      return send(res, 200, { ok: true, fileName: bundle.fileName, contentBase64: bundle.archive.toString('base64'), report: bundle.report });
    }

    // The interface reports its own problems here so they carry the same correlation id as the backend's lines.
    if (req.method === 'POST' && url.pathname === '/api/log') {
      const body = await readJson<{ level?: string; stage?: string; message?: unknown; correlationId?: unknown; code?: unknown }>(req);
      const level: LogLevel = body.level === 'error' || body.level === 'warning' || body.level === 'debug' ? body.level : 'info';
      const stage: LogStage = (LOG_STAGES as readonly string[]).includes(body.stage ?? '') ? body.stage as LogStage : 'APP';
      logger.log(level, stage, typeof body.message === 'string' ? body.message.slice(0, 2000) : '', {
        source: 'renderer', ...(typeof body.correlationId === 'string' ? { correlationId: body.correlationId.slice(0, 64) } : {}), ...(typeof body.code === 'string' ? { code: body.code.slice(0, 64) } : {}),
      });
      return send(res, 200, { ok: true });
    }

    if (req.method === 'POST' && url.pathname === '/api/settings/load') {
      const loaded = await loadPersistedSettings(defaultStateRoot());
      return send(res, 200, loaded);
    }

    if (req.method === 'POST' && url.pathname === '/api/settings/save') {
      const body = await readJson<{ settings?: unknown; generateSpoilerLog?: boolean }>(req);
      try {
        await savePersistedSettings(defaultStateRoot(), { settings: body.settings as never, generateSpoilerLog: body.generateSpoilerLog === true });
      } catch {
        return send(res, 400, { ok: false });
      }
      return send(res, 200, { ok: true });
    }

    if (req.method === 'POST' && url.pathname === '/api/runs/generate') {
      const body = await readJson<RunRequestBody>(req);
      const prepared = prepareRun(body);
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        'Access-Control-Allow-Origin': 'null',
      });
      if (!prepared.ok) {
        const refused = operations.begin('generate');
        refused.note('warning', 'SEED', `the request was refused: ${prepared.code}`, prepared.code);
        refused.finish({ ok: false, code: prepared.code, stage: 'seed' });
        res.write(`event: result\ndata: ${JSON.stringify({ ok: false, code: prepared.code, message: prepared.message, stage: 'seed', technical: prepared.technical, correlationId: refused.correlationId })}\n\n`);
        return res.end();
      }
      const workspacePath = path.join(runRoot, randomUUID());
      await mkdir(workspacePath, { recursive: true });
      const operation = operations.begin('generate', {
        seedCode: prepared.seedCode, profile: prepared.profile.id, workspacePath,
        plan: { items: prepared.config.items.enabled, enemies: prepared.config.enemies.enabled },
      });
      try {
        const result = await generateRun({
          config: prepared.config, workspacePath, profile: prepared.profile, seedCode: prepared.seedCode,
          skillIssueMode: body.localGameplay?.skillIssueMode === true,
        }, (event) => {
          operation.event(event);
          res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
        }, runDependencies);
        if (result.ok) {
          const spoilerPath = await findSpoiler(workspacePath, result.packagePath);
          // The hint data is built once, from the placements the generator just wrote, and kept next to the run (never in the package).
          const hintsPath = await persistHints(workspacePath, {
            seedCode: prepared.seedCode, profile: prepared.profile.id, createdAt: new Date().toISOString(), appVersion: APP_VERSION, settings: prepared.envelope.settings,
          }).catch(() => null);
          // World / Fog hint data: the connection list of the ACCEPTED Fog attempt, kept next to the run (never in the package; docs/HINT_SHEET.md). Not internal QA: it holds connections only.
          await persistFogConnections(workspacePath, { seedCode: prepared.seedCode, profile: prepared.profile.id, appVersion: APP_VERSION, attempts: result.manifest.attempts }).catch(() => null);
          // Spoiler Integrity: a Seed Code this installation has never seen starts UNSPOILED; one already in the history (a regeneration) keeps its record. Done before the history entry exists.
          await spoilerIntegrity.recordGenerated(prepared.seedCode, await history.hasSeed(prepared.seedCode).catch(() => true)).catch(() => undefined);
          // Internal QA only: the solver witness of the ACCEPTED Fog attempt is kept next to the run (never in the package; docs/SOLVER_WITNESS.md, docs/INTERNAL_QA.md).
          if (INTERNAL_QA) {
            await persistSolverWitness(workspacePath, {
              seedCode: prepared.seedCode, profile: prepared.profile.id, appVersion: APP_VERSION, masterSeed: prepared.config.masterSeed, attempts: result.manifest.attempts,
            }).catch(() => null);
          }
          // The same world generated again (Load seed, Regenerate files) refreshes its entry; it is not a new run.
          const entry = await history.addOrRefresh({
            seedCode: prepared.seedCode, profile: prepared.profile.id, masterSeed: prepared.config.masterSeed, settings: prepared.envelope.settings,
            packagePath: result.packagePath, manifestPath: result.manifestPath, spoilerPath, hintsPath, appVersion: DESKTOP_VERSION,
          }).catch(() => null);
          operation.set({ historyId: entry?.id ?? null, packagePath: result.packagePath });
          operation.finish({ ok: true });
          // The interface needs the master seed and the file list of the manifest, not where each key went.
          res.write(`event: result\ndata: ${JSON.stringify({ ...result, manifest: withoutPlacementAreas(result.manifest), seedCode: prepared.seedCode, profile: prepared.profile.id, masterSeed: prepared.config.masterSeed, historyId: entry?.id ?? null, settings: prepared.envelope.settings, correlationId: operation.correlationId })}\n\n`);
        } else {
          // The manifest of a failed attempt (attempts, retry reasons, validation notes) is kept next to the run so a support bundle can carry it.
          await writeFile(path.join(workspacePath, 'failed-manifest.json'), JSON.stringify(result.manifest, null, 2)).catch(() => undefined);
          operation.finish({ ok: false, code: result.code, stage: result.stage });
          res.write(`event: result\ndata: ${JSON.stringify({ ...result, correlationId: operation.correlationId })}\n\n`);
        }
      } catch (error) {
        operation.note('error', 'SERVER', `unexpected failure: ${String(error)}`, 'PIPELINE_FAILED');
        operation.finish({ ok: false, code: 'PIPELINE_FAILED', stage: 'generation' });
        res.write(`event: result\ndata: ${JSON.stringify({ ok: false, code: 'PIPELINE_FAILED', message: userMessageFor('PIPELINE_FAILED', String(error)), stage: 'generation', correlationId: operation.correlationId })}\n\n`);
      }
      return res.end();
    }

    if (req.method === 'POST' && url.pathname === '/api/randomize') {
      const request = await readJson<GenerationRequest>(req);
      validateRandomizerConfig(request.config);
      if (req.headers.accept?.includes('text/event-stream')) {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
          'Access-Control-Allow-Origin': 'null',
        });
        let result;
        try {
          result = await generateRun(request, (event) => {
            res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
          }, generationDependencies);
        } catch (error) {
          result = { ok: false, code: 'PIPELINE_FAILED',
            message: error instanceof Error ? error.message : String(error) };
        }
        res.write(`event: result\ndata: ${JSON.stringify(result)}\n\n`);
        return res.end();
      }
      const result = await generateRun(request, undefined, generationDependencies);
      return send(res, result.ok ? 200 : 409, result);
    }

    return send(res, 404, { error: 'Not found' });
  } catch (error) {
    if (error instanceof InvalidConfigurationError) {
      return send(res, 400, { error: 'Invalid configuration', problems: error.problems });
    }
    return send(res, 500, { error: error instanceof Error ? error.message : String(error) });
  }
});

// Creates the ledger on first start, recording every world already in the history as UNKNOWN before anything new can be generated.
void spoilerIntegrity.infoMany([]).catch(() => undefined);

server.listen(PORT, HOST, () => {
  const address = server.address();
  breadcrumb('BACKEND_LISTENING', 'INFO', { port: typeof address === 'object' && address ? address.port : PORT });
  console.log(`[backend] http://${HOST}:${typeof address === 'object' && address ? address.port : PORT}`);
});
process.on('message', (message) => {
  if (message === 'shutdown') server.close(() => process.exit(0));
});
