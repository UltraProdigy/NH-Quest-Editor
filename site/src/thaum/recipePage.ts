// The recipe pages: what they make and how, enchantments, and what multiblocks are built of.

import { itemsReady } from '../itemKeys.ts';
import { handlerList } from '../nei/data.ts';
import { BRIGHT, button, column, DIM, gap, heading, text, type Block } from '../book/leaf.ts';
import { takeTurns } from '../book/recipe.ts';
import { stackRow, titleOf, type Stack } from '../book/stacks.ts';
import { aspectRows, link, type PageEnv } from './leaf.ts';
import { changes, fromBook, fromNei, itemsIn, type Made } from './made.ts';
import { neiRecipe, reloadSite, retryRecipes } from './neiRecipes.ts';
import { KINDS, type Page, type PageRecipe, type RawRecipe } from './pages.ts';
import { recipeBlock } from './recipeDraw.ts';
import { whatOf } from './stacks.ts';

/** Loads what a page shown needs; changes when it has more to show than when it was laid out. */
export const knownOf = (p: Page | null) => (p?.recipes ?? []).map((r) => {
  const found = Array.isArray(r) ? neiRecipe(r, true) : null;
  return typeof found === 'string' ? found[0] : 1;
}).join('');

/** The game's mark for a place that stays empty. */
const EMPTY = /^thaumcraft:blockhole@/;

const WARN = 0xffffc477;

/** What a recipe's data doesn't have in its stacks: only for one that NEI hasn't got. */
type Extra = Pick<RawRecipe, 'name' | 'maxLevel' | 'xp' | 'research'>;

function part(m: Made, extra: Extra | null, unregistered: boolean, env: PageEnv): Block {
  const enchant = m.kind === 'enchant';
  const needs = extra?.research ? env.book.byKey.get(extra.research) : undefined;
  const facts = [
    ...(m.instability === undefined ? [] : [`Instability: ${m.instability}`]),
    ...(extra?.xp === undefined ? [] : [`XP: ${extra.xp}`]),
  ];
  return column([
    enchant ? text((extra?.name ?? 'Enchantment') + ((extra?.maxLevel ?? 1) > 1 ? ` §7up to level ${extra!.maxLevel}` : ''), env, BRIGHT, true)
      : m.out ? titleOf(m.out, env) : text('The book\'s data doesn\'t say what this makes.', env, DIM, true),
    gap(enchant ? 6 : 2), recipeBlock(m, env), gap(6),
    ...((m.kind === 'arcane' || m.kind === 'crafting') && !m.cols ? [text('Shapeless', env, DIM, true), gap(4)] : []),
    ...facts.flatMap((f) => [text(f, env), gap(2)]), ...(facts.length ? [gap(4)] : []),
    ...aspectRows(m, env),
    ...(changes(m) ? [text('The infusion changes the item in the middle.', env, DIM), gap(4)] : []),
    ...(needs ? [link(needs, env, 'Needs'), gap(4)] : []),
    ...(extra ? [text(enchant ? 'NEI doesn\'t show enchanting.' : 'NEI doesn\'t have this recipe the way the book shows it.', env, DIM)] : []),
    // Creatures and wand changes are made in ways of their own, so this doesn't say that it can't be done.
    ...(unregistered ? [gap(4), text('In the book, but not among the recipes the game has registered: it may not work, or work in a way of its own.', env, WARN)] : []),
  ]);
}

function recipes(page: Page, list: PageRecipe[], env: PageEnv): Block[] {
  const found = list.map((r) => (Array.isArray(r) ? neiRecipe(r) : null));
  if (found.includes('loading')) return [text('Loading the recipe...', env, DIM, true)];
  const shown = list.flatMap((r, i): { m: Made; block: Block }[] => {
    const got = found[i];
    if (typeof got === 'string') return [];
    const m = got ? fromNei(page.t, got.h, got.rec) : fromBook(page.t, r as RawRecipe, env.body?.ores ?? {});
    return [{ m, block: part(m, Array.isArray(r) ? null : r, !!(Array.isArray(r) ? r[2] : r.unregistered), env) }];
  });
  const which = shown.length ? 'Some of its recipes' : list.length > 1 ? 'Its recipes' : 'The recipe';
  return [
    ...(shown.length ? [takeTurns(page, shown.map((s) => s.block), env, itemsIn(shown.map((s) => s.m))), gap(6)] : []),
    ...(found.includes('failed') ? [text(`${which} could not load.`, env), button('Try again', env, () => {
      retryRecipes();
      env.refresh();
    }), gap(6)] : []),
    ...(found.includes('old') ? [
      text(`${which} can't be shown: the site's data has changed since it was loaded.`, env), button('Reload the site', env, () => void reloadSite()), gap(6),
    ] : []),
    ...(list.length ? [] : [text('The book\'s data has no recipe for this page.', env, DIM)]),
  ];
}

/** What a multiblock is built of: equal blocks together, most first. */
export function blocksOf(list: (Stack | null)[]): [Stack, number][] {
  const count = new Map<string, [Stack, number]>();
  for (const s of list) {
    if (!s || (typeof s === 'string' && EMPTY.test(s))) continue;
    const key = JSON.stringify(s), n = typeof s === 'string' ? 1 : (s.n ?? 1);
    const was = count.get(key);
    if (was) was[1] += n;
    else count.set(key, [s, n]);
  }
  return [...count.values()].sort((a, b) => b[1] - a[1]);
}

const amount = (s: Stack, n: number): Stack => (typeof s === 'string' ? { item: s, n } : { ...s, n });

function multiblock(page: Page, env: PageEnv): Block[] {
  const blocks = blocksOf(page.blocks ?? []);
  return [
    ...(page.size?.length === 3 ? [text(`${page.size.join(' x ')} blocks`, env, BRIGHT, true), gap(6)] : []),
    ...(blocks.length ? [heading('Blocks', env), gap(2)] : []),
    ...blocks.flatMap(([s, n]) => {
      const w = whatOf(amount(s, n), env.body?.ores ?? {});
      return w ? [stackRow(w, env)] : [];
    }),
    gap(6), ...aspectRows(page, env), text('The 3D view comes later.', env, DIM),
  ];
}

/** A recipe page's blocks. */
export function recipePage(page: Page, env: PageEnv): Block[] {
  const after = page.needs ? env.book.byKey.get(page.needs) : undefined;
  const out: Block[] = [text(KINDS[page.t], env, env.accent, true), gap(4)];
  if (after) out.push(link(after, env, 'after'), gap(4));
  if (!itemsReady) return [...out, text('Loading the items...', env, DIM, true)];
  if (!handlerList().length) {
    return [...out, text('NEI\'s items and recipes could not load.', env), button('Try again', env, retryRecipes)];
  }
  return [...out, ...(page.t === 'compound' ? multiblock(page, env) : recipes(page, page.recipes ?? [], env))];
}
