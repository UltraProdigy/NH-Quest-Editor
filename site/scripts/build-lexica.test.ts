// All of the data here is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha } from './book-data.ts';
import type { Shown, ShownIn } from './book-quests.ts';
import { buildLexica, FORMAT, report } from './build-lexica.ts';
import { LexicaRecipes, settleTags, type LexicaRecipe } from './lexica-match.ts';
import { explains, questLexica } from './lexica-quests.ts';
import { shardOf, type NeiHandler, type NeiIndexShard, type NeiItems, type NeiRecipe, type Slot } from '../src/nei/model.ts';
import type { TaskData } from '../src/lib/model.ts';

const WAND = '{color1:0,color2:3}';
const keys = [
  'Botania:Mud@0', 'Botania:Mud@1', 'Botania:Reed@0', 'Botania:Seeds@0', 'Botania:Stone@0', 'Botania:Lily@0', 'Botania:Yeast@0',
  'Botania:Cup@0', `Botania:Cup@0#${sha('{brew:"calm"}')}`, 'Botania:Jug@0', `Botania:Jug@0#${sha('{brew:"calm"}')}`, `Botania:Wand@0#${sha(WAND)}`, 'other:Pearl@0',
];
const [MUD, CLAY, REED, SEEDS, STONE, LILY, YEAST, CUP, CALM_CUP, JUG, CALM_JUG, WANDS, PEARL] = keys.map((_, i) => i);
const items = { format: 2, generatedAt: '', source: { dailyTag: '' }, keys, names: keys, mods: [], modNames: [], icons: [], sheets: [], ore: [['anyMud', [MUD, CLAY]]] } as unknown as NeiItems;

const placed = (out: Slot, inputs: [x: number, y: number, s: Slot][], other: [x: number, y: number, s: Slot][] = [], title?: string): NeiRecipe => ({
  ps: [...inputs.map(([x, y, s]) => ({ x, y, r: 0, s })), { x: 111, y: 21, r: 1, s: out }, ...other.map(([x, y, s]) => ({ x, y, r: 2, s }))],
  ...(title ? { tx: [[title, 41, 30, 0, 0, 0]] as NeiRecipe['tx'] } : {}),
  bg: 1,
});
const brew = (from: number, to: number) => placed(to, [[69, 6, REED], [87, 6, MUD], [39, 42, from]]);
const table: Record<string, { kind: NeiHandler['kind']; recipes: NeiRecipe[] }> = {
  'crafting.shaped': { kind: 'shaped', recipes: [
    { w: 1, g: [REED, { o: 0 }], o: WANDS },
    // The same recipe twice.
    { w: 1, g: [MUD, MUD], o: STONE }, { w: 1, g: [MUD, MUD], o: STONE },
  ] },
  'crafting.shapeless': { kind: 'shapeless', recipes: [{ g: [LILY, REED], o: PEARL }] },
  'botania.petalApothecary': { kind: 'generic', recipes: [placed(LILY, [[73, 23, REED], [73, 87, { i: [MUD, CLAY] }], [73, 39, SEEDS]])] },
  'botania.runicAltar': { kind: 'generic', recipes: [placed({ i: STONE, n: 2 }, [[73, 23, MUD], [73, 39, STONE]])] },
  'botania.manaPool': { kind: 'generic', recipes: [
    placed({ i: MUD, n: 2 }, [[42, 37, REED]], [[10, 37, YEAST]]), placed({ i: MUD, n: 2 }, [[42, 37, REED]]),
    placed(CLAY, [[42, 37, MUD]]), placed(CLAY, [[42, 37, { i: [MUD] }]]),
  ] },
  'botania.elvenTrade': { kind: 'generic', recipes: [placed(PEARL, [[60, 6, STONE]])] },
  'botania.brewery': { kind: 'generic', recipes: [brew(CUP, CALM_CUP), brew(JUG, CALM_JUG)] },
  'botania.lexica': { kind: 'generic', recipes: [placed({ i: LILY, n: 3 }, [], [], '§nThe Pond'), placed(MUD, [], [], '§nReeds'), placed(PEARL, [], [], '§nNobody'), placed(YEAST, [], [], '§nReeds')] },
  extreme: { kind: 'generic', recipes: [placed(PEARL, [[3, 3, MUD], [39, 21, REED]])] },
};
const handlerOf = (id: string, chunks: [number, number][]) => ({ id, name: id, kind: table[id]?.kind ?? 'gt', count: 0, chunks, catalysts: [], height: 65, yShift: 0 }) as NeiHandler;
const ores = { anyMud: [{ item: 'botania:mud@1' }, { item: 'botania:mud' }] };
const nei = new LexicaRecipes(items, Object.entries(table).map(([id, { recipes }]) => ({ handler: handlerOf(id, []), recipes })), ores);
const find = (r: LexicaRecipe) => {
  const m = nei.find(r);
  return 'why' in m ? m.why : m.map((x) => `${x.handler} ${x.recipe}`).join();
};
const item = (name: string, more = {}) => ({ item: `botania:${name}`, ...more });

