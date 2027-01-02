// The recipe window on phones: across the whole screen, at the largest scale that fits the recipe, with
// arrows big enough for a thumb. Upright, the pages' are at the bottom and the machine's blocks in a row
// above them; on its side, they run down both edges, with the blocks beside the recipe.

import type { Rect } from './draw.ts';

/** Room for the window's outline, and its border. */
const EDGE = 2, BORDER = 5;
/** How far down the window starts, under its tabs. */
const TOP = 25;
const SLOT = 18;
const ARROW = 32, SMALL = 22, RAIL = 26, CORNER = 36, PLATE = 12;
/** What most recipes need: smaller ones keep its scale, so the buttons stay put between machines. */
const USUAL = 143, MOST = 150;
/** A recipe's own buttons: the least they measure, how wide they are in a row, and the space between them. */
const ACT = 18, ACT_W = 30, GAP = 3;
/** CSS pixels: a button's height, and the least a GUI pixel takes. */
const TAP = 42, READABLE = 1.5;

export interface PhoneLayout {
  wide: boolean;
  window: Rect;
  tabs: Rect;
  types: [Rect, Rect];
  type: Rect;
  pages: [Rect, Rect];
  page: Rect;
  search: Rect;
  sort: Rect | null;
  recipes: Rect;
  catalysts: { rect: Rect; cols: number; rows: number } | null;
  /** How tall a recipe's own buttons are. */
  act: number;
}

export const barHeight = (scale: number, dpr: number) => Math.max(20, Math.round((TAP * dpr) / scale));

/** `catalysts`: how many there are; `sort`: whether there is a button for favourites first. */
export function phoneLayout(W: number, H: number, bar: number, catalysts: number, sort: boolean): PhoneLayout {
  const wide = W > H;
  const window = { x: EDGE, y: TOP, w: W - EDGE * 2, h: H - TOP - EDGE };
  const l = window.x + BORDER, r = window.x + window.w - BORDER, bottom = window.y + window.h - BORDER;
  const y = window.y + BORDER, act = Math.max(ACT, Math.trunc((bar * 6) / 7));
  if (wide) {
    const top = y + PLATE + 2, h = bottom - top;
    const split = l + Math.trunc((r - l) * 0.6);
    const rows = Math.max(1, Math.trunc(h / SLOT)), cols = catalysts > rows ? 2 : 1;
    const cat = catalysts ? { rect: { x: l + RAIL + 2, y: top, w: cols * SLOT, h: Math.min(rows, catalysts) * SLOT }, cols, rows } : null;
    const x = cat ? cat.rect.x + cat.rect.w + 2 : l + RAIL + 2;
    const side = r - RAIL - 2 - SMALL;
    return {
      wide, window,
      tabs: { x: CORNER + 2, y: 0, w: W - (CORNER + 2) * 2, h: TOP },
      types: [{ x: 0, y: 0, w: CORNER, h: TOP - 2 }, { x: W - CORNER, y: 0, w: CORNER, h: TOP - 2 }],
      type: { x: l, y, w: split - l - 2, h: PLATE },
      pages: [{ x: l, y: top, w: RAIL, h }, { x: r - RAIL, y: top, w: RAIL, h }],
      page: { x: split, y, w: r - split, h: PLATE },
      search: { x: side, y: top, w: SMALL, h: SMALL },
      sort: sort ? { x: side, y: top + SMALL + 4, w: SMALL, h: SMALL } : null,
      recipes: { x, y: top, w: side - 2 - x, h },
      catalysts: cat, act,
    };
  }
  const py = bottom - bar, end = r - ARROW - 2 - (sort ? SMALL + 2 : 0);
  const cols = Math.max(1, Math.trunc((r - l) / SLOT));
  const cat = catalysts ? { rect: { x: l + Math.trunc((r - l - cols * SLOT) / 2), y: py - 2 - SLOT, w: cols * SLOT, h: SLOT }, cols, rows: 1 } : null;
  const top = y + bar + 2;
  return {
    wide, window,
    tabs: { x: 1, y: 0, w: W - 2, h: TOP },
    types: [{ x: l, y, w: ARROW, h: bar }, { x: r - ARROW, y, w: ARROW, h: bar }],
    type: { x: l + ARROW + 2, y, w: r - l - (ARROW + 2) * 2, h: bar },
    pages: [{ x: l, y: py, w: ARROW, h: bar }, { x: r - ARROW, y: py, w: ARROW, h: bar }],
    page: { x: l + ARROW + SMALL + 4, y: py, w: end - l - ARROW - SMALL - 4, h: bar },
    search: { x: l + ARROW + 2, y: py, w: SMALL, h: bar },
    sort: sort ? { x: end + 2, y: py, w: SMALL, h: bar } : null,
    recipes: { x: l, y: top, w: r - l, h: (cat ? cat.rect.y : py) - 2 - top },
    catalysts: cat, act,
  };
}

