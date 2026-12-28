// Loads the Thaumonomicon: its index when the tab opens, an entry's pages with the entry.

import { bookFiles } from '../book/data.ts';
import { readBook, type Book, type Entry } from './model.ts';
import { bodyFrom, type Body } from './pages.ts';

const files = bookFiles('thaumonomicon', 'thaum', readBook);

/** The book once it has loaded. */
export let thaum: Book | null = null;

export const loadThaum = (): Promise<Book> => files.load().then((book) => (thaum = book));

export const loadBody = (book: Book, e: Entry): Promise<Body> =>
  files.body(book, (b) => b.chunks[b.byKey.get(e.key)?.chunk ?? -1], (chunk) => bodyFrom(chunk, e));
