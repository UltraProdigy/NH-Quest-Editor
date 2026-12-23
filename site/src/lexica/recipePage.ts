// What the pages behind the first have besides their text: recipes in layouts of this site's own, one per kind, what
// structures are built of, and what creatures shed.

import type { Gfx } from '../gui/core.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { itemsReady } from '../itemKeys.ts';
import { handlerList } from '../nei/data.ts';
import { SLOT_GROUND } from '../book/icons.ts';
import { BRIGHT, button, column, DIM, gap, heading, LINK, text, type Block, type Room } from '../book/leaf.ts';
import { trim } from '../book/parts.ts';
import { BIG, faint, GREY, gridPlan, planBlock, ringPlan, takeTurns, withResult, type Cell, type Plan } from '../book/recipe.ts';
import { SLOT } from '../book/ring.ts';
import { drawWhat, hitOf, itemsOf, namesOf, stackRow, titleOf, whatOf, type Stack, type What } from '../book/stacks.ts';
import { entityName } from '../screens/taskPanels.ts';
import type { PageEnv } from './page.ts';
import type { Page, Recipe } from './pages.ts';

/** What a full Mana Pool holds: TilePool.MAX_MANA in Botania 1.14.5-GTNH. */
const POOL = 1_000_000;
const WARN = 0xffffc477, MANA = 0xff35b8e8;
const REMOVED = 'The pack has removed this recipe.';

const amount = (n: number) => n.toLocaleString('en-US');
/** A cost as a part of a full pool, in percent. */
export function partOfPool(mana: number): string {
  const all = (mana / POOL) * 100, short = Number(all.toPrecision(4));
  return `${Math.abs(all - short) < 1e-9 ? '' : 'about '}${short}%`;
}

// ---------------------------------------------------------------- layouts

/** What goes in, a line to the block it goes into, and the catalyst under that. */
function throughPlan(list: (What | null)[], into: What | null, under: What | null, { accent }: Room): Plan {
  const p = gridPlan(list, Math.ceil(list.length / 4) || 1), LINE = 10;
  const top = Math.max(p.h, BIG), mid = top / 2, x = p.w + LINE + BIG / 2, low = mid + BIG / 2 + SLOT / 2;
  return {
    w: x + BIG / 2, h: under ? Math.max(top, low + SLOT / 2) : top, mid,
    cells: [
      ...p.cells.map((c) => ({ ...c, y: c.y + mid - p.h / 2 })), { x, y: mid, what: into, kind: 'middle' },
      ...(under ? [{ x, y: low, what: under, kind: 'slot' } satisfies Cell] : []),
    ],
    under: (gfx) => gfx.fill(p.w, mid - 1, LINE, 2, faint(accent, 0x90)),
  };
}

/** What goes in, in a row, with a line from each down to the block it goes into. */
function rowPlan(list: (What | null)[], into: What | null, { accent }: Room): Plan {
  const step = SLOT + 3, p = gridPlan(list, Math.max(1, list.length), step), LINE = 9;
  const w = Math.max(p.w, BIG), x = w / 2, dx = (w - p.w) / 2, line = faint(accent, 0x90);
  return {
    w, h: SLOT + LINE + BIG,
    cells: [...p.cells.map((c) => ({ ...c, x: c.x + dx })), { x, y: SLOT + LINE + BIG / 2, what: into, kind: 'middle' }],
    under(gfx) {
      for (const c of p.cells) gfx.fill(c.x + dx - 1, SLOT, 2, 5, line);
      gfx.fill(dx + SLOT / 2 - 1, SLOT + 4, p.w - SLOT + 2, 2, line);
      gfx.fill(x - 1, SLOT + 5, 2, LINE - 5, line);
    },
  };
}

function planOf(t: string, r: Recipe, list: (What | null)[], into: What | null, under: What | null, env: Room): Plan {
  if (t === 'crafting' || t === 'extreme') return r.size ? gridPlan(list.slice(0, r.size[0] * r.size[1]), Math.max(1, r.size[0])) : gridPlan(list);
  if (t === 'mana' || t === 'elven') return throughPlan(list, into, under, env);
  return t === 'brew' ? rowPlan(list, into, env) : ringPlan(into, list, env);
}

