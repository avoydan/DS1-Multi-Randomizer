import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { isAppLanguage } from '../i18n/languages';
import type { ChallengeOverlayView } from '@ds1tr/contracts';
import { ChallengeOverlayCard } from './ChallengeOverlayCard';

/** The root of the overlay window (`?overlay=1`): it listens for the card the main process sends and draws it. It has no other channel and nothing here is clickable (the window ignores the mouse). */
export function ChallengeOverlayWindow() {
  const { i18n } = useTranslation();
  const [view, setView] = useState<ChallengeOverlayView | null>(null);
  useEffect(() => window.overlayHost?.onView(setView), []);
  // A change of the application language reaches the open overlay: it is translated again, not recreated.
  useEffect(() => window.overlayHost?.onLanguage((language) => {
    if (isAppLanguage(language)) { void i18n.changeLanguage(language); document.documentElement.lang = language; }
  }), [i18n]);
  return view ? <ChallengeOverlayCard view={view} /> : null;
}
