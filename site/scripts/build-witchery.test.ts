import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildWitchery, check, EXPORT, markupItem, readSummaries, report, SUMMARIES, type Summaries } from './build-witchery.ts';
import { argsOf, placeAt, placeFor, readShelf, searchShelf } from '../src/witchery/model.ts';

const i = (item: string, n?: number) => ({ item, ...(n ? { n } : {}) });
const ring = (glyphs: number, chalk: 'ritual' | 'otherwhere' | 'infernal') => ({ glyphs, ritual: 0, otherwhere: 0, infernal: 0, [chalk]: glyphs });
const RAW = {
  format: EXPORT, witcheryVersion: '1', warnings: [],
  distilling: [{ of: [i('a:goo'), null], jars: 2, made: [i('a:oil'), null] }],
  rites: [
    { key: 'witchery.rite.raise', name: 'Rite of Earth', circles: [ring(16, 'ritual')], needs: [{ items: [i('a:cactus')] }, { mob: 'Villager' }, { power: 2000, ticks: 20 }], traits: ['ONLY_AT_NIGHT'] },
    { key: 'witchery.rite.raise', name: 'Rite of Earth', circles: [ring(28, 'infernal'), ring(40, 'otherwhere')], needs: [{ items: [i('a:cactus')] }, { items: [i('a:stone')], optional: true }], traits: [] },
    { key: 'witchery.rite.hex', name: 'Curse of Hex', circles: [], needs: [], traits: [] },
  ],
  infusions: [{ of: [i('a:leaf')], made: i('a:tea', 3), power: 500, hatBonus: 1, familiarType: 2, dimension: 55 }],
  burning: [{ key: 'witchery.brazier.fog', of: [i('a:wood')], ticks: 600, power: true }],
  fetishes: [{ key: 'guard', name: 'Guard', spirits: 3, spectres: 1, banshees: 0, poltergeists: 0 }],
  symbols: [{ key: 'witchery.pott.lux', name: 'Lux', charge: 2, cooldown: 0, curse: false, visible: true, strokes: [0], levels: { 2: [0, 0, 2], 1: [0, 2] } }],
  plants: [{ key: 'rose', name: 'Rose', item: i('a:rose') }],
  biomes: [{ key: 'sand', biomes: ['B', 'A', 'B'] }],
  brewRecipes: [{ made: i('a:chalk'), of: [i('a:goldnew')], power: 1000 }, { made: i('a:odd'), of: [i('a:x')], power: 0 }],
  pages: [
    { book: 'cauldronbook', key: 'level2', name: 'Effect: Level 2', parts: [['stack', 'eye'], ['stack', 'a:melon|3'], ['url', 'harm|middle']] },
    { book: 'cauldronbook', key: 'level2_2', parts: [['stack', 'a:nut'], ['url', 'harm|middle']] },
    { book: 'cauldronbook', key: 'harm', name: 'Effect: Harm', parts: [] },
    { book: 'cauldronbook', key: 'power', parts: [['stack', 'dust']] },
    { book: 'cauldronbook', key: 'goldchalk', name: 'Crafting: Gold Chalk', parts: [['template', 'tcraft stack|0=a:old 1=a:chalk']] },
  ],
};
const WORDS = {
  v: 1, books: { rites: 'Rings.' }, rites: { raise: ['Raise ground', 'Up it goes.'], hex: ['Hex', 'Bad luck.'] }, burning: { fog: ['Fog', 'Mist all around.'] }, vampires: { first: ['Level 1', 'Thirst.'] },
  biomes: { sand: ['Sand', 'minecraft:sand@0'] }, plants: { rose: 'Red.' }, fetishes: { guard: 'Guards.' }, symbols: { lux: 'Light.' }, brews: { harm: 'Hurts.', power: 'More.' }, labels: { power: ['II'] },
} as unknown as Summaries;
function world(run: (src: string, out: string) => void) {
  const root = mkdtempSync(join(tmpdir(), 'witchery-'));
  try {
    mkdirSync(join(root, 'src'));
    writeFileSync(join(root, 'src', 'witchery.json'), JSON.stringify(RAW));
    run(join(root, 'src'), join(root, 'out'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('the build: rites, recipes, symbols and brews, with our own words', () => world((src, out) => {
  const s = buildWitchery(src, out, WORDS), read = (f: string) => JSON.parse(readFileSync(join(out, f), 'utf8')), shelf = readShelf(read('index.json')), { pages } = shelf;
  // Two of the same key are two ways, and lone rites come last.
  assert.deepEqual(pages['rites/raise'].rites, [
    { rings: [{ size: 0, chalk: 'ritual' }], items: ['a:cactus@0'], notes: ['The life of a villager', '2,000 Altar power', 'By night'] },
    { rings: [{ size: 1, chalk: 'infernal' }, { size: 2, chalk: 'otherwhere' }], items: ['a:cactus@0'], optional: ['a:stone@0'] },
  ]);
  assert.deepEqual(shelf.books.find((b) => b.id === 'rites')!.groups, [{ name: 'Curses', pages: ['rites/hex'] }, { name: 'Other rites', pages: ['rites/raise'] }]);
  assert.deepEqual(pages['distilling/0'].crafts, [{ made: ['a:oil@0', null], of: ['a:goo@0', null], notes: ['2 Clay Jars'] }]);
  assert.equal(pages['infusions/0'].item, 'a:tea@0');
  assert.deepEqual(pages['infusions/0'].crafts![0].notes, ['500 Altar power', 'Needs a familiar: toad', 'In the Spirit World']);
  assert.deepEqual([pages['burning/fog'].facts, pages['burning/guard'].facts], [['Burns for 30 seconds', 'Needs Altar power'], ['3 Spirits', '1 Spectre']]);
  assert.deepEqual([pages['symbols/lux'].strokes, pages['biomes/sand'].list], [[[0, 2], [0, 0, 2]], ['A', 'B']]);
  // The effect's items from the level pages; the recipe as the game has it now, not as the book says.
  assert.deepEqual([pages['brews/harm'].name, pages['brews/harm'].brew, pages['brews/harm'].facts], ['Harm', [['minecraft:eye@0', 'a:melon@3'], ['a:nut@0']], ['Takes 2 capacity']]);
  assert.deepEqual(pages['brews/power'].items, [['minecraft:dust@0', 'II']]);
  assert.deepEqual(pages['brews/goldchalk'].crafts, [{ made: ['a:chalk@0'], of: ['a:goldnew@0'], notes: ['1,000 Altar power'] }]);
  assert.deepEqual(pages['brews/crafting'].crafts, [{ made: ['a:odd@0'], of: ['a:x@0'] }]);
  assert.ok(s.without.includes('brews.goldchalk') && !s.without.includes('brews.harm') && !s.unused.length);
  assert.match(report(s), /10 books, .* 3 rites, 4 recipes/);
  assert.deepEqual(read('previews.json').pages['rites/raise'], ['Raise ground', 'Up it goes.']);
  assert.match(readFileSync(join(out, 'NOTICE.txt'), 'utf8'), /all rights reserved/);

  const at = (...args: string[]) => argsOf(placeAt(shelf, args));
  assert.deepEqual([at('rites', 'hex'), at('rites', 'nope'), at('nope', 'hex'), at()], [['rites', 'hex'], ['rites'], [], []]);
  const about = (item: string) => { const p = placeFor(shelf, item); return p && argsOf(p); };
  assert.deepEqual([about('A:rose'), about('a:chalk@0'), about('witchery:bookbiomes2@0'), about('a:none')], [['herbology', 'rose'], ['brews', 'goldchalk'], ['biomes'], null]);
  assert.deepEqual([searchShelf(shelf, 'hex')[0].id, searchShelf(shelf, 'tea', (p) => (p.id === 'infusions/0' ? 'Tea' : p.name)).map((f) => f.id), searchShelf(shelf, ' ')], ['rites/hex', ['infusions/0'], []]);
}));

test('an export of another format is refused, and a summary too close to the mod\'s text is named', () => world((src, out) => {
  assert.equal(markupItem('witchery:ingredient|22'), 'witchery:ingredient@22');
  assert.equal(markupItem('nether_star|29'), 'minecraft:nether_star@0');
  const lang = 'witchery.rite.raise=Rite of Earth{r||Lifts up a tall column of the finest earth.\nwitchery:cauldronbook.harm=[h1 Effect: Harm]Damages a [url=x creature] now.';
  assert.deepEqual(check(lang, WORDS), []);
  assert.match(check(lang, { ...WORDS, rites: { raise: ['X', 'It lifts up a tall column of the finest'] } })[0], /^rites\.raise: 8 words/);
  writeFileSync(join(src, 'witchery.json'), '{"format":"x"}');
  assert.throws(() => buildWitchery(src, out, WORDS), /unknown format/);
  assert.ok(!existsSync(out));
}));

test('our summaries are well formed and hold none of the game\'s codes', () => {
  const raw = readFileSync(SUMMARIES, 'utf8'), words = readSummaries(JSON.parse(raw));
  assert.ok(Object.keys(words.rites).length > 70 && Object.keys(words.brews).length > 120);
  assert.ok(!/§|\{[a-z0-9]\{|\[(br|url|h1)/.test(raw));
  for (const t of [...Object.values(words.brews), ...Object.values(words.rites).map((r) => r[1])]) assert.match(t, /[.!?]$/);
  assert.throws(() => readSummaries({ v: 2 }), /known form/);
});
