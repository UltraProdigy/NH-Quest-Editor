// The Tinkers' Construct manuals as scripts/build-tinker.ts writes them, their addresses and their search. No browser.
// The address is /tinkers/<book>/<page>, pages counted from 1.

import { fitOf, plainName, type Source } from '../book/words.ts';
import type { Stack as BookStack } from '../book/stacks.ts';

/** A stack; one with a tag has the name and the picture it has in the game. */
export type Stack = Exclude<BookStack, object> | { item: string; n?: number; name?: string; icon?: string } | null;
export interface Row { text: string; icon: Stack }
export interface Stats {
  durability: number; handleDurability: number; toolSpeed: number; harvestLevel: number; attack: number; reinforced: number; shoddy: number;
  level: string; ability?: string; extra?: boolean;
}
export interface Page {
  type: string;
  title?: string;
  text?: string;
  rows?: Row[];
  /** The result first, then what it is made of. */
  recipe?: Stack[];
  size?: 2 | 3;
  fuel?: Stack;
  /** A modifier's, one for each tool it shows in turn. */
  steps?: { tool: Stack; recipe: Stack[] }[];
  /** A tool's use, and the tool. */
  use?: string;
  icon?: Stack;
  main?: Stack;
  shard?: Stack;
  rod?: Stack;
  stats?: Stats;
  picture?: string;
}
export interface Book { key: string; name: string; item: Stack; pages: Page[] }
export interface Shelf {
  books: Book[];
  /** The words of the pages themselves, by their lang key's end. */
  words: Record<string, string>;
  /** The game's pictures of the open book, by name. */
  gui: Record<string, string>;
  sources: Source[];
  byKey: Map<string, Book>;
}

export const FORMAT = 'nh-quest-editor.tinkers.v1';

export function readShelf(raw: unknown): Shelf {
  const r = raw as Omit<Shelf, 'byKey'> & { format?: string };
  if (r?.format !== FORMAT || !Array.isArray(r.books)) throw new Error('The Tinkers\' Construct manuals have an unknown format.');
  return { books: r.books, words: r.words ?? {}, gui: r.gui ?? {}, sources: r.sources ?? [], byKey: new Map(r.books.map((b) => [b.key, b])) };
}

export interface Place { book: Book; page: number }
/** What an address names: a book and a page of it, from 0; null for the shelf. */
export function placeAt(shelf: Shelf, [key, page]: readonly string[]): Place | null {
  const book = key ? shelf.byKey.get(key) : undefined;
  if (!book) return null;
  const n = /^\d{1,4}$/.test(page ?? '') ? Number(page) - 1 : 0;
  return { book, page: Math.max(0, Math.min(book.pages.length - 1, n)) };
}
export const argsOf = (at: Place | null): string[] => (at ? [at.book.key, ...(at.page > 0 ? [String(at.page + 1)] : [])] : []);

/** The pages that show together with one: a pair, or it alone. */
export const spreadOf = (page: number, pair: boolean) => (pair ? page - (page % 2) : page);
/** The page a turn leads to; the same one at either end. */
export function turned(book: Book, page: number, d: number, pair: boolean): number {
  const from = spreadOf(page, pair), to = from + (pair ? 2 : 1) * d;
  return to < 0 || to >= book.pages.length ? from : to;
}

const flat = (s: string | undefined) => plainName((s ?? '').replace(/\s+/g, ' '));
/** What a page is called in a list: its title, or how its text starts. */
export function nameOf(p: Page): string {
  const text = plainName((p.title || p.text || '').trim().split('\n')[0]);
  return text.length > 60 ? `${text.slice(0, 57).replace(/\s+\S*$/, '')}...` : text;
}
/** Everything a page says. */
const saysOf = (p: Page) => flat([p.title, p.text, p.use, ...(p.rows ?? []).map((r) => r.text), p.stats?.ability].filter(Boolean).join(' '));

export const itemOf = (s: Stack | undefined): string | undefined => (!s ? undefined : typeof s === 'string' ? s : s.item);
/** What a page is about: what it makes, the tool or the material. */
export const subjectOf = (p: Page): Stack => p.icon ?? p.main ?? p.recipe?.[0] ?? p.steps?.[0]?.recipe[0] ?? null;

export interface Found extends Place { name: string; why?: string }

/** Pages by name, then by what they are about (`itemName` gives NEI's names), then by their text. */
export function searchShelf(shelf: Shelf, query: string, itemName: (item: string) => string | undefined): Found[] {
  const fit = fitOf(query);
  if (!fit) return [];
  const words = plainName(query).toLowerCase().split(/\s+/).filter(Boolean);
  const found: [number, Found][] = [];
  for (const book of shelf.books) {
    book.pages.forEach((p, page) => {
      const name = nameOf(p), own = name ? fit(name) : null;
      if (own !== null) return void found.push([own, { book, page, name }]);
      const about = subjectOf(p), item = itemOf(about);
      const called = plainName((about && typeof about === 'object' && about.name) || (item && itemName(item)) || ''), by = called ? fit(called) : null;
      if (by !== null) return void found.push([10 + by, { book, page, name: name || called, ...(name ? { why: called } : {}) }]);
      const says = saysOf(p), text = says.toLowerCase();
      if (!words.every((w) => text.includes(w))) return;
      const at = Math.max(0, text.indexOf(words[0]) - 20);
      found.push([20, { book, page, name: name || book.name, why: `${at ? '...' : ''}${says.slice(at, at + 60).trim()}...` }]);
    });
  }
  return found.sort((a, b) => a[0] - b[0]).map((f) => f[1]);
}

const plainItem = (s: string) => s.toLowerCase().replace(/#.*$/, '').replace(/@0$/, '');
/** The first page about an item; a book for its own. */
export function placeOf(shelf: Shelf, item: string): Place | null {
  const key = plainItem(item);
  const own = shelf.books.find((b) => plainItem(itemOf(b.item) ?? '') === key);
  if (own) return { book: own, page: 0 };
  for (const book of shelf.books) {
    const page = book.pages.findIndex((p) => plainItem(itemOf(subjectOf(p)) ?? '') === key);
    if (page >= 0) return { book, page };
  }
  return null;
}
