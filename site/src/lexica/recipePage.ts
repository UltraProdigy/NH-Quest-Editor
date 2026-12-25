// What the pages behind the first have besides their text: recipes on the pictures the game's book has for them, or in
// layouts of this site's own where there is none, what structures are built of, and what creatures shed.

import type { Gfx } from '../gui/core.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { splitString } from '../gui/text.ts';
import { itemsReady } from '../itemKeys.ts';
import { handlerList } from '../nei/data.ts';
import { drawFitted, partOf } from '../book/art.ts';
import { button, column, gap, heading, saying, text, type Block, type Room } from '../book/leaf.ts';
import { trim } from '../book/parts.ts';
import { BIG, drawBox, faint, gridPlan, planBlock, ringPlan, sizeOn, takeTurns, withResult, type Cell, type Plan } from '../book/recipe.ts';
import { drawSpin } from '../book/spin.ts';
import { pointer } from '../gui/core.ts';
import { blockName, openStructure, structureAmong } from '../neiStructures.ts';
import { SLOT } from '../book/ring.ts';
import { drawWhat, hitOf, itemsOf, namesOf, stackRow, titleOf, whatOf, type Stack, type What } from '../book/stacks.ts';
import { entityName } from '../screens/taskPanels.ts';
import { INK, own, picture, WARN } from './art.ts';
import type { PageEnv } from './page.ts';
import type { Page, Recipe } from './pages.ts';
import { shedding, stageOf, STRUCTURE, type Stage } from './stages.ts';

/** What a full Mana Pool holds: TilePool.MAX_MANA in Botania 1.14.5-GTNH. */
const POOL = 1_000_000;
const REMOVED = 'Removed by the pack', NONE = 'No recipe here';

const amount = (n: number) => n.toLocaleString('en-US');
/** A cost as a part of a full pool, in percent. */
export function partOfPool(mana: number): string {
  const all = (mana / POOL) * 100, short = Number(all.toPrecision(4));
  return `${Math.abs(all - short) < 1e-9 ? '' : 'about '}${short}%`;
}

// ---------------------------------------------------------------- layouts

/** Stacks on the game's picture for them, with words on it where it has none of them. */
function onPicture({ cut: [x0, y0, x1, y1], most = 1, cells }: Stage, img: HTMLImageElement, words = '', wordsY = 0): Plan {
  const w = x1 - x0, h = y1 - y0, f = img.naturalWidth / 256;
  const lines = words ? splitString(words, w - 12, true) : [];
  return {
    w, h, picture: most, cells: cells.map((c) => ({ ...c, x: c.x - x0, y: c.y - y0 })),
    under(gfx) {
      gfx.image(img, x0 * f, y0 * f, w * f, h * f, 0, 0, w, h);
      lines.forEach((l, i) => drawString(gfx, l, Math.floor((w - stringWidth(l)) / 2), wordsY - y0 - lines.length * 5 + i * 10, INK.text));
    },
  };
}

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

/** A recipe with its result. */
function planOf(t: string, r: Recipe, list: (What | null)[], out: What | null, into: What | null, under: What | null, env: PageEnv): Plan {
  const stage = stageOf(t, { list, size: r.size, out, into, under }), img = stage && own(env.book, stage.name);
  if (img) return onPicture(stage, img);
  const plan = t === 'crafting' || t === 'extreme' ? (r.size ? gridPlan(list.slice(0, r.size[0] * r.size[1]), Math.max(1, r.size[0])) : gridPlan(list))
    : t === 'mana' || t === 'elven' ? throughPlan(list, into, under, env) : t === 'brew' ? rowPlan(list, into, env) : ringPlan(into, list, env);
  return withResult(plan, out, env.width);
}

// ---------------------------------------------------------------- parts

/** An item's name after a few words, in the page's middle; a click does what the item does. */
function named(words: string, w: What, env: Room): Block {
  const name = trim(namesOf(w, 1e4, 1, INK.words).now(-1)[0] ?? '', env.width - stringWidth(words) - 4);
  const x = Math.floor((env.width - stringWidth(words) - 4 - stringWidth(name)) / 2), at = x + stringWidth(words) + 4;
  const on = (mx: number, my: number) => mx >= at && mx < at + stringWidth(name) && my >= 0 && my < 12;
  return {
    h: 12,
    draw(gfx, mx, my) {
      drawString(gfx, words, x, 1, INK.dim);
      drawString(gfx, name, at, 1, INK.link);
      if (on(mx, my)) gfx.fill(at, 10, stringWidth(name), 1, INK.link);
    },
    at: (mx, my) => (on(mx, my) ? hitOf(w) : null),
  };
}

