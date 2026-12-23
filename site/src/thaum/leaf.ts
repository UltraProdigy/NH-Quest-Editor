// What a page of the Thaumonomicon is made with besides the books' shared blocks: links to entries and aspects.

import type { Tooltip } from '../gui/core.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { BRIGHT, DIM, gap, heading, LINK, type Block, type Room } from '../book/leaf.ts';
import { trim } from '../book/parts.ts';
import { drawIcon } from './art.ts';
import type { Book, Entry } from './model.ts';
import type { Body, Page } from './pages.ts';
import { aspectCell, aspectLine } from './parts.ts';
import { aspectOf, aspectsOf } from './tip.ts';

/** Which of a page's recipes shows: `at` is where they start from while they go round, or the one they stand still at. */
export interface Turn {
  still: boolean;
  at: number;
}

/** What drawing a page may use. */
export interface PageEnv extends Room {
  book: Book;
  entry: Entry;
  /** Null until the pages have loaded. */
  body: Body | null;
  failed: boolean;
  open: (e: Entry) => void;
  retry: () => void;
  /** The box over an entry. */
  tip: (e: Entry) => Tooltip;
  /** Lists shown whole. */
  whole: Set<string>;
  turns: Map<Page, Turn>;
  refresh: () => void;
}

/** An entry to go to, after `before`; one without pages only has its box. */
export function link(e: Entry, env: PageEnv, before = ''): Block {
  const x = before ? stringWidth(before) + 4 : 0;
  // The tab's name is cut only when the entry's own needs the room.
  const spare = env.width - x - 23 - stringWidth(e.plain);
  const tab = e.tab === env.entry.tab ? '' : trim(env.book.tabs[e.tab].name, Math.max(spare, (env.width - x) * 0.4));
  const tx = env.width - (tab ? stringWidth(tab) : 0);
  const name = trim(e.plain, tx - x - 17 - (tab ? 6 : 0));
  const on = (mx: number, my: number) => mx >= x && mx < env.width && my >= 0 && my < 14;
  return {
    h: 14,
    draw(gfx, mx, my) {
      if (e.pages && on(mx, my)) gfx.fill(x - 2, 0, env.width - x + 4, 14, 0x24ffffff);
      if (before) drawString(gfx, before, 0, 3, DIM);
      drawIcon(gfx, env.book, e, x, 1, 12);
      drawString(gfx, name, x + 16, 3, e.pages ? LINK : BRIGHT);
      if (tab) drawString(gfx, tab, tx, 3, 0xff7d8494);
    },
    at: (mx, my) => (on(mx, my) ? { tip: env.tip(e), press: e.pages ? () => env.open(e) : undefined } : null),
  };
}

/** Aspects with their names and amounts, under a heading. */
export function aspectRows(of: { aspects?: Record<string, number> }, env: PageEnv): Block[] {
  const list = aspectsOf(env.book, of);
  if (!list.length) return [];
  const cell = aspectCell(list);
  const cols = Math.min(3, Math.max(1, Math.floor(env.width / cell)));
  const rows: Block[] = [heading('Aspects', env)];
  for (let i = 0; i < list.length; i += cols) {
    const some = list.slice(i, i + cols), line = aspectLine(env.book, some, cell);
    rows.push({
      h: 11, draw: (gfx) => line.draw(gfx, 0, 1),
      at(mx) {
        const a = some[Math.floor(mx / cell)]?.[0];
        return a ? { tip: [`§f${a.name}`, a.parts?.length ? `§7${a.parts.map((t) => aspectOf(env.book, t).name).join(' + ')}` : '§7Primal aspect'] } : null;
      },
    });
  }
  return [...rows, gap(6)];
}
