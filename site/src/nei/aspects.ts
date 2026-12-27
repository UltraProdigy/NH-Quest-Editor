// What NEI knows of a Thaumcraft aspect: the Aspect Combination recipes that make it and use it, and
// the objects that hold it (Items Containing Aspect) with how much. For NEI's tabs and the books.

import { handlerList, itemCount, itemKeyAt, itemName, englishName, loadNei, loadRecipe, recipesFor, usagesFor, slotItems, slotAmount, type HandlerRecipes } from './data.ts';

export const ASPECT_COMBINATION = 'thaumcraft.aspects';
export const ASPECT_ITEMS = 'thaumcraft.items_containing_aspect';
const ASPECT_PREFIX = 'aspectrecipeindex:aspect@0#';

/** The NEI item key of an aspect by its tag ("aer"), found by its English name (Thaumcraft's is the tag capitalised). */
export async function aspectKeyOf(tag: string): Promise<string | null> {
  if (!(await loadNei())) return null;
  const want = tag.toLowerCase();
  for (let i = 0; i < itemCount(); i++) {
    const k = itemKeyAt(i);
    if (k.startsWith(ASPECT_PREFIX) && (englishName(i) ?? itemName(i)).replace(/§./g, '').toLowerCase() === want) return k;
  }
  return null;
}

export interface AspectInfo {
  /** Aspect Combination recipes (handler index, recipe numbers) that make the aspect, and that use it. */
  madeBy: HandlerRecipes | null;
  usedIn: HandlerRecipes | null;
  /** The objects holding it, most first: item index and amount. */
  sources: { item: number; n: number }[];
}

const of = (list: HandlerRecipes[], id: string) => list.find((e) => handlerList()[e.handler]?.id === id) ?? null;

/** Everything NEI shows for an aspect's item key (aspectKeyOf). */
export async function aspectInfo(key: string): Promise<AspectInfo> {
  const [made, used] = await Promise.all([recipesFor(key), usagesFor(key)]);
  const items = of(made, ASPECT_ITEMS);
  const sources: AspectInfo['sources'] = [];
  for (const r of items?.recipes ?? []) {
    const rec = await loadRecipe(items!.handler, r);
    for (const p of rec?.ps ?? []) {
      const item = slotItems(p.s)[0];
      if (p.r === 2 && item !== undefined && item >= 0) sources.push({ item, n: slotAmount(p.s) });
    }
  }
  return { madeBy: of(made, ASPECT_COMBINATION), usedIn: of(used, ASPECT_COMBINATION), sources };
}