test('matching: petal and rune recipes without what NEI draws in the middle', () => {
  const petal: LexicaRecipe = { type: 'petal', out: item('lily'), in: [{ ore: 'anyMud' }, item('reed')] };
  assert.equal(find(petal), 'botania.petalApothecary 0');
  assert.equal(find({ ...petal, in: [...petal.in!, item('seeds')] }), 'other ingredients in NEI');
  assert.equal(find({ ...petal, in: [item('mud'), item('reed')] }), 'other ingredients in NEI');
  assert.equal(find({ type: 'rune', out: item('stone', { n: 2 }), in: [item('mud')] }), 'botania.runicAltar 0');
  assert.equal(find({ type: 'rune', out: item('stone'), in: [item('mud')] }), 'other amounts in NEI');
  assert.equal(find({ type: 'rune', out: item('gone'), in: [item('mud')] }), 'nothing in NEI makes it');
  assert.equal(find({ type: 'rune', out: item('gone'), in: [item('mud')], registered: false }), 'removed by the pack');
  assert.equal(find({ type: 'terrasteel', out: item('stone'), in: [item('mud')] }), 'no such tab in NEI');
});

test('matching: mana by its catalyst, brews by their container, trades, and grids', () => {
  const mana: LexicaRecipe = { type: 'mana', out: item('mud', { n: 2 }), in: [item('reed')] };
  assert.equal(find(mana), 'botania.manaPool 1');
  assert.equal(find({ ...mana, with: item('yeast') }), 'botania.manaPool 0');
  assert.equal(find({ ...mana, with: { any: [] } }), 'other ingredients in NEI');
  assert.equal(find({ type: 'mana', out: item('mud@1'), in: [item('mud')] }), 'more than one fits');
  const calm = { nbt: '{brew:"calm"}' };
  const cup: LexicaRecipe = { type: 'brew', out: item('cup', calm), in: [item('mud'), item('reed')], container: item('cup', { nbt: '{}' }) };
  assert.equal(find(cup), 'botania.brewery 0');
  assert.equal(find({ ...cup, out: item('jug', calm), container: item('jug') }), 'botania.brewery 1');
  assert.equal(find({ ...cup, container: item('jug') }), 'other ingredients in NEI');
  assert.equal(find({ type: 'elven', out: { item: 'other:pearl' }, in: [item('stone')] }), 'botania.elvenTrade 0');
  const size = [9, 9], grid = Array.from({ length: 81 }, () => null as LexicaRecipe['out'] | null);
  grid[0] = item('mud');
  grid[11] = item('reed');
  assert.equal(find({ type: 'extreme', out: { item: 'other:pearl' }, size, in: grid.map((x) => x ?? null) }), 'extreme 0');
  // Two that look the same are both it.
  assert.equal(find({ type: 'crafting', out: item('stone'), size: [1, 2], in: [item('mud'), item('mud')] }), 'crafting.shaped 1,crafting.shaped 2');
});

test('tags: the order of one of NEI\'s items, and only of simple tags', () => {
  const nbt = '{color2:3,color1:0}';
  const v = [item('wand', { nbt }), item('mud', { nbt }), item('wand', { nbt: '{a:[1,2],b:1}' })];
  settleTags(v, items);
  assert.deepEqual(v.map((x) => (x as { nbt?: string }).nbt), [WAND, nbt, '{a:[1,2],b:1}']);
});

