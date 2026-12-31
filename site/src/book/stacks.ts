// The stacks of recipes NEI doesn't have, as NEI's slots, so that they cycle and answer the mouse like NEI's own.

import type { Gfx } from '../gui/core.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { splitString } from '../gui/text.ts';
import { neiKey } from '../itemKeys.ts';
import { drawNeiItem, drawStackLabel, itemCount, itemIndexOf, itemKeyAt, itemName, slotAmount, slotItem, slotItems } from '../nei/data.ts';
import type { PlacedSlot } from '../nei/handlers.ts';
import type { NeiHandler, Slot } from '../nei/model.ts';
import { drawPicture } from './draw.ts';
import { iconSeen, LIGHT_GROUND, SLOT_GROUND } from './icons.ts';
import { DARK, type Ink } from './ink.ts';
import { inkOf, type Block, type Hit, type Room } from './leaf.ts';
import { UNKNOWN, type Picture } from './pictures.ts';

/** A stack: an item's key, or that with an amount, an ore name, or several to pick from. */
export type Stack = string | { item: string; n?: number } | { ore: string; n?: number } | { any: (Stack | null)[]; n?: number };
/** The items of the ore names that a page's stacks use. */
export type Ores = Record<string, (Stack | null)[]>;

/** A stack to show. */
export interface What {
  slot: Slot;
  /** Shown instead of the item's name. */
  name?: string;
  tip?: string[];
  /** Drawn for one the site has no item for. */
  glyph?: Picture;
}

/** What a book shows for an item in a way of its own. `exact`: the site has the item with just this tag. */
export type Special = (key: string, exact: boolean) => Omit<What, 'slot'> | null;

const EXTRA = '§7The book\'s one has data that the site doesn\'t show';

const metaOf = (key: string) => /@(\d+)/.exec(key)?.[1] ?? '0';
let byId: Map<string, number[]> | null = null;
/** Every variant of an item, those with a tag only when there are no others. */
function variants(key: string): number[] {
  // Not kept from before the items have loaded.
  if (!byId?.size) {
    byId = new Map();
    for (let i = 0; i < itemCount(); i++) {
      const id = itemKeyAt(i).toLowerCase().replace(/@.*$/, '');
      const list = byId.get(id);
      if (list) list.push(i);
      else byId.set(id, [i]);
    }
  }
  const all = byId.get(key.replace(/@.*$/, '')) ?? [];
  const plain = all.filter((i) => !itemKeyAt(i).includes('#'));
  return plain.length ? plain : all;
}

function itemOf(key: string, n: number, special?: Special): What {
  const own = neiKey(key);
  const exact = own.toLowerCase() === key;
  const known = special?.(key, exact);
  if (known) return { slot: { i: -1, n }, ...known };
  if (metaOf(key) === '32767' && !key.includes('#')) {
    const all = variants(key);
    if (all.length) return { slot: { i: all.length === 1 ? all[0] : all, n } };
  }
  const i = itemIndexOf(own);
  if (i === undefined || metaOf(own) !== metaOf(key)) return { slot: { i: -1, n }, name: 'Unknown item', tip: ['§7Not in the site\'s item list:', `§7${key}`], glyph: UNKNOWN };
  return { slot: { i, n }, ...(key.includes('#') && !exact ? { tip: [EXTRA] } : {}) };
}

/** What to show for a stack; null for an empty slot. */
export function whatOf(s: Stack | null | undefined, ores: Ores, special?: Special): What | null {
  if (!s) return null;
  if (typeof s === 'string') return itemOf(s, 1, special);
  if ('item' in s) return itemOf(s.item, s.n ?? 1, special);
  const list = 'ore' in s ? (ores[s.ore] ?? []).filter((x) => !(x && typeof x === 'object' && 'ore' in x)) : s.any;
  const all = [...new Set(list.flatMap((x) => slotItems(whatOf(x, ores, special)?.slot)))].filter((i) => i >= 0);
  const n = s.n ?? 1;
  if (all.length) return { slot: { i: all.length === 1 ? all[0] : all, n } };
  return { slot: { i: -1, n }, name: 'ore' in s ? s.ore : 'Unknown item', tip: ['§7The site has no item for this'], glyph: UNKNOWN };
}

