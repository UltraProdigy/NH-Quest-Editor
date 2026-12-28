// An entry's pages: which ones show, and turning them. No browser.

import type { Ores, Stack } from '../book/stacks.ts';
import type { Book, Entry } from './model.ts';

export interface RawRecipe {
  out?: Stack;
  /** Grids: columns and rows; none = shapeless. */
  size?: number[];
  /** A grid's stacks, or the one in the middle. */
  in?: Stack | (Stack | null)[];
  catalyst?: Stack;
  components?: (Stack | null)[];
  aspects?: Record<string, number>;
  instability?: number;
  /** The research it needs, when that isn't the entry. */
  research?: string;
  /** Not among the recipes the game has registered. */
  unregistered?: 1;
  /** Enchantments. */
  name?: string;
  maxLevel?: number;
  xp?: number;
}
/** NEI's tab and the recipe's number in it, whether the game hasn't registered it, and the recipe's sum (sum.ts). */
export type NeiPlace = [handler: string, recipe: number, unregistered: 0 | 1, sum: string];
/** Where NEI has it, or the recipe itself when NEI doesn't. */
export type PageRecipe = NeiPlace | RawRecipe;
export interface Page {
  /** text, arcane, crucible, infusion, crafting, smelting, enchant or compound. */
  t: string;
  /** A text page's, with the game's codes; without it `out` says whose it is (a mod's id, or "unknown"). */
  text?: string;
  out?: string;
  /** Our own summary of a text that can't be shown. */
  sum?: string;
  /** The research after which the game shows it. */
  needs?: string;
  recipes?: PageRecipe[];
  /** Compound pages: width, height, depth. */
  size?: number[];
  blocks?: (Stack | null)[];
  aspects?: Record<string, number>;
}
export interface Body {
  /** Our own description. */
  words?: string;
  pages: Page[];
  /** The items of the ore names its stacks use. */
  ores?: Ores;
}

/** The kinds that show besides texts, by name. */
export const KINDS: Record<string, string> = {
  arcane: 'Arcane Crafting',
  crucible: 'Crucible',
  infusion: 'Infusion',
  crafting: 'Crafting',
  smelting: 'Smelting',
  enchant: 'Infusion Enchanting',
  compound: 'Multiblock',
};

/** One side of the open book: a page by the game's number, counted from 1, or 0 for our opening page. */
export interface Leaf {
  number: number;
  page: Page | null;
}
const OPENING: Leaf = { number: 0, page: null };

const unregistered = (r: PageRecipe) => !!(Array.isArray(r) ? r[2] : r.unregistered);
/** A page's recipes that the game has registered. */
export const recipesOf = (page: Page): PageRecipe[] => (page.recipes ?? []).filter((r) => !unregistered(r));

/** Whether a page shows: texts that are there or summed up, and recipe pages with a recipe the game has. */
function shows(page: Page | null | undefined): page is Page {
  if (page?.t === 'text') return !!(page.text || page.sum);
  if (!page || !Object.hasOwn(KINDS, page.t)) return false;
  return !page.recipes || recipesOf(page).length > 0;
}

/** The opening page and those with something to show; only the opening page until the pages have loaded. */
export function leavesOf(body: Body | null): Leaf[] {
  return [OPENING, ...(body?.pages ?? []).flatMap((page, i) => (shows(page) ? [{ number: i + 1, page }] : []))];
}

/** The leaf a page number opens: the opening page when that page doesn't show. */
export const leafAt = (leaves: Leaf[], number: number) => Math.max(0, leaves.findIndex((l) => l.number === number));

/** The first of the leaves open together with leaf `i`. */
export const openAt = (i: number, wide: boolean) => (wide ? i - (i % 2) : i);

/** The leaf after turning `d` times; null when there is none that way. */
export function turned(count: number, i: number, d: number, wide: boolean): number | null {
  const to = openAt(i, wide) + d * (wide ? 2 : 1);
  return to >= 0 && to < count ? to : null;
}

/** A piece of a text: a paragraph with the codes this site draws, or a line across the page. */
export type Piece = { text: string } | { line: true };

/** A text of the book: its breaks part paragraphs, codes go on over them, and pictures only leave a break. */
export function piecesOf(s: string): Piece[] {
  const out: Piece[] = [];
  let codes = '';
  for (const part of s.replace(/<IMG>.*?<\/IMG>/gis, '<BR>').split(/(<(?:BR|LINE|DIV)\s*\/?>|\n)/i)) {
    if (/^<(LINE|DIV)/i.test(part)) out.push({ line: true });
    else if (part !== '\n' && !/^<BR/i.test(part)) {
      const text = part.replace(/§[0-9a-fk-or]/gi, (c) => c.toLowerCase());
      if (text.replace(/§./g, '').trim()) out.push({ text: codes + text.trim() });
      // A colour ends the styles before it.
      for (const [code, c] of text.matchAll(/§(.)/g)) codes = c === 'r' ? '' : /[0-9a-f]/.test(c) ? code : codes + code;
    }
  }
  return out;
}

/** The entries that need this one. */
export function childrenOf(book: Book, e: Entry): Entry[] {
  const at = book.entries.indexOf(e);
  return book.entries.filter((c): c is Entry => !!c && c !== e && c.parents.includes(at));
}
export const entriesAt = (book: Book, places: number[]) => places.map((p) => book.entries[p]).filter((p): p is Entry => !!p);

/** An entry's pages from the chunk that holds them; a copy's are the original's. */
export function bodyFrom(chunk: unknown, e: Entry): Body {
  const { research: all, ores } = (chunk ?? {}) as { research?: Record<string, Partial<Body>>; ores?: Ores };
  const key = e.from ?? e.key;
  const body = all && Object.hasOwn(all, key) ? all[key] : null;
  if (!body) throw new Error(`The pages of ${key} are not where the index says.`);
  return { words: typeof body.words === 'string' ? body.words : undefined, pages: Array.isArray(body.pages) ? body.pages : [], ...(ores ? { ores } : {}) };
}
