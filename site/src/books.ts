// The site's tabs (the questbook, NEI and the books): which ones there are, and going from one to
// another. A tab is listed once it has a reader (installBooks) and the latest version ships its data:
// every version shows the latest books, so one without data shows nowhere.

import type { Screen } from './gui/screen.ts';
import { ROUTES, type BookId, type RouteTable } from './routes.ts';
import { routeParts } from './address.ts';
import { version } from './version.ts';
import { barTabs, bringToFront, TabMemory } from './tabs.ts';

/** Each tab's name, and a shorter one for narrow windows. */
export const BOOKS: Record<BookId, { name: string; short: string }> = {
  questbook: { name: 'Questbook', short: 'Quests' },
  nei: { name: 'NEI', short: 'NEI' },
  guide: { name: 'GuideNH', short: 'Guide' },
  thaumonomicon: { name: 'Thaumonomicon', short: 'Thaum' },
  lexica: { name: 'Lexica Botania', short: 'Lexica' },
  tinkers: { name: 'Tinkers\' Construct', short: 'Tinkers\'' },
  opencomputers: { name: 'OpenComputers', short: 'OC' },
  draconic: { name: 'Draconic Evolution', short: 'Draconic' },
  hee: { name: 'Ender Compendium', short: 'Ender' },
  witchery: { name: 'Witchery', short: 'Witchery' },
  binnie: { name: 'Genetics', short: 'Genetics' },
};

/** The Thaumonomicon's own item. */
export const isThaumonomicon = (key: string) => /^thaumcraft:itemthaumonomicon(@|$)/i.test(key);
/** The Lexica Botania's. */
export const isLexica = (key: string) => /^botania:lexicon(@|$)/i.test(key);
/** The Tinkers' Construct manuals', and Twilight Forest's of the same kind. */
export const isTinkersManual = (key: string) => /^(tconstruct|twilightforest):manualbook(@|$)/i.test(key);
/** The Draconic Evolution tablet's. */
export const isDraconicTablet = (key: string) => /^draconicevolution:infotablet(@|$)/i.test(key);

/** Opens a tab's first screen over another. */
type Reader = (from: Screen) => void;
const readers: Partial<Record<BookId, Reader>> = {};
export const installBooks = (r: Partial<Record<BookId, Reader>>) => void Object.assign(readers, r);

/** The tabs that have a reader and, for a book, the latest version's data. */
export const shownBooks = () => barTabs(version.list.find((v) => v.id === 'latest')?.books, (id) => !!readers[id]);

export const tabMemory = new TabMemory();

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

/** Go to a tab: as it was left when it is open under this screen, else to its first screen. */
export function openBook(from: Screen, id: BookId) {
  if (!shownBooks().includes(id)) return;
  const top = bringToFront(from, bookOf, id);
  if (top === from) return;
  if (!top) return readers[id]?.(from);
  from.host.show(top);
  top.resumed();
}

/** The E key's tab switch: NEI from a book, the last book from NEI. */
export const eTarget = (s: Screen) => tabMemory.eTarget(bookOf(s), shownBooks());

/** An entry of a book, to open over another screen. */
export interface BookLink {
  title: string;
  open: (from: Screen) => void;
}
/** What the books have for a quest: none until their lists have loaded. Installed by main.ts. */
type QuestLinks = (questId: string) => BookLink[];
export const questGuide: { pages: QuestLinks; research: QuestLinks; lexica: QuestLinks } = { pages: () => [], research: () => [], lexica: () => [] };

/** What the other book has on the thing an entry is about, for the entry that the key names; `loaded` hears when there is some after all. Installed by main.ts. */
export const otherBook = {
  ofResearch: (_key: string, _loaded: () => void): BookLink | null => null,
  ofLexica: (_research: string | undefined): BookLink | null => null,
};

// NEI's search field takes E (and G) as a letter while it has the keyboard.
export const typing = (s: Screen) => !!(s as unknown as { overlay?: { focused?: boolean } }).overlay?.focused;

/**
 * E (without modifiers): in NEI it goes to the last book (before NEI's own handling, which only knows
 * the screen under it); in a book the screen has it first, then it goes to NEI.
 */
export function eKey(s: Screen, next: () => boolean): boolean {
  if (bookOf(s) === 'nei') {
    if (typing(s)) return next();
    openBook(s, eTarget(s));
    return true;
  }
  if (next()) return true;
  if (s.popup) return false;
  openBook(s, 'nei');
  return true;
}
