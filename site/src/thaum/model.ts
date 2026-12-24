// The Thaumonomicon's index (scripts/build-thaum.ts) as the map uses it: what shows where, the lines, search
// and addresses. No browser.

import { fitOf, plainName, type Source } from '../book/words.ts';

export interface Aspect {
  tag: string;
  name: string;
  color: string;
  parts?: string[];
}
export interface Triggers {
  items?: string[];
  entities?: string[];
  aspects?: string[];
  kills?: string[];
}
export interface Research {
  key: string;
  tab: number;
  at: [number, number];
  name: string;
  /** Its subtitle, with the game's codes; none when it can't be shown. */
  about?: string;
  icon?: string;
  /** The game's icon is a picture we don't have: draw a glyph. */
  mark?: 1;
  /** Places in the index's list. */
  parents?: number[];
  hiddenParents?: number[];
  siblings?: number[];
  flags?: string[];
  complexity?: number;
  aspects?: Record<string, number>;
  warp?: number;
  triggers?: Triggers;
  /** The mods whose texts it has, by the names in the index's sources. */
  by?: string[];
  /** The key of the research this one copies. */
  from?: string;
  chunk?: number;
  /** How many pages; none = nothing to open. */
  pages?: number;
}

/** A research shown on the map. */
export interface Entry extends Research {
  /** Its column and row on the map, which differ from `at` when that is taken. */
  col: number;
  row: number;
  /** Its name without § codes. */
  plain: string;
  parents: number[];
  hiddenParents: number[];
  siblings: number[];
  flags: string[];
}
export interface Line {
  from: Entry;
  to: Entry;
  hidden: boolean;
  /** One of so many that it only shows with its entry under the mouse. */
  quiet: boolean;
}
export interface Tab {
  key: string;
  name: string;
  entries: Entry[];
  cells: Map<string, Entry>;
  lines: Line[];
  /** The columns and rows in use: first and last. */
  area: { x0: number; y0: number; x1: number; y1: number };
}
export interface Book {
  chunks: string[];
  tabs: Tab[];
  /** By place in the index; null for one that doesn't show. */
  entries: (Entry | null)[];
  byKey: Map<string, Entry>;
  aspects: Map<string, Aspect>;
  /** Whether it has the addons' texts, and a notice of whose they are. */
  texts: boolean;
  /** The names of the mods whose texts can't be shown, by id. */
  leftOut: Record<string, string>;
  /** The mods whose texts are there, by id. */
  sources: Record<string, Source>;
}

/** Gadomancy's auras stand in the registry with a language key for a name and no pages. */
const nameless = (r: Research) => !r.pages && /^tc\.research_name\./.test(r.name);

/** More hidden parents than this on one tab would be a web of lines. */
const MANY = 4;

const cell = (col: number, row: number) => `${col},${row}`;

/** Gives each entry a cell of its own: one the game never shows moves out of the way of one it does. */
function place(entries: Entry[]): Map<string, Entry> {
  const cells = new Map<string, Entry>();
  const spare: Entry[] = [];
  const virtual = (e: Entry) => Number(e.flags.includes('virtual'));
  for (const e of [...entries].sort((a, b) => virtual(a) - virtual(b))) {
    if (cells.has(cell(e.col, e.row))) spare.push(e);
    else cells.set(cell(e.col, e.row), e);
  }
  for (const e of spare) {
    const free: [number, number, number][] = [];
    for (let r = 1; !free.length; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) === r && !cells.has(cell(e.col + dx, e.row + dy))) free.push([Math.abs(dx) + Math.abs(dy), dx, dy]);
        }
      }
    }
    const [, dx, dy] = free.sort((a, b) => a[0] - b[0])[0];
    e.col += dx;
    e.row += dy;
    cells.set(cell(e.col, e.row), e);
  }
  return cells;
}

export const entryAt = (tab: Tab, col: number, row: number): Entry | null => tab.cells.get(cell(col, row)) ?? null;

function linesOf(tab: Tab, entries: (Entry | null)[]): Line[] {
  const out: Line[] = [];
  for (const to of tab.entries) {
    const here = (list: number[]) => list.map((p) => entries[p]).filter((p): p is Entry => !!p && p !== to && p.tab === to.tab);
    const parents = here(to.parents);
    const hidden = here(to.hiddenParents).filter((p) => !parents.includes(p));
    for (const from of parents) out.push({ from, to, hidden: false, quiet: false });
    for (const from of hidden) out.push({ from, to, hidden: true, quiet: hidden.length > MANY });
  }
  return out;
}

