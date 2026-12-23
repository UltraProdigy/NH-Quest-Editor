// Loads the Thaumonomicon (data/latest/books/thaumonomicon/): its index when the tab opens.

import { dataUrl, fetchJson } from '../gui/assets.ts';
import { readBook, type Book } from './model.ts';

export const thaumUrl = (path: string) => dataUrl(`books/thaumonomicon/${path}`);

/** The book once it has loaded. */
export let thaum: Book | null = null;
let loading: Promise<Book> | null = null;

/** The book; one that failed to load is asked for again next time. */
export function loadThaum(): Promise<Book> {
  loading ??= fetchJson<unknown>(thaumUrl('index.json')).then((raw) => (thaum = readBook(raw))).catch((e) => {
    loading = null;
    throw e;
  });
  return loading;
}
