// The guide reader's rules: page addresses, links, the list of pages, and laying pages out.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { argsOf, ancestors, guideRoute, idOf, itemKeyOf, navTree, parseTags, resolveLink, slug, type GuideIndex, type GuideNode } from '../src/guide/model.ts';
import { layoutPage, type Env, type Op } from '../src/guide/layout.ts';
import { clickOf, ItemPages, itemId, listOf, questIdOf, questPages, targetOf } from '../src/guide/lookup.ts';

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
  itemPage: (key) => ({ 'x:paged': { page: 'gregtech:b.md' }, 'x:here': { page: 'gregtech:multiblocks/a.md' } })[key] ?? null,
  quest: (id) => (id === 'RLJR8nFySzSaZLeCRsabDg==' ? { name: 'Steam', tip: ['Steam'] } : null),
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

test('a page is found by the items it names, as GuideNH reads item_ids', () => {
  const pages = new ItemPages([
    page('a:plain.md', { ids: ['X:Ore'] }),
    page('a:zero.md', { ids: ['x:ore:0'] }),
    page('a:any.md', { ids: ['x:ore:*', 'x:ore:*'] }),
    page('a:five.md', { ids: ['x:ore:5#Big Ones'] }),
    page('a:some.md', { ids: ['x:part 0-2,7', 'fluid:water'] }),
    page('a:either.md', { ids: ['<x:deep>|x:part !7'] }),
    page('a:regex.md', { ids: ['r/^x:d.*p$/', 'r/(/'] }),
    page('a:old.md', { item_ids: ['x:old@3'] }),
  ]);
  const find = (key: string) => pages.find(key).map((l) => l.page!.slice(2, -3) + (l.anchor ? `#${l.anchor}` : ''));
  assert.deepEqual(find('X:Ore@0'), ['plain', 'zero', 'any']);
  // A bare id names meta 0 first, and any item with it in its id after the exact ones.
  assert.deepEqual(find('x:ore@5#abc'), ['five#big-ones', 'any', 'plain']);
  assert.deepEqual(find('x:orechid'), ['plain']);
  assert.deepEqual(find('x:part@2'), ['some', 'either']);
  assert.deepEqual(find('x:part@7'), ['some']);
  assert.deepEqual(find('x:part@4'), ['either']);
  assert.deepEqual(find('x:deep'), ['either', 'regex']);
  assert.deepEqual(find('x:old@3'), ['old']);
  assert.deepEqual(find('fluid:water'), ['some']);
  assert.deepEqual(find('fluid:x:ore'), []);
  assert.deepEqual(find('y:none'), []);
});

test('several pages open as a list with an address of its own', () => {
  const one = { page: 'a:one.md' };
  assert.equal(targetOf([], 'item', 'x:y'), null);
  assert.equal(targetOf([one], 'item', 'x:y'), one);
  const list = targetOf([one, { page: 'a:two.md' }], 'item', 'X:Y@4#ab')!.page!;
  assert.equal(guideRoute(argsOf(list)), '#/guide/guidenh/item_links/x%3Ay%404');
  assert.deepEqual(listOf(idOf(argsOf(list))), { item: 'x:y@4' });
  const quest = targetOf([one, one], 'quest', 'RLJR8nFySzSaZLeCRsabDg==')!.page!;
  assert.deepEqual(listOf(idOf(argsOf(quest))), { quest: 'RLJR8nFySzSaZLeCRsabDg==' });
  assert.equal(listOf('gregtech:index.md'), null);
  assert.equal(itemId('Mod:Thing@0#12'), 'mod:thing');
});

test('quest ids match the questbook\'s, and quests know their pages', () => {
  const id = 'AAAAAAAAAAAAAAAAAAAA-w==';
  for (const s of [id, 'AAAAAAAAAAAAAAAAAAAA-w', 'AAAAAAAAAAAAAAAAAAAA+w==', '00000000-0000-0000-0000-0000000000fb']) assert.equal(questIdOf(s), id, s);
  const bindings = [{ type: 'betterquesting', id }, { type: 'betterquesting', id }, { type: 'other', id: 'x' }];
  const got = questPages([page('a:one.md', { bindings }), page('a:two.md', { bindings: [{ type: 'betterquesting', id: id.slice(0, -2) }] })]);
  assert.deepEqual([...got], [[id, [{ page: 'a:one.md' }, { page: 'a:two.md' }]]]);
});

test('a click follows a link first, then opens recipes or usages', () => {
  const link = { page: 'a:one.md' };
  assert.deepEqual(clickOf({ link, item: 'x:y' }, 0), { link });
  assert.deepEqual(clickOf({ link, item: 'x:y' }, 1), { item: 'x:y', mode: 'usage' });
  assert.deepEqual(clickOf({ item: 'x:y' }, 0), { item: 'x:y', mode: 'recipe' });
  assert.deepEqual([clickOf({ link }, 1), clickOf({ item: 'x:y' }, 2), clickOf(null, 0)], [null, null, null]);
});

test('items and quests in a page know what they open', () => {
  const op = (n: GuideNode) => layoutPage([el('p', [n])], [], 200, env).ops[0] as Op & { kind: 'text' };
  const item = (id: string, attrs = {}) => op(el('ItemLink', [], { id, ...attrs }, true));
  const paged = item('x:paged');
  assert.deepEqual([paged.item, paged.link], ['x:paged', { page: 'gregtech:b.md' }]);
  // Without a page, or on it: gray italics, still an item.
  for (const id of ['x:none', 'x:here']) assert.deepEqual([item(id).item, item(id).link, item(id).text, item(id).color], [id, undefined, `§o${id}`, 0xffaaaaaa]);
  assert.deepEqual(item('x:none', { linksTo: '../b.md#Fuzzy Card' }).link, { page: 'gregtech:b.md', anchor: 'fuzzy-card' });
  const icon = op(el('ItemImage', [], { id: 'x:paged:3' }, true));
  assert.deepEqual([icon.kind, icon.item, icon.link], ['item', 'x:paged@3', undefined]);
  assert.equal(op(el('FluidImage', [], { id: 'Water' }, true)).item, 'fluid:water');
  assert.equal(op(el('ItemImage', [], { id: 'x:y', noTooltip: 'true' }, true)).tip, undefined);
  const grid = layoutPage([el('ItemGrid', [el('ItemIcon', [], { id: 'x:a' }), el('ItemIcon', [], { id: 'x:b' })])], [], 200, env).ops;
  assert.deepEqual(grid.map((o) => [o.item, o.x, o.y]), [['x:a', 0, grid[0].y], ['x:b', 16, grid[0].y]]);
  const quest = op(el('QuestLink', [], { id: 'RLJR8nFySzSaZLeCRsabDg' }, true));
  assert.deepEqual([quest.text, quest.link], ['Steam', { quest: 'RLJR8nFySzSaZLeCRsabDg==' }]);
  assert.equal(op(el('QuestLink', [], { id: 'nope' }, true)).link, undefined);
});