const TEXT = 'Made-up page text&0 that must never leave the export.', TAGLINE = 'A made-up tagline';
const MAKER = { name: 'Made Up', author: 'Nobody', license: 'None', licenseUrl: 'https://example.com/license', url: 'https://example.com' };
const picture = (content: string) => `pictures/${createHash('sha1').update(content).digest('hex').slice(0, 20)}.png`;
const made = () => ({
  format: 'nh-quest-editor.books.lexica.v1', botaniaVersion: '1', language: 'en_us', pageText: false as unknown,
  categories: [
    { key: 'botania.category.wet', name: 'Wet', icon: 'botania:textures/wet.png', priority: 5 }, { key: 'addon.category.dry', name: 'Dry', icon: 'addon:textures/dry.png', priority: 1 },
  ],
  start: ['botania.entry.pond', 'botania.entry.gone'],
  stations: { petal: item('stone'), alchemy: item('yeast') },
  entries: [
    { key: 'addon.entry.zed', cat: 1, name: 'Zed', type: 'relic', hidden: true, from: '[Some Addon]', pages: [{ t: 'multiblock', lang: 'addon.page.zed0', length: 9, size: [3, 1, 3], blocks: [item('stone', { n: 8 })],
      components: [{ at: [0, 0, 0], block: 'botania:stone', meta: 0 }, { at: [1, 0, -1], block: 'minecraft:glass', meta: 2 }, { at: [2, 0, 0], block: 'botania:stone', meta: 0 }] }] },
    { key: 'botania.entry.reeds', cat: 0, name: 'Reeds', tagline: { lang: 'botania.tagline.reeds', length: 9 }, type: 'alfheim', items: [item('mud', { page: 1 }), item('cup', { page: 9 })], pages: [
      { t: 'text', lang: 'botania.page.reeds0', length: 60, codes: { '&0': 1 } },
      { t: 'mana', lang: 'botania.page.reeds1', length: 9, recipes: [{ out: item('mud', { n: 2 }), in: [item('reed')], mana: 120, with: 'alchemy' }, { out: item('mud'), in: [item('seeds')], mana: 0 }] },
      { t: 'brew', lang: 'botania.page.reeds2', length: 9, top: { lang: 'botania.page.reeds2b', length: 9 }, recipes: [{ brew: 'calm', name: 'Calm', in: [item('reed'), item('mud')], mana: 40, containers: [
        { in: item('cup'), out: item('cup', { nbt: '{brew:"calm"}' }), mana: 40 }, { in: item('jug', { nbt: '{}' }), out: item('jug', { nbt: '{brew:"calm"}' }), mana: 80 }] }] },
      { t: 'shedding', literal: true, length: 1, entity: 'Duck', item: item('yeast') },
    ] },
    { key: 'botania.entry.pond', cat: 0, name: 'The Pond', tagline: { lang: 'botania.tagline.pond', length: 17 }, icon: item('lily', { n: 2 }), type: 'minecraft', first: true, items: [item('lily', { page: 1 })], extra: [item('reed')], pages: [
      { t: 'image', lang: 'botania.page.pond0', length: 9, texture: 'botania:textures/pond.png' },
      { t: 'petal', lang: 'botania.page.pond1', length: 9, recipes: [{ out: item('lily'), in: [item('reed'), { ore: 'anyMud' }] }] },
      { t: 'crafting', lang: 'botania.page.pond2', length: 9, recipes: [] },
      { t: 'rune', lang: 'botania.page.pond3', length: 9, recipes: [{ out: item('stone', { n: 3 }), in: [item('mud')], mana: 9, registered: false }] },
      { t: 'lore', lang: 'botania.page.pond4', length: 60 },
      { t: 'crafting', lang: 'botania.page.pond5', length: 9, recipes: [{ out: item('wand', { nbt: '{color2:3,color1:0}' }), size: [1, 2], in: [item('reed'), { ore: 'anyMud' }] }] },
    ] },
    { key: 'botania.entry.welcome', cat: 0, name: 'Welcome', type: 'minecraft', first: true, pages: [{ t: 'text', lang: 'botania.page.welcome0', length: 60 }] },
    { key: 'botania.entry.algae', cat: 0, name: 'Algae', type: 'minecraft', first: true, pages: [] },
  ],
  ores, warnings: [] as string[],
});
type Made = ReturnType<typeof made>;
function fixture(root: string, change: (b: Made) => void = () => {}) {
  const src = join(root, 'lexica'), neiDir = join(root, 'nei');
  mkdirSync(src, { recursive: true });
  mkdirSync(join(neiDir, 'recipes'), { recursive: true });
  const b = made();
  change(b);
  writeFileSync(join(src, 'lexica.json'), JSON.stringify(b));
  const files: NeiRecipe[][] = [], handlers = [handlerOf('gt.recipe.mixer', [[99, 1]])];
  for (const [id, { recipes }] of Object.entries(table)) handlers.push(handlerOf(id, recipes.map((r) => [files.push([r]) - 1, 1])));
  files.forEach((r, i) => writeFileSync(join(neiDir, 'recipes', `${i}.json`), JSON.stringify({ h: 0, r })));
  writeFileSync(join(neiDir, 'handlers.json'), JSON.stringify({ format: 1, handlers }));
  writeFileSync(join(neiDir, 'items.json'), JSON.stringify(items));
  return { src, neiDir, out: join(root, 'out') };
}
const json = (dir: string, name: string) => JSON.parse(readFileSync(join(dir, name), 'utf8'));
const all = (dir: string) => readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.json')).sort();
const raw = (dir: string) => all(dir).map((f) => [f, readFileSync(join(dir, f), 'utf8')]);
const temp = () => mkdtempSync(join(tmpdir(), 'build-lexica-'));

