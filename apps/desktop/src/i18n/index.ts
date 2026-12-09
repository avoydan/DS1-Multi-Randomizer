import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { isAppLanguage, LANGUAGE_CODES, type AppLanguage, type LanguageSetting } from './languages';
import { resources } from './resources';

/** The 24 languages the application ships; English is the canonical source and the fallback (docs/I18N.md). */
export type { AppLanguage, LanguageSetting };

const setDocumentLanguage = (language: AppLanguage): void => {
  if (typeof document !== 'undefined') document.documentElement.lang = language;
};

/**
 * Initialises i18next with the bundled resources (no network, no file access). Called once before the first render, with the language
 * the main process resolved, so the interface never appears in the wrong language first.
 */
export async function initI18n(language: AppLanguage): Promise<void> {
  await i18n.use(initReactI18next).init({
    resources,
    lng: language,
    fallbackLng: 'en',
    supportedLngs: [...LANGUAGE_CODES],
    load: 'currentOnly',
    defaultNS: 'translation',
    interpolation: { escapeValue: false },
    returnNull: false,
  });
  setDocumentLanguage(language);
}

export async function applyLanguage(language: AppLanguage): Promise<void> {
  await i18n.changeLanguage(language);
  setDocumentLanguage(language);
}

/** The language the interface is shown in now (English when i18next has not been given a known one). */
export const currentLanguage = (): AppLanguage => (isAppLanguage(i18n.language) ? i18n.language : 'en');

export { i18n };
