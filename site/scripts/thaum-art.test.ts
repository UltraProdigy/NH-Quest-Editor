// How the Thaumonomicon is painted: the same every time, its corners alike at every size, its words readable on its
// paper, its parts inside the window; and a picture for every entry whose icon in the game is one of the mod's own.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contrast, lightness, READABLE } from '../src/book/ink.ts';
import { bookLayout } from '../src/thaum/layout.ts';
import { chart, medal } from '../src/thaum/medal.ts';
import type { Sheet } from '../src/thaum/paint.ts';
import { GLYPHS } from '../src/thaum/pictures.ts';
import { compose, sizeOf, unknownInks } from '../src/thaum/signs.ts';
import { chosen, itemOf, symbolOf } from '../src/thaum/symbols.ts';
import { clasp, frame, looseSheet, openBook, PAPER, plate, slip, SMALL, WIDE } from '../src/thaum/tome.ts';
import { siteModules } from './site-modules.ts';

const part = (s: Sheet, x: number, y: number, w: number, h: number) => {
  const out: (number | null)[] = [];
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) out.push(s.at(i, j));
  return out;
};
const solid = (s: Sheet) => part(s, 0, 0, s.w, s.h).filter((c) => c !== null).length;

test('the same picture every time, and something in each', () => {
  const all: (() => Sheet)[] = [
    () => openBook(420, 260, 210), () => openBook(230, 300, 0, SMALL), () => frame(300, 200, [11, 24, 278, 160]), () => plate(120, 22), () => clasp(17, false), () => slip(90, 14, false),
    () => looseSheet(100, 60), () => medal({ shape: 'round', special: false, plain: false, over: false, ground: 'dark' }),
    () => chart({ sky: [0, 1, 2, 3, 4, 5].map((n) => n * 0x030303), line: 0x404040, star: 0xd0d0d0 }, 5),
  ];
  for (const paint of all) {
    const s = paint();
    assert.deepEqual(s.px, paint().px);
    assert.ok(solid(s) > s.w * s.h * 0.4);
  }
});

test('the brass corners are alike at every size, and never stretch', () => {
  for (const fit of [WIDE, SMALL]) {
    // The rivet and the rim, by their brightest pixels: the leather under them differs.
    const n = 6, small = openBook(200, 180, 0, fit), large = openBook(431, 333, 0, fit);
    assert.deepEqual(part(small, 2, 2, n, n), part(large, 2, 2, n, n));
  }
});

test('the four shapes of an entry look different', () => {
  const look = (o: object) => medal({ shape: 'plain', special: false, plain: false, over: false, ground: 'dark', ...o }).px.join();
  assert.equal(new Set([look({}), look({ shape: 'round' }), look({ shape: 'secondary' }), look({ special: true }), look({ over: true }), look({ plain: true }), look({ ground: 'light' })]).size, 7);
});

const WINDOWS: [number, number, boolean][] = [[640, 400, false], [960, 529, false], [500, 789, false], [390, 844, true], [320, 480, true], [234, 506, true], [400, 260, false], [250, 300, false]];
test('the open book\'s parts stay in the window and off each other', () => {
  for (const [W, H, phone] of WINDOWS) for (const alone of [false, true]) {
    const at = `${W}x${H} ${alone}`, l = bookLayout(W, H, { phone, alone, zoom: 1 });
    const inside = (b: { x: number; y: number; w: number; h: number }) => b.x >= 0 && b.y >= 0 && b.x + b.w <= W && b.y + b.h <= H;
    for (const b of [l.frame, ...l.leaves, ...l.pages, ...l.feet, l.plate, l.clasp, l.back, l.on, l.ribbon]) assert.ok(inside(b) && b.w > 0 && b.h > 0, `${at} ${JSON.stringify(b)}`);
    const apart = (a: typeof l.clasp, b: typeof l.clasp) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
    for (const [i, p] of l.pages.entries()) {
      for (const b of [l.clasp, l.plate, l.feet[i]]) assert.ok(apart(p, b), at);
      if (l.split) assert.ok(apart(p, l.pages[1 - i]) && apart(p, l.ribbon), at);
    }
    assert.ok(apart(l.plate, l.clasp) && apart(l.back, l.on), at);
    // Large enough for a finger.
    if (phone) assert.ok(l.clasp.w >= 20 && l.on.w >= 40 && l.on.h >= 24, at);
  }
});

test('nothing written on is darker than the paper the inks are made for', () => {
  const least = lightness(PAPER) - 1e-6;
  for (const [W, H, phone] of WINDOWS) {
    const l = bookLayout(W, H, { phone, alone: false, zoom: 1 }), s = openBook(l.frame.w, l.frame.h, l.split, l.fit);
    for (const b of [...l.pages, ...l.feet]) for (const c of part(s, b.x - l.frame.x, b.y - l.frame.y, b.w, b.h)) assert.ok(c !== null && lightness(c) >= least, `${W}x${H} ${c?.toString(16)}`);
  }
  const s = slip(90, 14, false);
  for (const c of part(s, 3, 3, 84, 8)) assert.ok(c !== null && lightness(c) >= least);
});

