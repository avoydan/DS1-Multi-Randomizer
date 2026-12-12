
import type { AppliedWorldResult, ChallengeOverlayCapabilities, ChallengeOverlaySettings, ChallengeOverlayView, OverlayPreviewRequest, OverlayPreviewResult } from '@ds1tr/contracts';
import type { AppLanguage, LanguageSetting } from './i18n/languages';

export {};

declare global {
  /** The version of the desktop app (package.json), put in by Vite at build time. */
  const __APP_VERSION__: string;

  interface Window {
    /** Present only in the overlay window: the one-way channel that delivers the card to draw. */
    overlayHost?: { onView(listener: (view: ChallengeOverlayView) => void): () => void; onLanguage(listener: (language: string) => void): () => void };
    desktop?: {
      selectGameDirectory(): Promise<string | null>;
      rememberGamePath(gamePath: string): Promise<boolean>;
      verifyGameInSteam(): Promise<{ ok: boolean }>;
      launchGame(gamePath: string): Promise<{ ok: boolean; method: 'steam' | 'executable' | 'none'; message: string; technical?: string }>;
      language(): Promise<{ setting: LanguageSetting; resolved: AppLanguage }>;
      setLanguage(setting: LanguageSetting): Promise<{ setting: LanguageSetting; resolved: AppLanguage }>;
      gameConveniences: {
        skillIssueMode(): Promise<boolean>;
        setSkillIssueMode(enabled: boolean): Promise<boolean>;
      };
      saveFile(request: { kind: 'html' | 'txt' | 'json' | 'zip'; defaultName: string; content: string }): Promise<{ ok: boolean; canceled: boolean; name?: string; code?: string }>;
      devTools(): Promise<boolean>;
      onDevTools(listener: (shown: boolean) => void): () => void;
      overlay: {
        get(): Promise<{ settings: ChallengeOverlaySettings; capabilities: ChallengeOverlayCapabilities } | null>;
        set(change: Partial<ChallengeOverlaySettings>): Promise<{ settings: ChallengeOverlaySettings; capabilities: ChallengeOverlayCapabilities } | null>;
        preview(request: OverlayPreviewRequest): Promise<OverlayPreviewResult | null>;
        onWorldRequest(listener: (request: { id: number; gamePath: string }) => void): () => void;
        answerWorld(id: number, result: AppliedWorldResult): void;
        /** The installation the interface validated and works with (the overlay follows it, not an old remembered path). */
        gamePath(gamePath: string): void;
        worldChanged(gamePath: string): void;
      };
      connection(): Promise<{ apiBase: string | null; token: string; error: string | null; gamePath: string }>;
    };
  }
}
