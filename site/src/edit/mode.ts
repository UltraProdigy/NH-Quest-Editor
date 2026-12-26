// The one edit mode switch (questbook settings) covers the questbook and the books; dev only, latest version only.

import { canChange } from '../version.ts';
import { loadPrefs } from '../prefs.ts';
import type { BookId } from '../routes.ts';
import { startEditing } from './session.ts';
import { bookStore, EDIT_BOOKS, type EditBook } from './bookStore.ts';
import { idbStore } from './storage.ts';
import { BookSession, locators } from './bookEdits.ts';

export const editMode = { on: false };
export const bookWork = bookStore(idbStore);
const sessions = new Map<EditBook, BookSession>();
export function bookSession(book: EditBook): BookSession {
  let s = sessions.get(book);
  if (!s) sessions.set(book, (s = new BookSession(book, bookWork, async () => (await locators.get(book)?.()) ?? null)));
  return s;
}

export const isEditBook = (id: BookId): id is EditBook => (EDIT_BOOKS as readonly string[]).includes(id);
export const canEditBook = (id: BookId) => editMode.on && canChange() && isEditBook(id);

/** At startup: back on if it was left on. */
export function resumeEditMode() {
  if (!canChange() || !loadPrefs().editMode) return;
  editMode.on = true;
  void startEditing();
}
