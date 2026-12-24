// What the pages show: our first page, which the game's book doesn't have, and the pages behind it.

import type { Gfx } from '../gui/core.ts';
import { drawString } from '../gui/font.ts';
import { splitString } from '../gui/text.ts';
import { itemsReady } from '../itemKeys.ts';
import { handlerList } from '../nei/data.ts';
import { drawSheet, type Sheet } from '../book/grow.ts';
import { button, gap, heading, text, type Block, type Lie, type Room } from '../book/leaf.ts';
import { stackRow, whatOf } from '../book/stacks.ts';
import { iconKey } from '../book/icons.ts';
import type { Turn } from '../book/recipe.ts';
import { drawEntry, drawMark, iconOf, INK, KIND_COLOR, own, ownUrl, pageUrl } from './art.ts';
import { kindOf, type Book, type Entry } from './model.ts';
import { KINDS, leavesOf, missingText, paperText, type Body, type Leaf, type Page } from './pages.ts';
import { contents, pictureOf } from './recipePage.ts';
import { picturesOf } from './stages.ts';

export interface PageEnv extends Room {
  book: Book;
  entry: Entry;
  /** Null until the pages have loaded. */
  body: Body | null;
  failed: boolean;
  /** Whether all the items that lead here are listed. */
  whole: boolean;
  showWhole: () => void;
  /** Which recipe shows on pages with several. */
  turns: Map<Page, Turn>;
  retry: () => void;
  /** How much of a page shows at once. */
  height?: number;
  /** The way to the other book's entry on the same item. */
  other?: { title: string; press: () => void } | null;
}

/** Items listed before the rest waits for a click. */
const LISTED = 8;
const NAME_X = 28;
/** A text of the book, in colours that can be read on its paper. */
const written = (s: string) => INK.words!(paperText(s));

function head({ book, entry: e, width, accent }: PageEnv): Block {
  const { key, name } = book.categories[e.cat];
  const lines = splitString(INK.words!(e.name), width - NAME_X, true), under = splitString(name, width - NAME_X, true);
  return {
    h: Math.max(26, (lines.length + under.length) * 10 + 6),
    draw(gfx) {
      drawEntry(gfx, e, key, 2, 3, 18);
      lines.forEach((l, i) => drawString(gfx, l, NAME_X, 2 + i * 10, INK.text));
      under.forEach((l, i) => drawString(gfx, l, NAME_X, 4 + (lines.length + i) * 10, accent));
    },
    at(mx, my) {
      const icon = mx >= 0 && mx < 22 && my >= 0 && my < 24 && itemsReady ? iconOf(e) : null;
      const item = icon && iconKey(icon, e.plain);
      return item ? { item } : null;
    },
  };
}

function facts(env: PageEnv): Block[] {
  const { entry: e } = env, kind = kindOf(e);
  const lines = kind ? splitString(kind.name, env.width - 11, true) : [];
  return [
    ...(kind ? [{
      h: lines.length * 10 + 2,
      draw(gfx) {
        drawMark(gfx, kind.id, 0, 0);
        lines.forEach((l, i) => drawString(gfx, l, 11, i * 10, KIND_COLOR[kind.id]));
      },
    } satisfies Block] : []),
    ...(e.addon ? [text(`From ${e.addon}`, env, INK.dim), gap(2)] : []),
  ];
}

/** The items whose entry this is, in the game too. */
function leading(env: PageEnv): Block[] {
  const items = Object.keys(env.entry.items);
  if (!items.length) return [];
  const title = heading('Items that lead here', env);
  if (!itemsReady) return [title, text('Loading the items...', env, INK.dim)];
  // They are asked for once a visit.
  if (!handlerList().length) return [title, text('NEI\'s items could not load.', env), button('Try again', env, () => location.reload())];
  const all = items.map((i) => whatOf(i, {})!), known = all.filter((w) => !w.glyph), lost = all.length - known.length;
  const some = env.whole || known.length <= LISTED + 2 ? known : known.slice(0, LISTED);
  return [
    title, gap(2), ...some.map((w) => stackRow(w, env)),
    ...(some.length < known.length ? [button(`Show all ${known.length}`, env, env.showWhole)] : []),
    ...(lost ? [gap(2), text(`${lost} ${known.length ? 'more ' : ''}${lost === 1 ? 'isn\'t' : 'aren\'t'} in the site's item list.`, env, INK.dim)] : []),
  ];
}

function openingPage(env: PageEnv): Block[] {
  const { entry: e, body } = env;
  const out: Block[] = [head(env), gap(2)];
  if (e.tagline) out.push(text(`§o${written(e.tagline)}`, env, INK.dim), gap(4));
  const known = facts(env);
  if (known.length) out.push(...known, gap(2));
  if (env.other) out.push(button(env.other.title, env, env.other.press), gap(6));
  if (env.failed) out.push(text('Its pages could not load.', env), button('Try again', env, env.retry), gap(6));
  else if (!body) out.push(text('Loading its pages...', env, INK.dim), gap(6));
  else if (missingText(body)) out.push(text(missingText(body), env, INK.dim), gap(6));
  return [...out, ...leading(env), ...(body && (e.tagline || leavesOf(body).some((l) => l.page?.text)) ? credit(env) : [])];
}

/** Whose words the entry has. */
function credit(env: PageEnv): Block[] {
  const { source } = env.entry;
  if (!source) return [];
  return [
    gap(8), text(`Text by ${source.author} (${source.name}), reformatted for the web.`, env, INK.dim),
    button(source.license, env, () => void window.open(source.licenseUrl, '_blank', 'noopener')),
  ];
}

function gamePage(page: Page, env: PageEnv): Block[] {
  const says = page.text ? [text(written(page.text), env, INK.text)] : [];
  if (!Object.hasOwn(KINDS, page.t)) return says;
  const shown = pictureOf(page, env);
  return [
    ...(shown ? [] : [text(KINDS[page.t], env, env.accent, true), gap(6)]), ...(page.top ? [text(written(page.top), env), gap(6)] : []),
    ...(shown ? [shown] : contents(page, env)), ...(says.length ? [gap(8), ...says] : []),
  ];
}

export function blocksOf(leaf: Leaf, env: PageEnv): Block[] {
  try {
    return leaf.page ? gamePage(leaf.page, env) : openingPage(env);
  } catch (e) {
    console.error('Lexica Botania page:', env.entry.key, leaf.number, e);
    return [text('This page can\'t be shown.', env)];
  }
}

// ---------------------------------------------------------------- pictures

/** The files a page shows, to be there before it does. */
export const picturesFor = ({ page }: Leaf, book: Book): (string | undefined)[] => (page ? [pageUrl(page.pic), ...picturesOf(page.t).map((n) => ownUrl(book, n))] : []);

/** The sheet that lore is written on, in paper.png; its seal stays in the corner. */
const LORE: Sheet = { x: { start: [12, 30], middle: [42, 60], end: [102, 36] }, y: { start: [8, 30], middle: [38, 90], end: [128, 44] } };
const PAD = 5;
export function lieOf({ page }: Leaf, book: Book): Lie & { pad: number } {
  const img = page?.t === 'lore' ? own(book, 'paper') : null;
  if (!img) return { pad: PAD };
  return { pad: 14, foot: 12, under: (gfx: Gfx, w, h) => drawSheet(gfx, img, LORE, { x: 1, y: 1, w: w - 7, h: h - 2 }) };
}
