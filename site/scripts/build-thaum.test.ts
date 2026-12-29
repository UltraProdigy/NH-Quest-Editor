// All of the data here is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { keyOf, stackOf } from './book-data.ts';
import type { ShownIn } from './book-quests.ts';
import { buildThaum, FORMAT, PACK, report } from './build-thaum.ts';
import { NeiRecipes, type BookRecipe } from './thaum-match.ts';
import { questResearch, researchFor } from './thaum-quests.ts';
import { shardOf, type NeiHandler, type NeiIndexShard, type NeiItems, type NeiRecipe, type Slot } from '../src/nei/model.ts';
import type { TaskData } from '../src/lib/model.ts';
import { sumOf } from '../src/thaum/sum.ts';

const sha = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 8);
const JAR = '{Holds:"water"}';
const keys = [
  'Mod:Plank@0', 'Mod:Plank@1', 'Mod:Gem@0', 'Mod:Wand@0', `Mod:Jar@0#${sha(JAR)}`, 'Mod:Ingot@0', 'Other:Ingot@0', `aspectrecipeindex:aspect@0#${sha('{Aspect:"aqua"}')}`,
  `aspectrecipeindex:aspect@0#${sha('{Aspect:"ignis"}')}`, 'Mod:Helm@0', 'Mod:Helm@50', 'Mod:Named@0#12345678', 'Mod:Dust@0',
];
const at = (key: string) => keys.findIndex((k) => k.startsWith(key));
const [PLANK, GEM, WAND, INGOT, OTHER, AQUA, IGNIS, HELM, WORN, NAMED, DUST] =
  ['Mod:Plank@0', 'Mod:Gem', 'Mod:Wand', 'Mod:Ingot', 'Other:Ingot', `${keys[7]}`, `${keys[8]}`, 'Mod:Helm@0', 'Mod:Helm@50', 'Mod:Named', 'Mod:Dust'].map(at);
const items = { format: 2, generatedAt: '', source: { dailyTag: '' }, keys, names: keys, mods: [], modNames: [], icons: [], sheets: [], ore: [['plankWood', [0, 1]]] } as unknown as NeiItems;

const generic = (out: Slot, inputs: [x: number, y: number, s: Slot][], aspects: [Slot, number][] = [], instability?: number): NeiRecipe => ({
  ps: [
    ...inputs.map(([x, y, s]) => ({ x, y, r: 0, s })), { x: 75, y: 5, r: 1, s: out },
    ...aspects.map(([i, n], k) => ({ x: 28 + k * 19, y: 122, r: 2, s: { i: i as number, n } })),
  ],
  tx: [['Research', 0, 2, 0, 0, 1], ...(instability === undefined ? [] : [[`Instability: ${instability}`, 53, 120, 0, 0, 1] as [string, number, number, number, number, number]])],
});
const table: Record<string, { kind: NeiHandler['kind']; recipes: NeiRecipe[] }> = {
  'crafting.shaped': { kind: 'shaped', recipes: [
    { w: 2, g: [{ o: 0 }, null, GEM, { o: 0 }], o: WAND },
    { w: 3, g: [null, DUST, null, null, DUST], o: { i: INGOT, n: 2 } },
  ] },
  'crafting.shapeless': { kind: 'shapeless', recipes: [{ g: [GEM, 4], o: DUST }, { g: [PLANK, GEM], o: NAMED }] },
  smelting: { kind: 'smelting', recipes: [{ i: DUST, o: INGOT }] },
  'thaumcraft.arcane.shaped': { kind: 'generic', recipes: [
    generic(WAND, [[47, 38, GEM], [103, 38, DUST]], [[AQUA, 5]]),
    generic(WAND, [[47, 38, DUST], [103, 38, GEM]], [[AQUA, 5]]),
  ] },
  'thaumcraft.arcane.shapeless': { kind: 'generic', recipes: [generic(DUST, [[47, 38, GEM], [75, 38, GEM]], [[IGNIS, 1]])] },
  'thaumcraft.alchemy': { kind: 'generic', recipes: [generic({ i: INGOT, n: 3 }, [[54, 27, DUST], [64, 76, { i: AQUA, n: 2 }], [84, 76, { i: IGNIS, n: 4 }]])] },
  'thaumcraft.infusion': { kind: 'generic', recipes: [
    generic(WAND, [[75, 63, GEM], [75, 23, { i: [INGOT, OTHER] }], [75, 103, DUST], [55, 130, { i: AQUA, n: 8 }]], [], 3),
    // A recipe that only adds a tag: NEI shows the same item, new and worn.
    generic({ i: [HELM, WORN] }, [[75, 63, HELM], [75, 23, GEM], [55, 130, { i: IGNIS, n: 8 }]], [], 1),
    generic(NAMED, [[75, 63, GEM], [75, 23, GEM], [55, 130, { i: AQUA, n: 1 }]], [], 1),
    generic(NAMED, [[75, 63, GEM], [75, 23, { i: [GEM, DUST] }], [55, 130, { i: AQUA, n: 1 }]], [], 1),
    generic(DUST, []),
  ] },
};
const handlerOf = (id: string, chunks: [number, number][]) => ({ id, name: id, kind: table[id]?.kind ?? 'gt', count: 0, chunks, catalysts: [], height: 65, yShift: 0 }) as NeiHandler;
const ores = { plankWood: [{ item: 'mod:plank@32767' }], ingotAny: [{ item: 'mod:ingot' }, { item: 'other:ingot' }] };
const nei = new NeiRecipes(items, Object.entries(table).map(([id, { recipes }]) => ({ handler: handlerOf(id, []), recipes })), ores, ['aqua', 'ignis']);
const find = (r: BookRecipe) => {
  const m = nei.find(r);
  return 'why' in m ? m.why : `${m.handler} ${m.recipe}`;
};
/** How a page names the first recipe of a tab. */
const place = (id: string, unregistered = 0) => [id, 0, unregistered, sumOf(table[id].recipes[0], (i) => keys[i], (o) => items.ore[o][1])];
const item = (name: string, more = {}) => ({ item: `mod:${name}`, ...more });