const BAR = 100, MANA = 0xbf0000ff;
/** A cost in mana; the bar is a full pool. */
function manaCost(mana: number, env: PageEnv): Block[] {
  const x = Math.floor((env.width - BAR - 2) / 2), img = own(env.book, 'manaHud');
  const full = Math.max(1, Math.floor(BAR * Math.min(1, mana / POOL)));
  const cost = column([
    text(`${amount(mana)} mana`, env, INK.text, true),
    {
      h: 8,
      draw(gfx) {
        if (img) {
          gfx.image(img, 0, 0, BAR + 2, 5, x, 0, BAR + 2, 5);
          gfx.image(img, 0, 5, BAR, 3, x + 1, 1, BAR, 3);
          gfx.image(img, 0, 5, full, 3, x + 1, 1, full, 3, MANA);
        } else {
          gfx.fill(x, 0, BAR + 2, 5, INK.dim);
          gfx.fill(x + 1, 1, BAR, 3, 0xffd8d2c0);
          gfx.fill(x + 1, 1, full, 3, MANA);
        }
      },
    },
  ]);
  return [saying(cost, `${partOfPool(mana)} of a full Mana Pool`, `§7It holds ${amount(POOL)}`), gap(6)];
}

const NAME_X = 60;
/** What a brew is put in, what that makes, and the mana for it. */
function containerRow(from: What, to: What, mana: number, env: Room): Block {
  const names = namesOf(to, env.width - NAME_X, 2, INK.words), h = Math.max(24, names.rows * 10 + 14), top = Math.floor((h - SLOT) / 2);
  const over = (x: number, mx: number, my: number) => mx >= x && mx < x + SLOT && my >= top && my < top + SLOT;
  const slot = (gfx: Gfx, w: What, x: number, lit: boolean) => {
    drawBox(gfx, x, top, SLOT, env.accent, INK);
    drawWhat(gfx, w, x + 1, top + 1, lit, true, INK);
  };
  return {
    h,
    draw(gfx, mx, my) {
      slot(gfx, from, 0, over(0, mx, my));
      drawSmallArrow(gfx, 22, top + SLOT / 2);
      slot(gfx, to, 36, mx >= 36 && over(36, mx, my));
      const l = names.now(itemsOf([to])[0] ?? -1), y = Math.floor((h - l.length * 10 - 10) / 2) + 1;
      l.forEach((s, i) => drawString(gfx, s, NAME_X, y + i * 10, INK.text));
      drawString(gfx, `${amount(mana)} mana`, NAME_X, y + l.length * 10, INK.dim);
    },
    at: (mx, my) => (my < 0 || my >= h || mx < 0 || mx >= env.width ? null : over(0, mx, my) ? hitOf(from) : mx >= 36 ? hitOf(to) : null),
  };
}
function drawSmallArrow(gfx: Gfx, x: number, y: number) {
  gfx.fill(x, y - 1, 6, 2, INK.arrow);
  for (let i = 0; i < 4; i++) gfx.fill(x + 6 + i, y - 4 + i, 1, 8 - i * 2, INK.arrow);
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
  const plan = planOf(t, r, r.size ? list : list.filter(Boolean), out, into, under, env);
  const block = column([
    ...(r.removed ? [text(REMOVED, env, WARN, true), gap(6)] : []),
    r.name ? text(r.name, env, INK.text, true) : out ? titleOf(out, env) : text('Unknown result', env, INK.dim, true),
    gap(r.name ? 6 : 2), planBlock(plan, env), gap(6),
    ...(grid && !r.size ? [text('Shapeless', env, INK.dim, true), gap(4)] : []),
    ...(into ? [named('Made at', into, env)] : []), ...(under ? [named('over', under, env)] : []), ...(into ? [gap(4)] : []),
    ...(r.mana && !containers.length ? manaCost(r.mana, env) : []),
    ...(containers.length ? [
      heading('Put in', env), gap(2), ...containers.flatMap((c) => (c.from && c.to ? [containerRow(c.from, c.to, c.mana, env)] : [])),
      gap(6),
    ] : []),
    ...(r.blocks?.length ? [heading('Built of', env), gap(2), ...blockRows(r.blocks, env)] : []),
  ]);
  return { block, shown: [out, into, under, ...list, ...containers.flatMap((c) => [c.from, c.to])] };
}

