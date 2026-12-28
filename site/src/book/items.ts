// Items on a page under the mouse: NEI's tooltip and NEI's keys.

import type { Tooltip } from '../gui/core.ts';
import { itemLookup } from '../gui/widgets.ts';
import { stackTip } from '../guide/recipeBox.ts';
import { itemIndexOf, itemTooltipLines } from '../nei/data.ts';
import { LINESPACE } from '../nei/draw.ts';
import type { Hit } from './leaf.ts';
import { itemsReady } from '../itemKeys.ts';
import { notHere } from '../version.ts';

/** What the box over a hit says, whether it is NEI's, and the item NEI's keys act on meanwhile. `hint`: lines under an item's name. */
export function hitTip(hit: Hit, hint: (item: string) => string[] = () => []): { tip: Tooltip; nei: boolean; item: string | null } {
  if (hit.stack) return { tip: stackTip(hit.stack, hit.item ? hint(hit.item) : []), nei: true, item: hit.item ?? null };
  const i = hit.item === undefined ? undefined : itemIndexOf(hit.item);
  if (i === undefined) {
    const gone = hit.item && itemsReady ? notHere() : [];
    return { tip: gone.length ? [...(hit.tip ?? []), ...gone] : hit.tip ?? null, nei: false, item: null };
  }
  const lines = itemTooltipLines(i);
  lines.splice(1, 0, ...hint(hit.item!));
  lines[0] += LINESPACE;
  return { tip: lines, nei: true, item: hit.item! };
}

/** A click on a hit; false when it does nothing. */
export function useHit(hit: Hit, b: number): boolean {
  if (hit.item) itemLookup.open(hit.item, b === 1 ? 'usage' : 'recipe');
  else if (hit.press && b === 0) hit.press();
  else return false;
  return true;
}

/** NEI's keys for an item, but for G, whose way depends on the book. */
export function itemKey(item: string, e: KeyboardEvent): boolean {
  const k = e.key.toLowerCase();
  if (k === 'r' || k === 'u') itemLookup.open(item, k === 'r' ? 'recipe' : 'usage');
  else if (k === 'a') itemLookup.bookmark(item, e.shiftKey);
  else return false;
  return true;
}