test('build: entries in Botania\'s order with the items that lead to them, and the book\'s own recipes on their pages', () => {
  const root = temp();
  const { src, neiDir, out } = fixture(root);
  mkdirSync(out);
  writeFileSync(join(out, 'stale.json'), 'old');
  const stats = buildLexica(src, out, neiDir);
  const index = json(out, 'index.json');
  assert.equal(index.format, FORMAT);
  assert.deepEqual(index.categories, [{ key: 'wet', name: 'Wet' }, { key: 'addon.category.dry', name: 'Dry' }]);
  assert.deepEqual([index.start, index.stations], [[2], { petal: 'botania:stone@0', alchemy: 'botania:yeast@0' }]);
  assert.deepEqual(index.entries, [
    { key: 'welcome', cat: 0, name: 'Welcome', type: 'minecraft', first: 1, chunk: 0, pages: 1 },
    { key: 'algae', cat: 0, name: 'Algae', type: 'minecraft', first: 1 },
    { key: 'pond', cat: 0, name: 'The Pond', icon: 'botania:lily@0', type: 'minecraft', first: 1, items: { 'botania:lily@0': 2 }, extra: ['botania:reed@0'], chunk: 0, pages: 6 },
    // A page past the last one leads to the last.
    { key: 'reeds', cat: 0, name: 'Reeds', type: 'alfheim', items: { 'botania:cup@0': 4, 'botania:mud@0': 2 }, chunk: 0, pages: 4 },
    { key: 'addon.entry.zed', cat: 1, name: 'Zed', type: 'relic', hidden: 1, from: '[Some Addon]', chunk: 1, pages: 1 },
  ]);
  const { entries, ores: named } = json(out, index.chunks[0]);
  assert.deepEqual(Object.keys(entries), ['welcome', 'pond', 'reeds']);
  assert.deepEqual(named, { anyMud: ['botania:mud@0', 'botania:mud@1'] });
  assert.deepEqual(entries.pond, [
    { t: 'image' },
    { t: 'petal', recipes: [{ out: 'botania:lily@0', in: ['botania:reed@0', { ore: 'anyMud' }] }] },
    { t: 'crafting', removed: 1 },
    { t: 'rune', recipes: [{ out: { item: 'botania:stone@0', n: 3 }, in: ['botania:mud@0'], mana: 9, removed: 1 }] },
    { t: 'lore' },
    { t: 'crafting', recipes: [{ out: `botania:wand@0#${sha(WAND)}`, size: [1, 2], in: ['botania:reed@0', { ore: 'anyMud' }] }] },
  ]);
  const calm = sha('{brew:"calm"}');
  assert.deepEqual(entries.reeds, [
    { t: 'text' },
    { t: 'mana', recipes: [{ out: { item: 'botania:mud@0', n: 2 }, in: ['botania:reed@0'], mana: 120, with: 'alchemy' }, { out: 'botania:mud@0', in: ['botania:seeds@0'], mana: 0 }] },
    { t: 'brew', recipes: [{ name: 'Calm', in: ['botania:reed@0', 'botania:mud@0'], mana: 40, containers: [
      { in: 'botania:cup@0', out: `botania:cup@0#${calm}`, mana: 40 }, { in: 'botania:jug@0', out: `botania:jug@0#${calm}`, mana: 80 }] }] },
    { t: 'shedding', entity: 'Duck', item: 'botania:yeast@0' },
  ]);
  assert.deepEqual(json(out, index.chunks[1]), { entries: { 'addon.entry.zed': [{
    t: 'multiblock', size: [3, 1, 3], blocks: [{ item: 'botania:stone@0', n: 8 }], parts: { 'botania:stone@0': [0, 0, 0, 2, 0, 0], 'minecraft:glass@2': [1, 0, -1] },
  }] } });
  assert.deepEqual(json(out, 'recipes.json'), {
    'botania.petalApothecary': { 0: [['pond', 2, 'The Pond']] }, 'crafting.shaped': { 0: [['pond', 6, 'The Pond']] },
    'botania.manaPool': { 0: [['reeds', 2, 'Reeds']] }, 'botania.brewery': { 0: [['reeds', 3, 'Reeds']], 1: [['reeds', 3, 'Reeds']] },
    // The last item isn't one the game links, but a page shows it.
    'botania.lexica': { 0: [['pond', 2, 'The Pond']], 1: [['reeds', 2, 'Reeds']], 3: [['reeds', 4, 'Reeds']] },
  });
  assert.deepEqual(json(out, 'previews.json'), { categories: { wet: 'Wet', 'addon.category.dry': 'Dry' }, entries: {
    welcome: ['Welcome', '', 'wet'], algae: ['Algae', '', 'wet'], pond: ['The Pond', '', 'wet'], reeds: ['Reeds', '', 'wet'], 'addon.entry.zed': ['Zed', '', 'addon.category.dry'],
  }, structures: { 'addon.entry.zed': { 1: ['botania:stone@0', 'minecraft:glass@2'] } } });
  assert.deepEqual([stats.pages, stats.texts, stats.untold, stats.empty, stats.explained, all(out).length], [12, 3, 3, 1, [3, 4], 7]);
  assert.deepEqual(json(out, 'icons.json'), { pond: 'botania:lily@0' });
  assert.deepEqual([json(out, 'research.json'), stats.research], [{}, 0]);
  assert.deepEqual(stats.warnings, ['the tutorial names gone, which isn\'t there']);
  assert.match(report(stats), /- mana: 1 of 2 matched; other ingredients in NEI: 1\n/);
  assert.match(report(stats), /- rune: 0 of 1 matched; removed by the pack: 1\n/);
  rmSync(root, { recursive: true });
});

