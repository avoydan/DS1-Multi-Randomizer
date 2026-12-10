import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { ChallengeOverlayWindow } from './ui/ChallengeOverlayWindow';
import { initI18n, type AppLanguage } from './i18n';
import { isAppLanguage } from './i18n/languages';
import './styles.css';

/** The language is resolved by the main process (saved choice, else the operating system) and applied before the first render. */
async function bootstrap(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  const overlay = params.get('overlay') === '1';
  let language: AppLanguage = 'en';
  try {
    // The overlay window has no application bridge: the main process puts the language in the address.
    const resolved = overlay ? params.get('lang') : (await window.desktop?.language())?.resolved;
    language = isAppLanguage(resolved) ? resolved : 'en';
  } catch { language = 'en'; }
  await initI18n(language);
  if (overlay) document.documentElement.classList.add('overlay-root');
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      {overlay ? <ChallengeOverlayWindow /> : <App />}
    </React.StrictMode>,
  );
}

void bootstrap();
