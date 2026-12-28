// Which recipes a page's recipe tags show, by GuideNH's rules (RecipeCompiler, RecipeScript). Free of the
// browser: the recipe data comes in through `Source`.

import { attr, itemKeyOf, type GuideNode } from './model.ts';

export const RECIPES = /^(Recipe|RecipeFor|RecipesFor|Usage|RecipeUsage|RecipesUsage|NeiRecipeLink)$/;
export const isUsage = (name: string) => name.endsWith('Usage');

/** Recipes one tag shows at most; the rest are a click away in NEI. */
export const MAX_SHOWN = 40;
/** Recipes asked for ahead while others still load. */
const AHEAD = 64;

/** An item as tags name it: mod:name[:meta][:{nbt}]. */
export interface ItemRef {
  id: string;
  /** null: any. */
  meta: number | null;
  /** The data has no NBT, only the name such a stack goes by. */
  name?: string;
  fluid?: string;
}

export function itemRef(src: string, name?: string): ItemRef | null {
  const m = /^([^:{]+:[^:{]+?)(?::([^:{]*))?(?::?(\{[^]*))?$/.exec(src.trim());
  if (!m) return null;
  const meta = m[2]?.trim();
  if (meta && !/^(\*|\d+|[A-Z_]+)$/.test(meta)) return null;
  return {
    id: m[1].toLowerCase(),
    meta: !meta ? 0 : /^\d+$/.test(meta) && meta !== '32767' ? Number(meta) : null,
    ...(m[3] && name ? { name } : {}),
  };
}

/** Whether an item of the recipe data ("mod:Name@meta#hash", "fluid:name") is the one meant. */
export function isItem(ref: ItemRef, key: string, name?: string): boolean {
  if (ref.fluid !== undefined) return key.toLowerCase() === `fluid:${ref.fluid}`;
  const [, id, meta] = /^(.*?)@(\d+)(?:#.*)?$/.exec(key.toLowerCase()) ?? [];
  return id === ref.id && (ref.meta === null || ref.meta === Number(meta)) && (ref.name === undefined || ref.name === name);
}

type Term = { ref: ItemRef; not: boolean };
/** Any of the groups, each of which needs all of its terms. */
type Filter = Term[][];

/** Splits where the separator isn't inside NBT or quotes. */
function split(s: string, sep: string): string[] {
  const out = [''];
  let depth = 0, quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted && c === '\\') {
      out[out.length - 1] += c + (s[++i] ?? '');
      continue;
    }
    if (c === '"') quoted = !quoted;
    else if (!quoted && '{[('.includes(c)) depth++;
    else if (!quoted && '}])'.includes(c)) depth = Math.max(0, depth - 1);
    if (c === sep && !depth && !quoted) out.push('');
    else out[out.length - 1] += c;
  }
  return out.map((p) => p.trim()).filter(Boolean);
}

/** "a, b & !c": commas between alternatives, & for "and", ! for "not". Terms that make no sense are left out. */
export function filterOf(src: string | undefined, fluid = false): Filter {
  const term = (s: string): Term[] => {
    const not = s.startsWith('!');
    const id = (not ? s.slice(1) : s).trim();
    const ref = fluid ? (id ? { id: '', meta: null, fluid: id.toLowerCase() } : null) : itemRef(id);
    return ref ? [{ ref, not }] : [];
  };
  return split(src ?? '', ',').map((g) => split(g, '&').flatMap(term)).filter((g) => g.length);
}

export interface Query {
  /** The item's key as the guide writes it, to look its recipes up by. */
  key: string;
  ref: ItemRef;
  usage: boolean;
  limit: number;
  handlerId?: string;
  handlerName?: string;
  only: string[];
  not: string[];
  order?: number;
  index?: number;
  input: Filter;
  output: Filter;
  inputFluid: Filter;
  outputFluid: Filter;
  fallback?: string;
}

/** What a tag asks for; null when it names no item, as in a template's own page, or makes no sense. */
export function queryOf(n: GuideNode): Query | null {
  const id = attr(n, 'id')?.trim(), fluid = attr(n, 'fluid')?.trim();
  if (!id === !fluid || id?.includes('<Param')) return null;
  const ref: ItemRef | null = fluid ? { id: '', meta: null, fluid: fluid.toLowerCase() } : itemRef(id!, n.ref?.name);
  if (!ref) return null;
  const text = (k: string) => attr(n, k)?.trim() || undefined;
  const list = (k: string) => (text(k) ?? '').split(/[,;]/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  const whole = (k: string) => (text(k) === undefined ? undefined : /^\d+$/.test(text(k)!) ? Number(text(k)) : NaN);
  const limit = whole('limit'), order = whole('handlerOrder'), index = whole('recipeIndex');
  if ([limit, order, index].some(Number.isNaN) || limit === 0) return null;
  const name = n.name ?? '';
  return {
    key: fluid ? `fluid:${ref.fluid}` : (n.ref?.item ?? itemKeyOf(id!)),
    ref, usage: isUsage(name), limit: limit ?? (name.startsWith('Recipes') ? Infinity : 1),
    handlerId: text('handlerId')?.toLowerCase(), handlerName: text('handlerName')?.toLowerCase(),
    only: list('handlerWhitelist'), not: list('handlerBlacklist'), order, index,
    input: filterOf(text('input')), output: filterOf(text('output')),
    inputFluid: filterOf(text('inputFluid'), true), outputFluid: filterOf(text('outputFluid'), true),
    fallback: text('fallbackText'),
  };
}

/** Naming handlers also brings those that only use the item, and recipes that have it as an ingredient. */
export const namesHandlers = (q: Query) => !!(q.handlerId || q.handlerName || q.only.length);

// ---------------------------------------------------------------- handlers

export interface Handler { id: string; name: string; kind: string; count: number }
export interface Listed { handler: number; recipes: number[] | null }

// The data has one id per handler; in game each also goes by its class.
const CLASSES: Record<string, string> = {
  shaped: 'codechicken.nei.recipe.ShapedRecipeHandler', shapeless: 'codechicken.nei.recipe.ShapelessRecipeHandler',
  smelting: 'codechicken.nei.recipe.FurnaceRecipeHandler', gt: 'gregtech.nei.GTNEIDefaultHandler',
  quest: 'bq_standard.integration.nei.QuestRecipeHandler',
};
function namesOf(h: Handler): { ids: string[]; cls: string } {
  const id = h.id.toLowerCase();
  // "crafting.9" is the tenth handler sharing "crafting", whose class only its name tells.
  const shared = /^(crafting)\.(?:\d+|shaped|shapeless)$/.exec(id)?.[1] ?? id.replace(/\.\d+$/, '');
  const cls = CLASSES[h.kind] ?? (shared === 'crafting' ? `${h.name.replace(/\W/g, '')}Handler` : /\.[A-Z]\w*$/.test(h.id) ? h.id : '');
  return { ids: [shared, id, ...(h.kind === 'gt' || h.kind === 'quest' ? [] : [cls.toLowerCase()])], cls: cls.toLowerCase() };
}

/** The handlers a tag's filters leave, in order. */
export function filterHandlers(list: readonly Listed[], q: Query, handlers: readonly Handler[]): Listed[] {
  const out = list.filter((l) => {
    const h = handlers[l.handler];
    if (!h || (q.handlerName && !h.name.toLowerCase().includes(q.handlerName))) return false;
    const { ids, cls } = namesOf(h);
    if (q.handlerId) return ids.includes(q.handlerId) || cls.replace(/^.*\./, '').includes(q.handlerId);
    const named = (by: string[]) => by.some((p) => ids.some((id) => id.includes(p)) || cls.includes(p));
    return named(q.only) || !named(q.not);
  });
  return q.order === undefined ? out : out.slice(q.order, q.order + 1);
}

// ---------------------------------------------------------------- recipes

/** A recipe's stacks as the items each can be; `same` is alike for recipes that look alike. */
export interface Parts { input: number[][]; result: number[][]; other: number[][]; same: string }

export interface Source {
  handlers: readonly Handler[];
  /** null while it loads, undefined when there is none. */
  parts(handler: number, recipe: number): Parts | null | undefined;
  is(item: number, ref: ItemRef): boolean;
}

export interface Shown { handler: number; recipe: number; usage: boolean }
export interface Found { shown: Shown[]; more: boolean }

/** The recipes a tag shows, given the item's recipes and usages in NEI; null while some still load. */
export function findRecipes(q: Query, made: readonly Listed[], used: readonly Listed[], src: Source): Found | null {
  const rest = q.usage ? used : namesHandlers(q) ? used.filter((u) => !made.some((m) => m.handler === u.handler)) : [];
  const has = (slots: number[][], ref: ItemRef) => slots.some((s) => s.some((i) => src.is(i, ref)));
  const holds = (slots: number[][], f: Filter) => !f.length || f.some((g) => g.every((t) => has(slots, t.ref) !== t.not));
  const passes = (p: Parts) => {
    const out = p.result.length ? p.result : p.other;
    if (!q.usage && !has(out, q.ref) && !(namesHandlers(q) && (has(p.input, q.ref) || has(p.other, q.ref)))) return false;
    return holds(out, q.output) && holds(out, q.outputFluid) && holds(p.input, q.input) && holds(p.input, q.inputFluid);
  };
  const shown: Shown[] = [];
  const seen = new Set<string>();
  let loading = 0;
  for (const l of filterHandlers(q.usage ? rest : [...made, ...rest], q, src.handlers)) {
    const count = l.recipes?.length ?? src.handlers[l.handler].count;
    for (let i = q.index ?? 0; i < (q.index === undefined ? count : Math.min(count, q.index + 1)); i++) {
      const recipe = l.recipes ? l.recipes[i] : i;
      const p = src.parts(l.handler, recipe);
      if (p === undefined) continue;
      if (p === null) {
        if (shown.length + ++loading >= Math.min(q.limit, AHEAD)) return null;
        continue;
      }
      const same = `${l.handler} ${p.same}`;
      if (seen.has(same) || !passes(p)) continue;
      if (shown.length === MAX_SHOWN) return loading ? null : { shown, more: true };
      seen.add(same);
      shown.push({ handler: l.handler, recipe, usage: rest.includes(l) });
      if (shown.length >= q.limit) return loading ? null : { shown, more: false };
    }
  }
  return loading ? null : { shown, more: false };
}
