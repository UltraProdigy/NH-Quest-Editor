// Loads the Lexica Botania: its index when the tab opens, an entry's pages with the entry.

import { bookFiles } from '../book/data.ts';
import { readBook, type Book, type Entry } from './model.ts';
import { bodyFrom, type Body } from './pages.ts';

const files = bookFiles('lexica', readBook);

/** The book once it has loaded. */
export let lexica: Book | null = null;

export const loadLexica = (): Promise<Book> => files.load().then((book) => (lexica = book));

export const loadBody = (book: Book, e: Entry): Promise<Body> =>
  files.body(book, (b) => b.chunks[b.byKey.get(e.key)?.chunk ?? -1], (chunk) => bodyFrom(chunk, e));
