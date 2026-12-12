import type { AppliedWorldResult, SmokeExpectation, Diagnostics, FogConnectionsDocument, FogHintsState, HintDocument, SpoilerIntegrityInfo, SpoilerStorageNotice, SpoilerSurface, SolverWitnessDocument, DecodedSeedPayload, EnemyPoolDescription, GenerationSettings, PersistedSettings, RunHistoryEntry, HistoryCleanupPreview, HistoryCleanupResult, HistoryDeleteResult, GameStateReport, GameFilesReport, SnapshotProvenance, GenerationEvent, GenerationResult, InstallationValidation, OperationResult, PipelinePlan, PresetDocument, PresetImportResult, RandomizerConfig } from '@ds1tr/contracts';

export interface DetectedInstallation { gamePath: string; label: string; valid: boolean; problems: string[] }
export interface SmokeTestList {
  worlds: Array<{
    id: string; title: string; category: 'quick' | 'extended'; purpose: string; seedCode: string; settings: unknown; observe: string[];
    targets: string[]; expected: string[]; expectations: SmokeExpectation[]; estimateSeconds: number | null; afterwards: string[];
    gameplay: { result: 'passed'; date: string; note: string } | null;
  }>;
  checklist: string[];
  start: string;
}

/** The generation artifacts of one world that Diagnostics can show; `spoiler` ones reveal the world and are shown only after the reveal was recorded. */
export type ArtifactKind = 'run-manifest' | 'raw-spoiler' | 'fog-host-log';
export interface ArtifactInfo { kind: ArtifactKind; available: boolean; spoiler: boolean }

export type WorldDataPreparation = { ok: true } | { ok: false; code: string; userMessage: string };

async function connection(): Promise<{ apiBase: string; token: string }> {
  const result = await window.desktop?.connection();
  if (!result?.apiBase) throw new Error(result?.error ?? 'Backend is unavailable. Restart the desktop app.');
  return { apiBase: result.apiBase, token: result.token };
}