test('build: no text, text keys or picture names in any file while the export has no text', () => {
  const root = temp();
  // Texts without the switch are left out too.
  const { src, neiDir, out } = fixture(root, (b) => {
    Object.assign(b.entries[1].pages[0], { text: TEXT });
    Object.assign(b.entries[2].tagline!, { text: TAGLINE });
  });
  buildLexica(src, out, neiDir);
  for (const [f, text] of raw(out)) assert.doesNotMatch(text, /[Mm]ade-up|botania\.(page|tagline)|addon\.page|"lang"|textures|\.png/, f);
  assert.deepEqual(readdirSync(out).sort(), ['icons.json', 'index.json', 'pages', 'previews.json', 'recipes.json', 'research.json']);
  rmSync(root, { recursive: true });
});

test('build: an entry and a research are linked when name and item are the same, and only then', () => {
  const root = temp();
  const { src, neiDir } = fixture(root), out = join(root, 'books/lexica'), thaum = join(root, 'books/thaumonomicon');
  mkdirSync(thaum, { recursive: true });
  const research = [
    { key: 'POND', name: '§athe pond', icon: 'botania:lily@0' }, { key: 'REEDS', name: 'Reeds', icon: 'botania:mud@0' },
    // Another item, no item, and two of one name.
    { key: 'ZED', name: 'Zed', icon: 'botania:stone@0' }, { key: 'WELCOME', name: 'Welcome' },
  ];
  const links = (list: object[]) => {
    writeFileSync(join(thaum, 'index.json'), JSON.stringify({ research: list }));
    buildLexica(src, out, neiDir);
    return [json(out, 'research.json'), json(out, 'index.json').entries.flatMap((e: { key: string; research?: string }) => (e.research ? [[e.key, e.research]] : []))];
  };
  assert.deepEqual(links(research), [{ POND: [['pond', 'The Pond', 0]], REEDS: [['reeds', 'Reeds', 0]] }, [['pond', 'POND'], ['reeds', 'REEDS']]]);
  assert.deepEqual(links([...research, { key: 'POND2', name: 'The Pond', icon: 'botania:lily@0' }])[1], [['reeds', 'REEDS']]);
  writeFileSync(join(thaum, 'index.json'), '{ cut');
  assert.ok(buildLexica(src, out, neiDir).warnings.some((w) => /^no links to the Thaumonomicon/.test(w)));
  rmSync(root, { recursive: true });
});

test('build: texts and taglines come along when the export has them, without their keys', () => {
  const root = temp();
  const { src, neiDir, out } = fixture(root, (b) => {
    b.pageText = true;
    Object.assign(b, {
      sources: { Botania: { ...MAKER, version: '1' }, Addon: MAKER },
      pictures: { 'botania:textures/gui/frame.png': 'pictures/botania/gui/frame.png', 'botania:textures/wet.png': 'pictures/botania/wet.png', 'botania:textures/gui/lost.png': 'pictures/botania/gui/lost.png', 'x:y.png': '../lexica.json' },
    });
    Object.assign(b.entries[0], { by: 'Addon' });
    Object.assign(b.entries[0].pages[0], { text: 'Zed words', by: 'Addon' });
    Object.assign(b.entries[1].pages[0], { text: TEXT });
    Object.assign(b.entries[1].pages[2], { text: 'Calm caption' });
    Object.assign((b.entries[1].pages[2] as { top: object }).top, { text: 'Calm words' });
    Object.assign(b.entries[1].pages[3], { text: ' ' });
    Object.assign(b.entries[2].pages[0], { text: 'Pond caption', texture: 'botania:textures/wet.png' });
    Object.assign(b.entries[2].tagline!, { text: `&o${TAGLINE}<br>` });
  });
  assert.throws(() => buildLexica(src, out, neiDir), /NOTICE/);
  mkdirSync(join(src, 'pictures/botania/gui'), { recursive: true });
  for (const f of ['gui/frame', 'wet']) writeFileSync(join(src, `pictures/botania/${f}.png`), f);
  writeFileSync(join(src, 'NOTICE.txt'), 'By a made-up maker.');
  const stats = buildLexica(src, out, neiDir);
  const frame = picture('gui/frame'), wet = picture('wet');
  assert.deepEqual(readdirSync(join(out, 'pictures')).map((f) => `pictures/${f}`).sort(), [frame, wet].sort());
  assert.deepEqual([readFileSync(join(out, frame), 'utf8'), readFileSync(join(out, 'NOTICE.txt'), 'utf8')], ['gui/frame', 'By a made-up maker.']);
  assert.deepEqual(stats.warnings.filter((w) => /export/.test(w)), ['botania:textures/gui/lost.png isn\'t in the export', 'x:y.png isn\'t in the export']);
  assert.match(report(stats), /- 2 pictures, 0 KiB; 0 pages/);
  const index = json(out, 'index.json');
  const { entries } = json(out, index.chunks[0]);
  assert.deepEqual([index.entries[2].tagline, index.entries[3].tagline], [`&o${TAGLINE}<br>`, undefined]);
  assert.deepEqual([index.sources, index.pictures], [{ Botania: MAKER, Addon: MAKER }, { frame }]);
  assert.deepEqual(index.categories.map((c: { pic?: string }) => c.pic), [wet, undefined]);
  assert.deepEqual(index.entries.map((e: { by?: string }) => e.by), [undefined, undefined, undefined, undefined, 'Addon']);
  assert.deepEqual(entries.reeds[0], { t: 'text', text: TEXT });
  assert.deepEqual([entries.reeds[2].text, entries.reeds[2].top, entries.reeds[3].text], ['Calm caption', 'Calm words', undefined]);
  assert.deepEqual([entries.pond[0], entries.pond[4]], [{ t: 'image', text: 'Pond caption', pic: wet }, { t: 'lore' }]);
  assert.deepEqual(json(out, 'previews.json').entries.pond, ['The Pond', TAGLINE, 'wet', MAKER.author]);
  assert.deepEqual([stats.texts, stats.untold], [3, 2]);
  for (const [f, text] of raw(out)) assert.doesNotMatch(text, /botania\.(page|tagline)|addon\.page|"lang"|textures/, f);
  rmSync(root, { recursive: true });
});