const list = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/** The book from its index. One that isn't an index throws; an entry that makes no sense is left out. */
export function readBook(raw: unknown): Book {
  const index = raw as { chunks?: unknown; tabs?: unknown; aspects?: unknown; research?: unknown; leftOut?: Record<string, string>; sources?: Record<string, Source> } | null;
  if (!index || !Array.isArray(index.tabs) || !index.tabs.length || !Array.isArray(index.research)) throw new Error('The Thaumonomicon\'s index is not readable.');
  const all = index.research as (Research | null)[];
  const tabs: Tab[] = (index.tabs as { key: string; name?: string }[]).map((t) => ({
    key: String(t?.key), name: plainName(String(t?.name || t?.key)), entries: [], cells: new Map(), lines: [], area: { x0: 0, y0: 0, x1: 0, y1: 0 },
  }));
  const places = (v: unknown) => [...new Set(list<number>(v))].filter((p) => Number.isInteger(p) && !!all[p]);
  const entries = all.map((r): Entry | null => {
    if (!r || typeof r.key !== 'string' || !tabs[r.tab] || !Array.isArray(r.at) || !r.at.slice(0, 2).every(Number.isInteger) || r.at.length < 2) return null;
    const name = String(r.name || r.key);
    if (nameless({ ...r, name })) return null;
    return {
      ...r, name, col: r.at[0], row: r.at[1], plain: plainName(name) || r.key, flags: list(r.flags),
      parents: places(r.parents), hiddenParents: places(r.hiddenParents), siblings: places(r.siblings),
    };
  });
  const byKey = new Map<string, Entry>();
  for (const e of entries) {
    if (!e) continue;
    tabs[e.tab].entries.push(e);
    if (!byKey.has(e.key)) byKey.set(e.key, e);
  }
  for (const t of tabs) {
    t.cells = place(t.entries);
    t.lines = linesOf(t, entries);
    if (!t.entries.length) continue;
    const cols = t.entries.map((e) => e.col), rows = t.entries.map((e) => e.row);
    t.area = { x0: Math.min(...cols), y0: Math.min(...rows), x1: Math.max(...cols), y1: Math.max(...rows) };
  }
  return {
    chunks: list(index.chunks), tabs, entries, byKey, aspects: new Map(list<Aspect>(index.aspects).map((a) => [a.tag, a])),
    texts: !!index.leftOut, leftOut: { ...index.leftOut }, sources: { ...index.sources },
  };
}

// ---------------------------------------------------------------- search

/** The entries whose names, or else subtitles, hold every word asked for, on all tabs: names that start with it first. */
export function searchBook(book: Book, query: string, limit = 80): Entry[] {
  const fit = fitOf(query);
  if (!fit) return [];
  const found: [number, Entry][] = [];
  for (const e of book.entries) {
    if (!e) continue;
    const n = fit(e.plain) ?? (e.about && fit(plainName(e.about)) !== null ? 9 : null);
    if (n !== null) found.push([n, e]);
  }
  return found.sort((a, b) => a[0] - b[0] || a[1].plain.localeCompare(b[1].plain)).slice(0, limit).map((f) => f[1]);
}

// ---------------------------------------------------------------- addresses

/** What an address names: a tab, an entry marked on it, and the page of that entry (0: none named). */
export interface Place {
  tab: number;
  entry: Entry | null;
  page: number;
}

/** The place for what follows /thaumonomicon/. What isn't known opens the map: tab `last` when no tab is known either. */
export function placeOf(book: Book, [tabKey, key, page]: readonly string[], last = 0): Place {
  const entry = (key && book.byKey.get(key)) || null;
  const named = book.tabs.findIndex((t) => t.key === tabKey);
  const n = entry && /^\d{1,4}$/.test(page ?? '') ? Number(page) : 0;
  return { tab: entry?.tab ?? (named >= 0 ? named : book.tabs[last] ? last : 0), entry, page: n <= (entry?.pages ?? 0) ? n : 0 };
}

export const argsOf = (book: Book, p: Place): string[] => [
  book.tabs[p.tab].key, ...(p.entry ? [p.entry.key, ...(p.page > 0 ? [String(p.page)] : [])] : []),
];
