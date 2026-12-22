// Loads the guide (data/latest/books/guide/): its index when the tab opens, pages as they are read.

import { dataUrl, fetchJson } from '../gui/assets.ts';
import { itemCount, itemIndexOf, itemKeyAt, itemName, loadNei } from '../nei/data.ts';
import { navTree, type GuideIndex, type GuideLink, type GuidePage, type NavTree } from './model.ts';
import { ItemPages, questPages, targetOf } from './lookup.ts';

export { titleOf } from './model.ts';
export const guideUrl = (path: string) => dataUrl(`books/guide/${path}`);

export interface Guide extends NavTree {
  index: GuideIndex;
  items: ItemPages;
  quests: Map<string, GuideLink[]>;
}
/** The guide once it has loaded. */
export let guide: Guide | null = null;
let loading: Promise<Guide> | null = null;

const readIndex = async (init?: RequestInit): Promise<Guide> => {
  const index = await fetchJson<GuideIndex>(guideUrl('index.json'), init);
  return (guide = { index, ...navTree(index), items: new ItemPages(index.pages), quests: questPages(index.pages) });
};

export function loadGuide(): Promise<Guide> {
  loading ??= readIndex().catch((e) => {
    loading = null;
    throw e;
  });
  return loading;
}

let renewing: Promise<Guide> | null = null;
/** The guide after `old`, whose files are gone: the site was updated since its index was read. */
function newer(old: Guide): Promise<Guide> {
  if (guide && guide !== old) return Promise.resolve(guide);
  renewing ??= readIndex({ cache: 'reload' }).finally(() => (renewing = null));
  return renewing;
}

/** The page about an item, or the list of them when there are several. */
export const itemPage = (g: Guide, key: string) => targetOf(g.items.find(key), 'item', key);
export const questPage = (g: Guide, id: string) => targetOf(g.quests.get(id) ?? [], 'quest', id);

const chunks = new Map<string, Promise<Record<string, GuidePage>>>();
const chunkOf = (g: Guide, id: string): string | undefined => g.index.chunks[g.byId.get(id)?.chunk ?? -1];

function loadChunk(name: string): Promise<Record<string, GuidePage>> {
  let c = chunks.get(name);
  if (!c) {
    c = fetchJson<{ pages: Record<string, GuidePage> }>(guideUrl(name)).then((j) => j.pages);
    chunks.set(name, c);
    c.catch(() => chunks.delete(name));
  }
  return c;
}

/** A page of the index, with the pages stored beside it; one that failed to load is asked for again next time. */
export async function loadPage(g: Guide, id: string): Promise<GuidePage | null> {
  const name = chunkOf(g, id);
  if (!name) return null;
  try {
    return (await loadChunk(name))[id] ?? null;
  } catch (e) {
    if ((e as { status?: number }).status !== 404) throw e;
    const now = chunkOf(await newer(g), id);
    if (now === name) throw e;
    return now ? ((await loadChunk(now))[id] ?? null) : null;
  }
}

// ---------------------------------------------------------------- items

// The guide's item keys are lower case and leave out a meta of 0; NEI's are as registered.
let keys: Map<string, string> | null = null;
/** Whether NEI's item table was asked for and has answered (with or without data). */
export let itemsReady = false;

export async function loadGuideItems() {
  await loadNei();
  if (keys) return;
  keys = new Map();
  for (let i = 0; i < itemCount(); i++) {
    const key = itemKeyAt(i);
    const low = key.toLowerCase();
    const plain = low.replace(/#.*$/, '');
    keys.set(low, key);
    if (!keys.has(plain)) keys.set(plain, key);
    // Without its meta: whichever the item has first.
    const id = plain.replace(/@\d+$/, '');
    if (!keys.has(id)) keys.set(id, key);
  }
  itemsReady = true;
}

/** NEI's key for one of the guide's. */
export function neiKey(key: string): string {
  const low = key.toLowerCase();
  const plain = low.replace(/#.*$/, '');
  const at = plain.includes('@') ? plain : `${plain}@0`;
  return keys?.get(low) ?? keys?.get(at) ?? keys?.get(plain) ?? keys?.get(plain.replace(/@\d+$/, '')) ?? key;
}

export function neiName(key: string): string | undefined {
  const i = itemIndexOf(neiKey(key));
  return i === undefined ? undefined : itemName(i);
}