test('build: edit data only with --edit and only for shown texts; a withheld text with a key or file fails the book', () => {
  const root = temp();
  const files = [{ mod: 'Botania', repo: 'GTNewHorizons/Botania', path: 'src/main/resources/assets/botania/lang/en_US.lang', ref: '1.0-GTNH' }];
  const setup = (b: Made) => {
    b.pageText = true;
    Object.assign(b, { sources: { Botania: MAKER }, langFiles: files });
    Object.assign(b.entries[1], { nameFile: 0 });
    Object.assign(b.entries[1].pages[0], { text: TEXT, file: 0 });
    Object.assign(b.entries[1].pages[2], { text: 'Calm caption', file: 0, raw: 'Calm %d caption' });
    Object.assign((b.entries[1].pages[2] as { top: object }).top, { text: 'Calm words', file: 0 });
    Object.assign(b.entries[2].tagline!, { text: 'Wet', file: 0 });
    Object.assign(b.entries[2].pages[4], { text: 'Pack words', edited: true });
    b.entries[3].pages[0] = { t: 'text', withheld: true } as never;
  };
  const { src, neiDir, out } = fixture(root, setup);
  writeFileSync(join(src, 'NOTICE.txt'), 'By a made-up maker.');
  buildLexica(src, out, neiDir);
  assert.equal(existsSync(join(out, 'edit.json')), false);
  const stats = buildLexica(src, out, neiDir, undefined, true);
  assert.deepEqual(json(out, 'edit.json'), { v: 1, files, entries: {
    reeds: { name: ['botania.entry.reeds', 0], pages: { 1: ['botania.page.reeds0', 0], 3: ['botania.page.reeds2', 0, 'Calm %d caption'], '3.top': ['botania.page.reeds2b', 0] } },
    pond: { tagline: ['botania.tagline.pond', 0] },
  } });
  assert.deepEqual(stats.edit, { texts: { Botania: 4 }, names: { Botania: 1 } });
  for (const [f, text] of raw(out)) if (f !== 'edit.json') assert.doesNotMatch(text, /botania\.(page|tagline)|"lang"|src\/main|%d/, f);
  const bad: ((b: Made) => void)[] = [
    (b) => void (b.entries[3].pages[0] = { t: 'text', withheld: true, lang: 'botania.page.welcome0' } as never),
    (b) => void (b.entries[3].pages[0] = { t: 'text', withheld: true, raw: 'Old words' } as never),
    (b) => void Object.assign(b.entries[1].pages[0], { by: 'Thaumcraft' }),
    (b) => void Object.assign(b.entries[1].pages[0], { file: 2 }),
    (b) => void Object.assign(b, { langFiles: [{ ...files[0], mod: 'Thaumcraft' }] }),
    (b) => void Object.assign(b, { langFiles: [{ ...files[0], mod: 'Other' }] }),
  ];
  bad.forEach((change, i) => {
    const f = fixture(join(root, `bad${i}`), (b) => (setup(b), change(b)));
    writeFileSync(join(f.src, 'NOTICE.txt'), 'By a made-up maker.');
    assert.throws(() => buildLexica(f.src, f.out, f.neiDir, undefined, true), /withheld|not shown|unknown lang file|lang file 0/, String(i));
    // Without --edit only a withheld text with its key or file fails the book.
    if (i < 2) assert.throws(() => buildLexica(f.src, f.out, f.neiDir), /withheld/, String(i));
    else {
      buildLexica(f.src, f.out, f.neiDir);
      assert.ok(existsSync(join(f.out, 'index.json')) && !existsSync(join(f.out, 'edit.json')), String(i));
    }
  });
  const loose = [{ ...files[0], path: 'src/main/resources/assets/botania/lang/en_us.lang', ref: '1.0 build 5' }];
  const ok = fixture(join(root, 'loose'), (b) => (setup(b), void Object.assign(b, { langFiles: loose })));
  writeFileSync(join(ok.src, 'NOTICE.txt'), 'By a made-up maker.');
  buildLexica(ok.src, ok.out, ok.neiDir, undefined, true);
  assert.deepEqual(json(ok.out, 'edit.json').files, loose);
  rmSync(root, { recursive: true });
});

