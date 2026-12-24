// Draws the Thaumonomicon: the open book, the map's frame with its tabs, the entries in their settings, and aspects. What
// it is made of is painted in tome.ts, medal.ts and sketch.ts.

import type { Gfx, TipLine } from '../gui/core.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { drawHoveringText } from '../gui/screen.ts';
import { itemsReady } from '../itemKeys.ts';
import { drawEntryItem, drawItem, drawPicture, hsl, mix, type drawArrow } from '../book/draw.ts';
import { iconKey, iconPixels, standsOut } from '../book/icons.ts';
import { inked, wordsOn, type Ink } from '../book/ink.ts';
import { tipScale } from '../book/parts.ts';
import type { Picture } from '../book/pictures.ts';
import { lay, spread } from './lay.ts';
import type { BookLayout } from './layout.ts';
import { secretOf, shapeOf } from './map.ts';
import { chart, ENAMEL, glow, medal, MEDAL, seal, VELLUM } from './medal.ts';
import type { Aspect, Book, Entry } from './model.ts';
import { LEATHER } from './paint.ts';
import { hasInkCount, MARKS, QUILL, seedOf, tabHue, tabPicture } from './pictures.ts';
import { arrow, place, SEPIA, stroke } from './sketch.ts';
import { itemOf, symbolOf } from './symbols.ts';
import { clasp, dyed, frame, looseSheet, openBook, PAPER, plate, ribbon, slip, tipBox, tongue, turnedCorner, type Fit } from './tome.ts';

const light = (c: number) => ((c >>> 16) & 255) * 0.3 + ((c >>> 8) & 255) * 0.59 + (c & 255) * 0.11;

export const aspectColor = (a: Aspect | undefined): number => {
  const m = /^#([0-9a-f]{6})$/i.exec(a?.color ?? '');
  return m ? (0xff000000 | parseInt(m[1], 16)) >>> 0 : 0xff888888;
};

// ---------------------------------------------------------------- colours

/** What is written on leather. */
export const CREAM = 0xffeadbb4, GILT = 0xfff2d27c, FADED = 0xffc9ad7c;
const dark = (color: number) => inked(color, PAPER);
export const INK: Ink = {
  text: 0xff2e1a0b, dim: dark(0x6b4c2c), link: dark(0x5a2a8c), lit: dark(0x8a1f1f), line: 0x70603a1a, arrow: 0xff5b3a1c, over: 0x50fff6d8, words: wordsOn(PAPER),
  hand: {
    box: (gfx, x, y, size, kind) => lay(gfx, `place ${size} ${kind}`, x, y, () => place(size, kind)),
    under: (gfx, item, x, y) => {
      if (groundOf(item) === 'dark' && pale.has(item)) gfx.fill(x, y, 16, 16, (0xff000000 | ENAMEL) >>> 0);
    },
    arrow: (gfx, x, y, length, down) => lay(gfx, `arrow ${length} ${down}`, down ? x - 5.5 : x, down ? y : y - 5.5, () => arrow(length, down)),
    stroke: (gfx, y, width) => lay(gfx, `stroke ${width}`, 0, y, () => stroke(width, 0x7c1c1c)),
  },
};
/** A scroll bar's colours. */
export const BAR: [number, number] = [0x30603a1a, 0xc07a4c22];
export const WARN = dark(0xa01010);
/** A heading's colour on the paper: a tab's own. */
export const accentOf = (key: string) => dark(hsl(tabHue(key), 0.62, 0.32));
/** A tab's colour on dark leather. */
const paleOf = (key: string) => hsl(tabHue(key), 0.62, 0.72);

export const drawTabIcon = (gfx: Gfx, key: string, x: number, y: number, size: number, ink = false) =>
  drawPicture(gfx, tabPicture(key), x, y, size, ink ? INK.text : 0xfff3ead2, ink ? accentOf(key) : paleOf(key));

// ---------------------------------------------------------------- the open book

export function drawBook(gfx: Gfx, { frame: f, split, fit, ribbon: r }: BookLayout) {
  for (const [out, a] of [[7, 0x18], [5, 0x20], [3, 0x30], [1, 0x50]]) gfx.fill(f.x - out, f.y - out + 3, f.w + out * 2, f.h + out * 2, (a << 24) >>> 0);
  lay(gfx, `book ${f.w} ${f.h} ${split} ${fit.cover}`, f.x, f.y, () => openBook(f.w, f.h, split, fit));
  lay(gfx, `ribbon ${r.w} ${r.h}`, r.x, r.y, () => ribbon(r.w, r.h));
}