/** On its side, the buttons beside a recipe `h` tall: in a column, or in a row when it is too short. */
const wideStack = ({ act }: PhoneLayout, h: number) => {
  const column = h >= 3 * act + 2 * GAP;
  return { column, w: (column ? 1 : 3) * (act + GAP) };
};

/**
 * Upright, the room under a recipe `h` tall for its buttons. None where that would push a recipe
 * that fits the screen off it, or on a screen with no room to spare: they go over its right edge.
 */
export const actionRow = (l: PhoneLayout, h: number) =>
  !l.wide && l.recipes.h >= USUAL + l.act + 2 && (h + l.act + 2 <= l.recipes.h || h > l.recipes.h) ? l.act + 2 : 0;

/** How far left of the middle a recipe `w` wide goes, for its buttons beside it. */
export const actionShift = (l: PhoneLayout, w: number, h: number) =>
  l.wide ? Math.trunc(Math.max(0, Math.min(wideStack(l, h).w, l.recipes.w - w)) / 2) : 0;

/** The three buttons of a recipe at (x, y), w x h: share, favourite and bookmark. */
export function actionRects(l: PhoneLayout, x: number, y: number, w: number, h: number): [Rect, Rect, Rect] {
  const { act } = l, end = l.recipes.x + l.recipes.w, at = [0, 1, 2];
  const rects = (f: (i: number) => Rect) => at.map(f) as [Rect, Rect, Rect];
  if (l.wide) {
    const { column, w: room } = wideStack(l, h), left = Math.min(x + w + GAP, end - room + GAP);
    return rects((i) => ({
      x: left + (column ? 0 : 2 - i) * (act + GAP), y: y + h - act - (column ? i : 0) * (act + GAP), w: act, h: act,
    }));
  }
  const right = Math.min(x + w, end);
  if (actionRow(l, h)) return rects((i) => ({ x: right - ACT_W - i * (ACT_W + GAP), y: y + h + 1, w: ACT_W, h: act }));
  const rows = Math.max(1, Math.min(3, Math.trunc((h + 2) / (act + 2))));
  return rects((i) => ({ x: end - act - Math.trunc(i / rows) * (act + 2), y: y + h - act - (i % rows) * (act + 2), w: act, h: act }));
}

/**
 * Device pixels per GUI pixel on a W x H canvas for recipes `w` wide and at most `h` tall: the largest
 * that shows one whole. Those too tall at any readable scale are scrolled at the usual one.
 */
export function phoneScale(W: number, H: number, dpr: number, w: number, h: number, catalysts: number): number {
  const least = Math.max(1, Math.ceil(READABLE * dpr));
  const fits = (s: number, need: number) => {
    const gw = Math.floor(W / s), gh = Math.floor(H / s);
    const l = phoneLayout(gw, gh, barHeight(s, dpr), catalysts, true), { wide, recipes } = l;
    // Upright, a wide recipe may cover the window's border.
    return recipes.h >= need && (wide ? recipes.w - wideStack(l, h).w : gw - 6) >= w;
  };
  for (const need of [Math.max(USUAL, h), Math.min(MOST, Math.max(USUAL, h)), 0]) {
    for (let s = Math.ceil(4 * dpr); s >= least; s--) if (fits(s, need)) return s;
  }
  // Too wide for that: smaller, rather than cut off.
  for (let s = least - 1; s > 1; s--) if (fits(s, 0)) return s;
  return 1;
}