async function post<T>(path: string, body: unknown, allowFailure = false): Promise<T> {
  const { apiBase, token } = await connection();
  const response = await fetch(`${apiBase}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-DS1TR-Token': token },
    body: JSON.stringify(body),
  });

  if (!response.ok && !allowFailure) {
    const detail = await response.text();
    throw new Error(`${response.status}: ${detail}`);
  }
  return response.json() as Promise<T>;
}

export async function generate(config: RandomizerConfig, onEvent: (event: GenerationEvent) => void, seedCode?: string, skillIssueMode = false): Promise<GenerationResult> {
  const { apiBase, token } = await connection();
  const response = await fetch(`${apiBase}/runs/generate`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', 'X-DS1TR-Token': token },
    // The master seed is made by the backend when Randomize is clicked; a Seed Code, when given, decides the whole world.
    body: JSON.stringify({ ...config, masterSeed: '', ...(seedCode ? { seedCode } : {}), localGameplay: { skillIssueMode } }),
  });
  if (!response.ok || !response.body) throw new Error(`${response.status}: ${await response.text()}`);
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  let result: GenerationResult | null = null;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer = (buffer + value).replaceAll('\r\n', '\n');
    let boundary = buffer.indexOf('\n\n');
    while (boundary !== -1) {
      const frame = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      const event = frame.match(/^event: (.+)$/m)?.[1];
      const data = frame.match(/^data: (.+)$/m)?.[1];
      if (data && event === 'result') result = JSON.parse(data) as GenerationResult;
      else if (data && (event === 'progress' || event === 'log')) onEvent(JSON.parse(data) as GenerationEvent);
      boundary = buffer.indexOf('\n\n');
    }
  }
  if (!result) throw new Error('Generation stream ended without a result.');
  return result;
}

export const api = {
  health: async (): Promise<boolean> => {
    try {
      const { apiBase, token } = await connection();
      return (await fetch(`${apiBase}/health`, { headers: { 'X-DS1TR-Token': token } })).ok;
    } catch {
      return false;
    }
  },
  /** What this build offers beyond the product: `internalQa` is true only in an internal QA build (docs/INTERNAL_QA.md). */
  capabilities: async (): Promise<{ internalQa: boolean }> => {
    const { apiBase, token } = await connection();
    const response = await fetch(`${apiBase}/capabilities`, { headers: { 'X-DS1TR-Token': token } });
    return response.ok ? (await response.json()) as { internalQa: boolean } : { internalQa: false };
  },
  decodeSeed: (seedCode: string) => post<DecodedSeedPayload>('/seed/decode', { seedCode }, true),
  overlayAppliedWorld: (gamePath: string) => post<AppliedWorldResult>('/overlay/applied-world', { gamePath }, true),
  history: () => post<{ entries: RunHistoryEntry[]; spoilerStorage?: SpoilerStorageNotice }>('/history/list', {}),
  deleteHistoryEntry: (id: string) => post<HistoryDeleteResult>('/history/delete', { id }),
  historyCleanupPreview: () => post<HistoryCleanupPreview>('/history/cleanup-preview', {}),
  clearHistory: (onlyOldProfiles: boolean) => post<HistoryCleanupResult>('/history/clear', { onlyOldProfiles }),
  /** Records that the world is revealed (Spoiler Integrity). Only a success may be followed by a request for spoiler data; every data endpoint checks the record again. */
  revealSpoiler: (id: string, surface: SpoilerSurface) => post<{ ok: true; integrity: SpoilerIntegrityInfo } | { ok: false; code: string }>('/spoiler/reveal', { id, surface }),
  hints: (id: string) => post<{ ok: true; document: HintDocument; itemsState: 'available' | 'disabled' | 'unavailable'; fog: FogConnectionsDocument | null; fogState: FogHintsState } | { ok: false; code: string; message?: string }>('/hints/get', { id }),
  historyArtifacts: (id: string) => post<{ ok: true; spoilerIntegrity: SpoilerIntegrityInfo; artifacts: ArtifactInfo[] } | { ok: false; code: string }>('/history/artifacts', { id }),
  historyArtifact: (id: string, kind: ArtifactKind) => post<{ ok: true; text: string } | { ok: false; code: string; message?: string }>('/history/artifact', { id, kind }),
  solverRoute: (id: string) => post<{ ok: true; document: SolverWitnessDocument; markdown: string } | { ok: false; code: string }>('/solver-route/get', { id }),
  diagnostics: (gamePath: string, language: string, worldId?: string) => post<{ ok: true; diagnostics: Diagnostics }>('/diagnostics', { gamePath, language, worldId }),
  supportBundle: (request: { gamePath: string; language: string; worldId?: string; summaryText: string; readmeText: string }) =>
    post<{ ok: true; fileName: string; contentBase64: string; report: { entries: Array<{ name: string; bytes: number; truncated: boolean }>; totalBytes: number; redactions: number } } | { ok: false; code: string }>('/support/bundle', request),
  log: (entry: { level: 'info' | 'warning' | 'error'; stage?: string; message: string; correlationId?: string; code?: string }) => post<{ ok: boolean }>('/log', entry, true).catch(() => undefined),
  smokeTests: () => post<SmokeTestList>('/smoke/list', {}),
  loadSettings: () => post<{ found: boolean; persisted: PersistedSettings | null; warning: string | null }>('/settings/load', {}),
  saveSettings: (settings: GenerationSettings, generateSpoilerLog: boolean) => post<{ ok: boolean }>('/settings/save', { settings, generateSpoilerLog }, true),
  detectGame: () => post<{ installations: DetectedInstallation[] }>('/game/detect', {}),
  prepareWorldData: (gamePath: string, seedCode?: string) => post<WorldDataPreparation>('/world-data/prepare', { gamePath, ...(seedCode ? { seedCode } : {}) }, true),
  validateInstallation: (gamePath: string) => post<InstallationValidation>('/installation/validate', { gamePath }),
  plan: (config: RandomizerConfig) => post<PipelinePlan>('/pipeline/plan', config),
  state: (gamePath: string) => post<GameStateReport>('/game/state', { gamePath }),
  /** Saves the original files by itself when they equal a known original; anything else needs `userConfirmed` (docs/GAME_REFERENCE.md). */
  importPristine: (gamePath: string, userConfirmed = false) => post<OperationResult<{ snapshot: { snapshotId: string }; level: SnapshotProvenance }>>('/game/import', { gamePath, ...(userConfirmed ? { userConfirmed: true } : {}) }, true),
  /** The full check of the "Original game files" card (hashes the managed files and the stored copies). */
  gameFiles: (gamePath: string) => post<GameFilesReport>('/game/files', { gamePath }),
  /** Saves the original files again (transactional; the previous restore point is kept once). */
  recreateSnapshot: (gamePath: string, userConfirmed = false) => post<OperationResult<{ snapshot: { snapshotId: string }; level: SnapshotProvenance; retiredActivation: boolean }>>('/game/recreate', { gamePath, ...(userConfirmed ? { userConfirmed: true } : {}) }, true),
  activate: (gamePath: string, packagePath: string) => post<OperationResult<object>>('/game/activate', { gamePath, packagePath }, true),
  restore: (gamePath: string) => post<OperationResult<{ restored: number; state: GameStateReport }>>('/game/restore', { gamePath }, true),
  enemyPool: (gamePath: string) => post<{ pool: EnemyPoolDescription } | { ok: false; code: string; message: string }>('/enemy-pool', { gamePath }, true),
  exportPreset: (config: RandomizerConfig) => post<PresetDocument>('/preset/export', config),
  importPreset: (text: string) => post<PresetImportResult>('/preset/import', { text }, true),
  generate,
};