export const PLATE_PAD = 13;
/** A name on its plate, with `icon` before it; `over`: how wide its room is, whose middle it takes. */
export function drawPlate(gfx: Gfx, name: string, x: number, y: number, over: number, h: number, icon: (x: number, y: number) => void) {
  const w = stringWidth(name) + 16 + PLATE_PAD * 2, at = x + Math.floor((over - w) / 2);
  lay(gfx, `plate ${w} ${h}`, at, y, () => plate(w, h));
  icon(at + PLATE_PAD - 1, y + Math.floor((h - 12) / 2));
  drawString(gfx, name, at + PLATE_PAD + 15, y + Math.floor((h - 8) / 2), GILT, true);
}

export const drawClasp = (gfx: Gfx, x: number, y: number, size: number, over: boolean) => lay(gfx, `clasp ${size} ${over}`, x, y, () => clasp(size, over));

const SWEEP: Picture = [
  '..........#.....',
  '...........##...',
  '.###........###.',
  '#...#..#########',
  '#...###.....###.',
  '.#.........##...',
  '..#.......#.....',
];
/** An arrow drawn with a pen, in the middle of a box. */
const swept = (color: number, lit: number): typeof drawArrow => (gfx, x, y, w, h, right, over) => {
  const x0 = Math.floor(x + (w - 16) / 2), y0 = Math.floor(y + (h - 7) / 2);
  SWEEP.forEach((row, j) => [...row].forEach((c, i) => c !== '.' && gfx.fill(right ? x0 + i : x0 + 15 - i, y0 + j, 1, 1, over ? lit : color)));
};
export const penArrow = swept(INK.arrow, INK.lit);
/** The same in gold, on leather. */
export const giltArrow = swept(0xffd9ae55, 0xffffffff);

/** A leaf's lower corner turned up, with an arrow beside it; without `fold` only the arrow. */
export function drawTurn(gfx: Gfx, x: number, y: number, w: number, h: number, right: boolean, over: boolean, fold: boolean) {
  const size = 16;
  if (fold) lay(gfx, `turned ${right} ${over}`, right ? x + w - size - 1 : x + 1, y + h - size - 1, () => turnedCorner(size, right, over));
  penArrow(gfx, right ? x : x + (fold ? size + 2 : 8), y + h - 18, w - size - 2, 12, right, over);
}

// ---------------------------------------------------------------- the map's frame

export function drawFrame(gfx: Gfx, x: number, y: number, w: number, h: number, hole: readonly [number, number, number, number], fit: Fit) {
  gfx.fill(x + hole[0], y + hole[1], hole[2], hole[3], 0xff0d0a10);
  lay(gfx, `frame ${w} ${h} ${hole.join()}`, x, y, () => frame(w, h, hole, fit));
}

const dyeOf = (key: string) => dyed((l) => hsl(tabHue(key), 0.42, l) & 0xffffff);

/** A tab at the left (0) or right (1) of the frame, with its name where that has room. The open one stands out further. */
export function drawTab(gfx: Gfx, key: string, name: string, x: number, y: number, w: number, side: 0 | 1, here: boolean, over: boolean) {
  const h = 23, out = here ? 0 : over ? 2 : 4, width = w - out, x0 = side ? x : x + out;
  lay(gfx, `tab ${key} ${width} ${side} ${here} ${over}`, x0, y, () => tongue(width, h, dyeOf(key), side, here, over, seedOf(key) % 9973));
  const ix = side ? x + 6 : x + (name ? 9 : 7);
  drawTabIcon(gfx, key, ix, y + 5, 12);
  if (name) drawString(gfx, name, ix + 16, y + 8, here ? GILT : over ? 0xffffffff : CREAM, true);
}

/** Leather like a tab's, with an arrow to more of them. */
export function drawMore(gfx: Gfx, x: number, y: number, w: number, side: 0 | 1, over: boolean) {
  lay(gfx, `more ${w} ${side} ${over}`, x, y, () => tongue(w, 23, LEATHER, side, false, over, 77));
  giltArrow(gfx, x, y, w, 23, side === 1, over);
}

