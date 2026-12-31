// Loads the OpenComputers manual (data/latest/books/opencomputers/, for every version), in the shown language where the mods have it.

import { bookUrl, fetchJson } from '../gui/assets.ts';
import { language } from '../language.ts';
import { readBook, type Book } from './model.ts';

export const fileUrl = (file: string | undefined) => (file ? bookUrl(`opencomputers/${file}`) : undefined);

let loading: Promise<Book> | null = null;
/** The book once it has loaded. */
export let manual: Book | null = null;

async function read(): Promise<Book> {
  const raw = await fetchJson<object>(bookUrl('opencomputers/index.json')), book = readBook(raw);
  const code = language.code;
  if (!code || !book.locales.includes(code)) return book;
  return fetchJson<{ tabs?: Book['tabs']; pages?: Book['pages'] }>(bookUrl(`opencomputers/index.${code}.json`)).then(
    (own) => ({ ...book, tabs: own.tabs ?? book.tabs, pages: { ...book.pages, ...own.pages } }),
    (e) => {
      console.warn('OpenComputers manual:', e);
      return book;
    },
  );
}

export function loadManual(): Promise<Book> {
  loading ??= read().then((b) => (manual = b)).catch((e) => {
    loading = null;
    throw e;
  });
  return loading;
}
