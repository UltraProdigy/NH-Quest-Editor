// Draws a page's recipe in layouts of this site's own, one per kind, whether it comes from NEI's data or the book's.

import { drawPicture } from '../book/draw.ts';
import { SLOT_GROUND } from '../book/icons.ts';
import type { Block } from '../book/leaf.ts';
import { faint, GREY, gridPlan, planBlock, ringPlan, withResult, type Plan } from '../book/recipe.ts';
import { SLOT } from '../book/ring.ts';
import type { What } from '../book/stacks.ts';
import { aspectColor } from './art.ts';
import type { PageEnv } from './leaf.ts';
import type { Made } from './made.ts';
import { FLAME, GLYPHS } from './pictures.ts';
import { aspectsOf } from './tip.ts';

const ENCHANTED: What = { slot: -1, name: 'The item to enchant', glyph: GLYPHS.enchantment };

const VAT_W = 66, VAT_H = 16, VAT_Y = SLOT + 10;
/** What goes in, over a trough with a band for each aspect, as wide as its share. */
const cruciblePlan = (m: Made, env: PageEnv): Plan => ({
  w: VAT_W, h: VAT_Y + VAT_H,
  cells: [{ x: VAT_W / 2, y: SLOT / 2, what: m.list[0] ?? null, kind: 'slot' }],
  under(gfx) {
    for (let i = 0; i < 3; i++) gfx.fill(VAT_W / 2 - 3 + i, SLOT + 3 + i, 6 - i * 2, 1, GREY);
    gfx.fill(0, VAT_Y, VAT_W, VAT_H, env.accent);
    gfx.fill(1, VAT_Y, VAT_W - 2, VAT_H - 1, SLOT_GROUND);
    const list = aspectsOf(env.book, m), all = list.reduce((n, [, k]) => n + k, 0);
    let sum = 0;
    for (const [a, n] of list) {
      const x = 3 + Math.round(((VAT_W - 6) * sum) / all), end = 3 + Math.round(((VAT_W - 6) * (sum += n)) / all);
      gfx.fill(x, VAT_Y + 4, end - x, VAT_H - 7, aspectColor(a));
      gfx.fill(x, VAT_Y + 4, end - x, 1, 0x60ffffff);
    }
  },
});

/** A plain grid; an arcane one's places are further apart, and smelting has a flame under it. */
function craftingPlan(m: Made, { accent }: PageEnv): Plan {
  const arcane = m.kind === 'arcane', smelting = m.kind === 'smelting', step = arcane ? SLOT + 4 : SLOT;
  const p = gridPlan(m.list, m.cols, step), { w, h, cells } = p;
  return {
    ...p, h: smelting ? h + 14 : h,
    under(gfx) {
      if (smelting) drawPicture(gfx, FLAME, w / 2 - 5, h + 3, 10, 0xffff9a4d, 0xffffe08a);
      // An arcane grid's places hang together; without an order they stand by themselves.
      if (!arcane || !m.cols) return;
      for (const { x, y } of cells) {
        const right = x + step < w, below = y + step < h;
        if (right) gfx.fill(x + SLOT / 2, y - 1, step - SLOT, 2, faint(accent, 0x90));
        if (below) gfx.fill(x - 1, y + SLOT / 2, 2, step - SLOT, faint(accent, 0x90));
        if (right && below) gfx.fill(x + SLOT / 2 + 1, y + SLOT / 2 + 1, 2, 2, accent);
      }
    },
  };
}

/** Where a recipe's stacks go. */
export function planOf(m: Made, env: PageEnv): Plan {
  const ring = m.kind === 'infusion' || m.kind === 'enchant';
  const p = ring ? ringPlan(m.kind === 'enchant' ? ENCHANTED : (m.middle ?? null), m.list, env) : m.kind === 'crucible' ? cruciblePlan(m, env) : craftingPlan(m, env);
  return withResult(p, m.out, env.width);
}

export const recipeBlock = (m: Made, env: PageEnv): Block => planBlock(planOf(m, env), env);
