// Draws a page's recipe in layouts of this site's own, one per kind, whether it comes from NEI's data or the book's.

import type { Block } from '../book/leaf.ts';
import { gridPlan, planBlock, withResult, type Cell, type Plan } from '../book/recipe.ts';
import { ringOf, SLOT } from '../book/ring.ts';
import type { What } from '../book/stacks.ts';
import { aspectColor } from './art.ts';
import { lay } from './lay.ts';
import type { PageEnv } from './leaf.ts';
import type { Made } from './made.ts';
import { GLYPHS } from './pictures.ts';
import { arcaneCircle, board, crucible, infusionCircle, oven, OVEN_H, OVEN_W, place, POT_H, POT_W } from './sketch.ts';
import { aspectsOf } from './tip.ts';

const ENCHANTED: What = { slot: -1, name: 'The item to enchant', glyph: GLYPHS.enchantment };

/** A plan's stacks moved. */
const moved = (cells: Cell[], dx: number, dy: number) => cells.map((c) => ({ ...c, x: c.x + dx, y: c.y + dy }));

const POT_Y = SLOT + 4;
/** What goes in, over a cauldron with a band for each aspect, as wide as its share. */
function cruciblePlan(m: Made, env: PageEnv): Plan {
  const list = aspectsOf(env.book, m), all = list.reduce((n, [, k]) => n + k, 0);
  const bands = list.map(([a, n]) => ({ color: aspectColor(a) & 0xffffff, share: n / all }));
  return {
    w: POT_W, h: POT_Y + POT_H, mid: POT_Y + POT_H / 2,
    cells: [{ x: POT_W / 2, y: SLOT / 2, what: m.list[0] ?? null, kind: 'slot' }],
    under: (gfx) => lay(gfx, `pot ${bands.map((b) => `${b.color} ${b.share}`).join()}`, 0, POT_Y, () => crucible(bands)),
  };
}

function smeltingPlan(m: Made): Plan {
  const p = gridPlan(m.list, m.cols), w = Math.max(OVEN_W, p.w), x = (w - OVEN_W) / 2;
  return { w, h: OVEN_H, cells: moved(p.cells, (w - p.w) / 2, 11), under: (gfx) => lay(gfx, 'oven', x, 0, oven) };
}

/** A grid on a board; an arcane one's places are further apart, in a circle. */
function craftingPlan(m: Made): Plan {
  const arcane = m.kind === 'arcane', step = arcane ? SLOT + 4 : SLOT, p = gridPlan(m.list, m.cols, step);
  if (!arcane) {
    const PAD = 7;
    return { w: p.w + PAD * 2, h: p.h + PAD * 2, cells: moved(p.cells, PAD, PAD), under: (gfx) => lay(gfx, `board ${p.w} ${p.h}`, 0, 0, () => board(p.w, p.h)) };
  }
  // Its places hang together; without an order they stand by themselves.
  const { r, paint } = arcaneCircle(p.w, p.h, step, !!m.cols), size = r * 2 + 1;
  return { w: size, h: size, cells: moved(p.cells, r - p.w / 2, r - p.h / 2), under: (gfx) => lay(gfx, `arcane ${p.w} ${p.h} ${!!m.cols}`, 0, 0, paint) };
}

/** Places nearer than this leave no room for the circle between them and the middle. */
const NEAR = 42;
/** Stacks on plinths around the one in the middle. */
function infusionPlan(m: Made): Plan {
  const star = m.kind === 'enchant', n = m.list.length, ring = ringOf(n), r = n ? Math.hypot(...ring[0]) : NEAR;
  const at = r < NEAR ? ring.map(([x, y]): [number, number] => [Math.round((x * NEAR) / r), Math.round((y * NEAR) / r)]) : ring;
  const { r: mid, paint } = infusionCircle(at, star), size = mid * 2 + 1;
  return {
    w: size, h: size,
    cells: [{ x: mid + 0.5, y: mid + 0.5, what: star ? ENCHANTED : (m.middle ?? null), kind: 'middle' }, ...m.list.map((what, i): Cell => ({ x: mid + 0.5 + at[i][0], y: mid + 0.5 + at[i][1], what, kind: 'slot' }))],
    under: (gfx) => lay(gfx, `infusion ${n} ${star}`, 0, 0, paint),
    // The one in the middle has the circle's own.
    box: (gfx, x, y, box, kind) => kind !== 'middle' && lay(gfx, `place ${box} ${kind} round`, x, y, () => place(box, kind, kind === 'slot')),
  };
}

/** Where a recipe's stacks go. */
export function planOf(m: Made, env: PageEnv): Plan {
  const ring = m.kind === 'infusion' || m.kind === 'enchant';
  const p = ring ? infusionPlan(m) : m.kind === 'crucible' ? cruciblePlan(m, env) : m.kind === 'smelting' ? smeltingPlan(m) : craftingPlan(m);
  return withResult(p, m.out, env.width);
}

export const recipeBlock = (m: Made, env: PageEnv): Block => planBlock(planOf(m, env), env);
