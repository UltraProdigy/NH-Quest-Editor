// NEI recipe changes between two versions (data/changes/<older>..<newer>.json): the format, how the
// build works it out (scripts/build-changes.ts) and the slot mapping both sides share.
//
// A changes file has its own item and ore tables: its recipes' slots point into them, so the file
// does not depend on either version's items.json. The site maps them onto the version it shows.

import type { NeiHandler, NeiItems, NeiRecipe, Slot } from '../nei/model.ts';

/** Picture position and size, as NeiHandlers.pics. */
export type Pic = [x: number, y: number, w: number, h: number];

export interface HandlerChange {
  id: string;
  name: string;
  /** Recipe counts in the older and newer version (0 when the version has no such handler). */
  n: [number, number];
  add: NeiRecipe[];
  del: NeiRecipe[];
  /** A recipe of the older version and what it became. */
  chg: [NeiRecipe, NeiRecipe][];
  /** Set when only one version has the handler (0 older, 1 newer), with its description from there. */
  only?: 0 | 1;
  def?: NeiHandler;
  /** The older version's id for the handler, when it was numbered differently there. */
  was?: string;
}

export interface VersionChanges {
  format: 1;
  from: string;
  to: string;
  keys: string[];
  names: string[];
  ores: string[];
  /** Pictures the recipes use, by version (0 older, 1 newer) and number. */
  pics: [Record<number, Pic>, Record<number, Pic>];
  /** Items NEI lists in only one of the versions (indexes into keys). */
  items: { add: number[]; del: number[] };
  handlers: HandlerChange[];
}

/** Which version a recipe in a changes file comes from (for its pictures): 0 older, 1 newer. */
export type Side = 0 | 1;
export const SIDE = '_v';
/** A recipe's height, for handlers whose recipes differ in height (NeiHandler.heights). */
export const HEIGHT = '_h';

// ---------------------------------------------------------------- versions

/** Version ids from oldest to newest: saved versions by number, then the latest daily. */
export function versionOrder(ids: string[]): string[] {
  const saved = ids.filter((id) => id !== 'latest').sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return ids.includes('latest') ? [...saved, 'latest'] : saved;
}

export const pairFile = (older: string, newer: string) => `${older}..${newer}.json`;

// ---------------------------------------------------------------- slots

/** Every slot of a recipe, mapped: items and ore entries through the given functions. */
export function mapRecipe<T>(r: NeiRecipe, item: (i: number) => T, ore: (o: number) => T): NeiRecipe {
  const slot = (s: Slot): Slot => {
    if (typeof s === 'number') return (s < 0 ? s : item(s)) as Slot;
    const o: Record<string, unknown> = { ...s };
    if (s.i !== undefined) o.i = typeof s.i === 'number' ? (s.i < 0 ? s.i : item(s.i)) : s.i.map(item);
    if (s.o !== undefined) o.o = ore(s.o);
    return o as Slot;
  };
  const list = (l?: Slot[]) => l?.map(slot);
  const out: NeiRecipe = { ...r };
  if (r.g) out.g = r.g.map((s) => (s === null ? null : slot(s)));
  if (r.o !== undefined) out.o = slot(r.o);
  if (r.i !== undefined) out.i = slot(r.i);
  for (const k of ['ii', 'io', 'fi', 'fo', 'sp'] as const) if (r[k]) out[k] = list(r[k]);
  if (r.ps) out.ps = r.ps.map((p) => ({ ...p, s: slot(p.s) }));
  return out;
}

export function mapHandler<T>(h: NeiHandler, item: (i: number) => T, ore: (o: number) => T): NeiHandler {
  const one = (s: Slot) => mapRecipe({ o: s }, item, ore).o!;
  return { ...h, catalysts: h.catalysts.map(one), ...(h.icon !== undefined ? { icon: one(h.icon) } : {}) };
}

/** The items (and ore entries) of the slots that make things, and of the slots that are used. */
export function sides(h: NeiHandler, r: NeiRecipe): { out: Slot[]; in: Slot[] } {
  switch (h.kind) {
    case 'gt':
      return { out: [...(r.io ?? []), ...(r.fo ?? [])], in: [...(r.ii ?? []), ...(r.fi ?? []), ...(r.sp ?? [])] };
    case 'generic':
      return { out: (r.ps ?? []).filter((p) => p.r === 1).map((p) => p.s), in: (r.ps ?? []).filter((p) => p.r !== 1).map((p) => p.s) };
    default:
      return { out: r.o !== undefined ? [r.o] : [], in: [...(r.g ?? []).filter((s): s is Slot => s !== null), ...(r.i !== undefined ? [r.i] : [])] };
  }
}

