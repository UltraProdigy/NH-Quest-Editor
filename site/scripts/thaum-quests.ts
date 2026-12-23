// Finds the quests the Thaumonomicon has something for: those that ask for an item NEI shows only one research to make,
// and those that ask for or give the book itself. Never by names.

import { shardOf, type NeiIndexShard } from '../src/nei/model.ts';
import type { ItemRef, Quest, TaskData } from '../src/lib/model.ts';

/** NEI tab -> recipe number -> the research that show it, with their page and name (recipes.json). */
export type ShownIn = Record<string, Record<number, [key: string, page: number, name: string][]>>;
/** Quest -> research, name and page; an empty key is the book itself. */
export type QuestResearch = Record<string, [key: string, name: string, page: number][]>;

const BOOK = /^thaumcraft:itemthaumonomicon$/i;

/** The research an item takes: every recipe of it is on a Thaumcraft tab, and all of them are that research's. */
export function researchFor(ref: ItemRef, shard: (n: number) => NeiIndexShard, tabs: string[], shownIn: ShownIn): [key: string, page: number, name: string] | null {
  // NEI's index leaves out tags, so it can't say which recipe makes an item with one.
  if (ref.ore || ref.dmg === 32767 || ref.nbt || ref.k) return null;
  const key = `${ref.id}@${ref.dmg}`;
  const item = shard(shardOf(key))[key];
  if (item?.gm?.length) return null;
  const all = (item?.m ?? []).flatMap(([h, list]) => list.map((r) => (tabs[h]?.startsWith('thaumcraft.') ? (shownIn[tabs[h]]?.[r] ?? []) : [])));
  const first = all[0]?.[0];
  return first && all.every((list) => list.length > 0 && list.every(([k]) => k === first[0])) ? first : null;
}

const stacks = (t: TaskData) => [t.requiredItems, t.rewards, t.choices].flatMap((l) => (Array.isArray(l) ? (l as ItemRef[]) : []));

export function questResearch(quests: Record<string, Pick<Quest, 'id' | 'tasks' | 'rewards'>>, shard: (n: number) => NeiIndexShard, tabs: string[], shownIn: ShownIn): QuestResearch {
  const out: QuestResearch = {};
  for (const q of Object.values(quests)) {
    const found: QuestResearch[string] = [];
    if ([...q.tasks, ...q.rewards].flatMap(stacks).some((i) => BOOK.test(i.id))) found.push(['', 'Thaumonomicon', 0]);
    // What an optional task takes isn't needed.
    for (const ref of q.tasks.filter((t) => !/optional/.test(t.type)).flatMap(stacks)) {
      const r = researchFor(ref, shard, tabs, shownIn);
      if (r && !found.some(([k]) => k === r[0])) found.push([r[0], r[2], r[1]]);
    }
    if (found.length) out[q.id] = found;
  }
  return out;
}
