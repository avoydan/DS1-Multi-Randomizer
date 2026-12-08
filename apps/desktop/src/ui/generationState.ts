/**
 * The state of a world generation as the person sees it (docs/GENERATION_STATE.md). Pure, so the rules are pinned by a test and not by the shape of a component.
 *
 * A generation is ATOMIC: it ends as a complete SUCCESS (a world, a Seed Code, Apply) or as a FAILURE (no world, no Apply). The attempts the engines rejected before an accepted one
 * are retries that worked: they never reach this module (the backend reports one result per generation), so a success after N attempts shows no error. A failure is reported once, after every
 * allowed attempt failed; it never replaces the game that is applied right now, and the next generation (successful or not) starts from a clean slate: an old error is history, not state.
 */
export interface GenerationLike {
  ok: boolean;
  /** Present on a failure. */
  code?: string;
  message?: string;
  /** Present on a success: the finished package. */
  packagePath?: string;
}

export interface ProblemLike { code?: string; detail?: string; problems?: string[]; kind?: 'unexpected' }

export interface GenerationView<G extends GenerationLike, P extends ProblemLike> {
  generation: G | null;
  problem: P | null;
}

/** Codes of "the engines tried every allowed attempt and found no working layout" (the person's remedy is the same: try again with a new seed). */
export const EXHAUSTED_CODES: ReadonlySet<string> = new Set(['FOG_RETRIES_EXHAUSTED', 'FOG_KEY_CONFLICT', 'COMBINED_RETRIES_EXHAUSTED']);

/** A new generation starts: the previous result and the previous error are gone (they stay in the logs and in the diagnostics history). */
export function startGeneration<G extends GenerationLike, P extends ProblemLike>(): GenerationView<G, P> {
  return { generation: null, problem: null };
}

/** The final result of a generation. A success carries no problem; a failure carries exactly one. */
export function finishGeneration<G extends GenerationLike, P extends ProblemLike>(result: G, toProblem: (failure: G) => P): GenerationView<G, P> {
  return result.ok ? { generation: result, problem: null } : { generation: result, problem: toProblem(result) };
}

/** The hard invariant: Apply exists only for a generation that finished as a complete success and left a package. */
export function canApplyGeneration(generation: GenerationLike | null | undefined): boolean {
  return generation?.ok === true && typeof generation.packagePath === 'string' && generation.packagePath.length > 0;
}

export interface GenerationFailureView {
  code: string | null;
  /** Every allowed attempt failed (the specific "no working layout" text applies). */
  exhausted: boolean;
  /** A world is applied right now and is untouched by this failure (a generation never writes to the game). */
  worldKept: boolean;
}

/**
 * What to show for a failed generation, or null when the current problem is not one (another operation has replaced it, or the generation succeeded).
 * `gameState` is the state of the game installation: `active` means a generated world is applied.
 */
export function describeGenerationFailure(input: { generation: GenerationLike | null; problem: ProblemLike | null; gameState: string | null }): GenerationFailureView | null {
  const { generation, problem } = input;
  if (!generation || generation.ok || !problem || problem.kind === 'unexpected') return null;
  if ((problem.code ?? null) !== (generation.code ?? null)) return null;
  return { code: generation.code ?? null, exhausted: generation.code !== undefined && EXHAUSTED_CODES.has(generation.code), worldKept: input.gameState === 'active' };
}
