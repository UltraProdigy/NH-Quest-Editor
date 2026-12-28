// Finds the quests the Thaumonomicon has something for: those that ask for an item NEI shows only one research to make,
// and those that ask for or give the book itself.

import { entryFor, questEntries, type QuestEntries, type Quests, type Shown, type ShownIn } from './book-quests.ts';
import type { NeiIndexShard } from '../src/nei/model.ts';
import type { ItemRef } from '../src/lib/model.ts';

const BOOK = { item: /^thaumcraft:itemthaumonomicon$/i, name: 'Thaumonomicon' };

/** The research an item takes: every recipe of it is on a Thaumcraft tab, and all of them are that research's. */
export const researchFor = (ref: ItemRef, shard: (n: number) => NeiIndexShard, tabs: string[], shownIn: ShownIn): Shown | null =>
  entryFor(ref, shard, tabs, shownIn, (tab) => tab.startsWith('thaumcraft.'));

export const questResearch = (quests: Quests, shard: (n: number) => NeiIndexShard, tabs: string[], shownIn: ShownIn): QuestEntries =>
  questEntries(quests, BOOK, (ref) => [researchFor(ref, shard, tabs, shownIn)]);
