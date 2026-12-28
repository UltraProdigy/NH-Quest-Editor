// Loads the Lexica Botania: its index when the tab opens, an entry's pages with the entry.

import { artsReady } from '../book/art.ts';
import { bookFiles } from '../book/data.ts';
import { firstUrls } from './art.ts';
import { readBook, type Book, type Entry } from './model.ts';
import { bodyFrom, type Body } from './pages.ts';

const files = bookFiles('lexica', 'lexica', readBook);

/** The book once it has loaded. */
export let lexica: Book | null = null;

/** The index alone, to look something up in. */
export const loadIndex = (): Promise<Book> => files.load();
/** The index, and the pictures the book is made of, unless they take too long. */
export async function loadLexica(): Promise<Book> {
  const book = await files.load();
  await artsReady(firstUrls(book), 3000);
  return (lexica = book);
}

export const loadBody = (book: Book, e: Entry): Promise<Body> =>
  files.body(book, (b) => b.chunks[b.byKey.get(e.key)?.chunk ?? -1], (chunk) => bodyFrom(chunk, e));