test('matching: grids by shape, ore names and lists, wherever they sit in the grid', () => {
  const wand: BookRecipe = { type: 'crafting', out: item('wand'), size: [2, 2], in: [{ ore: 'plankWood' }, null, item('gem'), { ore: 'plankWood' }] };
  assert.equal(find(wand), 'crafting.shaped 0');
  // Any meta, a list of all of them, and the same grid in a bigger one.
  assert.equal(find({ ...wand, size: [3, 3], in: [null, null, null, null, item('plank@32767'), null, null, item('gem'), { any: [item('plank'), item('plank@1')] }] }), 'crafting.shaped 0');
  assert.equal(find({ ...wand, in: [{ ore: 'plankWood' }, null, item('gem'), item('plank')] }), 'other ingredients in NEI');
  assert.equal(find({ ...wand, in: [null, { ore: 'plankWood' }, { ore: 'plankWood' }, item('gem')] }), 'other ingredients in NEI');
  assert.equal(find({ ...wand, size: undefined }), 'other ingredients in NEI');
  assert.equal(find({ type: 'crafting', out: item('ingot', { n: 2 }), size: [1, 2], in: [item('dust'), item('dust')] }), 'crafting.shaped 1');
  assert.equal(find({ type: 'crafting', out: item('ingot'), size: [1, 2], in: [item('dust'), item('dust')] }), 'other aspects or amounts in NEI');
  assert.equal(find({ type: 'crafting', out: item('nothing'), in: [item('dust')] }), 'nothing in NEI makes it');
  assert.equal(find({ type: 'smelting', in: item('dust'), out: item('ingot') }), 'smelting 0');
});

test('matching: item data has to be the same, except where the export cut the lore', () => {
  const dust: BookRecipe = { type: 'crafting', out: item('dust'), in: [item('jar', { nbt: JAR }), item('gem')] };
  assert.equal(find(dust), 'crafting.shapeless 0');
  assert.equal(find({ ...dust, in: [item('jar', { nbt: '{Holds:"lava"}' }), item('gem')] }), 'other ingredients in NEI');
  assert.equal(find({ ...dust, in: [item('jar'), item('gem')] }), 'other ingredients in NEI');
  assert.equal(find({ type: 'crafting', out: item('named', { nbt: '{display:{Name:"N"}}' }), in: [item('gem'), item('plank')] }), 'crafting.shapeless 1');
  assert.equal(find({ type: 'crafting', out: item('named', { nbt: '{Name:"N"}' }), in: [item('gem'), item('plank')] }), 'nothing in NEI makes it');
});

test('matching: arcane, crucible and infusion recipes by their aspects too', () => {
  const arcane: BookRecipe = { type: 'arcane', out: item('wand'), size: [3, 1], in: [item('gem'), null, item('dust')], aspects: { aqua: 5 } };
  assert.equal(find(arcane), 'thaumcraft.arcane.shaped 0');
  assert.equal(find({ ...arcane, in: [item('dust'), null, item('gem')] }), 'thaumcraft.arcane.shaped 1');
  assert.equal(find({ ...arcane, aspects: { aqua: 4 } }), 'other aspects or amounts in NEI');
  assert.equal(find({ ...arcane, aspects: { aqua: 5, ignis: 1 } }), 'other aspects or amounts in NEI');
  assert.equal(find({ type: 'arcane', out: item('dust'), in: [item('gem'), item('gem')], aspects: { ignis: 1 } }), 'thaumcraft.arcane.shapeless 0');
  assert.equal(find({ type: 'crucible', out: item('ingot', { n: 3 }), catalyst: item('dust'), aspects: { ignis: 4, aqua: 2 } }), 'thaumcraft.alchemy 0');
  const infusion: BookRecipe = { type: 'infusion', out: item('wand'), in: item('gem'), components: [item('dust'), item('ingot')], aspects: { aqua: 8 }, instability: 3 };
  assert.equal(find(infusion), 'thaumcraft.infusion 0');
  assert.equal(find({ ...infusion, instability: 4 }), 'other aspects or amounts in NEI');
  assert.equal(find({ ...infusion, in: item('dust'), components: [item('gem'), item('ingot')] }), 'other ingredients in NEI');
  assert.equal(find({ ...infusion, components: [item('dust'), item('ingot'), item('ingot')] }), 'other ingredients in NEI');
  assert.equal(find({ ...infusion, components: [item('dust')], registered: false }), 'not registered in the game');
});

test('matching: a recipe that adds a tag, and no guess when two fit', () => {
  const tag: BookRecipe = { type: 'infusion', outTag: { name: 'mask', value: '1b' }, in: item('helm@32767'), components: [item('gem')], aspects: { ignis: 8 }, instability: 1 };
  assert.equal(find(tag), 'thaumcraft.infusion 1');
  assert.equal(find({ ...tag, components: [item('dust')] }), 'other ingredients in NEI');
  assert.equal(find({ type: 'infusion', out: item('named', { nbt: '{display:{}}' }), in: item('gem'), components: [item('gem')], aspects: { aqua: 1 }, instability: 1 }), 'more than one fits');
});

