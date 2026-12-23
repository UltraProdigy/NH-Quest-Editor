// The recipe pages: what they make and how, enchantments, and what multiblocks are built of.

import { itemsReady } from '../itemKeys.ts';
import { handlerList, slotItems } from '../nei/data.ts';
import { aspectRows, BRIGHT, button, column, DIM, gap, heading, link, text, type Block, type PageEnv } from './leaf.ts';
import { neiRecipe, retryRecipes } from './neiRecipes.ts';
import { KINDS, type NeiPlace, type Page, type PageRecipe, type RawRecipe, type Stack } from './pages.ts';
import { itemsIn, neiBlock, ownBlock, resultOf, takenBy, takeTurns } from './recipeDraw.ts';
import { stackRow, titleOf, whatOf, type What } from './stacks.ts';

/** Loads what a page shown needs; changes when it has more to show than when it was laid out. */
export const knownOf = (p: Page | null) => (p?.recipes ?? []).map((r) => {
  const found = Array.isArray(r) ? neiRecipe(r, true) : null;
  return typeof found === 'string' ? found[0] : 1;
}).join('');

/** The game's mark for a place that stays empty. */
const EMPTY = /^thaumcraft:blockhole@/;

/** Creatures and wand changes are made in ways of their own, so this doesn't say that it can't be done. */
const unregistered = (env: PageEnv) => [gap(4), text('In the book, but not among the recipes the game has registered: it may not work, or work in a way of its own.', env, WARN)];
const WARN = 0xffffc477;

function neiPart(page: Page, r: NeiPlace, env: PageEnv): Block | null {
  const found = neiRecipe(r);
  if (typeof found === 'string') return null;
  const { h, rec } = found;
  const out = resultOf(h, rec);
  const made = slotItems(out?.slot);
  const same = page.t === 'infusion' && made.length > 0 && takenBy(h, rec).some((l) => made.every((i) => l.includes(i)));
  return column([
    out ? titleOf(out, env) : text('NEI doesn\'t say what this makes.', env, DIM, true), neiBlock(h, rec, r[1], env),
    ...(same ? [gap(4), text(CHANGED, env, DIM)] : []),
    ...(r[2] ? unregistered(env) : []),
  ]);
}

const CHANGED = 'The infusion changes the item in the middle.';

function ownPart(page: Page, r: RawRecipe, env: PageEnv): Block {
  const ores = env.body?.ores ?? {};
  const enchant = page.t === 'enchant';
  const out: What | null = whatOf(r.out, ores);
  const before = page.t === 'infusion' && !Array.isArray(r.in) ? whatOf(r.in, ores) : null;
  const same = !!out && !!before && !out.glyph && slotItems(out.slot).join() === slotItems(before.slot).join();
  const needs = r.research ? env.book.byKey.get(r.research) : undefined;
  const facts = [
    ...(r.instability === undefined ? [] : [`Instability: ${r.instability}`]),
    ...(r.xp === undefined ? [] : [`XP: ${r.xp}`]),
  ];
  return column([
    enchant ? text((r.name ?? 'Enchantment') + ((r.maxLevel ?? 1) > 1 ? ` §7up to level ${r.maxLevel}` : ''), env, BRIGHT, true)
      : out ? titleOf(out, env) : text('The book\'s data doesn\'t say what this makes.', env, DIM, true),
    gap(enchant ? 6 : 2), ownBlock(page.t, r, env), gap(6),
    ...((page.t === 'arcane' || page.t === 'crafting') && !r.size ? [text('Shapeless', env, DIM, true), gap(4)] : []),
    ...facts.flatMap((f) => [text(f, env), gap(2)]), ...(facts.length ? [gap(4)] : []),
    ...aspectRows(r, env),
    ...(same ? [text(CHANGED, env, DIM), gap(4)] : []),
    ...(needs ? [link(needs, env, 'Needs'), gap(4)] : []),
    text(enchant ? 'NEI doesn\'t show enchanting.' : 'NEI doesn\'t have this recipe the way the book shows it.', env, DIM),
    ...(r.unregistered ? unregistered(env) : []),
  ]);
}

function recipes(page: Page, list: PageRecipe[], env: PageEnv): Block[] {
  const states = list.map((r) => (Array.isArray(r) ? neiRecipe(r) : null));
  if (states.includes('loading')) return [text('Loading the recipe...', env, DIM, true)];
  const failed = states.includes('failed'), gone = states.filter((s) => s === 'gone').length;
  const parts = list.map((r) => (Array.isArray(r) ? neiPart(page, r, env) : ownPart(page, r, env))).filter((b) => b !== null);
  const found = list.length < 2 ? [] : list.map((r) => (Array.isArray(r) ? neiRecipe(r) : r)).filter((r) => typeof r !== 'string');
  const which = parts.length ? 'Some of its recipes' : list.length > 1 ? 'Its recipes' : 'The recipe';
  return [
    ...(parts.length ? [takeTurns(page, parts, env, itemsIn(page.t, found, env.body?.ores ?? {})), gap(6)] : []),
    ...(failed ? [text(`${which} could not load.`, env), button('Try again', env, () => {
      retryRecipes();
      env.refresh();
    }), gap(6)] : []),
    ...(gone ? [text(`${which} ${gone > 1 || parts.length ? 'are' : 'is'} missing from NEI's data.`, env, DIM)] : []),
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
