// Draws a page's recipe: NEI's own where it has it, else a plain layout of ours from the book's data. Also the row
// that steps through a page's recipes.

import type { Gfx } from '../gui/core.ts';
import { animating, invalidate } from '../gui/frame.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { cycleTime, drawStackLabel, itemKeyAt, preloadNeiItems, slotAmount, slotItem, slotItems } from '../nei/data.ts';
import { inside } from '../nei/draw.ts';
import { drawRecipeWidget, recipeHeight, recipeSlots, type PlacedSlot } from '../nei/handlers.ts';
import type { NeiHandler, NeiRecipe } from '../nei/model.ts';
import { drawArrow, drawAspect } from './art.ts';
import { LINK, type Block, type Hit, type PageEnv } from './leaf.ts';
import { SLOT_GROUND } from './icons.ts';
import type { Aspect } from './model.ts';
import { aspectTag } from './neiRecipes.ts';
import type { Ores, Page, RawRecipe, Stack } from './pages.ts';
import { GLYPHS } from './pictures.ts';
import { drawWhat, hitOf, whatOf, type What } from './stacks.ts';
import { aspectOf } from './tip.ts';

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

const aspectHit = (a: Aspect, env: PageEnv): Hit => ({
  tip: [`§f${a.name}`, a.parts?.length ? `§7${a.parts.map((t) => aspectOf(env.book, t).name).join(' + ')}` : '§7Primal aspect'],
});

// ---------------------------------------------------------------- NEI's recipes

const PAD = 4;
/** Over a recipe Thaumcraft's tabs put its research, as that research's icon (all their foreground has) and these words. The page is that research. */
const FOR_NEI = /^(§l)?(Research|See All|X)$/;
const withoutResearch = (h: NeiHandler, rec: NeiRecipe): NeiRecipe =>
  (h.id.startsWith('thaumcraft.') ? { ...rec, fg: undefined, tx: rec.tx?.filter(([t]) => !FOR_NEI.test(t)) } : rec);

export const resultOf = (h: NeiHandler, rec: NeiRecipe): What | null => {
  const s = recipeSlots(h, rec, 0).find((x) => !x.input && !x.other);
  return s && slotItems(s.slot).some((i) => i >= 0) ? { slot: s.slot, ...(s.name ? { name: s.name } : {}), ...(s.tip ? { tip: s.tip } : {}) } : null;
};

/** The items a recipe takes. */
export const takenBy = (h: NeiHandler, rec: NeiRecipe) => recipeSlots(h, rec, 0).filter((s) => s.input && !s.other).map((s) => slotItems(s.slot));

/** Digits narrower than the game's, for amounts that would run into the next one's: tall ones and small ones. */
const digits = (rows: string) => rows.split(' ').map((d) => d.match(rows.length > 200 ? /.{4}/g : /.{3}/g)!);
const TALL = digits('.##.#..##..##..##..##..#.##. .#..##...#...#...#...#..###. .##.#..#...#..#..#..#...#### ###....#...#.##....#...####. #..##..##..#####...#...#...# #####...###....#...##..#.##. .##.#...#...###.#..##..#.##. ####...#...#..#..#...#...#.. .##.#..##..#.##.#..##..#.##. .##.#..##..#.###...#...#.##.');
const SMALL = digits('####.##.##.#### .#.##..#..#.### ##...#.#.#..### ##...#.#...###. #.##.####..#..# ####..##...###. .###..####.#### ###..#.#..#..#. ####.#####.#### ####.####..###.');

/** Which digits `n` of them get at `s` screen pixels per GUI pixel, and the screen pixels of one of their dots: whole, so that none is thinner. */
export function digitsAt(n: number, s: number): { font: string[][]; dot: number } {
  const dots = (font: string[][]) => Math.floor((18 * s) / (n * (font[0][0].length + 1) + 1));
  return dots(TALL) >= 2 || dots(SMALL) < 2 ? { font: TALL, dot: Math.max(1, dots(TALL)) } : { font: SMALL, dot: dots(SMALL) };
}

