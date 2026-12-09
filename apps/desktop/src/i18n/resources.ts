import { LANGUAGE_CODES, type AppLanguage } from './languages';
import enApp from '../locales/en/app.json';
import enCommon from '../locales/en/common.json';
import enDiagnostics from '../locales/en/diagnostics.json';
import enErrors from '../locales/en/errors.json';
import enGame from '../locales/en/game.json';
import enHelp from '../locales/en/help.json';
import enHints from '../locales/en/hints.json';
import enHistory from '../locales/en/history.json';
import enPlan from '../locales/en/plan.json';
import enPool from '../locales/en/pool.json';
import enSeed from '../locales/en/seed.json';
import enSettings from '../locales/en/settings.json';
import enSmoke from '../locales/en/smoke.json';
import enSolver from '../locales/en/solver.json';
import enSupport from '../locales/en/support.json';

/**
 * The resource files live in `locales/<language>/<area>.json`, one file per area ("namespace" in the project's sense). They are bundled as
 * the groups of one i18next namespace, so every key is `area.path.to.text` and the whole key set is type-checked from the English files.
 * Every language folder provides every area (checked by i18n/locales.test.mjs; the developer-only `smoke` area exists for en and pl only and
 * falls back to English elsewhere). The `main` area is for the Electron main process (electron/mainMessages.generated.ts) and is not bundled here.
 *
 * All 24 languages are bundled statically (about 100 KB of JSON each, no network, no dynamic chunk loading): the packaged app loads from
 * files, and a language switch must never wait for or depend on a fetch.
 */
export const en = { common: enCommon, app: enApp, settings: enSettings, game: enGame, help: enHelp, hints: enHints, history: enHistory, seed: enSeed, smoke: enSmoke, solver: enSolver, pool: enPool, plan: enPlan, diagnostics: enDiagnostics, support: enSupport, errors: enErrors } as const;

type Area = keyof typeof en;
type Translation = { [A in Area]: (typeof en)[A] };
/** Other languages have the English shape; a developer-only area may be absent and then falls back to English. */
export type LanguageResource = { [A in Area]?: Partial<(typeof en)[A]> | Record<string, unknown> };

const modules = import.meta.glob<Record<string, unknown>>('../locales/*/*.json', { eager: true, import: 'default' });

function languageResource(code: string): LanguageResource {
  const resource: Record<string, unknown> = {};
  const prefix = `../locales/${code}/`;
  for (const [file, content] of Object.entries(modules)) {
    if (!file.startsWith(prefix)) continue;
    const area = file.slice(prefix.length).replace(/.json$/u, '');
    if (area !== 'main') resource[area] = content;
  }
  return resource as LanguageResource;
}

const resourceFor = (code: AppLanguage): { translation: LanguageResource | Translation } => ({ translation: code === 'en' ? en : languageResource(code) });

export const resources = Object.fromEntries(LANGUAGE_CODES.map((code) => [code, resourceFor(code)])) as { en: { translation: typeof en } } & Record<AppLanguage, { translation: LanguageResource }>;
