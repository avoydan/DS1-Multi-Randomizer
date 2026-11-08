import type { RandomizerConfig } from '@ds1tr/contracts';
import { DEFAULT_GENERATION_SETTINGS, VISIBLE_SETTINGS, getByPath, settingById, settingState, type ReasonId } from '@ds1tr/contracts';

/**
 * The layout of the main view (docs/UI_ARCHITECTURE.md, "Category tabs"): which option is drawn in which tab and group. It is a view of the settings registry, not a copy of it:
 * the registry (`packages/contracts`) still owns every option, its rules and its help, and a test keeps this file in step (every drawn option appears exactly once).
 *
 * Reveal rule: an option that cannot do anything in the current configuration (`settingState().enabled === false`) is NOT drawn. An option that works but carries advice
 * (`warning`) stays visible. When a whole group disappears, the group says what unlocks it (`groupBlocker`).
 */

export const TAB_IDS = ['items', 'combat', 'transitions', 'world', 'keys', 'extras'] as const;
export type TabId = (typeof TAB_IDS)[number];

/** The banner art of a tab (apps/desktop/assets/ui/category-headers, `ui/art.ts`). `progress` is the banner of the "Progress" group inside the keys tab. */
export type BannerId = TabId | 'progress';

export interface GroupDef {
  id: string;
  /** Option ids in the order drawn. */
  ids: readonly string[];
  /** Drawn inside the collapsible "Advanced options" block of the tab. */
  advanced?: boolean;
}

export interface TabDef {
  id: TabId;
  /** The category switch of the tab (a master option): always drawn, it is what unlocks the rest. */
  master?: string;
  groups: readonly GroupDef[];
}

/** The combat tab has its own panels (ordinary enemies, bosses); the rest of the tabs are lists of groups. */
export const COMBAT_LAYOUT = {
  master: 'enemies.enabled',
  regular: ['enemies.regular', 'enemies.scaling', 'enemies.replacementChance'],
  bosses: ['enemies.bosses', 'enemies.bossReplacement', 'enemies.bossChanceNormal', 'enemies.bossChanceBoss'],
  /** Advanced, left column: selects and sliders. */
  advancedChoices: ['enemies.algorithm', 'enemies.fit', 'enemies.difficultyMode', 'enemies.strictness', 'enemies.typeReplacement', 'enemies.normalReplacement', 'enemies.uniqueBosses', 'enemies.gargoyle', 'enemies.gwyn', 'enemies.roamingSouls'],
  /** Advanced, right column: switches. */
  advancedSwitches: ['enemies.mimics', 'enemies.mosquitoes', 'enemies.sameEnemy', 'enemies.pinwheel', 'enemies.hostileNpcs', 'enemies.roamingDead'],
  /** Advanced, full width. */
  advancedWide: ['enemies.customPool'],
} as const;

export const TABS: readonly TabDef[] = [
  {
    id: 'items', master: 'items.enabled',
    groups: [
      { id: 'what', ids: ['items.worldItems', 'items.npcGifts', 'items.shops', 'items.startingClass', 'items.startingEquipment', 'items.startingItems'] },
      { id: 'drops', ids: ['items.enemyDrops', 'items.guaranteedDrops'], advanced: true },
    ],
  },
  { id: 'combat', master: COMBAT_LAYOUT.master, groups: [] },
  {
    id: 'transitions', master: 'fog.enabled',
    groups: [
      { id: 'gates', ids: ['fog.traversable', 'fog.bossFogs', 'fog.warps', 'fog.majorPvp', 'fog.minorPvp', 'fog.lordvesselGates'] },
      { id: 'rules', ids: ['fog.randomStart', 'fog.disconnected', 'fog.noFall', 'fog.scaling', 'fog.pacifist', 'fog.gameLanguage'], advanced: true },
    ],
  },
  { id: 'world', groups: [{ id: 'output', ids: ['output.dlc', 'output.spoiler'] }] },
  {
    id: 'keys',
    groups: [
      { id: 'keys', ids: ['items.keyPlacement', 'items.lordvessel', 'items.lordSouls', 'items.difficulty'] },
      { id: 'progress', ids: ['items.progressionLogic', 'fog.requireLordSouls', 'fog.glitched'] },
    ],
  },
  { id: 'extras', groups: [{ id: 'classic', ids: ['items.soulItems', 'items.fashionSouls', 'items.laundromat'] }] },
];

export const tabById = (id: TabId): TabDef => TABS.find((tab) => tab.id === id) as TabDef;

