# Release gate for 1.2.0

The one place that lists every check that must pass before the next release (1.2.0) is built and published. It replaces the scattered per-feature QA checklists. The release procedure itself is `docs/RELEASING.md`.

**Status: NOTHING IN THIS DOCUMENT HAS BEEN EXECUTED.** Everything here was implemented and checked only by unit tests, mocks and static checks; none of it was run on a real Windows machine against a packaged build, the real native library or the game. A box is ticked only when evidence exists, and the evidence (command, date, commit, result) goes into the release record, not into this file. Evidence from an earlier commit does not carry over: re-run on the final release commit. An unrun test is never reported as passed.

Rules for the run: use an isolated Windows machine or a clean user profile; never the live Steam game folder (a clean copy of Dark Souls Remastered); do not upload dumps, logs or support bundles anywhere; keep the application offline.

## A. Blockers (every one must pass, or the affected feature is withheld and documented)

### A1. Automated gates on the final commit

- [ ] Working tree clean; versions bumped (desktop, backend, contracts) and release notes `docs/release-notes/v1.2.0.md` written.
- [ ] `npm run typecheck`.
- [ ] `npm test -w @ds1tr/backend` (the environment-dependent tests that need a game copy or helpers are run with them available, not skipped).
- [ ] `npm test -w @ds1tr/desktop`, **including the real-DPAPI test** `electron/spoilerKeyDpapi.test.mjs` (headless Electron, Windows only).
- [ ] FogHost and DsrDataTool tests (`DsrDataTool.Tests`, the FogHost self-tests with `DS1TR_FOG_DATA_ROOT`, `DS1TR_PRISTINE_DSR_ROOT`, `DS1TR_TEST_GAME_ROOT`, `FOGHOST_EXE` set).
- [ ] `tools/release/release-tools.test.mjs` with a **current** package present (the verifier test is skipped against a stale local build).
- [ ] `node tools/i18n/validate.mjs all` (0 errors) and `node tools/i18n/sync-main-messages.mjs --check`.
- [ ] Production build of the desktop application and the packaged runtime (`package:win:github`, public channel, unsigned) followed by `tools/release/release-verify.mjs --publication`, which also checks the Koffi wrapper and `resources/koffi/win32_x64/koffi.node` against `apps/desktop/scripts/koffi-pin.json`.
- [ ] **Golden compatibility `goldenCompatibility.mjs verify`: 13/13 PASS on the final commit** (v3 1, v4 3, v5 2, v6 4, v7 3) on a clean game copy and an empty state folder; no fixture edited or re-recorded.
- [ ] **Determinism:** the generator profile is still `ds1tr-gen-v7`, HostVersion `0.7.3`, and the same Seed Code gives the same world and the same file hashes as 1.1.0 (the golden run above is the evidence; a source-level reading is not).

### A2. CI

- [ ] `npm ci` on the `windows-latest` runner succeeds with Node 24, including Koffi's install script (`cnoke --prebuild`, which must only load the prebuilt binary), and the `Release (draft)` workflow is green end to end.

### A3. Packaged builds (Setup, Portable, Nexus archive)

- [ ] Each of the three starts, generates a world, Applies it, and Restores the original files (hashes match the pristine snapshot).
- [ ] **Offline runtime:** no outbound connection in normal use (loopback only); the offline-runtime suite passes against the package.
- [ ] **Public/Internal QA isolation:** a public build contains and writes none of the Internal QA material (solver route, QA telemetry, smoke tools beyond what the public channel shows).
- [ ] Windows installers/Portable start without administrator rights; the application is still unsigned and the documents say so.

### A4. Spoiler Storage Protection and Spoiler Integrity

- [ ] **Real DPAPI** (see A1) and `server.storageLeak.realworld.test.mjs`: no spoiler data readable in the run folder, package, logs, exports or support bundle.
- [ ] **Portable QA "installation key 0 bytes" FAIL:** repeat the Portable packaged run with the key diagnostic; the log line `spoiler storage key: ...` must name the reason if there is no key. Compare Setup and Portable. Cause is currently **unknown** and the failure was not reproduced by analysis.
- [ ] **Real migration** of an older installation: worlds whose spoiler files were readable plaintext become UNKNOWN (never UNSPOILED), SPOILED keeps its timestamps, the plaintext is sealed and removed.
- [ ] **Ledger:** UNSPOILED to SPOILED on reveal with a timestamp; a damaged ledger shows UNKNOWN; restart keeps the state.
- [ ] **Manifest and package digest:** the manifest and the package digest of an applied world match the files.

