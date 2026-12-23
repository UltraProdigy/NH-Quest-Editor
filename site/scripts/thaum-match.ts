// Finds the NEI recipe each recipe in the Thaumonomicon is, by type, result, ingredients and aspects. A recipe is only
// matched when all of it fits and no other NEI recipe fits as well.

import { createHash } from 'node:crypto';
import type { GenericStack, NeiHandler, NeiItems, NeiRecipe, Slot } from '../src/nei/model.ts';
import { sumOf } from '../src/thaum/sum.ts';

/** An ingredient as the export writes it; null is an empty slot. */
export type Ingredient = { item: string; n?: number; nbt?: string } | { ore: string; n?: number } | { any: (Ingredient | null)[]; n?: number } | null;
export interface BookRecipe {
  type: string;
  out?: Ingredient;
  /** The recipe adds this tag to its middle item instead of making one. */
  outTag?: { name: string; value: string };
  size?: number[];
  in?: Ingredient | Ingredient[];
  catalyst?: Ingredient;
  components?: Ingredient[];
  aspects?: Record<string, number>;
  instability?: number;
  research?: string;
  registered?: boolean;
}
export type Ores = Record<string, (Ingredient | null)[]>;

const sha = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 8);
/** NEI's key for a stack, in lower case: "mod:name@meta", "mod:name@meta#nbtHash". */
export function keyOf(i: { item: string; nbt?: string }): string {
  const base = i.item.includes('@') ? i.item : `${i.item}@0`;
  return (i.nbt && i.nbt !== '{}' ? `${base}#${sha(i.nbt)}` : base).toLowerCase();
}
const base = (key: string) => key.replace(/#.*$/, '');
const registry = (key: string) => key.replace(/@.*$/, '');
/** The export takes lore out of a stack's display tag, so its hash says nothing about such a stack. */
const loreCut = (i: { nbt?: string }) => !!i.nbt && /(^|[{,])display:\{/.test(i.nbt);

/** The aspect items in NEI's arcane tabs hold their aspect as {Aspect:"tag"}. */
const ASPECT = 'aspectrecipeindex:aspect@0#';
/** Where the arcane infusion tab draws the item in the middle. */
const MIDDLE = [75, 63];
/** Distance between the slots of a grid, by how the tab's positions are made. */
const ARCANE_GRID = [28, 27], CRAFTING_GRID = [18, 18];

const sameSet = <T>(a: Set<T>, b: Set<T>) => a.size === b.size && [...a].every((x) => b.has(x));

interface Slotted { keys: Set<string>; ore?: string; n: number }
interface Known {
  handler: string;
  recipe: number;
  shapeless: boolean;
  /** Ingredients by "column,row" from the first filled ones; by position in a list when there is no grid. */
  grid: Map<string, Slotted>;
  middle?: Slotted;
  out: Slotted;
  aspects: Map<string, number>;
  instability?: number;
  /** Alike for recipes that look alike. */
  same: string;
  raw: NeiRecipe;
}

/** Cells of a grid counted from the first filled column and row. */
function trimmed<T>(cells: [number, number, T][]): Map<string, T> {
  const x0 = Math.min(...cells.map((c) => c[0])), y0 = Math.min(...cells.map((c) => c[1]));
  return new Map(cells.map(([x, y, v]) => [`${x - x0},${y - y0}`, v]));
}

const TYPES: Record<string, (h: NeiHandler) => boolean> = {
  arcane: (h) => /^thaumcraft\.(arcane\.|wands$)/.test(h.id),
  crucible: (h) => h.id === 'thaumcraft.alchemy',
  infusion: (h) => h.id === 'thaumcraft.infusion',
  crafting: (h) => h.kind === 'shaped' || h.kind === 'shapeless' || (h.kind === 'generic' && /^crafting(\.|2x2|$)/.test(h.id)),
  smelting: (h) => h.kind === 'smelting',
};
/** Whether a tab can hold the book's recipes. */
export const wanted = (h: NeiHandler) => Object.values(TYPES).some((f) => f(h));

export type Why = 'not registered in the game' | 'nothing in NEI makes it' | 'other ingredients in NEI' | 'other aspects or amounts in NEI' | 'more than one fits' | 'no NEI data';
/** `sum`: how the page knows the recipe again (src/thaum/sum.ts). */
export type Match = { handler: string; recipe: number; sum: string } | { why: Why };

export class NeiRecipes {
  private readonly byResult = new Map<string, Known[]>();
  private readonly tags = new Map<string, string>();
  private readonly ores: Ores;
  private readonly items: NeiItems;
  count = 0;

  constructor(items: NeiItems, handlers: { handler: NeiHandler; recipes: NeiRecipe[] }[], ores: Ores, aspects: string[]) {
    this.ores = ores;
    this.items = items;
    for (const tag of aspects) this.tags.set(sha(`{Aspect:"${tag}"}`), tag);
    for (const { handler, recipes } of handlers) {
      const type = Object.keys(TYPES).find((t) => TYPES[t](handler));
      if (!type) continue;
      recipes.forEach((r, n) => {
        const k = this.read(handler, r, n);
        if (!k) return;
        this.count++;
        for (const reg of new Set([...k.out.keys].map(registry))) {
          const at = `${type} ${reg}`;
          const list = this.byResult.get(at);
          if (list) list.push(k);
          else this.byResult.set(at, [k]);
        }
      });
    }
  }

  private slot(s: Slot): Slotted {
    if (typeof s === 'number') return { keys: new Set(s < 0 ? [] : [this.items.keys[s].toLowerCase()]), n: 1 };
    const ore = s.o === undefined ? undefined : this.items.ore[s.o];
    const ids = [...(s.i === undefined ? [] : [s.i].flat()), ...(ore?.[1] ?? [])];
    return { keys: new Set(ids.map((i) => this.items.keys[i].toLowerCase())), ...(ore ? { ore: ore[0] } : {}), n: s.n ?? 1 };
  }

  private read(h: NeiHandler, r: NeiRecipe, n: number): Known | null {
    const known = (shapeless: boolean, grid: Map<string, Slotted>, out: Slot, more: Partial<Known> = {}): Known =>
      ({ handler: h.id, recipe: n, shapeless, grid, out: this.slot(out), aspects: new Map(), same: JSON.stringify({ ...r, tx: 0 }), raw: r, ...more });
    const list = (slots: (Slot | null)[]) => new Map(slots.filter((s) => s !== null).map((s, i) => [String(i), this.slot(s)]));
    if (h.kind === 'smelting') return r.i === undefined || r.o === undefined ? null : known(true, list([r.i]), r.o);
    if (h.kind === 'shapeless') return r.g && r.o !== undefined ? known(true, list(r.g), r.o) : null;
    if (h.kind === 'shaped') {
      if (!r.g || !r.w || r.o === undefined) return null;
      return known(false, trimmed(r.g.flatMap((s, i) => (s === null ? [] : [[i % r.w!, Math.floor(i / r.w!), this.slot(s)] as [number, number, Slotted]]))), r.o);
    }
    const out = r.ps?.filter((p) => p.r === 1) ?? [];
    if (out.length !== 1) return null;
    const aspects = new Map<string, number>();
    const inputs: GenericStack[] = [];
    for (const p of r.ps!) {
      if (p.r === 1) continue;
      const s = this.slot(p.s);
      const key = s.keys.size === 1 ? [...s.keys][0] : '';
      if (key.startsWith(ASPECT)) aspects.set(this.tags.get(key.slice(ASPECT.length)) ?? key, s.n);
      else if (p.r === 0) inputs.push(p);
    }
    const middle = h.id === 'thaumcraft.infusion' ? inputs.find((p) => p.x === MIDDLE[0] && p.y === MIDDLE[1]) : undefined;
    if (h.id === 'thaumcraft.infusion' && !middle) return null;
    const instability = r.tx?.map(([t]) => /^Instability: (\d+)$/.exec(t)?.[1]).find(Boolean);
    const more = { aspects, ...(middle ? { middle: this.slot(middle.s) } : {}), ...(instability ? { instability: Number(instability) } : {}) };
    const rest = inputs.filter((p) => p !== middle);
    if (!/^(thaumcraft\.(arcane\.shaped|wands)$|crafting)/.test(h.id) || /shapeless/i.test(h.name)) return known(true, list(rest.map((p) => p.s)), out[0].s, more);
    if (!rest.length) return null;
    const [w, t] = h.id.startsWith('crafting') ? CRAFTING_GRID : ARCANE_GRID;
    const x0 = Math.min(...rest.map((p) => p.x)), y0 = Math.min(...rest.map((p) => p.y));
    return known(false, trimmed(rest.map((p) => [Math.round((p.x - x0) / w), Math.round((p.y - y0) / t), this.slot(p.s)])), out[0].s, more);
  }

  /** The stacks an ingredient can be. */
  private options(i: Ingredient): { item: string; nbt?: string }[] {
    if (!i) return [];
    if ('ore' in i) return (this.ores[i.ore] ?? []).flatMap((x) => this.options(x));
    return 'any' in i ? i.any.flatMap((x) => this.options(x)) : [i];
  }

  /** Whether NEI's slot shows this ingredient, and unless `more` nothing else. */
  private fits(i: Ingredient, s: Slotted, more = false): boolean {
    if (!i) return false;
    if ('ore' in i && s.ore === i.ore) return true;
    const options = this.options(i);
    const shows = (o: { item: string; nbt?: string }, key: string) =>
      o.item.endsWith('@32767') ? registry(key) === registry(o.item.toLowerCase()) : loreCut(o) ? key.includes('#') && base(key) === base(keyOf(o)) : key === keyOf(o);
    return options.length > 0 && options.every((o) => [...s.keys].some((k) => shows(o, k))) && (more || [...s.keys].every((k) => options.some((o) => shows(o, k))));
  }

  /** Whether the ingredients can be given a slot each, in any order. */
  private pairs(list: Ingredient[], slots: Slotted[], more = false): boolean {
    if (list.length !== slots.length) return false;
    const takenBy: number[] = new Array(slots.length).fill(-1);
    const place = (i: number, seen: Set<number>): boolean => slots.some((s, j) => {
      if (seen.has(j) || !this.fits(list[i], s, more)) return false;
      seen.add(j);
      if (takenBy[j] >= 0 && !place(takenBy[j], seen)) return false;
      takenBy[j] = i;
      return true;
    });
    return list.every((_, i) => place(i, new Set()));
  }

  private ingredientsFit(r: BookRecipe, k: Known): boolean {
    // Infusions also take items of the same ore name, and NEI shows those beside the book's.
    if (r.type === 'infusion') return this.fits(r.in as Ingredient, k.middle!, true) && this.pairs(r.components ?? [], [...k.grid.values()], true);
    if (r.type === 'crucible') return this.pairs([r.catalyst ?? null], [...k.grid.values()]);
    if (r.type === 'smelting') return this.pairs([r.in as Ingredient], [...k.grid.values()]);
    const list = r.in as Ingredient[];
    if (k.shapeless !== !r.size) return false;
    if (!r.size) return this.pairs(list.filter(Boolean), [...k.grid.values()]);
    const grid = trimmed(list.flatMap((x, i) => (x ? [[i % r.size![0], Math.floor(i / r.size![0]), x] as [number, number, Ingredient]] : [])));
    return sameSet(new Set(grid.keys()), new Set(k.grid.keys())) && [...grid].every(([at, x]) => this.fits(x, k.grid.get(at)!));
  }

  private resultFits(r: BookRecipe, k: Known): boolean {
    if (r.out) return this.fits(r.out, k.out);
    // NEI shows the middle item itself, without what the recipe adds to it.
    return !!r.outTag && !!k.middle && [...k.middle.keys].every((key) => k.out.keys.has(key)) && [...k.out.keys].every((key) => !key.includes('#') && registry(key) === registry([...k.middle!.keys][0]));
  }

  find(r: BookRecipe): Match {
    const made = r.out ?? (r.outTag ? (r.in as Ingredient) : null);
    const regs = new Set(this.options(made ?? null).map((o) => registry(keyOf(o))));
    const all = [...new Set([...regs].flatMap((reg) => this.byResult.get(`${r.type} ${reg}`) ?? []))];
    const no = (why: Why): Match => ({ why: r.registered === false ? 'not registered in the game' : why });
    const results = all.filter((k) => this.resultFits(r, k));
    if (!results.length) return no('nothing in NEI makes it');
    const fitting = results.filter((k) => this.ingredientsFit(r, k));
    if (!fitting.length) return no('other ingredients in NEI');
    const aspects = Object.entries(r.aspects ?? {}).filter(([, n]) => n > 0);
    const calm = (k: Known) => k.instability === undefined || r.instability === undefined || k.instability === r.instability;
    const exact = fitting.filter((k) => calm(k) && ((r.out as { n?: number })?.n ?? 1) === k.out.n && aspects.length === k.aspects.size && aspects.every(([tag, n]) => k.aspects.get(tag) === n));
    if (!exact.length) return no('other aspects or amounts in NEI');
    if (new Set(exact.map((k) => k.same)).size > 1) return no('more than one fits');
    const { handler, recipe, raw } = exact[0];
    return { handler, recipe, sum: sumOf(raw, (i) => this.items.keys[i], (o) => this.items.ore[o]?.[1] ?? []) };
  }
}
