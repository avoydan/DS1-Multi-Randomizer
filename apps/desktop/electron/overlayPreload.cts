import { contextBridge, ipcRenderer } from 'electron';
import type { ChallengeOverlayView } from '@ds1tr/contracts';

/** The only thing the overlay window can do: listen for the card it should draw. It can call nothing in the application and sends nothing back. */
contextBridge.exposeInMainWorld('overlayHost', {
  onView: (listener: (view: ChallengeOverlayView) => void): (() => void) => {
    const handler = (_event: unknown, view: ChallengeOverlayView) => listener(view);
    ipcRenderer.on('overlay:view', handler);
    return () => { ipcRenderer.removeListener('overlay:view', handler); };
  },
});