/** Every item that stacks can show. */
export const itemsOf = (list: (What | null | undefined)[]): number[] => [...new Set(list.flatMap((w) => slotItems(w?.slot)))].filter((i) => i >= 0);

/** The tab a stack's tooltip is told it is in: one without GregTech's chances. */
const NO_TAB = { kind: 'generic', badges: false } as NeiHandler;

export function hitOf(w: What): Hit {
  const item = slotItem(w.slot, performance.now());
  const ps: PlacedSlot = { x: 0, y: 0, slot: w.slot, input: true, ...(w.glyph ? { hidden: true } : {}), ...(w.name ? { name: w.name } : {}), ...(w.tip ? { tip: w.tip } : {}) };
  return { stack: { ps, item, h: NO_TAB }, ...(item >= 0 ? { item: itemKeyAt(item) } : {}) };
}

export function drawWhat(gfx: Gfx, w: What, x: number, y: number, over = false, amount = true, ink = DARK) {
  const n = slotAmount(w.slot), label = amount && n > 1 ? String(n) : '';
  if (w.glyph) {
    drawPicture(gfx, w.glyph, x + 2, y + 2, 12, ink.text, ink.over ? ink.dim : 0xffb9a3ff);
    if (label) drawStackLabel(gfx, label, x, y);
  } else {
    const i = slotItem(w.slot, gfx.now);
    if (i >= 0 && !ink.over && iconSeen(itemKeyAt(i), SLOT_GROUND) === 'light') gfx.fill(x, y, 16, 16, LIGHT_GROUND);
    if (i >= 0) ink.hand?.under?.(gfx, itemKeyAt(i), x, y);
    drawNeiItem(gfx, i, x, y, label);
  }
  if (over) gfx.fill(x, y, 16, 16, ink.over ?? 0x60ffffff);
}

/** The names a stack goes by, one at a time. */
export function namesOf(w: What, width: number, most: number, words: Ink['words'] = (s) => s) {
  const n = slotAmount(w.slot);
  const items = w.name ? [-1] : slotItems(w.slot).slice(0, 60);
  const lines = new Map(items.map((i) => [i, splitString(words((w.name ?? itemName(i)) + (n > 1 ? ` §7x${n}` : '')), width, true).slice(0, most)]));
  const first = [...lines.values()][0] ?? [];
  return { rows: Math.max(1, ...[...lines.values()].map((l) => l.length)), now: (item: number) => lines.get(w.name ? -1 : item) ?? first };
}

/** A stack's name over the page's middle; a click does what the stack does. */
export function titleOf(w: What, env: Room): Block {
  const ink = inkOf(env), names = namesOf(w, env.width, 3, ink.words);
  const h = names.rows * 10 + 4;
  const wide = (l: string[]) => Math.max(0, ...l.map((s) => stringWidth(s)));
  const on = (mx: number, my: number, l: string[]) => my >= 0 && my < h - 2 && Math.abs(mx - env.width / 2) <= wide(l) / 2 + 2;
  return {
    h,
    draw(gfx, mx, my) {
      const l = names.now(slotItem(w.slot, gfx.now));
      const over = !w.glyph && on(mx, my, l);
      l.forEach((s, i) => drawString(gfx, s, Math.floor((env.width - stringWidth(s)) / 2), i * 10, over ? ink.link : ink.text));
    },
    at: (mx, my) => (on(mx, my, names.now(slotItem(w.slot, performance.now()))) ? hitOf(w) : null),
  };
}

/** A stack with its name beside it. */
export function stackRow(w: What, env: Room): Block {
  const ink = inkOf(env), names = namesOf(w, env.width - 22, 3, ink.words);
  const h = Math.max(20, names.rows * 10 + 2), top = Math.floor((h - 16) / 2);
  return {
    h,
    draw(gfx, mx, my) {
      const l = names.now(slotItem(w.slot, gfx.now));
      drawWhat(gfx, w, 0, top, mx >= 0 && mx < 16 && my >= top && my < top + 16, false, ink);
      l.forEach((s, i) => drawString(gfx, s, 22, Math.floor((h - l.length * 10) / 2) + 1 + i * 10, ink.text));
    },
    at: (mx, my) => (mx >= 0 && mx < env.width && my >= 0 && my < h ? hitOf(w) : null),
  };
}
