// The translations' build on made-up data: keys, the split per tab, the books only where English shows a text,
// the stale guard, the index and a build without any lang data.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import sharp from 'sharp';
import { buildGuide } from './build-guide.ts';
import { buildLang, langKey, lexicaOverlay, plainKey, questTexts, textsFor, thaumOverlay, type LangFile } from './build-lang.ts';

const hash = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 8);

test('keys: the site\'s and the lang file\'s meet in lower case, without @0, NBT by its hash', () => {
  assert.equal(plainKey('IC2:blockRubWood@0'), 'ic2:blockrubwood');
  assert.equal(plainKey('IC2:itemCable@3'), 'ic2:itemcable@3');
  assert.equal(plainKey(`AWWayofTime:blockCrystalBelljar@0#${hash('{a:1}')}`), `awwayoftime:blockcrystalbelljar#${hash('{a:1}')}`);
  assert.equal(plainKey('fluid:water'), 'fluid:water');
  assert.equal(langKey('awwayoftime:blockcrystalbelljar#{a:1}'), `awwayoftime:blockcrystalbelljar#${hash('{a:1}')}`);
  assert.equal(langKey('ic2:itemcable@3'), 'ic2:itemcable@3');
});

test('texts: only what differs from English; a stack with NBT the file doesn\'t name takes its item\'s text when English names both alike', () => {
  const keys = ['A:b@0', 'A:b@0#ffffffff', 'A:b@0#eeeeeeee', `A:b@0#${hash('{x:1}')}`, 'A:same@0', 'A:none@0', 'fluid:water'];
  const en: Record<string, string> = { 'A:b@0': 'Bee', 'A:b@0#ffffffff': 'Bee', 'A:b@0#eeeeeeee': 'Named Bee', [`A:b@0#${hash('{x:1}')}`]: 'Bee', 'A:same@0': 'Same', 'A:none@0': 'None', 'fluid:water': 'Water' };
  const out = textsFor(keys, (k) => en[k], { 'a:b': 'Biene', 'a:b#{x:1}': 'Besondere Biene', 'a:same': 'Same' }, { water: 'Wasser' });
  assert.deepEqual(out, { 'A:b@0': 'Biene', 'A:b@0#ffffffff': 'Biene', [`A:b@0#${hash('{x:1}')}`]: 'Besondere Biene', 'fluid:water': 'Wasser' });
});

test('quests: ids padded as the questbook writes them, unchanged texts left out', () => {
  const en = new Map([['AAAAAAAAAAAAAAAAAAAH5A==', { name: 'Box', desc: 'A box' }], ['q-1_AAAAAAAAAAAAAAAAAA==', { name: 'Q', desc: 'D' }]]);
  assert.deepEqual(questTexts({ AAAAAAAAAAAAAAAAAAAH5A: { name: 'Kiste', desc: 'A box' }, 'q-1_AAAAAAAAAAAAAAAAAA': { name: 'Q', desc: 'D' }, gone: { name: 'x' } }, en),
    { 'AAAAAAAAAAAAAAAAAAAH5A==': { name: 'Kiste' } });
});

/** A built Thaumonomicon: one research with a shown text and a withheld one, a copy on another tab, an enchantment. */
const thaumBuilt = () => {
  const chunks: Record<string, unknown> = {
    'pages/c0.json': { research: { R: { pages: [{ t: 'text', text: 'Shown' }, { t: 'text', out: 'Thaumcraft' }, { t: 'enchant', recipes: [{ id: 7, name: 'Repair' }] }] } } },
  };
  return {
    index: {
      chunks: ['pages/c0.json'],
      tabs: [{ key: 'BASICS', name: 'Basics' }],
      research: [{ key: 'R', name: 'Res', about: 'Sub', chunk: 0 }, { key: 'R2', name: 'Copy', about: 'Sub', from: 'R', chunk: 0 }, { key: 'W', name: 'Withheld' }],
    },
    chunk: (n: string) => chunks[n] as Record<string, unknown>,
  };
};

