/**
 * The system tray (docs/CHALLENGE_OVERLAY.md) is optional and never a trap: it is an application setting that does not depend on the Challenge Overlay, closing the window hides the application
 * to the tray only while the tray exists, and the tray menu always has Quit, which ends the application completely (the backend included). While the application is quitting nothing is hidden.
 */
export function trayWanted(settings: { tray: boolean }): boolean { return settings.tray; }

export function shouldHideToTray(input: { trayExists: boolean; quitting: boolean }): boolean { return input.trayExists && !input.quitting; }
