// Draws the tablet out of the game's own pictures of it, stretched to any size by repeating its stone, and its slots.
// Where a picture is missing plain colours stand in.

import type { Gfx } from '../gui/core.ts';
import { art, drawKept } from '../book/art.ts';
import { inked, wordsOn, type Ink } from '../book/ink.ts';
import { fileUrl } from './data.ts';
import type { Book } from './model.ts';

/** The darker parts of the stone that is written on. */
const STONE = 0x8a8a8a;
const dark = (c: number) => inked(c, STONE);
export const INK: Ink = { text: 0xff000000, dim: dark(0x3c3c3c), link: dark(0x0000aa), lit: 0xff000000, line: 0x50000000, arrow: 0xff2c2c2c, over: 0x80ffffff, words: wordsOn(STONE) };
/** The game's colours for a page's name and an entry under the mouse. */
export const TITLE = dark(0x00ffff), HOVER = dark(0xdd00ff);
export const BAR: [number, number] = [0x30000000, 0x90000000];

export const picture = (book: Book | null, name: 'top' | 'bottom' | 'widgets' | 'banner') => art(fileUrl(book?.art[name]));

/** The pictures are four times the game's own pixels; its frame is 12 of them wide. */
const EDGE = 16, FRAME = 12;
/** How wide the frame is, in units, at a size. */
export const frameOf = (k: number) => FRAME * k;

/** The tablet over a box; `k`: units to one of the picture's pixels. */
export function drawTablet(gfx: Gfx, book: Book | null, box: { x: number; y: number; w: number; h: number }, k = 1) {
  const top = picture(book, 'top'), bottom = picture(book, 'bottom');
  const { x, y, w, h } = box;
  if (!top || !bottom) {
    gfx.fill(x + 1, y, w - 2, h, 0xff2c2c2c);
    gfx.fill(x, y + 1, w, h - 2, 0xff2c2c2c);
    gfx.fill(x + FRAME * k, y + FRAME * k, w - 2 * FRAME * k, h - 2 * FRAME * k, 0xff9a9a9a);
    return;
  }
  drawKept(gfx, `tablet ${k}`, box, (pen) => {
    const e = EDGE * k, mid = 256 - 2 * EDGE;
    // Pieces of [sx, sy, sw, sh] from a picture repeated over a box.
    const tile = (img: HTMLImageElement, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number) => {
      for (let j = 0; j < dh; j += sh * k) {
        for (let i = 0; i < dw; i += sw * k) {
          const pw = Math.min(sw * k, dw - i), ph = Math.min(sh * k, dh - j);
          pen.image(img, sx, sy, pw / k, ph / k, dx + i, dy + j, pw, ph);
        }
      }
    };
    // The bottom's frame is the last 16 rows before its shadow.
    const BY = 69 - EDGE;
    tile(top, EDGE, EDGE, mid, mid, e, e, w - 2 * e, h - 2 * e);
    tile(top, EDGE, 0, mid, EDGE, e, 0, w - 2 * e, e);
    tile(bottom, EDGE, BY, mid, EDGE, e, h - e, w - 2 * e, e);
    tile(top, 0, EDGE, EDGE, mid, 0, e, e, h - 2 * e);
    tile(top, 256 - EDGE, EDGE, EDGE, mid, w - e, e, e, h - 2 * e);
    pen.image(top, 0, 0, EDGE, EDGE, 0, 0, e, e);
    pen.image(top, 256 - EDGE, 0, EDGE, EDGE, w - e, 0, e, e);
    pen.image(bottom, 0, BY, EDGE, EDGE, 0, h - e, e, e);
    pen.image(bottom, 256 - EDGE, BY, EDGE, EDGE, w - e, h - e, e, e);
  });
}

/** A slot of the game's widgets, 18 wide, and the lit one under the mouse, 20 wide. */
export function drawSlot(gfx: Gfx, book: Book | null, x: number, y: number, lit = false, size = 18) {
  const img = picture(book, 'widgets');
  const k = size / 18;
  if (!img) {
    gfx.fill(x, y, size, size, lit ? 0xff40c0c0 : 0xff373737);
    gfx.fill(x + k, y + k, size - 2 * k, size - 2 * k, 0xff8b8b8b);
    return;
  }
  if (lit) gfx.image(img, 118, 0, 20, 20, x - k, y - k, 20 * k, 20 * k, 0xff00ffff);
  else gfx.image(img, 138, 0, 18, 18, x, y, size, size);
}

/** The big slot of a result, 26 wide. */
export function drawResultSlot(gfx: Gfx, book: Book | null, x: number, y: number) {
  const img = picture(book, 'widgets');
  if (img) gfx.image(img, 156, 0, 26, 26, x, y, 26, 26);
  else drawSlot(gfx, book, x, y, false, 26);
}
