import type { BannerId, TabId } from './layout';

/**
 * The interface art. Every picture is a named SLOT under `apps/desktop/assets/` (`assets/ui/ASSETS.md` lists them): the slot is resolved by file name and the first extension that
 * exists wins (png, webp, jpg), so an asset is replaced by dropping a new file in under the same name; nothing in the code changes.
 * The art is decoration without any text: every label of the application is real HTML text.
 * Provenance: apps/desktop/assets/branding/PROVENANCE.md (AI-generated project assets, OpenAI / ChatGPT, made for this project at the owner's request).
 */
// Only the art slots are bundled: not the whole assets folder (the application icon source in assets/branding is a build input of the icon, not a picture of the interface).
const FILES = import.meta.glob(['../../assets/ui/**/*.{png,webp,jpg,jpeg}', '../../assets/branding/brand-*.{png,webp,jpg,jpeg}'], { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const EXTENSIONS = ['png', 'webp', 'jpg', 'jpeg'];

export function slotUrl(slot: string): string {
  for (const extension of EXTENSIONS) {
    const found = FILES[`../../assets/${slot}.${extension}`];
    if (found) return found;
  }
  return '';
}

/** Header artwork of a category (the illustration on the left) and its atmospheric backdrop (the ruins on the right). `progress` is the banner of the Progress group of the keys tab. */
export const BANNER_ART: Record<BannerId, { artwork: string; backdrop: string }> = {
  items: { artwork: slotUrl('ui/category-headers/items-artwork'), backdrop: slotUrl('ui/category-headers/items-backdrop') },
  combat: { artwork: slotUrl('ui/category-headers/combat-artwork'), backdrop: slotUrl('ui/category-headers/combat-backdrop') },
  transitions: { artwork: slotUrl('ui/category-headers/transitions-artwork'), backdrop: slotUrl('ui/category-headers/transitions-backdrop') },
  world: { artwork: slotUrl('ui/category-headers/world-artwork'), backdrop: slotUrl('ui/category-headers/world-backdrop') },
  keys: { artwork: slotUrl('ui/category-headers/keys-artwork'), backdrop: slotUrl('ui/category-headers/keys-backdrop') },
  progress: { artwork: slotUrl('ui/category-headers/progress-artwork'), backdrop: slotUrl('ui/category-headers/progress-backdrop') },
  extras: { artwork: slotUrl('ui/category-headers/extras-artwork'), backdrop: slotUrl('ui/category-headers/extras-backdrop') },
};

/** Where each picture is anchored when the header is narrower than the art (CSS `background-position`; the default is the centre / the right edge). */
export const BANNER_FOCUS: Partial<Record<BannerId, { artwork?: string; backdrop?: string }>> = {};

export const TAB_ART: Record<TabId, string> = {
  items: slotUrl('ui/tab-icons/items'), combat: slotUrl('ui/tab-icons/combat'), transitions: slotUrl('ui/tab-icons/transitions'),
  world: slotUrl('ui/tab-icons/world'), keys: slotUrl('ui/tab-icons/keys'), extras: slotUrl('ui/tab-icons/extras'),
};

export const DECOR = {
  headerRuinsMoon: slotUrl('ui/decor/header-ruins-moon'),
  soulFlowers: slotUrl('ui/decor/soul-flowers'),
  summaryRuins: slotUrl('ui/decor/summary-ruins'),
  brandBonfireSword: slotUrl('branding/brand-bonfire-sword'),
};

/** Every slot the interface uses (the manifest `assets/ui/ASSETS.md` and a test keep this list and the files in step). */
export const ART_SLOTS: string[] = [
  ...(['items', 'combat', 'transitions', 'world', 'keys', 'progress', 'extras'] as const).flatMap((id) => [`ui/category-headers/${id}-artwork`, `ui/category-headers/${id}-backdrop`]),
  ...(['items', 'combat', 'transitions', 'world', 'keys', 'extras'] as const).map((id) => `ui/tab-icons/${id}`),
  'ui/decor/header-ruins-moon', 'ui/decor/soul-flowers', 'ui/decor/summary-ruins', 'branding/brand-bonfire-sword',
];
