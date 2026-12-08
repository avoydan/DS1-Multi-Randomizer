/**
 * The one global readiness status of the main view ("All randomizers ready").
 *
 * It is a verdict over the REAL conditions the generation needs, never a relabelled single check:
 *   1. the engine (backend) of the application answers;
 *   2. Dark Souls Remastered is found, complete and its pristine snapshot exists (the game card owns that message);
 *   3. the packaged components exist: the item/enemy randomizer with its data tool and the fog host (the backend's own `engineStatus`);
 *   4. the local fog data is prepared from the user's game (`/api/world-data/prepare`), the one data step a generation depends on.
 * "ready" is only ever the answer when every one of them reported success; a missing answer is "checking", never "ready".
 * Pure on purpose: the component only feeds it, and a test pins the false-positive rules.
 */
import type { EngineStatus } from '@ds1tr/contracts';

/** The result of one asynchronous check. `failed.code` is a key under `errors.codes` (the text is chosen at render time). */
export type ComponentCheck =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'ready' }
  | { kind: 'failed'; code: string; detail?: string };

export interface ReadinessInputs {
  /** The engine of the application: null while it starts, false when it did not come up. */
  backend: boolean | null;
  /** The game card's verdict: only `ready` lets this status speak. */
  game: 'ready' | 'pending' | 'blocked';
  /** The packaged components (item/enemy randomizer with its data tool, fog host). */
  engines: ComponentCheck;
  /** The local fog data prepared from the user's game. */
  worldData: ComponentCheck;
}

export type GlobalReadiness =
  /** Nothing to say: the engine is still starting, or the game card already explains why the game is not usable. */
  | { kind: 'hidden' }
  | { kind: 'checking'; preparing: boolean }
  | { kind: 'ready' }
  | { kind: 'attention'; code: string; detail?: string };

export function summarizeReadiness(input: ReadinessInputs): GlobalReadiness {
  if (input.backend === false) return { kind: 'attention', code: 'READINESS_BACKEND_OFFLINE' };
  if (input.backend === null || input.game !== 'ready') return { kind: 'hidden' };
  for (const check of [input.engines, input.worldData]) {
    if (check.kind === 'failed') return { kind: 'attention', code: check.code, ...(check.detail ? { detail: check.detail } : {}) };
  }
  if (input.engines.kind === 'ready' && input.worldData.kind === 'ready') return { kind: 'ready' };
  return { kind: 'checking', preparing: input.worldData.kind === 'checking' };
}

/**
 * The packaged-component verdict from the backend's engine status. An empty answer is a failure, not a pass: nothing was confirmed present.
 * The detail lists the engines that are missing (English, technical; never shown as the message).
 */
export function engineCheck(status: readonly EngineStatus[] | undefined): ComponentCheck {
  if (!status || status.length === 0) return { kind: 'failed', code: 'READINESS_CANNOT_CHECK', detail: 'The engine status answer was empty.' };
  const missing = status.filter((entry) => !entry.ready);
  if (missing.length === 0) return { kind: 'ready' };
  return { kind: 'failed', code: 'READINESS_COMPONENTS_MISSING', detail: missing.map((entry) => `${entry.name}: ${entry.detail}`).join('; ') };
}
