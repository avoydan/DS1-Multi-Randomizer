/**
 * The system tray (docs/CHALLENGE_OVERLAY.md) is optional and never a trap: it exists only while the Challenge Overlay AND its tray setting are on, closing the window hides the application
 * to the tray only then, and the tray menu always has Quit, which ends the application completely (the backend included). While the application is quitting nothing is hidden.
 */
export function trayWanted(settings: { enabled: boolean; tray: boolean }): boolean { return settings.enabled && settings.tray; }

export function shouldHideToTray(input: { trayExists: boolean; quitting: boolean }): boolean { return input.trayExists && !input.quitting; }
