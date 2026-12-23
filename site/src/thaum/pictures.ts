// The Thaumonomicon's pictures: this site's own, made here, none of them from the game's book. "#" is
// the main colour, "a" the second one. No browser.

import type { Entry } from './model.ts';

export type Picture = readonly string[];

const FLASK: Picture = [
  '...######...',
  '....#..#....',
  '....#..#....',
  '....#..#....',
  '...#....#...',
  '..#......#..',
  '..#aaaaaa#..',
  '.#aaaaaaaa#.',
  '.#aaa.aaaa#.',
  '.#aaaaa.aa#.',
  '..########..',
  '............',
];

/** Each tab's picture, and the hue of its background and frame. */
const TABS: Record<string, { hue: number; picture: Picture }> = {
  // A candle.
  BASICS: { hue: 244, picture: [
    '.....a......',
    '....aa......',
    '....aaa.....',
    '....aaa.....',
    '.....a......',
    '....###.....',
    '....###.....',
    '....###.....',
    '....###.....',
    '..#.###.#...',
    '..#######...',
    '...#####....',
  ] },
  // A spark.
  THAUMATURGY: { hue: 262, picture: [
    '.....#......',
    '.....#......',
    '....###.....',
    '....###.....',
    '..##aaa##...',
    '###aaaaa###.',
    '..##aaa##...',
    '....###.....',
    '....###.....',
    '.....#......',
    '.....#......',
    '............',
  ] },
  ALCHEMY: { hue: 140, picture: FLASK },
  // An anvil.
  ARTIFICE: { hue: 24, picture: [
    '............',
    '.##########.',
    '##########..',
    '..########..',
    '....####....',
    '.....##.....',
    '.....##.....',
    '....####....',
    '...######...',
    '..########..',
    '..aaaaaaaa..',
    '............',
  ] },
  // A clay face.
  GOLEMANCY: { hue: 14, picture: [
    '.....##.....',
    '..########..',
    '.##########.',
    '.##aa##aa##.',
    '.##aa##aa##.',
    '.##########.',
    '.##########.',
    '.###....###.',
    '.##########.',
    '..########..',
    '...##..##...',
    '............',
  ] },
  // An eclipse.
  ELDRITCH: { hue: 290, picture: [
    '.....a......',
    '..a.....a...',
    '....####....',
    '...#....#...',
    '..#..##..#..',
    'a.#.####.#.a',
    '..#.####.#..',
    '..#..##..#..',
    '...#....#...',
    '....####....',
    '..a.....a...',
    '.....a......',
  ] },
  // Mountains and a sun.
  ThaumicHorizons: { hue: 196, picture: [
    '............',
    '.......aaa..',
    '......aaaaa.',
    '......aaaaa.',
    '...#...aaa..',
    '..###.......',
    '.#####..#...',
    '.######.##..',
    '###########.',
    '############',
    '############',
    '............',
  ] },
  // A rocket.
  NEWHORIZONS: { hue: 216, picture: [
    '.....##.....',
    '....####....',
    '....####....',
    '....#aa#....',
    '....#aa#....',
    '....####....',
    '...######...',
    '..##.##.##..',
    '..#..##..#..',
    '.....aa.....',
    '....aaaa....',
    '.....aa.....',
  ] },
  // A chip.
  thaumicenergistics: { hue: 186, picture: [
    '..#..##..#..',
    '..#..##..#..',
    '############',
    '#..........#',
    '#.aaaaaaaa.#',
    '#.a......a.#',
    '#.a......a.#',
    '#.aaaaaaaa.#',
    '#..........#',
    '############',
    '..#..##..#..',
    '..#..##..#..',
  ] },
  // A funnel.
  AUTOMAGY: { hue: 340, picture: [
    '############',
    '#aaaaaaaaaa#',
    '.#aaaaaaaa#.',
    '..#aaaaaa#..',
    '...#aaaa#...',
    '....#aa#....',
    '....#aa#....',
    '....#..#....',
    '.....##.....',
    '.....aa.....',
    '............',
    '.....aa.....',
  ] },
  // A hammer.
  TT_CATEGORY: { hue: 34, picture: [
    '............',
    '..#######...',
    '.#########..',
    '.#########..',
    '..##aa##....',
    '....aa......',
    '....aa......',
    '....aa......',
    '....aa......',
    '....aa......',
    '....aa......',
    '............',
  ] },
  // A locked book.
  FORBIDDEN: { hue: 0, picture: [
    '.##########.',
    '.#........#.',
    '.#..####..#.',
    '.#..#..#..#.',
    '.#.######.#.',
    '.#.##aa##.#.',
    '.#.##aa##.#.',
    '.#.######.#.',
    '.#........#.',
    '.##########.',
    '.#aaaaaaaa#.',
    '.##########.',
  ] },
  // A bee.
  MAGICBEES: { hue: 48, picture: [
    '..aaa..aaa..',
    '.aaaa..aaaa.',
    '..aaa..aaa..',
    '....####....',
    '...######...',
    '............',
    '...######...',
    '...######...',
    '............',
    '....####....',
    '.....##.....',
    '............',
  ] },
  // A flower.
  botanichorizons: { hue: 112, picture: [
    '....###.....',
    '...#####....',
    '.##.###.##..',
    '####aaa####.',
    '####aaa####.',
    '.##.###.##..',
    '...#####....',
    '....###.....',
    '.....a......',
    '..a..a..a...',
    '...aaaaa....',
    '.....a......',
  ] },
  // A lightning bolt.
  EMT: { hue: 56, picture: [
    '......####..',
    '.....####...',
    '....####....',
    '...####.....',
    '..########..',
    '.....####...',
    '....####....',
    '....###.....',
    '...###......',
    '...##.......',
    '..##........',
    '..#.........',
  ] },
  // A jug with two handles.
  gadomancy: { hue: 168, picture: [
    '...######...',
    '....####....',
    '.##.####.##.',
    '#..######..#',
    '#.########.#',
    '.##########.',
    '..##aaaa##..',
    '..########..',
    '...######...',
    '....####....',
    '....####....',
    '...######...',
  ] },
  // A dagger.
  TM: { hue: 320, picture: [
    '....####....',
    '.....##.....',
    '.....##.....',
    '..########..',
    '.....##.....',
    '.....##.....',
    '.....##.....',
    '.....##.....',
    '.....##.....',
    '......#.....',
    '.....aa.....',
    '.....aa.....',
  ] },
  // A brick wall.
  THAUMICBASES: { hue: 80, picture: [
    '#####.######',
    '#####.######',
    '#####.######',
    '............',
    '##.######.##',
    '##.######.##',
    '##.######.##',
    '............',
    '#####.aaaaaa',
    '#####.aaaaaa',
    '#####.aaaaaa',
    '............',
  ] },
  // A compass.
  TX: { hue: 204, picture: [
    '....####....',
    '..##....##..',
    '.#....aa..#.',
    '.#...aaa..#.',
    '#...aaa....#',
    '#...aaa....#',
    '#...###....#',
    '#..###.....#',
    '.#.##.....#.',
    '.#........#.',
    '..##....##..',
    '....####....',
  ] },
  // A ring with a stone.
  RBRINGS: { hue: 236, picture: [
    '.....aa.....',
    '....aaaa....',
    '....aaaa....',
    '.....aa.....',
    '...######...',
    '..##....##..',
    '.##......##.',
    '.#........#.',
    '.#........#.',
    '.##......##.',
    '..##....##..',
    '...######...',
  ] },
  // A boot.
  THAUMICBOOTS: { hue: 28, picture: [
    '...#####....',
    '...#####....',
    '...#####....',
    '...#####....',
    '...#####....',
    '...######...',
    '...########.',
    '..##########',
    '..##########',
    '..aaaaaaaaaa',
    '..aa....aaaa',
    '............',
  ] },
  // A flag.
  THAUMICINSURGENCE: { hue: 352, picture: [
    '..##........',
    '..#aaaaaaa..',
    '..#aaaaaaaa.',
    '..#aaaaaaa..',
    '..#aaaaaa...',
    '..#aaaaaaa..',
    '..#aaaaaaaa.',
    '..#.........',
    '..#.........',
    '..#.........',
    '..#.........',
    '.###........',
  ] },
  // A cogwheel.
  THAUMIC_MACHINA_CAT: { hue: 210, picture: [
    '.....##.....',
    '..#.####.#..',
    '.##########.',
    '..########..',
    '..###aa###..',
    '####aaaa####',
    '####aaaa####',
    '..###aa###..',
    '..########..',
    '.##########.',
    '..#.####.#..',
    '.....##.....',
  ] },
  // A whirl.
  WT_Category: { hue: 304, picture: [
    '...######...',
    '..#......#..',
    '.#..####..#.',
    '#..#....#..#',
    '#.#..aa..#.#',
    '#.#.a..#.#.#',
    '#.#..###.#.#',
    '#..#....#..#',
    '.#..####..#.',
    '..#.......#.',
    '...#######..',
    '............',
  ] },
  // A cut gem.
  WITCHGADG: { hue: 176, picture: [
    '............',
    '..########..',
    '.#..#..#..#.',
    '############',
    '#.#.a..a.#.#',
    '.#.#aaaa#.#.',
    '..#.#aa#.#..',
    '...#.##.#...',
    '....#..#....',
    '.....##.....',
    '............',
    '............',
  ] },
  // A drop.
  BLOODMAGIC: { hue: 356, picture: [
    '.....##.....',
    '.....##.....',
    '....####....',
    '....####....',
    '...######...',
    '..########..',
    '..########..',
    '.###a######.',
    '.##aa######.',
    '.###aa#####.',
    '..########..',
    '...######...',
  ] },
  // A pointed hat.
  WITCHERY: { hue: 128, picture: [
    '......##....',
    '.....###....',
    '.....##.....',
    '....####....',
    '....####....',
    '...######...',
    '...######...',
    '..aaaaaaaa..',
    '..########..',
    '############',
    '.##########.',
    '............',
  ] },
};

