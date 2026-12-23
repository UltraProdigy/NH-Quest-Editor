// What the site needs of the guide outside its reader, without loading the reader or the guide's index.

import { dataUrl, fetchJson } from './gui/assets.ts';

/** The guide pages bound to each quest (books/guide/quests.json, by scripts/build-guide.ts). */
export type QuestPages = Record<string, [page: string, title: string][]>;

let bound: QuestPages | null = null;
let asked = false;

/** A quest's guide pages. None until the list has loaded, which the first call starts; `loaded` then hears of it. */
export function boundPages(questId: string, loaded: (has: (id: string) => boolean) => void): QuestPages[string] {
  const of = (id: string) => (bound && Object.hasOwn(bound, id) ? bound[id] : []);
  if (!asked) {
    asked = true;
    fetchJson<QuestPages>(dataUrl('books/guide/quests.json')).then((got) => {
      bound = got;
      loaded((id) => of(id).length > 0);
    }).catch((e) => {
      asked = false;
      console.warn('Guide:', e);
    });
  }
  return of(questId);
}

/** Opens a book's reader; false when it can't load, after `failed`. */
export async function withReader<T>(load: () => Promise<T>, open: (reader: T) => void, failed: () => void): Promise<boolean> {
  let reader: T;
  try {
    reader = await load();
  } catch (e) {
    console.warn('Reader:', e);
    failed();
    return false;
  }
  open(reader);
  return true;
}
