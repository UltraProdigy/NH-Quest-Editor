// Draws the Lexica Botania's frame, categories and entries' icons.

import type { Gfx } from '../gui/core.ts';
import { itemsReady, neiName } from '../itemKeys.ts';
import { drawAsNei, drawEntryItem, drawPicture, hsl, mix } from '../book/draw.ts';
import { standIn, type Entry } from './model.ts';
import type { Box } from './layout.ts';
import { categoryHue, categoryPicture, CORNER, LEAF, MARKS, SIGN } from './pictures.ts';

const WHITE = 0xffe6e6ea;
const DARK = 0xff0b100d, EDGE = 0xff33443a, BAR = 0xff1f2a24, GROUND = 0xff141b17;
/** The page's ground, a little lighter than the lists'. */
const PLATE = 0xff1b241f;

/** A category's colour; null: the front's. */
export const accentOf = (key: string | null) => hsl(categoryHue(key), 0.45, 0.66);
export const KIND_COLOR = { elven: 0xff9be08a, relic: 0xffffb35c };

export const drawCategory = (gfx: Gfx, key: string | null, x: number, y: number, size: number) => drawPicture(gfx, key === null ? SIGN : categoryPicture(key), x, y, size, WHITE, accentOf(key));

/** The frame with its bar, and a leaf in each corner. */
export function drawFrame(gfx: Gfx, { x, y, w, h }: Box, head: number, key: string | null) {
  const accent = accentOf(key);
  gfx.fill(x, y, w, h, DARK);
  gfx.fill(x + 1, y + 1, w - 2, h - 2, EDGE);
  gfx.fill(x + 2, y + 2, w - 4, h - 4, BAR);
  gfx.fill(x + 3, y + head - 1, w - 6, 1, mix(accent, BAR, 0.4));
  gfx.fill(x + 3, y + head, w - 6, h - head - 3, DARK);
  const leaf = mix(accent, 0xff2f8f4a, 0.6);
  CORNER.forEach((row, j) => [...row].forEach((c, i) => {
    if (c === '.') return;
    for (const cx of [x + i, x + w - 1 - i]) for (const cy of [y + j, y + h - 1 - j]) gfx.fill(cx, cy, 1, 1, c === 'a' ? leaf : DARK);
  }));
}

export const drawGround = (gfx: Gfx, { x, y, w, h }: Box) => gfx.fill(x, y, w, h, GROUND);
export const drawPlate = (gfx: Gfx, { x, y, w, h }: Box) => gfx.fill(x, y, w, h, PLATE);
export const drawBar = (gfx: Gfx, { x, y, w, h }: Box) => gfx.fill(x, y, w, h, BAR);

const stands = new Map<Entry, string | null>();
/** The item that stands for an entry: its icon, or one that leads to it, once the items' names are there. */
export function iconOf(e: Entry): string | null {
  if (e.icon || !itemsReady) return e.icon ?? null;
  if (!stands.has(e)) stands.set(e, standIn(e, neiName));
  return stands.get(e)!;
}

/** An entry's item, or a leaf in its category's colour. */
export function drawEntry(gfx: Gfx, e: Entry, category: string, x: number, y: number, size: number) {
  if (!itemsReady) return;
  const icon = iconOf(e);
  if (icon && drawEntryItem(gfx, icon, e.plain, x, y, size, { ground: GROUND, draw: drawAsNei })) return;
  drawPicture(gfx, LEAF, x + size / 8, y + size / 8, size * 0.75, WHITE, accentOf(category));
}

export const drawMark = (gfx: Gfx, kind: keyof typeof MARKS, x: number, y: number) => drawPicture(gfx, MARKS[kind], x, y, 7, KIND_COLOR[kind]);
