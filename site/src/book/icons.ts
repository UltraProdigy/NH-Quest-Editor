// Which of the site's icons an entry gets, and which icons need a light tile to be seen on the book's dark ground.

import { Gfx } from '../gui/core.ts';
import { pendingImages } from '../gui/assets.ts';
import { drawItemKey, itemIndexKeys, itemInfo } from '../gui/items.ts';
import { itemsReady, neiKey } from '../itemKeys.ts';
import { itemCount, itemIndexOf, itemKeyAt, itemName } from '../nei/data.ts';
import { plainName } from './words.ts';

const metaOf = (key: string) => /@(\d+)/.exec(key)?.[1] ?? '0';

/** The same item under another number: with the same tag, else with the entry's own name. */
function sameItem(icon: string, name: string): string | null {
  const own = itemIndexKeys().find((k) => k.toLowerCase() === icon);
  if (own) return own;
  const id = icon.replace(/@.*$/, '@'), tag = /#.*$/.exec(icon)?.[0];
  for (let i = 0; i < itemCount(); i++) {
    const key = itemKeyAt(i), low = key.toLowerCase();
    if (low.startsWith(id) && (tag ? low.endsWith(tag) : plainName(itemName(i)).toLowerCase() === name.toLowerCase())) return key;
  }
  return null;
}

const others = new Map<string, string | null>();
/** The site's key for the icon of an entry; null when it only has other items, or none: a glyph then stands in. */
export function iconKey(icon: string, name: string): string | null {
  const key = neiKey(icon), want = metaOf(icon);
  const known = itemInfo(key) || itemIndexOf(key) !== undefined;
  if (known && (want === '0' || want === '32767' || metaOf(key) === want)) return key;
  if (!itemsReady) return null;
  const at = `${icon} ${name}`;
  if (!others.has(at)) others.set(at, sameItem(icon, name));
  return others.get(at)!;
}

// ---------------------------------------------------------------- icons that are hard to see

/** The dark grounds icons stand on: the map's tiles, and the slots of the book's own recipes. */
export const TILE_GROUND = 0xff414756, SLOT_GROUND = 0xff0f1116;
/** The light tile. */
export const LIGHT_GROUND = 0xffc3c8d4;
/** A pixel is bright when some colour of it is this much (of 255) over the ground's. */
const BRIGHT = 48;
/** An icon with fewer of its pixels bright than FEW, and standing out less than FAINT, is hard to see; under EMPTY there is nothing to see. */
const FEW = 0.15, FAINT = 0.065, EMPTY = 0.01;

/** How much an icon's pixels (RGBA) stand out from a ground, 1 being a whole square of black on white, and the share of them that is bright on it. */
export function standsOut(px: ArrayLike<number>, ground: number): { much: number; bright: number } {
  const r = (ground >>> 16) & 255, g = (ground >>> 8) & 255, b = ground & 255;
  let much = 0, bright = 0, all = 0;
  for (let i = 0; i < px.length; i += 4) {
    const a = px[i + 3] / 255, dr = px[i] - r, dg = px[i + 1] - g, db = px[i + 2] - b;
    if (a < 0.03) continue;
    all++;
    much += a * Math.max(Math.abs(dr), Math.abs(dg), Math.abs(db));
    if (a * Math.max(dr, dg, db) >= BRIGHT) bright++;
  }
  return { much: much / 255 / (px.length / 4), bright: all ? bright / all : 0 };
}
export type Seen = 'fine' | 'light' | 'empty';
/** How an icon looks on a dark ground: fine, better on the light tile, or like nothing on either. */
export function seenOn(px: ArrayLike<number>, ground: number): Seen {
  const dark = standsOut(px, ground), light = standsOut(px, LIGHT_GROUND).much;
  if (Math.max(dark.much, light) < EMPTY) return 'empty';
  return dark.bright < FEW && dark.much < FAINT && light > dark.much * 1.3 ? 'light' : 'fine';
}

const SIZE = 32;
let pen: Gfx | null = null;
export type DrawItem = (gfx: Gfx, key: string, x: number, y: number, size: number) => void;
/** An item's icon as it is drawn; null while pictures are still loading. */
export function iconPixels(key: string, draw: DrawItem = drawItemKey): Uint8ClampedArray | null {
  if (pendingImages()) return null;
  if (!pen) {
    const c = document.createElement('canvas');
    c.width = c.height = SIZE;
    const g = c.getContext('2d', { willReadFrequently: true });
    if (!g) return null;
    pen = new Gfx(g);
    pen.s = pen.base = SIZE / 16;
  }
  pen.g.clearRect(0, 0, SIZE, SIZE);
  draw(pen, key, 0, 0, 16);
  return pendingImages() ? null : pen.g.getImageData(0, 0, SIZE, SIZE).data;
}

const measured = new Map<string, Seen>();
/** How an item's icon looks on a ground, which has one way to draw. Its pixels are looked at once, when they have loaded; until then it counts as fine. */
export function iconSeen(key: string, ground: number, draw?: DrawItem): Seen {
  const at = `${ground} ${key}`;
  const known = measured.get(at);
  if (known) return known;
  let out: Seen = 'fine';
  try {
    const px = iconPixels(key, draw);
    if (!px) return out;
    out = seenOn(px, ground);
  } catch (e) {
    console.warn('Book icon:', key, e);
  }
  measured.set(at, out);
  return out;
}
