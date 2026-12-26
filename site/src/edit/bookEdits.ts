// A book's edits while the site is open: autosaved through bookStore, and turned into one zip of patches.

import type { Screen } from '../gui/screen.ts';
import { bookStore, type BookEdit, type EditBook } from './bookStore.ts';
import { setLangValue } from './lang.ts';
import { patchZip, type FileChange, type RepoBase } from './patch.ts';
import { loadRaw } from './raw.ts';
import { keepMine, rebase, sameHere, type Drift, type Locate } from './drift.ts';

export type TextAt = Pick<BookEdit, 'repo' | 'path' | 'key'>;
export const sameText = (a: TextAt, b: TextAt) => a.repo === b.repo && a.path === b.path && a.key === b.key;

type Load = (repo: string, ref: string, path: string) => Promise<string>;

export class BookSession {
  edits: BookEdit[] = [];
  /** Edits made at an older tag whose text upstream changed or dropped since; kept, not exported. */
  drift = new Map<BookEdit, Drift>();
  saveFailed = false;
  canRestore = false;
  private loading: Promise<void> | null = null;
  private saving: Promise<unknown> = Promise.resolve();
  readonly book: EditBook;
  private store: ReturnType<typeof bookStore>;
  private locate: () => Promise<Locate | null>;
  private raw: Load;
  constructor(book: EditBook, store: ReturnType<typeof bookStore>, locate: () => Promise<Locate | null> = async () => null, raw: Load = loadRaw) {
    this.book = book;
    this.store = store;
    this.locate = locate;
    this.raw = raw;
  }

  load(): Promise<void> {
    return (this.loading ??= (async () => {
      this.edits = (await this.store.load(this.book))?.edits ?? [];
      this.canRestore = !this.edits.length && (await this.store.hasCleared(this.book));
      await this.check();
    })());
  }
  /** Carries edits made at an older tag over to the export's, or flags them. */
  async check() {
    const locate = this.edits.length ? await this.locate().catch(() => null) : null;
    if (!locate) return;
    const r = await rebase(this.edits, locate, this.raw);
    this.edits = r.edits;
    this.drift = r.drift;
    if (r.moved) await this.save();
  }
  /** An edit's text, at the place it was made or where upstream has it now. */
  private at(x: BookEdit, at: TextAt) {
    const d = this.drift.get(x);
    return sameText(x, at) || (d?.kind === 'changed' && sameText({ ...d.at, key: x.key }, at));
  }
  find(at: TextAt) {
    return this.edits.find((e) => this.at(e, at)) ?? null;
  }
  flag(at: TextAt) {
    const e = this.find(at);
    return (e && this.drift.get(e)) ?? null;
  }
  /** A text as edited; back to its base drops the edit. */
  set(e: BookEdit) {
    const rest = this.edits.filter((x) => !this.at(x, e));
    this.edits = e.text === e.base ? rest : [...rest, e];
    return this.save();
  }
  revert(at: TextAt) {
    this.edits = this.edits.filter((x) => !this.at(x, at));
    return this.save();
  }
  /** Mine on the new upstream; false when a file's changes don't fit theirs. */
  keep(e: BookEdit) {
    const d = this.drift.get(e), now = d?.kind === 'changed' ? keepMine(e, d) : null;
    if (!now) return false;
    void this.set(now);
    return true;
  }
  /** What may go into the patches: edits at the export's tag, none flagged. */
  async exportable() {
    await this.load();
    const locate = await this.locate().catch(() => null);
    return this.edits.filter((e) => !this.drift.has(e) && (!locate || ((h) => !!h && sameHere(h, e))(locate(e))));
  }
  async clear() {
    await this.saving;
    this.edits = [];
    this.drift = new Map();
    this.canRestore = await this.store.clear(this.book);
  }
  async restore() {
    await this.saving;
    const w = await this.store.restore(this.book);
    if (w) this.edits = w.edits;
    this.canRestore = false;
    await this.check();
  }
  private save() {
    for (const e of this.drift.keys()) if (!this.edits.includes(e)) this.drift.delete(e);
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
    if (bases.has(repo) && bases.get(repo)!.ref !== ref) throw new Error(`Edits of ${repo} at ${bases.get(repo)!.ref} and ${ref}`);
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
/** Opens a book at the place of an edit's text. */
export const openers = new Map<EditBook, (from: Screen, e: BookEdit) => Promise<void>>();
/** Where a book's texts are written now, from its edit data. */
export const locators = new Map<EditBook, () => Promise<Locate | null>>();
/** The edits a book lets into its patches, where it checks them. */
export const exportFilters = new Map<EditBook, (edits: BookEdit[]) => Promise<BookEdit[]>>();
