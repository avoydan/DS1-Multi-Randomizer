/**
 * Bounded start of the backend (docs/STARTUP_DIAGNOSTICS.md).
 *
 * The first start of a new installation can find the backend's files held by something else for a while (an antivirus scanning freshly written files, a search indexer):
 * Node then cannot open `server.js` and the backend exits at once with EBUSY, EPERM or EACCES. Failing for good on the first such answer would turn a delay of a few seconds
 * into a dead application; retrying without limits (or starting another backend while the previous one may still exist) would be worse. So:
 *   - attempts are strictly SEQUENTIAL: the next one begins only after the previous one has finished, and the caller makes sure the previous process is gone;
 *   - only a failure that happened quickly AND names a file-access error is retried; anything else (a crash, a timeout, a missing file) is final;
 *   - there are at most `delaysMs.length + 1` attempts, with the given waits between them: a hard upper bound of both time and processes.
 */
export interface BackendAttemptResult { ok: boolean; retryable?: boolean; error?: string }
export interface BackendStartOutcome extends BackendAttemptResult { attempts: number }

/** Waits between attempts: 1 + 2 + 4 + 8 + 15 seconds, so a hold of up to about half a minute is survived and the whole start gives up in under a minute. */
export const BACKEND_RETRY_DELAYS_MS: readonly number[] = [1000, 2000, 4000, 8000, 15000];

/** A file-access failure that ended the process quickly. A slow failure, a signal or an unknown error is not worth retrying. */
export function isRetryableBackendFailure(input: { exited: boolean; elapsedMs: number; stderr: string }): boolean {
  return input.exited && input.elapsedMs < 10_000 && /\b(EBUSY|EPERM|EACCES|EMFILE|ENFILE)\b/u.test(input.stderr);
}

export async function startWithRetry(options: {
  attempt: (number: number) => Promise<BackendAttemptResult>;
  sleep: (ms: number) => Promise<void>;
  delaysMs?: readonly number[];
  onRetry?: (nextAttempt: number, delayMs: number, error: string) => void;
}): Promise<BackendStartOutcome> {
  const delays = options.delaysMs ?? BACKEND_RETRY_DELAYS_MS;
  let attempts = 0;
  for (;;) {
    attempts += 1;
    const result = await options.attempt(attempts);
    if (result.ok || !result.retryable || attempts > delays.length) return { ...result, attempts };
    const delay = delays[attempts - 1] as number;
    options.onRetry?.(attempts + 1, delay, result.error ?? '');
    await options.sleep(delay);
  }
}
