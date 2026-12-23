// The Thaumonomicon's stacks: creatures and wands, which the site has no items for.

import { whatOf as sharedWhatOf, type Ores, type Special, type Stack, type What } from '../book/stacks.ts';
import { GLYPHS, ROD } from './pictures.ts';

/** Thaumic Horizons' stand-ins for creatures by meta, and by their tag for what they turn into. */
const CREATURE = /^thaumichorizons:dummy@(\d+)(?:#(\w+))?$/;
const CREATURES: Record<string, string> = { 1: 'Pig', 2: 'Sheep', 3: 'Chicken', 4: 'Cat', 5: 'Wolf', 6: 'Horse', 8: 'Spider', 15: 'Empty Shell' };
const CHANGED: Record<string, string> = {
  b779eafa: 'Endersteed', '42e378d8': 'Nightmare', '68b849a6': 'Zombie Horse', '47c4d59b': 'Skeletal Horse', '85f9dd3f': 'Scholar\'s Chicken', e424245e: 'Golden Chicken',
  '3984770a': 'Ore Boar', c91b4805: 'Taintfeeder', '920b60e7': 'Guardian Panther', '1af9dcb7': 'Familiar', fc42489b: 'Gravekeeper', '768d11c6': 'Seawolf', a7d6b38b: 'Lunar Wolf',
  '2d852ddc': 'Nether Hound', '0eabdb6f': 'Sheeder', '666f52ca': 'Chocolate Cow', '6ebf2ff5': 'Mooshroom', '8679c3c8': 'Chromatic Sheep', '347830d7': 'Self-Shearing Sheep',
  '3d1b2376': 'Self: Silverwood Heart', '6a3d44d3': 'Self: Synthskin', f95cbb52: 'Self: Amphibious Breath', '463ef698': 'Self: Chameleon Skin', '1ee47740': 'Self: Quicksilver Limbs',
  '3f85f9a5': 'Self: Awakened Blood', '27e5e97b': 'Self: Diamondflesh', '54605f34': 'Self: Morphic Fingers', '9269b5bb': 'Self: Spider Climb', '0f1a3593': 'Self: Warped Tumor',
};
/** Wands and staves are one item; what they are made of is only in their tag. */
const WAND = /^thaumcraft:wandcasting@\d+#/;
const PLAIN_WAND = 'thaumcraft:wandcasting@0#e30a7958';

const special: Special = (key, exact) => {
  const creature = CREATURE.exec(key);
  const known = creature && (creature[2] ? CHANGED[creature[2]] : creature[1] === '0' ? null : (CREATURES[creature[1]] ?? 'Creature'));
  if (known) return { name: known, glyph: GLYPHS.body };
  if (WAND.test(key) && key !== PLAIN_WAND && !exact) return { name: 'Wand, Scepter or Staff', tip: ['§7Its parts aren\'t in the site\'s data'], glyph: ROD };
  return null;
};

export const whatOf = (s: Stack | null | undefined, ores: Ores): What | null => sharedWhatOf(s, ores, special);
