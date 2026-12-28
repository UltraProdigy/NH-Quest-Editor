// Loads what the pages' recipe tags show from NEI's data, one tag at a time as they come near the view.

import { invalidate } from '../gui/frame.ts';
import { handlerList, itemIndexOf, itemKeyAt, itemName, recipe, recipesFor, slotAmount, slotItems, usagesFor } from '../nei/data.ts';
import { recipeHeight, recipeSlots } from '../nei/handlers.ts';
import type { NeiRecipe } from '../nei/model.ts';
import { neiKey } from './data.ts';
import { findRecipes, isItem, namesHandlers, queryOf, type Found, type ItemRef, type Listed, type Parts, type Query, type Source } from './recipes.ts';
import { sizeOf } from './recipeBox.ts';
import type { GuideNode } from './model.ts';
import type { Recipes } from './layout.ts';

const parts = new WeakMap<NeiRecipe, Parts>();
function partsOf(handler: number, n: number): Parts | null | undefined {
  const h = handlerList()[handler];
  const rec = recipe(handler, n);
  if (!rec) return h.kind === 'quest' ? undefined : null;
  let p = parts.get(rec);
  if (p) return p;
  p = { input: [], result: [], other: [], same: '' };
  const same: unknown[] = [];
  for (const s of recipeSlots(h, rec, 0)) {
    // The furnace's fuel changes with the clock and is no part of the recipe.
    if (s.other && h.kind === 'smelting') continue;
    const items = slotItems(s.slot);
    p[s.other ? 'other' : s.input ? 'input' : 'result'].push(items);
    same.push([s.x, s.y, slotAmount(s.slot), items]);
  }
  p.same = JSON.stringify(same);
  parts.set(rec, p);
  return p;
}

/** NEI's stand-ins for fluids are items; recipes have the fluids themselves, which go by the same name. */
const FLUID_ITEM = 'notenoughitems:neifluiddisplay';
const is = (i: number, ref: ItemRef) => {
  const key = itemKeyAt(i);
  if (ref.id !== FLUID_ITEM || !key.startsWith('fluid:')) return isItem(ref, key, itemName(i));
  const shown = itemIndexOf(neiKey(ref.meta === null ? ref.id : `${ref.id}@${ref.meta}`));
  return shown !== undefined && itemName(shown) === itemName(i);
};
const source: Source = {
  get handlers() {
    return handlerList();
  },
  parts: partsOf, is,
};

interface State { q: Query | null; made?: Listed[]; used?: Listed[]; asking?: boolean; found?: Found }
const states = new Map<string, State>();
const stateOf = (n: GuideNode) => {
  const id = JSON.stringify([n.name, n.attributes, n.ref?.name]);
  let s = states.get(id);
  if (!s) states.set(id, (s = { q: queryOf(n) }));
  return s;
};

/** Looks a tag's recipes up, or goes on with that: true once they are known. Needs the guide's items. */
export function lookUp(n: GuideNode): boolean {
  const s = stateOf(n);
  const { q } = s;
  if (!q || s.found) return true;
  if (s.asking) return false;
  const ask = (what: 'made' | 'used') => {
    s.asking = true;
    void (what === 'made' ? recipesFor : usagesFor)(neiKey(q.key)).then((l) => (s[what] = l), (e) => {
      console.warn('Guide recipes:', e);
      s[what] = [];
    }).then(() => {
      s.asking = false;
      invalidate();
    });
    return false;
  };
  if (!q.usage && !s.made) return ask('made');
  if (q.usage && !s.used) return ask('used');
  const found = findRecipes(q, s.made ?? [], s.used ?? [], source);
  if (!found) return false;
  // An item's usages take many files: only where its recipes weren't enough.
  if (!s.used && namesHandlers(q) && found.shown.length < q.limit && !found.more) return ask('used');
  s.found = found;
  return true;
}

/** What is known of a tag's recipes; null while that has to be looked up. */
export function recipesOf(n: GuideNode): Recipes | null {
  const s = stateOf(n);
  if (!s.q) return { boxes: [], more: false };
  if (!s.found) return null;
  return {
    boxes: s.found.shown.map((r) => {
      const h = handlerList()[r.handler];
      return { ...r, ...sizeOf(h, recipeHeight(h, recipe(r.handler, r.recipe), r.recipe)) };
    }),
    more: s.found.more,
    fallback: s.q.fallback,
  };
}
