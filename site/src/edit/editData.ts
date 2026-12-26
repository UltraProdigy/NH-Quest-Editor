// Where each text of a book can be changed upstream: books/<book>/edit.json, written by dev builds only and loaded in edit mode.

import { dataUrl } from '../gui/assets.ts';
import type { EditBook } from './bookStore.ts';
import { canEditBook } from './mode.ts';

export interface LangFile { mod: string; repo: string; path: string; ref: string }
/** The lang key, its file in `files`, and the value as written where it isn't the text shown. The key alone: made in code. */
export type EditText = [key: string, file?: number, raw?: string];
export interface LangTexts { name?: EditText; about?: EditText; tagline?: EditText; pages?: Record<string, EditText> }
export interface ThaumEdit { v: 1; files: LangFile[]; research: Record<string, LangTexts> }
/** Pages by number from 1; "<n>.top" is the text above a recipe. */
export interface LexicaEdit { v: 1; files: LangFile[]; entries: Record<string, LangTexts> }
/** Page id -> its file in `repo` at `ref`. */
export interface GuideEdit { v: 1; repo: string; ref: string; pages: Record<string, string> }
export interface EditData { guide: GuideEdit; thaumonomicon: ThaumEdit; lexica: LexicaEdit }

const loaded = new Map<EditBook, Promise<unknown>>();

/** Null outside edit mode, or when the build has none. */
export function loadEditData<B extends EditBook>(book: B): Promise<EditData[B] | null> {
  if (!canEditBook(book)) return Promise.resolve(null);
  let p = loaded.get(book);
  if (!p) {
    p = fetch(dataUrl(`books/${book}/edit.json`)).then((r) => (r.ok ? r.json() : null)).then((d) => (d?.v === 1 ? d : null));
    p.then((d) => d ?? loaded.delete(book), () => loaded.delete(book));
    loaded.set(book, p);
  }
  return p.catch(() => null) as Promise<EditData[B] | null>;
}
