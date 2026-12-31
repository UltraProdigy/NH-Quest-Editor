// Loads a book (data/latest/books/<name>/, in every version): its index when the tab opens, an entry's pages with the entry.

import { bookUrl, fetchJson } from '../gui/assets.ts';
import { language, translations } from '../language.ts';

/** A book's files, with the shown language's texts (`part` of the translations). What failed to load is asked for again next time. */
export function bookFiles<B>(name: string, part: 'thaum' | 'lexica' | 'tinker', read: (index: unknown) => B) {
  const url = (path: string) => bookUrl(`${name}/${path}`);
  const translated = () => !!language.code && language.parts.includes(part);
  let loading: Promise<B> | null = null;
  const chunks = new Map<string, Promise<unknown>>();
  const chunk = (file: string): Promise<unknown> => {
    let c = chunks.get(file);
    if (!c) {
      c = fetchJson<unknown>(url(file));
      if (translated()) c = c.then((raw) => translations().then((m) => m.bookChunk(part, file, raw)).catch(() => raw));
      chunks.set(file, c);
      c.catch(() => chunks.delete(file));
    }
    return c;
  };
  return {
    load(): Promise<B> {
      loading ??= fetchJson<unknown>(url('index.json'))
        .then((raw) => (translated() ? translations().then((m) => m.bookIndex(part, raw)).catch(() => raw) : raw))
        .then(read)
        .catch((e) => {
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
