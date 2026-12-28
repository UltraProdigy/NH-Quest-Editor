// The tab bar's rules, free of the browser: which tabs it lists, where E goes, how a tab is brought
// back to the front, and how the tabs fit the window.

import { booksWithData, ROUTES, type BookId, type RouteTable } from './routes.ts';

/** The tabs the bar lists: those with data for the version shown and a reader on the site. */
export const barTabs = (listed: readonly string[] | undefined, hasReader: (id: BookId) => boolean) => booksWithData(listed).filter(hasReader);

/** The last book looked at (the questbook counts as one): where E goes from NEI. */
export class TabMemory {
  last: BookId = 'questbook';
  seen(id: BookId) {
    if (id !== 'nei') this.last = id;
  }
  /** Where E goes from a screen of tab `now`: NEI from a book, the last book from NEI. */
  eTarget(now: BookId, shown: readonly BookId[]): BookId {
    if (now !== 'nei') return 'nei';
    return shown.includes(this.last) ? this.last : 'questbook';
  }
}

/**
 * Sets the tab compare opens on: NEI's recipes when opened from NEI. Opened from elsewhere it keeps
 * the tab last picked there, which is the quests again if NEI chose the tab since.
 */
export function compareStart(ui: { tab: string; byNei?: boolean }, from: BookId) {
  if (from === 'nei') {
    ui.tab = 'recipes';
    ui.byNei = true;
  } else if (ui.byNei) {
    ui.tab = 'quests';
    ui.byNei = false;
  }
}

/** A history entry's state: how deep it is, and the route of the screen under it. */
export interface HistoryState {
  depth: number;
  under?: string;
}

/** The NEI page (a recipe or usage route) an entry's screen was opened over, to reopen it under settings on a reload. */
export function neiPageUnder(state: unknown, table: RouteTable = ROUTES): string | null {
  const under = (state as Partial<HistoryState> | null)?.under;
  if (typeof under !== 'string' || !under.startsWith('#/')) return null;
  const page = under.slice(2).split('/')[0];
  return page !== 'nei' && Object.hasOwn(table, page) && table[page].book === 'nei' && under.split('/').length > 2 ? under : null;
}

interface Linked {
  parent: Linked | null;
}

/**
 * Brings the topmost run of screens of tab `id` under `top` to the front, over `top`, as it was
 * left; the screens that were over it close up. Returns the screen to show: `top` when it is in the
 * tab already, null when the tab is not open (so it opens fresh).
 */
export function bringToFront<T extends Linked>(top: T, tabOf: (s: T) => BookId, id: BookId): T | null {
  const chain: T[] = [];
  for (let s: T | null = top; s; s = s.parent as T | null) chain.push(s);
  const tabs = chain.map(tabOf);
  const i = tabs.indexOf(id);
  if (i <= 0) return i === 0 ? top : null;
  let j = i;
  while (j + 1 < chain.length && tabs[j + 1] === id) j++;
  chain[i - 1].parent = chain[j + 1] ?? null;
  chain[j].parent = top;
  return chain[i];
}

export interface TabLabel {
  name: string;
  short: string;
}
export interface PlacedTab {
  x: number;
  w: number;
  label: string;
}

/**
 * Tabs side by side from the left, in `scale`; short names, then a smaller scale, when they don't fit.
 * `reserve` GUI pixels at the right are kept free (the share button).
 */
export function fitTabs(labels: readonly TabLabel[], width: number, scale: number, textWidth: (s: string) => number, pad = 5, reserve = 0) {
  for (let k = scale; ; k--) {
    const avail = Math.floor(width / k) - reserve;
    for (const short of [false, true]) {
      let x = 0;
      const tabs: PlacedTab[] = labels.map((l) => {
        const label = short ? l.short : l.name;
        const t = { x, w: textWidth(label) + pad * 2, label };
        x += t.w + 1;
        return t;
      });
      if (x - 1 <= avail || (short && k <= 1)) return { scale: k, tabs };
    }
  }
}
