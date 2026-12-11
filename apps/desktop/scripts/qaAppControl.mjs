// The controlled close of an application that a QA driver started (docs/RELEASE_GATE.md, "When a run must stop"), shared by the drivers that restart or end the application during a run.
// Build-time QA tooling only: nothing here ships in the application.
//
// The rule: a driver NEVER kills an application. It asks it to close itself (CDP Browser.close, the path of closing the window) and waits for ITS process to end, by its own handle. An application that
// does not end is not stopped by force: it is left running for inspection, an incident is opened and the driver ends by itself (the application is started detached, so it outlives the driver).
import { cdpClose, TIMED_OUT, withTimeout } from './qaStartClose.mjs';
import { START_LIMITS } from './qaStartup.mjs';

export class CloseBlockedError extends Error {
  constructor(pid, limitMs) {
    super(`process ${pid} did not end within ${Math.round(limitMs / 1000)} s after a controlled close request`);
    this.name = 'CloseBlockedError';
    this.pid = pid;
  }
}

/** The address of the application's own browser endpoint (its debugging port, started with `--remote-debugging-port`). */
export const browserSocketOf = async (port) => (await (await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(2_000) })).json()).webSocketDebuggerUrl;

/**
 * Asks the application to close and waits for its process to end. Kills nothing.
 * @returns { asked, closed, ms }  asked: the request was sent; closed: the process ended within the limit
 */
export async function closeControlled({ handle, browserSocket, limitMs = START_LIMITS.closeMs, ask = cdpClose, now = Date.now }) {
  const began = now();
  let asked = false;
  try { asked = await ask(await browserSocket()); } catch { asked = false; }
  const exit = await withTimeout(handle.exited, limitMs);
  return { asked, closed: exit !== TIMED_OUT, ms: now() - began };
}
