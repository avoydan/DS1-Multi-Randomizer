/**
 * The helper processes the backend has started and that are still running (the data tool, the fog host). The shutdown of the backend ends what is left of them by their own handles, so that a
 * backend that stops on request leaves no process behind (docs/ARCHITECTURE.md, "Stopping the backend"). Nothing here looks a process up: only handles the backend itself got from its own
 * spawn calls are kept, and only until the process ends.
 */
export interface HelperProcess {
  once(event: string, listener: (...args: never[]) => void): unknown;
  kill?(): boolean;
}

const live = new Set<HelperProcess>();

/** Remembers a helper process until it ends. */
export function rememberChild(child: HelperProcess): void {
  if (!child || typeof child.once !== 'function') return;
  live.add(child);
  const forget = (): void => { live.delete(child); };
  child.once('exit', forget);
  child.once('close', forget);
  child.once('error', forget);
}

export const liveChildCount = (): number => live.size;

/** Ends every helper process that is still running, by its handle. Returns how many were asked to end. */
export function endChildren(): number {
  let ended = 0;
  for (const child of [...live]) {
    live.delete(child);
    try { if (child.kill?.()) ended += 1; } catch { /* already gone */ }
  }
  return ended;
}
