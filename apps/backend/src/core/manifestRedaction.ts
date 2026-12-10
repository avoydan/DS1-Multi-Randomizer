/**
 * Where things are is spoiler material (docs/HINT_SHEET.md, "Spoiler Integrity"). The run manifest is a technical record that Diagnostics, the support bundle and the
 * manifest artifact show without the spoiler confirmation, so what tells where an item went is taken out of every copy the application presents. The key placement summary
 * of a manifest names the area each key item and Lord Soul ended up in (`keyPlacement.summary.keyAreas`); the counts, the options, the attempts and the validation stay.
 *
 * Only copies are changed. The manifest in the run folder and in the package is written by the generator and is never touched here (it is part of the world, not of the view).
 */
const PLACEMENT_KEYS: ReadonlySet<string> = new Set(['keyAreas']);

export function withoutPlacementAreas<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => withoutPlacementAreas(item)) as unknown as T;
  if (value === null || typeof value !== 'object') return value;
  const copy: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (PLACEMENT_KEYS.has(key)) continue;
    copy[key] = withoutPlacementAreas(child);
  }
  return copy as T;
}

/** The text of a manifest file as it may be shown: parsed, stripped, and written again; a file that is not JSON is not shown at all. */
export function manifestTextWithoutPlacementAreas(text: string): string | null {
  try { return `${JSON.stringify(withoutPlacementAreas(JSON.parse(text) as unknown), null, 2)}\n`; } catch { return null; }
}