/** A tab's leather behind its row in the phone's menu. */
export function drawMenuRow(gfx: Gfx, key: string, x: number, y: number, w: number, h: number, here: boolean) {
  lay(gfx, `row ${key} ${w} ${h} ${here}`, x, y, () => tongue(w, h, dyeOf(key), 1, here, false, seedOf(key) % 9973));
}

export const drawSlip = (gfx: Gfx, x: number, y: number, w: number, h: number, lit: boolean) => lay(gfx, `slip ${w} ${h} ${lit}`, x, y, () => slip(w, h, lit));
export const drawSheetOf = (gfx: Gfx, x: number, y: number, w: number, h: number) => lay(gfx, `loose ${w} ${h}`, x, y, () => looseSheet(w, h));

/** A tab's stars over a rectangle; offX and offY (GUI pixels) are how far they have scrolled. */
export function drawSky(gfx: Gfx, key: string, x: number, y: number, w: number, h: number, offX: number, offY: number) {
  const hue = tabHue(key), c = (l: number, s = 0.46) => hsl(hue, s, l) & 0xffffff;
  spread(gfx, `sky ${key}`, [x, y, w, h], offX, offY, () => chart({ sky: [0.04, 0.06, 0.085, 0.115, 0.15, 0.19].map((l) => c(l)), line: c(0.46, 0.36), star: c(0.84, 0.5) }, seedOf(key) % 9973));
}

/** The box at the mouse, on dark hide. */
export function drawHideTip(gfx: Gfx, lines: (string | TipLine)[], mx: number, my: number, w: number, h: number) {
  // The game's dark grey can't be read on it.
  const k = tipScale(), said = lines.map((l) => (typeof l === 'string' ? l.replaceAll('§8', '§7') : l));
  gfx.push();
  gfx.scale(k);
  drawHoveringText(gfx, said,mx / k, my / k, w / k, h / k, -1, (x, y, bw, bh) => lay(gfx, `tip ${Math.ceil(bw)} ${Math.ceil(bh)}`, Math.round(x), Math.round(y), () => tipBox(Math.ceil(bw), Math.ceil(bh))));
  gfx.pop();
}

// ---------------------------------------------------------------- the map

export interface Look {
  over: boolean;
  /** The entry the address names. */
  marked: boolean;
}

const grounds = new Map<string, 'dark' | 'light'>();
/** Pale items, which paper swallows. */
const pale = new Set<string>();
/** The ground an item stands out from most; until its icon has loaded the dark one. */
function groundOf(key: string): 'dark' | 'light' {
  const known = grounds.get(key);
  if (known) return known;
  let ground: 'dark' | 'light' = 'dark';
  try {
    const px = iconPixels(key);
    if (!px) return ground;
    const onLight = standsOut(px, VELLUM).much, onDark = standsOut(px, ENAMEL).much;
    if (onLight > onDark * 1.25) ground = 'light';
    else if (onLight < onDark * 0.45) pale.add(key);
  } catch (e) {
    console.warn('Thaumonomicon icon:', key, e);
  }
  grounds.set(key, ground);
  return ground;
}

const shownItem = (e: Entry) => {
  const icon = itemOf(e);
  return icon && itemsReady && !hasInkCount(icon) ? iconKey(icon, e.plain) : null;
};

/** An entry with its icon and marks, its cell's middle at x, y. */
export function drawEntry(gfx: Gfx, book: Book, e: Entry, x: number, y: number, look: Look) {
  const shape = shapeOf(e), special = e.flags.includes('special'), plain = !e.pages, over = look.over || look.marked;
  const item = shownItem(e), ground = item ? groundOf(item) : 'dark', half = MEDAL / 2;
  gfx.push();
  gfx.translate(x, y);
  if (look.marked) lay(gfx, 'glow', -24, -24, () => glow(48));
  lay(gfx, `medal ${shape} ${special} ${plain} ${over} ${ground}`, -half, -half, () => medal({ shape, special, plain, over, ground }));
  drawIcon(gfx, book, e, -8, -8, 16);
  const secret = secretOf(e);
  if (secret) lay(gfx, `seal ${secret}`, -15, -15, () => seal(MARKS[secret], { concealed: 0xc9ccd6, hidden: 0x7fd4ff, lost: 0xffa060 }[secret]));
  if (e.warp) lay(gfx, 'seal warp', 4, 4, () => seal(MARKS.warp, 0xff7bf0));
  gfx.pop();
}

