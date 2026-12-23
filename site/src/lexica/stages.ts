// The pictures the game's book has behind its recipes, and where on them the game puts the stacks. Coordinates are the
// game's, from its page's corner; one of them is a 256th of a picture's width. No browser.

import type { Cell } from '../book/recipe.ts';
import type { What } from '../book/stacks.ts';

export interface Stage {
  /** The picture's name in the index. */
  name: string;
  /** What shows of it: from the left and the top to the right and the bottom. */
  cut: [number, number, number, number];
  /** How many times its size it may get. */
  most?: number;
  cells: Cell[];
}
/** What a recipe shows. */
export interface Parts {
  list: (What | null)[];
  /** A grid's columns and rows. */
  size?: number[];
  out: What | null;
  /** The block it is made in, and the one under that. */
  into: What | null;
  under: What | null;
}

const slot = (x: number, y: number, what: What | null, size?: number): Cell => ({ x, y, what, kind: 'slot', ...(size ? { size } : {}) });
const middle = (x: number, y: number, what: What | null, size?: number): Cell => ({ ...slot(x, y, what, size), kind: 'middle' });
const result = (x: number, y: number, what: What | null): Cell => ({ ...slot(x, y, what), kind: 'result' });

/** Where stacks in a grid go; null when it has no room for them. */
function grid({ list, size: [cols, rows] = [3, Math.ceil(list.length / 3)] }: Parts, most: number, at: (x: number, y: number) => Cell): Cell[] | null {
  if (cols > most || rows > most) return null;
  return list.slice(0, cols * rows).flatMap((what, i) => (what ? [{ ...at(i % cols, Math.floor(i / cols)), what }] : []));
}

/** The picture for a recipe of a kind and its stacks on it; null for a kind without one, or more stacks than it has room for. */
export function stageOf(kind: string, p: Parts): Stage | null {
  const { list, out, into, under } = p;
  switch (kind) {
    case 'crafting': {
      const cells = grid(p, 3, (x, y) => slot(44 + 29 * x, 61 + 29 * y, null));
      return cells && { name: 'craftingOverlay', cut: [28, 8, 118, 136], cells: [...cells, result(73, 25, out)] };
    }
    case 'extreme': {
      const cells = p.size && grid(p, 9, (x, y) => slot(21 + 13 * x, 39 + 13 * y, null, 12));
      return cells ? { name: 'lexiconCraftingOverlay', cut: [13, 9, 133, 151], most: 1.5, cells: [...cells, result(73, 20, out)] } : null;
    }
    case 'petal': case 'rune':
      return list.length > 12 ? null : {
        name: 'petalOverlay', cut: [32, 11, 128, 102],
        cells: [
          middle(73, 61, into), result(112, 25, out), ...list.map((what, i) => {
            const turn = (i / list.length) * Math.PI * 2;
            return slot(73 + Math.round(Math.sin(turn) * 32), 61 - Math.round(Math.cos(turn) * 32), what);
          }),
        ],
      };
    case 'mana':
      return list.length > 1 ? null : {
        name: 'manaInfusionOverlay', cut: [35, 38, 111, under ? 100 : 84],
        cells: [slot(44, 61, list[0] ?? null), middle(73, 61, into), result(102, 61, out), ...(under ? [slot(44, 90, under)] : [])],
      };
    case 'elven':
      return list.length > 3 ? null : {
        name: 'elvenTradeOverlay', cut: [20, 13, 118, 95],
        cells: [...list.map((what, i) => slot(53 + 20 * i, 22, what)), middle(46, 60, into, 32), result(102, 61, out)],
      };
    case 'terrasteel':
      return list.length > 3 ? null : {
        name: 'terrasteelOverlay', cut: [44, 29, 102, 120],
        cells: [...list.map((what, i) => slot([73, 53, 92][i], i ? 94 : 88, what)), middle(73, 110, into), result(73, 38, out)],
      };
  }
  return null;
}

/** The box for a structure, and that for a creature with a small one under it for what it sheds. */
export const STRUCTURE: Stage = { name: 'multiblockOverlay', cut: [17, 30, 129, 120], cells: [] };
export const shedding = (item: What | null): Stage => ({ name: 'sheddingOverlay', cut: [28, 16, 118, 141], cells: [slot(73, 125, item)] });

const NEEDS: Record<string, string[]> = {
  crafting: ['craftingOverlay'], extreme: ['lexiconCraftingOverlay'], petal: ['petalOverlay'], rune: ['petalOverlay', 'manaHud'], mana: ['manaInfusionOverlay', 'manaHud'], elven: ['elvenTradeOverlay'],
  terrasteel: ['terrasteelOverlay', 'manaHud'], multiblock: ['multiblockOverlay'], shedding: ['sheddingOverlay'], entity: ['sheddingOverlay'], lore: ['paper'],
};
/** The names of the pictures that a kind of page shows. */
export const picturesOf = (kind: string): string[] => (Object.hasOwn(NEEDS, kind) ? NEEDS[kind] : []);
