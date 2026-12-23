// Where things of the map go, in GUI pixels. No browser.

import type { Entry, Tab } from './model.ts';

/** A column's and a row's size, as in the game. */
export const CELL = 24;
/** A tab's button at the side of the frame. */
export const TAB = 24;

export const centreOf = (e: { col: number; row: number }): [number, number] => [e.col * CELL + CELL / 2, e.row * CELL + CELL / 2];
export const cellAt = (x: number, y: number): [number, number] => [Math.floor(x / CELL), Math.floor(y / CELL)];

/** The map's extent. */
export const areaOf = ({ area }: Tab) => ({ x: area.x0 * CELL, y: area.y0 * CELL, w: (area.x1 - area.x0 + 1) * CELL, h: (area.y1 - area.y0 + 1) * CELL });

/** Where a tab opens: its middle, or where most of its entries are along a side that doesn't fit the view. */
export function startOf(tab: Tab, viewW: number, viewH: number): [number, number] {
  const a = areaOf(tab);
  const mean = (i: 0 | 1) => tab.entries.reduce((n, e) => n + centreOf(e)[i], 0) / Math.max(1, tab.entries.length);
  return [a.w <= viewW ? a.x + a.w / 2 : mean(0), a.h <= viewH ? a.y + a.h / 2 : mean(1)];
}

export type Shape = 'plain' | 'round' | 'secondary';
export const shapeOf = (e: Entry): Shape => (e.flags.includes('round') ? 'round' : e.flags.includes('secondary') ? 'secondary' : 'plain');

/** The one mark for how the game keeps an entry from sight. */
export const secretOf = (e: Entry) => (['lost', 'hidden', 'concealed'] as const).find((f) => e.flags.includes(f)) ?? null;

export interface TabSlot {
  tab: number;
  side: 0 | 1;
  /** Which one from the top. */
  row: number;
}
export interface TabSlots {
  pages: number;
  page: number;
  slots: TabSlot[];
  /** Buttons at each side; with several pages the last place of a side turns the page. */
  perSide: number;
}

/** The tabs down both sides, half on each when all fit, else in as many pages as the height asks for. */
export function tabSlots(count: number, height: number, page: number): TabSlots {
  const room = Math.max(2, Math.floor(height / TAB));
  const perSide = count <= room * 2 ? room : room - 1;
  const pages = Math.max(1, Math.ceil(count / (perSide * 2)));
  const now = Math.min(pages - 1, Math.max(0, page));
  const slots: TabSlot[] = [];
  const left = pages === 1 ? Math.ceil(count / 2) : perSide;
  for (let i = 0; i < perSide * 2 && now * perSide * 2 + i < count; i++) slots.push({ tab: now * perSide * 2 + i, side: i < left ? 0 : 1, row: i < left ? i : i - left });
  return { pages, page: now, slots, perSide };
}

/** What a tab's button needs besides its name, and the frame's header besides the open tab's: icons, search field, margins. */
const BESIDE_NAME = 29, BESIDE_TITLE = 190;

/**
 * How wide the tabs at each side are, from the widths of their names: as wide as the longest there, on whichever page
 * of tabs, so that turning those doesn't move the map. Icons alone when the frame would get less than half the
 * window, or couldn't show a tab's name beside the search field.
 */
export function tabWidths(names: readonly number[], width: number, height: number): { named: boolean; sides: [number, number] } {
  const sides: [number, number] = [TAB, TAB];
  for (let page = 0, pages = 1; page < pages; page++) {
    const s = tabSlots(names.length, height, page);
    pages = s.pages;
    for (const { tab, side } of s.slots) sides[side] = Math.max(sides[side], names[tab] + BESIDE_NAME);
  }
  const frame = width - sides[0] - sides[1] - 4;
  const named = frame * 2 >= width && frame >= Math.max(...names) + BESIDE_TITLE;
  return { named, sides: named ? sides : [TAB, TAB] };
}

/** The mouse position that has the tooltip code put a box of this size beside an entry, inside the window. */
export function boxAt(entry: { x: number; y: number; size: number }, w: number, h: number, W: number, H: number): [number, number] {
  // The box is drawn 12 to the right of the mouse and 12 above it, with a border of 4.
  const x = Math.max(4, Math.min(entry.x + entry.size / 2 - w / 2, W - w - 5));
  const below = entry.y + entry.size + 6;
  const y = below + h + 4 <= H ? below : Math.max(4, entry.y - h - 6);
  return [Math.floor(x) - 12, Math.floor(y) + 12];
}
