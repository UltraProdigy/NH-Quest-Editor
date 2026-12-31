import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { noiseOf, noiseByMod, translate, coverage, checkNames, buildBooks, pageKey, atPath, notShown, FORMAT } from './lang-build.mjs';

const en = {
  'i:gregtech:gt.blockmachines@1': 'Basic Macerator',
  'i:minecraft:stone': 'Stone',
  'i:dreamcraft:ovenglove': 'Cake Glove',
  't:gregtech:gt.blockmachines@1': 'Pulverizing your Ores',
  'f:water': 'Water',
  'h:gt.recipe.macerator': 'Pulverization',
  'ht:gt.recipe.macerator': 'Macerator',
  'qn:abc': 'Stone Age',
  'qd:abc': 'Hit a tree',
  'ln:xyz': 'Tier 0',
  'g:bq_standard.task.retrieval': 'Retrieval Task',
  'g:nei.recipe.shaped': 'Shaped Crafting',
};
const zh = {
  'i:gregtech:gt.blockmachines@1': '基础研磨机',
  'i:minecraft:stone': '石头',
  'i:dreamcraft:ovenglove': '蛋糕手套',
  't:gregtech:gt.blockmachines@1': 'Pulverizing your Ores',
  'f:water': '水',
  'h:gt.recipe.macerator': '研磨',
  'ht:gt.recipe.macerator': 'Macerator',
  'qn:abc': '石器时代',
  'qd:abc': 'Hit a tree',
  'ln:xyz': '第0阶段',
  'i:only:here': 'x',
  'g:bq_standard.task.retrieval': '物品提交任务',
  'g:nei.recipe.shaped': 'Shaped Crafting',
};

test('noise is the union of every boot', () => {
  assert.deepEqual([...noiseOf([['a'], null, { b: ['x', 'y'], a: ['1', '2'] }])].sort(), ['a', 'b']);
});

test('groups noise by kind and mod', () => {
  assert.deepEqual(noiseByMod(new Set(['t:gregtech:gt.blockmachines@1', 't:gregtech:gt.metaitem.01@2', 'i:dreamcraft:ovenglove#{a:1}'])), {
    't:gregtech': 2,
    'i:dreamcraft': 1,
  });
});

test('keeps only text that differs from en_US, sorted into sections', () => {
  const { out, counts } = translate(en, zh, new Set(['i:dreamcraft:ovenglove']), { locale: 'zh_CN' });
  assert.equal(out.format, FORMAT);
  assert.equal(out.locale, 'zh_CN');
  assert.deepEqual(out.items, { 'gregtech:gt.blockmachines@1': '基础研磨机', 'minecraft:stone': '石头' });
  assert.deepEqual(out.tooltips, {});
  assert.deepEqual(out.fluids, { water: '水' });
  assert.deepEqual(out.handlers, { 'gt.recipe.macerator': '研磨' });
  assert.deepEqual(out.tabs, {});
  assert.deepEqual(out.words, { 'bq_standard.task.retrieval': '物品提交任务' });
  assert.deepEqual(out.quests, { abc: { name: '石器时代' } });
  assert.deepEqual(out.questLines, { xyz: { name: '第0阶段' } });
  assert.deepEqual(counts, { kept: 7, same: 4, noise: 1, notInEnglish: 1 });
});

test('coverage counts translated keys per section against English, noise left out', () => {
  const noise = new Set(['i:dreamcraft:ovenglove']);
  const { out } = translate(en, zh, noise);
  const c = coverage(en, out, noise);
  assert.deepEqual(c.items, { translated: 2, of: 2 });
  assert.deepEqual(c.quests, { translated: 1, of: 2 });
  assert.deepEqual(c.tooltips, { translated: 0, of: 1 });
});

test('checks en_US names against the data export', () => {
  const names = { 'gregtech:gt.blockmachines@1': 'Basic Macerator', 'minecraft:stone': 'Smooth Stone', 'dreamcraft:ovenglove': 'Pizza Glove', 'f:water': 'Water', 'not:dumped': 'x' };
  const r = checkNames(en, names, new Set(['i:dreamcraft:ovenglove']));
  assert.equal(r.shared, 3);
  assert.deepEqual(r.differ, [['i:minecraft:stone', 'Stone', 'Smooth Stone']]);
});

function guideFixture(root, locale, pages, files) {
  const g = path.join(root, locale, 'books', 'guide');
  for (const [f, data] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(g, f)), { recursive: true });
    fs.writeFileSync(path.join(g, f), data);
  }
  const entries = [];
  for (const p of pages) {
    const file = `pages/gtnh/${p.id}.json`;
    fs.mkdirSync(path.join(g, 'pages/gtnh'), { recursive: true });
    fs.writeFileSync(path.join(g, file), JSON.stringify(p));
    entries.push({ id: `gtnh:${p.id}`, guide: 'gtnh:guide', file, title: p.title });
  }
  fs.writeFileSync(path.join(g, 'guide.json'), JSON.stringify({ format: 'f', language: locale.toLowerCase(), pages: entries, warnings: ['x'] }));
}

