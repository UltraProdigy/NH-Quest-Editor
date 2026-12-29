// The Draconic Evolution tablet as scripts/build-draconic.ts writes it, its addresses and its search. No browser.
// The address is /draconic/<entry>. A tab with a shelf of books (13b) puts the book's key before the entry.

import { fitOf, plainName } from '../book/words.ts';

export type Part = string | { pic: string[] } | { recipe: string };
export interface Entry {
  id: string;
  name: string;
  plain: string;
  /** NEI's key of the item the entry is about. */
  item?: string;
  parts: Part[];
  /** Its text, without codes, to search. */
  says: string;
}
export interface Picture {
  file: string;
  w: number;
  h: number;
}
export interface Source {
  name: string;
  author: string;
  license: string;
  licenseUrl: string;
  url: string;
}
export interface Book {
  locale: string;
  locales: string[];
  title: string;
  intro: string;
  art: Partial<Record<'top' | 'bottom' | 'widgets' | 'banner', string>>;
  pictures: Record<string, Picture>;
  source: Source;
  picturesFrom: { name: string; author: string; url: string };
  jar: string;
  entries: Entry[];
  byId: Map<string, Entry>;
}

export const FORMAT = 'nh-quest-editor.draconic.v1';

export function readBook(raw: unknown): Book {
  const r = raw as Omit<Book, 'entries' | 'byId'> & { format?: string; entries?: Omit<Entry, 'plain' | 'says'>[] };
  if (r?.format !== FORMAT || !Array.isArray(r.entries)) throw new Error('The Draconic Evolution tablet has an unknown format.');
  const entries = r.entries.map((e) => ({
    ...e, plain: plainName(e.name), says: e.parts.filter((p): p is string => typeof p === 'string').map(plainName).join(' '),
  }));
  return {
    locale: r.locale, locales: r.locales ?? [], title: r.title, intro: r.intro ?? '', art: r.art ?? {}, pictures: r.pictures ?? {}, source: r.source,
    picturesFrom: r.picturesFrom, jar: r.jar ?? '', entries, byId: new Map(entries.map((e) => [e.id, e])),
  };
}

/** The entry an address names; null for the index. */
export const entryAt = (book: Book, [id]: readonly string[]): Entry | null => (id && book.byId.get(id)) || null;
export const argsOf = (entry: Entry | null): string[] => (entry ? [entry.id] : []);

const same = (a: string, b: string) => a.toLowerCase().replace(/@0$/, '') === b.toLowerCase().replace(/@0$/, '');
/** The entry about an item. */
export const entryOf = (book: Book, item: string): Entry | null => book.entries.find((e) => e.item && same(e.item, item)) ?? null;

/** What a search found: an entry, and why when its name doesn't say. */
export interface Found {
  entry: Entry;
  /** An item it shows, or a piece of its text. */
  why?: string;
}

/** Entries by name, then by the items they show (`nameOf` gives NEI's names), then by their text. */
export function searchBook(book: Book, query: string, nameOf: (item: string) => string | undefined): Found[] {
  const fit = fitOf(query);
  if (!fit) return [];
  const words = plainName(query).toLowerCase().split(/\s+/).filter(Boolean);
  const found: [number, Found][] = [];
  for (const entry of book.entries) {
    const own = fit(entry.plain);
    if (own !== null) {
      found.push([own, { entry }]);
      continue;
    }
    let best: [number, string] | null = null;
    for (const key of [entry.item, ...entry.parts.map((p) => (typeof p === 'object' && 'recipe' in p ? p.recipe : undefined))]) {
      const name = key ? plainName(nameOf(key) ?? '') : '', n = name ? fit(name) : null;
      if (n !== null && (!best || n < best[0])) best = [n, name];
    }
    if (best) {
      found.push([10 + best[0], { entry, why: best[1] }]);
      continue;
    }
    const text = entry.says.toLowerCase();
    if (words.every((w) => text.includes(w))) {
      const at = Math.max(0, text.indexOf(words[0]) - 20);
      found.push([20, { entry, why: `${at ? '...' : ''}${entry.says.slice(at, at + 60).trim()}...` }]);
    }
  }
  return found.sort((a, b) => a[0] - b[0]).map((f) => f[1]);
}
