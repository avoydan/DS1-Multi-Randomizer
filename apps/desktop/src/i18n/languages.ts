/**
 * The languages of the application, in the PRODUCT order (the order of the data: settings, tools, generated files). A language selector does not show this order: it lists
 * LANGUAGES_FOR_SELECTOR, below.
 * Pure data with erasable syntax only, so the Node test runner and tools/i18n can import this file directly.
 *
 * - `code`: the folder name under `locales/` and the value saved in userData/settings.json. `no` is Norwegian Bokmål; `zh-CN` is Simplified
 *   and `zh-TW` is Traditional Chinese; `pt-BR` and `pt-PT` are two separate translations; `es` is one neutral Spanish.
 * - `endonym`: the language's name in itself. It is a constant, never a translation key: a person who cannot read the current language
 *   must still be able to find their own.
 * - `intl`: the BCP 47 tag for Intl (dates, numbers, plural rules).
 * - `script`: drives the font fallback stack (styles.css uses `:lang(...)` rules).
 *
 * The language is a presentation setting only: it never reaches a Seed Code, the generation settings or any generator code (docs/I18N.md).
 */
export const LANGUAGES = [
  { code: 'en', endonym: 'English', intl: 'en-GB', script: 'latin' },
  { code: 'es', endonym: 'Español', intl: 'es', script: 'latin' },
  { code: 'zh-CN', endonym: '简体中文', intl: 'zh-CN', script: 'han-simplified' },
  { code: 'pt-BR', endonym: 'Português (Brasil)', intl: 'pt-BR', script: 'latin' },
  { code: 'tr', endonym: 'Türkçe', intl: 'tr-TR', script: 'latin' },
  { code: 'de', endonym: 'Deutsch', intl: 'de-DE', script: 'latin' },
  { code: 'ko', endonym: '한국어', intl: 'ko-KR', script: 'hangul' },
  { code: 'pl', endonym: 'Polski', intl: 'pl-PL', script: 'latin' },
  { code: 'fr', endonym: 'Français', intl: 'fr-FR', script: 'latin' },
  { code: 'zh-TW', endonym: '繁體中文', intl: 'zh-TW', script: 'han-traditional' },
  { code: 'it', endonym: 'Italiano', intl: 'it-IT', script: 'latin' },
  { code: 'uk', endonym: 'Українська', intl: 'uk-UA', script: 'cyrillic' },
  { code: 'ja', endonym: '日本語', intl: 'ja-JP', script: 'japanese' },
  { code: 'cs', endonym: 'Čeština', intl: 'cs-CZ', script: 'latin' },
  { code: 'th', endonym: 'ไทย', intl: 'th-TH', script: 'thai' },
  { code: 'pt-PT', endonym: 'Português (Portugal)', intl: 'pt-PT', script: 'latin' },
  { code: 'sv', endonym: 'Svenska', intl: 'sv-SE', script: 'latin' },
  { code: 'fi', endonym: 'Suomi', intl: 'fi-FI', script: 'latin' },
  { code: 'hu', endonym: 'Magyar', intl: 'hu-HU', script: 'latin' },
  { code: 'no', endonym: 'Norsk', intl: 'nb-NO', script: 'latin' },
  { code: 'nl', endonym: 'Nederlands', intl: 'nl-NL', script: 'latin' },
  { code: 'vi', endonym: 'Tiếng Việt', intl: 'vi-VN', script: 'latin-vietnamese' },
  { code: 'ro', endonym: 'Română', intl: 'ro-RO', script: 'latin' },
  { code: 'da', endonym: 'Dansk', intl: 'da-DK', script: 'latin' },
] as const;

export type AppLanguage = (typeof LANGUAGES)[number]['code'];
export const LANGUAGE_CODES: readonly AppLanguage[] = LANGUAGES.map((language) => language.code);
/**
 * The order in which a language selector lists the languages (after its own first entry, such as Automatic): the languages written in the Latin alphabet by their own names, alphabetically,
 * then the others in one fixed order. The two Portuguese and the two Chinese translations stand next to each other. Only the order of display: codes, names and everything else are those of
 * LANGUAGES. A language that is not named here is listed after the named ones, so the selector can never lose one.
 */
const SELECTOR_ORDER: readonly AppLanguage[] = [
  'cs', 'da', 'de', 'en', 'es', 'fr', 'it', 'hu', 'nl', 'no', 'pl', 'pt-BR', 'pt-PT', 'ro', 'fi', 'sv', 'vi', 'tr',
  'zh-CN', 'zh-TW', 'ko', 'uk', 'ja', 'th',
];
const selectorPosition = (code: AppLanguage): number => { const index = SELECTOR_ORDER.indexOf(code); return index === -1 ? SELECTOR_ORDER.length : index; };
export const LANGUAGES_FOR_SELECTOR: readonly (typeof LANGUAGES)[number][] = [...LANGUAGES].sort((a, b) => selectorPosition(a.code) - selectorPosition(b.code));
/** What the person chooses: Automatic (follow the operating system) or one language. Automatic is stored as no value. */
export type LanguageSetting = 'auto' | AppLanguage;

/** The locale area (file) of the Electron main process texts; it is compiled into electron/mainMessages.generated.ts, not bundled in the renderer. */
export const MAIN_PROCESS_AREAS: readonly string[] = ['main'];

/** The locale areas (files) that are NOT part of the product a person normally sees: the internal test-world panel (docs/I18N.md, "Developer-only text"). */
export const DEVELOPER_ONLY_AREAS: readonly string[] = ['smoke'];
/** The languages that must provide every area. English and Polish also carry the developer-only areas; the others fall back to English there. */
export const FULL_DEVELOPER_TEXT_LANGUAGES: readonly AppLanguage[] = ['en', 'pl'];

export const isAppLanguage = (value: unknown): value is AppLanguage => typeof value === 'string' && (LANGUAGE_CODES as readonly string[]).includes(value);
export const intlLocaleOf = (language: AppLanguage): string => LANGUAGES.find((entry) => entry.code === language)?.intl ?? 'en-GB';
