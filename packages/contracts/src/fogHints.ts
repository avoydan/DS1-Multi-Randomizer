/**
 * World / Fog hints (docs/HINT_SHEET.md): which fog gate or warp leads where in one world. The data comes from the Fog graph the generator ACCEPTED (FogHost writes the connection list
 * from the final graph; the backend keeps it next to the run, never in the package), so it describes exactly the world that was generated. Everything here is pure: the shapes, the
 * filters, the search, the area-level summary. It carries only connections, never a route (that is the internal QA solver witness), and it can never change a world.
 *
 * Names: FogMod knows areas by an id (`anorlondo_main`, `depths_gaping`) and gates by their entrance name (`o1400_0000`) and an informational text ("To Gaping Dragon"). Nothing is
 * invented: an area is shown by its id read as words, a gate by its text when it has one, and the technical ids stay available (details, JSON). Search ignores case, spaces and
 * underscores, so "Anor Londo" finds `anorlondo_main`.
 */

export const FOG_CONNECTIONS_SCHEMA_VERSION = 1;

/** One side of a connection. `id` is FogMod's entrance name (null for a side with none); `text` is its informational description ("To Gaping Dragon"), when it has one. */
export interface FogGate {
  area: string;
  id: string | null;
  text: string | null;
}

/**
 * One connection read from `from` to `to`. `twoWay`: the same gate can be crossed back and that way is connected back (one record stands for both directions).
 * `fixed`: part of the fixed world, not shuffled.
 */
export interface FogConnectionRecord {
  from: FogGate;
  to: FogGate;
  twoWay: boolean;
  fixed: boolean;
}

/** The persisted connection list of one world (`fog-connections.json` next to the run, outside the package). */
export interface FogConnectionsDocument {
  format: 'ds1tr-fog-connections';
  schemaVersion: number;
  seedCode: string;
  generationProfile: string;
  appVersion: string;
  /** The Fog attempt the generator accepted; the connections are those of that attempt only. */
  acceptedAttempt: { combinedAttempt: number; fogAttempt: number } | null;
  connections: FogConnectionRecord[];
}

/** What the viewer knows about the Fog data of a world. */
export type FogHintsState = 'available' | 'disabled' | 'unavailable';

/** `connections`: gate to gate. `areas`: area to area only (the gates are left out). */
export type FogHintMode = 'connections' | 'areas';
export const FOG_HINT_MODES: readonly FogHintMode[] = ['connections', 'areas'];
export const DEFAULT_FOG_HINT_MODE: FogHintMode = 'connections';

/** `randomized`: the shuffled connections (default). `fixed`: the ones that were not shuffled. `all`: both. */
export type FogScope = 'randomized' | 'fixed' | 'all';
export const FOG_SCOPES: readonly FogScope[] = ['randomized', 'fixed', 'all'];
export const DEFAULT_FOG_SCOPE: FogScope = 'randomized';

export interface FogFilter {
  scope: FogScope;
  /** Keep only the connections that cannot be crossed back. */
  oneWayOnly: boolean;
}
export const DEFAULT_FOG_FILTER: FogFilter = { scope: DEFAULT_FOG_SCOPE, oneWayOnly: false };

