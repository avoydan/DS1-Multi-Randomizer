// The shipped runtime makes no automatic outbound Internet connection (docs/SECURITY_AND_PRIVACY.md, docs/NETWORK_AUDIT.md).
// This module is the single definition of what that means for text that ships: the source tests (apps/desktop/electron/offlineRuntime.test.mjs) and the
// package verification (tools/release/release-verify.mjs) both use it, so a source tree and the package built from it are held to the same rule.
//
// Allowed: the loopback API between the renderer and the backend (127.0.0.1), and links the person opens on purpose (the GPL licence page, the Nexus page,
// steam://). Not allowed: any other automatic request, any client library for one, any download switch.

/** Removes block and line comments (JavaScript, TypeScript and C#). Good enough for a trace scan; it is not a parser. */
export function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');
}

/** Hosts and download plumbing that must not appear anywhere in shipped text, comments excluded. */
export const FORBIDDEN_EVERYWHERE = [
  ['raw.githubusercontent.com', /raw\.githubusercontent\.com/u],
  ['api.github.com', /api\.github\.com/u],
  ['upstream download switch', /allowUpstreamDownloads|worldDataBaseUrl|defaultFetchBytes|\bfetchBytes\b/u],
  ['distribution gate for downloads', /DS1TR_DISTRIBUTION/u],
  ['download error codes', /WORLD_DATA_OFFLINE|WORLD_DATA_DOWNLOAD_CORRUPT/u],
  // Removed in 1.0.0 together with the generation profiles v1 and v2: the data they needed existed only on the Internet or in an old local cache.
  ['legacy world-data failure', /WORLD_DATA_LEGACY_UNAVAILABLE/u],
  ['external Fog data override', /DS1TR_FOG_DATA_ROOT/u],
  ['legacy FogHost', /DS1TR_FOG_HOST_LEGACY|fog-host-legacy|defaultLegacyFogHostExecutable/u],
  ['retired upstream data cache', /f394fa536ba9b66d/u],
  ['updater', /\bautoUpdater\b|electron-updater/u],
];

/** Client code for the network. JavaScript and TypeScript. `fetch(` is handled separately because the renderer legitimately calls the loopback API. */
export const JS_NETWORK_CLIENTS = [
  ['http(s).request/get', /\bhttps?\.(request|get)\s*\(/u],
  ['axios', /\baxios\b/u],
  ['node-fetch', /node-fetch/u],
  ['got', /require\(\s*['"]got['"]\s*\)|from\s+['"]got['"]/u],
  ['XMLHttpRequest', /\bXMLHttpRequest\b/u],
  ['WebSocket / EventSource', /\bnew\s+(WebSocket|EventSource)\b/u],
  ['raw sockets / dns / tls', /(from\s+|require\(\s*)['"](node:)?(net|dgram|dns|tls|http2)['"]/u],
  ['Electron net module', /\bnet\.(request|fetch)\s*\(/u],
];

/** Client code for the network. .NET helpers. */
export const DOTNET_NETWORK_CLIENTS = [
  ['HttpClient / WebClient / WebRequest', /\b(HttpClient|WebClient|WebRequest|HttpWebRequest|ServicePointManager)\b/u],
  ['TCP / UDP sockets', /\b(TcpClient|UdpClient|TcpListener|NetworkStream)\b|\bnew\s+Socket\s*\(/u],
  ['System.Net', /using\s+System\.Net(\.Http|\.Sockets|\.WebSockets)?\s*;/u],
];

export const FETCH_CALL = /\bfetch\s*\(/u;

/** Loopback addresses: the only automatic traffic of the application stays on this machine. */
export const LOOPBACK_URL = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/u;

/** Every http(s) URL literal in the text, comments excluded. */
export function urlLiterals(text) {
  return [...stripComments(text).matchAll(/https?:\/\/[^\s'"`)<>\\]+/gu)].map((match) => match[0]);
}

/**
 * Names of the offline-runtime violations in one piece of shipped JavaScript or TypeScript.
 * `fetchAllowed` is true only for the one renderer module that talks to the loopback API; every other module must not call fetch at all.
 */
export function findJsOfflineViolations(text, { fetchAllowed = false } = {}) {
  const code = stripComments(text);
  const found = [];
  for (const [name, pattern] of [...FORBIDDEN_EVERYWHERE, ...JS_NETWORK_CLIENTS]) if (pattern.test(code)) found.push(name);
  if (!fetchAllowed && FETCH_CALL.test(code)) found.push('fetch(');
  return found;
}

/** Names of the offline-runtime violations in one piece of shipped C#. */
export function findDotnetOfflineViolations(text) {
  const code = stripComments(text);
  const found = [];
  for (const [name, pattern] of [...FORBIDDEN_EVERYWHERE, ...DOTNET_NETWORK_CLIENTS]) if (pattern.test(code)) found.push(name);
  return found;
}