test('matching: the one recipe of a type for a result, for a recipe the game hasn\'t registered', () => {
  const only = (r: BookRecipe) => ((m) => (m && 'handler' in m ? `${m.handler} ${m.recipe}` : null))(nei.only(r));
  assert.equal(only({ type: 'infusion', out: item('wand'), in: item('dust') }), 'thaumcraft.infusion 0');
  assert.equal(only({ type: 'infusion', out: item('named', { nbt: '{display:{}}' }), in: item('dust') }), null);
  assert.equal(only({ type: 'arcane', out: item('wand') }), null);
  assert.equal(only({ type: 'crucible', out: item('gem') }), null);
});

test('stacks: a key as NEI has it, more only when needed', () => {
  assert.equal(stackOf(item('gem')), 'mod:gem@0');
  assert.equal(stackOf(item('Jar@2', { nbt: JAR })), `mod:jar@2#${sha(JAR)}`);
  assert.equal(keyOf(item('jar', { nbt: '{}' })), 'mod:jar@0');
  assert.deepEqual(stackOf({ any: [item('gem', { n: 2 }), { ore: 'x' }, null], n: 3 }), { any: [{ item: 'mod:gem@0', n: 2 }, { ore: 'x' }, null], n: 3 });
});

const TEXT = 'Made-up page text that must never leave the export.';
function fixture(root: string, change: (b: ReturnType<typeof made>) => void = () => {}) {
  const src = join(root, 'thaum'), neiDir = join(root, 'nei');
  mkdirSync(src, { recursive: true });
  mkdirSync(join(neiDir, 'recipes'), { recursive: true });
  const b = made();
  change(b);
  writeFileSync(join(src, 'thaum.json'), JSON.stringify(b));
  // A recipe tab in two files, and one the book can't use, whose file isn't even there.
  const files: NeiRecipe[][] = [], handlers = [handlerOf('gt.recipe.mixer', [[99, 1]])];
  for (const [id, { recipes }] of Object.entries(table)) {
    handlers.push(handlerOf(id, recipes.map((r) => [files.push([r]) - 1, 1])));
  }
  files.forEach((r, i) => writeFileSync(join(neiDir, 'recipes', `${i}.json`), JSON.stringify({ h: 0, r })));
  writeFileSync(join(neiDir, 'handlers.json'), JSON.stringify({ format: 1, handlers }));
  writeFileSync(join(neiDir, 'items.json'), JSON.stringify(items));
  return { src, neiDir, out: join(root, 'out') };
}
const made = () => ({
  format: 'nh-quest-editor.books.thaum.v1', thaumcraftVersion: '4', language: 'en_US', pageText: false as unknown, warnings: [TEXT],
  tabs: [
    { key: 'ONE', name: '§6First', icon: 'thaumcraft:textures/a.png', background: 'thaumcraft:textures/b.png', bounds: [0, 0, 5, 5] },
    { key: 'TWO', name: 'Second', icon: 'thaumcraft:textures/a.png', background: 'thaumcraft:textures/b.png', bounds: [0, 0, 1, 1] },
  ],
  research: [
    { key: 'COPY', tab: 1, at: [0, 0], name: 'Copy', icon: item('gem'), complexity: 1, sameAs: 'COPY2' },
    { key: 'COPY2', tab: 1, at: [1, 0], name: 'Copy', complexity: 1, sameAs: 'A' },
    { key: 'A', tab: 0, at: [2, -1], name: '§lEntry A', about: { lang: 'tc.research_text.A', length: 9, text: TEXT }, icon: item('jar', { nbt: JAR }), parents: ['B'], siblings: [], flags: ['round'],
      complexity: 2, aspects: { aqua: 3 }, warp: 1, triggers: { items: [item('gem')], kills: ['Bat'] }, pages: [
        { t: 'text', lang: 'tc.research_page.A.1', length: 400, codes: { BR: 2 }, text: TEXT },
        { t: 'crucible', recipes: [{ type: 'crucible', out: item('ingot', { n: 3 }), catalyst: item('dust'), aspects: { ignis: 4, aqua: 2 }, research: 'A' }] },
        { t: 'crafting', recipes: [
          { type: 'crafting', out: item('wand'), size: [2, 2], in: [{ ore: 'plankWood' }, null, item('gem'), { ore: 'plankWood' }] },
          { type: 'crafting', out: item('wand'), size: [2, 1], in: [{ ore: 'plankWood' }, null] },
        ] },
        { t: 'text', needs: 'B', literal: true, length: 10 },
      ] },
    { key: 'B', tab: 0, at: [0, 0], name: 'Entry B', iconTexture: 'thaumcraft:textures/misc/r_b.png', complexity: 1, pages: [
      { t: 'enchant', recipes: [{ type: 'enchant', enchantment: 0 }] },
      { t: 'smelting', in: item('dust'), out: item('ingot') },
      { t: 'compound', size: [1, 1, 2], blocks: [item('gem'), null], aspects: { aqua: 1 } },
      { t: 'infusion', recipes: [{ type: 'infusion', out: item('wand'), in: item('dust'), components: [item('gem')], aspects: { aqua: 1 }, instability: 2, research: 'NOBODY', registered: false }] },
      { t: 'crucible', recipes: [{ type: 'crucible', out: item('ingot', { n: 3 }), catalyst: item('dust'), aspects: { ignis: 4, aqua: 2 }, research: 'A' }] },
    ] },
    { key: 'EMPTY', tab: 0, at: [3, 0], name: 'Empty', complexity: 1 },
  ],
  enchantments: [{ id: 7, lang: 'x', name: 'Glow', maxLevel: 3, xp: 2, instability: 1, aspects: { aqua: 1 }, components: [item('gem')], research: 'B' }],
  aspects: [{ tag: 'aqua', name: 'Aqua', color: '#00f', texture: 'thaumcraft:textures/aqua.png' }, { tag: 'ignis', name: 'Ignis', color: '#f00', parts: ['aqua', 'aqua'], texture: 'x.png' }],
  ores,
});
const json = (dir: string, name: string) => JSON.parse(readFileSync(join(dir, name), 'utf8'));
const all = (dir: string) => readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.json')).sort();

