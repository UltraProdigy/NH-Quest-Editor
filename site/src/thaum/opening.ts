// The page an entry opens on, which the game's book doesn't have: what the index says of it, with links.

import { drawString } from '../gui/font.ts';
import { splitString } from '../gui/text.ts';
import { itemsReady } from '../itemKeys.ts';
import { drawEntry, drawPicture, iconKey } from './art.ts';
import { button, DIM, gap, heading, link, text, type Block, type PageEnv } from './leaf.ts';
import type { Entry } from './model.ts';
import { childrenOf, entriesAt, missingText } from './pages.ts';
import { aspectCell, aspectLine } from './parts.ts';
import { MARKS } from './pictures.ts';
import { aspectsOf } from './tip.ts';

/** Links listed before the rest waits for a click. */
const LISTED = 8;
const NAME_X = 34;

function head(env: PageEnv): Block {
  const { book, entry: e } = env;
  const name = splitString(e.name, env.width - NAME_X, true);
  const tab = splitString(book.tabs[e.tab].name, env.width - NAME_X, true);
  const h = Math.max(32, (name.length + tab.length) * 10 + 8);
  const item = () => (e.icon && itemsReady ? iconKey(e.icon) : null);
  return {
    h,
    draw(gfx) {
      drawEntry(gfx, book, e, 14, 15, { over: false, marked: false });
      name.forEach((l, i) => drawString(gfx, l, NAME_X, 2 + i * 10, 0xffffffff, true));
      tab.forEach((l, i) => drawString(gfx, l, NAME_X, 4 + (name.length + i) * 10, env.accent));
    },
    at(mx, my) {
      const key = mx >= 3 && mx < 25 && my >= 4 && my < 26 ? item() : null;
      return key ? { item: key } : null;
    },
  };
}

function aspects(env: PageEnv): Block[] {
  const list = aspectsOf(env.book, env.entry);
  if (!list.length) return [];
  const cell = aspectCell(list);
  const cols = Math.min(3, Math.max(1, Math.floor(env.width / cell)));
  const rows: Block[] = [heading('Aspects', env)];
  for (let i = 0; i < list.length; i += cols) {
    const line = aspectLine(env.book, list.slice(i, i + cols), cell);
    rows.push({ h: 11, draw: (gfx) => line.draw(gfx, 0, 1) });
  }
  return [...rows, gap(6)];
}

function links(name: string, list: Entry[], env: PageEnv): Block[] {
  if (!list.length) return [];
  const all = env.whole.has(name) || list.length <= LISTED + 2;
  return [
    heading(name, env), ...(all ? list : list.slice(0, LISTED)).map((e) => link(e, env)),
    ...(all ? [] : [button(`Show all ${list.length}`, env, () => {
      env.whole.add(name);
      env.refresh();
    })]),
    gap(6),
  ];
}

export function openingPage(env: PageEnv): Block[] {
  const { book, entry: e, body } = env;
  const out: Block[] = [head(env), gap(4)];
  const from = e.from ? book.byKey.get(e.from) : undefined;
  if (from) out.push(link(from, env, 'Copied from'), gap(4));
  if (body?.words) out.push(text(body.words, env), gap(6));
  if (env.failed) out.push(text('Its pages could not load.', env), button('Try again', env, env.retry), gap(6));
  else if (!body) out.push(text('Loading its pages...', env, DIM), gap(6));
  else if (missingText(body)) out.push(text(missingText(body), env, DIM), gap(6));
  out.push(...aspects(env));
  if (e.warp) {
    out.push({
      h: 14,
      draw(gfx) {
        drawPicture(gfx, MARKS.warp, 1, 2, 7, 0xffff7bf0);
        drawString(gfx, `Warp: ${e.warp}`, 12, 2, 0xffff9df4);
      },
    }, gap(4));
  }
  const parents = entriesAt(book, e.parents);
  out.push(
    ...links('Needs', parents, env),
    ...links('Also needs, unseen in the game', entriesAt(book, e.hiddenParents).filter((p) => !parents.includes(p)), env),
    ...links('Leads to', childrenOf(book, e), env),
  );
  return out;
}
