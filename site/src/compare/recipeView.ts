// The NEI recipe changes between two versions, read from the build's data/changes/ file and added
// to the recipe data of the version shown, so NEI's own recipe window can draw them.

import { fetchJson } from '../gui/assets.ts';
import {
  loadNei, handlerList, itemIndexOf, itemName, oreEntries, slotItems, addHandler, addItem, addOre, addPicture, addMob,
  extraRecipes, type HandlerRecipes, type RecipeNote,
} from '../nei/data.ts';
import { recipeSlots, type PlacedSlot } from '../nei/handlers.ts';
import { descriptionLines } from '../nei/gt.ts';
import type { NeiHandler, NeiRecipe, Slot } from '../nei/model.ts';
import { dataUrlOf, labelOf, loadManifest, version } from '../version.ts';
import { mapHandler, mapRecipe, pairFile, versionOrder, SIDE, HEIGHT, type HandlerChange, type VersionChanges } from './recipes.ts';

export type RowKind = 'before' | 'after' | 'added' | 'removed';
export interface Row {
  recipe: NeiRecipe;
  kind: RowKind;
  /** The items it makes and uses (by key), for finding an item's changes. */
  keys: Set<string>;
  /** For a changed recipe, what differs from the other half of its pair (worked out when first drawn). */
  marks?: RecipeNote['marks'];
}

export interface DiffHandler {
  name: string;
  /** The handler added to NEI's list for these recipes. */
  h: number;
  added: number;
  removed: number;
  changed: number;
  /** Recipe counts before and after. */
  n: [number, number];
  /** Only in the version before (0) or after (1). */
  only?: 0 | 1;
  /** Changed recipes as before, after; then the new ones; then the removed ones. */
  rows: Row[];
}

export interface RecipeDiff {
  from: string;
  to: string;
  handlers: DiffHandler[];
  /** Items NEI lists only after (added) or only before (removed), as names. */
  items: { added: string[]; removed: string[] };
}

const rowsOf = new Map<number, Row[]>();
const NOTE_COLOR: Record<RowKind, number> = { before: 0xffffaa00, after: 0xff55aaff, added: 0xff55ff55, removed: 0xffff5555 };
const NOTE_CODE: Record<RowKind, string> = { before: '§6', after: '§9', added: '§a', removed: '§c' };
let noteText: Record<RowKind, string> = { before: '', after: '', added: '', removed: '' };

extraRecipes.get = (h, r) => rowsOf.get(h)?.[r]?.recipe ?? null;
extraRecipes.note = (h, r) => {
  const rows = rowsOf.get(h);
  const row = rows?.[r];
  if (!rows || !row) return null;
  return { text: NOTE_CODE[row.kind] + noteText[row.kind], color: NOTE_COLOR[row.kind], marks: marksOf(h, rows, r) };
};

/** What differs between the two halves of a changed pair, for both of them at once. */
function marksOf(h: number, rows: Row[], r: number): Row['marks'] {
  const row = rows[r];
  if (row.kind !== 'before' && row.kind !== 'after') return undefined;
  if (row.marks) return row.marks;
  const def = handlerList()[h];
  const [a, b] = row.kind === 'before' ? [row, rows[r + 1]] : [rows[r - 1], row];
  if (!def || !a || !b) return undefined;
  const sa = recipeSlots(def, a.recipe, 0).filter((s) => !s.other);
  const sb = recipeSlots(def, b.recipe, 0).filter((s) => !s.other);
  // A shaped recipe's stacks only match in place; elsewhere a stack that moved is not a change.
  const inPlace = def.kind === 'shaped';
  const la = def.kind === 'gt' ? descriptionLines(def, a.recipe) : [];
  const lb = def.kind === 'gt' ? descriptionLines(def, b.recipe) : [];
  a.marks = { slots: changedSlots(sa, sb, inPlace), lines: changedLines(la, lb) };
  b.marks = { slots: changedSlots(sb, sa, inPlace), lines: changedLines(lb, la) };
  return row.marks;
}

const slotPos = (s: PlacedSlot) => `${s.x},${s.y}`;
const slotGroup = (s: PlacedSlot) => `${s.input ? 1 : 0}${s.fluid ? 1 : 0}`;
function slotKey(s: Slot): string {
  if (typeof s === 'number') return `${s}|1||`;
  const items = s.o !== undefined ? `o${s.o}` : slotItems(s).join(',');
  return `${items}|${s.n ?? 1}|${s.c ?? ''}|${s.nc ?? ''}`;
}