test('every ink can be read on the darkest paper', async () => {
  const src = siteModules(async () => new Response('', { status: 404 }));
  const { INK, WARN, accentOf } = await src<typeof import('../src/thaum/art.ts')>('thaum/art.ts');
  const { drawnTabs } = await import('../src/thaum/pictures.ts');
  for (const c of [INK.text, INK.dim, INK.link, INK.lit, INK.arrow, WARN, ...[...drawnTabs, 'nope'].map(accentOf)]) assert.ok(contrast(c, PAPER) >= READABLE, c.toString(16));
});

/** The entries the game draws with a picture of a mod's, as the data has them. */
const MARKED = `
WARP ENCHANT NODES RESEARCHDUPE ASPECTS RESEARCHER2 RESEARCHER1 NODETAPPER2 NODETAPPER1 NODEPRESERVE PECH VAMPBAT salisarcana:FOCUS_DISENCHANTING ENTROPICPROCESSING THAUMATORIUM
ALCHEMICALMANUFACTURE ALCHEMICALDUPLICATION INFERNALFURNACE MASKGRINNINGDEVIL MASKANGRYGHOST MASKSIPPINGFIEND RUNICAUGMENTATION INFUSIONENCHANTMENT ELDRITCHMAJOR ELDRITCHMINOR ENTEROUTER OUTERREV PRIMNODE
runicCreature cloneVillager voidGolem nightmare silverHeart synthSkin pocketPlane selfInfusion planarRift chameleonSkin humanInfusion morphicFingers wispSpawn spiderClimb warpedTumor healingVat cloneSelf
thaumicenergistics.TERESEARCH thaumicenergistics.Pseudo.ALCHEMICALDUPLICATION ENCHANT_FISHING FOCUSCRAFTING_UPGRADE TTENCH_VALIANCE TTENCH_SHOCKWAVE TTENCH_FOCUSED TTENCH_VAMPIRISM TTENCH_QUICK_DRAW TTENCH_POUNCE
TTENCH_DESINTEGRATE TTENCH_ASCENT_BOOST TTENCH_DISPERSED TTENCH_SLOW_FALL TTENCH_SHATTER TTENCH_TUNNEL TTENCH_FINAL TTENCH_AUTO_SMELT VOIDTOUCHED CONSUMING CLUSTER IMPACT WRATH BLOODMAGIC CORRUPTING GREEDY EDUCATIONAL
BH_TERRASTEEL_WRENCH BH_ALFGLASS_FLASK BH_LAPUTA BH_TERRASTEEL_SWORD BH_TERRASTEEL_AXE BH_CONJURATION_CATALYST BH_MUSHROOMS BH_TERRASTEEL_PICK BH_ALTAR BH_TERRASTEEL_WRENCH_XL BH_FLOWERDUPE BH_BREWERY
BH_ALCHEMY_CATALYST BH_VIRUS BH_MANASTEEL_WRENCH BH_ELVEN_WRENCH BH_BLACKLOTUS BH_FLOWERCOLOUR BH_FLOWERS BH_ELVEN_WRENCH_XL BH_ALFHEIM BH_TERRASTEEL
GADOMANCY.FAMILIAR_RANGE GADOMANCY.FAMILIAR_SPEED GADOMANCY.GROWING GADOMANCY.FAMILIAR_POISON GADOMANCY.AURA_EFFECTS GADOMANCY.GROWING_ATTACK GADOMANCY.FAMILIAR_WEAKNESS GADOMANCY.GROWING_GROWTH
GADOMANCY.PSEUDO.INFUSIONENCHANTMENT GADOMANCY.FAMILIAR_SHOCK GADOMANCY.FAMILIAR_FIRE GADOMANCY.FAMILIAR_DAMAGE INSCRIPTIONTAINT BLOODLUSTUPGRADE INSCRIPTIONFIRE INSCRIPTIONUNDEAD TMELDRITCHMAJOR CREATION
TB.Vaporising TB.Revolver.Eldritch TB.Revolver.Power TB.Revolver.Efficiency TB.Revolver.Primal TB.Revolver.Knowledge TB.Revolver.Tainted TB.Revolver.Speed TB.Revolver.Piercing TB.Revolver.Silver
TB.INFUSIONENCHANTMENT TB.Revolver.Heavy TB.Revolver.Dueling TB.Revolver.Void TB.MagicTouch TB.EldritchBane TB.Revolver.Accuracy TB.Revolver.Atropods TB.Tainted TB.ElderKnowledge TB.Revolver.EldritchBane
TXINFUSIONENCHANTMENT ENCHBINDING ENCHNIGHTVISION ENCHDISARM TAINTBASICS RBTHEORYRINGOFMAGICALPROTECTION @CRIMSON_REALISATION @VIS_CHARGE @WAND_AUGMENTATION @AURA_FIELD @WAND_AUGMENTATION_CHARGE_BUFFER
@WAND_AUGMENTATION_VIS_CHANNEL @WAND_AUGMENTATION_CONTACT_DISCHARGE @CRIMSON_THAUMATURGY @CRIMSON_ASTRONOMY @VIS_STUDIES @WAND_STUDIES @CRIMSON_CELESTIAL_FIELD @TMNODES @NODAL_STUDIES @CRIMSON_WAND_AUGMENTATION @VIS
ENCH_BACKSTAB PRIMORDIALARMOR ENCH_STEALTH ENCH_INVISIBLEGEAR PRIMORDIALGEARSET WG.INFUSIONENCHANTMENT ENCH_RIDEPROTECT WG.ELDRITCHMINOR PRIMORDIALWEAPONRY METALLURGICPERFECTION_TRANSMUTATION ENCH_SOULBOUND
ENCH_UNVEILING WGPOTIONS WG.INFERNALFURNACE METALLURGICPERFECTION_CLUSTERS INFERNALBLASTFURNACE WG.ALCHEMICALMANUFACTURE`.trim().split(/\s+/);

