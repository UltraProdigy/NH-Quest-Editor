// What both books draw: our own pictures, item icons, arrows and the close button.

import type { Gfx } from '../gui/core.ts';
import { drawItemKey } from '../gui/items.ts';
import { drawNeiItem, itemIndexOf } from '../nei/data.ts';
import { iconKey, iconSeen, LIGHT_GROUND, TILE_GROUND, type DrawItem } from './icons.ts';
import type { Picture } from './pictures.ts';

/** 0xffRRGGBB of a hue (degrees), saturation and lightness (0..1). */
export function hsl(h: number, s: number, l: number): number {
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return (0xff000000 | (f(0) << 16) | (f(8) << 8) | f(4)) >>> 0;
}

export const mix = (a: number, b: number, k: number) => {
  const c = (s: number) => Math.round(((a >>> s) & 255) * (1 - k) + ((b >>> s) & 255) * k);
  return (0xff000000 | (c(16) << 16) | (c(8) << 8) | c(0)) >>> 0;
};

/** Draws a picture of this site's own; each run of one colour is one rectangle. */
export function drawPicture(gfx: Gfx, p: Picture, x: number, y: number, size: number, main: number, second = main) {
  const px = size / p.length;
  p.forEach((row, j) => {
    for (let i = 0; i < row.length; ) {
      let n = 1;
      while (row[i + n] === row[i]) n++;
      if (row[i] !== '.') gfx.fill(x + i * px, y + j * px, n * px, px, row[i] === 'a' ? second : main);
      i += n;
    }
  });
}

/** An item with the inventory's light at any size; BetterQuesting's changes with the scale an item is drawn at. */
export function drawItem(gfx: Gfx, key: string, x: number, y: number, size: number, text = '') {
  const base = gfx.base;
  gfx.base = (gfx.s * size) / 16;
  drawItemKey(gfx, key, x, y, size, text);
  gfx.base = base;
}

/** An item as NEI draws it, which has icons for more of the items that differ only by their tag. */
export function drawAsNei(gfx: Gfx, key: string, x: number, y: number, size: number) {
  const i = itemIndexOf(key);
  if (i === undefined) return drawItem(gfx, key, x, y, size);
  const { base } = gfx;
  gfx.push();
  gfx.translate(x, y);
  gfx.scale(size / 16);
  gfx.base = gfx.s;
  drawNeiItem(gfx, i, 0, 0);
  gfx.base = base;
  gfx.pop();
}

/** An entry's item, on a light tile where it would hardly be seen on the ground; false when the site has no icon to show for it. */
export function drawEntryItem(
  gfx: Gfx, icon: string, name: string, x: number, y: number, size: number,
  { lightTile = () => gfx.fill(x, y, size, size, LIGHT_GROUND), ground = TILE_GROUND, draw = drawItem as DrawItem } = {},
): boolean {
  const key = iconKey(icon, name);
  const seen = key ? iconSeen(key, ground, draw) : 'empty';
  if (!key || seen === 'empty') return false;
  if (seen === 'light') lightTile();
  draw(gfx, key, x, y, size);
  return true;
}

/** A button with an arrow: left or right. */
export function drawArrow(gfx: Gfx, x: number, y: number, w: number, h: number, right: boolean, over: boolean) {
  gfx.fill(x, y, w, h, 0xff0b0c10);
  gfx.fill(x + 1, y + 1, w - 2, h - 2, over ? 0xff454a58 : 0xff2b2f39);
  const cx = Math.floor(x + w / 2) - 2, cy = Math.floor(y + h / 2);
  for (let i = 0; i < 4; i++) gfx.fill(cx + (right ? 3 - i : i), cy - i, 1, i * 2 + 1, 0xffe6e6ea);
}

/** A button with a cross. */
export function drawClose(gfx: Gfx, x: number, y: number, w: number, h: number, over: boolean) {
  gfx.fill(x, y, w, h, 0xff0b0c10);
  gfx.fill(x + 1, y + 1, w - 2, h - 2, over ? 0xff454a58 : 0xff2b2f39);
  const cx = Math.floor(x + w / 2) - 4, cy = Math.floor(y + h / 2) - 3;
  for (let i = 0; i < 7; i++) for (const dx of [i, 6 - i]) gfx.fill(cx + dx, cy + i, 2, 1, 0xffe6e6ea);
}