/** An entry's item, or our own picture of what it is about. `ink`: on paper. */
export function drawIcon(gfx: Gfx, book: Book, e: Entry, x: number, y: number, size: number, ink = false) {
  const icon = itemOf(e);
  if (icon && !itemsReady) return;
  const item = ink ? shownItem(e) : null;
  if (item && groundOf(item) === 'dark' && pale.has(item)) patch(gfx, x, y, size, ENAMEL);
  if (icon && !hasInkCount(icon) && drawEntryItem(gfx, icon, e.plain, x, y, size, { lightTile() {}, ground: ENAMEL, draw: drawItem })) return;
  if (hasInkCount(e.icon)) return drawPicture(gfx, QUILL, x + size / 8, y + size / 8, size * 0.75, ink ? INK.text : 0xfff3ead2, ink ? accentOf(book.tabs[e.tab].key) : paleOf(book.tabs[e.tab].key));
  const { name, paint } = symbolOf(e);
  gfx.push();
  gfx.translate(x, y);
  gfx.scale(size / 16);
  lay(gfx, `symbol ${name}`, 0, 0, paint);
  gfx.pop();
}

/** An entry's icon on its dark name plate; a dark item lies on a bit of vellum. */
export function drawPlateIcon(gfx: Gfx, book: Book, e: Entry, x: number, y: number) {
  const item = shownItem(e);
  if (item && groundOf(item) === 'light') patch(gfx, x, y, 12, VELLUM);
  drawIcon(gfx, book, e, x, y, 12);
}
function patch(gfx: Gfx, x: number, y: number, size: number, color: number) {
  gfx.fill(x - 1, y, size + 2, size, (0xff000000 | color) >>> 0);
  gfx.fill(x, y - 1, size, size + 2, (0xff000000 | color) >>> 0);
}

/** A thread between two entries' middles: gold, or silver stitches for a hidden parent. */
export function drawLink(gfx: Gfx, a: [number, number], b: [number, number], hidden: boolean, color: number, lit = false) {
  const { s } = gfx, dash = hidden ? [2.6 * s, 2.2 * s] : undefined;
  if (lit) gfx.line(...a, ...b, Math.max(3, 4.5 * s), faded(color, 0x38));
  gfx.line(...a, ...b, Math.max(2, (hidden ? 2 : 2.6) * s), 0xb0050308, dash);
  gfx.line(...a, ...b, Math.max(1, 1.3 * s), color, dash);
  if (!hidden) gfx.line(a[0] - 0.25, a[1] - 0.25, b[0] - 0.25, b[1] - 0.25, Math.max(0.5, 0.45 * s), faded(mix(color, 0xffffffff, 0.6), 0xb0));
}
const faded = (color: number, alpha: number) => ((alpha << 24) | (color & 0xffffff)) >>> 0;

// ---------------------------------------------------------------- aspects

const circle = (r: number) => Array.from({ length: 24 }, (_, i) => [Math.cos((i / 12) * Math.PI) * r, Math.sin((i / 12) * Math.PI) * r]).flat();
/** An aspect: a disc for the six first ones, a cut stone with its two parts' colours at the ends for the rest. */
export function drawAspect(gfx: Gfx, book: Book, a: Aspect, x: number, y: number, size: number, ink = false) {
  const color = aspectColor(a);
  const rim = ink ? (0xff000000 | SEPIA) >>> 0 : light(color) < 70 ? 0xffb8a67e : 0xff0b0604;
  gfx.push();
  gfx.translate(x + size / 2, y + size / 2);
  gfx.scale(size / 8);
  if (!a.parts?.length) {
    gfx.poly(circle(4), rim);
    gfx.poly(circle(3.2), color);
    gfx.poly([-1.9, -0.6, -0.6, -1.9, 0.4, -1.9, -1.9, 0.4], 0x70ffffff);
  } else {
    const stone = (r: number) => [-r, 0, -r / 2, -r, r / 2, -r, r, 0, r / 2, r, -r / 2, r];
    gfx.poly(stone(4), rim);
    gfx.poly(stone(3.2), color);
    const [p, q] = a.parts.map((tag) => aspectColor(book.aspects.get(tag)));
    gfx.poly([-3.2, 0, -1.6, -3.2, -1.6, 3.2], p);
    if (q !== undefined) gfx.poly([3.2, 0, 1.6, -3.2, 1.6, 3.2], q);
    gfx.poly([-1.4, -3, 1.4, -3, 1, -1.7, -1, -1.7], 0x70ffffff);
  }
  gfx.pop();
}
