import { useEffect, useState } from 'react';
import type { ChallengeOverlayView } from '@ds1tr/contracts';
import { ChallengeOverlayCard } from './ChallengeOverlayCard';

/** The root of the overlay window (`?overlay=1`): it listens for the card the main process sends and draws it. It has no other channel and nothing here is clickable (the window ignores the mouse). */
export function ChallengeOverlayWindow() {
  const [view, setView] = useState<ChallengeOverlayView | null>(null);
  useEffect(() => window.overlayHost?.onView(setView), []);
  return view ? <ChallengeOverlayCard view={view} /> : null;
}
