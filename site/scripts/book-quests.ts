// Finds the quests a book has something for, shared by the Thaumonomicon (thaum-quests.ts) and the Lexica Botania
// (lexica-quests.ts). Never by names.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { shardOf, type NeiHandlers, type NeiIndexShard } from '../src/nei/model.ts';
import type { ItemRef, Quest, TaskData } from '../src/lib/model.ts';

/** An entry of a book, with the page and the entry's name. */
export type Shown = [key: string, page: number, name: string];
/** NEI tab -> recipe number -> the entries that show it (recipes.json). */
export type ShownIn = Record<string, Record<number, Shown[]>>;
/** Quest -> entry, name and page; an empty key is the book itself (quests.json). */
export type QuestEntries = Record<string, [key: string, name: string, page: number][]>;
export type Quests = Record<string, Pick<Quest, 'id' | 'tasks' | 'rewards'>>;

/** Notes that an entry's page shows an NEI recipe; an entry's first page counts. */
export function show(shownIn: ShownIn, handler: string, recipe: number, entry: Shown) {
  const at = ((shownIn[handler] ??= {})[recipe] ??= []);
  if (!at.some(([k]) => k === entry[0])) at.push(entry);
}

/** The entry an item takes: every recipe of it is on one of the book's tabs, and all of them are that entry's. */
export function entryFor(ref: ItemRef, shard: (n: number) => NeiIndexShard, tabs: string[], shownIn: ShownIn, own: (tab: string) => boolean): Shown | null {
  // NEI's index leaves out tags, so it can't say which recipe makes an item with one.
  if (ref.ore || ref.dmg === 32767 || ref.nbt || ref.k) return null;
  const key = `${ref.id}@${ref.dmg}`;
  const item = shard(shardOf(key))[key];
  if (item?.gm?.length) return null;
  const all = (item?.m ?? []).flatMap(([h, list]) => list.map((r) => (tabs[h] !== undefined && own(tabs[h]) ? (shownIn[tabs[h]]?.[r] ?? []) : [])));
  const first = all[0]?.[0];
  return first && all.every((list) => list.length > 0 && list.every(([k]) => k === first[0])) ? first : null;
}

const stacks = (t: TaskData) => [t.requiredItems, t.rewards, t.choices].flatMap((l) => (Array.isArray(l) ? (l as ItemRef[]) : []));

/** The quests that ask for or give the book itself, or ask for an item `find` has entries for. */
export function questEntries(quests: Quests, book: { item: RegExp; name: string }, find: (ref: ItemRef) => (Shown | null)[]): QuestEntries {
  const out: QuestEntries = {};
  for (const q of Object.values(quests)) {
    const found: QuestEntries[string] = [];
    if ([...q.tasks, ...q.rewards].flatMap(stacks).some((i) => book.item.test(i.id))) found.push(['', book.name, 0]);
    // What an optional task takes isn't needed.
    for (const ref of q.tasks.filter((t) => !/optional/.test(t.type)).flatMap(stacks)) {
      for (const r of find(ref)) if (r && !found.some(([k]) => k === r[0])) found.push([r[0], r[2], r[1]]);
    }
    if (found.length) out[q.id] = found;
  }
  return out;
}

/** The questbook's quests, and NEI's index and tab names to look their items up in. */
export function readQuests(questbook: string, neiDir: string): { quests: Quests; shard: (n: number) => NeiIndexShard; tabs: string[] } {
  const json = <T>(path: string) => JSON.parse(readFileSync(path, 'utf8')) as T;
  const shards = new Map<number, NeiIndexShard>();
  const shard = (n: number) => {
    if (!shards.has(n)) shards.set(n, json(join(neiDir, 'index', `${n}.json`)));
    return shards.get(n)!;
  };
  return { quests: json<{ quests: Quests }>(questbook).quests, shard, tabs: json<NeiHandlers>(join(neiDir, 'handlers.json')).handlers.map((h) => h.id) };
}
