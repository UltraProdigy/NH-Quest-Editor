// The recipe pages: what they make and how, enchantments, and what multiblocks are built of.

import { drawString, stringWidth } from '../gui/font.ts';
import { itemsReady } from '../itemKeys.ts';
import { handlerList } from '../nei/data.ts';
import { button, column, gap, heading, saying, text, type Block } from '../book/leaf.ts';
import { takeTurns } from '../book/recipe.ts';
import { hitOf, stackRow, titleOf, type Stack } from '../book/stacks.ts';
import { invalidate } from '../gui/frame.ts';
import { INK, WARN } from './art.ts';
import { lay } from './lay.ts';
import { aspectRows, link, type PageEnv } from './leaf.ts';
import { changes, fromBook, fromNei, itemsIn, type Made } from './made.ts';
import { neiRecipe, reloadSite, retryRecipes } from './neiRecipes.ts';
import { KINDS, type Page, type PageRecipe, type RawRecipe } from './pages.ts';
import { recipeBlock } from './recipeDraw.ts';
import { compound, compoundSize, flourish, RED, type Cell, type Drawn, type Look } from './sketch.ts';
import { whatOf } from './stacks.ts';

/** Loads what a page shown needs; changes when it has more to show than when it was laid out. */
export const knownOf = (p: Page | null) => (p?.recipes ?? []).map((r) => {
  const found = Array.isArray(r) ? neiRecipe(r, true) : null;
  return typeof found === 'string' ? found[0] : 1;
}).join('');

/** The game's mark for a place that stays empty. */
const EMPTY = /^thaumcraft:blockhole@/;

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
    enchant ? text((extra?.name ?? 'Enchantment') + ((extra?.maxLevel ?? 1) > 1 ? ` up to level ${extra!.maxLevel}` : ''), env, INK.text, true)
      : m.out ? titleOf(m.out, env) : text('Unknown result', env, INK.dim, true),
    gap(enchant ? 6 : 2), recipeBlock(m, env), gap(6),
    ...((m.kind === 'arcane' || m.kind === 'crafting') && !m.cols ? [text('Shapeless', env, INK.dim, true), gap(4)] : []),
    ...facts.flatMap((f) => [text(f, env), gap(2)]), ...(facts.length ? [gap(4)] : []),
    ...aspectRows(m, env),
    ...(changes(m) ? [text('Changes the item in the middle', env, INK.dim, true), gap(4)] : []),
    ...(needs ? [link(needs, env, 'Needs'), gap(4)] : []),
    // Creatures and wand changes are made in ways of their own, so this doesn't say that it can't be done.
    ...(unregistered ? [saying(text('May not work in the game', env, WARN, true), 'The game hasn\'t registered this recipe:', 'it may not work, or work in a way of its own')] : []),
  ]);
}