test('build: the index has the map, chunks the pages per tab, and copies point at the pages they show', () => {
  const root = mkdtempSync(join(tmpdir(), 'build-thaum-'));
  const { src, neiDir, out } = fixture(root);
  mkdirSync(out);
  writeFileSync(join(out, 'stale.json'), 'old');
  const stats = buildThaum(src, out, neiDir, { A: 'Our own words.' });
  const index = json(out, 'index.json');
  assert.equal(index.format, FORMAT);
  assert.deepEqual(index.tabs[1], { key: 'TWO', name: 'Second', bounds: [0, 0, 1, 1] });
  assert.deepEqual(index.aspects, [{ tag: 'aqua', name: 'Aqua', color: '#00f' }, { tag: 'ignis', name: 'Ignis', color: '#f00', parts: ['aqua', 'aqua'] }]);
  assert.deepEqual(index.research, [
    { key: 'A', tab: 0, at: [2, -1], name: '§lEntry A', icon: `mod:jar@0#${sha(JAR)}`, parents: [1], flags: ['round'], complexity: 2, aspects: { aqua: 3 }, warp: 1, triggers: { items: ['mod:gem@0'], kills: ['Bat'] }, chunk: 0, pages: 4 },
    { key: 'B', tab: 0, at: [0, 0], name: 'Entry B', mark: 1, chunk: 0, pages: 5 },
    { key: 'EMPTY', tab: 0, at: [3, 0], name: 'Empty' },
    { key: 'COPY', tab: 1, at: [0, 0], name: 'Copy', icon: 'mod:gem@0', from: 'A', chunk: 0, pages: 4 },
    { key: 'COPY2', tab: 1, at: [1, 0], name: 'Copy', from: 'A', chunk: 0, pages: 4 },
  ]);
  const { research, ores: named } = json(out, index.chunks[0]);
  assert.deepEqual(Object.keys(research), ['A', 'B']);
  assert.deepEqual(named, { plankWood: ['mod:plank@32767'] });
  assert.deepEqual(research.A, { words: 'Our own words.', pages: [
    { t: 'text' }, { t: 'crucible', recipes: [place('thaumcraft.alchemy')] },
    { t: 'crafting', recipes: [place('crafting.shaped'), { out: 'mod:wand@0', size: [2, 1], in: [{ ore: 'plankWood' }, null] }] }, { t: 'text', needs: 'B' },
  ] });
  assert.deepEqual(research.B.pages, [
    { t: 'enchant', recipes: [{ id: 7, name: 'Glow', maxLevel: 3, xp: 2, instability: 1, aspects: { aqua: 1 }, components: ['mod:gem@0'] }] },
    { t: 'smelting', recipes: [place('smelting')] },
    { t: 'compound', size: [1, 1, 2], blocks: ['mod:gem@0', null], aspects: { aqua: 1 } },
    // Not registered: the game's one infusion making a wand stands for it.
    { t: 'infusion', recipes: [place('thaumcraft.infusion')] },
    { t: 'crucible', recipes: [place('thaumcraft.alchemy')] },
  ]);
  assert.deepEqual(json(out, 'recipes.json'), {
    'thaumcraft.alchemy': { 0: [['A', 2, 'Entry A'], ['B', 5, 'Entry B']] }, 'crafting.shaped': { 0: [['A', 3, 'Entry A']] }, smelting: { 0: [['B', 2, 'Entry B']] },
    'thaumcraft.infusion': { 0: [['B', 4, 'Entry B']] },
  });
  assert.deepEqual(json(out, 'previews.json'), { tabs: { ONE: 'First', TWO: 'Second' }, research: {
    A: ['Entry A', 'Our own words.', 'ONE'], B: ['Entry B', '', 'ONE'], EMPTY: ['Empty', '', 'ONE'], COPY: ['Copy', 'Our own words.', 'TWO'], COPY2: ['Copy', 'Our own words.', 'TWO'],
  }, aspects: { aqua: 'Aqua', ignis: 'Ignis' } });
  const icons = json(out, 'icons.json');
  assert.equal(icons.A, `mod:jar@0#${sha(JAR)}`);
  assert.equal(icons['essentia/ignis'], `aspectrecipeindex:aspect@0#${sha('{Aspect:"ignis"}')}`);
  assert.ok(!('B' in icons));
  assert.deepEqual([stats.pages, stats.warnings, all(out).length], [9, [], 5]);
  assert.match(report(stats), /- crafting: 1 of 2 matched; other ingredients in NEI: 1\n/);
  assert.match(report(stats), /- infusion: 0 of 1 matched; not registered in the game: 1$/m);
  assert.deepEqual(stats.unregistered, { inNei: [], replaced: ['B#4'], hidden: [] });
  rmSync(root, { recursive: true });
});