function recipes(page: Page, list: Recipe[], env: PageEnv): Block[] {
  if (!list.length) return [text(page.removed ? REMOVED : NONE, env, INK.dim, true)];
  const parts = list.map((r) => part(page.t, r, env));
  return [takeTurns(page, parts.map((p) => p.block), env, itemsOf(parts.flatMap((p) => p.shown)))];
}

/** The structure turning in the game's frame, its size under it; a click opens its multiblock tab in NEI. */
function turning(page: Page, img: HTMLImageElement, says: string, env: PageEnv): Block {
  const keys = Object.keys(page.parts ?? {}), [x0, y0, x1, y1] = STRUCTURE.cut, IN = 5;
  const box = { x: IN, y: IN, w: x1 - x0 - IN * 2, h: y1 - y0 - IN * 2 - (says ? 10 : 0) };
  const plan = onPicture(STRUCTURE, img);
  const base = plan.under!;
  plan.under = (gfx) => {
    base(gfx);
    const entry = structureAmong(keys);
    const shown = !!entry && drawSpin(gfx, { key: page, entry, parts: page.parts, ...box });
    const y = shown ? box.y + box.h : Math.floor((y1 - y0) / 2) - 5;
    if (says) drawString(gfx, says, Math.floor((x1 - x0 - stringWidth(says)) / 2), y, INK.text);
  };
  const block = planBlock(plan, env), k = sizeOn(plan.w, env, plan.picture, true), left = Math.floor((env.width - plan.w * k) / 2);
  return {
    ...block,
    at(mx, my) {
      const entry = structureAmong(keys), px = (mx - left) / k, py = my / k;
      if (!entry || px < box.x || py < box.y || px >= box.x + box.w || py >= box.y + box.h) return block.at?.(mx, my) ?? null;
      return { press: () => openStructure(entry), tip: [blockName(entry.item), `§8${pointer.touch ? 'Tap' : 'Click'}: Multiblock Structure in NEI`] };
    },
  };
}

function structure(page: Page, env: PageEnv): Block[] {
  const { size, blocks } = page, [w, h, d] = size ?? [], img = own(env.book, STRUCTURE.name), says = d ? `${w} x ${d} blocks, ${h} high` : '';
  return [
    ...(img ? [page.parts ? turning(page, img, says, env) : planBlock(onPicture(STRUCTURE, img, says, 75), env), gap(6)] : says ? [text(says, env, INK.text, true), gap(6)] : []),
    ...(blocks?.length ? [heading('Blocks', env), gap(2), ...blockRows(blocks, env)] : []),
  ];
}

function creature({ entity, item }: Page, env: PageEnv): Block[] {
  const what = whatOf(item, env.body?.ores ?? {}), stage = shedding(what), img = what && own(env.book, stage.name), name = entity ? entityName(entity) : '';
  return [
    ...(img ? [planBlock(onPicture(stage, img, name, 60), env), gap(6)] : name ? [text(name, env, INK.text, true), gap(6)] : []),
    ...(what ? [heading('Sheds', env), gap(2), stackRow(what, env)] : []),
  ];
}

/** A page's picture, cut to what there is of it, as wide as the page or as high as it shows. */
export function pictureOf(page: Page, env: PageEnv): Block | null {
  const img = page.t === 'image' ? picture(page.pic) : null;
  if (!img) return null;
  // The game shows the 146 by 180 of 256 that its page has room for.
  const cut = partOf(img, Math.floor((img.naturalWidth * 146) / 256), Math.floor((img.naturalHeight * 180) / 256));
  const k = Math.min(env.width / cut[2], (env.height ?? Infinity) / cut[3]), w = cut[2] * k, h = cut[3] * k;
  return { h: Math.ceil(h), draw: (gfx) => drawFitted(gfx, img, cut, (env.width - w) / 2, 0, w, h) };
}

/** What a page has besides its text, by its kind. */
export function contents(page: Page, env: PageEnv): Block[] {
  if (page.t === 'image') return [pictureOf(page, env) ?? text(page.pic ? 'The picture of this page could not load.' : 'Picture only in the game\'s book', env, INK.dim, true)];
  if (page.t === 'entity' && !page.item) return creature(page, env);
  if (!page.removed) {
    if (!itemsReady) return [text('Loading the items...', env, INK.dim, true)];
    // They are asked for once a visit.
    if (!handlerList().length) return [text('NEI\'s items could not load.', env), button('Try again', env, () => location.reload())];
  }
  switch (page.t) {
    case 'multiblock': return structure(page, env);
    case 'entity': case 'shedding': return creature(page, env);
  }
  return recipes(page, page.recipes ?? [], env);
}
