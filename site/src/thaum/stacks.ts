// The stacks of recipes NEI doesn't have, as NEI's slots, so that they cycle and answer the mouse like NEI's own.

import type { Gfx } from '../gui/core.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { splitString } from '../gui/text.ts';
import { neiKey } from '../itemKeys.ts';
import { drawNeiItem, drawStackLabel, itemCount, itemIndexOf, itemKeyAt, itemName, slotAmount, slotItem, slotItems } from '../nei/data.ts';
import type { PlacedSlot } from '../nei/handlers.ts';
import type { NeiHandler, Slot } from '../nei/model.ts';
import { drawPicture } from './art.ts';
import { iconSeen, LIGHT_GROUND, SLOT_GROUND } from './icons.ts';
import { BRIGHT, LINK, type Block, type Hit, type PageEnv } from './leaf.ts';
import type { Ores, Stack } from './pages.ts';
import { GLYPHS, MARKS, ROD, type Picture } from './pictures.ts';

/** A stack to show. */
export interface What {
  slot: Slot;
  /** Shown instead of the item's name. */
  name?: string;
  tip?: string[];
  /** Drawn for one the site has no item for. */
  glyph?: Picture;
}

/** Thaumic Horizons' stand-ins for creatures by meta, and by their tag for what they turn into. */
const CREATURE = /^thaumichorizons:dummy@(\d+)(?:#(\w+))?$/;
const CREATURES: Record<string, string> = { 1: 'Pig', 2: 'Sheep', 3: 'Chicken', 4: 'Cat', 5: 'Wolf', 6: 'Horse', 8: 'Spider', 15: 'Empty Shell' };
const CHANGED: Record<string, string> = {
  b779eafa: 'Endersteed', '42e378d8': 'Nightmare', '68b849a6': 'Zombie Horse', '47c4d59b': 'Skeletal Horse', '85f9dd3f': 'Scholar\'s Chicken', e424245e: 'Golden Chicken',
  '3984770a': 'Ore Boar', c91b4805: 'Taintfeeder', '920b60e7': 'Guardian Panther', '1af9dcb7': 'Familiar', fc42489b: 'Gravekeeper', '768d11c6': 'Seawolf', a7d6b38b: 'Lunar Wolf',
  '2d852ddc': 'Nether Hound', '0eabdb6f': 'Sheeder', '666f52ca': 'Chocolate Cow', '6ebf2ff5': 'Mooshroom', '8679c3c8': 'Chromatic Sheep', '347830d7': 'Self-Shearing Sheep',
  '3d1b2376': 'Self: Silverwood Heart', '6a3d44d3': 'Self: Synthskin', f95cbb52: 'Self: Amphibious Breath', '463ef698': 'Self: Chameleon Skin', '1ee47740': 'Self: Quicksilver Limbs',
  '3f85f9a5': 'Self: Awakened Blood', '27e5e97b': 'Self: Diamondflesh', '54605f34': 'Self: Morphic Fingers', '9269b5bb': 'Self: Spider Climb', '0f1a3593': 'Self: Warped Tumor',
};
/** Wands and staves are one item; what they are made of is only in their tag. */
const WAND = /^thaumcraft:wandcasting@\d+#/;
const PLAIN_WAND = 'thaumcraft:wandcasting@0#e30a7958';

const EXTRA = '§7The book\'s one has data that the site doesn\'t show';

const metaOf = (key: string) => /@(\d+)/.exec(key)?.[1] ?? '0';
let byId: Map<string, number[]> | null = null;
/** Every variant of an item, those with a tag only when there are no others. */
function variants(key: string): number[] {
  if (!byId) {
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

function itemOf(key: string, n: number): What {
  const creature = CREATURE.exec(key);
  const known = creature && (creature[2] ? CHANGED[creature[2]] : creature[1] === '0' ? null : (CREATURES[creature[1]] ?? 'Creature'));
  if (known) return { slot: { i: -1, n }, name: known, glyph: GLYPHS.body };
  if (metaOf(key) === '32767' && !key.includes('#')) {
    const all = variants(key);
    if (all.length) return { slot: { i: all.length === 1 ? all[0] : all, n } };
  }
  const own = neiKey(key);
  const i = itemIndexOf(own);
  const exact = own.toLowerCase() === key;
  if (WAND.test(key) && key !== PLAIN_WAND && !exact) return { slot: { i: -1, n }, name: 'Wand, Scepter or Staff', tip: ['§7Its parts aren\'t in the site\'s data'], glyph: ROD };
  if (i === undefined || metaOf(own) !== metaOf(key)) return { slot: { i: -1, n }, name: 'Unknown item', tip: ['§7Not in the site\'s item list:', `§7${key}`], glyph: MARKS.hidden };
  return { slot: { i, n }, ...(key.includes('#') && !exact ? { tip: [EXTRA] } : {}) };
}

/** What to show for a stack; null for an empty slot. */
export function whatOf(s: Stack | null | undefined, ores: Ores): What | null {
  if (!s) return null;
  if (typeof s === 'string') return itemOf(s, 1);
  if ('item' in s) return itemOf(s.item, s.n ?? 1);
  const list = 'ore' in s ? (ores[s.ore] ?? []).filter((x) => !(x && typeof x === 'object' && 'ore' in x)) : s.any;
  const all = [...new Set(list.flatMap((x) => slotItems(whatOf(x, ores)?.slot)))].filter((i) => i >= 0);
  const n = s.n ?? 1;
  if (all.length) return { slot: { i: all.length === 1 ? all[0] : all, n } };
  return { slot: { i: -1, n }, name: 'ore' in s ? s.ore : 'Unknown item', tip: ['§7The site has no item for this'], glyph: MARKS.hidden };
}

/** The tab a stack's tooltip is told it is in: one without GregTech's chances. */
const NO_TAB = { kind: 'generic', badges: false } as NeiHandler;

export function hitOf(w: What): Hit {
  const item = slotItem(w.slot, performance.now());
  const ps: PlacedSlot = { x: 0, y: 0, slot: w.slot, input: true, ...(w.glyph ? { hidden: true } : {}), ...(w.name ? { name: w.name } : {}), ...(w.tip ? { tip: w.tip } : {}) };
  return { stack: { ps, item, h: NO_TAB }, ...(item >= 0 ? { item: itemKeyAt(item) } : {}) };
}

export function drawWhat(gfx: Gfx, w: What, x: number, y: number, over = false, amount = true) {
  const n = slotAmount(w.slot), label = amount && n > 1 ? String(n) : '';
  if (w.glyph) {
    drawPicture(gfx, w.glyph, x + 2, y + 2, 12, BRIGHT, 0xffb9a3ff);
    if (label) drawStackLabel(gfx, label, x, y);
  } else {
    const i = slotItem(w.slot, gfx.now);
    if (i >= 0 && iconSeen(itemKeyAt(i), SLOT_GROUND) === 'light') gfx.fill(x, y, 16, 16, LIGHT_GROUND);
    drawNeiItem(gfx, i, x, y, label);
  }
  if (over) gfx.fill(x, y, 16, 16, 0x60ffffff);
}

/** The names a stack goes by, one at a time. */
function namesOf(w: What, width: number, most: number) {
  const n = slotAmount(w.slot);
  const items = w.name ? [-1] : slotItems(w.slot).slice(0, 60);
  const lines = new Map(items.map((i) => [i, splitString((w.name ?? itemName(i)) + (n > 1 ? ` §7x${n}` : ''), width, true).slice(0, most)]));
  const first = [...lines.values()][0] ?? [];
  return { rows: Math.max(1, ...[...lines.values()].map((l) => l.length)), now: (item: number) => lines.get(w.name ? -1 : item) ?? first };
}

/** A stack's name over the page's middle; a click does what the stack does. */
export function titleOf(w: What, env: PageEnv): Block {
  const names = namesOf(w, env.width, 3);
  const h = names.rows * 10 + 4;
  const wide = (l: string[]) => Math.max(0, ...l.map((s) => stringWidth(s)));
  const on = (mx: number, my: number, l: string[]) => my >= 0 && my < h - 2 && Math.abs(mx - env.width / 2) <= wide(l) / 2 + 2;
  return {
    h,
    draw(gfx, mx, my) {
      const l = names.now(slotItem(w.slot, gfx.now));
      const over = !w.glyph && on(mx, my, l);
      l.forEach((s, i) => drawString(gfx, s, Math.floor((env.width - stringWidth(s)) / 2), i * 10, over ? LINK : BRIGHT));
    },
    at: (mx, my) => (on(mx, my, names.now(slotItem(w.slot, performance.now()))) ? hitOf(w) : null),
  };
}

/** A stack with its name beside it. */
export function stackRow(w: What, env: PageEnv): Block {
  const names = namesOf(w, env.width - 22, 3);
  const h = Math.max(20, names.rows * 10 + 2), top = Math.floor((h - 16) / 2);
  return {
    h,
    draw(gfx, mx, my) {
      const l = names.now(slotItem(w.slot, gfx.now));
      drawWhat(gfx, w, 0, top, mx >= 0 && mx < 16 && my >= top && my < top + 16, false);
      l.forEach((s, i) => drawString(gfx, s, 22, Math.floor((h - l.length * 10) / 2) + 1 + i * 10, BRIGHT));
    },
    at: (mx, my) => (mx >= 0 && mx < env.width && my >= 0 && my < h ? hitOf(w) : null),
  };
}
