// The Lexica Botania's pictures: this site's own, made here, none of them from the game's book. "#" is the main
// colour, "a" the second one. No browser.

import type { Picture } from '../book/pictures.ts';

/** A sprout between two leaves. */
const SPROUT: Picture = [
  '............',
  '.aaa....aaa.',
  '.aaaa..aaaa.',
  '..aaaaaaaa..',
  '...aaaaaa...',
  '.....##.....',
  '.....##.....',
  '.....##.....',
  '.....##.....',
  '...######...',
  '..########..',
  '............',
];
/** A drop. */
const DROP: Picture = [
  '.....##.....',
  '.....##.....',
  '....####....',
  '....####....',
  '...##aa##...',
  '..##aaaa##..',
  '..#aaaaaa#..',
  '..#aaaaaa#..',
  '..#aaaaaa#..',
  '..##aaaa##..',
  '...######...',
  '............',
];
/** The sun over the ground: what makes mana. */
const SUN: Picture = [
  '.....##.....',
  '..#..##..#..',
  '...#....#...',
  '....aaaa....',
  '...aaaaaa...',
  '##.aaaaaa.##',
  '...aaaaaa...',
  '..aaaaaaaa..',
  '............',
  '############',
  '.##########.',
  '............',
];
/** A bell on its stalk: what uses it. */
const BELL: Picture = [
  '....####....',
  '...#....#...',
  '..#......#..',
  '..#.....aaa.',
  '..#....aaaaa',
  '..#....aaaaa',
  '..#....aaaaa',
  '..#....a.a.a',
  '..#.........',
  '..#.........',
  '.####.......',
  '............',
];
/** A cog. */
const COG: Picture = [
  '....####....',
  '.##.####.##.',
  '.##########.',
  '..########..',
  '####aaaa####',
  '####a..a####',
  '####a..a####',
  '####aaaa####',
  '..########..',
  '.##########.',
  '.##.####.##.',
  '....####....',
];
/** A trowel. */
const TROWEL: Picture = [
  '.......####.',
  '......#####.',
  '.....######.',
  '....#######.',
  '....######..',
  '....#####...',
  '....####....',
  '...aa.......',
  '..aa........',
  '.aaa........',
  'aaa.........',
  'aa..........',
];
/** A ring with a stone. */
const RING: Picture = [
  '....aaaa....',
  '...aaaaaa...',
  '....aaaa....',
  '.....aa.....',
  '...######...',
  '..##....##..',
  '.##......##.',
  '.##......##.',
  '.##......##.',
  '..##....##..',
  '...######...',
  '............',
];
/** Steps down into the dark. */
const STAIRS: Picture = [
  '############',
  '#..........#',
  '#.aa.......#',
  '#.aa.......#',
  '#.aaaa.....#',
  '#.aaaa.....#',
  '#.aaaaaa...#',
  '#.aaaaaa...#',
  '#.aaaaaaaa.#',
  '#.aaaaaaaa.#',
  '############',
  '............',
];
/** A gate with a star in it. */
const GATE: Picture = [
  '....####....',
  '..########..',
  '.###....###.',
  '.##..aa..##.',
  '.##..aa..##.',
  '.##aaaaaa##.',
  '.##.aaaa.##.',
  '.##.aaaa.##.',
  '.##aa..aa##.',
  '.##......##.',
  '####....####',
  '............',
];
/** Blocks on each other. */
const BLOCKS: Picture = [
  '...aaaaaa...',
  '...a....a...',
  '...a....a...',
  '...a....a...',
  '...aaaaaa...',
  '............',
  '######.#####',
  '#....#.#...#',
  '#....#.#...#',
  '#....#.#...#',
  '######.#####',
  '............',
];
/** A basket. */
const BASKET: Picture = [
  '...######...',
  '..#......#..',
  '.#........#.',
  '.#........#.',
  '############',
  '#aa#aa#aa#a#',
  '.##########.',
  '.#aa#aa#aa#.',
  '.##########.',
  '..#aa#aa##..',
  '..########..',
  '............',
];
/** A signpost. */
export const SIGN: Picture = [
  '.....##.....',
  '.aaaaaaaa...',
  '.aaaaaaaaa..',
  '.aaaaaaaaaa.',
  '.aaaaaaaaa..',
  '.aaaaaaaa...',
  '.....##.....',
  '.....##.....',
  '.....##.....',
  '.....##.....',
  '...######...',
  '............',
];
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

/** Each category's picture and hue, by its key in the data. */
const CATEGORIES: Record<string, [Picture, number]> = {
  basics: [SPROUT, 120],
  mana: [DROP, 192],
  generationFlowers: [SUN, 46],
  functionalFlowers: [BELL, 320],
  devices: [COG, 28],
  tools: [TROWEL, 215],
  baubles: [RING, 262],
  ender: [STAIRS, 285],
  alfhomancy: [GATE, 92],
  'botanichorizons.lexicon.category.multiblock': [BLOCKS, 172],
  misc: [BASKET, 8],
};
const known = (key: string) => (Object.hasOwn(CATEGORIES, key) ? CATEGORIES[key] : null);
export const categoryPicture = (key: string): Picture => known(key)?.[0] ?? LEAF;
export const HUE = 140;
export const categoryHue = (key: string | null) => (key === null ? HUE : (known(key)?.[1] ?? HUE));
export const drawnCategories = () => Object.keys(CATEGORIES);

/** The small marks beside a name: a star for elven knowledge, a crown for a relic. */
export const MARKS = {
  elven: ['...#...', '...#...', '.#####.', '..###..', '..###..', '.##.##.', '.......'],
  relic: ['.......', '#..#..#', '#..#..#', '##.#.##', '#######', '#######', '.......'],
} as const satisfies Record<string, Picture>;

/** What sits in the frame's corners, the top left one; the others are turned. */
export const CORNER: Picture = ['aaaa..', 'aaaaa.', 'aa#aaa', 'aaa#aa', '.aaa#a', '..aaa#'];
