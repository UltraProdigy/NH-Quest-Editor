// The page an entry opens on, which the game's book doesn't have: what the index says of it, with links.

import { drawString } from '../gui/font.ts';
import { splitString } from '../gui/text.ts';
import { itemsReady } from '../itemKeys.ts';
import { drawPicture } from '../book/draw.ts';
import { iconKey } from '../book/icons.ts';
import { button, column, gap, heading, text, type Block } from '../book/leaf.ts';
import { editable } from '../book/editFrame.ts';
import { drawEntry, INK } from './art.ts';
import { aspectRows, link, say, type PageEnv } from './leaf.ts';
import type { Entry } from './model.ts';
import { childrenOf, entriesAt, piecesOf } from './pages.ts';
import { MARKS } from './pictures.ts';
import { itemOf } from './symbols.ts';

/** Links listed before the rest waits for a click. */
const LISTED = 8;
const NAME_X = 34;

function head(env: PageEnv): Block {
  const { book, entry: e } = env;
  const name = splitString(INK.words!(say(env, 'name', e.name) ?? ''), env.width - NAME_X, true);
  const tab = splitString(book.tabs[e.tab].name, env.width - NAME_X, true);
  const h = Math.max(32, (name.length + tab.length) * 10 + 8);
  const icon = itemOf(e), item = () => (icon && itemsReady ? iconKey(icon, e.plain) : null);
  return {
    h,
    draw(gfx) {
      drawEntry(gfx, book, e, 14, 15, { over: false, marked: false });
      name.forEach((l, i) => drawString(gfx, l, NAME_X, 4 + i * 10, INK.text));
      tab.forEach((l, i) => drawString(gfx, l, NAME_X, 6 + (name.length + i) * 10, env.accent));
    },
    at(mx, my) {
      const key = mx >= 3 && mx < 25 && my >= 4 && my < 26 ? item() : null;
      return key ? { item: key } : null;
    },
  };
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
  const out: Block[] = [editable(head(env), 'name', env), gap(4)];
  const about = say(env, 'about', e.about);
  if (about) out.push(editable(column(piecesOf(about).flatMap((p) => ('text' in p ? [text(`§o${INK.words!(p.text)}`, env, INK.dim)] : []))), 'about', env), gap(6));
  const from = e.from ? book.byKey.get(e.from) : undefined;
  if (from) out.push(link(from, env, 'Copied from'), gap(4));
  if (body?.words) out.push(text(body.words, env), gap(6));
  if (env.other) out.push(button(env.other.title, env, env.other.press), gap(6));
  if (env.failed) out.push(text('Its pages could not load.', env), button('Try again', env, env.retry), gap(6));
  else if (!body) out.push(text('Loading its pages...', env, INK.dim), gap(6));
  out.push(...aspectRows(e, env));
  if (e.warp) {
    out.push({
      h: 14,
      draw(gfx) {
        drawPicture(gfx, MARKS.warp, 1, 2, 7, INK.link);
        drawString(gfx, `Warp: ${e.warp}`, 12, 2, INK.link);
      },
    }, gap(4));
  }
  const parents = entriesAt(book, e.parents);
  out.push(
    ...links('Needs', parents, env),
    ...links('Also needs, hidden in the game', entriesAt(book, e.hiddenParents).filter((p) => !parents.includes(p)), env),
    ...links('Leads to', childrenOf(book, e), env),
  );
  return out;
}