### A5. Challenge Overlay and the window tracker (an optional feature, off by default)

If any of these fails, the overlay is withheld from 1.2.0 or documented as experimental; it must not break the randomizer.

- [ ] **Real load of Koffi** from the packaged `resources/koffi/win32_x64/koffi.node` (and from `node_modules` in development): all 10 Win32 prototypes declare and run; a deliberate load failure shows the diagnostic in the settings card and the randomizer keeps working. With the overlay off, Koffi is not loaded and no extra window, tracker or timer exists.
- [ ] **Real tracking** of the game in windowed and borderless windowed mode: the overlay appears after the game starts and is activated, follows a move and a resize, hides on ALT+TAB to another application, on minimize and on game exit, and returns when the game is foreground again.
- [ ] **Click-through and focus:** the overlay never takes the keyboard, the mouse or the focus; the game keeps all input.
- [ ] **Foreground tracking** is passive: the overlay does not appear over another program; HWND/PID reuse after a game restart does not leave a stale overlay.
- [ ] **DPI and several monitors:** at least two monitors with different scaling (for example 100 % and 150 %): move the game between them, change the scaling while running, change the resolution, and a window straddling both; the card stays inside the client area at the right size. **Check DPI-unaware virtualization** (`docs/CHALLENGE_OVERLAY.md`, section 3.4); if coordinates disagree, the limit is documented and fixed or the feature withheld.
- [ ] **Live Spoiler Integrity on the overlay:** Apply a world (UNSPOILED), reveal (SPOILED and the date appear without a restart), Restore vanilla (unavailable), a damaged ledger (UNKNOWN). **Loss of the backend** (kill it) shows "unavailable" within the 90 s TTL, never a stale UNSPOILED.
- [ ] **Tray and a hidden main window:** Reveal/Apply still reach the overlay while the window is hidden to the tray (renderer throttling); Quit ends the application and the backend; turning the tray off returns the window; **Windows sign-out and shutdown with the tray active** are not held up.
- [ ] **Language change** updates a visible overlay without switching it off and on.
- [ ] **Resources:** process handle count stays flat over a long run; CPU of polling in the foreground (200 ms) and background (500 ms) is acceptable (this also settles the final intervals); RAM visible and hidden; no orphaned overlay window, timer or handle after quit or after the game exits.
- [ ] **Antivirus** behaviour (at least Windows Defender, and the vendor of any product that reacted before) with the unsigned `koffi.node`, in Setup, Portable and the Nexus archive.

### A6. Localization

- [ ] Visual QA of the settings card and the overlay card in English, Polish, Finnish, Japanese and Thai (layout, no clipped text); the automated validators are in A1. Not every one of the 24 languages is clicked through by hand.

## B. Optional compatibility tests (record the result; none blocks the release, none may be claimed untested)

- **OBS capture** (only if OBS is available): Display Capture, Window Capture and Game Capture, each tested separately. Do not declare compatibility from one mode or from the absence of `setContentProtection`.
- **Watermark after video compression:** whether the faint changing pattern survives a typical recording. It is a visual hindrance, not a proof.
- **Exclusive fullscreen:** expected not to show the overlay; record what happens. Borderless windowed is the supported mode.
- Other monitor layouts (three monitors, vertical stacking, a monitor to the left of the primary), HDR, and a fake game window (a plain test window with a known client rectangle) to repeat A5 without the real game.
- Packaged QA of an older installation upgrade over 1.1.0 (settings and history kept).

## C. Not part of this gate

Windows system stalls around launching the application (`docs/DIAGNOSTICS.md`, section 7) are an open, unexplained limit, not a gate: nothing in 1.2.0 claims to fix them, and the release notes must keep saying so. Nexus Mods publication is a separate owner decision (`docs/RELEASING.md`, section 5).