/** A tab this list doesn't know: a plain diamond. */
const OTHER: Picture = [
  '............',
  '.....##.....',
  '....####....',
  '...##..##...',
  '..##....##..',
  '.##..aa..##.',
  '.##..aa..##.',
  '..##....##..',
  '...##..##...',
  '....####....',
  '.....##.....',
  '............',
];

/** A number from a name, the same every time. */
export function seedOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h ^= h >>> 15;
  return Math.imul(h, 2246822519) >>> 0;
}

export const tabPicture = (key: string): Picture => (Object.hasOwn(TABS, key) ? TABS[key].picture : OTHER);
export const tabHue = (key: string): number => (Object.hasOwn(TABS, key) ? TABS[key].hue : seedOf(key) % 360);
export const drawnTabs = Object.keys(TABS);

// ---------------------------------------------------------------- entries whose icon we don't have

export const GLYPHS = {
  // A star over an open book.
  enchantment: [
    '.....aa.....',
    '....aaaa....',
    '....aaaa....',
    '.....aa.....',
    '............',
    '####....####',
    '#####..#####',
    '#####..#####',
    '#####..#####',
    '#####..#####',
    '..###..###..',
    '....#..#....',
  ],
  // An arrow up.
  upgrade: [
    '.....##.....',
    '....####....',
    '...######...',
    '..########..',
    '.##########.',
    '....####....',
    '....####....',
    '....####....',
    '............',
    '....aaaa....',
    '............',
    '....aaaa....',
  ],
  // A mask.
  mask: [
    '.##########.',
    '############',
    '##..####..##',
    '##aa####aa##',
    '############',
    '#####..#####',
    '.####..####.',
    '.##########.',
    '.##.####.##.',
    '..##....##..',
    '...######...',
    '....####....',
  ],
  // A crack.
  rift: [
    '.......##...',
    '......##....',
    '.....##.....',
    '....###.....',
    '...##a##....',
    '....##a##...',
    '.....##a##..',
    '....##a##...',
    '...##a##....',
    '....###.....',
    '.....##.....',
    '......#.....',
  ],
  // A glow.
  aura: [
    '.....#......',
    '.#...#...#..',
    '..#.....#...',
    '....aaa.....',
    '...aaaaa....',
    '##.aaaaa.##.',
    '...aaaaa....',
    '....aaa.....',
    '..#.....#...',
    '.#...#...#..',
    '.....#......',
    '............',
  ],
  brew: FLASK,
  // A leaf.
  plant: [
    '........###.',
    '......#####.',
    '....######..',
    '...###a###..',
    '..###a####..',
    '..##a####...',
    '.##a####....',
    '.#a####.....',
    '.a####......',
    '.a..........',
    'a...........',
    'a...........',
  ],
  // A figure.
  body: [
    '....####....',
    '....####....',
    '....####....',
    '.....##.....',
    '..########..',
    '.#.##aa##.#.',
    '.#.##aa##.#.',
    '.#.######.#.',
    '....#..#....',
    '....#..#....',
    '....#..#....',
    '...##..##...',
  ],
  // A feather over a line of ink.
  quill: [
    '.........##.',
    '.......####.',
    '......####..',
    '.....####...',
    '....####....',
    '....###.....',
    '...###......',
    '...#........',
    '..#.........',
    '..#.........',
    '.a..........',
    '.aaaaaaaaaa.',
  ],
  // A written sheet.
  notes: [
    '.#########..',
    '##.......##.',
    '.#.aaaaa.#..',
    '.#.......#..',
    '.#.aaaaa.#..',
    '.#.......#..',
    '.#.aaa...#..',
    '.#.......#..',
    '.#.......#..',
    '##.......##.',
    '.#########..',
    '............',
  ],
} as const satisfies Record<string, Picture>;
export type Glyph = keyof typeof GLYPHS;

