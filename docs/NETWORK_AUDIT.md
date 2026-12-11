# Network audit: no automatic outbound connections

**Statement.** DS1 Multi Randomizer does not make automatic outbound Internet connections during normal runtime.

"Automatic" means anything the application does without the person asking for it in that moment. "Internet" means any address that is not this computer: the traffic between the window and the backend the application starts itself (`127.0.0.1`, random port, per-session token) is loopback and is not counted. The same holds for both editions (GitHub and Nexus); they differ in metadata only, not in network behavior.

Audited: 2026-12-08, source tree after the offline-runtime cleanup (see [DECISIONS.md](DECISIONS.md), first entry).

## What is allowed, and what is not

| Class | Examples | Status |
|---|---|---|
| Loopback API | renderer `fetch` to `http://127.0.0.1:<port>/api`, the backend's own listener | allowed, not Internet |
| Opened on purpose | the GPL licence page, the Nexus page, `steam://rungameid/...`, all through the operating system after a click | allowed, user initiated |
| Any other automatic request | updates, telemetry, crash upload, data download, dictionaries, fonts, images, scripts | **not allowed, and none exists** |

## History: the one runtime download that existed, and its removal

Until this cleanup the GitHub edition could download 40 static files of FogMod (`fog.txt`, 4 layouts, 18 event files, 17 talk files) from `https://raw.githubusercontent.com/thefifthmatt/FogMod/6e6dc78.../` over HTTPS. This happened **only** for Seed Codes of the legacy generation profiles v1 and v2, **only** in the GitHub edition and **only** when the local copy under `<state>/world-data/f394fa536ba9b66d` was missing or invalid; each file was checked against a built-in SHA-256, up to three attempts were made with a 30 second timeout, and the result was cached. The code was `defaultFetchBytes`, `download()` and the `allowUpstreamDownloads` switch in `apps/backend/src/adapters/worldData.ts` and `fogPrerequisites.ts`, gated by `DS1TR_DISTRIBUTION=github`. Generation profiles v3 to v7 never used it.

It is removed completely: no download function, no retry, no remote hash verification, no cache write of downloaded content, no `raw.githubusercontent.com` string and no distribution gate remain in the shipped runtime. The Nexus edition already refused such Seed Codes; the GitHub edition now behaves the same way.

Consequence for legacy Seed Codes (profiles v1/v2): the 40 files are FogMod-authored data and FromSoftware event and talk scripts edited by its author, so they cannot be bundled ([FOG_DATA_PROVENANCE.md](FOG_DATA_PROVENANCE.md)). Since 1.0.0 the v1 and v2 generation profiles are **retired**: a v1/v2 Seed Code is refused with the error `RETIRED_PROFILE`, nothing is generated, nothing is fetched, no cache or developer override is read, and no fallback profile is used ([GENERATION_COMPATIBILITY.md](GENERATION_COMPATIBILITY.md), "Retired profiles"). Seed Codes of v3 to v7, including everything created by this version, are unaffected: they need only the files in the package and the player's own game.

## What was audited

Every part that ships in the runtime, by search for `fetch(`, `http(s).request/get`, `axios`, `got`, `node-fetch`, `XMLHttpRequest`, `WebSocket`/`EventSource`, `net`/`dgram`/`dns`/`tls`, Electron `net`/`autoUpdater`, `raw.githubusercontent.com`, `api.github.com`, `github.com`, every `http(s)://` literal, and for .NET `HttpClient`, `WebClient`, `WebRequest`, sockets and `System.Net`:

| Part | Result |
|---|---|
| Electron main process and preload (`apps/desktop/electron`) | No network client. `shell.openExternal` only for the GPL page and `steam://`. Built-in spellchecker **disabled** (Windows Electron would otherwise download hunspell dictionaries from the Chromium CDN). No crash reporter, no proxy or netlog configuration. |
| Renderer (`apps/desktop/src`, `index.html`, CSS) | `fetch` only in `src/api.ts`, every call to the loopback API base. No external script, style, font or image. The GPL link is an anchor the person clicks. |
| Backend (`apps/backend/src`) | No `fetch`, no HTTP client, no socket client. One loopback HTTP **server**. World data is prepared from the package, the player's game and an existing local cache only. |
| Contracts (`packages/contracts`), vendored Node engine (`engines/combined/vendor/src`) | No network code. |
| .NET helpers: DsrDataTool, FogHost, the linked reconstruction sources | No `HttpClient`, `WebClient`, `WebRequest`, socket or `System.Net` use. The only URL literal is the text of a FogHost diagnostic message naming where the data originates. |
| Production dependencies (`react`, `react-dom`, `i18next`, `react-i18next`, `@ds1tr/contracts`; NuGet: SoulsFormats, YamlDotNet, Newtonsoft.Json) | None is a network client. No updater library. |
| Installer metadata | `resources/app-update.yml`, `latest.yml` and the blockmap are inert files for the manual release flow; nothing in the application reads them. |
| Not shipped | `tools/qa-telemetry` (developer tool; its source cites a reference URL as evidence text), documentation, tests. |

## How it is kept true

- `apps/desktop/electron/offlineRuntime.test.mjs` scans the whole shipped source for the patterns above, requires every non-loopback URL literal to be on an allowlist with a reason, checks that the spellchecker stays off, that no crash reporter or HTTP/socket dependency appears, and that the world-data module has no network code.
- `apps/backend/src/adapters/worldData.test.mjs` traps `fetch`, `http`, `https` and raw sockets while it prepares and refuses world data.
- `tools/release/release-verify.mjs` applies the same rules to the **built package** (`main.js`, the renderer bundle, the packaged backend and engine JavaScript), checks that the bundled V7 `fog.txt` is in the package with its pinned SHA-256, that the Compact and V7 data sets need no upstream file, and fails the release otherwise.
- A new URL or network client in shipped code fails these checks until it is justified here and in the allowlist.

## Evidence and its limits

A live observation was made once, on build 0.40.0 (before the in-app update check was removed): a 42-second idle sample of the process tree's TCP and UDP endpoints taken every 3 seconds showed only loopback traffic between the window and the local backend. It was short, idle (it did not exercise generation) and could miss short-lived connections, and it concerned an earlier build. It is not repeated for 1.x and is not the basis of the claim.

Established by code search, dependency review, regression tests, the package scan above and a run of the generation test suite and golden fixtures with every outbound Node network primitive (connect, DNS lookup, `fetch`) trapped and refused except loopback. Not established by a packet capture of the finished package: this audit did not launch the application. Chromium's own network behavior is not audited beyond switching the spellchecker off (Electron ships no component updater, Safe Browsing, sync or translate service). A live observation of a built package (connection tables of the whole process tree while it starts and generates) is the natural next confirmation and is left to the owner.
