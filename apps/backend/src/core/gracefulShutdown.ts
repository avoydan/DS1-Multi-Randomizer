/**
 * The controlled stop of the backend's HTTP server (docs/ARCHITECTURE.md, "Stopping the backend").
 *
 * `server.close()` alone is not a stop: it stops listening and then waits for every open connection, and a connection that carried a request when the stop was asked stays open as a
 * keep-alive connection for seconds after its response. The shell then had to end the backend by force. The stop here has a fixed order and a fixed end:
 *
 *   1. no new work: the server stops listening, and a request that still arrives on an open connection is refused (503, `Connection: close`);
 *   2. idle connections are closed at once; a response that has not started yet is sent with `Connection: close`, and a connection is closed as soon as its last response has ended;
 *   3. requests in flight get `drainMs` to finish. What is still open after that (an event stream, a long operation) is cut: the helper processes of the backend are ended by their handles and
 *      every connection is destroyed;
 *   4. the process ends with exit code 0, after one `closed` record that says what had to be cut. Nothing is hidden: a stop that interrupted work says so.
 *
 * The limit of step 3 is shorter than the time the shell waits before it ends the backend by force, so the forced end is reached only by a backend that no longer runs its event loop.
 */
import type http from 'node:http';

/** How long requests in flight may take to finish after a stop was asked. */
export const DRAIN_LIMIT_MS = 1_500;

export type ShutdownEvent = 'requested' | 'drain-timeout' | 'closed';

export interface ShutdownHooks {
  log(event: ShutdownEvent, fields: Record<string, unknown>): void;
  exit(code: number): void;
  /** Ends the helper processes that are still running; returns how many. */
  endChildren?(): number;
  drainMs?: number;
  now?(): number;
}

export interface Shutdown {
  /** True from the moment a stop was asked. */
  readonly closing: boolean;
  /** For the first line of the request handler: answers 503 and returns true while the server is stopping. */
  refuse(res: http.ServerResponse): boolean;
  /** Starts the stop. A second call does nothing. */
  begin(reason: string): void;
}

export function installShutdown(server: http.Server, hooks: ShutdownHooks): Shutdown {
  const now = hooks.now ?? Date.now;
  const drainMs = hooks.drainMs ?? DRAIN_LIMIT_MS;
  const active = new Set<http.ServerResponse>();
  let closing = false;
  let finished = false;

  // Before the request handler: every response is known from its first moment to its last.
  server.prependListener('request', (_req: http.IncomingMessage, res: http.ServerResponse) => {
    active.add(res);
    res.once('close', () => {
      active.delete(res);
      // The connection of a response that ended during the stop is idle now: close it instead of keeping it alive.
      if (closing && !finished) server.closeIdleConnections();
    });
  });

  return {
    get closing() { return closing; },
    refuse(res) {
      if (!closing) return false;
      res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'close' });
      res.end(JSON.stringify({ error: 'The backend is shutting down.' }));
      return true;
    },
    begin(reason) {
      if (closing) return;
      closing = true;
      const began = now();
      const activeAtRequest = active.size;
      hooks.log('requested', { reason, activeRequests: activeAtRequest, listening: server.listening });
      let interrupted = 0;
      let endedChildren = 0;
      const end = (): void => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        // Normally none is left: a helper process belongs to a request, and the requests are over.
        endedChildren += hooks.endChildren?.() ?? 0;
        hooks.log('closed', { ms: now() - began, activeAtRequest, interruptedRequests: interrupted, endedChildren });
        hooks.exit(0);
      };
      const timer = setTimeout(() => {
        interrupted = active.size;
        endedChildren += hooks.endChildren?.() ?? 0;
        hooks.log('drain-timeout', { limitMs: drainMs, activeRequests: interrupted, endedChildren });
        server.closeAllConnections();
      }, drainMs);
      // A server that never got to listen has nothing to close.
      if (!server.listening) { end(); return; }
      for (const res of active) if (!res.headersSent) res.setHeader('Connection', 'close');
      server.close(end);
      server.closeIdleConnections();
    },
  };
}