const KINDS: [Glyph, RegExp][] = [
  ['enchantment', /enchant/i],
  ['mask', /mask|faceplate/i],
  ['upgrade', /upgrade|augment|boost|familiar|inscription/i],
  ['rift', /warp|eldritch|void|outer|crimson|taint|nightmare|rift/i],
  ['aura', /node|aura|aspect|celestial|astronomy|\bvis\b|charge/i],
  ['brew', /alchem|furnace|brew|\bvat\b|process|metallurg|thaumatorium/i],
  ['plant', /flower|floral|lotus|mushroom|growing|terra|elven|elementium|manasteel|alf/i],
  ['body', /human|skin|heart|finger|clone|reincarnation|infusion|spider|armor/i],
];

/** A rod with an end piece on both sides. */
export const ROD: Picture = [
  '.........aa.',
  '........aaaa',
  '........aaaa',
  '.......##aa.',
  '......##....',
  '.....##.....',
  '....##......',
  '...##.......',
  '.aa#........',
  'aaaa........',
  'aaaa........',
  '.aa.........',
];

/** A fire, under what is smelted. */
export const FLAME: Picture = [
  '....#.....',
  '....##....',
  '..#.##....',
  '..#####.#.',
  '.########.',
  '.###a####.',
  '.##aaa###.',
  '.##aaaa##.',
  '..#aaaa#..',
  '...aaa#...',
];

