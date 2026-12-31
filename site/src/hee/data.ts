// Loads the Ender Compendium (data/latest/books/hee/), for every version.

import { bookUrl, fetchJson } from '../gui/assets.ts';
import { readBook, type Book } from './model.ts';

let loading: Promise<Book> | null = null;
/** The book once it has loaded. */
export let compendium: Book | null = null;

export function loadCompendium(): Promise<Book> {
  loading ??= fetchJson<unknown>(bookUrl('hee/index.json')).then((raw) => (compendium = readBook(raw))).catch((e) => {
    loading = null;
    throw e;
  });
  return loading;
}