/** `anorlondo_main` -> `Anorlondo Main`. A reading of the id, not a name: FogMod's data has no display names for areas. */
export function areaLabel(areaId: string): string {
  const words = areaId.split('_').filter((part) => part !== '').map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`);
  return words.length === 0 ? areaId : words.join(' ');
}

/**
 * What FogMod's data calls a gate comes in three kinds: a plain name ("To Gaping Dragon", "After Artorias"), a slug ("anorlondo-main-building-wall") and a maintainer's note
 * ("The painting interaction relocates the player to pristine Painted World region 1102510; ...", recognised by a semicolon, a region number or a closing full stop). The first is shown as it is, the second as words, the third never as a name:
 * it is internal wording with region numbers in it. The entrance id (`o5865_0000`) is never a name either. A gate without a readable name is shown by its area alone; the id and
 * the original text stay in the technical line and in the JSON export.
 */
const GATE_SLUG = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/u;
export function gateLabel(gate: FogGate): string | null {
  const text = typeof gate.text === 'string' ? gate.text.trim().replace(/\s+/gu, ' ') : '';
  if (text === '') return null;
  if (GATE_SLUG.test(text)) return `${text.charAt(0).toUpperCase()}${text.slice(1).replace(/-/gu, ' ')}`;
  const isNote = /;|\d{4,}|[.!]$/u.test(text);
  return isNote ? null : text;
}

/** Lower-case letters and digits only: the form search compares in (spaces, underscores, dashes and punctuation never matter). */
export const searchKey = (value: string): string => value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

export function filterFogConnections(records: readonly FogConnectionRecord[], filter: FogFilter = DEFAULT_FOG_FILTER): FogConnectionRecord[] {
  return records.filter((record) => (filter.scope === 'all' || (filter.scope === 'fixed') === record.fixed) && (!filter.oneWayOnly || !record.twoWay));
}

/** Search over the areas (source or destination) and the gates of a connection; an empty query keeps everything. */
export function searchFogConnections(records: readonly FogConnectionRecord[], query: string): FogConnectionRecord[] {
  const needle = searchKey(query);
  if (needle === '') return [...records];
  return records.filter((record) => [record.from.area, record.to.area, areaLabel(record.from.area), areaLabel(record.to.area), record.from.id, record.to.id, record.from.text, record.to.text]
    .some((text) => typeof text === 'string' && searchKey(text).includes(needle)));
}

/** An area-level hint: one area leads to another, without saying through which gate. */
export interface FogAreaHint {
  from: string;
  to: string;
  twoWay: boolean;
}

/** The connections as area pairs, each once, in the order of the ids. Fixed connections follow the same filter as the full list. */
export function fogAreaHints(records: readonly FogConnectionRecord[]): FogAreaHint[] {
  const seen = new Map<string, FogAreaHint>();
  for (const record of records) {
    const key = `${record.from.area}\u0001${record.to.area}\u0001${record.twoWay ? 1 : 0}`;
    if (!seen.has(key)) seen.set(key, { from: record.from.area, to: record.to.area, twoWay: record.twoWay });
  }
  return [...seen.values()].sort((a, b) => (a.from === b.from ? (a.to < b.to ? -1 : a.to > b.to ? 1 : 0) : a.from < b.from ? -1 : 1));
}

export function searchFogAreaHints(hints: readonly FogAreaHint[], query: string): FogAreaHint[] {
  const needle = searchKey(query);
  if (needle === '') return [...hints];
  return hints.filter((hint) => [hint.from, hint.to, areaLabel(hint.from), areaLabel(hint.to)].some((text) => searchKey(text).includes(needle)));
}

/** The arrow between the two sides: both ways, or only one. Plain characters: it is read by people and by screen readers as "to". */
export const fogArrow = (twoWay: boolean): string => (twoWay ? '↔' : '→');

export function isFogConnectionsDocument(value: unknown): value is FogConnectionsDocument {
  if (value === null || typeof value !== 'object') return false;
  const doc = value as Partial<FogConnectionsDocument>;
  if (doc.format !== 'ds1tr-fog-connections' || doc.schemaVersion !== FOG_CONNECTIONS_SCHEMA_VERSION || typeof doc.seedCode !== 'string' || !Array.isArray(doc.connections)) return false;
  const gate = (candidate: unknown): boolean => candidate !== null && typeof candidate === 'object'
    && typeof (candidate as FogGate).area === 'string' && ((candidate as FogGate).id === null || typeof (candidate as FogGate).id === 'string')
    && ((candidate as FogGate).text === null || typeof (candidate as FogGate).text === 'string');
  return doc.connections.every((record) => record !== null && typeof record === 'object' && gate((record as FogConnectionRecord).from) && gate((record as FogConnectionRecord).to)
    && typeof (record as FogConnectionRecord).twoWay === 'boolean' && typeof (record as FogConnectionRecord).fixed === 'boolean');
}
