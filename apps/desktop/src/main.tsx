import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { initI18n, type AppLanguage } from './i18n';
import { isAppLanguage } from './i18n/languages';
import './styles.css';

/** The language is resolved by the main process (saved choice, else the operating system) and applied before the first render. */
async function bootstrap(): Promise<void> {
  let language: AppLanguage = 'en';
  try {
    const resolved = (await window.desktop?.language())?.resolved;
    language = isAppLanguage(resolved) ? resolved : 'en';
  } catch { language = 'en'; }
  await initI18n(language);
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}

void bootstrap();