test('build: recipes the game hasn\'t registered are its own when NEI has them, else only one NEI recipe for the result stands in', () => {
  const root = mkdtempSync(join(tmpdir(), 'build-thaum-'));
  const { src, neiDir, out } = fixture(root, (b) => {
    const [, crucible, crafting] = b.research[2].pages!;
    (crucible.recipes![0] as { registered?: boolean }).registered = false;
    // The second wand gets the first's recipe, which is there once; nothing makes a gem.
    for (const r of crafting.recipes!) Object.assign(r, { registered: false });
    crafting.recipes!.push({ type: 'crafting', out: item('gem'), size: [1, 1], in: [item('dust')], registered: false } as never);
    // Two infusions make it: no guess.
    b.research[3].pages!.push({ t: 'infusion', recipes: [{ type: 'infusion', out: item('named', { nbt: '{display:{}}' }), in: item('dust'), registered: false }] } as never);
    // One already on the page isn't shown twice.
    b.research[3].pages!.push({ t: 'crucible', recipes: [{ type: 'crucible', out: item('ingot'), catalyst: item('gem'), registered: false }, { ...b.research[3].pages![4].recipes![0] }] } as never);
  });
  const stats = buildThaum(src, out, neiDir);
  const { research } = json(out, json(out, 'index.json').chunks[0]);
  assert.deepEqual(research.A.pages[1].recipes, [place('thaumcraft.alchemy')]);
  assert.deepEqual(research.A.pages[2].recipes, [place('crafting.shaped')]);
  assert.deepEqual(research.B.pages.slice(5).map((p: { recipes: unknown }) => p.recipes), [[], [place('thaumcraft.alchemy')]]);
  assert.deepEqual(stats.unregistered, { inNei: ['A#2', 'A#3'], replaced: ['A#3', 'B#4', 'B#7'], hidden: ['A#3', 'B#6'] });
  rmSync(root, { recursive: true });
});

test('quests: research only for an item that all of NEI\'s recipes give to one, on Thaumcraft\'s tabs', () => {
  const tabs = ['thaumcraft.infusion', 'thaumcraft.alchemy', 'crafting.shaped'];
  const shownIn: ShownIn = {
    'thaumcraft.infusion': { 0: [['A', 2, 'Entry A']], 1: [['A', 3, 'Entry A']], 2: [['B', 1, 'Entry B']], 3: [['A', 1, 'Entry A'], ['B', 1, 'Entry B']] },
    'thaumcraft.alchemy': { 0: [['A', 4, 'Entry A']] }, 'crafting.shaped': { 0: [['A', 5, 'Entry A']] },
  };
  const makes: Record<string, NeiIndexShard[string]> = {
    'm:one@0': { m: [[0, [0]]] }, 'm:two@0': { m: [[0, [0, 1]], [1, [0]]] }, 'm:other@0': { m: [[0, [2]]] },
    'm:both@0': { m: [[0, [0, 2]]] }, 'm:shared@0': { m: [[0, [3]]] }, 'm:unlisted@0': { m: [[0, [0, 9]]] }, 'm:plain@0': { m: [[2, [0]]] }, 'm:mixed@0': { m: [[0, [0]], [2, [0]]] },
    'm:also@0': { m: [[0, [0]]], gm: ['m:x@0'] }, 'm:used@0': { u: [[0, [0]]] },
  };
  const shard = () => makes as NeiIndexShard;
  const of = (ref: object) => researchFor({ id: '', dmg: 0, n: 1, ...ref }, shard, tabs, shownIn)?.join() ?? null;
  assert.deepEqual(['m:one', 'm:two', 'm:other'].map((id) => of({ id })), ['A,2,Entry A', 'A,2,Entry A', 'B,1,Entry B']);
  for (const id of ['both', 'shared', 'unlisted', 'plain', 'mixed', 'also', 'used', 'gone']) assert.equal(of({ id: `m:${id}` }), null, id);
  // NEI's index can't tell these apart.
  for (const more of [{ ore: 'x' }, { dmg: 32767 }, { k: 'm:one@0#12345678' }, { nbt: { a: 1 } }]) assert.equal(of({ id: 'm:one', ...more }), null);

  const quest = (id: string, tasks: TaskData[], rewards: TaskData[] = []) => ({ id, tasks, rewards });
  const asks = (type: string, ...ids: string[]) => ({ type, requiredItems: ids.map((id) => ({ id, dmg: 0, n: 1 })) });
  const quests = [
    quest('q1==', [asks('bq_standard:retrieval', 'm:one', 'm:two', 'm:other', 'm:both')]),
    quest('q2==', [asks('bq_standard:optional_retrieval', 'm:one'), { type: 'bq_standard:checkbox' }]),
    quest('q3==', [], [{ type: 'bq_standard:item', rewards: [{ id: 'Thaumcraft:ItemThaumonomicon', dmg: 0, n: 1 }] }, { type: 'x', rewards: 'odd' }]),
  ];
  assert.deepEqual(questResearch(Object.fromEntries(quests.map((q) => [q.id, q])), shard, tabs, shownIn), {
    'q1==': [['A', 'Entry A', 2], ['B', 'Entry B', 1]], 'q3==': [['', 'Thaumonomicon', 0]],
  });
});

test('build: the quests\' links are written when there is a questbook, and only warned of when they can\'t be', () => {
  const root = mkdtempSync(join(tmpdir(), 'build-thaum-'));
  const { src, neiDir, out } = fixture(root);
  const questbook = join(root, 'questbook.json');
  writeFileSync(questbook, JSON.stringify({ quests: { q: { id: 'q', tasks: [{ type: 'bq_standard:retrieval', requiredItems: [{ id: 'Mod:Ingot', dmg: 0, n: 1 }] }], rewards: [] } } }));
  const without = buildThaum(src, out, neiDir, {}, questbook);
  assert.ok(without.quests === null && without.warnings.some((w) => /^no links from quests/.test(w)) && existsSync(join(out, 'index.json')) && !existsSync(join(out, 'quests.json')));
  mkdirSync(join(neiDir, 'index'));
  const h = json(neiDir, 'handlers.json').handlers.findIndex((x: NeiHandler) => x.id === 'thaumcraft.alchemy');
  writeFileSync(join(neiDir, 'index', `${shardOf('Mod:Ingot@0')}.json`), JSON.stringify({ 'Mod:Ingot@0': { m: [[h, [0]]] } }));
  // Its recipe is on two research's pages; with the other one gone it is sure.
  assert.equal(buildThaum(src, out, neiDir, {}, questbook).quests, 0);
  const one = fixture(root, (b) => void b.research[3].pages!.pop());
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('build-thaum.ts', import.meta.url)), one.src, one.out, '--quests', questbook, one.neiDir], { encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^- 1 quests link to it$/m);
  assert.deepEqual(json(out, 'quests.json'), { q: [['A', 'Entry A', 2]] });
  rmSync(root, { recursive: true });
});

