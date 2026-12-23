// Finds the NEI recipes each recipe in the Lexica Botania is, by type, result, ingredients, catalyst and container. NEI
// has no mana, so that isn't compared. Recipes in NEI that look alike all count; two different ones that fit mean none.

import type { NeiHandler, NeiItems, NeiRecipe } from '../src/nei/model.ts';
import { keyOf, type Ingredient, type Ores } from './book-data.ts';
import { BookRecipes, CRAFTING_GRID, isCrafting, type Known, type Slotted, type Tab, type Types } from './book-match.ts';

/** NEI's own tab of the book: an item, and the entry that explains it. */
export const LEXICA_TAB = 'botania.lexica';

const TYPES: Types = {
  petal: (h) => h.id === 'botania.petalApothecary',
  rune: (h) => h.id === 'botania.runicAltar',
  mana: (h) => h.id === 'botania.manaPool',
  elven: (h) => h.id === 'botania.elvenTrade',
  brew: (h) => h.id === 'botania.brewery',
  crafting: isCrafting,
  extreme: (h) => /^extreme(\.|$)/.test(h.id),
};
export const wanted = (h: NeiHandler) => h.id === LEXICA_TAB || Object.values(TYPES).some((f) => f(h));

/** What the petal and rune tabs draw in the middle of the ring (seeds, livingrock), which the book's recipes leave out. */
const MIDDLE = [73, 39];
/** Where the brewery's tab draws the empty container. */
const CONTAINER = [39, 42];

export interface LexicaRecipe {
  type: string;
  out?: Ingredient;
  size?: number[];
  in?: Ingredient[];
  /** mana: the catalyst's item. */
  with?: Ingredient;
  /** brew: what it is put in. */
  container?: Ingredient;
  registered?: boolean;
}
interface LexicaKnown extends Known {
  with?: Slotted;
  container?: Slotted;
}

/** The orders a list can be in, the sorted one first. */
function orders(list: string[]): string[][] {
  if (list.length < 2) return [list];
  return [...list].sort().flatMap((x, i, all) => orders(all.filter((_, j) => j !== i)).map((rest) => [x, ...rest]));
}
/** The game writes a tag's fields in no fixed order: gives every simple tag in `v` the order one of NEI's items has. */
export function settleTags(v: unknown, items: NeiItems): void {
  const known = new Set(items.keys.map((k) => k.toLowerCase()));
  const settle = (x: unknown) => {
    if (!x || typeof x !== 'object') return;
    const i = x as { item?: unknown; nbt?: unknown };
    if (typeof i.item === 'string' && typeof i.nbt === 'string' && /^\{[\w.]+:[\w.-]+(,[\w.]+:[\w.-]+){1,4}\}$/.test(i.nbt)) {
      const item = i.item;
      const nbt = orders(i.nbt.slice(1, -1).split(',')).map((o) => `{${o.join()}}`).find((n) => known.has(keyOf({ item, nbt: n })));
      if (nbt) i.nbt = nbt;
    }
    Object.values(x).forEach(settle);
  };
  settle(v);
}

export type Why ='removed by the pack' | 'no such tab in NEI' | 'nothing in NEI makes it' | 'other ingredients in NEI' | 'other amounts in NEI' | 'more than one fits' | 'no NEI data';

export class LexicaRecipes extends BookRecipes<LexicaKnown> {
  /** The items of NEI's own tab of the book, with the title it shows. */
  readonly explained: { recipe: number; item: string; title: string }[] = [];

  constructor(items: NeiItems, tabs: Tab[], ores: Ores) {
    super(items, ores, TYPES);
    this.add(tabs);
    for (const { handler, recipes } of tabs) if (handler.id === LEXICA_TAB) recipes.forEach((r, recipe) => {
      const out = r.ps?.filter((p) => p.r === 1) ?? [];
      const keys = out.length === 1 ? [...this.slot(out[0].s).keys] : [];
      if (keys.length === 1) this.explained.push({ recipe, item: keys[0], title: r.tx?.[0]?.[0] ?? '' });
    });
  }

  protected read(h: NeiHandler, r: NeiRecipe, n: number): LexicaKnown | null {
    if (h.kind !== 'generic') return this.simple(h, r, n);
    const out = r.ps?.filter((p) => p.r === 1) ?? [];
    if (out.length !== 1) return null;
    const at = ([x, y]: number[]) => r.ps!.find((p) => p.r === 0 && p.x === x && p.y === y);
    const middle = TYPES.petal(h) || TYPES.rune(h) ? at(MIDDLE) : undefined;
    const container = TYPES.brew(h) ? at(CONTAINER) : undefined;
    const catalyst = TYPES.mana(h) ? r.ps!.find((p) => p.r === 2) : undefined;
    const inputs = r.ps!.filter((p) => p.r === 0 && p !== middle && p !== container);
    const k = this.placed(h, r, n, inputs, out[0].s, TYPES.crafting(h) || TYPES.extreme(h) ? CRAFTING_GRID : undefined);
    return k && { ...k, ...(container ? { container: this.slot(container.s) } : {}), ...(catalyst ? { with: this.slot(catalyst.s) } : {}) };
  }

  find(r: LexicaRecipe): { handler: string; recipe: number }[] | { why: Why } {
    const no = (why: Why) => ({ why: r.registered === false ? 'removed by the pack' as const : why });
    if (!TYPES[r.type]) return no('no such tab in NEI');
    const same = (i: Ingredient | undefined, s: Slotted | undefined) => (i && s ? this.fits(i, s) : !i && !s);
    const results = this.making(r.type, r.out ?? null).filter((k) => this.fits(r.out ?? null, k.out));
    if (!results.length) return no('nothing in NEI makes it');
    const fitting = results.filter((k) => same(r.with, k.with) && same(r.container, k.container) && this.gridFits(r.in ?? [], r.size, k));
    if (!fitting.length) return no('other ingredients in NEI');
    const exact = fitting.filter((k) => ((r.out as { n?: number }).n ?? 1) === k.out.n);
    if (!exact.length) return no('other amounts in NEI');
    if (new Set(exact.map((k) => k.same)).size > 1) return no('more than one fits');
    return exact.map(({ handler, recipe }) => ({ handler, recipe }));
  }
}