/** An aspect's amount. */
function drawAmount(gfx: Gfx, n: number, x: number, y: number) {
  const label = String(n);
  if (label.length < 3) return drawStackLabel(gfx, label, x, y);
  const { font, dot } = digitsAt(label.length, gfx.s);
  const step = font[0][0].length + 1, left = -label.length * step, top = -font[0].length - 1;
  const at = [gfx.dx(x + 17), gfx.dy(y + 17)];
  gfx.push();
  [gfx.ox, gfx.oy] = at;
  gfx.s = dot;
  for (const [edge, color] of [[1, 0xff000000], [0, 0xffffffff]]) {
    [...label].forEach((d, i) => font[+d].forEach((row, j) => {
      for (const m of row.matchAll(/#+/g)) gfx.fill(left + i * step + m.index - edge, top + j - edge, m[0].length + edge * 2, 1 + edge * 2, color);
    }));
  }
  gfx.pop();
}

export function neiBlock(h: NeiHandler, rec: NeiRecipe, n: number, env: PageEnv): Block {
  // The exporting player knew six aspects, so NEI's pictures of the others are a question mark: ours stand in.
  const aspects: { s: PlacedSlot; a: Aspect; n: number }[] = [];
  const ps = rec.ps?.filter((p) => {
    const items = slotItems(p.s);
    const tag = items.length === 1 ? aspectTag(itemKeyAt(items[0])) : undefined;
    if (tag !== undefined) aspects.push({ s: { x: p.x, y: p.y, slot: p.s, input: true }, a: aspectOf(env.book, tag), n: slotAmount(p.s) });
    return tag === undefined;
  });
  const shown: NeiRecipe = { ...withoutResearch(h, rec), ...(ps ? { ps } : {}) };
  const w = Math.max(166, h.width ?? 166) + PAD * 2, top = PAD + h.yShift, tall = top + recipeHeight(h, rec, n) + PAD;
  return fitted(w, tall, env, (gfx, mx, my) => {
    gfx.fill(0, 0, w, tall, 0xff0b0c10);
    gfx.fill(1, 1, w - 2, tall - 2, 0xffc6c6c6);
    drawRecipeWidget(gfx, h, shown, PAD, top, gfx.now, mx, my);
    for (const { s, a, n: amount } of aspects) {
      const x = PAD + s.x, y = top + s.y;
      drawAspect(gfx, env.book, a, x + 1, y + 1, 14);
      drawAmount(gfx, amount, x, y);
      if (inside({ x, y, w: 16, h: 16 }, mx, my)) gfx.fill(x, y, 16, 16, 0x60ffffff);
    }
  }, (mx, my) => {
    const x = mx - PAD, y = my - top;
    const aspect = aspects.find(({ s }) => inside({ x: s.x, y: s.y, w: 16, h: 16 }, x, y));
    if (aspect) return aspectHit(aspect.a, env);
    for (const s of recipeSlots(h, shown, performance.now())) {
      if (!inside({ x: s.x, y: s.y, w: s.w ?? 16, h: s.h ?? 16 }, x, y)) continue;
      const item = slotItem(s.slot, performance.now());
      if (item >= 0) return { item: itemKeyAt(item), stack: { ps: s, item, h } };
    }
    const tip = rec.tp?.find(([ax, ay, aw, ah]) => x >= ax && x <= ax + aw && y >= ay && y <= ay + ah)?.[4];
    return tip ? { tip } : null;
  });
}

// ---------------------------------------------------------------- the book's own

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
  /** Where an arrow to the result starts. */
  arrow?: [number, number];
}

const SLOT = 18, BIG = 24, ARROW = 14, SPACE = 6;
const ENCHANTED: What = { slot: -1, name: 'The item to enchant', glyph: GLYPHS.enchantment };

/** How far from the middle `n` slots stand around it without touching each other. */
export function ringOf(n: number): [number, number][] {
  for (let r = 28; ; r++) {
    const at = Array.from({ length: n }, (_, i): [number, number] => {
      const turn = (i / n) * Math.PI * 2;
      return [Math.round(Math.sin(turn) * r), Math.round(-Math.cos(turn) * r)];
    });
    if (at.every(([x, y], i) => at.every(([u, v], j) => i >= j || Math.max(Math.abs(x - u), Math.abs(y - v)) > SLOT))) return at;
  }
}

/** Puts the result at the right of what makes it. */
function withResult(w: number, h: number, cells: Cell[], out: What | null): Plan {
  const tall = Math.max(h, BIG), dy = (tall - h) / 2;
  for (const c of cells) c.y += dy;
  if (!out) return { w, h: tall, cells };
  cells.push({ x: w + SPACE * 2 + ARROW + BIG / 2, y: tall / 2, what: out, kind: 'result' });
  return { w: w + SPACE * 2 + ARROW + BIG, h: tall, cells, arrow: [w + SPACE, tall / 2] };
}

/** Where a recipe's stacks go; every kind draws by this. */
export function planOf(kind: string, r: RawRecipe, ores: Ores): Plan {
  const what = (s: Stack | null | undefined) => whatOf(s, ores);
  const out = what(r.out);
  if (kind === 'infusion' || kind === 'enchant') {
    const ring = (r.components ?? []).map(what).filter((c) => !!c);
    const at = ringOf(ring.length);
    const half = Math.max(BIG / 2, ...at.flat().map((v) => Math.abs(v) + SLOT / 2));
    const middle = kind === 'enchant' ? ENCHANTED : Array.isArray(r.in) ? what(r.in[0]) : what(r.in);
    const cells: Cell[] = [{ x: half, y: half, what: middle, kind: 'middle' }, ...ring.map((c, i): Cell => ({ x: half + at[i][0], y: half + at[i][1], what: c, kind: 'slot' }))];
    return withResult(half * 2, half * 2, cells, out);
  }
  const list = (kind === 'crucible' ? [r.catalyst] : [r.in].flat()).map(what);
  const shown = r.size ? list : list.filter(Boolean);
  const cols = Math.max(1, r.size?.[0] ?? (shown.length > 4 ? 3 : Math.min(2, shown.length))), rows = Math.max(1, r.size?.[1] ?? Math.ceil(shown.length / cols));
  // A shapeless recipe's last row may be short; a shaped one shows its empty places too.
  const cells = shown.slice(0, cols * rows).map((c, i): Cell => ({ x: (i % cols) * SLOT + SLOT / 2, y: Math.floor(i / cols) * SLOT + SLOT / 2, what: c, kind: 'slot' }));
  return withResult(cols * SLOT, rows * SLOT, cells, out);
}

export function ownBlock(kind: string, r: RawRecipe, env: PageEnv): Block {
  const plan = planOf(kind, r, env.body?.ores ?? {});
  const at = (mx: number, my: number) => plan.cells.find((c) => inside({ x: c.x - 9, y: c.y - 9, w: 18, h: 18 }, mx, my));
  return fitted(plan.w, plan.h, env, (gfx, mx, my) => {
    const over = at(mx, my);
    for (const c of plan.cells) {
      const size = c.kind === 'result' ? BIG : SLOT, x = c.x - size / 2, y = c.y - size / 2;
      gfx.fill(x, y, size, size, c.kind === 'slot' ? 0xff3a3f4c : env.accent);
      gfx.fill(x + 1, y + 1, size - 2, size - 2, SLOT_GROUND);
      if (c.what) drawWhat(gfx, c.what, c.x - 8, c.y - 8, c === over);
    }
    if (!plan.arrow) return;
    const [x, y] = plan.arrow;
    gfx.fill(x, y - 1, ARROW - 5, 2, 0xffa7acb8);
    for (let i = 0; i < 5; i++) gfx.fill(x + ARROW - 5 + i, y - 5 + i, 1, 10 - i * 2, 0xffa7acb8);
  }, (mx, my) => {
    const c = at(mx, my);
    return c?.what ? hitOf(c.what) : null;
  });
}

// ---------------------------------------------------------------- several recipes on a page

/** NEI's stacks move on at this pace too (slotItem). */
const PACE = 1000;
const ROW = 18;

/** Every item the recipes can show. */
export const itemsIn = (kind: string, list: ({ h: NeiHandler; rec: NeiRecipe } | RawRecipe)[], ores: Ores): number[] => [...new Set(list.flatMap((r) =>
  ('rec' in r ? recipeSlots(r.h, r.rec, 0).map((s) => s.slot) : planOf(kind, r, ores).cells.map((c) => c.what?.slot)).flatMap((s) => slotItems(s))))].filter((i) => i >= 0);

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
      if (inside(back, mx, my)) return { press: () => stand((now() + n - 1) % n), tip: ['Previous recipe'] };
      if (inside(on, mx, my)) return { press: () => stand((now() + 1) % n), tip: ['Next recipe'] };
      if (inside(play, mx, my)) return turn.still ? { press: run, tip: ['Show them in turn'] } : { press: () => stand(now()), tip: ['Stay on this recipe'] };
      return my >= ROW ? (blocks[now()].at?.(mx, my - ROW) ?? null) : null;
    },
  };
}