function recipes(page: Page, list: PageRecipe[], env: PageEnv): Block[] {
  const found = list.map((r) => (Array.isArray(r) ? neiRecipe(r) : null));
  if (found.includes('loading')) return [text('Loading the recipe...', env, INK.dim, true)];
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
    ...(list.length ? [] : [text('No recipe here', env, INK.dim, true)]),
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

const keyOf = (s: Stack) => (typeof s === 'string' ? s : 'item' in s ? s.item : 'ore' in s ? `ore:${s.ore}` : JSON.stringify(s));
/** Things held up to a block, not built in. */
const HELD = /:(item|wand|focus)/i;
const lookOf = (key: string): Look => (HELD.test(key) ? 'item' : /glass|blockcosmeticopaque@2/i.test(key) ? 'glass' : /^minecraft:(lava|water|flowing)/.test(key) ? 'liquid' : 'solid');

const views = new WeakMap<Page, { turn: number; layer: number | null; id: number }>();
const drawings = new Map<string, Drawn>();
let pages = 0;

/** The multiblock drawn in ink, which a click turns or shows a layer of; its blocks lead to NEI. */
function shape(page: Page, size: number[], env: PageEnv): Block[] {
  const [w, h, d] = size, list = page.blocks ?? [];
  const mats = new Map(blocksOf(list).map(([s], i) => [JSON.stringify(s), i]));
  const cells = list.map((s): Cell | null => {
    if (!s || (typeof s === 'string' && EMPTY.test(s))) return null;
    const mat = mats.get(JSON.stringify(s));
    return mat === undefined ? null : { mat, look: lookOf(keyOf(s)) };
  });
  const k = Math.max(2, Math.min(16, Math.floor(Math.min((env.width - 6) / (w + d), 100 / (h + (w + d) / 2))))), box = compoundSize(size, k);
  const view = views.get(page) ?? { turn: 0, layer: null, id: ++pages };
  views.set(page, view);
  const x = Math.floor((env.width - box.w) / 2);
  const drawing = () => {
    const name = `compound ${view.id} ${k} ${view.turn} ${view.layer}`;
    let got = drawings.get(name);
    if (!got) {
      got = compound(cells, size, view.turn, view.layer, k);
      if (drawings.size > 64) drawings.delete(drawings.keys().next().value!);
      drawings.set(name, got);
    }
    return { name, got };
  };
  const picture: Block = {
    h: box.h,
    draw(gfx) {
      const { name, got } = drawing();
      lay(gfx, name, x, 0, () => got.sheet);
    },
    at(mx, my) {
      const { got } = drawing(), px = Math.floor(mx - x), py = Math.floor(my);
      const i = px >= 0 && py >= 0 && px < got.sheet.w && py < got.sheet.h ? got.ids[py * got.sheet.w + px] : -1;
      const what = i >= 0 ? whatOf(list[i], env.body?.ores ?? {}) : null;
      return what ? hitOf(what) : null;
    },
  };
  const controls: { label: () => string; press: () => void }[] = [
    ...(w > 1 || d > 1 ? [{ label: () => 'Turn', press: () => (view.turn = (view.turn + 1) % 4) }] : []),
    ...(h > 1 ? [{
      label: () => (view.layer === null ? 'All layers' : `Layer ${view.layer + 1} of ${h}`),
      press: () => (view.layer = view.layer === null ? 0 : view.layer + 1 < h ? view.layer + 1 : null),
    }] : []),
  ];
  if (!controls.length) return [picture];
  const SPACE = 16, widths = () => controls.map((c) => stringWidth(c.label()));
  const spots = () => {
    const ws = widths(), all = ws.reduce((a, b) => a + b, 0) + SPACE * (ws.length - 1);
    let at = Math.floor((env.width - all) / 2);
    return ws.map((cw) => [(at += cw + SPACE) - cw - SPACE, cw]);
  };
  const over = (mx: number, my: number) => (my < 0 || my >= 12 ? -1 : spots().findIndex(([cx, cw]) => mx >= cx - 2 && mx < cx + cw + 2));
  const row: Block = {
    h: 12,
    draw(gfx, mx, my) {
      const lit = over(mx, my);
      spots().forEach(([cx, cw], i) => {
        drawString(gfx, controls[i].label(), cx, 2, i === lit ? INK.lit : INK.link);
        if (i === lit) gfx.fill(cx, 11, cw, 1, INK.lit);
      });
    },
    at(mx, my) {
      const i = over(mx, my);
      return i < 0 ? null : { press: () => {
        controls[i].press();
        invalidate();
      } };
    },
  };
  return [picture, gap(3), row];
}

function multiblock(page: Page, env: PageEnv): Block[] {
  const blocks = blocksOf(page.blocks ?? []);
  return [
    ...(page.size?.length === 3 ? [...shape(page, page.size, env), gap(4), text(`${page.size.join(' x ')} blocks`, env, INK.text, true), gap(6)] : []),
    ...(blocks.length ? [heading('Blocks', env), gap(2)] : []),
    ...blocks.flatMap(([s, n]) => {
      const w = whatOf(amount(s, n), env.body?.ores ?? {});
      return w ? [stackRow(w, env)] : [];
    }),
    gap(6), ...aspectRows(page, env),
  ];
}

/** What kind of page it is, between two curls. */
function title(name: string, { width, accent }: PageEnv): Block {
  const w = stringWidth(name), x = Math.floor((width - w) / 2), side = Math.min(30, x - 6);
  return {
    h: 14,
    draw(gfx) {
      drawString(gfx, name, x, 0, accent);
      if (side < 8) return;
      for (const right of [false, true]) lay(gfx, `flourish ${side} ${right}`, right ? x + w + 5 : x - 6 - side, 1, () => flourish(side, RED, right));
    },
  };
}

/** A recipe page's blocks. */
export function recipePage(page: Page, env: PageEnv): Block[] {
  const after = page.needs ? env.book.byKey.get(page.needs) : undefined;
  const out: Block[] = [title(KINDS[page.t], env), gap(3)];
  if (after) out.push(link(after, env, 'after'), gap(4));
  if (!itemsReady) return [...out, text('Loading the items...', env, INK.dim, true)];
  if (!handlerList().length) {
    return [...out, text('NEI\'s items and recipes could not load.', env), button('Try again', env, retryRecipes)];
  }
  return [...out, ...(page.t === 'compound' ? multiblock(page, env) : recipes(page, page.recipes ?? [], env))];
}