// ---------------------------------------------------------------- the diff (build time)

export interface VersionData {
  id: string;
  items: NeiItems;
  handlers: NeiHandler[];
  pics: Pic[];
  /** Recipes by handler index. */
  recipes: NeiRecipe[][];
}

interface Prepared {
  /** Each recipe as text, with items by key and pictures by content. */
  canon: string[][];
  /** Output and input keys of each recipe. */
  outs: string[][][];
  ins: string[][][];
}

const prepared = new WeakMap<VersionData, Prepared>();

function prepare(v: VersionData): Prepared {
  let p = prepared.get(v);
  if (p) return p;
  const keys = v.items.keys;
  const ores = v.items.ore;
  // NEI's fluid display stacks are numbered by fluid id, which moves between versions: go by the
  // fluid they show.
  // Stacks with NBT are keyed by a hash of it, and the NBT often holds numeric block or item ids
  // (facades, fluid cells), which move too: those go by their name.
  const fluid = v.items.fluid ?? {};
  const keyOf = (i: number) => {
    const k = fluid[i] ?? keys[i] ?? `?${i}`;
    const at = k.indexOf('#');
    return at < 0 ? k : `${k.slice(0, at)}#${v.items.names[i]}`;
  };
  const oreOf = (o: number) => `ore:${ores[o]?.[0] ?? o}`;
  const slotKeys = (s: Slot): string[] => {
    if (typeof s === 'number') return s < 0 ? [] : [keyOf(s)];
    const out: string[] = [];
    if (s.i !== undefined) for (const i of typeof s.i === 'number' ? [s.i] : s.i) if (i >= 0) out.push(keyOf(i));
    if (s.o !== undefined) out.push(oreOf(s.o));
    return out;
  };
  p = { canon: [], outs: [], ins: [] };
  v.handlers.forEach((h, hi) => {
    const list = v.recipes[hi] ?? [];
    const mapped = list.map((r) => mapRecipe(r, keyOf, oreOf));
    // Some handlers fill a slot of every recipe with one or two example stacks (fuel's thing being
    // smelted, which NEI cycles through as it exports): those say nothing about the recipe.
    const fixed = new Set<string>();
    if (h.kind === 'generic' && list.length >= 100) {
      const at = new Map<string, Map<string, number>>();
      for (const m of mapped)
        for (const g of m.ps ?? []) {
          const where = `${g.x},${g.y},${g.r}`, c = at.get(where) ?? new Map<string, number>();
          c.set(JSON.stringify(g), (c.get(JSON.stringify(g)) ?? 0) + 1);
          at.set(where, c);
        }
      for (const c of at.values()) {
        let n = 0;
        for (const k of c.values()) n += k;
        if (c.size <= 2 && n === list.length) for (const q of c.keys()) fixed.add(q);
      }
    }
    const keep = (r: NeiRecipe, m: NeiRecipe) => (r.ps ?? []).filter((_, i) => !fixed.has(JSON.stringify(m.ps![i])));
    p!.canon[hi] = mapped.map((m) => {
      // Pictures are captured from the game on each export and differ in a pixel here and there,
      // so they are left out. Alternatives in a slot are the same in any order, and GregTech's
      // data sticks carry the research in their NBT, which their recipe already shows.
      delete m.bg;
      delete m.fg;
      delete m.mob;
      const sorted = (s: Slot | null): Slot | null =>
        s && typeof s === 'object' && Array.isArray(s.i) ? { ...s, i: [...(s.i as unknown as string[])].sort() as unknown as number[] } : s;
      if (m.g) m.g = m.g.map(sorted);
      // GregTech's input and output lists read the same in any order (each stack keeps its amount
      // and chance).
      for (const k of ['ii', 'io', 'fi', 'fo'] as const)
        if (m[k]) m[k] = m[k]!.map((s) => JSON.stringify(sorted(s))).sort().map((t) => JSON.parse(t) as Slot);
      if (m.sp) m.sp = m.sp.map((s) => JSON.parse(JSON.stringify(sorted(s)).replace(/#[^"]*"/g, '"')) as Slot);
      if (m.ps) m.ps = m.ps.filter((g) => !fixed.has(JSON.stringify(g))).map((g) => ({ ...g, s: sorted(g.s)! }));
      // Lists in text ("Likes: Plains, Forest") come in any order.
      if (m.tx) m.tx = m.tx.map((t) => [String(t[0]).replace(/: (.*, .*)$/, (_, l: string) => ': ' + l.split(', ').sort().join(', ')), ...t.slice(1)] as typeof t);
      return JSON.stringify(m);
    });
    const side = list.map((r) => sides(h, h.kind === 'generic' ? { ...r, ps: keep(r, mapRecipe(r, keyOf, oreOf)) } : r));
    p!.outs[hi] = side.map((x) => x.out.map((s) => slotKeys(s).join('|')));
    p!.ins[hi] = side.map((x) => x.in.flatMap(slotKeys));
  });
  prepared.set(v, p);
  return p;
}

/** Pair up removed and added recipes that make the same things, most alike first. */
function pairUp(dels: number[], adds: number[], outA: string[][], outB: string[][], inA: string[][], inB: string[][]): [number, number][] {
  const sig = (o: string[]) => [...new Set(o)].sort().join('\n');
  const groups = new Map<string, { d: number[]; a: number[] }>();
  for (const d of dels) {
    const s = sig(outA[d]);
    if (!s) continue;
    const g = groups.get(s) ?? { d: [], a: [] };
    g.d.push(d);
    groups.set(s, g);
  }
  for (const a of adds) {
    const g = groups.get(sig(outB[a]));
    if (g) g.a.push(a);
  }
  const pairs: [number, number][] = [];
  for (const g of groups.values()) {
    if (!g.a.length) continue;
    if (g.d.length * g.a.length > 2500) {
      // Too many to compare each with each: pair them in order.
      for (let k = 0; k < Math.min(g.d.length, g.a.length); k++) pairs.push([g.d[k], g.a[k]]);
      continue;
    }
    const scored: [number, number, number][] = [];
    for (const d of g.d) {
      const set = new Set(inA[d]);
      for (const a of g.a) {
        let common = 0;
        for (const k of new Set(inB[a])) if (set.has(k)) common++;
        scored.push([common, d, a]);
      }
    }
    scored.sort((x, y) => y[0] - x[0] || x[1] - y[1] || x[2] - y[2]);
    const usedD = new Set<number>(), usedA = new Set<number>();
    for (const [, d, a] of scored) {
      if (usedD.has(d) || usedA.has(a)) continue;
      usedD.add(d);
      usedA.add(a);
      pairs.push([d, a]);
    }
  }
  return pairs.sort((x, y) => x[1] - y[1]);
}

/** What changed in the recipes from version a (older) to b (newer). */
export function diffVersions(a: VersionData, b: VersionData): VersionChanges {
  const pa = prepare(a), pb = prepare(b);

  // The file's own item and ore tables.
  const keys: string[] = [], names: string[] = [], ores: string[] = [];
  const keyAt = new Map<string, number>(), oreAt = new Map<string, number>();
  const nameOf = new Map<string, string>();
  for (const v of [a, b]) v.items.keys.forEach((k, i) => nameOf.set(k, v.items.names[i]));
  const fileKey = (k: string) => {
    let n = keyAt.get(k);
    if (n === undefined) {
      keyAt.set(k, (n = keys.length));
      keys.push(k);
      names.push(nameOf.get(k) ?? k);
    }
    return n;
  };
  const fileOre = (name: string) => {
    let n = oreAt.get(name);
    if (n === undefined) {
      oreAt.set(name, (n = ores.length));
      ores.push(name);
    }
    return n;
  };
  const pics: VersionChanges['pics'] = [{}, {}];
  const portable = (v: VersionData, side: Side, hi: number) => (r: NeiRecipe, n: number): NeiRecipe => {
    const m = mapRecipe(r, (i) => fileKey(v.items.keys[i] ?? `?${i}`), (o) => fileOre(v.items.ore[o]?.[0] ?? String(o)));
    const extra = m as Record<string, unknown>;
    for (const p of [r.bg, r.fg]) if (p !== undefined && v.pics[p]) pics[side][p] = v.pics[p];
    if (r.bg !== undefined || r.fg !== undefined || r.mob !== undefined) extra[SIDE] = side;
    const heights = v.handlers[hi].heights;
    if (heights) extra[HEIGHT] = heights[n];
    return m;
  };
  const handlerDef = (v: VersionData, h: NeiHandler) => {
    // Heights go with each recipe; the animation's pictures are left out (they are that version's).
    const { chunks: _c, heights: _h, anim: _a, ...rest } = mapHandler(h, (i) => fileKey(v.items.keys[i] ?? `?${i}`), (o) => fileOre(v.items.ore[o]?.[0] ?? String(o)));
    return { ...rest, chunks: [], count: 0 } as NeiHandler;
  };

  const handlers: HandlerChange[] = [];
  const diffHandler = (ha: number, hb: number) => {
    const ra = a.recipes[ha] ?? [], rb = b.recipes[hb] ?? [];
    // Equal recipes cancel out, however often each occurs.
    const left = new Map<string, number[]>();
    pa.canon[ha].forEach((c, i) => {
      const l = left.get(c);
      if (l) l.push(i);
      else left.set(c, [i]);
    });
    const adds: number[] = [];
    pb.canon[hb].forEach((c, i) => {
      const l = left.get(c);
      if (l?.length) l.pop();
      else adds.push(i);
    });
    const dels = [...left.values()].flat().sort((x, y) => x - y);
    if (!dels.length && !adds.length) return;
    const pairs = pairUp(dels, adds, pa.outs[ha], pb.outs[hb], pa.ins[ha], pb.ins[hb]);
    const pd = new Set(pairs.map((p) => p[0])), pAdd = new Set(pairs.map((p) => p[1]));
    const h = b.handlers[hb];
    const toA = portable(a, 0, ha), toB = portable(b, 1, hb);
    handlers.push({
      id: h.id,
      name: h.name,
      n: [ra.length, rb.length],
      add: adds.filter((i) => !pAdd.has(i)).map((i) => toB(rb[i], i)),
      del: dels.filter((i) => !pd.has(i)).map((i) => toA(ra[i], i)),
      chg: pairs.map(([d, ad]) => [toA(ra[d], d), toB(rb[ad], ad)]),
      ...(a.handlers[ha].id !== h.id ? { was: a.handlers[ha].id } : {}),
    });
  };

  // Handlers go by id, but some ids are numbered in load order (crafting.<n>): the ones left over
  // go by name and kind, the most alike recipes first.
  const use = (v: VersionData) => v.handlers.map((_, i) => i).filter((i) => v.handlers[i].kind !== 'quest');
  const restA = new Set(use(a)), restB = new Set(use(b));
  const byIdB = new Map(b.handlers.map((h, i) => [h.id, i]));
  for (const ha of [...restA]) {
    const hb = byIdB.get(a.handlers[ha].id);
    if (hb === undefined || !restB.has(hb)) continue;
    restA.delete(ha);
    restB.delete(hb);
    diffHandler(ha, hb);
  }
  const same = (ha: number, hb: number) => {
    const set = new Set(pa.canon[ha]);
    let n = 0;
    for (const c of pb.canon[hb]) if (set.has(c)) n++;
    return n;
  };
  const scored: [number, number, number][] = [];
  for (const ha of restA)
    for (const hb of restB)
      if (a.handlers[ha].name === b.handlers[hb].name && a.handlers[ha].kind === b.handlers[hb].kind) scored.push([same(ha, hb), ha, hb]);
  scored.sort((x, y) => y[0] - x[0] || x[1] - y[1] || x[2] - y[2]);
  for (const [, ha, hb] of scored) {
    if (!restA.has(ha) || !restB.has(hb)) continue;
    restA.delete(ha);
    restB.delete(hb);
    diffHandler(ha, hb);
  }
  for (const ha of restA) {
    const h = a.handlers[ha], ra = a.recipes[ha] ?? [];
    if (ra.length) handlers.push({ id: h.id, name: h.name, n: [ra.length, 0], add: [], del: ra.map(portable(a, 0, ha)), chg: [], only: 0, def: handlerDef(a, h) });
  }
  for (const hb of restB) {
    const h = b.handlers[hb], rb = b.recipes[hb] ?? [];
    if (rb.length) handlers.push({ id: h.id, name: h.name, n: [0, rb.length], add: rb.map(portable(b, 1, hb)), del: [], chg: [], only: 1, def: handlerDef(b, h) });
  }
  handlers.sort((x, y) => x.name.localeCompare(y.name) || x.id.localeCompare(y.id));

  const inA = new Set(a.items.keys), inB = new Set(b.items.keys);
  const items = {
    add: b.items.keys.filter((k) => !inA.has(k)).map(fileKey),
    del: a.items.keys.filter((k) => !inB.has(k)).map(fileKey),
  };
  return { format: 1, from: a.id, to: b.id, keys, names, ores, pics, items, handlers };
}
