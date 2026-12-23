// Draws the Thaumonomicon's frame, tabs, map and aspects.

import type { Gfx, Rect } from '../gui/core.ts';
import { drawString } from '../gui/font.ts';
import { drawItemKey, itemInfo } from '../gui/items.ts';
import { itemIndexOf } from '../nei/data.ts';
import { itemsReady, neiKey } from '../itemKeys.ts';
import { secretOf, shapeOf, type Shape } from './map.ts';
import type { Aspect, Book, Entry } from './model.ts';
import { GLYPHS, glyphOf, hasInkCount, MARKS, tabHue, tabPicture, TILE, tileOf, type Picture } from './pictures.ts';

/** 0xffRRGGBB of a hue (degrees), saturation and lightness (0..1). */
function hsl(h: number, s: number, l: number): number {
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return (0xff000000 | (f(0) << 16) | (f(8) << 8) | f(4)) >>> 0;
}

const mix = (a: number, b: number, k: number) => {
  const c = (s: number) => Math.round(((a >>> s) & 255) * (1 - k) + ((b >>> s) & 255) * k);
  return (0xff000000 | (c(16) << 16) | (c(8) << 8) | c(0)) >>> 0;
};
const light = (c: number) => ((c >>> 16) & 255) * 0.3 + ((c >>> 8) & 255) * 0.59 + (c & 255) * 0.11;

export const aspectColor = (a: Aspect | undefined): number => {
  const m = /^#([0-9a-f]{6})$/i.exec(a?.color ?? '');
  return m ? (0xff000000 | parseInt(m[1], 16)) >>> 0 : 0xff888888;
};
/** An aspect's colour, light enough for a dark ground. */
const readable = (c: number) => (light(c) < 110 ? mix(c, 0xffffffff, 0.5) : c);

/** A tab's colours. */
export const accentOf = (key: string) => hsl(tabHue(key), 0.5, 0.66);
const paperOf = (key: string) => [hsl(tabHue(key), 0.32, 0.1), hsl(tabHue(key), 0.34, 0.145), hsl(tabHue(key), 0.4, 0.3)];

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

export const drawTabIcon = (gfx: Gfx, key: string, x: number, y: number, size: number) => drawPicture(gfx, tabPicture(key), x, y, size, 0xffe6e6ea, accentOf(key));

// ---------------------------------------------------------------- frame

/** The frame: a flat edge with a line of the tab's colour and a stud in each corner. */
export function drawFrame(gfx: Gfx, x: number, y: number, w: number, h: number, head: number, key: string) {
  const accent = accentOf(key);
  gfx.fill(x, y, w, h, 0xff0b0c10);
  gfx.fill(x + 1, y + 1, w - 2, h - 2, 0xff343843);
  gfx.fill(x + 2, y + 2, w - 4, h - 4, 0xff23262e);
  gfx.fill(x + 3, y + head - 1, w - 6, 1, mix(accent, 0xff23262e, 0.35));
  gfx.fill(x + 3, y + head, w - 6, h - head - 3, 0xff0b0c10);
  for (const [cx, cy] of [[x, y], [x + w - 4, y], [x, y + h - 4], [x + w - 4, y + h - 4]]) {
    gfx.fill(cx, cy, 4, 4, 0xff0b0c10);
    gfx.fill(cx + 1, cy + 1, 2, 2, accent);
  }
}

/** The open book: one plate per page, joined by clasps, with a bar over and under them. */
export function drawBook(gfx: Gfx, x: number, y: number, w: number, h: number, bar: number, plates: readonly Rect[], key: string) {
  const accent = accentOf(key), dim = mix(accent, 0xff23262e, 0.55);
  gfx.fill(x - 3, y - 3, w + 6, h + 6, 0x60000000);
  drawFrame(gfx, x, y, w, h, bar, key);
  gfx.fill(x + 3, y + h - bar, w - 6, bar - 3, 0xff23262e);
  gfx.fill(x + 3, y + h - bar, w - 6, 1, dim);
  for (const { rx, ry, rw, rh } of plates) {
    gfx.fill(rx, ry, rw, rh, dim);
    gfx.fill(rx + 1, ry + 1, rw - 2, rh - 2, 0xff1b1e26);
  }
  if (plates.length < 2) return;
  const cx = plates[1].rx - 4, top = plates[0].ry, room = plates[0].rh;
  for (const at of [0.18, 0.5, 0.82]) {
    const cy = Math.round(top + room * at) - 4;
    gfx.fill(cx - 3, cy, 10, 8, 0xff0b0c10);
    gfx.fill(cx - 2, cy + 1, 8, 6, 0xff454a58);
    gfx.fill(cx + 1, cy + 3, 2, 2, accent);
  }
}

