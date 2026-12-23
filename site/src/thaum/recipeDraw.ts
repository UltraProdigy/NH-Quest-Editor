// Draws a page's recipe in layouts of this site's own, one per kind, whether it comes from NEI's data or the book's.
// Also the row that steps through a page's recipes.

import type { Gfx } from '../gui/core.ts';
import { animating, invalidate } from '../gui/frame.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { cycleTime, preloadNeiItems } from '../nei/data.ts';
import { inside } from '../nei/draw.ts';
import { aspectColor, drawArrow, drawPicture } from './art.ts';
import { LINK, type Block, type Hit, type PageEnv } from './leaf.ts';
import { SLOT_GROUND } from './icons.ts';
import type { Made } from './made.ts';
import type { Page } from './pages.ts';
import { FLAME, GLYPHS } from './pictures.ts';
import { drawWhat, hitOf, type What } from './stacks.ts';
import { aspectsOf } from './tip.ts';

/** A drawing `w` wide in the page's middle, smaller where the page is narrower. */
function fitted(w: number, h: number, env: PageEnv, draw: (gfx: Gfx, mx: number, my: number) => void, at: (mx: number, my: number) => Hit | null): Block {
  const k = Math.min(1, env.width / w);
  const x = Math.floor((env.width - w * k) / 2);
  return {
    h: Math.ceil(h * k),
    draw(gfx, mx, my) {
      const { base } = gfx;
      gfx.push();
      gfx.translate(x, 0);
      gfx.scale(k);
      // Items keep the inventory's light at any size.
      gfx.base = gfx.s;
      draw(gfx, (mx - x) / k, my / k);
      gfx.base = base;
      gfx.pop();
    },
    at: (mx, my) => at((mx - x) / k, my / k),
  };
}

// ---------------------------------------------------------------- layouts

interface Cell {
  /** The middle. */
  x: number;
  y: number;
  what: What | null;
  kind: 'slot' | 'middle' | 'result';
}
interface Plan {
  w: number;
  h: number;
  cells: Cell[];
  /** What lies under the stacks. */
  under?: (gfx: Gfx, env: PageEnv) => void;
  /** Where an arrow to the result starts, and whether it points down. */
  arrow?: { x: number; y: number; down: boolean };
}

const SLOT = 18, BIG = 24, ARROW = 14, SPACE = 6;
const EDGE = 0xff3a3f4c, GREY = 0xffa7acb8;
const ENCHANTED: What = { slot: -1, name: 'The item to enchant', glyph: GLYPHS.enchantment };

/** A colour seen through. */
const faint = (color: number, alpha: number) => ((alpha << 24) | (color & 0xffffff)) >>> 0;

/** The widest circle of stacks; more of them than that has room for stand in a square, which is smaller. */
const WIDEST = 72;
/** How far from the middle `n` slots stand around it without touching each other. */
export function ringOf(n: number): [number, number][] {
  for (let r = 28; r <= WIDEST; r++) {
    const at = Array.from({ length: n }, (_, i): [number, number] => {
      const turn = (i / n) * Math.PI * 2;
      return [Math.round(Math.sin(turn) * r), Math.round(-Math.cos(turn) * r)];
    });
    if (at.every(([x, y], i) => at.every(([u, v], j) => i >= j || Math.max(Math.abs(x - u), Math.abs(y - v)) > SLOT))) return at;
  }
  const side = Math.ceil(n / 4), step = SLOT + 2, half = (side * step) / 2;
  return Array.from({ length: n }, (_, i): [number, number] => {
    const at = Math.floor((i * side * 4) / n), along = (at % side) * step - half;
    return ([[along, -half], [half, along], [-along, half], [-half, -along]] as [number, number][])[Math.floor(at / side)];
  });
}

/** Stacks around the one in the middle, each with a line to it. */
function ringPlan(m: Made): Plan {
  const at = ringOf(m.list.length);
  const half = Math.max(BIG / 2, ...at.flat().map((v) => Math.abs(v) + SLOT / 2));
  return {
    w: half * 2, h: half * 2,
    cells: [
      { x: half, y: half, what: m.kind === 'enchant' ? ENCHANTED : (m.middle ?? null), kind: 'middle' },
      ...m.list.map((what, i): Cell => ({ x: half + at[i][0], y: half + at[i][1], what, kind: 'slot' })),
    ],
    under(gfx, { accent }) {
      for (const [x, y] of at) gfx.line(half, half, half + x, half + y, Math.max(1, 1.5 * gfx.s), faint(accent, 0x70));
    },
  };
}

