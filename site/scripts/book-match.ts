// Finding a book's recipe among NEI's, shared by the Thaumonomicon (thaum-match.ts) and the Lexica Botania
// (lexica-match.ts): NEI's recipes by what they make, and whether ingredients fit their slots.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { keyOf, type Ingredient, type Ores } from './book-data.ts';
import type { GenericStack, NeiHandler, NeiHandlers, NeiItems, NeiRecipe, NeiRecipeChunk, Slot } from '../src/nei/model.ts';

const base = (key: string) => key.replace(/#.*$/, '');
export const registry = (key: string) => key.replace(/@.*$/, '');
/** The export takes lore out of a stack's display tag, so its hash says nothing about such a stack. */
const loreCut = (i: { nbt?: string }) => !!i.nbt && /(^|[{,])display:\{/.test(i.nbt);

const sameSet = <T>(a: Set<T>, b: Set<T>) => a.size === b.size && [...a].every((x) => b.has(x));

export interface Slotted { keys: Set<string>; ore?: string; n: number }
export interface Known {
  handler: string;
  recipe: number;
  shapeless: boolean;
  /** Ingredients by "column,row" from the first filled ones; by position in a list when there is no grid. */
  grid: Map<string, Slotted>;
  out: Slotted;
  /** Alike for recipes that look alike. */
  same: string;
  raw: NeiRecipe;
}

/** Cells of a grid counted from the first filled column and row. */
function trimmed<T>(cells: [number, number, T][]): Map<string, T> {
  const x0 = Math.min(...cells.map((c) => c[0])), y0 = Math.min(...cells.map((c) => c[1]));
  return new Map(cells.map(([x, y, v]) => [`${x - x0},${y - y0}`, v]));
}

/** A book's kinds of recipe, and the NEI tabs each can be in. */
export type Types = Record<string, (h: NeiHandler) => boolean>;
export const isCrafting = (h: NeiHandler) => h.kind === 'shaped' || h.kind === 'shapeless' || (h.kind === 'generic' && /^crafting(\.|2x2|$)/.test(h.id));
/** Distance between the slots of a crafting grid. */
export const CRAFTING_GRID: [number, number] = [18, 18];

export interface Tab { handler: NeiHandler; recipes: NeiRecipe[] }
/** NEI's items and the recipes of some of its tabs, from its built data. */
export function readTabs(dir: string, wanted: (h: NeiHandler) => boolean): { items: NeiItems; tabs: Tab[] } {
  const json = <T>(path: string) => JSON.parse(readFileSync(join(dir, path), 'utf8')) as T;
  const tabs = json<NeiHandlers>('handlers.json').handlers.filter(wanted)
    .map((handler) => ({ handler, recipes: handler.chunks.flatMap(([file]) => json<NeiRecipeChunk>(`recipes/${file}.json`).r) }));
  return { items: json<NeiItems>('items.json'), tabs };
}

export abstract class BookRecipes<K extends Known> {
  private readonly byResult = new Map<string, K[]>();
  private readonly ores: Ores;
  private readonly types: Types;
  protected readonly items: NeiItems;
  count = 0;

  constructor(items: NeiItems, ores: Ores, types: Types) {
    this.items = items;
    this.ores = ores;
    this.types = types;
  }

  protected abstract read(h: NeiHandler, r: NeiRecipe, n: number): K | null;

  protected add(tabs: Tab[]) {
    for (const { handler, recipes } of tabs) {
      const type = Object.keys(this.types).find((t) => this.types[t](handler));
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

  /** NEI's recipes of a kind that make one of these. */
  protected making(type: string, made: Ingredient): K[] {
    const regs = new Set(this.options(made).map((o) => registry(keyOf(o))));
    return [...new Set([...regs].flatMap((reg) => this.byResult.get(`${type} ${reg}`) ?? []))];
  }

  protected slot(s: Slot): Slotted {
    if (typeof s === 'number') return { keys: new Set(s < 0 ? [] : [this.items.keys[s].toLowerCase()]), n: 1 };
    const ore = s.o === undefined ? undefined : this.items.ore[s.o];
    const ids = [...(s.i === undefined ? [] : [s.i].flat()), ...(ore?.[1] ?? [])];
    return { keys: new Set(ids.map((i) => this.items.keys[i].toLowerCase())), ...(ore ? { ore: ore[0] } : {}), n: s.n ?? 1 };
  }

  private known(h: NeiHandler, r: NeiRecipe, n: number, shapeless: boolean, grid: Map<string, Slotted>, out: Slot): Known {
    return { handler: h.id, recipe: n, shapeless, grid, out: this.slot(out), same: JSON.stringify({ ...r, tx: 0 }), raw: r };
  }

  private list(slots: (Slot | null)[]) {
    return new Map(slots.filter((s) => s !== null).map((s, i) => [String(i), this.slot(s)]));
  }

  /** A recipe of NEI's own crafting and smelting tabs. */
  protected simple(h: NeiHandler, r: NeiRecipe, n: number): Known | null {
    if (h.kind === 'smelting') return r.i === undefined || r.o === undefined ? null : this.known(h, r, n, true, this.list([r.i]), r.o);
    if (h.kind === 'shapeless') return r.g && r.o !== undefined ? this.known(h, r, n, true, this.list(r.g), r.o) : null;
    if (!r.g || !r.w || r.o === undefined) return null;
    return this.known(h, r, n, false, trimmed(r.g.flatMap((s, i) => (s === null ? [] : [[i % r.w!, Math.floor(i / r.w!), this.slot(s)] as [number, number, Slotted]]))), r.o);
  }

  /** A recipe drawn by positions: a grid when `step`, the distance between its slots, is given. */
  protected placed(h: NeiHandler, r: NeiRecipe, n: number, inputs: GenericStack[], out: Slot, step?: [number, number]): Known | null {
    if (!step || /shapeless/i.test(h.name)) return this.known(h, r, n, true, this.list(inputs.map((p) => p.s)), out);
    if (!inputs.length) return null;
    const x0 = Math.min(...inputs.map((p) => p.x)), y0 = Math.min(...inputs.map((p) => p.y));
    return this.known(h, r, n, false, trimmed(inputs.map((p) => [Math.round((p.x - x0) / step[0]), Math.round((p.y - y0) / step[1]), this.slot(p.s)])), out);
  }

  /** The stacks an ingredient can be. */
  private options(i: Ingredient): { item: string; nbt?: string }[] {
    if (!i) return [];
    if ('ore' in i) return (this.ores[i.ore] ?? []).flatMap((x) => this.options(x));
    return 'any' in i ? i.any.flatMap((x) => this.options(x)) : [i];
  }

  /** Whether NEI's slot shows this ingredient, and unless `more` nothing else. */
  protected fits(i: Ingredient, s: Slotted, more = false): boolean {
    if (!i) return false;
    if ('ore' in i && s.ore === i.ore) return true;
    const options = this.options(i);
    const shows = (o: { item: string; nbt?: string }, key: string) =>
      o.item.endsWith('@32767') ? registry(key) === registry(o.item.toLowerCase()) : loreCut(o) ? key.includes('#') && base(key) === base(keyOf(o)) : key === keyOf(o);
    return options.length > 0 && options.every((o) => [...s.keys].some((k) => shows(o, k))) && (more || [...s.keys].every((k) => options.some((o) => shows(o, k))));
  }

  /** Whether the ingredients can be given a slot each, in any order. */
  protected pairs(list: Ingredient[], slots: Slotted[], more = false): boolean {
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

  /** The same grid, wherever it sits in a bigger one; without a size, the same ingredients of a shapeless recipe. */
  protected gridFits(list: Ingredient[], size: number[] | undefined, k: Known): boolean {
    if (k.shapeless !== !size) return false;
    if (!size) return this.pairs(list.filter(Boolean), [...k.grid.values()]);
    const grid = trimmed(list.flatMap((x, i) => (x ? [[i % size[0], Math.floor(i / size[0]), x] as [number, number, Ingredient]] : [])));
    return sameSet(new Set(grid.keys()), new Set(k.grid.keys())) && [...grid].every(([at, x]) => this.fits(x, k.grid.get(at)!));
  }
}