test('Thaumonomicon: texts only where the English site shows one, a copy gets its origin\'s subtitle', () => {
  const o = thaumOverlay({
    texts: { 'research/R/pages/0': 'Gezeigt', 'research/R/pages/1': 'Verborgen', 'research/R/about': 'Unter', 'research/W/about': 'Nein', 'research/X/pages/0': 'x' },
    names: { 'tabs/BASICS/name': 'Grundlagen', 'research/R/name': 'Forschung', 'research/W/name': 'Zurückgehalten', 'enchantments/0/name': 'Reparatur', 'enchantments/1/name': 'Nie' },
  }, thaumBuilt(), [7, 8]);
  assert.deepEqual(o.index, {
    tabs: { BASICS: 'Grundlagen' },
    research: { R: { name: 'Forschung', about: 'Unter' }, R2: { about: 'Unter' }, W: { name: 'Zurückgehalten' } },
    enchantments: { 7: 'Reparatur' },
  });
  assert.deepEqual(Object.fromEntries(o.chunks), { 'pages/c0.json': { R: { 0: { text: 'Gezeigt' } } } });
  assert.deepEqual([o.texts, o.names, o.skipped], [2, 4, 4]);
});

test('Lexica Botania: names, taglines, page texts, tops and recipe names where English has them', () => {
  const chunks: Record<string, unknown> = { 'pages/l0.json': { entries: { pureDaisy: [{ t: 'text', text: 'Daisy' }, { t: 'crafting', top: 'Top', recipes: [{ name: 'Mana' }] }, { t: 'image' }] } } };
  const o = lexicaOverlay({
    texts: { 'entries/botania.entry.pureDaisy/tagline': 'Gänseblümchen', 'entries/botania.entry.pureDaisy/pages/0': 'Blume', 'entries/botania.entry.pureDaisy/pages/1/top': 'Oben', 'entries/botania.entry.pureDaisy/pages/2': 'Bild' },
    names: { 'categories/botania.category.basics/name': 'Grundlagen', 'entries/botania.entry.pureDaisy/name': 'Reine', 'entries/botania.entry.pureDaisy/from': 'Von', 'entries/botania.entry.pureDaisy/pages/1/recipes/0/name': 'Mana!' },
  }, {
    index: { chunks: ['pages/l0.json'], categories: [{ key: 'basics', name: 'Basics' }], entries: [{ key: 'pureDaisy', name: 'Pure Daisy', tagline: 'Daisy', chunk: 0 }] },
    chunk: (n) => chunks[n] as Record<string, unknown>,
  });
  assert.deepEqual(o.index, { categories: { basics: 'Grundlagen' }, entries: { pureDaisy: { name: 'Reine', tagline: 'Gänseblümchen' } } });
  assert.deepEqual(Object.fromEntries(o.chunks), { 'pages/l0.json': { pureDaisy: { 0: { text: 'Blume' }, 1: { top: 'Oben', recipes: { 0: { name: 'Mana!' } } } } } });
  assert.deepEqual([o.texts, o.names, o.skipped], [3, 3, 2]);
});

// ---------------------------------------------------------------- the whole build

