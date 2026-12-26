// The one edit mode switch (questbook settings) covers the questbook and the books; dev only, latest version only.
// The book editing code itself is loaded only once edit mode is on (bookKit.ts).

import type { Screen } from '../gui/screen.ts';
import { canChange } from '../version.ts';
import { loadPrefs } from '../prefs.ts';
import type { BookId } from '../routes.ts';
import { startEditing } from './session.ts';
import { EDIT_BOOKS, type BookEdit, type EditBook } from './bookStore.ts';
import type { Locate } from './drift.ts';

export const editMode = { on: false };

type Kit = typeof import('./bookKit.ts');
let loaded: Kit | null = null;
export const loadBookKit = () => import('./bookKit.ts').then((k) => (loaded = k));
/** The book editing code; there once canEditBook says yes. */
export const kit = () => loaded!;

export const isEditBook = (id: BookId): id is EditBook => (EDIT_BOOKS as readonly string[]).includes(id);
export const canEditBook = (id: BookId) => editMode.on && canChange() && isEditBook(id) && loaded !== null;

/** How the Edits screen names a book's edits: set by the book's reader when it loads. */
export const describers = new Map<EditBook, () => Promise<(e: BookEdit) => { group: string; part: string }>>();
/** Opens a book at the place of an edit's text. */
export const openers = new Map<EditBook, (from: Screen, e: BookEdit) => Promise<void>>();
/** Where a book's texts are written now, from its edit data. */
export const locators = new Map<EditBook, () => Promise<Locate | null>>();

/** At startup: back on if it was left on. */
export async function resumeEditMode() {
  if (!canChange() || !loadPrefs().editMode) return;
  editMode.on = true;
  void startEditing();
  await loadBookKit().catch(() => null);
}
