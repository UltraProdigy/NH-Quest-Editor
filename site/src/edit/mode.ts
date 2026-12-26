// The one edit mode switch for the questbook and the books (dev only, latest version only).

import { canChange } from '../version.ts';
import { loadPrefs } from '../prefs.ts';
import type { BookId } from '../routes.ts';
import { editing, startEditing, stopEditing } from './session.ts';
import { bookStore, EDIT_BOOKS, type EditBook } from './bookStore.ts';
import { idbStore } from './storage.ts';

export const editMode = { on: false };
export const bookWork = bookStore(idbStore);

export const isEditBook = (id: BookId): id is EditBook => (EDIT_BOOKS as readonly string[]).includes(id);
export const canEditBook = (id: BookId) => editMode.on && canChange() && isEditBook(id);

/** At startup: back on if it was left on. */
export function resumeEditMode() {
  if (!canChange() || !loadPrefs().editMode) return;
  editMode.on = true;
  void startEditing();
}

/** The switch on a book's settings (the caller saves prefs.editMode): the questbook follows. */
export async function setEditMode(on: boolean) {
  if (!canChange()) return;
  editMode.on = on;
  if (on) {
    if (!editing.on) await startEditing();
  } else if (editing.on) stopEditing();
}
