// The OpenComputers manual as scripts/build-opencomputers.ts writes it, its addresses and its search. No browser.
// A page's address is where the game has it, without the language and ".md": /opencomputers/block/adapter, and
// /opencomputers/computronics/item/tape for one of Computronics'.

import { fitOf, plainName, type Source } from '../book/words.ts';

export interface Page {
  title: string;
  /** Its Markdown. Links are addresses here ("/block/adapter") or on the web, or "!" when they lead nowhere;
   *  pictures are "item:<key>", "picture:<file>:<w>:<h>" or "missing:". */
  text: string;
}
export interface Tab { name: string; page: string; item?: string; art?: string }
export interface Book {
  /** The other languages it has. */
  locales: string[];
  tabs: Tab[];
  gui: Record<string, string>;
  pages: Record<string, Page>;
  /** Pages the game sends on to another. */
  goes: Record<string, string>;
  /** The page of an item, by its key in small letters. */
  items: Record<string, string>;
  sources: Source[];
}

export const FORMAT = 'nh-quest-editor.opencomputers.v1';
export const HOME = 'index';

export function readBook(raw: unknown): Book {
  const r = raw as Book & { format?: string };
  if (r?.format !== FORMAT || !r.pages || typeof r.pages !== 'object' || !r.pages[HOME]) throw new Error('The OpenComputers manual has an unknown format.');
  return { locales: r.locales ?? [], tabs: r.tabs ?? [], gui: r.gui ?? {}, pages: r.pages, goes: r.goes ?? {}, items: r.items ?? {}, sources: r.sources ?? [] };
}

/** The page an address names; the first one for none or one that isn't there. */
export function pageAt(book: Book, args: readonly string[]): string {
  const asked = args.join('/'), to = Object.hasOwn(book.goes, asked) ? book.goes[asked] : asked;
  return Object.hasOwn(book.pages, to) ? to : HOME;
}
export const argsOf = (page: string): string[] => (page === HOME ? [] : page.split('/'));

const plainItem = (s: string) => s.toLowerCase().replace(/#.*$/, '').replace(/@0$/, '');
export const pageOf = (book: Book, item: string): string | null => {
  const key = plainItem(item);
  return Object.hasOwn(book.items, key) ? book.items[key] : null;
};

/** The tab a page belongs to: the one whose page is in the same folder. */
export function tabOf(book: Book, page: string): Tab | undefined {
  const own = (p: string) => /^((?:computronics\/)?[^/]+)\//.exec(p)?.[1] ?? '';
  return book.tabs.find((t) => t.page === page) ?? (own(page) ? book.tabs.find((t) => own(t.page) === own(page)) : undefined);
}

/** What a page says, without its marks. */
export const plainText = (text: string) =>
  text.replace(/!\[([^[]*)\]\([^)]+\)/g, '').replace(/\[([^[]+)\]\([^)]+\)/g, '$1').replace(/^#+\s.*$/gm, '').replace(/(\*\*|__|~~|[*_`])(\S.*?\S|\S)\1/g, '$2').replace(/``/g, '').replace(/\s+/g, ' ').trim();

export interface Found { page: string; title: string; why?: string }
/** Pages by title, then by their text. */
export function searchBook(book: Book, query: string): Found[] {
  const fit = fitOf(query);
  if (!fit) return [];
  const words = plainName(query).toLowerCase().split(/\s+/).filter(Boolean);
  const found: [number, Found][] = [];
  for (const [page, { title, text }] of Object.entries(book.pages)) {
    const own = fit(title);
    if (own !== null) {
      found.push([own, { page, title }]);
      continue;
    }
    const says = plainText(text), low = says.toLowerCase();
    if (!words.every((w) => low.includes(w))) continue;
    const at = Math.max(0, low.indexOf(words[0]) - 20);
    found.push([20, { page, title, why: `${at ? '...' : ''}${says.slice(at, at + 60).trim()}...` }]);
  }
  return found.sort((a, b) => a[0] - b[0]).map((f) => f[1]);
}