test('build: with the addons\' texts, only those with a mod that allows it, and the notice', () => {
  const root = mkdtempSync(join(tmpdir(), 'build-thaum-'));
  const { src, neiDir, out } = fixture(root, (b) => {
    Object.assign(b, { pageText: true, sources: { Open: { name: 'Open Mod', version: '1', license: 'Free' }, Unused: { name: 'Unused Mod' } }, leftOut: { Shut: 'Shut Mod' } });
    Object.assign(b.research[2], { about: { lang: 'tc.research_text.A', text: '§oAn open line', by: 'Open' }, pages: [
      { t: 'text', lang: 'tc.research_page.A.1', text: 'Open text.<BR>More.', by: 'Open', needs: 'B' },
      { t: 'text', withheld: 'Shut' }, { t: 'text', withheld: 'unknown' }, { t: 'text', lang: 'tc.research_page.A.4' },
      // None of these should ever come; none may get through.
      { t: 'text', text: TEXT }, { t: 'text', text: TEXT, by: 'Shut' }, { t: 'text', text: TEXT, by: 'Open', withheld: 'Shut' }, { t: 'text', text: TEXT, by: 'constructor' },
    ] });
    Object.assign(b.research[3], { about: { withheld: 'Shut', text: TEXT } });
  });
  assert.throws(() => buildThaum(src, out, neiDir), /no NOTICE/);
  writeFileSync(join(src, 'NOTICE.txt'), 'Whose they are.');
  const stats = buildThaum(src, out, neiDir);
  const index = json(out, 'index.json');
  assert.deepEqual([index.leftOut, index.sources], [{ Shut: 'Shut Mod' }, { Open: { name: 'Open Mod', license: 'Free' } }]);
  // For the credits; a copy has the texts of the one it shows.
  assert.deepEqual(index.research.map((r: { by?: string[] }) => r.by), [['Open'], undefined, undefined, ['Open'], ['Open']]);
  assert.deepEqual(index.research.map((r: { about?: string }) => r.about), ['§oAn open line', undefined, undefined, '§oAn open line', '§oAn open line']);
  assert.deepEqual(json(out, index.chunks[0]).research.A.pages, [
    { t: 'text', needs: 'B', text: 'Open text.<BR>More.' }, { t: 'text', out: 'Shut' }, { t: 'text', out: 'unknown' }, { t: 'blank' },
    { t: 'text' }, { t: 'text' }, { t: 'text', out: 'Shut' }, { t: 'text' },
  ]);
  assert.deepEqual(json(out, 'previews.json').research.COPY, ['Copy', 'An open line', 'TWO']);
  assert.equal(readFileSync(join(out, 'NOTICE.txt'), 'utf8'), 'Whose they are.');
  assert.deepEqual([stats.told, stats.untold], [2, 7]);
  for (const f of all(out)) assert.doesNotMatch(readFileSync(join(out, f), 'utf8'), /Made-up page text|tc\.research/, f);
  rmSync(root, { recursive: true });
});

