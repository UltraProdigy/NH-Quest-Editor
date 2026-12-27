// Finds the NEI recipe each recipe in the Thaumonomicon is, by type, result, ingredients and aspects. A recipe is only
// matched when all of it fits and no other NEI recipe fits as well.

import type { GenericStack, NeiHandler, NeiItems, NeiRecipe } from '../src/nei/model.ts';
import { sumOf } from '../src/thaum/sum.ts';
import { sha, type Ingredient, type Ores } from './book-data.ts';
import { BookRecipes, CRAFTING_GRID, isCrafting, registry, type Known, type Slotted, type Tab, type Types } from './book-match.ts';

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

/** The aspect items in NEI's arcane tabs hold their aspect as {Aspect:"tag"}. */
const ASPECT = 'aspectrecipeindex:aspect@0#';
/** Where the arcane infusion tab draws the item in the middle. */
const MIDDLE = [75, 63];
/** Distance between the slots of a grid, by how the tab's positions are made. */
const ARCANE_GRID: [number, number] = [28, 27];

interface ThaumKnown extends Known {
  middle?: Slotted;
  aspects: Map<string, number>;
  instability?: number;
}

const TYPES: Types = {
  arcane: (h) => /^thaumcraft\.(arcane\.|wands$)/.test(h.id),
  crucible: (h) => h.id === 'thaumcraft.alchemy',
  infusion: (h) => h.id === 'thaumcraft.infusion',
  crafting: isCrafting,
  smelting: (h) => h.kind === 'smelting',
};
/** Whether a tab can hold the book's recipes. */
export const wanted = (h: NeiHandler) => Object.values(TYPES).some((f) => f(h));

export type Why = 'not registered in the game' | 'nothing in NEI makes it' | 'other ingredients in NEI' | 'other aspects or amounts in NEI' | 'more than one fits' | 'no NEI data';
/** `sum`: how the page knows the recipe again (src/thaum/sum.ts). */
export type Match = { handler: string; recipe: number; sum: string } | { why: Why };

export class NeiRecipes extends BookRecipes<ThaumKnown> {
  private readonly tags = new Map<string, string>();

  constructor(items: NeiItems, tabs: Tab[], ores: Ores, aspects: string[]) {
    super(items, ores, TYPES);
    for (const tag of aspects) this.tags.set(sha(`{Aspect:"${tag}"}`), tag);
    this.add(tabs);
  }

  protected read(h: NeiHandler, r: NeiRecipe, n: number): ThaumKnown | null {
    if (h.kind !== 'generic') {
      const k = this.simple(h, r, n);
      return k && { ...k, aspects: new Map() };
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
    const step = h.id.startsWith('crafting') ? CRAFTING_GRID : /^thaumcraft\.(arcane\.shaped|wands)$/.test(h.id) ? ARCANE_GRID : undefined;
    const k = this.placed(h, r, n, inputs.filter((p) => p !== middle), out[0].s, step);
    return k && { ...k, aspects, ...(middle ? { middle: this.slot(middle.s) } : {}), ...(instability ? { instability: Number(instability) } : {}) };
  }

  private ingredientsFit(r: BookRecipe, k: ThaumKnown): boolean {
    // Infusions also take items of the same ore name, and NEI shows those beside the book's.
    if (r.type === 'infusion') return this.fits(r.in as Ingredient, k.middle!, true) && this.pairs(r.components ?? [], [...k.grid.values()], true);
    if (r.type === 'crucible') return this.pairs([r.catalyst ?? null], [...k.grid.values()]);
    if (r.type === 'smelting') return this.pairs([r.in as Ingredient], [...k.grid.values()]);
    return this.gridFits(r.in as Ingredient[], r.size, k);
  }

  private resultFits(r: BookRecipe, k: ThaumKnown): boolean {
    if (r.out) return this.fits(r.out, k.out);
    // NEI shows the middle item itself, without what the recipe adds to it.
    return !!r.outTag && !!k.middle && [...k.middle.keys].every((key) => k.out.keys.has(key)) && [...k.out.keys].every((key) => !key.includes('#') && registry(key) === registry([...k.middle!.keys][0]));
  }

  find(r: BookRecipe): Match {
    const all = this.making(r.type, r.out ?? (r.outTag ? (r.in as Ingredient) : null));
    const no = (why: Why): Match => ({ why: r.registered === false ? 'not registered in the game' : why });
    const results = all.filter((k) => this.resultFits(r, k));
    if (!results.length) return no('nothing in NEI makes it');
    const fitting = results.filter((k) => this.ingredientsFit(r, k));
    if (!fitting.length) return no('other ingredients in NEI');
    const aspects = Object.entries(r.aspects ?? {}).filter(([, n]) => n > 0);
    const calm = (k: ThaumKnown) => k.instability === undefined || r.instability === undefined || k.instability === r.instability;
    const exact = fitting.filter((k) => calm(k) && ((r.out as { n?: number })?.n ?? 1) === k.out.n && aspects.length === k.aspects.size && aspects.every(([tag, n]) => k.aspects.get(tag) === n));
    if (!exact.length) return no('other aspects or amounts in NEI');
    if (new Set(exact.map((k) => k.same)).size > 1) return no('more than one fits');
    return this.placeOf(exact[0]);
  }

  /** For a recipe the game hasn't registered: the game's own recipe of that type for the same result, when it has exactly one. */
  only(r: BookRecipe): Match | null {
    if (!r.out) return null;
    const results = this.making(r.type, r.out).filter((k) => this.resultFits(r, k));
    return new Set(results.map((k) => k.same)).size === 1 ? this.placeOf(results[0]) : null;
  }

  private placeOf({ handler, recipe, raw }: ThaumKnown): Match {
    return { handler, recipe, sum: sumOf(raw, (i) => this.items.keys[i], (o) => this.items.ore[o]?.[1] ?? []) };
  }
}