const VAT_W = 66, VAT_H = 16, VAT_Y = SLOT + 10;
/** What goes in, over a trough with a band for each aspect, as wide as its share. */
const cruciblePlan = (m: Made): Plan => ({
  w: VAT_W, h: VAT_Y + VAT_H,
  cells: [{ x: VAT_W / 2, y: SLOT / 2, what: m.list[0] ?? null, kind: 'slot' }],
  under(gfx, env) {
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

/** A grid, or stacks without an order in rows. */
function gridPlan(m: Made): Plan {
  const n = m.list.length, arcane = m.kind === 'arcane', smelting = m.kind === 'smelting';
  const cols = m.cols ?? Math.max(1, n > 4 ? 3 : Math.min(2, n)), rows = Math.max(1, Math.ceil(n / cols));
  const step = arcane ? SLOT + 4 : SLOT;
  const cells = m.list.map((what, i): Cell => ({ x: (i % cols) * step + SLOT / 2, y: Math.floor(i / cols) * step + SLOT / 2, what, kind: 'slot' }));
  const w = (cols - 1) * step + SLOT, h = (rows - 1) * step + SLOT;
  return {
    w, h: smelting ? h + 14 : h, cells,
    under(gfx, { accent }) {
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

/** Where a recipe's stacks go: the result at the right of what makes it, or under it where the page is too narrow. */
export function planOf(m: Made, width: number): Plan {
  const p = m.kind === 'infusion' || m.kind === 'enchant' ? ringPlan(m) : m.kind === 'crucible' ? cruciblePlan(m) : gridPlan(m);
  if (!m.out) return p;
  const more = SPACE * 2 + ARROW + BIG, down = p.w + more > width;
  const w = down ? Math.max(p.w, BIG) : p.w + more, h = down ? p.h + more : Math.max(p.h, BIG);
  const dx = down ? (w - p.w) / 2 : 0, dy = down ? 0 : (h - p.h) / 2;
  return {
    w, h,
    cells: [
      ...p.cells.map((c) => ({ ...c, x: c.x + dx, y: c.y + dy })),
      { x: down ? w / 2 : w - BIG / 2, y: down ? h - BIG / 2 : h / 2, what: m.out, kind: 'result' },
    ],
    under(gfx, env) {
      gfx.push();
      gfx.translate(dx, dy);
      p.under?.(gfx, env);
      gfx.pop();
    },
    arrow: down ? { x: w / 2, y: p.h + SPACE, down } : { x: p.w + SPACE, y: h / 2, down },
  };
}

export function recipeBlock(m: Made, env: PageEnv): Block {
  const plan = planOf(m, env.width);
  const at = (mx: number, my: number) => plan.cells.find((c) => inside({ x: c.x - 9, y: c.y - 9, w: 18, h: 18 }, mx, my));
  return fitted(plan.w, plan.h, env, (gfx, mx, my) => {
    const over = at(mx, my);
    plan.under?.(gfx, env);
    for (const c of plan.cells) {
      const size = c.kind === 'slot' ? SLOT : BIG, x = c.x - size / 2, y = c.y - size / 2;
      gfx.fill(x, y, size, size, c.kind === 'slot' ? EDGE : env.accent);
      gfx.fill(x + 1, y + 1, size - 2, size - 2, SLOT_GROUND);
      if (c.what) drawWhat(gfx, c.what, c.x - 8, c.y - 8, c === over);
    }
    if (!plan.arrow) return;
    const { x, y, down } = plan.arrow;
    // Along the arrow, across it.
    const bar = (a: number, b: number, l: number, t: number) => (down ? gfx.fill(x + b, y + a, t, l, GREY) : gfx.fill(x + a, y + b, l, t, GREY));
    bar(0, -1, ARROW - 5, 2);
    for (let i = 0; i < 5; i++) bar(ARROW - 5 + i, -5 + i, 1, 10 - i * 2);
  }, (mx, my) => {
    const c = at(mx, my);
    return c?.what ? hitOf(c.what) : null;
  });
}

// ---------------------------------------------------------------- several recipes on a page

/** NEI's stacks move on at this pace too (slotItem). */
const PACE = 1000;
const ROW = 18;

/** A page's recipes in turn, with arrows to step and a word to stop. The tallest gives the height, so nothing jumps. `items`: all they show, to load before their turn. */
export function takeTurns(page: Page, blocks: Block[], env: PageEnv, items: number[]): Block {
  const n = blocks.length;
  if (n < 2) return blocks[0];
  let turn = env.turns.get(page)!;
  if (!turn) env.turns.set(page, (turn = { still: false, at: -Math.floor(cycleTime(performance.now()) / PACE) }));
  const now = () => {
    const i = turn.at + (turn.still ? 0 : Math.floor(cycleTime(performance.now()) / PACE));
    return ((i % n) + n) % n;
  };
  const stand = (i: number) => {
    Object.assign(turn, { still: true, at: i });
    invalidate();
  };
  const run = () => {
    Object.assign(turn, { still: false, at: now() - Math.floor(cycleTime(performance.now()) / PACE) });
    invalidate();
  };
  const count = stringWidth(`${n} / ${n}`);
  const word = Math.max(stringWidth('Stop'), stringWidth('Play'));
  const w = 18 + 4 + count + 4 + 18 + 8 + word, x0 = Math.floor((env.width - w) / 2);
  const back = { x: x0, y: 1, w: 18, h: 13 }, on = { ...back, x: x0 + 26 + count }, play = { x: on.x + 22, y: 0, w: word + 8, h: 15 };
  return {
    h: ROW + Math.max(...blocks.map((b) => b.h)),
    draw(gfx, mx, my) {
      if (!turn.still) animating();
      preloadNeiItems(items);
      const i = now();
      for (const r of [back, on]) drawArrow(gfx, r.x, r.y, r.w, r.h, r === on, inside(r, mx, my));
      const says = `${i + 1} / ${n}`;
      drawString(gfx, says, x0 + 22 + Math.floor((count - stringWidth(says)) / 2), 4, 0xffc2c6d2);
      drawString(gfx, turn.still ? 'Play' : 'Stop', play.x + 4, 4, inside(play, mx, my) ? 0xffffffff : LINK);
      gfx.push();
      gfx.translate(0, ROW);
      blocks[i].draw(gfx, mx, my - ROW);
      gfx.pop();
    },
    at(mx, my) {
      // No tooltips here: they would cover the row.
      if (inside(back, mx, my)) return { press: () => stand((now() + n - 1) % n) };
      if (inside(on, mx, my)) return { press: () => stand((now() + 1) % n) };
      if (inside(play, mx, my)) return { press: turn.still ? run : () => stand(now()) };
      return my >= ROW ? (blocks[now()].at?.(mx, my - ROW) ?? null) : null;
    },
  };
}