test('books: keeps the guide pages unlike en_US, item names and language aside, with only their own files', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lang-books-test-'));
  const out = path.join(root, 'out');
  fs.mkdirSync(out);
  const ref = (name) => ({ type: 'mdxJsxFlowElement', name: 'ItemLink', ref: { item: 'minecraft:stone', name } });
  guideFixture(root, 'en_US', [
    { id: 'a', language: 'en_us', title: 'A', tree: { children: [ref('Stone')] } },
    { id: 'b', language: 'en_us', title: 'B', tree: { children: [{ type: 'image', asset: 'assets/1.png' }, { type: 'image', asset: 'assets/2.png' }] } },
  ], { 'assets/1.png': 'one', 'assets/2.png': 'two' });
  guideFixture(root, 'zh_CN', [
    { id: 'a', language: 'en_us', title: 'A', tree: { children: [ref('石头')] } },
    { id: 'b', language: 'zh_cn', title: '乙', tree: { children: [{ type: 'image', asset: 'assets/1.png' }, { type: 'image', asset: 'assets/3.png' }] } },
  ], { 'assets/1.png': 'one', 'assets/3.png': 'three' });
  const res = buildBooks(root, 'zh_CN', out);
  assert.deepEqual(res.guide, { pages: 1, of: 2, translated: 1, assets: 1, assetBytes: 5 });
  assert.equal(res.file, 'lang.zh_CN.books.tar.gz');
  const x = path.join(root, 'x');
  fs.mkdirSync(x);
  execFileSync('tar', ['-xzf', path.join(out, res.file), '-C', x]);
  const index = JSON.parse(fs.readFileSync(path.join(x, 'guide/guide.json'), 'utf8'));
  assert.deepEqual(index.pages.map((p) => p.id), ['gtnh:b']);
  assert.equal(index.language, 'zh_cn');
  assert.equal(index.warnings, undefined);
  assert.ok(fs.existsSync(path.join(x, 'guide/pages/gtnh/b.json')));
  assert.ok(!fs.existsSync(path.join(x, 'guide/pages/gtnh/a.json')));
  assert.deepEqual(fs.readdirSync(path.join(x, 'guide/assets')), ['3.png']);
  fs.rmSync(root, { recursive: true, force: true });
});

test('a guide page key ignores language and ref names only', () => {
  const a = { language: 'en_us', tree: { ref: { item: 'x', name: 'X' }, name: 'Tag' } };
  assert.equal(pageKey(a), pageKey({ ...a, language: 'zh_cn', tree: { ref: { item: 'x', name: '叉' }, name: 'Tag' } }));
  assert.notEqual(pageKey(a), pageKey({ ...a, tree: { ref: { item: 'x', name: 'X' }, name: 'Other' } }));
  const fm = { frontmatter: { author: 'A', date: 'D', categories: ['Q'] }, tree: [1, 2] };
  assert.equal(pageKey(fm), pageKey({ tree: [1, 2], frontmatter: { date: 'D', categories: ['Q'], author: 'A' } }));
  assert.notEqual(pageKey(fm), pageKey({ ...fm, tree: [2, 1] }));
});

test('books: Thaumonomicon and Lexica texts only where the English book shows one, else the book is left out', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lang-books-test-'));
  const out = path.join(root, 'out');
  fs.mkdirSync(out);
  const put = (f, v) => {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), JSON.stringify(v));
  };
  put('en_US/books/thaum/thaum.json', { research: [{ key: 'A', about: { withheld: 'Thaumcraft' } }, { key: 'B', pages: [{ text: 'Hi', by: 'EMT' }] }] });
  put('en_US/books/lexica/lexica.json', { entries: [{ key: 'e', pages: [{ text: 'Flowers' }, { withheld: true }] }] });
  put('zh_CN/books/thaum/thaum.lang.json', { texts: { 'research/B/pages/0': '嗨' }, names: { 'research/A/name': '甲' } });
  put('en_US/books/tinker/tinker.json', { books: [{ key: 'diary', pages: [{ type: 'text', text: { lang: 'a', text: 'Day one' } }] }] });
  put('zh_CN/books/tinker/tinker.lang.json', { texts: { 'books/diary/pages/0/text': '第一天' }, names: {} });
  put('zh_CN/books/lexica/lexica.lang.json', { texts: { 'entries/e/pages/0': '花', 'entries/e/pages/1': '神秘' }, names: {} });
  put('zh_CN/books/info.json', {});
  const res = buildBooks(root, 'zh_CN', out);
  assert.deepEqual(res.thaum, { texts: 1, names: 1 });
  assert.equal(res.lexica, undefined);
  assert.deepEqual(res.tinker, { texts: 1, names: 0 });
  assert.match(res.warnings.join('\n'), /lexica left out, 1 text/);
  const x = path.join(root, 'x');
  fs.mkdirSync(x);
  execFileSync('tar', ['-xzf', path.join(out, res.file), '-C', x]);
  assert.deepEqual(fs.readdirSync(x).sort(), ['thaum.json', 'tinker.json']);
  assert.equal(notShown({ research: [{ key: 'A', about: { withheld: 'Thaumcraft' } }] }, { texts: { 'research/A/about': '神秘' } }).length, 1);
  assert.equal(atPath({ pages: [{ text: 'a' }, { text: 'b' }] }, 'pages/1').text, 'b');
  fs.rmSync(root, { recursive: true, force: true });
});
