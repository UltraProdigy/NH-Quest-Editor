// A book's edits while the site is open: autosaved through bookStore, and turned into one zip of patches.

import { bookStore, type BookEdit, type EditBook } from './bookStore.ts';
import { setLangValue } from './lang.ts';
import { patchZip, type FileChange, type RepoBase } from './patch.ts';
import { loadRaw } from './raw.ts';

export type TextAt = Pick<BookEdit, 'repo' | 'path' | 'key'>;
export const sameText = (a: TextAt, b: TextAt) => a.repo === b.repo && a.path === b.path && a.key === b.key;

export class BookSession {
  edits: BookEdit[] = [];
  saveFailed = false;
  canRestore = false;
  private loading: Promise<void> | null = null;
  private saving: Promise<unknown> = Promise.resolve();
  readonly book: EditBook;
  private store: ReturnType<typeof bookStore>;
  constructor(book: EditBook, store: ReturnType<typeof bookStore>) {
    this.book = book;
    this.store = store;
  }

  load(): Promise<void> {
    return (this.loading ??= (async () => {
      this.edits = (await this.store.load(this.book))?.edits ?? [];
      this.canRestore = !this.edits.length && (await this.store.hasCleared(this.book));
    })());
  }
  find(at: TextAt) {
    return this.edits.find((e) => sameText(e, at)) ?? null;
  }
  /** A text as edited; back to its base drops the edit. */
  set(e: BookEdit) {
    const rest = this.edits.filter((x) => !sameText(x, e));
    this.edits = e.text === e.base ? rest : [...rest, e];
    return this.save();
  }
  revert(at: TextAt) {
    this.edits = this.edits.filter((x) => !sameText(x, at));
    return this.save();
  }
  async clear() {
    await this.saving;
    this.edits = [];
    this.canRestore = await this.store.clear(this.book);
  }
  async restore() {
    await this.saving;
    const w = await this.store.restore(this.book);
    if (w) this.edits = w.edits;
    this.canRestore = false;
  }
  private save() {
    const edits = [...this.edits];
    this.canRestore = false;
    return (this.saving = this.saving.then(async () => (this.saveFailed = !(await this.store.save(this.book, edits)))));
  }
}

/** Each edited file at its ref with the edits made to it, and the ref of each repo. */
export async function bookChanges(edits: BookEdit[], load = loadRaw): Promise<{ bases: RepoBase[]; changes: FileChange[] }> {
  const files = new Map<string, BookEdit[]>();
  for (const e of edits) {
    const id = `${e.repo}\0${e.ref}\0${e.path}`;
    files.set(id, [...(files.get(id) ?? []), e]);
  }
  const bases = new Map<string, RepoBase>();
  const changes = await Promise.all([...files.values()].map(async (some) => {
    const { repo, ref, path } = some[0];
    bases.set(repo, { repo, ref });
    const whole = some.find((e) => e.key === undefined);
    const base = whole?.base === null ? null : await load(repo, ref, path);
    const text = whole ? whole.text : some.reduce((t, e) => setLangValue(t, e.key!, e.text), base!);
    return { repo, path, base, text } satisfies FileChange;
  }));
  return { bases: [...bases.values()], changes };
}

/** With `files`, the changed files themselves beside the patches. */
export async function bookZip(edits: BookEdit[], load = loadRaw, opts: { files?: boolean } = {}) {
  const { bases, changes } = await bookChanges(edits, load);
  return patchZip(bases, changes, opts);
}

/** How the Edits screen names a book's edits: set by the book's reader when it loads. */
export const describers = new Map<EditBook, () => Promise<(e: BookEdit) => { group: string; part: string }>>();
/** The edits a book lets into its patches, where it checks them. */
export const exportFilters = new Map<EditBook, (edits: BookEdit[]) => Promise<BookEdit[]>>();
