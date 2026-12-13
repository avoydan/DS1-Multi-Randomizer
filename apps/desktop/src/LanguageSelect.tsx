import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { applyLanguage, type LanguageSetting } from './i18n';
import { isAppLanguage, LANGUAGES_FOR_SELECTOR } from './i18n/languages';

/**
 * Language: Automatic, then every language by its own name (an endonym constant, never a translation key: a person who cannot read the
 * current language must still find theirs) in the selector order (LANGUAGES_FOR_SELECTOR: the Latin-alphabet names alphabetically, then the others). The choice is saved by the main
 * process; switching re-renders immediately. The language never reaches a world: it is not in the Seed Code or the generation settings.
 */
export function LanguageSelect() {
  const { t } = useTranslation();
  const [setting, setSetting] = useState<LanguageSetting>('auto');

  useEffect(() => {
    void window.desktop?.language().then((info) => setSetting(info.setting)).catch(() => undefined);
  }, []);

  const change = async (value: LanguageSetting) => {
    setSetting(value);
    const info = await window.desktop?.setLanguage(value);
    const resolved = info?.resolved ?? (isAppLanguage(value) ? value : 'en');
    await applyLanguage(isAppLanguage(resolved) ? resolved : 'en');
  };

  return (
    <label className="language-select">
      <span>{t('common.language.label')}</span>
      <select value={setting} aria-label={t('common.language.label')} onChange={(event) => void change(event.target.value as LanguageSetting)}>
        <option value="auto">{t('common.language.auto')}</option>
        {LANGUAGES_FOR_SELECTOR.map((language) => <option key={language.code} value={language.code} lang={language.code}>{language.endonym}</option>)}
      </select>
    </label>
  );
}
