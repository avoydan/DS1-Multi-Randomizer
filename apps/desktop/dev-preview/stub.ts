const query = new URLSearchParams(window.location.search);
const phase = query.get('phase') ?? 'applied';
const lang = query.get('lang') === 'en' ? 'en' : 'pl';
const API = 'http://preview.invalid';
const seed = 'DS1TR1-06NWCQQ3-K2HXEE4P-MTBAC9GP-CTK1D8RN-SSM8ACWM-58EE9B2F-B5PG6BHQ-8SNSMRAH-TC00069W-JAR0';
const entry = { id: 'preview-1', createdAt: '2026-11-08T09:31:25.355Z', seedCode: seed, profile: 'ds1tr-gen-v7', masterSeed: '1', status: phase === 'applied' ? 'applied' : 'generated', packagePath: 'C:\preview\package', hintsAvailable: true, settings: {} };
const answers: Record<string, unknown> = {
  '/health': { ok: true },
  '/capabilities': { internalQa: false },
  '/settings/load': { found: false, persisted: null, warning: null },
  '/history/list': { entries: phase === 'ready' ? [] : [entry] },
  '/game/detect': { installations: [{ gamePath: 'C:\Games\DARK SOULS REMASTERED', label: 'Steam', valid: true, problems: [] }] },
  '/installation/validate': { valid: true, problems: [] },
  '/game/state': { state: phase === 'applied' ? 'active' : 'vanilla' },
  '/world-data/prepare': { ok: true },
  '/enemy-pool': { ok: false, code: 'PREVIEW', message: 'preview' },
  '/settings/save': { ok: true },
  '/log': { ok: true },
};
const realFetch = window.fetch.bind(window);
window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (!url.startsWith(API)) return realFetch(input, init);
  const path = url.slice(API.length);
  return Promise.resolve(new Response(JSON.stringify(answers[path] ?? {}), { status: 200, headers: { 'Content-Type': 'application/json' } }));
};
(window as unknown as { desktop: unknown }).desktop = {
  selectGameDirectory: async () => null,
  rememberGamePath: async () => true,
  launchGame: async () => ({ ok: true, method: 'steam', message: '' }),
  language: async () => ({ setting: lang, resolved: lang }),
  setLanguage: async (setting: 'auto' | 'en' | 'pl') => ({ setting, resolved: setting === 'auto' ? lang : setting }),
  gameConveniences: {
    freeCursorInMenus: async () => false, setFreeCursorInMenus: async () => false, skillIssueMode: async () => false, setSkillIssueMode: async () => false,
    freeCursorShortcut: async () => 'F10', setFreeCursorShortcut: async () => true,
  },
  saveFile: async () => ({ ok: false, canceled: true }),
  devTools: async () => false,
  onDevTools: () => () => undefined,
  updates: { state: async () => null, check: async () => null, download: async () => null, install: async () => ({ ok: false }), openReleasePage: async () => false, openNexusPage: async () => false, setAutoCheck: async () => null, onState: () => () => undefined },
  connection: async () => ({ apiBase: API, token: 'preview', error: null, gamePath: 'C:\Games\DARK SOULS REMASTERED' }),
};
