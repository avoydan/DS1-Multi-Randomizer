import { DEFAULT_GENERATION_SETTINGS } from '@ds1tr/contracts';
import type { ChallengeOverlayCapabilities, ChallengeOverlaySettings, ChallengeOverlayView, OverlayPreviewRequest, OverlayPreviewResult } from '@ds1tr/contracts';
import { isAppLanguage, type AppLanguage, type LanguageSetting } from '../src/i18n/languages';
// The preview of the Challenge Overlay settings uses the REAL placement code of the main process (pure, no Electron); only the answers around it are canned.
// @ts-ignore the compiled electron module has no declaration file
import { cardSize, computeOverlayPlacement } from '../dist-electron/challengeOverlayGeometry.js';
// @ts-ignore the compiled electron module has no declaration file
import { applyOverlayChange, normalizeOverlaySettings } from '../dist-electron/challengeOverlaySettings.js';
const query = new URLSearchParams(window.location.search);
const phase = query.get('phase') ?? 'applied';
const requestedLanguage = query.get('lang');
const lang: AppLanguage = isAppLanguage(requestedLanguage) ? requestedLanguage : 'pl';
// ?components=missing | data-failed shows the global readiness status in its failure states.
const components = query.get('components');
// ?generate=fail makes every generation end as FOG_RETRIES_EXHAUSTED (the failure notice); ?generate=retry-fail makes the FIRST generation fail and the next succeed.
const generate = query.get('generate');
let generations = 0;
const API = 'http://preview.invalid';
const seed = 'DS1TR1-06NWCQQ3-K2HXEE4P-MTBAC9GP-CTK1D8RN-SSM8ACWM-58EE9B2F-B5PG6BHQ-8SNSMRAH-TC00069W-JAR0';
// Original game files card: ok (default) | confirm (unknown build, needs the person's confirmation) | mismatch (saved copy differs from the known original)
const files = query.get('files') ?? 'ok';
const stateOf: Record<string, string> = { applied: 'active', repair: 'interrupted', blocked: 'version-changed' };
// ?retired=1 shows the history entry of a retired generation profile (ds1tr-gen-v2).
const retired = query.get('retired') === '1';
// ?history=files shows a history entry whose generated files are still on disk (Apply to game, or Launch game for the applied one).
const historyFiles = query.get('history') === 'files';
// Spoiler Integrity (docs/HINT_SHEET.md): ?integrity=unspoiled|spoiled|unknown sets the starting status, ?fog=available|disabled|unavailable the Fog data, ?items=off removes the item hints.
// Revealing in the preview flips the status in memory, like the backend does on disk.
type Integrity = { status: 'UNSPOILED' | 'SPOILED' | 'UNKNOWN'; firstViewedAt: string | null; lastViewedAt: string | null; firstSurface: string | null };
const startStatus = (query.get('integrity') ?? 'unspoiled').toUpperCase() as Integrity['status'];
const fogHints = query.get('fog') ?? 'available';
const itemsOff = query.get('items') === 'off';
// ?storage=degraded|unavailable shows the protected storage notice of Run history; ?hints=unreadable makes the sealed data unreadable after the reveal.
const storageNotice = query.get('storage') ?? 'ready';
const hintsUnreadable = query.get('hints') === 'unreadable';
let integrity: Integrity = startStatus === 'SPOILED' ? { status: 'SPOILED', firstViewedAt: '2026-12-09T20:15:00.000Z', lastViewedAt: '2026-12-09T20:15:00.000Z', firstSurface: 'hints' } : { status: startStatus, firstViewedAt: null, lastViewedAt: null, firstSurface: null };
const gate = (area: string, id: string | null, text: string | null) => ({ area, id, text });
const fogConnections = [
  { from: gate('anorlondo_main', 'o5865_0000', 'anorlondo-main-building-wall'), to: gate('depths_gaping', 'o1400_0000', 'To Gaping Dragon'), twoWay: true, fixed: false },
  { from: gate('anorlondo_cathedral', 'o5860_0000', 'anor-londo-os-boundary'), to: gate('demonruins_izalith', 'o4972_0000', 'demonruins-bed-of-chaos-boundary'), twoWay: true, fixed: false },
  { from: gate('asylum', 'o2100_0000', 'The painting interaction relocates the player to pristine Painted World region 1102510; the Doll gate stays at its original source interaction.'), to: gate('paintedworld_courtyard', 'o2101_0000', 'painted-world-courtyard-wall'), twoWay: false, fixed: false },
  { from: gate('blighttown_upper', 'o3300_0000', 'blighttown-upper-pit-wall'), to: gate('blighttown_swamp', 'o3301_0000', null), twoWay: false, fixed: false },
  { from: gate('undeadburg_main', 'o1100_0000', 'burg-capra-boundary'), to: gate('undeadparish_main', 'o1101_0000', 'parish-upper-burg-wall'), twoWay: true, fixed: false },
  { from: gate('firelink_main', 'o1000_0000', 'After Artorias'), to: gate('undeadburg_main', 'o1001_0000', null), twoWay: true, fixed: true },
  { from: gate('catacombs_upper', 'o4000_0000', 'catacombs-patches-bridge-wall'), to: gate('tomb_upper', 'o4001_0000', 'tomb-upper-lower-wall'), twoWay: true, fixed: false },
  { from: gate('darkroot_garden', 'o5000_0000', 'darkroot-crest-gate'), to: gate('darkroot_basin', 'o5001_0000', 'darkroot-butterfly-boundary'), twoWay: true, fixed: false },
  { from: gate('newlondo_ruins', 'o6000_0000', 'newlondo-four-kings-boundary'), to: gate('valley_drakes', 'o6001_0000', null), twoWay: false, fixed: false },
  { from: gate('sens_roof', 'o7000_0000', 'sens-roof-wall'), to: gate('anorlondo_main', 'o7001_0000', null), twoWay: true, fixed: false },
];
const fogDocument = { format: 'ds1tr-fog-connections', schemaVersion: 1, seedCode: 'DS1TR1-PREVIEW', generationProfile: 'ds1tr-gen-v7', appVersion: '1.1.0', acceptedAttempt: { combinedAttempt: 0, fogAttempt: 1 }, connections: fogConnections };
const place = (acquisition: string, area: string, owner = area) => ({ area, map: 'm10_00_00_00', acquisition, owner, lot: 1 });
const hintRecord = (itemName: string, importance: string, randomized: ReturnType<typeof place>, original: ReturnType<typeof place>) => ({ itemId: 1, itemName, itemKind: 'goods', importance, original, randomized, keyName: null, transposedFrom: null, placedAt: null });
const hintDocument = {
  format: 'ds1tr-hint-data', schemaVersion: 1, seedCode: 'DS1TR1-PREVIEW', generationProfile: 'ds1tr-gen-v7', createdAt: '2026-11-08T09:31:25.355Z', appVersion: '1.1.0', settings: DEFAULT_GENERATION_SETTINGS, unhintable: 0,
  records: itemsOff ? [] : [
    hintRecord('Basement Key', 'key', place('world pickup', 'Depths'), place('world pickup', 'Undead Burg / Undead Parish')),
    hintRecord('Lordvessel', 'lord', place('boss reward', 'Boss reward: Gaping Dragon', 'Gaping Dragon'), place('NPC gift', 'NPC gift: Gwynevere', 'Gwynevere')),
    hintRecord('Annex Key', 'progression', place('enemy drop', 'Enemy drop: Black Knight', 'Black Knight'), place('world pickup', 'Anor Londo')),
  ],
};
const entry = { id: 'preview-1', createdAt: '2026-11-08T09:31:25.355Z', seedCode: seed, profile: retired ? 'ds1tr-gen-v2' : 'ds1tr-gen-v7', masterSeed: '1', status: phase === 'applied' ? 'applied' : 'generated', packagePath: 'C:\preview\package', hintsAvailable: true, settings: DEFAULT_GENERATION_SETTINGS } as Record<string, unknown>;
const answers: Record<string, unknown> = {
  '/health': { ok: true },
  '/capabilities': { internalQa: false },
  '/settings/load': { found: false, persisted: null, warning: null },
  '/game/detect': { installations: [{ gamePath: 'C:\Games\DARK SOULS REMASTERED', label: 'Steam', valid: true, problems: [] }] },
  '/installation/validate': { valid: true, problems: [] },
  '/game/state': {
    state: files === 'confirm' ? 'no-snapshot' : (stateOf[phase] ?? 'vanilla'), gamePath: 'C:\\Games', snapshotId: files === 'confirm' ? null : 'preview', activePackage: null, problems: [],
    ...(files === 'confirm' ? {} : { snapshotTrust: { level: files === 'mismatch' ? 'user-confirmed' : 'reference', verdict: files === 'mismatch' ? 'mismatch' : 'ok', referenceId: files === 'mismatch' ? null : 'dsr-55ea3c5bd887', generation: 'supported', buildId: '10943698' } }),
  },
  '/game/files': {
    gamePath: 'C:\\Games', state: files === 'confirm' ? 'no-snapshot' : (stateOf[phase] ?? 'vanilla'), problems: [], gameRunning: false,
    installed: files === 'ok'
      ? { recognition: 'known', referenceId: 'dsr-55ea3c5bd887', buildId: '10943698', executableSha256: null, matching: 198, differing: 0, missing: 0, extra: 0, differingFiles: [], missingFiles: [], extraFiles: [] }
      : files === 'mismatch'
        ? { recognition: 'known-modified', referenceId: 'dsr-55ea3c5bd887', buildId: '10943698', executableSha256: null, matching: 194, differing: 2, missing: 1, extra: 1, differingFiles: ['param/GameParam/GameParam.parambnd.dcx', 'event/m10_00_00_00.emevd.dcx'], missingFiles: ['msg/ENGLISH/menu.msgbnd.dcx'], extraFiles: ['param/GameParam/GameParam.parambnd.dcx.bak'] }
        : { recognition: 'unknown', referenceId: null, buildId: null, executableSha256: null, matching: 190, differing: 6, missing: 0, extra: 0, differingFiles: ['DarkSoulsRemastered.exe'], missingFiles: [], extraFiles: [] },
    snapshot: files === 'confirm' ? null : { snapshotId: 'preview', createdAt: '2026-11-08T09:31:25.355Z', fileCount: 198, sizeBytes: 151579320, level: files === 'mismatch' ? 'user-confirmed' : 'reference', verdict: files === 'mismatch' ? 'mismatch' : 'ok', referenceId: files === 'mismatch' ? null : 'dsr-55ea3c5bd887', buildId: '10943698', integrity: 'intact', damagedFiles: 0, generation: 'supported', confirmedAt: null },
    versionRelation: files === 'confirm' ? 'no-snapshot' : 'same',
    recreate: files === 'ok' ? { mode: 'reference', reason: null } : files === 'mismatch' ? { mode: 'blocked', reason: 'known-modified' } : { mode: 'confirmation', reason: null },
    block: files === 'mismatch' ? { code: 'SNAPSHOT_MISMATCH', message: 'preview' } : files === 'confirm' ? { code: 'SNAPSHOT_CONFIRMATION_REQUIRED', message: 'preview' } : null,
    snapshotProblem: null,
  },
  '/game/import': { ok: false, code: 'SNAPSHOT_CONFIRMATION_REQUIRED', message: 'preview', problems: [] },
  '/game/recreate': { ok: true, snapshot: { snapshotId: 'preview' }, level: 'reference', retiredActivation: false },
  '/world-data/prepare': components === 'data-failed' ? { ok: false, code: 'WORLD_DATA_RECONSTRUCTION_FAILED', userMessage: 'preview refusal' } : { ok: true },
  '/pipeline/plan': { seeds: {}, stages: [], engineStatus: [{ name: 'combined', ready: true, mode: 'executable', detail: 'preview' }, { name: 'fog', ready: components !== 'missing', mode: components === 'missing' ? 'missing' : 'executable', detail: 'preview' }] },
  '/enemy-pool': { ok: false, code: 'PREVIEW', message: 'preview' },
  '/settings/save': { ok: true },
  '/log': { ok: true },
};
const encoder = new TextEncoder();
const frame = (event: string, data: unknown) => encoder.encode(`event: ${event}
data: ${JSON.stringify(data)}

`);
function generateStream(): Response {
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const stages = [['verify', 0.1], ['combined', 0.45], ['fog', 0.75]] as const;
      for (const [stage, progress] of stages) {
        controller.enqueue(frame('progress', { type: 'progress', stage, progress, message: stage }));
        controller.enqueue(frame('log', { type: 'log', stage, level: 'info', message: `preview ${stage}` }));
        await new Promise((resolve) => setTimeout(resolve, 500));
        if (phase === 'working' && stage === 'combined') await new Promise(() => undefined); // never finishes: the busy state stays on screen
      }
      generations += 1;
      if (phase === 'error') controller.enqueue(frame('result', { ok: false, code: 'FOG_PREREQUISITES_MISSING', message: 'preview refusal', stage: 'fog' }));
      else if (generate === 'fail' || (generate === 'retry-fail' && generations === 1)) controller.enqueue(frame('result', { ok: false, code: 'FOG_RETRIES_EXHAUSTED', message: 'Fog retries exhausted (5): FOG_SEED_UNSOLVABLE: bad graph', stage: 'fog' }));
      else controller.enqueue(frame('result', { ok: true, packagePath: 'C:\preview\package', manifestPath: 'C:\preview\manifest.json', manifest: { masterSeed: '1', files: [{ path: 'a' }] }, seedCode: seed, profile: 'ds1tr-gen-v7', historyId: 'preview-1', settings: DEFAULT_GENERATION_SETTINGS }));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}