test('every entry with a picture of a mod\'s has an item or a drawing of its own', () => {
  assert.equal(new Set(MARKED).size, 172);
  assert.deepEqual(MARKED.filter((k) => !chosen(k)), []);
  assert.deepEqual(unknownInks(), []);
  const seen = new Map<string, string>();
  for (const key of MARKED) {
    const item = itemOf({ key });
    if (item) {
      assert.match(item, /^[a-z]+:[a-z0-9._]+@\d+$/, key);
      continue;
    }
    const s = symbolOf({ key, plain: key }).paint(), drawn = solid(s);
    assert.ok(s.w === 16 && s.h === 16 && drawn > 50, `${key} ${drawn}`);
    // Only the same subject on another tab has the same picture.
    const subject = key.replace(/^(TB\.|TX|WG\.|TM|@TM|GADOMANCY\.PSEUDO\.|thaumicenergistics\.Pseudo\.)/, ''), px = s.px.join();
    assert.equal(seen.get(px) ?? subject, subject, key);
    seen.set(px, subject);
  }
});

test('an unknown entry has the sign for its kind, whatever its key', () => {
  for (const key of ['NEW_ONE', 'constructor', '__proto__']) {
    assert.deepEqual([chosen(key), itemOf({ key })], [false, undefined]);
    assert.equal(symbolOf({ key, plain: 'Anything' }).name, 'notes');
    assert.ok(solid(symbolOf({ key, plain: 'Anything' }).paint()) > 20);
  }
  assert.ok(symbolOf({ key: 'X', plain: 'Enchantment: New' }).name in GLYPHS);
  assert.equal(itemOf({ key: 'WARP', icon: 'a:b@0' }), 'a:b@0');
});

test('layers lie inside the picture and a dye changes only its colours', () => {
  const [w, h] = sizeOf('gem'), plain = compose([['gem', 3, 3]]), red = compose([['gem', 3, 3, 'RC rc']]);
  assert.ok(w <= 16 && h <= 16);
  assert.equal(solid(plain), solid(red));
  assert.notDeepEqual(plain.px, compose([['gem', 3, 3, 'RG rg']]).px);
});

test('a multiblock in ink: the same size turned, its pixels name their blocks, a layer only shows its own', async () => {
  const { compound } = await import('../src/thaum/sketch.ts');
  const solid = { mat: 0, look: 'solid' as const }, glass = { mat: 1, look: 'glass' as const };
  const cells = [solid, null, glass, solid, solid, solid, solid, solid];
  const all = compound(cells, [2, 2, 2], 0, null, 6), turned = compound(cells, [2, 2, 2], 1, null, 6), low = compound(cells, [2, 2, 2], 0, 0, 6);
  assert.deepEqual([turned.sheet.w, turned.sheet.h], [all.sheet.w, all.sheet.h]);
  assert.deepEqual(compound(cells, [2, 2, 2], 0, null, 6).sheet.px, all.sheet.px);
  const named = (d: { ids: Int16Array }) => new Set([...d.ids].filter((i) => i >= 0));
  assert.deepEqual([...named(all)].sort(), [0, 2, 3, 5, 6, 7]);
  assert.ok([...named(low)].every((i) => i >= 4));
});
