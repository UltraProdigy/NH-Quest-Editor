// The site's fullscreen item list (the bookmarks button on the item list toggles it): the item panel
// takes the whole screen in place of the inventory and the bookmarks. On until turned off; kept in this browser.

import type { Rect } from './draw.ts';

const KEY = 'nhqe.neiFull.v1';
const SLOT = 18;
const PADDING = 2;
const BUTTON = 20;
const MARGIN = 2;
const SEARCH_MAX = 172;
const TOP_W = 150, TOP_H = 16;

type Store = Pick<Storage, 'getItem' | 'setItem'>;
const storage = (): Store | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

export function loadFull(s: Store | null = storage()): boolean {
  try {
    return (s?.getItem(KEY) ?? '1') === '1';
  } catch {
    return true;
  }
}

export function saveFull(on: boolean, s: Store | null = storage()) {
  try {
    s?.setItem(KEY, on ? '1' : '0');
  } catch {
    // storage blocked: the choice lasts for this visit
  }
}

let full: boolean | null = null;
export const neiFull = () => (full ??= loadFull());
export function toggleNeiFull(s?: Store | null) {
  full = !neiFull();
  saveFull(full, s === undefined ? storage() : s);
  return full;
}

export interface FullLayout {
  panel: Rect;
  options: Rect;
  toggle: Rect;
  search: Rect;
  quantity: Rect;
  /** The mode button on top (in the subsets button's place). */
  top: Rect;
  /** On phones, the page buttons, beside the others and not over the items. */
  pages?: { prev: Rect; next: Rect; groups: Rect; label: [number, number] };
}

const NOWHERE: Rect = { x: -1, y: -1, w: 0, h: 0 };

/**
 * The same for a phone: the search across the top, out of the keyboard's way, and the buttons in reach at
 * the bottom; on its side, all in one row at the bottom. The quantity, for bookmarks, is away.
 */
export function phoneFullLayout(W: number, H: number): FullLayout {
  const h = 26, y = H - h - MARGIN, arrow = 38;
  const options = { x: MARGIN, y, w: h, h }, toggle = { x: MARGIN * 2 + h, y, w: h, h };
  const next = { x: W - MARGIN - arrow, y, w: arrow, h }, groups = { x: next.x - MARGIN - h, y, w: h, h };
  // By the width alone: a keyboard leaves an upright screen wider than tall.
  const wide = W >= 340, label = 46;
  const prev = { x: wide ? groups.x - label - arrow : toggle.x + toggle.w + MARGIN, y, w: arrow, h };
  const left = toggle.x + toggle.w + MARGIN;
  const search = wide ? { x: left, y, w: prev.x - MARGIN - left, h } : { x: MARGIN, y: MARGIN, w: W - MARGIN * 2, h };
  const py = wide ? MARGIN : search.y + h + MARGIN;
  return {
    panel: { x: PADDING, y: py, w: W - PADDING * 2, h: y - MARGIN - py },
    options, toggle, search, quantity: NOWHERE, top: NOWHERE,
    pages: { prev, next, groups, label: [Math.trunc((prev.x + arrow + groups.x) / 2), y + 9] },
  };
}

/**
 * A W x H screen with the item panel across it: the bottom row keeps the options and toggle buttons
 * at the left, the search field centred and the quantity widget at the right; the mode button is on
 * top and the panel fills the rest.
 */
export function fullLayout(W: number, H: number): FullLayout {
  const y = H - BUTTON - MARGIN;
  const options = { x: MARGIN, y, w: BUTTON, h: BUTTON };
  const toggle = { x: MARGIN + BUTTON + MARGIN, y, w: BUTTON, h: BUTTON };
  const qw = Math.min(6 * SLOT, Math.max(3 * BUTTON, Math.trunc((W - 48) / 3)));
  const quantity = { x: W - PADDING - qw, y, w: qw, h: BUTTON };
  const left = toggle.x + toggle.w + MARGIN, right = quantity.x - MARGIN;
  const sw = Math.max(0, Math.min(SEARCH_MAX, right - left));
  const sx = Math.max(left, Math.min(right - sw, Math.trunc((W - sw) / 2)));
  const tw = Math.min(TOP_W, W - MARGIN * 2), top = { x: Math.trunc((W - tw) / 2), y: MARGIN, w: tw, h: TOP_H };
  const py = top.y + top.h + MARGIN;
  return {
    panel: { x: PADDING, y: py, w: Math.max(SLOT, W - PADDING * 2), h: Math.max(SLOT, y - MARGIN - py) },
    top,
    options,
    toggle,
    search: { x: sx, y, w: sw, h: BUTTON },
    quantity,
  };
}