const readBody = (init?: RequestInit): { id?: string; kind?: string; surface?: string } => { try { return typeof init?.body === 'string' ? JSON.parse(init.body) : {}; } catch { return {}; } };
const handlers: Record<string, (body: { id?: string; kind?: string; surface?: string }) => unknown> = {
  '/history/list': () => ({ entries: (phase === 'applied' || historyFiles) ? [{ ...entry, packageExists: phase === 'applied' ? historyFiles : true, fogHints, spoilerIntegrity: integrity }] : [], spoilerStorage: storageNotice }),
  '/spoiler/reveal': (body) => {
    const now = '2026-12-10T08:00:00.000Z';
    integrity = integrity.status === 'SPOILED' ? { ...integrity, lastViewedAt: now } : { status: 'SPOILED', firstViewedAt: now, lastViewedAt: now, firstSurface: body.surface ?? 'hints' };
    return { ok: true, integrity };
  },
  '/hints/get': () => integrity.status !== 'SPOILED' ? { ok: false, code: 'SPOILER_NOT_REVEALED' } : hintsUnreadable ? { ok: false, code: 'SPOILER_DATA_UNREADABLE' } : { ok: true, document: hintDocument, itemsState: itemsOff ? 'disabled' : 'available', fog: fogHints === 'available' ? fogDocument : null, fogState: fogHints },
  '/diagnostics': () => ({ ok: true, diagnostics: {
    format: 'ds1tr-diagnostics', schemaVersion: 1, generatedAt: '2026-12-10T08:00:00.000Z',
    application: { desktopVersion: '1.1.0', backendVersion: '1.1.0', contractsVersion: '1.1.0', generationProfile: 'ds1tr-gen-v7', engines: { combinedRandomizer: '1', foghostProject: '1', foghostHost: '0.7.3', fogModCommit: 'abc', worldDataId: 'x' }, commit: null, installMode: 'development', language: 'en', platform: { os: 'win32', arch: 'x64', node: '24' } },
    game: { pathConfigured: true, state: 'vanilla', pristineSnapshot: true, applied: false, restored: false },
    world: { seedCode: seed, masterSeed: '1', generationProfile: 'ds1tr-gen-v7', status: 'generated', createdAt: '2026-11-08T09:31:25.355Z', runId: 'run-1', entryId: 'preview-1', pristineSnapshotId: null, appVersionAtGeneration: '1.1.0', settings: DEFAULT_GENERATION_SETTINGS, package: { fileCount: 1, totalBytes: 1, fileListSha256: 'x', manifestAvailable: true }, placementValidation: null, keyPlacement: null, fog: { enabled: true, attempts: 1, retries: { combined: 0, fog: 0 }, engine: 'x' }, attempts: [], enemyPlacementSummary: null, validation: [], hintsAvailable: true },
    generation: { lastGenerate: null, lastApply: null, lastRestore: null, lastFailure: null },
    release: { signing: 'unsigned', artifactVersion: null, mode: 'development', builtAt: null }, history: { entries: 1 },
  } }),
  '/history/artifacts': () => ({ ok: true, spoilerIntegrity: integrity, artifacts: [{ kind: 'run-manifest', available: true, spoiler: false }, { kind: 'raw-spoiler', available: true, spoiler: true }, { kind: 'fog-host-log', available: fogHints === 'available', spoiler: true }] }),
  '/history/artifact': (body) => body.kind !== 'run-manifest' && integrity.status !== 'SPOILED' ? { ok: false, code: 'SPOILER_NOT_REVEALED' } : body.kind !== 'run-manifest' && hintsUnreadable ? { ok: false, code: 'SPOILER_DATA_UNREADABLE' } : { ok: true, text: body.kind === 'run-manifest' ? '{ "preview": "run manifest" }' : 'preview artifact text' },
};
const realFetch = window.fetch.bind(window);
window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (!url.startsWith(API)) return realFetch(input, init);
  const path = url.slice(API.length);
  if (path === '/runs/generate') return Promise.resolve(generateStream());
  const handler = handlers[path];
  if (handler) return Promise.resolve(new Response(JSON.stringify(handler(readBody(init))), { status: 200, headers: { 'Content-Type': 'application/json' } }));
  return Promise.resolve(new Response(JSON.stringify(answers[path] ?? {}), { status: 200, headers: { 'Content-Type': 'application/json' } }));
};
// Challenge Overlay settings: ?overlay=on|off, ?ostatus=unspoiled|spoiled|unknown, ?oanchor=top-left|top-right|bottom-left|bottom-right, ?ox= ?oy= ?oscale= ?oid=full, ?tray=1, ?tracker=missing|failed.
const overlayStart: Record<string, unknown> = { enabled: query.get('overlay') === 'on', tray: query.get('tray') === '1' };
if (query.get('oanchor')) overlayStart.anchor = query.get('oanchor');
if (query.get('ox')) overlayStart.offsetX = Number(query.get('ox'));
if (query.get('oy')) overlayStart.offsetY = Number(query.get('oy'));
if (query.get('oscale')) overlayStart.scale = Number(query.get('oscale'));
if (query.get('oid')) overlayStart.idMode = query.get('oid');
if (query.get('otags') === 'off') overlayStart.showRandomizers = false;
if (query.get('olayout')) overlayStart.layout = query.get('olayout');
if (query.get('oop')) overlayStart.backgroundOpacity = Number(query.get('oop'));
let overlaySettings: ChallengeOverlaySettings = normalizeOverlaySettings(overlayStart);
const overlayCapabilities: ChallengeOverlayCapabilities = query.get('tracker') === 'missing' ? { tracking: false, reason: 'unsupported-platform', detail: null }
  : query.get('tracker') === 'failed' ? { tracking: false, reason: 'native-tracker-failed', detail: 'koffi-load-failed' } : { tracking: true, reason: null, detail: null };
