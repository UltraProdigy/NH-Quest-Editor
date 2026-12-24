// What an entry shows on the map when its own icon in the game is one of the mod's pictures: an item it is about, or a
// drawing of ours. No browser.

import type { Entry } from './model.ts';
import { Sheet } from './paint.ts';
import { GLYPHS, glyphOf } from './pictures.ts';
import { compose, sizeOf, type Layer, type Part } from './signs.ts';

/** Items by their key in NEI, lower case. */
const ITEMS: Record<string, string> = {
  THAUMATORIUM: 'thaumcraft:blockmetaldevice@12',
  runicCreature: 'thaumichorizons:infusioncheat@8',
  cloneVillager: 'thaumichorizons:corpseeffigy@0',
  cloneSelf: 'thaumichorizons:soulbeacon@0',
  BH_TERRASTEEL_WRENCH: 'botanichorizons:terrasteelwrench@0',
  BH_ALFGLASS_FLASK: 'botania:vial@1',
  BH_LAPUTA: 'botania:laputashard@0',
  BH_TERRASTEEL_SWORD: 'botania:terrasword@0',
  BH_TERRASTEEL_AXE: 'botania:terraaxe@0',
  BH_CONJURATION_CATALYST: 'botania:conjurationcatalyst@0',
  BH_MUSHROOMS: 'botania:mushroom@14',
  BH_TERRASTEEL_PICK: 'botania:terrapick@0',
  BH_ALTAR: 'botania:runealtar@0',
  BH_TERRASTEEL_WRENCH_XL: 'botanichorizons:terrasteeldisassemblywrench@0',
  BH_BREWERY: 'botania:brewery@0',
  BH_ALCHEMY_CATALYST: 'botania:alchemycatalyst@0',
  BH_VIRUS: 'botania:virus@0',
  BH_MANASTEEL_WRENCH: 'botanichorizons:manasteelwrench@0',
  BH_ELVEN_WRENCH: 'botanichorizons:elvenwrench@0',
  BH_BLACKLOTUS: 'botania:blacklotus@0',
  BH_FLOWERS: 'botania:flower@14',
  BH_ELVEN_WRENCH_XL: 'botanichorizons:elvendisassemblywrench@0',
  BH_ALFHEIM: 'botania:alfheimportal@0',
  BH_TERRASTEEL: 'botania:manaresource@4',
  '@WAND_AUGMENTATION': 'thaumicmachina:wandaugmentationcore@0',
  PRIMORDIALARMOR: 'witchinggadgets:item.wg_primordialchest@0',
  PRIMORDIALWEAPONRY: 'witchinggadgets:item.wg_primordialsword@0',
};

/** Enchantments: what they do, in ink on one scroll. */
const enchantment = (sign: Part): Layer[] => {
  const [w, h] = sizeOf(sign);
  return [['scroll', 0, 0], [sign, Math.floor((16 - w) / 2), 3 + Math.floor((10 - h) / 2)]];
};
/** Series: one thing with a sign each. */
const revolver = (sign: Part, dye?: string): Layer[] => [['revolver', 0, 8], [sign, 6, sizeOf(sign)[1] < 6 ? 2 : 0, dye]];
const familiar = (sign: Part, dye?: string): Layer[] => [['familiar', 0, 6], [sign, 8, 0, dye]];
const inscription = (sign: Part, dye?: string): Layer[] => [['slab', 8, 8], [sign, 5, 4, dye]];
const wand = (sign: Part, dye?: string): Layer[] => [['wand', 1, 0, dye], [sign, 8, 8]];
const cauldron = (...signs: Layer[]): Layer[] => [['cauldron', 1, 7], ...signs];

const CRIMSON = 'Nr nr yR Yo';
const RESEARCH: Layer[] = [['sheet', 0, 4], ['quill', 6, 0]];
const NODE: Layer[] = [['node', 8, 8]];
const INFUSION_ENCHANTMENT: Layer[] = [['pedestal', 2, 10], ['spellBook', 4, 3], ['spark', 0, 1], ['spark', 12, 0], ['spark', 13, 6]];
const FURNACE: Layer[] = [['furnace', 0, 0]];
const MAKING = cauldron(['gear7', 5, 0]), DOUBLING = cauldron(['gem', 3, 2, 'RC rc'], ['gem', 9, 2, 'RC rc']);
const REVELATION: Layer[] = [['obelisk', 4, 1], ['spark', 0, 2, 'YP'], ['spark', 13, 5, 'YP'], ['spark', 0, 10, 'YP']];
const EPIPHANY: Layer[] = [['bigEye', 1, 4]];

