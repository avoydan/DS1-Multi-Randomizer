import { DEFAULT_GENERATION_SETTINGS } from '@ds1tr/contracts';
import { isAppLanguage, type AppLanguage, type LanguageSetting } from '../src/i18n/languages';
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
const stateOf: Record<string, string> = { applied: 'active', repair: 'interrupted', blocked: 'version-changed' };
// ?retired=1 shows the history entry of a retired generation profile (ds1tr-gen-v2).
const retired = query.get('retired') === '1';
// ?history=files shows a history entry whose generated files are still on disk (Apply to game, or Launch game for the applied one).
const historyFiles = query.get('history') === 'files';
const entry = { id: 'preview-1', createdAt: '2026-11-08T09:31:25.355Z', seedCode: seed, profile: retired ? 'ds1tr-gen-v2' : 'ds1tr-gen-v7', masterSeed: '1', status: phase === 'applied' ? 'applied' : 'generated', packagePath: 'C:\preview\package', hintsAvailable: true, settings: DEFAULT_GENERATION_SETTINGS };
const answers: Record<string, unknown> = {
  '/health': { ok: true },
  '/capabilities': { internalQa: false },
  '/settings/load': { found: false, persisted: null, warning: null },
  '/history/list': { entries: phase === 'applied' ? [{ ...entry, packageExists: historyFiles }] : historyFiles ? [{ ...entry, packageExists: true }] : [] },
  '/game/detect': { installations: [{ gamePath: 'C:\Games\DARK SOULS REMASTERED', label: 'Steam', valid: true, problems: [] }] },
  '/installation/validate': { valid: true, problems: [] },
  '/game/state': { state: stateOf[phase] ?? 'vanilla', gamePath: 'C:\Games', snapshotId: 'preview', activePackage: null, problems: [] },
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
const realFetch = window.fetch.bind(window);
window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (!url.startsWith(API)) return realFetch(input, init);
  const path = url.slice(API.length);
  if (path === '/runs/generate') return Promise.resolve(generateStream());
  return Promise.resolve(new Response(JSON.stringify(answers[path] ?? {}), { status: 200, headers: { 'Content-Type': 'application/json' } }));
};
(window as unknown as { desktop: unknown }).desktop = {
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
