// The site's tabs (the questbook, NEI and the books): which ones there are, and going from one to
// another. A tab is listed once it has a reader (installBooks) and the version shown ships its data,
// so one without data shows nowhere.

import type { Screen } from './gui/screen.ts';
import type { GuiTexture } from './gui/theme.ts';
import type { ItemRef } from './lib/model.ts';
import { booksWithData, ROUTES, type BookId, type RouteTable } from './routes.ts';
import { routeParts } from './address.ts';
import { version } from './version.ts';

/** Each tab's name and the item that stands for it. */
export const BOOKS: Record<BookId, { name: string; item: ItemRef }> = {
  questbook: { name: 'Questbook', item: { id: 'questbook:ItemQuestBook', dmg: 0, n: 1 } },
  nei: { name: 'NEI', item: { id: 'minecraft:crafting_table', dmg: 0, n: 1 } },
  guide: { name: 'GuideNH', item: { id: 'guidenh:guide', dmg: 0, n: 1 } },
  thaumonomicon: { name: 'Thaumonomicon', item: { id: 'Thaumcraft:ItemThaumonomicon', dmg: 0, n: 1 } },
  lexica: { name: 'Lexica Botania', item: { id: 'Botania:lexicon', dmg: 0, n: 1 } },
};

/** Opens a tab's first screen over another. */
type Reader = (from: Screen) => void;
const readers: Partial<Record<BookId, Reader>> = {};
export const installBooks = (r: Partial<Record<BookId, Reader>>) => void Object.assign(readers, r);

/** The tabs the version shown has data and a reader for. */
export const shownBooks = () => booksWithData(version.list.find((v) => v.id === version.id)?.books).filter((id) => !!readers[id]);

/** The tab a screen belongs to; settings and the like belong to the one they were opened over. */
export function bookOf(s: Screen | null): BookId {
  for (; s; s = s.parent) {
    if ((s as { neiScreen?: boolean }).neiScreen) return 'nei';
    const book = (ROUTES as RouteTable)[routeParts(s.route()).page]?.book;
    if (book) return book;
    if (book === undefined) break;
  }
  return 'questbook';
}

/** Go to a tab: back to its screen when this one was opened from it (as NEI's E key does), else to its first screen. */
export function openBook(from: Screen, id: BookId) {
  const host = from.host;
  let n = 0;
  for (let s: Screen | null = from; s; s = s.parent, n++) {
    if (bookOf(s) !== id) continue;
    while (n-- > 0) host.back();
    return;
  }
  readers[id]?.(from);
}

// A book, drawn without a texture so that the button needs no request.
const BOOK_ART = [
  ' ########## ',
  '#ooooooooo# ',
  '#owwwwwwwo# ',
  '#owoooowwo# ',
  '#owwwwwwwo# ',
  '#owooowwwo# ',
  '#owwwwwwwo# ',
  '#ooooooooo# ',
  '#o######### ',
  '#owwwwwwww# ',
  '#oooooooooo#',
  ' ########## ',
];
const INK: Record<string, number> = { '#': 0xff000000, o: 0xffffffff, w: 0xff5c5c5c };

export const bookIcon: GuiTexture = {
  draw(gfx, x, y, w, h) {
    x += Math.trunc((w - 12) / 2);
    y += Math.trunc((h - 12) / 2);
    BOOK_ART.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) if (row[i] !== ' ') gfx.fill(x + i, y + j, 1, 1, INK[row[i]]);
    });
  },
};
