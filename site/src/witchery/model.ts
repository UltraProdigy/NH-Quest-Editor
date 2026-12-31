// Witchery's books as scripts/build-witchery.ts writes them: what they list, with our own words. No browser.
// The address is /witchery/<book>/<page>, for example /witchery/rites/summonwither.

import { fitOf, plainName } from '../book/words.ts';
import type { Stack } from '../book/stacks.ts';

export interface Craft { made: (Stack | null)[]; of: (Stack | null)[]; /** Altar power, clay jars and the like. */ notes?: string[] }
/** A ring of glyphs: 0 the small one, 1 the medium, 2 the large. */
export interface Ring { size: number; chalk: 'ritual' | 'otherwhere' | 'infernal' }
export interface Way { rings: Ring[]; items: Stack[]; /** Those it does without. */ optional?: Stack[]; notes?: string[] }
export interface Page {
  id: string;
  name: string;
  item?: Stack;
  /** Our own words. */
  text: string;
  crafts?: Craft[];
  /** The ways to do a rite. */
  rites?: Way[];
  /** A symbol's strokes by level, each as one of DIRECTIONS. */
  strokes?: number[][];
  /** What to throw in for an effect, one after the other. */
  brew?: Stack[][];
  /** Items with a word on each, in their order. */
  items?: [what: Stack, says: string][];
  facts?: string[];
  list?: string[];
}
export interface Group { name?: string; pages: string[] }
export interface Shelved { id: string; name: string; item: Stack; text: string; groups: Group[] }
export interface Shelf { books: Shelved[]; pages: Record<string, Page>; version: string }

export const FORMAT = 'nh-quest-editor.witchery.v1';
/** Which way a stroke goes: right, down. */
export const DIRECTIONS: readonly (readonly [number, number])[] = [[0, -1], [0, 1], [1, 0], [-1, 0], [1, -1], [-1, 1], [-1, -1], [1, 1]];

export function readShelf(raw: unknown): Shelf {
  const r = raw as Shelf & { format?: string };
  if (r?.format !== FORMAT || !Array.isArray(r.books) || !r.pages) throw new Error('The Witchery books have an unknown format.');
  return { books: r.books, pages: r.pages, version: r.version ?? '' };
}

export interface Place { book: Shelved | null; page: Page | null }
export function placeAt(shelf: Shelf, [book, page]: readonly string[]): Place {
  const b = shelf.books.find((x) => x.id === book) ?? null, id = `${book}/${page}`;
  return { book: b, page: b && page && Object.hasOwn(shelf.pages, id) ? shelf.pages[id] : null };
}
export const argsOf = ({ book, page }: Place): string[] => (page ? page.id.split('/') : book ? [book.id] : []);
export const placeOf = (shelf: Shelf, id: string): Place => placeAt(shelf, id.split('/'));

const plainKey = (s: string) => s.toLowerCase().replace(/#.*$/, '').replace(/@0$/, '');
const isIt = (s: Stack | null | undefined, key: string) => !!s && plainKey(typeof s === 'string' ? s : 'item' in s ? s.item : '') === key;
/** The place about an item: a book by its own item, a page about it, or one that makes it. */
export function placeFor(shelf: Shelf, item: string): Place | null {
  const own = plainKey(item), key = own === 'witchery:bookbiomes2' ? 'witchery:ingredient@106' : own, book = shelf.books.find((b) => isIt(b.item, key));
  if (book) return { book, page: null };
  const all = Object.values(shelf.pages);
  const page = all.find((p) => isIt(p.item, key)) ?? all.find((p) => p.crafts?.some((c) => c.made.some((m) => isIt(m, key))));
  return page ? placeOf(shelf, page.id) : null;
}

export interface Found { id: string; why?: string }
/** `nameOf`: the name of a page, which can be that of what it makes. */
export function searchShelf(shelf: Shelf, query: string, nameOf: (p: Page) => string = (p) => p.name): Found[] {
  const fit = fitOf(query);
  if (!fit) return [];
  const words = plainName(query).toLowerCase().split(/\s+/).filter(Boolean), found: [number, Found][] = [];
  for (const p of Object.values(shelf.pages)) {
    const { id, text, list } = p, own = fit(nameOf(p));
    if (own !== null) {
      found.push([own, { id }]);
      continue;
    }
    const says = [text, ...(list ?? [])].join(' '), low = says.toLowerCase();
    if (!words.every((w) => low.includes(w))) continue;
    const at = Math.max(0, low.indexOf(words[0]) - 20);
    found.push([20, { id, why: `${at ? '...' : ''}${says.slice(at, at + 60).trim()}...` }]);
  }
  return found.sort((a, b) => a[0] - b[0]).map((f) => f[1]);
}
