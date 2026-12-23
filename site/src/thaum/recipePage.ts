// The recipe pages. For now what they make and a word that the recipe follows.

import { handlerList, itemIndexOf, itemKeyAt, itemName, recipe, slotAmount, slotItems } from '../nei/data.ts';
import { recipeSlots } from '../nei/handlers.ts';
import { itemsReady, neiKey } from '../itemKeys.ts';
import { drawPicture } from './art.ts';
import { drawString } from '../gui/font.ts';
import { BRIGHT, DIM, gap, itemRow, link, text, type Block, type PageEnv } from './leaf.ts';
import { KINDS, type Page, type PageRecipe, type Stack } from './pages.ts';
import { GLYPHS } from './pictures.ts';

export interface Made {
  key: string;
  name: string;
  n: number;
}

const itemOf = (s: Stack | null | undefined): { key: string; n: number } | null => {
  if (!s) return null;
  if (typeof s === 'string') return { key: s, n: 1 };
  if ('item' in s) return { key: s.item, n: s.n ?? 1 };
  return 'any' in s ? itemOf(s.any.find(Boolean)) : null;
};

/** What a recipe makes; null while that loads, undefined when it isn't known. */
export function madeBy(r: PageRecipe): Made | null | undefined {
  if (!itemsReady) return null;
  if (!Array.isArray(r)) {
    const out = itemOf(r.out);
    const key = out && neiKey(out.key);
    const i = key ? itemIndexOf(key) : undefined;
    return i === undefined ? undefined : { key: key!, name: itemName(i), n: out!.n };
  }
  const h = handlerList().findIndex((x) => x.id === r[0]);
  if (h < 0) return undefined;
  const rec = recipe(h, r[1]);
  if (!rec) return null;
  const slot = recipeSlots(handlerList()[h], rec, 0).find((s) => !s.input && !s.other);
  const i = slot && slotItems(slot.slot)[0];
  return i === undefined ? undefined : { key: itemKeyAt(i), name: slot!.name ?? itemName(i), n: slotAmount(slot!.slot) };
}

/** Changes when a page has more to show than when it was laid out. */
export const knownOf = (p: Page | null) => (p?.t === 'enchant' ? '' : (p?.recipes ?? []).map((r) => (madeBy(r) === null ? 0 : 1)).join(''));

/** A recipe page's blocks: 6f draws the recipes here, in place of the line that they follow. */
export function recipePage(page: Page, env: PageEnv): Block[] {
  const after = page.needs ? env.book.byKey.get(page.needs) : undefined;
  const out: Block[] = [text(KINDS[page.t], env, env.accent, true), gap(4)];
  if (after) out.push(link(after, env, 'after'), gap(4));
  if (page.t === 'compound') {
    if (page.size?.length === 3) out.push(text(`${page.size.join(' x ')} blocks`, env, BRIGHT, true), gap(6));
    return [...out, text('The 3D view comes later.', env, DIM, true)];
  }
  if (page.t === 'enchant') {
    for (const r of page.recipes ?? []) {
      if (Array.isArray(r) || !r.name) continue;
      const line = r.name + ((r.maxLevel ?? 1) > 1 ? ` §7up to level ${r.maxLevel}` : '');
      out.push({
        h: 20,
        draw(gfx) {
          drawPicture(gfx, GLYPHS.enchantment, 2, 3, 12, BRIGHT, env.accent);
          drawString(gfx, line, 22, 6, BRIGHT);
        },
      });
    }
    return [...out, gap(6), text('The recipe follows later.', env, DIM)];
  }
  const made = (page.recipes ?? []).map(madeBy).filter((m): m is Made => !!m);
  const one = made.filter((m, i) => made.findIndex((x) => x.key === m.key && x.n === m.n) === i);
  for (const m of one) out.push(itemRow(m.key, m.name, m.n, env), gap(2));
  return [...out, gap(6), text(one.length ? 'The recipe follows later. Until then the item opens NEI.' : 'The recipe follows later.', env, DIM)];
}
