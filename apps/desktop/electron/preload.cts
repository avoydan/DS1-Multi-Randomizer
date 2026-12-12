import { contextBridge, ipcRenderer } from 'electron';
import type { AppliedWorldResult, ChallengeOverlaySettings, ChallengeOverlayCapabilities, ChallengeOverlayView, OverlayPreviewRequest, OverlayPreviewResult } from '@ds1tr/contracts';
import type { AppLanguage, LanguageSetting } from './language.js';

contextBridge.exposeInMainWorld('desktop', {
  selectGameDirectory: (): Promise<string | null> => ipcRenderer.invoke('dialog:select-game-directory'),
  rememberGamePath: (gamePath: string): Promise<boolean> => ipcRenderer.invoke('game:remember-path', gamePath),
  /** Asks Steam to verify the files of Dark Souls Remastered (`steam://validate/570940`); it never starts Steam by itself and does not report when Steam is done. */
  verifyGameInSteam: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('game:verify-in-steam'),
  launchGame: (gamePath: string): Promise<{ ok: boolean; method: 'steam' | 'executable' | 'none'; message: string; technical?: string }> => ipcRenderer.invoke('game:launch', gamePath),
  language: (): Promise<{ setting: LanguageSetting; resolved: AppLanguage }> => ipcRenderer.invoke('language:get'),
  setLanguage: (setting: LanguageSetting): Promise<{ setting: LanguageSetting; resolved: AppLanguage }> => ipcRenderer.invoke('language:set', setting),
  gameConveniences: {
    skillIssueMode: (): Promise<boolean> => ipcRenderer.invoke('game-conveniences:get-skill-issue-mode'),
    setSkillIssueMode: (enabled: boolean): Promise<boolean> => ipcRenderer.invoke('game-conveniences:set-skill-issue-mode', enabled === true),
  },
  saveFile: (request: { kind: 'html' | 'txt' | 'json' | 'zip'; defaultName: string; content: string }): Promise<{ ok: boolean; canceled: boolean; name?: string; code?: string }> => ipcRenderer.invoke('file:save', request),
  devTools: (): Promise<boolean> => ipcRenderer.invoke('app:dev-tools'),
  onDevTools: (listener: (shown: boolean) => void): (() => void) => {
    const handler = (_event: unknown, shown: boolean) => listener(shown === true);
    ipcRenderer.on('dev-tools:changed', handler);
    return () => { ipcRenderer.removeListener('dev-tools:changed', handler); };
  },
  overlay: {
    get: (): Promise<{ settings: ChallengeOverlaySettings; capabilities: ChallengeOverlayCapabilities } | null> => ipcRenderer.invoke('overlay:get'),
    set: (change: Partial<ChallengeOverlaySettings>): Promise<{ settings: ChallengeOverlaySettings; capabilities: ChallengeOverlayCapabilities } | null> => ipcRenderer.invoke('overlay:set', change),
    preview: (request: OverlayPreviewRequest): Promise<OverlayPreviewResult | null> => ipcRenderer.invoke('overlay:preview', request),
    onWorldRequest: (listener: (request: { id: number; gamePath: string }) => void): (() => void) => {
      const handler = (_event: unknown, request: { id: number; gamePath: string }) => listener(request);
      ipcRenderer.on('overlay:world-request', handler);
      return () => { ipcRenderer.removeListener('overlay:world-request', handler); };
    },
    answerWorld: (id: number, result: AppliedWorldResult): void => { ipcRenderer.send('overlay:world-answer', id, result); },
    gamePath: (gamePath: string): void => { ipcRenderer.send('overlay:game-path', typeof gamePath === 'string' ? gamePath : ''); },
    worldChanged: (gamePath: string): void => { ipcRenderer.send('overlay:world-changed', typeof gamePath === 'string' ? gamePath : ''); },
  },
  connection: (): Promise<{ apiBase: string | null; token: string; error: string | null; gamePath: string }> => ipcRenderer.invoke('runtime:connection'),
});