const DRAWN: Record<string, Layer[]> = {
  // ---- Basic Information
  WARP: [['swirl', 8, 8]],
  ENCHANT: [['openBook', 1, 8], ['star7', 5, 0]],
  NODES: NODE,
  RESEARCHDUPE: [['sheet', 0, 0], ['sheet', 6, 4]],
  ASPECTS: [['gem', 6, 0, 'RY ro'], ['gem', 11, 3, 'RG rg'], ['gem', 11, 9, 'RB rb'], ['gem', 6, 12, 'RS rs'], ['gem', 1, 9, 'Rs rK'], ['gem', 1, 3]],
  RESEARCHER1: [...RESEARCH, ['spark', 12, 12]],
  RESEARCHER2: [...RESEARCH, ['spark', 12, 12], ['spark', 12, 8]],
  NODETAPPER1: [['node', 11, 4], ['wand', 0, 5], ['plus', 1, 1]],
  NODETAPPER2: [['node', 11, 4], ['wand', 0, 5], ['plus', 0, 1], ['plus', 4, 1]],
  NODEPRESERVE: [['jar', 4, 4, 'PK CK wK'], ['node', 8, 9]],
  PECH: [['pech', 1, 1]],
  // ---- Thaumaturgy, Alchemy
  VAMPBAT: [['focus', 3, 6, 'BR br CM'], ['bat', 1, 1, 'sP']],
  'salisarcana:FOCUS_DISENCHANTING': [['focus', 0, 6, 'Bs bK CS'], ['spark', 10, 7, 'YP'], ['spark', 13, 3, 'YP'], ['spark', 8, 1, 'YP']],
  // These two and the golem's shield name items the site hasn't got.
  'salisarcana:REPLACEWANDCAPS': [['wand', 1, 0, 'ns NS'], ['arrow', 9, 10, 'wG']],
  'salisarcana:REPLACEWANDCORE': [['wand', 1, 0, 'ys YS np NP'], ['arrow', 9, 10, 'wG']],
  ENTROPICPROCESSING: cauldron(['shards', 5, 1]),
  ALCHEMICALMANUFACTURE: MAKING,
  ALCHEMICALDUPLICATION: DOUBLING,
  // ---- Artifice
  INFERNALFURNACE: FURNACE,
  MASKGRINNINGDEVIL: [['devil', 2, 1]],
  MASKANGRYGHOST: [['ghost', 2, 1]],
  MASKSIPPINGFIEND: [['fiend', 2, 1]],
  RUNICAUGMENTATION: [['shield', 1, 1], ['plus', 12, 12]],
  INFUSIONENCHANTMENT: INFUSION_ENCHANTMENT,
  // ---- Eldritch
  ELDRITCHMAJOR: REVELATION,
  ELDRITCHMINOR: EPIPHANY,
  ENTEROUTER: [['swirl', 8, 8], ['arch', 1, 0]],
  OUTERREV: [['maze', 1, 1]],
  PRIMNODE: [['node', 8, 8], ['dot', 7, 0, 'RY'], ['dot', 13, 4, 'RG'], ['dot', 13, 10, 'RB'], ['dot', 7, 14, 'RS'], ['dot', 1, 10, 'Rs'], ['dot', 1, 4]],
  // ---- Thaumic Horizons
  voidGolem: [['golem', 3, 3]],
  nightmare: [['skull', 0, 6], ['moon7', 9, 0]],
  silverHeart: [['bigHeart', 1, 3]],
  synthSkin: [['figure', 1, 3, 'hG'], ['star7', 9, 0]],
  pocketPlane: [['halo', 8, 8], ['sprout7', 5, 4]],
  selfInfusion: [['halo', 8, 8], ['figure', 4, 2, 'hC']],
  planarRift: [['rift', 4, 0]],
  chameleonSkin: [['chameleon', 1, 4]],
  humanInfusion: [['figure', 1, 3], ['plus', 11, 2], ['plus', 12, 8]],
  morphicFingers: [['hand', 2, 2]],
  wispSpawn: [['orb', 8, 4], ['orb', 4, 11, 'YC OB'], ['orb', 12, 11, 'YM OP']],
  spiderClimb: [['spider', 1, 4]],
  warpedTumor: [['brain', 2, 2], ['drop7', 8, 9]],
  healingVat: [['vat', 2, 1]],
  // ---- Energistics, Automagy
  'thaumicenergistics.TERESEARCH': [['chip', 2, 2]],
  'thaumicenergistics.Pseudo.ALCHEMICALDUPLICATION': DOUBLING,
  ENCHANT_FISHING: enchantment('fish'),
  FOCUSCRAFTING_UPGRADE: [['grid', 0, 6], ['up7', 9, 0]],
  // ---- Thaumic Tinkerer
  TTENCH_VALIANCE: enchantment('heart'),
  TTENCH_SHOCKWAVE: enchantment('quake'),
  TTENCH_FOCUSED: enchantment('target'),
  TTENCH_VAMPIRISM: enchantment('fangs'),
  TTENCH_QUICK_DRAW: enchantment('bow'),
  TTENCH_POUNCE: enchantment('paw'),
  TTENCH_DESINTEGRATE: enchantment('crumble'),
  TTENCH_ASCENT_BOOST: enchantment('rise'),
  TTENCH_DISPERSED: enchantment('scatter'),
  TTENCH_SLOW_FALL: enchantment('feather'),
  TTENCH_SHATTER: enchantment('crackedBlock'),
  TTENCH_TUNNEL: enchantment('tunnel'),
  TTENCH_FINAL: enchantment('skull'),
  TTENCH_AUTO_SMELT: enchantment('flame'),
  // ---- Forbidden Magic
  VOIDTOUCHED: enchantment('hole'),
  CONSUMING: enchantment('maw'),
  CLUSTER: enchantment('core'),
  IMPACT: enchantment('blast'),
  WRATH: enchantment('hammer'),
  BLOODMAGIC: [['bigDrop', 4, 1]],
  CORRUPTING: enchantment('spoiltCrystal'),
  GREEDY: enchantment('coin'),
  EDUCATIONAL: enchantment('cap'),
  // ---- Botania
  BH_FLOWERDUPE: [['bloom', 0, 1], ['bloom', 8, 6]],
  BH_FLOWERCOLOUR: [['bloom', 4, 0, 'MR'], ['bloom', 0, 6, 'MB'], ['bloom', 9, 6, 'MG gc']],
  // ---- Gadomancy
  'GADOMANCY.FAMILIAR_RANGE': familiar('reach7', 'BY'),
  'GADOMANCY.FAMILIAR_SPEED': familiar('fast7'),
  'GADOMANCY.FAMILIAR_POISON': familiar('drop7', 'PG pg'),
  'GADOMANCY.FAMILIAR_WEAKNESS': familiar('weaker7'),
  'GADOMANCY.FAMILIAR_SHOCK': familiar('bolt7'),
  'GADOMANCY.FAMILIAR_FIRE': familiar('flame7'),
  'GADOMANCY.FAMILIAR_DAMAGE': familiar('burst7'),
  'GADOMANCY.GROWING': [['node', 7, 8], ['up7', 9, 0]],
  'GADOMANCY.GROWING_ATTACK': [['node', 7, 8], ['sword7', 9, 0]],
  'GADOMANCY.GROWING_GROWTH': [['node', 7, 8], ['sprout7', 9, 0]],
  'GADOMANCY.AURA_EFFECTS': [['jar', 4, 5], ['spark', 1, 1, 'YP'], ['spark', 7, 0, 'YP'], ['spark', 12, 2, 'YP']],
  'GADOMANCY.GOLEMRUNICSHIELD': [['halo', 8, 8], ['golem', 3, 2]],
  'GADOMANCY.PSEUDO.INFUSIONENCHANTMENT': INFUSION_ENCHANTMENT,
  // ---- Tainted Magic
  INSCRIPTIONTAINT: inscription('drop7'),
  INSCRIPTIONFIRE: inscription('flame7'),
  INSCRIPTIONUNDEAD: inscription('skull7'),
  BLOODLUSTUPGRADE: [['focus', 0, 6, 'BR br CM'], ['drop7', 9, 0, 'PR pr']],
  TMELDRITCHMAJOR: REVELATION,
  CREATION: [['halo', 8, 8], ['orb', 8, 8], ['dot', 1, 3, 'RC'], ['dot', 12, 12, 'RG']],
  // ---- Thaumic Bases
  'TB.Vaporising': enchantment('vapour'),
  'TB.MagicTouch': enchantment('touch'),
  'TB.EldritchBane': enchantment('noEye'),
  'TB.Tainted': enchantment('ooze'),
  'TB.ElderKnowledge': enchantment('oldBook'),
  'TB.INFUSIONENCHANTMENT': INFUSION_ENCHANTMENT,
  'TB.Revolver.Eldritch': revolver('eye7'),
  'TB.Revolver.Power': revolver('burst7'),
  'TB.Revolver.Efficiency': revolver('endless7'),
  'TB.Revolver.Primal': revolver('primal7'),
  'TB.Revolver.Knowledge': revolver('book7'),
  'TB.Revolver.Tainted': revolver('drop7'),
  'TB.Revolver.Speed': revolver('fast7'),
  'TB.Revolver.Piercing': revolver('through7'),
  'TB.Revolver.Silver': revolver('moon7'),
  'TB.Revolver.Heavy': revolver('weight7'),
  'TB.Revolver.Dueling': revolver('duel7'),
  'TB.Revolver.Void': revolver('void7'),
  'TB.Revolver.Accuracy': revolver('aim7'),
  'TB.Revolver.Atropods': revolver('spider7'),
  'TB.Revolver.EldritchBane': revolver('noEye7'),
  // ---- Thaumic Exploration, Random Boubles
  TXINFUSIONENCHANTMENT: INFUSION_ENCHANTMENT,
  ENCHBINDING: enchantment('lock'),
  ENCHNIGHTVISION: enchantment('nightEye'),
  ENCHDISARM: enchantment('dropSword'),
  TAINTBASICS: [['tendrils', 1, 3]],
  RBTHEORYRINGOFMAGICALPROTECTION: [['shield', 4, 3], ['ring', 0, 0]],
  // ---- Thaumic Machina
  '@CRIMSON_REALISATION': [['bigEye', 1, 4, 'PR pr']],
  '@VIS_CHARGE': [['waves', 8, 8], ['bolt7', 5, 5]],
  '@AURA_FIELD': [['web', 8, 8]],
  '@WAND_AUGMENTATION_CHARGE_BUFFER': wand('battery7'),
  '@WAND_AUGMENTATION_VIS_CHANNEL': wand('branches7'),
  '@WAND_AUGMENTATION_CONTACT_DISCHARGE': wand('bolt7'),
  '@CRIMSON_THAUMATURGY': wand('star7', CRIMSON),
  '@CRIMSON_ASTRONOMY': [['moon7', 1, 5, 'SR wo'], ['star7', 8, 0], ['spark', 11, 10]],
  '@VIS_STUDIES': [['waves', 8, 8], ['glass', 6, 6]],
  '@WAND_STUDIES': [['sheet', 0, 0], ['wand', 4, 5]],
  '@CRIMSON_CELESTIAL_FIELD': [['orbit', 8, 8]],
  '@TMNODES': NODE,
  '@NODAL_STUDIES': [['node', 7, 7], ['glass', 7, 7]],
  '@CRIMSON_WAND_AUGMENTATION': wand('gear7', CRIMSON),
  '@VIS': [['waves', 8, 8]],
  // ---- Witching Gadgets
  ENCH_BACKSTAB: enchantment('dagger'),
  ENCH_STEALTH: enchantment('steps'),
  ENCH_INVISIBLEGEAR: enchantment('unseen'),
  ENCH_RIDEPROTECT: enchantment('thrown'),
  ENCH_SOULBOUND: enchantment('tether'),
  ENCH_UNVEILING: enchantment('bareEye'),
  PRIMORDIALGEARSET: [['shield', 0, 2, 'BP bp'], ['primal7', 8, 0]],
  'WG.INFUSIONENCHANTMENT': INFUSION_ENCHANTMENT,
  'WG.ELDRITCHMINOR': EPIPHANY,
  'WG.INFERNALFURNACE': FURNACE,
  'WG.ALCHEMICALMANUFACTURE': MAKING,
  METALLURGICPERFECTION_TRANSMUTATION: [['ingot', 0, 1], ['arrow', 9, 5, 'wC'], ['ingot', 8, 11, 'SY sy']],
  METALLURGICPERFECTION_CLUSTERS: [['cluster', 3, 4, 'MO mo']],
  WGPOTIONS: [['potion', 3, 2]],
  INFERNALBLASTFURNACE: [['furnace', 0, 0, 'rK Rs ob OB YC']],
};

const own = <T>(of: Record<string, T>, key: string): T | undefined => (Object.hasOwn(of, key) ? of[key] : undefined);

/** An entry's item: its icon in the game, or the one it has here instead of a picture of its mod's. */
export const itemOf = (e: Pick<Entry, 'key' | 'icon'>): string | undefined => e.icon ?? own(ITEMS, e.key);
/** Whether this list knows an entry without an icon. */
export const chosen = (key: string) => Object.hasOwn(ITEMS, key) || Object.hasOwn(DRAWN, key);

/** The picture of an entry whose item can't be shown; one this list doesn't know has a sign for its kind. */
export function symbolOf(e: Pick<Entry, 'key' | 'plain' | 'icon'>): { name: string; paint: () => Sheet } {
  const layers = own(DRAWN, e.key);
  if (layers) return { name: layers.join(';'), paint: () => compose(layers) };
  const name = glyphOf(e);
  return {
    name, paint() {
      const s = new Sheet(16, 16);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) s.sign(GLYPHS[name], 2 + dx, 2 + dy, 0x1a1018);
      s.sign(GLYPHS[name], 2, 2, 0xe8d6a8, 0xc89b3e);
      return s;
    },
  };
}
