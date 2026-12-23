// Draws the Lexica Botania: its cover, leaves, ribbons and arrows out of the game's own picture of it, its categories'
// icons and the entries'. Where a picture is missing the same things stand there in plain colours.

import type { Gfx } from '../gui/core.ts';
import { dataUrl } from '../gui/assets.ts';
import { itemsReady, neiName } from '../itemKeys.ts';
import { art, drawKept, drawSquare } from '../book/art.ts';
import { drawArrow, drawAsNei, drawEntryItem, drawPicture, hsl } from '../book/draw.ts';
import { drawSheet, type Sheet } from '../book/grow.ts';
import { inked, wordsOn, type Ink } from '../book/ink.ts';
import { standIn, type Book, type Category, type Entry } from './model.ts';
import type { Layout } from './layout.ts';
import { categoryHue, LEAF, MARKS } from './pictures.ts';

/** The darkest of the paper that is written on. */
export const PAPER = 0xc1b6a0;
const COVER = 0xff1d5a20, COVER_EDGE = 0xff0a2e0e, LEAF_EDGE = 0xffb58a4c;
const dark = (color: number) => inked(color, PAPER);
export const INK: Ink = {
  text: 0xff000000, dim: dark(0x666666), link: dark(0x2040d0), lit: 0xff000000, line: 0x60704a1a, arrow: 0xff6b4a22, over: 0x90ffffff, words: wordsOn(PAPER),
};
/** A scroll bar's colours. */
export const BAR: [number, number] = [0x40704a1a, 0xc0704a1a];
export const WARN = dark(0xaa0000);
/** What is written on the ribbons, which are green. */
export const RIBBON_INK = 0xffffd200;

/** A category's colour; null: the front's. */
export const accentOf = (key: string | null) => dark(hsl(categoryHue(key), 0.85, 0.4));
export const KIND_COLOR = { elven: dark(0x00aa00), relic: dark(0xaa00aa) };

// ---------------------------------------------------------------- the pictures

const urlOf = (file: string | undefined) => (file ? dataUrl(`books/lexica/${file}`) : undefined);
/** A file of the book's data; undefined while it loads, null when there is none. */
export const picture = (file: string | undefined) => art(urlOf(file));
/** One of the pictures the book itself is made of. */
export const own = (book: Book | null, name: string) => picture(book?.pictures[name]);
export const ownUrl = (book: Book, name: string) => urlOf(book.pictures[name]);
export const pageUrl = urlOf;
/** Those that the book needs before it can be seen. */
export const firstUrls = (book: Book) => [ownUrl(book, 'lexicon'), ownUrl(book, 'categories/index'), ...book.categories.map((c) => urlOf(c.pic))];

// ---------------------------------------------------------------- the book

// Where the parts are in lexicon.png, in pixels.
const COVER_X: Sheet['x'] = { start: [0, 6], middle: [20, 110], end: [138, 8] }, COVER_Y: Sheet['y'] = { start: [0, 7], middle: [20, 140], end: [172, 8] };
const LEAF_SHEET: Sheet = { x: { start: [6, 34], middle: [40, 50], end: [90, 48] }, y: { start: [7, 30], middle: [37, 48], end: [85, 87], step: 12 } };
const RIBBON: Sheet = { x: { start: [0, 8], middle: [20, 100], end: [128, 12], plain: true }, y: { start: [224, 32] } };
const BOW: Sheet = { x: { start: [61, 6], middle: [60, 1], end: [54, 6], plain: true }, y: { start: [180, 11] } };
/** How much of the ribbon lies over what is written on it, and how high it is without its fold. */
export const RIBBON_H = 23;