const png = (w: number, h: number, seed: number) => {
  const px = Buffer.alloc(w * h * 4);
  for (let i = 0; i < px.length; i++) px[i] = (i * seed + (i >> 5)) & 255;
  return sharp(px, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
};
const write = (file: string, body: unknown) => {
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};
const guideJson = (pack: string, language: string, pages: unknown[]) => ({
  format: 'nh-quest-editor.books.guide.v1', pack: { version: '0.1.32', sha256: pack }, language, license: 'GTNH-Guide-Pack: CC BY-NC-SA 4.0',
  guides: [{ id: 'gt:guidenh', namespace: 'gt', pages: pages.length }], pages,
});
const tree = (...children: unknown[]) => ({ type: 'root', children });
const pic = (asset: string) => ({ type: 'mdxJsxFlowElement', name: 'img', asset, children: [] });
const text = (value: string) => ({ type: 'paragraph', children: [{ type: 'text', value }] });

const langFile = (locale: string, over: Partial<LangFile> = {}): LangFile => ({
  format: 'nhqe-lang-1', locale, build: 'daily-2026-12-26+920', items: {}, tooltips: {}, fluids: {}, handlers: {}, tabs: {}, quests: {}, questLines: {}, ...over,
});

async function world(root: string, zhPack = 'P') {
  const gd = join(root, 'gd'), data = join(root, 'data');
  // English data as the earlier steps build it.
  write(join(data, 'nei/items.json'), { keys: ['A:b@0', 'A:c@0', 'fluid:water'], names: ['Bee', 'Cee', 'Water'] });
  write(join(data, 'nei/tooltips.json'), { lines: { 0: ['Buzz', '§7Line'], 1: ['Same'] } });
  write(join(data, 'nei/handlers.json'), { handlers: [{ id: 'gt.recipe.macerator', name: 'Macerator' }, { id: 'crafting', name: 'Crafting' }, { id: 'crafting.shaped', name: 'Shaped Crafting' }] });
  write(join(data, 'questbook.json'), { quests: { 'AAAAAAAAAAAAAAAAAAAH5A==': { name: 'Box', desc: 'A box' } }, lines: [{ id: 'AAAAAAAAAAAAAAAAAAAAAA==', name: 'Start', desc: 'Go' }] });
  write(join(data, 'items.json'), { items: { 'A:b@0': { n: 'Bee' } } });
  // The English guide: two pages, a picture each, a scene on one.
  const src = join(gd, 'books/guide');
  write(join(src, 'assets/en.png'), await png(20, 10, 3));
  write(join(src, 'assets/s.snbt'), '{size:[1,1,1,],blocks:[]}');
  write(join(src, 'pages/gt/a.md.json'), { frontmatter: {}, tree: tree(text('Hello'), pic('assets/en.png'), { type: 'mdxJsxFlowElement', name: 'ImportStructure', asset: 'assets/s.snbt', children: [] }) });
  write(join(src, 'pages/gt/b.md.json'), { frontmatter: {}, tree: tree(text('Other'), pic('assets/en.png')) });
  write(join(src, 'guide.json'), guideJson('P', 'en_us', [
    { id: 'gt:a.md', guide: 'gt:guidenh', file: 'pages/gt/a.md.json', title: 'A', navigation: { title: 'A' } },
    { id: 'gt:b.md', guide: 'gt:guidenh', file: 'pages/gt/b.md.json', title: 'B', navigation: { title: 'B', parent: 'gt:a.md' } },
  ]));
  const files = {};
  await buildGuide(src, join(data, 'books/guide'), false, files);
  write(join(gd, 'books/guide-files.json'), files);
  // The lang stage: zh_CN with books, pt_BR without, ru_RU listed but its file isn't there.
  const lang = join(gd, 'lang');
  write(join(lang, 'lang.stages.json'), { build: 'daily-2026-12-26+920', files: { 'lang.zh_CN.json.gz': 'x', 'lang.zh_CN.books.tar.gz': 'x', 'lang.pt_BR.json.gz': 'x', 'lang.ru_RU.json.gz': 'x' } });
  write(join(lang, 'lang.zh_CN.json.gz'), gzipSync(JSON.stringify(langFile('zh_CN', {
    items: { 'a:b': '蜜蜂', 'a:c': 'Cee' }, tooltips: { 'a:b': '嗡嗡\n§7线', 'a:c': 'Same' }, fluids: { water: '水' }, handlers: { 'gt.recipe.macerator': '研磨机', gone: 'x' },
    words: { 'nei.recipe.shaped': '有序合成', 'bq_standard.task.retrieval': '物品提交任务', 'nei.options.inventory.cheatmode': '作弊模式' },
    quests: { AAAAAAAAAAAAAAAAAAAH5A: { name: '盒子' } }, questLines: { AAAAAAAAAAAAAAAAAAAAAA: { name: '开始', desc: 'Go' } },
  }))));
  write(join(lang, 'lang.pt_BR.json.gz'), gzipSync(JSON.stringify(langFile('pt_BR', { items: { 'a:b': 'Abelha' } }))));
  write(join(lang, 'lang.ja_JP.json.gz'), gzipSync(JSON.stringify(langFile('ja_JP', { items: { 'a:b': '蜂' } }))));
  const zh = join(lang, 'zh_CN');
  write(join(zh, 'guide/assets/zh.png'), await png(20, 10, 7));
  write(join(zh, 'guide/assets/zh.snbt'), '{size:[1,1,1,],blocks:[0:{nbt:{Text1:"标志"}}]}');
  write(join(zh, 'guide/pages/gt/a.md.json'), { frontmatter: {}, tree: tree(text('你好'), pic('assets/zh.png'), { type: 'mdxJsxFlowElement', name: 'ImportStructure', asset: 'assets/zh.snbt', children: [] }, pic('assets/en.png')) });
  write(join(zh, 'guide/guide.json'), guideJson(zhPack, 'zh_cn', [{ id: 'gt:a.md', guide: 'gt:guidenh', file: 'pages/gt/a.md.json', title: '甲', navigation: { title: '甲' } }]));
  return { gd, data };
}

test('build: per language and per tab, only what differs, the guide over the English one, the index lists what was built', async () => {
  const root = mkdtempSync(join(tmpdir(), 'build-lang-'));
  const { gd, data } = await world(root);
  const notes: string[] = [];
  const index = (await buildLang(gd, data, notes))!;
  const read = (p: string) => JSON.parse(readFileSync(join(data, 'lang', p), 'utf8'));
  assert.deepEqual(read('index.json'), index);
  assert.equal(index.credit.name, 'GTNH-Translations');
  assert.equal(index.credit.license, 'GPL-3.0');
  assert.deepEqual(index.languages.map((l) => l.code), ['zh_CN', 'pt_BR']);
  assert.match(notes.join('\n'), /ru_RU: not in the game data/);
  assert.ok(!existsSync(join(data, 'lang', 'ja_JP')), 'a language the marker doesn\'t list');
  const zh = index.languages[0];
  assert.deepEqual(zh.parts, ['names', 'tooltips', 'nei', 'words', 'quests', 'guide']);
  assert.deepEqual(zh.counts, { names: [2, 3], tooltips: [1, 2], handlers: [2, 3], words: 2, quests: [1, 1], questLines: [1, 1], guide: 1 });
  assert.deepEqual(read('zh_CN/names.json'), { names: { 'A:b@0': '蜜蜂', 'fluid:water': '水' } });
  assert.deepEqual(read('zh_CN/tooltips.json'), { lines: { 'A:b@0': ['嗡嗡', '§7线'] } });
  // A tab the data build makes itself is named by NEI's word; a word only the game's options use stays out.
  assert.deepEqual(read('zh_CN/nei.json'), { handlers: { 'gt.recipe.macerator': '研磨机', 'crafting.shaped': '有序合成' }, tabs: {} });
  assert.deepEqual(read('zh_CN/words.json'), { words: { 'bq_standard.task.retrieval': '物品提交任务', 'nei.recipe.shaped': '有序合成' } });
  assert.deepEqual(read('zh_CN/quests.json'), { quests: { 'AAAAAAAAAAAAAAAAAAAH5A==': { name: '盒子' } }, lines: { 'AAAAAAAAAAAAAAAAAAAAAA==': { name: '开始' } }, items: { 'A:b@0': '蜜蜂' } });
  assert.deepEqual(index.languages[1].parts, ['names', 'tooltips', 'nei', 'quests']);
  // The guide: only the translated page; its own picture under the language's dir, found from the English guide's; the English picture
  // and, in place of its own scene, the English page's are the English build's.
  const g = read('zh_CN/guide/index.json');
  assert.deepEqual(g.pages.map((p: { id: string; title: string }) => [p.id, p.title]), [['gt:a.md', '甲']]);
  assert.equal(g.pack.sha256, 'P');
  const en = JSON.parse(readFileSync(join(data, 'books/guide', JSON.parse(readFileSync(join(data, 'books/guide/index.json'), 'utf8')).chunks[0]), 'utf8')).pages['gt:a.md'].tree.children;
  const [t, own, scene, shared] = read(`zh_CN/guide/${g.chunks[0]}`).pages['gt:a.md'].tree.children;
  assert.equal(t.children[0].value, '你好');
  assert.match(own.asset, /^\.\.\/\.\.\/lang\/zh_CN\/guide\/img\/[0-9a-f]{20}\.(png|webp)$/);
  assert.ok(existsSync(join(data, 'books/guide', own.asset)));
  assert.equal(shared.asset, en[1].asset);
  assert.equal(scene.scene, en[2].scene);
  assert.deepEqual(readdirSync(join(data, 'lang/zh_CN/guide/img')).length, 1);
  rmSync(root, { recursive: true });
});

test('build: books of another guide pack are left out, the rest of the language stays', async () => {
  const root = mkdtempSync(join(tmpdir(), 'build-lang-'));
  const { gd, data } = await world(root, 'OTHER');
  const notes: string[] = [];
  const index = (await buildLang(gd, data, notes))!;
  assert.deepEqual(index.languages[0].parts, ['names', 'tooltips', 'nei', 'words', 'quests']);
  assert.match(notes.join('\n'), /zh_CN: books from guide pack OTHER, the English books from P; its books are left out/);
  assert.equal(existsSync(join(data, 'lang/zh_CN/guide')), false);
  rmSync(root, { recursive: true });
});

test('build: without lang data there is no lang dir, and an old one goes', async () => {
  const root = mkdtempSync(join(tmpdir(), 'build-lang-'));
  const data = join(root, 'data');
  write(join(data, 'lang/index.json'), { old: true });
  assert.equal(await buildLang(join(root, 'gd'), data, []), null);
  assert.equal(existsSync(join(data, 'lang')), false);
  // A marker whose every language is broken: none either.
  write(join(root, 'gd/lang/lang.stages.json'), { files: { 'lang.zh_CN.json.gz': 'x' } });
  write(join(root, 'gd/lang/lang.zh_CN.json.gz'), 'not gzip');
  const notes: string[] = [];
  assert.equal(await buildLang(join(root, 'gd'), data, notes), null);
  assert.match(notes[0], /zh_CN: couldn't be built/);
  assert.equal(existsSync(join(data, 'lang')), false);
  rmSync(root, { recursive: true });
});

test('the site\'s overlay: a patch goes over English pages by index, the rest stays; the credit names GTNH-Translations and its licence', async () => {
  const { overlay, overlayPages, langCredit } = await import('../src/lib/langData.ts');
  const en = { pureDaisy: [{ t: 'text', text: 'Daisy' }, { t: 'crafting', top: 'Top', recipes: [{ name: 'Mana', out: 1 }, { name: 'B' }] }], other: [{ text: 'x' }] };
  const out = overlayPages(en, { pureDaisy: { 1: { top: 'Oben', recipes: { 0: { name: 'Mana!' } } } }, gone: { 0: { text: 'y' } } });
  assert.deepEqual(out, { pureDaisy: [{ t: 'text', text: 'Daisy' }, { t: 'crafting', top: 'Oben', recipes: [{ name: 'Mana!', out: 1 }, { name: 'B' }] }], other: [{ text: 'x' }] });
  assert.equal(en.pureDaisy[1].top, 'Top');
  const thaum = overlayPages({ R: { words: 'w', pages: [{ t: 'text', text: 'Shown' }] } }, { R: { 0: { text: 'Gezeigt' } } });
  assert.deepEqual(thaum, { R: { words: 'w', pages: [{ t: 'text', text: 'Gezeigt' }] } });
  assert.equal(overlayPages(en, null), en);
  assert.deepEqual(overlay({ a: 1, b: { c: 2 } }, { b: { d: 3 } }), { a: 1, b: { c: 2, d: 3 } });
  const credit = langCredit({ name: 'GTNH-Translations', url: 'https://u', by: 'its translators', byUrl: 'https://p', license: 'GPL-3.0', licenseUrl: 'https://l' });
  assert.deepEqual(credit.lines[0].map((r) => r.link).filter(Boolean), ['https://u', 'https://l']);
});
