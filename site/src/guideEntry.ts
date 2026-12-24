// What the site needs of the books outside their readers, without loading a reader or a book's index.

import { dataUrl, fetchJson } from './gui/assets.ts';

/** A list by quest from a file of a book's. */
function byQuest<T>(file: string) {
  let bound: Record<string, T[]> | null = null;
  let asked = false;
  /** A quest's own. None until the list has loaded, which the first call starts; `loaded` then hears of it. */
  return (questId: string, loaded: (has: (id: string) => boolean) => void): T[] => {
    const of = (id: string) => (bound && Object.hasOwn(bound, id) ? bound[id] : []);
    if (!asked) {
      asked = true;
      fetchJson<Record<string, T[]>>(dataUrl(file)).then((got) => {
        bound = got;
        loaded((id) => of(id).length > 0);
      }).catch((e) => {
        asked = false;
        console.warn(`${file}:`, e);
      });
    }
    return of(questId);
  };
}

/** The guide pages bound to each quest (by scripts/build-guide.ts). */
export type QuestPages = Record<string, [page: string, title: string][]>;
export const boundPages = byQuest<QuestPages[string][number]>('books/guide/quests.json');
type BoundEntry = [key: string, name: string, page: number];
/** The research that makes what each quest asks for (by scripts/thaum-quests.ts); an empty key is the Thaumonomicon itself. */
export const boundResearch = byQuest<BoundEntry>('books/thaumonomicon/quests.json');
/** The same of the Lexica Botania's entries (by scripts/lexica-quests.ts). */
export const boundLexica = byQuest<BoundEntry>('books/lexica/quests.json');
/** By research instead: the Lexica's entry about the same item (by scripts/build-lexica.ts). */
export const sameInLexica = byQuest<BoundEntry>('books/lexica/research.json');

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