/** The book with its cover and leaves. */
export function drawBook(gfx: Gfx, book: Book | null, { frame, leaves }: Pick<Layout, 'frame' | 'leaves'>) {
  const img = own(book, 'lexicon'), { x, y, w, h } = frame;
  const split = leaves.length > 1 ? leaves[1].box.x - x : 0;
  if (!img) {
    gfx.fill(x + 1, y, w - 2, h, COVER_EDGE);
    gfx.fill(x, y + 1, w, h - 2, COVER_EDGE);
    gfx.fill(x + 1, y + 1, w - 2, h - 2, COVER);
    for (const { box: b } of leaves) {
      gfx.fill(b.x, b.y, b.w, b.h, LEAF_EDGE);
      gfx.fill(b.x + 1, b.y + 1, b.w - 2, b.h - 2, 0xff000000 | PAPER);
    }
    return;
  }
  drawKept(gfx, `lexicon ${split}`, frame, (pen) => {
    if (split) {
      // Open, the cover goes on from one side to the other.
      const half: Sheet = { x: { ...COVER_X, start: [6, 0] }, y: COVER_Y, hollow: true };
      drawSheet(pen, img, half, { x: 0, y: 0, w: split, h }, true);
      drawSheet(pen, img, half, { x: split, y: 0, w: w - split, h });
    } else drawSheet(pen, img, { x: COVER_X, y: COVER_Y, hollow: true }, { x: 0, y: 0, w, h });
    for (const { box: b, turned } of leaves) drawSheet(pen, img, LEAF_SHEET, { ...b, x: b.x - x, y: b.y - y }, turned);
  });
}

/** The ribbon round the book's edge, for the name of a list or a page. */
export function drawRibbon(gfx: Gfx, book: Book | null, x: number, y: number, w: number) {
  const img = own(book, 'lexicon');
  if (img) return drawSheet(gfx, img, RIBBON, { x, y, w, h: 32 });
  gfx.fill(x, y, w, RIBBON_H, COVER_EDGE);
  gfx.fill(x + 1, y + 1, w - 2, RIBBON_H - 2, COVER);
}

/** The small ribbon with a bow at each end, for the name over a page. */
export function drawBow(gfx: Gfx, book: Book | null, x: number, y: number, w: number) {
  const img = own(book, 'lexicon');
  if (img) return drawSheet(gfx, img, BOW, { x, y, w, h: 11 });
  gfx.fill(x + 4, y, w - 8, 11, COVER);
}

/** The book's arrows, green under the mouse; `onPaper`: darker, to be seen there. */
export function arrowsOf(book: Book | null, onPaper = true): typeof drawArrow {
  return (gfx, x, y, w, h, right, over) => {
    const img = own(book, 'lexicon');
    if (!img) return drawArrow(gfx, x, y, w, h, right, over);
    const k = Math.max(1, Math.floor(Math.min(w / 18, h / 10, 1.5) * gfx.s)) / gfx.s, W = 18 * k, H = 10 * k;
    gfx.image(img, over ? 18 : 0, right ? 180 : 190, 18, 10, x + (w - W) / 2, y + (h - H) / 2, W, H, onPaper && !over ? 0xff8f8f8f : 0xffffffff);
  };
}

/** The way back on a ribbon. */
export function drawBack(gfx: Gfx, book: Book | null, x: number, y: number, over: boolean) {
  const img = own(book, 'lexicon');
  if (img) gfx.image(img, 36, over ? 180 : 189, 18, 9, x, y, 18, 9);
  else drawArrow(gfx, x, y - 2, 18, 13, false, over);
}

export function drawLens(gfx: Gfx, book: Book | null, x: number, y: number) {
  const img = own(book, 'lexicon');
  if (img) gfx.image(img, 86, 180, 12, 12, x, y, 12, 12);
}

// ---------------------------------------------------------------- categories and entries

/** A category's icon; null: the front's. */
export function drawCategory(gfx: Gfx, book: Book | null, c: Category | null, x: number, y: number, size: number) {
  const img = c ? picture(c.pic) : own(book, 'categories/index');
  if (img) drawSquare(gfx, img, x, y, size);
  else if (img === null) drawPicture(gfx, LEAF, x + size / 8, y + size / 8, size * 0.75, INK.text, accentOf(c?.key ?? null));
}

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
  if (icon && drawEntryItem(gfx, icon, e.plain, x, y, size, { lightTile() {}, draw: drawAsNei })) return;
  drawPicture(gfx, LEAF, x + size / 8, y + size / 8, size * 0.75, INK.text, accentOf(category));
}

export const drawMark = (gfx: Gfx, kind: keyof typeof MARKS, x: number, y: number) => drawPicture(gfx, MARKS[kind], x, y, 7, KIND_COLOR[kind]);
