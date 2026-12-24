// Where the parts of the open book go, in GUI pixels. No browser.

import { leavesIn, SMALL, WIDE, type Fit, type LeafBox } from './tome.ts';

type Box = LeafBox;
export interface BookLayout {
  fit: Fit;
  /** The cover. */
  frame: Box;
  /** From the cover's left to where the leaves meet; 0 with one leaf. */
  split: number;
  leaves: Box[];
  /** What can be written on each leaf, between the name plate and the page number. */
  pages: Box[];
  /** The strip for each leaf's page number. */
  feet: Box[];
  /** The room for the name plate, which lies in its middle. */
  plate: Box;
  clasp: Box;
  /** Where a press turns back and on, at the lower corners. */
  back: Box;
  on: Box;
  ribbon: Box;
}

/** Room from which two leaves show, the widest a leaf gets, and the tallest the book, but in a tall window. */
const PAIR = 380, LEAF_W = 254, BOOK_H = 336;
const PLATE_H = 22;

/** `alone`: the entry has a single page. `zoom`: how much larger than usual its text is. */
export function bookLayout(W: number, H: number, { phone, alone, zoom }: { phone: boolean; alone: boolean; zoom: number }): BookLayout {
  const fit = phone ? SMALL : WIDE, side = phone ? 2 : 10, over = phone ? 2 : 8, below = phone ? 2 : 11;
  const { cover, stack, edge, gutter } = fit;
  const room = W - side * 2, two = !phone && room >= PAIR && !alone;
  const w = Math.min(room, two ? (LEAF_W + cover + stack) * 2 : Math.round(LEAF_W * zoom) + cover * 2 + stack), h = Math.min(H - over - below, phone ? H : Math.max(BOOK_H, Math.round(H * 0.55)));
  const frame = { x: Math.floor((W - w) / 2), y: over + Math.floor((H - over - below - h) / 2), w, h }, split = two ? Math.floor(w / 2) : 0;
  const leaves = leavesIn(w, h, split, fit).map((b) => ({ ...b, x: b.x + frame.x, y: b.y + frame.y }));
  const foot = phone ? 22 : 15, claspSize = phone ? 21 : 17;
  const plateY = phone ? frame.y + 2 : frame.y - 4, top = Math.max(plateY + PLATE_H, leaves[0].y + claspSize + 1) + 2;
  const last = leaves[leaves.length - 1];
  const across = leaves.map((b, i): [number, number] => (two && !i ? [b.x + edge + 1, b.w - edge - 1 - gutter] : [b.x + gutter, b.w - gutter - edge - 1]));
  const bottom = last.y + last.h - edge - foot;
  const clasp = { x: last.x + last.w - edge - claspSize + (phone ? 2 : 3), y: phone ? frame.y + 3 : last.y + 2, w: claspSize, h: claspSize };
  const turn = { w: phone ? 54 : 40, h: foot + edge + 3 }, turnY = last.y + last.h - turn.h;
  const start = frame.x + (phone ? 1 : 0);
  return {
    fit, frame, split, leaves, clasp,
    pages: across.map(([x, width]) => ({ x, y: top, w: width, h: bottom - top })),
    feet: across.map(([x, width]) => ({ x, y: bottom, w: width, h: foot })),
    plate: two ? { x: frame.x + 40, y: plateY, w: w - 80, h: PLATE_H } : { x: start, y: plateY, w: clasp.x - 2 - start, h: PLATE_H },
    back: { x: leaves[0].x, y: turnY, ...turn }, on: { x: last.x + last.w - turn.w, y: turnY, ...turn },
    ribbon: { x: (two ? last.x : leaves[0].x) + (phone ? 2 : 4), y: leaves[0].y - 1, w: phone ? 5 : 6, h: frame.y + h - leaves[0].y + 1 + (phone ? -1 : 9) },
  };
}