/** Scribing tools: their exported icons have Duradisplay's count of the ink left drawn over them. */
const SCRIBING = /^(thaumcraft:iteminkwell|forbiddenmagic:(crystal|prime|blood)well|witchinggadgets:item\.wg_advancedscribingtools|emt:electricscribingtools)@/;
export const hasInkCount = (icon: string | undefined) => !!icon && SCRIBING.test(icon);

/** What an entry without an icon is about, by its key and name. */
export const glyphOf = (e: Pick<Entry, 'key' | 'plain' | 'icon'>): Glyph =>
  hasInkCount(e.icon) ? 'quill' : (KINDS.find(([, words]) => words.test(`${e.key} ${e.plain}`))?.[0] ?? 'notes');

/** The small marks on an entry, 5 pixels across. */
export const MARKS = {
  // A drawn curtain, a question mark, a cross.
  concealed: ['.....', '.....', '#.#.#', '.###.', '.....'],
  hidden: ['.###.', '...#.', '..#..', '.....', '..#..'],
  lost: ['#...#', '.#.#.', '..#..', '.#.#.', '#...#'],
  // Warp: a zigzag.
  warp: ['..##.', '.##..', '####.', '..##.', '.##..'],
} as const satisfies Record<string, Picture>;

// ---------------------------------------------------------------- backgrounds

/** A background tile's size. */
export const TILE = 64;

const wave = (v: number, turns: number) => Math.sin((v / TILE) * Math.PI * 2 * turns);
const mod = (a: number, n: number) => ((a % n) + n) % n;
/** Patterns that repeat every TILE pixels: whether a pixel is on a line. */
const PATTERNS: ((x: number, y: number) => boolean)[] = [
  // Rings.
  (x, y) => Math.floor(Math.hypot(mod(x, 32) - 15.5, mod(y, 32) - 15.5)) % 6 === 2,
  // Lattice.
  (x, y) => mod(x + y, 16) === 0 || mod(x - y, 16) === 0,
  // Scales.
  (x, y) => {
    const row = Math.floor(y / 16);
    return Math.floor(Math.hypot(mod(x + (row % 2) * 16, 32) - 15.5, mod(y, 16))) === 15;
  },
  // Contour lines.
  (x, y) => Math.floor(mod(y + 5 * wave(x, 1) + 3 * wave(x, 2), 16)) === 0,
  // Blocks.
  (x, y) => mod(y, 16) === 0 || mod(x + (Math.floor(y / 16) % 2) * 16, 32) === 0,
  // Steps.
  (x, y) => mod(x + Math.floor(y / 8) * 8, 32) < 1 || (mod(y, 8) === 0 && mod(x + Math.floor(y / 8) * 8, 32) < 9),
];

/** A tab's background: per pixel 0 (plain), 1 (its pattern) or 2 (a fleck). */
export function tileOf(key: string): Uint8Array {
  const seed = seedOf(key);
  const on = PATTERNS[seed % PATTERNS.length];
  const out = new Uint8Array(TILE * TILE);
  for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) out[y * TILE + x] = on(x, y) ? 1 : 0;
  let r = seed;
  for (let i = 0; i < 26; i++) {
    r = (Math.imul(r, 1664525) + 1013904223) >>> 0;
    out[((r >>> 8) % TILE) * TILE + ((r >>> 18) % TILE)] = 2;
  }
  return out;
}
