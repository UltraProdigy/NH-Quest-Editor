// A recipe as the book's pages show it, read from NEI's data or the book's own. Only its stacks and numbers: the game's
// pictures in NEI's data stay out of the book.

import { itemKeyAt, slotAmount, slotItems } from '../nei/data.ts';
import { recipeSlots, type PlacedSlot } from '../nei/handlers.ts';
import type { NeiHandler, NeiRecipe } from '../nei/model.ts';
import type { Ores, Stack, What } from '../book/stacks.ts';
import { aspectTag } from './neiRecipes.ts';
import type { RawRecipe } from './pages.ts';
import { whatOf } from './stacks.ts';

export interface Made {
  kind: string;
  out: What | null;
  /** A grid's places row by row, or what goes in without an order; an infusion's stand around `middle`. */
  list: (What | null)[];
  /** A grid's columns. */
  cols?: number;
  middle?: What | null;
  aspects: Record<string, number>;
  instability?: number;
}

const GRIDS = /^(arcane|crafting)$/;

export function fromBook(kind: string, r: RawRecipe, ores: Ores): Made {
  const what = (s: Stack | null | undefined) => whatOf(s, ores);
  const made = { kind, out: what(r.out), aspects: r.aspects ?? {}, ...(r.instability === undefined ? {} : { instability: r.instability }) };
  if (kind === 'infusion' || kind === 'enchant') {
    return { ...made, list: (r.components ?? []).map(what).filter(Boolean), middle: Array.isArray(r.in) ? what(r.in[0]) : what(r.in) };
  }
  const list = (kind === 'crucible' ? [r.catalyst] : [r.in].flat()).map(what);
  if (!r.size) return { ...made, list: list.filter(Boolean) };
  const [cols = 1, rows = 1] = r.size;
  return { ...made, list: list.slice(0, cols * rows), cols: Math.max(1, cols) };
}

/** Where NEI's infusion tab puts the item in the middle. */
const MIDDLE = [75, 63];

export function fromNei(kind: string, h: NeiHandler, rec: NeiRecipe): Made {
  const what = (s: PlacedSlot): What => ({ slot: s.slot, ...(s.name ? { name: s.name } : {}), ...(s.tip ? { tip: s.tip } : {}) });
  const aspects: Record<string, number> = {}, into: PlacedSlot[] = [];
  let out: What | null = null;
  for (const s of recipeSlots(h, rec, 0)) {
    const items = slotItems(s.slot);
    const tag = items.length === 1 ? aspectTag(itemKeyAt(items[0])) : undefined;
    if (tag !== undefined) aspects[tag] = (aspects[tag] ?? 0) + slotAmount(s.slot);
    else if (s.other || !items.some((i) => i >= 0)) continue;
    else if (s.input) into.push(s);
    else out ??= what(s);
  }
  const calm = rec.tx?.map(([t]) => /^Instability: (\d+)$/.exec(t)?.[1]).find(Boolean);
  const made = { kind, out, aspects, ...(calm ? { instability: Number(calm) } : {}) };
  if (kind === 'infusion') {
    const middle = into.find((s) => s.x === MIDDLE[0] && s.y === MIDDLE[1]);
    return { ...made, list: into.filter((s) => s !== middle).map(what), middle: middle ? what(middle) : null };
  }
  if (!GRIDS.test(kind) || h.kind === 'shapeless' || /shapeless/i.test(`${h.id} ${h.name}`) || !into.length) return { ...made, list: into.map(what) };
  // Thaumcraft's tabs have their grid's places further apart.
  const [w, t] = h.id.startsWith('thaumcraft.') ? [28, 27] : [18, 18];
  const x0 = Math.min(...into.map((s) => s.x)), y0 = Math.min(...into.map((s) => s.y));
  const at = into.map((s) => [Math.round((s.x - x0) / w), Math.round((s.y - y0) / t)]);
  const cols = Math.max(...at.map(([x]) => x)) + 1, rows = Math.max(...at.map(([, y]) => y)) + 1;
  const list: (What | null)[] = new Array(cols * rows).fill(null);
  into.forEach((s, i) => (list[at[i][1] * cols + at[i][0]] = what(s)));
  return { ...made, list, cols };
}

/** Whether an infusion gives back the item in its middle, changed. */
export function changes({ kind, middle, out }: Made): boolean {
  if (kind !== 'infusion' || !middle || !out || out.glyph) return false;
  const from = slotItems(middle.slot), to = slotItems(out.slot);
  return to.length > 0 && to.every((i) => i >= 0 && from.includes(i));
}

/** Every item the recipes can show. */
export const itemsIn = (list: Made[]): number[] =>
  [...new Set(list.flatMap((m) => [m.out, m.middle, ...m.list]).flatMap((w) => slotItems(w?.slot)))].filter((i) => i >= 0);
