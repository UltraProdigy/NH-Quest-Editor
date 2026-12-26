// One BookSession per book over the quest editor's IndexedDB store.

import { BookSession } from './bookEdits.ts';
import { bookStore, type EditBook } from './bookStore.ts';
import { idbStore } from './storage.ts';
import { locators } from './mode.ts';

export const bookWork = bookStore(idbStore);
const sessions = new Map<EditBook, BookSession>();
export function bookSession(book: EditBook): BookSession {
  let s = sessions.get(book);
  if (!s) sessions.set(book, (s = new BookSession(book, bookWork, async () => (await locators.get(book)?.()) ?? null)));
  return s;
}
