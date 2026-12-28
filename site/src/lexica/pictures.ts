// The Lexica Botania's own drawings of this site, for what has no picture in the book's data. "#" is the main colour,
// "a" the second one. No browser.

import type { Picture } from '../book/pictures.ts';

/** A leaf: for categories without a picture and entries without an item. */
export const LEAF: Picture = [
  '........aaa.',
  '......aaaaa.',
  '....aaaaa#a.',
  '...aaaaa#aa.',
  '..aaaaa#aaa.',
  '..aaaa#aaa..',
  '..aaa#aaaa..',
  '..aa#aaaa...',
  '..a#aaaa....',
  '..#aaa......',
  '.#..........',
  '#...........',
];

/** Each category's hue, that of its icon, by its key in the data. */
const HUES: Record<string, number> = {
  basics: 135,
  mana: 164,
  generationFlowers: 66,
  functionalFlowers: 314,
  devices: 12,
  tools: 282,
  baubles: 0,
  ender: 262,
  alfhomancy: 108,
  'botanichorizons.lexicon.category.multiblock': 190,
  misc: 223,
};
/** The front's, and that of a category that isn't known. */
export const HUE = 22;
export const categoryHue = (key: string | null) => (key !== null && Object.hasOwn(HUES, key) ? HUES[key] : HUE);
export const knownCategories = () => Object.keys(HUES);

/** The small marks beside a name: a star for elven knowledge, a crown for a relic. */
export const MARKS = {
  elven: ['...#...', '...#...', '.#####.', '..###..', '..###..', '.##.##.', '.......'],
  relic: ['.......', '#..#..#', '#..#..#', '##.#.##', '#######', '#######', '.......'],
} as const satisfies Record<string, Picture>;
