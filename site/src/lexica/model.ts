// The Lexica Botania's index (scripts/build-lexica.ts) as the reader uses it: categories, entries, search and
// addresses. No browser.

import type { Stack } from '../book/stacks.ts';
import { fitOf, plainName } from '../book/words.ts';
import { pageText } from './pages.ts';

/** A mod with texts or pictures in the book. */
export interface Source {
  name: string;
  author: string;
  license: string;
  licenseUrl: string;
  url: string;
}

interface RawEntry {
  key: string;
  /** Its category's place in the index. */
  cat: number;
  name: string;
  tagline?: string;
  icon?: string;
  /** What it takes to read it in the game: minecraft (nothing), alfheim or relic. */
  type?: string;
  /** Listed before the others. */
  first?: 1;
  /** The game doesn't list it before its item is found. */
  hidden?: 1;
  /** The addon's name, in brackets. */
  from?: string;
  /** Whose texts it has, by the name in the index's sources; none for Botania's. */
  by?: string;
  /** The items that lead to it, with the page each is on. */
  items?: Record<string, number>;
  /** More items that it is about, by the book's own list. */
  extra?: Stack[];
  /** The Thaumonomicon's research about the same item. */
  research?: string;
  chunk?: number;
  pages?: number;
}
export interface Entry extends RawEntry {
  /** Its name without codes. */
  plain: string;
  /** The addon's name without brackets; none for Botania's own. */
  addon?: string;
  /** Its tagline without codes. */
  says?: string;
  source?: Source;
  items: Record<string, number>;
  pages: number;
}
export interface Category {
  key: string;
  name: string;
  /** Its icon's file. */
  pic?: string;
  /** In the book's order, which has the priority entries first. */
  entries: Entry[];
}
export interface Book {
  chunks: string[];
  categories: Category[];
  byKey: Map<string, Entry>;
  /** An item's entry and page (0: its first); none for an item of two entries. */
  byItem: Map<string, { entry: Entry; page: number }>;
  /** The tutorial's entries in its order. */
  start: Entry[];
  /** The block that each kind of recipe is made in, and the pool's catalysts. */
  stations: Record<string, Stack>;
  /** Botania itself; none when the data has no texts. */
  botania?: Source;
  /** The pictures the book itself is made of, by name ("lexicon", "categories/index"): their files. */
  pictures: Record<string, string>;
}

const BOTANIA = 'Botania';
const list = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/** The book from its index. One that isn't an index throws; an entry that makes no sense is left out. */
export function readBook(raw: unknown): Book {
  const index = raw as { chunks?: unknown; categories?: unknown; entries?: unknown; start?: unknown; stations?: Record<string, Stack>; sources?: Record<string, Source>; pictures?: Record<string, string> } | null;
  if (!index || !Array.isArray(index.categories) || !index.categories.length || !Array.isArray(index.entries)) throw new Error('The Lexica Botania\'s index is not readable.');
  const categories = (index.categories as { key?: unknown; name?: unknown; pic?: string }[])
    .map((c): Category => ({ key: String(c?.key), name: plainName(String(c?.name || c?.key)), ...(c?.pic ? { pic: c.pic } : {}), entries: [] }));
  const sources = new Map(Object.entries(index.sources ?? {}));
  const byKey = new Map<string, Entry>();
  const entries = (index.entries as (RawEntry | null)[]).map((r): Entry | null => {
    if (!r || typeof r.key !== 'string' || !categories[r.cat] || byKey.has(r.key)) return null;
    const plain = plainName(String(r.name || r.key)) || r.key;
    const source = sources.get(r.by ?? BOTANIA), says = r.tagline ? plainName(pageText(r.tagline)) : '';
    const addon = r.from ? plainName(r.from).replace(/^\[(.*)\]$/, '$1') : r.by ? source?.name : '';
    const e: Entry = { ...r, plain, ...(addon ? { addon } : {}), ...(says ? { says } : {}), ...(source ? { source } : {}), items: r.items && typeof r.items === 'object' ? r.items : {}, pages: r.pages ?? 0 };
    categories[r.cat].entries.push(e);
    byKey.set(e.key, e);
    return e;
  });
  for (const c of categories) c.entries = [...c.entries.filter((e) => e.first), ...c.entries.filter((e) => !e.first)];
  return {
    chunks: list(index.chunks), categories, byKey, byItem: itemsOf([...byKey.values()]), start: list<number>(index.start).map((i) => entries[i]).filter((e): e is Entry => !!e), stations: { ...index.stations },
    botania: sources.get(BOTANIA), pictures: { ...index.pictures },
  };
}

