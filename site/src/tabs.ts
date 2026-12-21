// The tab bar's rules, free of the browser: which tabs it lists, where E goes, how a tab is brought
// back to the front, and how the tabs fit the window.

import { booksWithData, type BookId } from './routes.ts';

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

/** Tabs side by side from the left, in `scale`; short names, then a smaller scale, when they don't fit. */
export function fitTabs(labels: readonly TabLabel[], width: number, scale: number, textWidth: (s: string) => number, pad = 5) {
  for (let k = scale; ; k--) {
    const avail = Math.floor(width / k);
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