/** The stacks of `mine` with no same stack in `theirs`: in the same place, or (unless inPlace) anywhere in its group. */
function changedSlots(mine: PlacedSlot[], theirs: PlacedSlot[], inPlace: boolean): Set<string> {
  const at = new Map(theirs.map((s) => [slotPos(s), s]));
  const used = new Set<PlacedSlot>();
  const loose: PlacedSlot[] = [];
  for (const s of mine) {
    const t = at.get(slotPos(s));
    if (t && slotKey(t.slot) === slotKey(s.slot)) used.add(t);
    else loose.push(s);
  }
  const out = new Set<string>();
  for (const s of loose) {
    const key = slotKey(s.slot), group = slotGroup(s);
    const t = inPlace ? undefined : theirs.find((o) => !used.has(o) && slotGroup(o) === group && slotKey(o.slot) === key);
    if (t) used.add(t);
    else out.add(slotPos(s));
  }
  return out;
}

function changedLines(mine: string[], theirs: string[]): Set<number> {
  const left = new Map<string, number>();
  for (const l of theirs) left.set(l, (left.get(l) ?? 0) + 1);
  const out = new Set<number>();
  mine.forEach((l, i) => {
    const n = left.get(l) ?? 0;
    if (n) left.set(l, n - 1);
    else if (l) out.add(i);
  });
  return out;
}

const loaded = new Map<string, Promise<RecipeDiff | null>>();

/** The recipe changes from `from` to the version shown; null when the site has no data for them. */
export function recipeDiff(from: string): Promise<RecipeDiff | null> {
  const to = version.id;
  let p = loaded.get(from);
  if (!p) {
    p = load(from, to).catch((e) => {
      console.warn('No recipe changes:', e);
      loaded.delete(from);
      return null;
    });
    loaded.set(from, p);
  }
  return p.then((d) => {
    if (d) setNotes(d);
    return d;
  });
}

function setNotes(d: RecipeDiff) {
  noteText = { before: `As in ${labelOf(d.from)}`, after: `As in ${labelOf(d.to)}`, added: `New in ${labelOf(d.to)}`, removed: `Not in ${labelOf(d.to)}` };
}

async function load(from: string, to: string): Promise<RecipeDiff | null> {
  if (!(await loadNei())) return null;
  const [older, newer] = versionOrder([from, to]);
  const file = await fetchJson<VersionChanges>(`${import.meta.env.BASE_URL}data/changes/${pairFile(older, newer)}`);
  const toNewer = newer === to;
  const here = toNewer ? 1 : 0;
  await Promise.all([loadManifest(older), loadManifest(newer)]);
  const nei = (side: number, path: string) => dataUrlOf(side === 1 ? newer : older, `nei/${path}`);

  // The file's items and ore names in this version's tables.
  const itemAt = file.keys.map((k, i) => itemIndexOf(k) ?? addItem(k, file.names[i]));
  const oreByName = new Map<string, number>();
  oreEntries().forEach(([name], o) => oreByName.set(name, o));
  const oreAt = file.ores.map((name) => oreByName.get(name) ?? addOre(name, []));
  const item = (i: number) => itemAt[i] ?? -1;
  const ore = (o: number) => oreAt[o] ?? -1;

  // Pictures and mobs of the other version are drawn from its own data.
  const pics = new Map<string, number>(), mobs = new Map<string, number>();
  const local = (r: NeiRecipe): NeiRecipe => {
    const raw = r as NeiRecipe & Record<string, unknown>;
    const side = raw[SIDE] as number | undefined;
    const m = mapRecipe(r, item, ore) as NeiRecipe & Record<string, unknown>;
    delete m[SIDE];
    delete m[HEIGHT];
    if (side !== undefined && side !== here) {
      for (const k of ['bg', 'fg'] as const) {
        const n = m[k];
        if (n === undefined) continue;
        const dims = file.pics[side as 0 | 1][n];
        const id = `${side}:${n}`;
        if (!pics.has(id)) pics.set(id, dims ? addPicture(nei(side, `pictures/${n}.png`), dims) : -1);
        const p = pics.get(id)!;
        if (p >= 0) m[k] = p;
        else delete m[k];
      }
      if (m.mob !== undefined) {
        const id = `${side}:${m.mob}`;
        if (!mobs.has(id)) mobs.set(id, addMob(nei(side, `mobs/${m.mob}.png`)));
        m.mob = mobs.get(id)!;
      }
    }
    return m;
  };
  const heightOf = (r: NeiRecipe) => (r as NeiRecipe & Record<string, unknown>)[HEIGHT] as number | undefined;

  const exported = handlerList().filter((h) => h.kind !== 'quest');
  const handlers: DiffHandler[] = [];
  for (const c of file.handlers) {
    const before = toNewer ? c.del : c.add, after = toNewer ? c.add : c.del;
    const pairs = c.chg.map(([a, b]) => (toNewer ? [a, b] : [b, a]));
    const raw: { r: NeiRecipe; kind: RowKind }[] = [
      ...pairs.flatMap(([b, a]) => [{ r: b, kind: 'before' as const }, { r: a, kind: 'after' as const }]),
      ...after.map((r) => ({ r, kind: 'added' as const })),
      ...before.map((r) => ({ r, kind: 'removed' as const })),
    ];
    const rows: Row[] = raw.map(({ r, kind }) => {
      const recipe = local(r);
      return { recipe, kind, keys: recipeKeys(recipe) };
    });
    const base = baseHandler(c, toNewer, exported, item, ore);
    if (!base) continue;
    const heights = raw.map(({ r }) => heightOf(r) ?? base.height);
    const def: NeiHandler = {
      ...base,
      id: `compare:${base.id}`,
      chunks: [],
      count: rows.length,
      ...(raw.some(({ r }) => heightOf(r) !== undefined) ? { heights } : {}),
    };
    const h = addHandler(def);
    rowsOf.set(h, rows);
    const only = c.only === undefined ? undefined : ((toNewer ? c.only : 1 - c.only) as 0 | 1);
    handlers.push({
      name: c.name,
      h,
      added: after.length,
      removed: before.length,
      changed: pairs.length,
      n: toNewer ? c.n : [c.n[1], c.n[0]],
      only,
      rows,
    });
  }
  const names = (l: number[]) => l.map((i) => file.names[i]).sort((a, b) => a.localeCompare(b));
  return {
    from,
    to,
    handlers,
    items: { added: names(toNewer ? file.items.add : file.items.del), removed: names(toNewer ? file.items.del : file.items.add) },
  };
}

