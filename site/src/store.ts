// The loaded questbook and the lookups the screens need.

import { fetchJson, dataUrl } from './gui/assets.ts';
import type { Quest, QuestLine, QuestbookData, VendingData, VendingGroup } from './lib/model.ts';
import { groupsByQuest } from './lib/vending.ts';
import { isUnassigned, unassignedLine } from './lib/unassigned.ts';

export let book: QuestbookData;
const dependants = new Map<string, string[]>();
const linesOf = new Map<string, QuestLine[]>();
let unassigned: QuestLine | null = null;

export async function loadQuestbook() {
  setQuestbook(await fetchJson<QuestbookData>(dataUrl('questbook.json')));
}

/** The questbook in English, when a translation is shown over it. */
let english: QuestbookData | null = null;
export const englishBook = () => english ?? book;
export function showTranslated(b: QuestbookData) {
  english ??= book;
  setQuestbook(b);
}

/** Show another questbook (the editor's, after a change) and rebuild the lookups. */
export function setQuestbook(b: QuestbookData) {
  book = b;
  dependants.clear();
  linesOf.clear();
  nbtFluids = null;
  nbtSpecies = null;
  for (const q of Object.values(book.quests)) {
    for (const [pre] of q.pre) {
      const list = dependants.get(pre) ?? [];
      list.push(q.id);
      dependants.set(pre, list);
    }
  }
  for (const l of book.lines) {
    for (const [id] of l.quests) {
      const list = linesOf.get(id) ?? [];
      list.push(l);
      linesOf.set(id, list);
    }
  }
  unassigned = unassignedLine(book);
}

// ---------------------------------------------------------------- vending machine

let vending: VendingData = { format: 1, source: { repo: '', commit: '', date: '' }, groups: [] };
let tradesOf = new Map<string, VendingGroup[]>();

/** The Vending Machine's trades (vending.json); without them quests list no exchanges. */
export async function loadVending() {
  try {
    vending = await fetchJson<VendingData>(dataUrl('vending.json'));
  } catch {
    return;
  }
  tradesOf = groupsByQuest(vending);
}

/** The trade groups a quest unlocks (BqAdapter.getTrades). */
export const questTrades = (id: string): VendingGroup[] => tradesOf.get(id) ?? [];

export const quest = (id: string): Quest | undefined => book.quests[id];
export const line = (id: string): QuestLine | undefined => (isUnassigned(id) ? unassigned ?? undefined : book.lines.find((l) => l.id === id));
/** The quest lines with the quests in none of them as a last one. */
export const shownLines = (): QuestLine[] => (unassigned ? [...book.lines, unassigned] : book.lines);
/** A quest's first line, or the unassigned quests' for a quest in none. */
export const homeLine = (id: string): QuestLine | undefined => linesOf.get(id)?.[0] ?? (unassigned?.quests.some((p) => p[0] === id) ? unassigned : undefined);
export const dependantsOf = (id: string) => dependants.get(id) ?? [];
export const linesContaining = (id: string) => linesOf.get(id) ?? [];
export const isInAnyLine = (id: string) => (linesOf.get(id)?.length ?? 0) > 0;

/**
 * What quest item stacks keep in their NBT, by stack key: the fluid ("Fluid", as fluid containers
 * store it) and the species of Forestry individuals (the genome's first chromosome). Built on
 * first use.
 */
let nbtFluids: Map<string, string> | null = null;
let nbtSpecies: Map<string, string> | null = null;
function readStackNbt() {
  const fluids = (nbtFluids = new Map());
  const species = (nbtSpecies = new Map());
  const walk = (v: unknown) => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    if (typeof o.k === 'string' && o.nbt && typeof o.nbt === 'object') {
      const nbt = o.nbt as Record<string, unknown>;
      const f = nbt.Fluid as Record<string, unknown> | undefined;
      const name = f && (f.FluidName ?? f.fluid);
      if (typeof name === 'string' && name) fluids.set(o.k, name);
      const chromosomes = (nbt.Genome as Record<string, unknown> | undefined)?.Chromosomes;
      if (Array.isArray(chromosomes)) {
        const first = chromosomes.find((c) => c && typeof c === 'object' && Number((c as Record<string, unknown>).Slot) === 0);
        const uid = first && (first as Record<string, unknown>).UID0;
        if (typeof uid === 'string' && uid) species.set(o.k, uid);
      }
    }
    for (const k in o) if (k !== 'nbt') walk(o[k]);
  };
  walk(book.quests);
}
export function questNbtFluid(key: string): string | undefined {
  if (!nbtFluids) readStackNbt();
  return nbtFluids!.get(key);
}
export function questNbtSpecies(key: string): string | undefined {
  if (!nbtSpecies) readStackNbt();
  return nbtSpecies!.get(key);
}

/** A quest property with the database default applied. */
export function prop<T = unknown>(q: Quest, key: string): T {
  return (key in q.props ? q.props[key] : book.defaults[key]) as T;
}

/** Quest ids are URL-safe base64 with "==" padding; links drop the padding. */
export const shortId = (id: string) => id.replace(/=+$/, '');
export function fullId(s: string): string {
  if (book.quests[s]) return s;
  const padded = s + '='.repeat((4 - (s.length % 4)) % 4);
  return padded;
}

// ---------------------------------------------------------------- display state

/**
 * There is no player on the site, so every quest is drawn in one state. "unlocked" matches what
 * a player sees for available quests; the other states let people preview the other frames.
 */
export type QuestState = 'LOCKED' | 'UNLOCKED' | 'UNCLAIMED' | 'COMPLETED' | 'REPEATABLE';
export const view = {
  state: 'UNLOCKED' as QuestState,
};

export const questState = (_q: Quest): QuestState => view.state;
