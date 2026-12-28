// Comparing the version shown (after) with another one (before): load the other questbook and
// start review mode with the changes.

import type { QuestbookData } from '../lib/model.ts';
import { startCompare, stopReview, reviewing } from '../review/session.ts';
import { fetchJson } from '../gui/assets.ts';
import { englishBook } from '../store.ts';
import { version, dataUrlOf, loadManifest } from '../version.ts';
import { compareItems } from './quests.ts';

const books = new Map<string, Promise<QuestbookData>>();
/** A version's questbook (the one shown is already loaded). */
export function versionBook(id: string): Promise<QuestbookData> {
  if (id === version.id) return Promise.resolve(englishBook());
  let p = books.get(id);
  if (!p) {
    p = loadManifest(id).then(() => fetchJson<QuestbookData>(dataUrlOf(id, 'questbook.json')));
    p.catch(() => books.delete(id));
    books.set(id, p);
  }
  return p;
}

/** Compare the version shown with `from`: its questbook is shown as "before". */
export function startVersionCompare(from: string) {
  // Back to the version's own questbook first, if another review or comparison shows its own.
  if (reviewing.data || reviewing.number || reviewing.compare) stopReview();
  const after = englishBook();
  return startCompare(from, version.id, async () => {
    const before = await versionBook(from);
    // Let the loading message show before the work blocks the page.
    await new Promise((r) => setTimeout(r, 0));
    return { result: { before, after, baseBook: before, headBook: after }, items: compareItems(before, after) };
  });
}
