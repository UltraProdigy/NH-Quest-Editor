// Autosave of the books' edits, in the quest editor's IndexedDB store under one key per book.
// Clearing keeps the last work aside so it can be restored.

export type EditBook = 'guide' | 'thaumonomicon' | 'lexica';
export const EDIT_BOOKS: readonly EditBook[] = ['guide', 'thaumonomicon', 'lexica'];
export const BOOK_WORK_VERSION = 1;

/** One changed text: a whole file, or one key of a lang file when `key` is set. */
export interface BookEdit {
  repo: string;
  /** Tag or commit the base text was read at. */
  ref: string;
  path: string;
  key?: string;
  /** null: a new file or key. */
  base: string | null;
  text: string;
}

export interface BookWork {
  v: number;
  savedAt: string;
  edits: BookEdit[];
}

export interface KeyStore {
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
}

const KEYS: Record<EditBook, string> = { guide: 'guide', thaumonomicon: 'thaum', lexica: 'lexica' };
const aside = (k: string) => `${k}.cleared`;

function valid(w: unknown): w is BookWork {
  const x = w as BookWork | null;
  return !!x && x.v === BOOK_WORK_VERSION && Array.isArray(x.edits) &&
    x.edits.every((e) => e && typeof e.repo === 'string' && typeof e.ref === 'string' && typeof e.path === 'string' && typeof e.text === 'string' &&
      (e.base === null || typeof e.base === 'string') && (e.key === undefined || typeof e.key === 'string'));
}

export function bookStore(store: KeyStore) {
  const read = async (k: string) => {
    try {
      const w = await store.get(k);
      return valid(w) ? w : null;
    } catch {
      return null;
    }
  };
  const attempt = async (f: () => Promise<void>) => {
    try {
      await f();
      return true;
    } catch {
      return false;
    }
  };
  return {
    load: (book: EditBook) => read(KEYS[book]),
    save: (book: EditBook, edits: BookEdit[], now = new Date()) =>
      attempt(() => (edits.length ? store.put(KEYS[book], { v: BOOK_WORK_VERSION, savedAt: now.toISOString(), edits } satisfies BookWork) : store.delete(KEYS[book]))),
    /** Drop the book's work, keeping it aside for restore(). */
    clear: (book: EditBook) => attempt(async () => {
      const w = await read(KEYS[book]);
      if (w) await store.put(aside(KEYS[book]), w);
      await store.delete(KEYS[book]);
    }),
    hasCleared: async (book: EditBook) => !!(await read(aside(KEYS[book]))),
    /** Put back the work the last clear() dropped; null if there is none. */
    restore: async (book: EditBook) => {
      const w = await read(aside(KEYS[book]));
      if (!w) return null;
      const ok = await attempt(async () => {
        await store.put(KEYS[book], w);
        await store.delete(aside(KEYS[book]));
      });
      return ok ? w : null;
    },
  };
}

export function memoryStore(): KeyStore & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  return {
    data,
    get: async (k) => structuredClone(data.get(k)),
    put: async (k, v) => void data.set(k, structuredClone(v)),
    delete: async (k) => void data.delete(k),
  };
}
