import { test } from 'node:test';
import assert from 'node:assert/strict';
import { noiseOf, noiseByMod, translate, coverage, checkNames, FORMAT } from './lang-build.mjs';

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
  assert.deepEqual(out.quests, { abc: { name: '石器时代' } });
  assert.deepEqual(out.questLines, { xyz: { name: '第0阶段' } });
  assert.deepEqual(counts, { kept: 6, same: 3, noise: 1, notInEnglish: 1 });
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
