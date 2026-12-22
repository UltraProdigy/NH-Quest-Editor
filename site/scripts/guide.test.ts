// The guide reader's rules: page addresses, links, the list of pages, and laying pages out.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { argsOf, ancestors, guideRoute, idOf, itemKeyOf, navTree, parseTags, resolveLink, slug, type GuideIndex, type GuideNode } from '../src/guide/model.ts';
import { layoutPage, type Env, type Op } from '../src/guide/layout.ts';

const page = (id: string, more = {}) => ({ id, guide: 'g', chunk: 0, nav: true, ...more });
const index = {
  pages: [
    page('gregtech:index.md', { title: 'GregTech' }),
    page('gregtech:b.md', { parent: 'gregtech:index.md', position: 2, title: 'B' }),
    page('gregtech:multiblocks/a.md', { parent: 'gregtech:index.md', position: 1, title: 'A' }),
    page('gregtech:multiblocks/a--1f.md', { parent: 'gregtech:multiblocks/a.md' }),
    { ...page('gregtech:hidden.md'), nav: undefined },
    page('ae2:index.md', { title: 'AE2', position: -1 }),
  ],
} as unknown as GuideIndex;
const nav = navTree(index);
const exists = (id: string) => nav.byId.has(id);

test('a page and its address name each other', () => {
  for (const id of ['gregtech:index.md', 'gregtech:multiblocks/a.md', 'x:a/index.md']) assert.equal(idOf(argsOf(id)), id);
  assert.deepEqual(argsOf('gregtech:index.md'), ['gregtech']);
  assert.equal(idOf(['gregtech', 'multiblocks', 'a.md']), 'gregtech:multiblocks/a.md');
  assert.equal(guideRoute(argsOf('gregtech:multiblocks/a.md')), '#/guide/gregtech/multiblocks/a');
  assert.equal(guideRoute([]), '#/guide');
});

test('links lead where they do in game', () => {
  const from = 'gregtech:multiblocks/a.md';
  const to = (href: string) => resolveLink(href, from, exists);
  assert.deepEqual(to('../b.md'), { page: 'gregtech:b.md', anchor: undefined });
  assert.deepEqual(to('/b.md#Fuzzy Card'), { page: 'gregtech:b.md', anchor: 'fuzzy-card' });
  assert.deepEqual(to('ae2:index.md'), { page: 'ae2:index.md', anchor: undefined });
  assert.deepEqual(to('#top'), { page: from, anchor: 'top' });
  assert.deepEqual(to('./hv/a.md'), { page: from, anchor: undefined });
  assert.deepEqual(to('https://example.com/x#y'), { url: 'https://example.com/x#y' });
  for (const bad of ['nope.md', 'javascript:alert(1)', '', 'data:text/html,x']) assert.equal(to(bad), null, bad);
});

test('the list of pages goes by position, then title', () => {
  assert.deepEqual(nav.roots.map((p) => p.id), ['ae2:index.md', 'gregtech:index.md']);
  assert.deepEqual(nav.children.get('gregtech:index.md')!.map((p) => p.title), ['A', 'B']);
  assert.deepEqual(ancestors(nav, 'gregtech:multiblocks/a--1f.md'), ['gregtech:multiblocks/a.md', 'gregtech:index.md']);
});

test('tags left as text are read back, and anything else is left alone', () => {
  const got = parseTags('<Row gap="5">\n  <ItemImage id="minecraft:stone:1" scale={2} />text\n</Row>')!;
  assert.equal(got[0].name, 'Row');
  assert.deepEqual(got[0].children!.map((c) => c.name ?? c.value), ['ItemImage', 'text\n']);
  assert.deepEqual(got[0].children![0].attributes, [{ name: 'id', value: 'minecraft:stone:1' }, { name: 'scale', value: '2' }]);
  for (const s of ['int x = 1;', '<Row>', '<a b=c>', '</Row>', '<Row></Column>', '<']) assert.equal(parseTags(s), null, s);
  assert.equal(itemKeyOf('GregTech:gt.metaitem.01:32600'), 'gregtech:gt.metaitem.01@32600');
  assert.equal(itemKeyOf('minecraft:stone:0'), 'minecraft:stone');
  assert.equal(slug('Crafting Storage!'), 'crafting-storage');
});

const env: Env = {
  width: (s) => s.replace(/§./g, '').length * 6,
  convert: (s) => s,
  page: 'gregtech:multiblocks/a.md',
  entry: (id) => nav.byId.get(id),
  children: (id) => nav.children.get(id) ?? [],
  itemName: () => undefined,
};
const t = (value: string): GuideNode => ({ type: 'text', value });
const el = (name: string, children: GuideNode[] = [], attrs: Record<string, unknown> = {}, inline = false): GuideNode => ({
  type: inline ? 'mdxJsxTextElement' : 'mdxJsxFlowElement', name, children, attributes: Object.entries(attrs).map(([k, value]) => ({ name: k, value })),
});
const texts = (ops: Op[]) => ops.flatMap((o) => (o.kind === 'text' ? [o.text] : []));

test('text wraps at the width, and long words break', () => {
  const { ops, height } = layoutPage([el('p', [t('one two three four')])], [], 60, env);
  assert.deepEqual(texts(ops), ['one two', 'three four']);
  assert.ok(height >= 20);
  const long = layoutPage([el('p', [t('x'.repeat(25))])], [], 60, env).ops;
  assert.deepEqual(texts(long).map((s) => s.length), [10, 10, 5]);
});

test('punctuation stays with the word before it across a change of style', () => {
  const { ops } = layoutPage([el('p', [t('aaaa '), el('strong', [t('bbbb')], {}, true), t('. c')])], [], 54, env);
  assert.deepEqual(texts(ops), ['aaaa', '§lbbbb', '. c']);
  assert.equal(ops[1].y, ops[2].y);
});

test('unknown and odd tags show what is in them', () => {
  const got = layoutPage(
    [
      el('Nope', [el('p', [t('inside')])]), el('table'), el('table', [el('tr', [el('td', [t('cell')], { rowspan: '9', colspan: { value: '3' } })])]),
      el('ul', [el('li')]), el('img'), el('pre'), el('Row'), el('GameScene', [el('Block')]), el('blockquote'), {}, el('Latex', [], { formula: 'E=mc^2' }),
    ],
    [], 200, env,
  );
  const all = texts(got.ops).join('|');
  for (const s of ['inside', 'cell', '3D preview', 'E=mc^2']) assert.ok(all.includes(s), s);
  for (const o of got.ops) assert.ok([o.x, o.y, o.w, o.h].every(Number.isFinite), JSON.stringify(o));
});

test('alerts lose their mark and get a title', () => {
  const { ops } = layoutPage([el('blockquote', [el('p', [t('[!WARNING]\nHot')])])], [], 200, env);
  assert.deepEqual(texts(ops), ['§l⚠ Warning', 'Hot']);
});

test('text runs beside a floating picture', () => {
  const pic: GuideNode = { ...el('FloatingImage', [], { align: 'right', displayWidth: '100' }, true), asset: 'img/x.webp', assetSize: [200, 40] };
  const { ops } = layoutPage([el('p', [pic, t('word '.repeat(60))])], [], 300, env);
  const img = ops.find((o) => o.kind === 'pic')!;
  assert.deepEqual([img.x, img.y, img.w, img.h], [200, 0, 100, 20]);
  const lines = ops.filter((o) => o.kind === 'text');
  assert.ok(lines[0].w <= 195);
  assert.ok(lines[lines.length - 1].x === 0 && lines.some((o) => o.w > 200));
});