/** A tab's button at the left (0) or right (1) of the frame, with its name where that has room. */
export function drawTab(gfx: Gfx, key: string, name: string, x: number, y: number, w: number, side: 0 | 1, here: boolean, over: boolean) {
  const h = 23;
  gfx.fill(x, y, w, h, 0xff0b0c10);
  const x0 = side === 0 ? x + 1 : x;
  gfx.fill(x0, y + 1, w - 1, h - 2, here ? 0xff454a58 : over ? 0xff343843 : 0xff1c1f26);
  gfx.fill(side === 0 ? x + 1 : x + w - 3, y + 1, 2, h - 2, here ? accentOf(key) : mix(accentOf(key), 0xff1c1f26, 0.6));
  const ix = x + (side === 0 ? 7 : 5);
  drawTabIcon(gfx, key, ix, y + 5, 12);
  if (name) drawString(gfx, name, ix + 17, y + 8, here || over ? 0xffffffff : 0xffc2c6d2);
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

const tiles = new Map<string, HTMLCanvasElement>();
function tile(key: string): HTMLCanvasElement {
  let c = tiles.get(key);
  if (!c) {
    c = document.createElement('canvas');
    c.width = c.height = TILE;
    const g = c.getContext('2d')!;
    const data = g.createImageData(TILE, TILE);
    const colors = paperOf(key);
    tileOf(key).forEach((v, i) => data.data.set([(colors[v] >>> 16) & 255, (colors[v] >>> 8) & 255, colors[v] & 255, 255], i * 4));
    g.putImageData(data, 0, 0);
    tiles.set(key, c);
  }
  return c;
}

/** The background over a rectangle; offX and offY (GUI pixels) are how far it has scrolled. */
export function drawPaper(gfx: Gfx, key: string, x: number, y: number, w: number, h: number, offX: number, offY: number) {
  const img = tile(key);
  const size = Math.max(TILE, Math.round(TILE * 2 * gfx.base));
  const x0 = gfx.dx(x), y0 = gfx.dy(y), x1 = gfx.dx(x + w), y1 = gfx.dy(y + h);
  const start = (off: number) => -((((Math.round(off * gfx.base) % size) + size) % size));
  for (let py = y0 + start(offY); py < y1; py += size) for (let px = x0 + start(offX); px < x1; px += size) gfx.g.drawImage(img, px, py, size, size);
}

// ---------------------------------------------------------------- the map

const circle = (r: number) => Array.from({ length: 24 }, (_, i) => [Math.cos((i / 12) * Math.PI) * r, Math.sin((i / 12) * Math.PI) * r]).flat();
/** An entry's outline around 0,0: a square, a disc, or a square with its corners taken out. */
function outline(shape: Shape, r: number): number[] {
  if (shape === 'round') return circle(r + 0.8);
  if (shape === 'plain') return [-r, -r, r, -r, r, r, -r, r];
  const n = r - 3.5;
  return [-n, -r, n, -r, n, -n, r, -n, r, n, n, n, n, r, -n, r, -n, n, -r, n, -r, -n, -n, -n];
}
const EDGE: Record<Shape, number> = { plain: 0xffa9adb8, round: 0xff62c7b2, secondary: 0xff7fa8ee };
const GOLD = 0xffffc845;

export interface Look {
  over: boolean;
  /** The entry the address names. */
  marked: boolean;
}

/** An entry with its icon and marks, its cell's middle at x, y. */
export function drawEntry(gfx: Gfx, book: Book, e: Entry, x: number, y: number, look: Look) {
  const shape = shapeOf(e);
  gfx.push();
  gfx.translate(x, y);
  if (look.marked) gfx.poly(circle(16), 0x50ffffff);
  if (e.flags.includes('special')) {
    gfx.poly(outline(shape, 12), 0xff0b0c10);
    gfx.poly(outline(shape, 11.5), GOLD);
    gfx.poly(outline(shape, 10.3), 0xff0b0c10);
  } else gfx.poly(outline(shape, 11), 0xff0b0c10);
  gfx.poly(outline(shape, 10), look.over || look.marked ? 0xffffffff : e.pages ? EDGE[shape] : mix(EDGE[shape], 0xff20232b, 0.55));
  gfx.poly(outline(shape, 9), look.over ? 0xff5f6678 : 0xff414756);
  drawIcon(gfx, book, e, -8, -8, 16);
  const secret = secretOf(e);
  if (secret) mark(gfx, MARKS[secret], -12, -12, { concealed: 0xffa9adb8, hidden: 0xff7fd4ff, lost: 0xffff9a4d }[secret]);
  if (e.warp) mark(gfx, MARKS.warp, 5, 5, 0xffff7bf0);
  gfx.pop();
}

function mark(gfx: Gfx, p: Picture, x: number, y: number, color: number) {
  gfx.fill(x, y, 7, 7, 0xff0b0c10);
  drawPicture(gfx, p, x + 1, y + 1, 5, color);
}

const metaOf = (key: string) => /@(\d+)/.exec(key)?.[1] ?? '0';
/** The site's key for an icon; null when it has only another variant of the item, or none: a glyph then stands in. */
export function iconKey(icon: string): string | null {
  const key = neiKey(icon), want = metaOf(icon);
  const known = itemInfo(key) || itemIndexOf(key) !== undefined;
  return known && (want === '0' || want === '32767' || metaOf(key) === want) ? key : null;
}

/** An item with the inventory's light at any size; BetterQuesting's changes with the scale an item is drawn at. */
export function drawItem(gfx: Gfx, key: string, x: number, y: number, size: number, text = '') {
  const base = gfx.base;
  gfx.base = (gfx.s * size) / 16;
  drawItemKey(gfx, key, x, y, size, text);
  gfx.base = base;
}

/** An entry's item, or a glyph in the colour of its strongest aspect. */
export function drawIcon(gfx: Gfx, book: Book, e: Entry, x: number, y: number, size: number) {
  if (e.icon && !itemsReady) return;
  const key = e.icon && !hasInkCount(e.icon) && iconKey(e.icon);
  if (key) return drawItem(gfx, key, x, y, size);
  const main = Object.entries(e.aspects ?? {}).sort((a, b) => b[1] - a[1])[0]?.[0];
  const color = main ? readable(aspectColor(book.aspects.get(main))) : accentOf(book.tabs[e.tab].key);
  drawPicture(gfx, GLYPHS[glyphOf(e)], x + size / 8, y + size / 8, size * 0.75, 0xffe6e6ea, color);
}

/** A line between two entries' middles. */
export function drawLink(gfx: Gfx, a: [number, number], b: [number, number], hidden: boolean, color: number) {
  const s = gfx.s;
  if (!hidden) gfx.line(...a, ...b, Math.max(2, 3 * s), 0xb0000000);
  gfx.line(...a, ...b, Math.max(1, 1.2 * s), color, hidden ? [2.5 * s, 2.5 * s] : undefined);
}

// ---------------------------------------------------------------- aspects

/** An aspect: a disc for the six first ones, a cut stone with its two parts' colours at the ends for the rest. */
export function drawAspect(gfx: Gfx, book: Book, a: Aspect, x: number, y: number, size: number) {
  const color = aspectColor(a);
  const rim = light(color) < 70 ? 0xff9a9aa4 : 0xff0b0c10;
  gfx.push();
  gfx.translate(x + size / 2, y + size / 2);
  gfx.scale(size / 8);
  if (!a.parts?.length) {
    gfx.poly(circle(4), rim);
    gfx.poly(circle(3.2), color);
  } else {
    const stone = (r: number) => [-r, 0, -r / 2, -r, r / 2, -r, r, 0, r / 2, r, -r / 2, r];
    gfx.poly(stone(4), rim);
    gfx.poly(stone(3.2), color);
    const [p, q] = a.parts.map((tag) => aspectColor(book.aspects.get(tag)));
    gfx.poly([-3.2, 0, -1.6, -3.2, -1.6, 3.2], p);
    if (q !== undefined) gfx.poly([3.2, 0, 1.6, -3.2, 1.6, 3.2], q);
  }
  gfx.pop();
}
