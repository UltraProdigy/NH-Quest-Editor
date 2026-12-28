// A recipe in a page, as GuideNH's LytNeiRecipeBox frames it: the handler's icon and name, a button to NEI,
// and the recipe as NEI draws it.

import { type Gfx, type TipLine } from '../gui/core.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { word } from '../lib/gameWords.ts';
import { drawNeiItem, handlerList, itemKeyAt, itemName, itemTooltipLines, recipe, slotAmount, slotItem, slotItems, slotObj } from '../nei/data.ts';
import { Btn, guiButton, hotkeyLines, inside, LINESPACE } from '../nei/draw.ts';
import { drawRecipeWidget, formatChance, questTitle, recipeSlots, type PlacedSlot } from '../nei/handlers.ts';
import { bookmarkHotkeys } from '../nei/itemPanel.ts';
import { acceptsFollowing } from '../nei/recipeScreen.ts';
import type { NeiHandler } from '../nei/model.ts';
import type { Op } from './layout.ts';

export type RecipeOp = Op & { kind: 'recipe' };
/** What the mouse is over in the page; in a recipe, one of its stacks or its button. */
export type Over = Op & { stack?: { ps: PlacedSlot; item: number; h: NeiHandler }; toNei?: boolean };

const BORDER = 4;
const TITLE = 13;
const MARGIN = 2;
const BUTTON = 12;

const widthOf = (h: NeiHandler) => Math.max(166, h.width ?? 166);
/** GregTech's backgrounds start 11 above the recipe. */
const above = (h: NeiHandler) => h.yShift + (h.kind === 'gt' ? Math.max(0, 11 - h.yShift) : 0);
const X = BORDER + MARGIN;
const topOf = (h: NeiHandler) => BORDER + TITLE + MARGIN + above(h);

export const sizeOf = (h: NeiHandler, height: number) => ({ w: widthOf(h) + X * 2, h: topOf(h) + Math.max(h.height, height) + MARGIN + BORDER });

const button = (o: RecipeOp) => ({ x: o.w / o.scale - BORDER - BUTTON, y: BORDER, w: BUTTON, h: BUTTON });

function fit(s: string, w: number) {
  if (stringWidth(s) <= w) return s;
  while (s && stringWidth(s + '...') > w) s = s.slice(0, -1);
  return s + '...';
}

/** Draws the box; mx, my are where the page's things are placed. */
export function drawRecipeBox(gfx: Gfx, o: RecipeOp, mx: number, my: number) {
  const h = handlerList()[o.of.handler];
  const rec = h && recipe(o.of.handler, o.of.recipe);
  if (!h) return;
  const lx = (mx - o.x) / o.scale, ly = (my - o.y) / o.scale;
  const w = o.w / o.scale, hh = o.h / o.scale;
  const base = gfx.base;
  gfx.push();
  gfx.translate(o.x, o.y);
  gfx.scale(o.scale);
  // Items keep the inventory's light at any zoom.
  gfx.base = gfx.s;
  gfx.fill(1, 0, w - 2, hh, 0xff000000);
  gfx.fill(0, 1, w, hh - 2, 0xff000000);
  gfx.fill(1, 1, w - 2, hh - 2, 0xff555555);
  gfx.fill(1, 1, w - 3, hh - 3, 0xffffffff);
  gfx.fill(3, 3, w - 6, hh - 6, 0xffc6c6c6);
  let tx = X;
  const icon = slotItem(h.icon, gfx.now);
  if (icon >= 0) {
    gfx.push();
    gfx.translate(tx, BORDER + 2);
    gfx.scale(0.5);
    drawNeiItem(gfx, icon, 0, 0);
    gfx.pop();
    tx += 11;
  }
  const b = button(o);
  drawString(gfx, fit(h.name.trim(), b.x - tx - 2), tx, BORDER + 3, 0xff000000);
  guiButton(gfx, b, '>', inside(b, lx, ly) ? Btn.HOVER : Btn.NORMAL);
  if (rec) drawRecipeWidget(gfx, h, rec, X, topOf(h), gfx.now, lx, ly);
  gfx.pop();
  gfx.base = base;
}

/** What is at x, y of the page in a recipe's box. */
export function inRecipe(o: RecipeOp, mx: number, my: number): Over | null {
  const h = handlerList()[o.of.handler];
  const rec = h && recipe(o.of.handler, o.of.recipe);
  if (!rec) return null;
  const lx = (mx - o.x) / o.scale, ly = (my - o.y) / o.scale;
  if (inside(button(o), lx, ly)) return { ...o, toNei: true, tip: ['Show this recipe in NEI'] };
  if (ly < BORDER + TITLE) return { ...o, tip: [(h.tab ?? h.name).trim()] };
  const x = lx - X, y = ly - topOf(h);
  for (const ps of recipeSlots(h, rec, performance.now())) {
    if (!inside({ x: ps.x, y: ps.y, w: ps.w ?? 16, h: ps.h ?? 16 }, x, y)) continue;
    const item = slotItem(ps.slot, performance.now());
    if (item >= 0) return { ...o, item: itemKeyAt(item), tip: [itemName(item)], stack: { ps, item, h } };
  }
  if (rec.q && inside(questTitle(rec).rect, x, y)) return { ...o, link: { quest: rec.q }, tip: [rec.qn ?? ''] };
  for (const [ax, ay, aw, ah, tip] of rec.tp ?? []) if (x >= ax && x <= ax + aw && y >= ay && y <= ay + ah) return { ...o, tip };
  return null;
}

export const cycles = (ps: PlacedSlot) => new Set(slotItems(ps.slot)).size > 1;

/** A stack's tooltip, as in NEI's recipe window; `hint` goes under the name. */
export function stackTip({ ps, item, h }: NonNullable<Over['stack']>, hint: string[]): (string | TipLine)[] {
  if (ps.hidden && ps.name) return [ps.name, ...(ps.tip ?? [])];
  const lines: (string | TipLine)[] = itemTooltipLines(item);
  if (ps.name) lines[0] = ps.name;
  if (h.badges ?? h.kind === 'gt') {
    const o = slotObj(ps.slot);
    if (ps.fluid || itemKeyAt(item).startsWith('fluid:')) lines.splice(1, 0, `§7${slotAmount(ps.slot).toLocaleString('en-US')} L`);
    if (o.nc) lines.push(`§7${word('nei.recipe.badge.nc.tooltip')}`);
    else if (o.c !== undefined) lines.push(`§7${word(ps.input ? 'nei.recipe.badge.chance.consume' : 'nei.recipe.badge.chance.output', formatChance(o.c))}`);
  }
  if (ps.tip) lines.push(...ps.tip);
  if (cycles(ps)) lines.push(acceptsFollowing(slotItems(ps.slot), item));
  lines.splice(1, 0, ...hint, ...hotkeyLines(cycles(ps), bookmarkHotkeys()));
  lines[0] += LINESPACE;
  return lines;
}
