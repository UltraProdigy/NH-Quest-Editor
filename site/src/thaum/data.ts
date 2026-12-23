// Loads the Thaumonomicon (data/latest/books/thaumonomicon/): its index when the tab opens, an entry's pages with
// the entry.

import { dataUrl, fetchJson } from '../gui/assets.ts';
import { readBook, type Book, type Entry } from './model.ts';
import { bodyFrom, type Body } from './pages.ts';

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

const chunks = new Map<string, Promise<unknown>>();
function loadChunk(name: string): Promise<unknown> {
  let c = chunks.get(name);
  if (!c) {
    chunks.set(name, (c = fetchJson<unknown>(thaumUrl(name))));
    c.catch(() => chunks.delete(name));
  }
  return c;
}

const chunkOf = (book: Book, e: Entry | undefined): string | undefined => book.chunks[e?.chunk ?? -1];

/** An entry's pages; ones that failed to load are asked for again next time. */
export async function loadBody(book: Book, e: Entry): Promise<Body> {
  const name = chunkOf(book, e);
  if (!name) throw new Error(`No pages are known for ${e.key}.`);
  try {
    return bodyFrom(await loadChunk(name), e);
  } catch (err) {
    chunks.delete(name);
    if ((err as { status?: number }).status !== 404) throw err;
    // The site was updated since the index loaded, and its files have other names now.
    const now = readBook(await fetchJson<unknown>(thaumUrl('index.json'), { cache: 'reload' }));
    const next = chunkOf(now, now.byKey.get(e.key));
    if (!next || next === name) throw err;
    return bodyFrom(await loadChunk(next), e);
  }
}