/** Every option id the tabs draw, in the order drawn (masters first). */
export function layoutIds(): string[] {
  const out: string[] = [];
  for (const tab of TABS) {
    if (tab.master && tab.id !== 'combat') out.push(tab.master);
    if (tab.id === 'combat') out.push(COMBAT_LAYOUT.master, ...COMBAT_LAYOUT.regular, ...COMBAT_LAYOUT.bosses, ...COMBAT_LAYOUT.advancedChoices, ...COMBAT_LAYOUT.advancedSwitches, ...COMBAT_LAYOUT.advancedWide);
    for (const group of tab.groups) out.push(...group.ids);
  }
  return out;
}

/** The tab an option is drawn in. */
export function tabOf(id: string): TabId | null {
  for (const tab of TABS) {
    if (tab.master === id) return tab.id;
    if (tab.id === 'combat' && (COMBAT_LAYOUT.regular as readonly string[]).concat(COMBAT_LAYOUT.bosses, COMBAT_LAYOUT.advancedChoices, COMBAT_LAYOUT.advancedSwitches, COMBAT_LAYOUT.advancedWide).includes(id)) return 'combat';
    if (tab.groups.some((group) => group.ids.includes(id))) return tab.id;
  }
  return null;
}

/** Options that cannot do anything now are not drawn; options with only an advice are. */
export function isShown(config: RandomizerConfig, id: string): boolean {
  const state = settingState(config, id);
  return state.enabled || state.warning !== undefined;
}

export const visibleOf = (config: RandomizerConfig, ids: readonly string[]): string[] => ids.filter((id) => isShown(config, id));

const DEFAULTS = { ...DEFAULT_GENERATION_SETTINGS, output: { ...DEFAULT_GENERATION_SETTINGS.output, generateSpoilerLog: true } } as unknown as RandomizerConfig;
const same = (left: unknown, right: unknown): boolean => JSON.stringify(left) === JSON.stringify(right);

/** The options among `ids` whose value differs from the recommended configuration (they are listed on a collapsed block so a custom value is never out of sight). */
export function changedAmong(config: RandomizerConfig, ids: readonly string[]): string[] {
  return ids.filter((id) => !same(getByPath(config, settingById(id).path), getByPath(DEFAULTS, settingById(id).path)));
}

export const REASON_TARGET: Partial<Record<ReasonId, string>> = {
  itemsOff: 'items.enabled',
  enemiesOff: 'enemies.enabled',
  regularEnemiesOff: 'enemies.regular',
  bossesOff: 'enemies.bosses',
  fogOff: 'fog.enabled',
  needsWorldItems: 'items.worldItems',
  needsStartingEquipment: 'items.startingEquipment',
  needsKeyPlacement: 'items.keyPlacement',
  racePlusFair: 'items.keyPlacement',
  samplingOnly: 'enemies.algorithm',
  needsCurve: 'enemies.difficultyMode',
  needsRoamingMode: 'enemies.normalReplacement',
  needsBothNormalMode: 'enemies.normalReplacement',
  needsBossDraw: 'enemies.bossReplacement',
  needsBossBothMode: 'enemies.bossReplacement',
  needsNormalEnemiesMode: 'enemies.normalReplacement',
  customPoolActive: 'enemies.customPool',
  dlcWithFog: 'fog.enabled',
  warnKeysNeedWorldItems: 'items.worldItems',
};

export interface Blocker { reason: ReasonId; target: string | null }

/** Why `id` is not drawn: follows the chain of "turn X on first" to the option that is actually in the way (a switch that is itself off or unavailable). Null when `id` is available. */
export function blockerOf(config: RandomizerConfig, id: string): Blocker | null {
  let current = id;
  for (let step = 0; step < 6; step += 1) {
    const state = settingState(config, current);
    if (state.enabled || !state.reason) return null;
    const target = REASON_TARGET[state.reason] ?? null;
    if (!target) return { reason: state.reason, target: null };
    const next = settingState(config, target);
    if (next.enabled || !next.reason) return { reason: state.reason, target };
    current = target;
  }
  return null;
}

/** The unlocking option of a group that is entirely hidden (the first hidden option's blocker). Null when anything of the group is drawn. */
export function groupBlocker(config: RandomizerConfig, ids: readonly string[]): Blocker | null {
  if (ids.length === 0 || visibleOf(config, ids).length > 0) return null;
  for (const id of ids) {
    const blocker = blockerOf(config, id);
    if (blocker) return blocker;
  }
  return null;
}

export const DRAWN_SETTING_IDS = new Set(VISIBLE_SETTINGS.map((setting) => setting.id));
