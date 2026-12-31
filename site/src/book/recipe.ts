// How both books draw a recipe: stacks in their places, the result beside or under what makes it, and the row that
// steps through several recipes on a page.

import type { Gfx } from '../gui/core.ts';
import { changesAt, invalidate } from '../gui/frame.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { cycleNext, cycleTime, preloadNeiItems } from '../nei/data.ts';
import { inside } from '../nei/draw.ts';
import { drawArrow } from './draw.ts';
import { SLOT_GROUND } from './icons.ts';
import { DARK, type Hand, type Ink } from './ink.ts';
import { inkOf, type Block, type Hit, type Room } from './leaf.ts';
import { ringOf, SLOT } from './ring.ts';
import { drawWhat, hitOf, type What } from './stacks.ts';

/** How large a drawing `w` wide gets on a page: `most` times its size, less where it doesn't fit; one with a picture only so that the picture's pixels stay whole. */
export function sizeOn(w: number, { width, scale }: Room, most = 1, picture = false): number {
  const n = picture && scale ? Math.floor(Math.min(most * 1.1, width / w) * scale + 1e-6) : 0;
  return n ? n / scale! : Math.min(most, width / w);
}

/** A drawing `w` wide in the page's middle, `k` times its size. */
function fitted(w: number, h: number, env: Room, k: number, draw: (gfx: Gfx, mx: number, my: number) => void, at: (mx: number, my: number) => Hit | null): Block {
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

export interface Cell {
  /** The middle. */
  x: number;
  y: number;
  what: What | null;
  kind: 'slot' | 'middle' | 'result';
  /** An item's size where it isn't the usual 16. */
  size?: number;
}
export interface Plan {
  w: number;
  h: number;
  cells: Cell[];
  /** The height the result stands at; the middle when not given. */
  mid?: number;
  /** What lies under the stacks. */
  under?: (gfx: Gfx) => void;
  /** Where an arrow to the result starts, and whether it points down. */
  arrow?: { x: number; y: number; down: boolean };
  /** Draws the stacks' places in a way of its own. */
  box?: Hand['box'];
  /** What lies under them is a picture with their places on it: they get no boxes, and it is drawn up to this many times its size. */
  picture?: number;
}

export const BIG = 24, GREY = 0xffa7acb8;
const ARROW = 14, SPACE = 6;
const EDGE = 0xff3a3f4c;

/** A colour seen through. */
export const faint = (color: number, alpha: number) => ((alpha << 24) | (color & 0xffffff)) >>> 0;

/** Stacks around the one in the middle, each with a line to it. */
export function ringPlan(middle: What | null, list: (What | null)[], { accent }: Room): Plan {
  const at = ringOf(list.length);
  const [mx, my] = [0, 1].map((k) => Math.max(BIG / 2, ...at.map((p) => Math.abs(p[k]) + SLOT / 2)));
  return {
    w: mx * 2, h: my * 2,
    cells: [{ x: mx, y: my, what: middle, kind: 'middle' }, ...list.map((what, i): Cell => ({ x: mx + at[i][0], y: my + at[i][1], what, kind: 'slot' }))],
    under(gfx) {
      for (const [x, y] of at) gfx.line(mx, my, mx + x, my + y, Math.max(1, 1.5 * gfx.s), faint(accent, 0x70));
    },
  };
}

/** A grid with this many columns, or stacks without an order in rows; `step`: from one place to the next. */
export function gridPlan(list: (What | null)[], columns?: number, step = SLOT): Plan {
  const n = list.length;
  const cols = columns ?? Math.max(1, n > 4 ? 3 : Math.min(2, n)), rows = Math.max(1, Math.ceil(n / cols));
  return {
    w: (cols - 1) * step + SLOT, h: (rows - 1) * step + SLOT,
    cells: list.map((what, i): Cell => ({ x: (i % cols) * step + SLOT / 2, y: Math.floor(i / cols) * step + SLOT / 2, what, kind: 'slot' })),
  };
}

/** With the result at the right of what makes it, or under it where the page is too narrow. */
export function withResult(p: Plan, out: What | null, width: number): Plan {
  if (!out) return p;
  const more = SPACE * 2 + ARROW + BIG, down = p.w + more > width;
  const w = down ? Math.max(p.w, BIG) : p.w + more, h = down ? p.h + more : Math.max(p.h, BIG);
  const dx = down ? (w - p.w) / 2 : 0, dy = down ? 0 : (h - p.h) / 2;
  const mid = dy + (p.mid ?? p.h / 2);
  return {
    w, h, ...(p.box ? { box: p.box } : {}),
    cells: [
      ...p.cells.map((c) => ({ ...c, x: c.x + dx, y: c.y + dy })),
      { x: down ? w / 2 : w - BIG / 2, y: down ? h - BIG / 2 : mid, what: out, kind: 'result' },
    ],
    under(gfx) {
      gfx.push();
      gfx.translate(dx, dy);
      p.under?.(gfx);
      gfx.pop();
    },
    arrow: down ? { x: w / 2, y: p.h + SPACE, down } : { x: p.w + SPACE, y: mid, down },
  };
}

/** A stack's box; on paper only its edge, in the paper's own lines. */
export function drawBox(gfx: Gfx, x: number, y: number, size: number, edge: number, ink: Ink) {
  if (ink.over) {
    for (const [dx, dy, w, h] of [[0, 0, size, 1], [0, size - 1, size, 1], [0, 1, 1, size - 2], [size - 1, 1, 1, size - 2]]) gfx.fill(x + dx, y + dy, w, h, ink.line);
    return;
  }
  gfx.fill(x, y, size, size, edge);
  gfx.fill(x + 1, y + 1, size - 2, size - 2, SLOT_GROUND);
}

function drawSized(gfx: Gfx, w: What, { x, y, size = 16 }: Cell, over: boolean, ink: Ink) {
  if (size === 16) return drawWhat(gfx, w, x - 8, y - 8, over, true, ink);
  gfx.push();
  gfx.translate(x - size / 2, y - size / 2);
  gfx.scale(size / 16);
  const { base } = gfx;
  gfx.base = gfx.s;
  drawWhat(gfx, w, 0, 0, over, true, ink);
  gfx.base = base;
  gfx.pop();
}

export function planBlock(plan: Plan, env: Room): Block {
  const ink = inkOf(env);
  const at = (mx: number, my: number) => plan.cells.find((c) => {
    const size = c.size ?? SLOT;
    return inside({ x: c.x - size / 2, y: c.y - size / 2, w: size, h: size }, mx, my);
  });
  return fitted(plan.w, plan.h, env, sizeOn(plan.w, env, plan.picture, !!plan.picture), (gfx, mx, my) => {
    const over = at(mx, my);
    plan.under?.(gfx);
    for (const c of plan.cells) {
      const size = c.kind === 'slot' ? SLOT : BIG;
      const own = plan.box ?? ink.hand?.box;
      if (own) own(gfx, c.x - size / 2, c.y - size / 2, size, c.kind);
      else if (!plan.picture) drawBox(gfx, c.x - size / 2, c.y - size / 2, size, c.kind === 'slot' ? EDGE : env.accent, ink);
      if (c.what) drawSized(gfx, c.what, c, c === over, ink);
    }
    if (!plan.arrow) return;
    const { x, y, down } = plan.arrow;
    if (ink.hand) return ink.hand.arrow(gfx, x, y, ARROW, down);
    // Along the arrow, across it.
    const bar = (a: number, b: number, l: number, t: number) => (down ? gfx.fill(x + b, y + a, t, l, ink.arrow) : gfx.fill(x + a, y + b, l, t, ink.arrow));
    bar(0, -1, ARROW - 5, 2);
    for (let i = 0; i < 5; i++) bar(ARROW - 5 + i, -5 + i, 1, 10 - i * 2);
  }, (mx, my) => {
    const c = at(mx, my);
    return c?.what ? hitOf(c.what) : null;
  });
}

// ---------------------------------------------------------------- several recipes on a page

/** Which of a page's recipes shows: `at` is where they start from while they go round, or the one they stand still at. */
export interface Turn {
  still: boolean;
  at: number;
}

/** NEI's stacks move on at this pace too (slotItem). */
const PACE = 1000;
const ROW = 18;

/** A page's recipes in turn, with arrows to step and a word to stop. The tallest gives the height, so nothing jumps. `items`: all they show, to load before their turn. */
export function takeTurns<P>(page: P, blocks: Block[], env: Room & { turns: Map<P, Turn> }, items: number[]): Block {
  const n = blocks.length;
  if (n < 2) return blocks[0];
  const { ink = { ...DARK, dim: 0xffc2c6d2 }, arrow = drawArrow } = env;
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
      if (!turn.still) changesAt(cycleNext(performance.now(), PACE));
      preloadNeiItems(items);
      const i = now();
      for (const r of [back, on]) arrow(gfx, r.x, r.y, r.w, r.h, r === on, inside(r, mx, my));
      const says = `${i + 1} / ${n}`;
      drawString(gfx, says, x0 + 22 + Math.floor((count - stringWidth(says)) / 2), 4, ink.dim);
      drawString(gfx, turn.still ? 'Play' : 'Stop', play.x + 4, 4, inside(play, mx, my) ? ink.lit : ink.link);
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
