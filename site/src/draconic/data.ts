// Loads the Draconic Evolution tablet (data/latest/books/draconic/, for every version), in the shown language where the jar has it.

import { bookUrl, fetchJson } from '../gui/assets.ts';
import { language } from '../language.ts';
import { readBook, type Book } from './model.ts';

export const fileUrl = (file: string | undefined) => (file ? bookUrl(`draconic/${file}`) : undefined);

let loading: Promise<Book> | null = null;
/** The book once it has loaded. */
export let tablet: Book | null = null;

async function read(): Promise<Book> {
  const book = readBook(await fetchJson<unknown>(bookUrl('draconic/index.json')));
  const code = language.code;
  if (!code || !book.locales.includes(code)) return book;
  return fetchJson<unknown>(bookUrl(`draconic/index.${code}.json`)).then(readBook, (e) => {
    console.warn('Draconic Evolution tablet:', e);
    return book;
  });
}

export function loadTablet(): Promise<Book> {
  loading ??= read().then((b) => (tablet = b)).catch((e) => {
    loading = null;
    throw e;
  });
  return loading;
}