function itemsOf(entries: Entry[]): Book['byItem'] {
  const all = entries.flatMap((entry) => Object.entries(entry.items).map(([key, page]) => ({ key, entry, page })));
  const extra = entries.flatMap((entry) => list<Stack>(entry.extra).flatMap((s) => (typeof s === 'string' ? s : s && 'item' in s ? s.item : [])).map((key) => ({ key, entry, page: 0 })));
  const out: Book['byItem'] = new Map();
  // What a page explains goes before what an entry only names besides.
  for (const some of [all, extra.filter((x) => !all.some((a) => a.key === x.key))]) {
    for (const { key, entry, page } of some) if (!some.some((o) => o.key === key && o.entry !== entry)) out.set(key.toLowerCase(), { entry, page });
  }
  return out;
}
/** The entry about an item, by NEI's key; one with data of its own that the book doesn't know counts as the plain item. */
export function entryOf(book: Book, item: string): { entry: Entry; page: number } | null {
  const key = item.toLowerCase();
  return book.byItem.get(key) ?? book.byItem.get(key.replace(/#.*$/, '')) ?? null;
}

/** What an entry's type says; nothing for one that anybody can read. */
export function kindOf(e: Entry): { id: 'elven' | 'relic'; name: string } | null {
  if (e.type === 'alfheim') return { id: 'elven', name: 'Elven knowledge' };
  if (e.type === 'relic') return { id: 'relic', name: e.hidden ? 'Relic, not in the game\'s book until it is found' : 'Relic' };
  return null;
}

/** The item to show for an entry without an icon: the one of its name that leads to it, or the only one. */
export function standIn(e: Entry, nameOf: (item: string) => string | undefined): string | null {
  const items = Object.keys(e.items);
  return items.find((i) => plainName(nameOf(i) ?? '').toLowerCase() === e.plain.toLowerCase()) ?? (items.length === 1 ? items[0] : null);
}

// ---------------------------------------------------------------- search

export interface Found {
  entry: Entry;
  /** The name of the item it was found by. */
  item?: string;
  /** Its tagline, when only that fits. */
  says?: string;
}
/** Entries whose name, an item that leads to them, or their tagline holds every word asked for, in this order. */
export function searchBook(book: Book, query: string, nameOf: (item: string) => string | undefined): Found[] {
  const fit = fitOf(query);
  if (!fit) return [];
  const ITEMS = 10, TAGLINES = 20;
  const found: [number, Found][] = [];
  for (const entry of book.byKey.values()) {
    const own = fit(entry.plain);
    if (own !== null) {
      found.push([own, { entry }]);
      continue;
    }
    let best: [number, string] | null = null;
    for (const key of Object.keys(entry.items)) {
      const name = plainName(nameOf(key) ?? ''), n = name ? fit(name) : null;
      if (n !== null && (!best || n < best[0])) best = [n, name];
    }
    const says = !best && entry.says ? fit(entry.says) : null;
    if (best) found.push([ITEMS + best[0], { entry, item: best[1] }]);
    else if (says !== null) found.push([TAGLINES + says, { entry, says: entry.says }]);
  }
  return found.sort((a, b) => a[0] - b[0] || a[1].entry.plain.localeCompare(b[1].entry.plain)).map((f) => f[1]);
}

// ---------------------------------------------------------------- addresses

/** What an address names: a category (null: the index's front), an entry, and its page (0: none named). */
export interface Place {
  cat: number | null;
  entry: Entry | null;
  page: number;
}

/** The place for what follows /lexica/. An unknown entry opens the category, an unknown category the front. */
export function placeOf(book: Book, [catKey, key, page]: readonly string[]): Place {
  const entry = (key && book.byKey.get(key)) || null;
  const named = book.categories.findIndex((c) => c.key === catKey);
  const n = entry && /^\d{1,4}$/.test(page ?? '') ? Number(page) : 0;
  return { cat: entry?.cat ?? (named >= 0 ? named : null), entry, page: n <= (entry?.pages ?? 0) ? n : 0 };
}

export const argsOf = (book: Book, { cat, entry, page }: Place): string[] => [
  ...(entry || cat !== null ? [book.categories[entry?.cat ?? cat!].key] : []), ...(entry ? [entry.key, ...(page > 0 ? [String(page)] : [])] : []),
];
