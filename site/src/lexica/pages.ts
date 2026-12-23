// An entry's pages: which ones show, by which number, and their texts. No browser.

import type { Ores, Stack } from '../book/stacks.ts';
import { onlyInGame } from '../book/words.ts';
import type { Entry } from './model.ts';

/** One of a page's recipes: what the book itself has, as NEI doesn't know the mana. */
export interface Recipe {
  out?: Stack;
  in?: (Stack | null)[];
  /** A grid's columns and rows; none for a recipe without an order. */
  size?: number[];
  mana?: number;
  /** The catalyst under the pool, by its name in the index's stations. */
  with?: string;
  /** What the plate for terrasteel stands on. */
  blocks?: Stack[];
  /** A brew's name, and what it can be put in. */
  name?: string;
  containers?: { in: Stack; out: Stack; mana: number }[];
  /** The pack has taken it out of the game, though the book still shows it. */
  removed?: 1;
}
/** A page as the build writes it. */
export interface Page {
  t: string;
  /** A text page's, or what stands under a recipe or picture. Only there when the data has the book's texts. */
  text?: string;
  /** A picture's file. */
  pic?: string;
  /** What a brew has over it. */
  top?: string;
  /** The pack has taken the page's recipe out. */
  removed?: 1;
  recipes?: Recipe[];
  /** A creature, and what it sheds. */
  entity?: string;
  item?: Stack;
  /** A structure's width, height and depth, and its blocks. */
  size?: number[];
  blocks?: Stack[];
}
export interface Body {
  pages: Page[];
  /** The items of the ore names its stacks use. */
  ores?: Ores;
}

/** Pages that are only a text in the game: without it they don't show. */
const TEXTS = new Set(['text', 'lore', 'tutorial', 'guide']);
/** The other kinds, by name. */
export const KINDS: Record<string, string> = {
  petal: 'Petal Crafting',
  rune: 'Runic Crafting',
  mana: 'Mana Infusion',
  elven: 'Elven Trade',
  brew: 'Brewing',
  crafting: 'Crafting',
  extreme: 'Extreme Crafting',
  terrasteel: 'Terrestrial Agglomeration',
  image: 'Picture',
  entity: 'Creature',
  shedding: 'Shedding',
  multiblock: 'Multiblock',
};

/** A side of the book: a page by the game's number, counted from 1, or 0 for our first page. */
export interface Leaf {
  number: number;
  page: Page | null;
}
const OPENING: Leaf = { number: 0, page: null };

const told = (p: Page | null) => typeof p?.text === 'string' && p.text !== '';
/** Our first page and those with something to show; only the first until the pages have loaded. */
export const leavesOf = (body: Body | null): Leaf[] => [
  OPENING, ...(body?.pages ?? []).flatMap((page, i) => (page && (told(page) || Object.hasOwn(KINDS, page.t)) ? [{ number: i + 1, page }] : [])),
];

/** The leaf a page number opens: the first when that page doesn't show. */
export const leafAt = (leaves: Leaf[], number: number) => Math.max(0, leaves.findIndex((l) => l.number === number));

/** What the first page says of the texts that aren't in the data. */
export const missingText = (body: Body) => onlyInGame(body.pages.filter((p) => p && TEXTS.has(p.t) && !told(p)).length);

/** A text of the book with the codes this site draws. As in the game a break leaves a line empty and ends the codes before it, and none at the end counts. */
const coded = (s: string, as: (code: string) => string) => s.replace(/(<br\s*\/?>\s*)+$/i, '').replace(/ *<br\s*\/?>/gi, '§r\n\n').replace(/[&§]([0-9a-fk-or])/gi, (_, c: string) => `§${as(c)}`);
/** For paper, which its colours are made for. */
export const paperText = (s: string) => coded(s, (c) => c);
/** The game's dark colours are for its paper; in a tooltip's dark box each has a lighter one, and black is just text. */
const LIGHTER: Record<string, string> = { 0: 'r', 1: 'b', 2: 'a', 3: 'b', 4: 'c', 5: 'd', 6: 'e', 8: '7' };
export const pageText = (s: string) => coded(s, (c) => LIGHTER[c] ?? c);

/** An entry's pages from the chunk that holds them. */
export function bodyFrom(chunk: unknown, e: Entry): Body {
  const { entries, ores } = (chunk ?? {}) as { entries?: Record<string, unknown>; ores?: Ores };
  const pages = entries && Object.hasOwn(entries, e.key) ? entries[e.key] : null;
  if (!Array.isArray(pages)) throw new Error(`The pages of ${e.key} are not where the index says.`);
  return { pages, ...(ores ? { ores } : {}) };
}
