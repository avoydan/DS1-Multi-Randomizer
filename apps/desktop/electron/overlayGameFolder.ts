/**
 * Which game folder the Challenge Overlay works with (docs/CHALLENGE_OVERLAY.md). Two things depend on it: the window tracker recognizes the game by `<folder>\DarkSoulsRemastered.exe`, and the
 * applied-world request names the installation whose activation journal is read.
 *
 * The folder the interface REPORTS (the installation it validated and works with) always wins. The folder REMEMBERED in settings.json is only a fallback, and only while it really holds the game
 * executable: a stale value (an old pick, a subfolder such as `...\facegen`) must never decide, because with it the tracker never recognizes the game and the backend looks for the journal of
 * a different installation (the card then does not appear at all after a restart).
 */
export function chooseOverlayGameFolder(input: { reported: string; remembered: string; hasExecutable: (folder: string) => boolean }): string {
  if (input.reported) return input.reported;
  return input.remembered && input.hasExecutable(input.remembered) ? input.remembered : '';
}