test('build: our summaries stand for left-out pages, the pack\'s own texts are shown and credited, and stale ones are warned of', () => {
  const root = mkdtempSync(join(tmpdir(), 'build-thaum-'));
  const { src, neiDir, out } = fixture(root, (b) => {
    Object.assign(b, { pageText: true, sources: { Open: { name: 'Open Mod' }, [PACK]: { name: 'Pack Core' } }, leftOut: { Shut: 'Shut Mod' } });
    Object.assign(b.research[2], { pages: [
      { t: 'text', withheld: 'Shut' }, { t: 'text', withheld: 'unknown' }, { t: 'text', text: 'Open text.', by: 'Open' }, { t: 'text', withheld: 'Shut' },
    ] });
  });
  writeFileSync(join(src, 'NOTICE.txt'), 'Whose they are.');
  const summaries = { pages: { A: { 1: 'Our summary.', 3: 'Not for a shown page.', 4: 'Not used: the pack has its own.' }, NOBODY: { 1: 'Gone.' } }, pack: { A: { 4: 'The pack\'s text.' } } };
  const stats = buildThaum(src, out, neiDir, {}, undefined, false, summaries);
  const index = json(out, 'index.json');
  assert.deepEqual(json(out, index.chunks[0]).research.A.pages, [
    { t: 'text', out: 'Shut', sum: 'Our summary.' }, { t: 'text', out: 'unknown' }, { t: 'text', text: 'Open text.' }, { t: 'text', text: 'The pack\'s text.' },
  ]);
  assert.deepEqual(index.research[0].by, ['Open', PACK]);
  assert.deepEqual(Object.keys(index.sources), ['Open', PACK]);
  assert.deepEqual([stats.summed, stats.packed, stats.told, stats.untold], [1, ['A#4'], 2, 2]);
  assert.deepEqual(stats.warnings, ['a summary for A#3, which isn\'t a page left out', 'a summary for NOBODY#1, which isn\'t a page left out']);
  assert.match(report(stats), /2 more only marked: 1 of those with our own summary; 1 shown as the pack's own text/);
  // Without the core mod among the sources its text isn't shown.
  const { src: bare, neiDir: nei2, out: out2 } = fixture(join(root, 'b'), (b) => {
    Object.assign(b, { pageText: true, sources: { Open: { name: 'Open Mod' } }, leftOut: { Shut: 'Shut Mod' } });
    Object.assign(b.research[2], { pages: [{ t: 'text', withheld: 'Shut' }] });
  });
  writeFileSync(join(bare, 'NOTICE.txt'), 'Whose they are.');
  buildThaum(bare, out2, nei2, {}, undefined, false, { pages: {}, pack: { A: { 1: 'The pack\'s text.' } } });
  assert.deepEqual(json(out2, json(out2, 'index.json').chunks[0]).research.A.pages, [{ t: 'text', out: 'Shut' }]);
  rmSync(root, { recursive: true });
});

test('build: edit data only with --edit and only for shown texts; a withheld text with a key or file fails the book', () => {
  const root = mkdtempSync(join(tmpdir(), 'build-thaum-'));
  const files = [{ mod: 'Open', repo: 'GTNewHorizons/Open', path: 'src/main/resources/assets/open/lang/en_US.lang', ref: '1.0-GTNH' }];
  const setup = (b: ReturnType<typeof made>) => {
    Object.assign(b, { pageText: true, sources: { Open: { name: 'Open Mod' } }, leftOut: { Shut: 'Shut Mod' }, langFiles: files });
    Object.assign(b.research[2], { nameLang: 'tc.research_name.A', nameFile: 0, about: { lang: 'tc.research_text.A', text: 'An open line', by: 'Open', file: 0 }, pages: [
      { t: 'text', lang: 'open.page.A.1', text: 'Open text.', by: 'Open', file: 0, raw: 'Open text.<IMG>x</IMG>' },
      { t: 'text', lang: 'gt.research.page.A', text: 'Made in code.', by: 'Open', code: true },
      { t: 'text', lang: 'open.page.A.3', text: 'Pack text.', by: 'Open' }, { t: 'text', withheld: 'Shut' },
    ] });
  };
  const { src, neiDir, out } = fixture(root, setup);
  writeFileSync(join(src, 'NOTICE.txt'), 'Whose they are.');
  buildThaum(src, out, neiDir);
  assert.equal(existsSync(join(out, 'edit.json')), false);
  const stats = buildThaum(src, out, neiDir, {}, undefined, true);
  assert.deepEqual(json(out, 'edit.json'), { v: 1, files, research: { A: {
    name: ['tc.research_name.A', 0], about: ['tc.research_text.A', 0], pages: { 1: ['open.page.A.1', 0, 'Open text.<IMG>x</IMG>'], 2: ['gt.research.page.A'] },
  } } });
  assert.deepEqual(stats.edit, { texts: { Open: 2 }, code: { Open: 1 }, names: { Open: 1 } });
  assert.deepEqual(stats.warnings, []);
  assert.match(report(stats), /edit\.json .+: 2 texts and 1 names in lang files, 1 texts made in code/);
  const odd = fixture(join(root, 'odd'), (b) => (setup(b), void Object.assign(b.research[2].pages![0], { raw: 'Other words.' })));
  writeFileSync(join(odd.src, 'NOTICE.txt'), 'Whose they are.');
  assert.deepEqual(buildThaum(odd.src, odd.out, odd.neiDir, {}, undefined, true).warnings, ['A#1: shown text isn\'t its lang value with a tag or blanks filled']);
  for (const f of all(out)) if (f !== 'edit.json') assert.doesNotMatch(readFileSync(join(out, f), 'utf8'), /open\.page|tc\.research|gt\.research|src\/main|<IMG>/, f);
  const bad: ((b: ReturnType<typeof made>) => void)[] = [
    (b) => void (b.research[2].pages![3] = { t: 'text', withheld: 'Shut', lang: 'shut.page' } as never),
    (b) => void (b.research[2].pages![3] = { t: 'text', withheld: 'unknown', raw: 'Shut words' } as never),
    (b) => void (b.research[3].about = { withheld: 'Shut', file: 0 } as never),
    (b) => void Object.assign(b.research[2].pages![0], { by: 'Shut' }),
    (b) => void Object.assign(b.research[2].pages![0], { file: 3 }),
    (b) => void Object.assign(b, { langFiles: [{ ...files[0], mod: 'Thaumcraft' }] }),
    (b) => void Object.assign(b, { langFiles: [{ ...files[0], mod: 'Shut' }] }),
    (b) => void Object.assign(b, { langFiles: [{ ...files[0], path: '../secret.lang' }] }),
  ];
  bad.forEach((change, i) => {
    const f = fixture(join(root, `bad${i}`), (b) => (setup(b), change(b)));
    writeFileSync(join(f.src, 'NOTICE.txt'), 'Whose they are.');
    assert.throws(() => buildThaum(f.src, f.out, f.neiDir, {}, undefined, true), /withheld|not shown|unknown lang file|lang file 0/, String(i));
    // Without --edit only a withheld text with its key or file fails the book.
    if (i < 3) assert.throws(() => buildThaum(f.src, f.out, f.neiDir), /withheld/, String(i));
    else {
      buildThaum(f.src, f.out, f.neiDir);
      assert.ok(existsSync(join(f.out, 'index.json')) && !existsSync(join(f.out, 'edit.json')), String(i));
    }
  });
  const loose = [{ ...files[0], path: 'src/main/resources/assets/open/lang/en_us.lang', ref: '1.0 build 5' }];
  const ok = fixture(join(root, 'loose'), (b) => (setup(b), void Object.assign(b, { langFiles: loose })));
  writeFileSync(join(ok.src, 'NOTICE.txt'), 'Whose they are.');
  buildThaum(ok.src, ok.out, ok.neiDir, {}, undefined, true);
  assert.deepEqual(json(ok.out, 'edit.json').files, loose);
  rmSync(root, { recursive: true });
});

test('build: no page text, text keys or picture names from an export without texts, and one that doesn\'t say is refused', () => {
  const root = mkdtempSync(join(tmpdir(), 'build-thaum-'));
  const { src, neiDir, out } = fixture(root);
  buildThaum(src, out, neiDir);
  for (const f of all(out)) assert.doesNotMatch(readFileSync(join(out, f), 'utf8'), /Made-up page text|tc\.research|textures|\.png/, f);
  assert.deepEqual(readdirSync(out).sort(), ['icons.json', 'index.json', 'pages', 'previews.json', 'recipes.json']);
  assert.equal('leftOut' in json(out, 'index.json'), false);
  const bad = fixture(root, (b) => void (b.pageText = undefined));
  assert.throws(() => buildThaum(bad.src, bad.out, bad.neiDir), /page text/);
  rmSync(root, { recursive: true });
});

test('build: without NEI recipes every recipe is kept as it is, and odd data gives warnings', () => {
  const root = mkdtempSync(join(tmpdir(), 'build-thaum-'));
  const { src, out } = fixture(root, (b) => {
    b.research[1].sameAs = 'COPY';
    b.research[2].parents = ['B', 'GONE'];
    (b.research[3].pages as unknown[]).push({ t: 'picture' });
  });
  const stats = buildThaum(src, out, join(root, 'nowhere'), { NOPE: 'x' });
  const index = json(out, 'index.json');
  assert.deepEqual(index.research[0].parents, [1]);
  assert.deepEqual([index.research[3].from, index.research[3].chunk], [undefined, undefined]);
  const { research } = json(out, index.chunks[0]);
  assert.deepEqual(research.A.pages[1].recipes, [{ out: { item: 'mod:ingot@0', n: 3 }, catalyst: 'mod:dust@0', aspects: { ignis: 4, aqua: 2 } }]);
  assert.deepEqual(research.B.pages[5], { t: 'unknown' });
  assert.deepEqual(json(out, 'recipes.json'), {});
  assert.equal(Object.values(stats.recipes).reduce((a, r) => a + r.matched, 0), 0);
  for (const w of [/^no NEI recipes to match with/, /^our own words name an unknown research: NOPE$/, /^B: page 6 is of an unknown kind$/, /^A: a link to GONE/, /^COPY: a copy of/]) assert.ok(stats.warnings.some((s) => w.test(s)), String(w));
  rmSync(root, { recursive: true });
});

const yml = readFileSync(new URL('../../.github/workflows/build-site.yml', import.meta.url), 'utf8');
const steps = yml.split('- name: ');
const run = (script: string, args: string[], summary: string) =>
  spawnSync(process.execPath, [fileURLToPath(new URL(script, import.meta.url)), ...args, '--summary'], { encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: summary } });