test('build: a text that isn\'t by the entry\'s mod is warned of', () => {
  const root = temp();
  const { src, neiDir, out } = fixture(root, (b) => {
    b.pageText = true;
    Object.assign(b, { sources: { Botania: MAKER, Addon: MAKER } });
    Object.assign(b.entries[1].pages[0], { text: TEXT, by: 'Addon' });
    Object.assign(b.entries[1].pages[1] ?? b.entries[0].pages[0], { text: 'Unlisted words', by: 'Stranger' });
  });
  writeFileSync(join(src, 'NOTICE.txt'), 'By a made-up maker.');
  assert.ok(buildLexica(src, out, neiDir).warnings.includes('reeds: page 1 has a text of Addon, the entry is of Botania'));
  for (const [f, text] of raw(out)) assert.doesNotMatch(text, /Unlisted words/, f);
  rmSync(root, { recursive: true });
});

test('build: the same pack gives the same files, whatever order the game listed things in', () => {
  const root = temp();
  const one = fixture(root);
  buildLexica(one.src, one.out, one.neiDir);
  const before = raw(one.out);
  const two = fixture(root, (b) => {
    b.ores = { anyMud: [...b.ores.anyMud].reverse() };
    b.entries.reverse();
    b.entries.forEach((e) => (e.items as unknown[] | undefined)?.reverse());
  });
  buildLexica(two.src, two.out, two.neiDir);
  assert.deepEqual(raw(two.out), before);
  rmSync(root, { recursive: true });
});

test('build: odd data gives warnings, and an unread recipe isn\'t called removed', () => {
  const root = temp();
  const { src, out } = fixture(root, (b) => {
    (b.entries[1].pages as unknown[]).push({ t: 'unknown', class: 'x.Y', lang: 'botania.page.reeds4' }, { t: 'failed' });
    b.warnings.push('botania.entry.pond page 3 recipe: broke');
  });
  const stats = buildLexica(src, out, join(root, 'nowhere'));
  const index = json(out, 'index.json');
  const { entries } = json(out, index.chunks[0]);
  assert.deepEqual([entries.pond[2], entries.reeds[4], entries.reeds[5]], [{ t: 'crafting' }, { t: 'unknown' }, { t: 'unknown' }]);
  assert.deepEqual([json(out, 'recipes.json'), stats.empty], [{}, 0]);
  for (const w of [/^no NEI recipes to match with/, /^reeds: page 5 is of an unknown kind$/, /^pond: a recipe on page 3 couldn't be read$/]) assert.ok(stats.warnings.some((s) => w.test(s)), String(w));
  const bad = fixture(root, (b) => void (b.entries[1].key = 'botania.entry.pond'));
  assert.throws(() => buildLexica(bad.src, bad.out, bad.neiDir), /same key/);
  rmSync(root, { recursive: true });
});

test('quests: an entry that explains a Botania item, one with all of an item\'s NEI recipes, and the book itself', () => {
  const explained = new Map<string, Shown>([['botania:mud@0', ['reeds', 2, 'Reeds']], [`botania:lily@0#${sha('{type:"pink"}')}`, ['pond', 2, 'The Pond']], ['minecraft:dirt@0', ['pond', 1, 'The Pond']]]);
  const of = (ref: object) => explains({ id: 'Botania:Mud', dmg: 0, n: 1, ...ref }, explained)?.[0] ?? null;
  assert.equal(of({}), 'reeds');
  assert.equal(of({ nbt: {}, k: 'Botania:Mud@0#123456789012' }), 'reeds');
  assert.equal(of({ id: 'Botania:Lily', nbt: { type: 'pink' }, k: 'Botania:Lily@0#123456789012' }), 'pond');
  for (const ref of [{ dmg: 1 }, { dmg: 32767 }, { ore: 'anyMud' }, { k: 'x' }, { nbt: { a: 1 }, k: 'x' }, { nbt: { type: 'pink' }, k: 'x' }, { id: 'minecraft:dirt' }]) assert.equal(of(ref), null, JSON.stringify(ref));

  const tabs = ['botania.manaPool', 'crafting.shaped', 'gt.recipe.mixer'];
  const shownIn: ShownIn = { 'botania.manaPool': { 0: [['pond', 3, 'The Pond']] }, 'crafting.shaped': { 0: [['pond', 4, 'The Pond']], 1: [['reeds', 1, 'Reeds']] } };
  const makes = { 'm:one@0': { m: [[0, [0]], [1, [0]]] }, 'm:two@0': { m: [[1, [0, 1]]] }, 'm:mixed@0': { m: [[0, [0]], [2, [5]]] } } as unknown as NeiIndexShard;
  const asks = (type: string, ...ids: string[]): TaskData => ({ type, requiredItems: ids.map((id) => ({ id, dmg: 0, n: 1 })) });
  const quests = [
    { id: 'q1==', tasks: [asks('bq_standard:retrieval', 'm:one', 'm:two', 'm:mixed', 'Botania:Mud')], rewards: [] },
    { id: 'q2==', tasks: [asks('bq_standard:optional_retrieval', 'Botania:Mud')], rewards: [] },
    { id: 'q3==', tasks: [], rewards: [{ type: 'bq_standard:item', rewards: [{ id: 'Botania:lexicon', dmg: 0, n: 1 }] }] },
  ];
  assert.deepEqual(questLexica(Object.fromEntries(quests.map((q) => [q.id, q])), () => makes, tabs, shownIn, explained), {
    'q1==': [['pond', 'The Pond', 3], ['reeds', 'Reeds', 2]], 'q3==': [['', 'Lexica Botania', 0]],
  });
});

test('build: the quests\' links are written when there is a questbook, and only warned of when they can\'t be', () => {
  const root = temp();
  const { src, neiDir, out } = fixture(root);
  const questbook = join(root, 'questbook.json');
  writeFileSync(questbook, JSON.stringify({ quests: { q: { id: 'q', tasks: [{ type: 'bq_standard:retrieval', requiredItems: [{ id: 'Botania:Lily', dmg: 0, n: 1 }] }], rewards: [] } } }));
  const without = buildLexica(src, out, neiDir, questbook);
  assert.ok(without.quests === null && without.warnings.some((w) => /^no links from quests/.test(w)) && existsSync(join(out, 'index.json')) && !existsSync(join(out, 'quests.json')));
  mkdirSync(join(neiDir, 'index'));
  writeFileSync(join(neiDir, 'index', `${shardOf('Botania:Lily@0')}.json`), '{}');
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('build-lexica.ts', import.meta.url)), src, out, '--quests', questbook, neiDir], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^- 1 quests link to it$/m);
  assert.deepEqual(json(out, 'quests.json'), { q: [['pond', 'The Pond', 2]] });
  rmSync(root, { recursive: true });
});

