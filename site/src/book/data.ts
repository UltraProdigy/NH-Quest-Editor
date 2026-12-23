// Loads a book (data/latest/books/<name>/): its index when the tab opens, an entry's pages with the entry.

import { dataUrl, fetchJson } from '../gui/assets.ts';

/** A book's files. What failed to load is asked for again next time. */
export function bookFiles<B>(name: string, read: (index: unknown) => B) {
  const url = (path: string) => dataUrl(`books/${name}/${path}`);
  let loading: Promise<B> | null = null;
  const chunks = new Map<string, Promise<unknown>>();
  const chunk = (file: string): Promise<unknown> => {
    let c = chunks.get(file);
    if (!c) {
      chunks.set(file, (c = fetchJson<unknown>(url(file))));
      c.catch(() => chunks.delete(file));
    }
    return c;
  };
  return {
    load(): Promise<B> {
      loading ??= fetchJson<unknown>(url('index.json')).then(read).catch((e) => {
        loading = null;
        throw e;
      });
      return loading;
    },
    /** What `from` makes of the chunk that `fileIn` finds in the index. */
    async body<T>(book: B, fileIn: (book: B) => string | undefined, from: (chunk: unknown) => T): Promise<T> {
      const file = fileIn(book);
      if (!file) throw new Error('No pages are known for this entry.');
      try {
        return from(await chunk(file));
      } catch (err) {
        chunks.delete(file);
        if ((err as { status?: number }).status !== 404) throw err;
        // The site was updated since the index loaded, and its files have other names now.
        const next = fileIn(read(await fetchJson<unknown>(url('index.json'), { cache: 'reload' })));
        if (!next || next === file) throw err;
        return from(await chunk(next));
      }
    },
  };
}