const overlayStatus = (query.get('ostatus') ?? 'unspoiled').toUpperCase() as 'UNSPOILED' | 'SPOILED' | 'UNKNOWN';
const PREVIEW_AREAS = { '16:9': { width: 1920, height: 1080 }, '16:10': { width: 1920, height: 1200 }, '21:9': { width: 2560, height: 1080 } } as const;
const sampleSeed = 'DS1TR1-06NWCQQ3-32HXEE10-CZNTCSCP-X3K2DSMN-4VKEG5H6-X8D1G60H-NHYX02YS-T7N6FA2P-7ZMEBH0G-NNZS0JR2-T8N1YT66-GQAKVR2J-CGGEP7B8-R265CF2M-N1W00N7B-0G10';
function overlayPreview(request: OverlayPreviewRequest): OverlayPreviewResult {
  const settings: ChallengeOverlaySettings = applyOverlayChange(overlaySettings, request.settings);
  const ratio = (request.ratio && request.ratio in PREVIEW_AREAS ? request.ratio : '16:9') as keyof typeof PREVIEW_AREAS;
  const area = PREVIEW_AREAS[ratio];
  const id = settings.idMode === 'seed' ? { kind: 'seed' as const, value: sampleSeed } : { kind: 'world' as const, value: 'W-7K3Q-M9XD' };
  const none = query.get('ostatus') === 'none';
  const tags = settings.showRandomizers ? ['items', 'enemies', 'bosses', 'fog'] as const : [];
  const size = cardSize(settings.layout, none ? 'none' : id.kind, id.kind === 'seed' ? id.value.length : 0, none ? 0 : tags.length);
  const placement = computeOverlayPlacement({ clientRect: { x: 0, y: 0, ...area }, anchor: settings.anchor, offsetX: settings.offsetX, offsetY: settings.offsetY, scalePercent: settings.scale, scaleFactor: 1, base: size });
  const view: ChallengeOverlayView = {
    kind: query.get('ostatus') === 'none' ? 'unavailable' : 'world', reason: null, backgroundOpacity: settings.backgroundOpacity / 100, scale: placement.visible ? placement.scale : settings.scale / 100,
    appVersion: __APP_VERSION__, layout: settings.layout, size,
    world: none ? null : { id, tags: [...tags], generated: query.get('ogen') === 'none' ? null : '2026-12-12 12:45', status: request.status === 'SPOILED' || request.status === 'UNKNOWN' ? request.status : overlayStatus },
  };
  return { view, area: { ...area }, placement: placement.visible ? { visible: true, x: placement.rect.x, y: placement.rect.y, width: placement.rect.width, height: placement.rect.height, scale: placement.scale } : placement };
}
declare const __APP_VERSION__: string;