const yml = readFileSync(new URL('../../.github/workflows/build-site.yml', import.meta.url), 'utf8');
const steps = yml.split('- name: ');
const run = (script: string, args: string[], summary: string) =>
  spawnSync(process.execPath, [fileURLToPath(new URL(script, import.meta.url)), ...args, '--summary'], { encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: summary } });

test('build: any of the three books failing leaves nothing of its own behind, says so, and leaves the others', () => {
  const root = temp();
  const { src, neiDir } = fixture(root);
  const summary = join(root, 'summary');
  const [guide, thaum, lexica] = ['guide', 'thaumonomicon', 'lexica'].map((b) => join(root, 'books', b));
  const quests = join(root, 'questbook.json');
  writeFileSync(quests, '{"quests":{}}');
  for (const b of [guide, thaum]) {
    mkdirSync(b, { recursive: true });
    writeFileSync(join(b, 'index.json'), '{}');
  }
  const there = () => [guide, thaum, lexica].map((b) => existsSync(join(b, 'index.json')));
  assert.equal(run('build-lexica.ts', [src, lexica, neiDir], summary).status, 0);
  assert.match(readFileSync(summary, 'utf8'), /\*\*Lexica Botania\*\*: 2 categories, 5 entries, 12 pages/);
  assert.deepEqual(there(), [true, true, true]);

  // The other two failing leave the Lexica.
  assert.equal(run('build-guide.ts', [join(root, 'none'), guide], summary).status, 1);
  assert.equal(run('build-thaum.ts', [join(root, 'none'), thaum, neiDir], summary).status, 1);
  assert.deepEqual(there(), [false, false, true]);

  for (const b of [guide, thaum]) {
    mkdirSync(b, { recursive: true });
    writeFileSync(join(b, 'index.json'), '{}');
  }
  writeFileSync(join(src, 'lexica.json'), '{ cut short');
  const r = run('build-lexica.ts', [src, lexica, neiDir], summary);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^::error title=Lexica Botania not built::.+$/m);
  assert.match(readFileSync(summary, 'utf8'), /\*\*Lexica Botania\*\*: not built, so the site has none\. .+/);
  assert.deepEqual([there(), existsSync(lexica), existsSync(join(neiDir, 'items.json')), readFileSync(quests, 'utf8')], [[true, true, false], false, true, '{"quests":{}}']);
  rmSync(root, { recursive: true });
});

test('build: the site build makes the Lexica Botania after NEI\'s recipes and goes on without it', () => {
  const step = (name: string) => steps.findIndex((s) => s.startsWith(name));
  assert.ok(step('Build Lexica Botania data') > step('Build recipe data') && step('Build recipe data') > 0);
  assert.ok(step('List versions') > step('Build Lexica Botania data'));
  assert.match(steps[step('Build Lexica Botania data')], /^ +continue-on-error: true$/m);
});
