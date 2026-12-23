// Finds the quests the Lexica Botania has something for: those that ask for a Botania item an entry explains, or for any
// item whose NEI recipes are all one entry's, and those that ask for or give the book itself.

import { keyOf } from './book-data.ts';
import { entryFor, questEntries, type QuestEntries, type Quests, type Shown, type ShownIn } from './book-quests.ts';
import type { NeiIndexShard } from '../src/nei/model.ts';
import type { ItemRef } from '../src/lib/model.ts';

const BOOK = { item: /^botania:lexicon$/i, name: 'Lexica Botania' };

/** An item's tag as the game writes it, when it is only texts (a flower's type); null when that can't be told. */
function tagText(nbt: unknown): string | null {
  if (nbt === undefined || nbt === null) return '';
  const all = typeof nbt === 'object' && !Array.isArray(nbt) ? Object.entries(nbt) : null;
  if (!all?.every(([k, v]) => /^\w+$/.test(k) && typeof v === 'string' && !/["\\]/.test(v))) return null;
  return all.length > 1 ? null : `{${all.map(([k, v]) => `${k}:"${v}"`).join('')}}`;
}

/** The entry that explains a Botania item, by the book's own list. */
export function explains(ref: ItemRef, explained: Map<string, Shown>): Shown | null {
  if (ref.ore || ref.dmg === 32767 || !/^(botania|botanichorizons):/i.test(ref.id)) return null;
  const nbt = tagText(ref.nbt);
  // `k` without a tag to read: the item has one the questbook's data doesn't show.
  if (nbt === null || (ref.k && !nbt)) return null;
  return explained.get(keyOf({ item: `${ref.id}@${ref.dmg}`, nbt })) ?? null;
}

export const questLexica = (quests: Quests, shard: (n: number) => NeiIndexShard, tabs: string[], shownIn: ShownIn, explained: Map<string, Shown>): QuestEntries =>
  questEntries(quests, BOOK, (ref) => [explains(ref, explained), entryFor(ref, shard, tabs, shownIn, () => true)]);