/** The handler of the version shown that a change is about, or the other version's description of it. */
function baseHandler(c: HandlerChange, toNewer: boolean, exported: NeiHandler[], item: (i: number) => number, ore: (o: number) => number): NeiHandler | null {
  const id = toNewer ? c.id : (c.was ?? c.id);
  const mine = exported.find((h) => h.id === id) ?? (c.def ? null : exported.find((h) => h.name === c.name));
  if (mine) return mine;
  return c.def ? mapHandler(c.def, item, ore) : null;
}

function slotKeys(s: Slot | null | undefined, out: Set<string>) {
  if (s === null || s === undefined) return;
  for (const i of slotItems(s)) {
    const name = itemName(i);
    if (name) out.add(name.toLowerCase());
  }
}

/** The names of everything a recipe shows, lower case. */
function recipeKeys(r: NeiRecipe): Set<string> {
  const out = new Set<string>();
  for (const s of r.g ?? []) slotKeys(s, out);
  slotKeys(r.o, out);
  slotKeys(r.i, out);
  for (const k of ['ii', 'io', 'fi', 'fo', 'sp'] as const) for (const s of r[k] ?? []) slotKeys(s, out);
  for (const p of r.ps ?? []) slotKeys(p.s, out);
  return out;
}

/** The rows matching a search (part of an item's name), as NEI recipe lists; changed pairs stay together. */
export type ChangeKind = 'changed' | 'added' | 'removed';
export const changeKind = (k: RowKind): ChangeKind => (k === 'before' || k === 'after' ? 'changed' : k);

export function rowsMatching(d: RecipeDiff, search: string, kinds?: Set<ChangeKind>): { handler: DiffHandler; recipes: number[] }[] {
  const q = search.trim().toLowerCase();
  const out: { handler: DiffHandler; recipes: number[] }[] = [];
  for (const h of d.handlers) {
    const keep = new Set<number>();
    h.rows.forEach((row, i) => {
      if (kinds && !kinds.has(changeKind(row.kind))) return;
      if (q && ![...row.keys].some((k) => k.includes(q))) return;
      keep.add(i);
      // The other half of a changed pair.
      if (row.kind === 'before') keep.add(i + 1);
      if (row.kind === 'after') keep.add(i - 1);
    });
    if (keep.size) out.push({ handler: h, recipes: [...keep].sort((a, b) => a - b) });
  }
  return out;
}

export const asLookup = (list: { handler: DiffHandler; recipes: number[] }[]): HandlerRecipes[] =>
  list.map((e) => ({ handler: e.handler.h, recipes: e.recipes }));