test('build: either book failing leaves nothing of its own behind, says so, and leaves the other', () => {
  const root = mkdtempSync(join(tmpdir(), 'build-thaum-'));
  const { src, neiDir } = fixture(root);
  const books = join(root, 'books'), summary = join(root, 'summary');
  const guide = join(books, 'guide'), thaum = join(books, 'thaumonomicon');
  mkdirSync(guide, { recursive: true });
  writeFileSync(join(guide, 'index.json'), '{}');
  assert.equal(run('build-thaum.ts', [src, thaum, neiDir], summary).status, 0);
  assert.ok(existsSync(join(thaum, 'index.json')));
  assert.match(readFileSync(summary, 'utf8'), /\*\*Thaumonomicon\*\*: 2 tabs, 5 entries/);

  writeFileSync(join(src, 'thaum.json'), '{ cut short');
  const r = run('build-thaum.ts', [src, thaum, neiDir], summary);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^::error title=Thaumonomicon not built::.+$/m);
  assert.match(readFileSync(summary, 'utf8'), /\*\*Thaumonomicon\*\*: not built, so the site has none\. .+/);
  assert.deepEqual([existsSync(thaum), existsSync(join(guide, 'index.json')), existsSync(join(neiDir, 'items.json'))], [false, true, true]);

  mkdirSync(thaum);
  writeFileSync(join(thaum, 'index.json'), '{}');
  assert.equal(run('build-guide.ts', [join(root, 'no-guide'), guide], summary).status, 1);
  assert.deepEqual([existsSync(guide), existsSync(join(thaum, 'index.json'))], [false, true]);
  rmSync(root, { recursive: true });
});

test('build: the site build makes the Thaumonomicon after NEI\'s recipes and goes on without it', () => {
  const at = (name: string) => steps.findIndex((s) => s.startsWith(name));
  assert.ok(at('Build Thaumonomicon data') > at('Build recipe data') && at('Build recipe data') > 0);
  assert.ok(at('List versions') > at('Build Thaumonomicon data'));
  assert.match(steps[at('Build Thaumonomicon data')], /^ +continue-on-error: true$/m);
});

test('our own words are texts by research key', () => {
  const words = JSON.parse(readFileSync(new URL('../thaum-words.json', import.meta.url), 'utf8')) as Record<string, unknown>;
  assert.ok(!Array.isArray(words) && Object.values(words).every((w) => typeof w === 'string' && w));
});