// ---------------------------------------------------------------- parts

/** An item's name after a few words, in the page's middle; a click does what the item does. */
function named(words: string, w: What, env: Room): Block {
  const name = trim(namesOf(w, 1e4, 1).now(-1)[0] ?? '', env.width - stringWidth(words) - 4);
  const x = Math.floor((env.width - stringWidth(words) - 4 - stringWidth(name)) / 2), at = x + stringWidth(words) + 4;
  const on = (mx: number, my: number) => mx >= at && mx < at + stringWidth(name) && my >= 0 && my < 12;
  return {
    h: 12,
    draw(gfx, mx, my) {
      drawString(gfx, words, x, 1, DIM);
      drawString(gfx, name, at, 1, LINK);
      if (on(mx, my)) gfx.fill(at, 10, stringWidth(name), 1, LINK);
    },
    at: (mx, my) => (on(mx, my) ? hitOf(w) : null),
  };
}

const BAR = 100;
/** A cost in mana; the bar is a full pool. */
function manaCost(mana: number, env: Room): Block[] {
  const x = Math.floor((env.width - BAR) / 2);
  return [
    text(`${amount(mana)} mana`, env, BRIGHT, true),
    {
      h: 8,
      draw(gfx) {
        gfx.fill(x, 0, BAR, 5, GREY);
        gfx.fill(x + 1, 1, BAR - 2, 3, SLOT_GROUND);
        gfx.fill(x + 1, 1, Math.max(1, (BAR - 2) * Math.min(1, mana / POOL)), 3, MANA);
      },
    },
    text(`${partOfPool(mana)} of a full Mana Pool (${amount(POOL)})`, env, DIM, true), gap(6),
  ];
}

const NAME_X = 60;
/** What a brew is put in, what that makes, and the mana for it. */
function containerRow(from: What, to: What, mana: number, env: Room): Block {
  const names = namesOf(to, env.width - NAME_X, 2), h = Math.max(24, names.rows * 10 + 14), top = Math.floor((h - SLOT) / 2);
  const over = (x: number, mx: number, my: number) => mx >= x && mx < x + SLOT && my >= top && my < top + SLOT;
  const slot = (gfx: Gfx, w: What, x: number, lit: boolean) => {
    gfx.fill(x, top, SLOT, SLOT, env.accent);
    gfx.fill(x + 1, top + 1, SLOT - 2, SLOT - 2, SLOT_GROUND);
    drawWhat(gfx, w, x + 1, top + 1, lit);
  };
  return {
    h,
    draw(gfx, mx, my) {
      slot(gfx, from, 0, over(0, mx, my));
      drawSmallArrow(gfx, 22, top + SLOT / 2);
      slot(gfx, to, 36, mx >= 36 && over(36, mx, my));
      const l = names.now(itemsOf([to])[0] ?? -1), y = Math.floor((h - l.length * 10 - 10) / 2) + 1;
      l.forEach((s, i) => drawString(gfx, s, NAME_X, y + i * 10, BRIGHT));
      drawString(gfx, `${amount(mana)} mana`, NAME_X, y + l.length * 10, DIM);
    },
    at: (mx, my) => (my < 0 || my >= h || mx < 0 || mx >= env.width ? null : over(0, mx, my) ? hitOf(from) : mx >= 36 ? hitOf(to) : null),
  };
}
function drawSmallArrow(gfx: Gfx, x: number, y: number) {
  gfx.fill(x, y - 1, 6, 2, GREY);
  for (let i = 0; i < 4; i++) gfx.fill(x + 6 + i, y - 4 + i, 1, 8 - i * 2, GREY);
}

const blockRows = (blocks: Stack[], env: PageEnv): Block[] => [...blocks]
  .sort((a, b) => count(b) - count(a))
  .flatMap((s) => whatOf(s, env.body?.ores ?? {}) ?? [])
  .map((w) => stackRow(w, env));
