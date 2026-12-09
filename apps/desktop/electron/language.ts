import { MAIN_MESSAGES } from './mainMessages.generated.js';

/**
 * Application language (docs/I18N.md). The language is a presentation setting only: it never reaches the Seed Code, the generation
 * settings, a hash or the run history's world identity.
 *
 * The codes are the folder names under `src/locales/` and the values saved in userData/settings.json, in the PRODUCT order (the order of the
 * language selector). The renderer keeps the same list with the endonyms in `src/i18n/languages.ts`; a test keeps the two identical (the
 * main process is compiled separately and cannot import renderer files).
 */
export const LANGUAGE_CODES = [
  'en', 'es', 'zh-CN', 'pt-BR', 'tr', 'de', 'ko', 'pl', 'fr', 'zh-TW', 'it', 'uk', 'ja', 'cs', 'th', 'pt-PT', 'sv', 'fi', 'hu', 'no', 'nl', 'vi', 'ro', 'da',
] as const;
export type AppLanguage = (typeof LANGUAGE_CODES)[number];

export const LANGUAGE_SETTINGS = ['auto', ...LANGUAGE_CODES] as const;
export type LanguageSetting = (typeof LANGUAGE_SETTINGS)[number];

export const DEFAULT_LANGUAGE: AppLanguage = 'en';

export function normalizeLanguageSetting(value: unknown): LanguageSetting | null {
  return typeof value === 'string' && (LANGUAGE_SETTINGS as readonly string[]).includes(value) ? value as LanguageSetting : null;
}

/** Languages whose plain language tag maps to one application language. Chinese, Portuguese and Norwegian are decided by `languageFromLocale`. */
const PLAIN_LANGUAGES: ReadonlySet<string> = new Set(['en', 'es', 'tr', 'de', 'ko', 'pl', 'fr', 'it', 'uk', 'ja', 'cs', 'th', 'sv', 'fi', 'hu', 'nl', 'vi', 'ro', 'da']);
/** Regions that write Traditional Chinese when the tag carries no script. */
const TRADITIONAL_CHINESE_REGIONS: ReadonlySet<string> = new Set(['TW', 'HK', 'MO']);
/** Regions whose Portuguese follows the European norm; every other Portuguese (and a bare `pt`) maps to Brazilian Portuguese. */
const EUROPEAN_PORTUGUESE_REGIONS: ReadonlySet<string> = new Set(['PT', 'AO', 'MZ', 'CV', 'GW', 'ST', 'TL', 'GQ']);

/**
 * One system locale tag (`de-DE`, `zh-Hant-TW`, `pt_PT`, `nb-NO`) -> the application language, or null when the tag is not a language tag or the
 * application has no translation for it.
 * - zh: a script wins (`Hant` / `CHT` -> zh-TW, `Hans` / `CHS` -> zh-CN), then the region (TW, HK, MO -> zh-TW), otherwise zh-CN.
 * - pt: PT and the European-norm regions -> pt-PT; BR, other regions and a bare `pt` -> pt-BR.
 * - nb, nn, no -> no (Norwegian Bokmål).
 */
export function languageFromLocale(locale: unknown): AppLanguage | null {
  if (typeof locale !== 'string') return null;
  const text = locale.trim();
  if (!/^[A-Za-z]{2,3}(?:[-_][A-Za-z0-9]+)*$/u.test(text)) return null;
  const [rawLanguage, ...subtags] = text.split(/[-_]/u);
  const language = rawLanguage.toLowerCase();
  const script = subtags.find((subtag) => /^[A-Za-z]{4}$/u.test(subtag))?.toLowerCase();
  const region = subtags.find((subtag) => /^(?:[A-Za-z]{2}|\d{3})$/u.test(subtag))?.toUpperCase();
  const legacyChinese = subtags.map((subtag) => subtag.toLowerCase());

  if (language === 'zh') {
    if (script === 'hant' || legacyChinese.includes('cht')) return 'zh-TW';
    if (script === 'hans' || legacyChinese.includes('chs')) return 'zh-CN';
    return region && TRADITIONAL_CHINESE_REGIONS.has(region) ? 'zh-TW' : 'zh-CN';
  }
  if (language === 'pt') return region && EUROPEAN_PORTUGUESE_REGIONS.has(region) ? 'pt-PT' : 'pt-BR';
  if (language === 'nb' || language === 'nn' || language === 'no' || language === 'nob' || language === 'nno') return 'no';
  return PLAIN_LANGUAGES.has(language) ? language as AppLanguage : null;
}

/** The first system language the application has a translation for; English when there is none. */
export function languageFromSystem(systemLocales: readonly unknown[]): AppLanguage {
  for (const locale of systemLocales) {
    const language = languageFromLocale(locale);
    if (language) return language;
  }
  return DEFAULT_LANGUAGE;
}

/** A saved explicit choice wins; Auto follows the operating system (Electron's preferred system languages). */
export function resolveLanguage(setting: LanguageSetting | undefined, systemLocales: readonly unknown[]): AppLanguage {
  if (setting && setting !== 'auto') return setting;
  return languageFromSystem(systemLocales);
}

/**
 * The few strings the main process shows itself (native dialogs, startup errors), in the resolved language. The tables are generated from
 * `src/locales/<code>/main.json` (tools/i18n/sync-main-messages.mjs); a language without a table falls back to English.
 */
export type MainMessageKey = keyof (typeof MAIN_MESSAGES)['en'];

export function mainMessage(language: AppLanguage, key: MainMessageKey, params: Record<string, string | number> = {}): string {
  const tables = MAIN_MESSAGES as Partial<Record<AppLanguage, Partial<Record<MainMessageKey, string>>>>;
  const template: string = tables[language]?.[key] ?? MAIN_MESSAGES.en[key];
  return template.replace(/\{\{(\w+)\}\}/gu, (_whole, name: string) => String(params[name] ?? ''));
}

export const MAIN_MESSAGE_TABLES = MAIN_MESSAGES;
