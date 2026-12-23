// The rows of the index's lists. No browser.

import type { Book, Entry, Found } from './model.ts';

export type Row = { y: number; h: number } & (
  /** A category, or null for the way to "Start here". */
  | { t: 'category'; cat: number | null }
  | { t: 'entry'; entry: Entry; under: string }
  | { t: 'heading'; text: string }
  | { t: 'words'; text: string }
  | { t: 'line' }
);
type Loose = Row extends infer R ? (R extends Row ? Omit<R, 'y' | 'h'> : never) : never;

export const START = 'Start here';
const HEIGHT = { category: 19, entry: 20, heading: 17, words: 16, line: 7 };

/** One under the other. */
function stacked(rows: Loose[]): Row[] {
  let y = 0;
  return rows.map((r) => {
    const row = { ...r, y, h: HEIGHT[r.t] } as Row;
    y += row.h;
    return row;
  });
}

/** `under`: what stands small under its name. */
const entry = (e: Entry, under = e.addon ?? ''): Loose => ({ t: 'entry', entry: e, under });
const categories = (book: Book): Loose[] => book.categories.map((_, cat) => ({ t: 'category', cat }));
const start = (book: Book): Loose[] => (book.start.length ? [{ t: 'heading', text: START }, ...book.start.map((e) => entry(e))] : []);

/** The column of categories, with the way back to "Start here". */
export const categoryColumn = (book: Book) => stacked([{ t: 'category', cat: null }, ...categories(book)]);

/** A category's entries, or the tutorial's for none: with the categories over them where those have no column. */
export function indexRows(book: Book, cat: number | null, column: boolean): Row[] {
  if (cat === null) return stacked([...(column ? [] : categories(book)), ...start(book)]);
  const { entries } = book.categories[cat];
  const first = entries.filter((e) => e.first), rest = entries.filter((e) => !e.first);
  return stacked([...first.map((e) => entry(e)), ...(first.length && rest.length ? [{ t: 'line' } as Loose] : []), ...rest.map((e) => entry(e))]);
}

/** What a search found, each with the item it was found by, or where it is. */
export const foundRows = (book: Book, found: Found[]) =>
  stacked(found.length
    ? found.map(({ entry: e, item, says }) => entry(e, item ? `Item: ${item}` : says ?? [book.categories[e.cat].name, e.addon].filter(Boolean).join(', ')))
    : [{ t: 'words', text: 'No entry, tagline or item has that' }]);

export const heightOf = (rows: Row[]) => rows.reduce((n, r) => Math.max(n, r.y + r.h), 0);

/** The row at a height that can be pressed. */
export const rowAt = (rows: Row[], y: number) => rows.find((r) => y >= r.y && y < r.y + r.h && (r.t === 'category' || r.t === 'entry')) ?? null;