(window as unknown as { desktop: unknown }).desktop = {
  overlay: {
    get: async () => ({ settings: overlaySettings, capabilities: overlayCapabilities }),
    set: async (change: Partial<ChallengeOverlaySettings>) => { overlaySettings = applyOverlayChange(overlaySettings, change); return { settings: overlaySettings, capabilities: overlayCapabilities }; },
    preview: async (request: OverlayPreviewRequest) => overlayPreview(request),
    onWorldRequest: () => () => undefined, answerWorld: () => undefined, gamePath: () => undefined, worldChanged: () => undefined,
  },
  selectGameDirectory: async () => null,
  rememberGamePath: async () => true,
  launchGame: async () => ({ ok: true, method: 'steam', message: '' }),
  language: async () => ({ setting: lang, resolved: lang }),
  setLanguage: async (setting: LanguageSetting) => ({ setting, resolved: setting === 'auto' ? lang : setting }),
  gameConveniences: {
    skillIssueMode: async () => false, setSkillIssueMode: async () => false,
  },
  saveFile: async () => ({ ok: false, canceled: true }),
  devTools: async () => false,
  onDevTools: () => () => undefined,
  connection: async () => ({ apiBase: API, token: 'preview', error: null, gamePath: 'C:\Games\DARK SOULS REMASTERED' }),
};