const count = (s: Stack) => (typeof s === 'string' ? 1 : (s.n ?? 1));

// ---------------------------------------------------------------- pages

function part(t: string, r: Recipe, env: PageEnv): { block: Block; shown: (What | null)[] } {
  const what = (s: Stack | null | undefined) => whatOf(s, env.body?.ores ?? {}), station = (name: string | undefined) => what(name && env.book.stations[name]);
  const out = what(r.out), into = station(t), under = station(r.with), grid = t === 'crafting' || t === 'extreme';
  const list = (r.in ?? []).map(what), containers = (r.containers ?? []).map((c) => ({ from: what(c.in), to: what(c.out), mana: c.mana }));
  const plan = planOf(t, r, r.size ? list : list.filter(Boolean), into, under, env);
  const block = column([
    ...(r.removed ? [text(`${REMOVED} The book still shows it, but it doesn't work.`, env, WARN), gap(6)] : []),
    r.name ? text(r.name, env, BRIGHT, true) : out ? titleOf(out, env) : text('The book\'s data doesn\'t say what this makes.', env, DIM, true),
    gap(r.name ? 6 : 2), planBlock(withResult(plan, out, env.width), env), gap(6),
    ...(grid && !r.size ? [text('Shapeless', env, DIM, true), gap(4)] : []),
    ...(into ? [named('Made at', into, env)] : []), ...(under ? [named('over', under, env)] : []), ...(into ? [gap(4)] : []),
    ...(r.mana && !containers.length ? manaCost(r.mana, env) : []),
    ...(containers.length ? [
      heading('Put in', env), gap(2), ...containers.flatMap((c) => (c.from && c.to ? [containerRow(c.from, c.to, c.mana, env)] : [])),
      gap(4), text(`A full Mana Pool holds ${amount(POOL)} mana.`, env, DIM), gap(6),
    ] : []),
    ...(r.blocks?.length ? [heading('Built of', env), gap(2), ...blockRows(r.blocks, env)] : []),
  ]);
  return { block, shown: [out, into, under, ...list, ...containers.flatMap((c) => [c.from, c.to])] };
}

function recipes(page: Page, list: Recipe[], env: PageEnv): Block[] {
  if (!list.length) return [text(page.removed ? REMOVED : 'The book\'s data has no recipe for this page.', env, DIM, true)];
  const parts = list.map((r) => part(page.t, r, env));
  return [takeTurns(page, parts.map((p) => p.block), env, itemsOf(parts.flatMap((p) => p.shown)))];
}

function structure({ size, blocks }: Page, env: PageEnv): Block[] {
  const [w, h, d] = size ?? [];
  return [
    ...(d ? [text(`${w} x ${d} blocks, ${h} high`, env, BRIGHT, true), gap(6)] : []),
    ...(blocks?.length ? [heading('Blocks', env), gap(2), ...blockRows(blocks, env), gap(6)] : []),
    text('The 3D view comes later.', env, DIM),
  ];
}

function creature({ entity, item }: Page, env: PageEnv): Block[] {
  const what = whatOf(item, env.body?.ores ?? {});
  return [
    ...(entity ? [text(entityName(entity), env, BRIGHT, true), gap(6)] : []),
    ...(what ? [heading('Sheds', env), gap(2), stackRow(what, env)] : []),
  ];
}

/** What a page has besides its text, by its kind. */
export function contents(page: Page, env: PageEnv): Block[] {
  if (page.t === 'image') return [text('The game\'s book has a picture here.', env, DIM, true)];
  if (page.t === 'entity' && !page.item) return creature(page, env);
  if (!page.removed) {
    if (!itemsReady) return [text('Loading the items...', env, DIM, true)];
    // They are asked for once a visit.
    if (!handlerList().length) return [text('NEI\'s items could not load.', env), button('Try again', env, () => location.reload())];
  }
  switch (page.t) {
    case 'multiblock': return structure(page, env);
    case 'entity': case 'shedding': return creature(page, env);
  }
  return recipes(page, page.recipes ?? [], env);
}
