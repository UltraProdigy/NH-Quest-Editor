// The guide reader's rules: page addresses, links, the list of pages, and laying pages out.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { argsOf, ancestors, categoryPages, guideRoute, idOf, itemKeyOf, navTree, parseTags, resolveLink, slug, type GuideIndex, type GuideNode } from '../src/guide/model.ts';
import { keepButton, keepPlace, layoutPage, reveal, type Env, type Op, type Recipes } from '../src/guide/layout.ts';
import { chartOf, parseDomain, parseFunction } from '../src/guide/charts.ts';
import { expandPage, MAX_NODES, pictureOf, summaryOf, templateOf } from '../src/guide/expand.ts';
import { clickOf, ItemPages, itemId, listOf, questIdOf, questPages, targetOf } from '../src/guide/lookup.ts';
import { filterHandlers, filterOf, findRecipes, isItem, itemRef, MAX_SHOWN, queryOf, type Listed, type Parts, type Source } from '../src/guide/recipes.ts';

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
  children: (id) => (id === undefined ? nav.roots : nav.children.get(id)) ?? [],
  category: () => [],
  itemName: () => undefined,
  itemPage: (key) => ({ 'x:paged': { page: 'gregtech:b.md' }, 'x:here': { page: 'gregtech:multiblocks/a.md' } })[key] ?? null,
  quest: (id) => (id === 'RLJR8nFySzSaZLeCRsabDg==' ? { name: 'Steam', tip: ['Steam'] } : null),
  recipes: () => null,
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
  for (const s of ['inside', 'cell', 'E=mc^2']) assert.ok(all.includes(s), s);
  assert.ok(got.ops.some((o) => o.kind === 'scene'));
  for (const o of got.ops) assert.ok([o.x, o.y, o.w, o.h].every(Number.isFinite), o.kind);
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

// ---------------------------------------------------------------- recipe tags

const tagOf = (name: string, attrs: Record<string, unknown>, more: Partial<GuideNode> = {}) => ({ ...el(name, [], attrs), ...more });
const handlers = [
  { id: 'crafting.shaped', name: 'Shaped Crafting', kind: 'shaped', count: 9 },
  { id: 'crafting.shapeless', name: 'Shapeless Crafting', kind: 'shapeless', count: 9 },
  { id: 'crafting.9', name: 'Shaped Crafting', kind: 'generic', count: 9 },
  { id: 'gt.recipe.assembler', name: 'Assembler', kind: 'gt', count: 9 },
  { id: 'bq_quest', name: 'BetterQuesting', kind: 'quest', count: 0 },
];
const items = ['x:Out@0', 'x:Part@1', 'x:Part@2', 'fluid:water', 'x:Out@0#ab', 'x:Tool@0'];
/** Recipes by "handler:number"; one that isn't there is still loading. */
const sourceOf = (recipes: Record<string, Partial<Parts> | undefined>): Source => ({
  handlers,
  parts: (h, r) => {
    const p = recipes[`${h}:${r}`];
    return p ? { input: [], result: [], other: [], same: `${h}:${r}`, ...p } : null;
  },
  is: (i, ref) => isItem(ref, items[i], i === 4 ? 'Special' : undefined),
});
const listed = (...l: [number, number[] | null][]): Listed[] => l.map(([handler, recipes]) => ({ handler, recipes }));
const show = (q: GuideNode, made: Listed[], recipes: Parameters<typeof sourceOf>[0], used: Listed[] = []) =>
  findRecipes(queryOf(q)!, made, used, sourceOf(recipes))?.shown.map((s) => `${s.usage ? 'u' : ''}${s.handler}:${s.recipe}`) ?? null;

test('recipe tags name items and filters as GuideNH reads them', () => {
  assert.deepEqual(itemRef('Mod:Some.Thing:3'), { id: 'mod:some.thing', meta: 3 });
  for (const any of ['x:y:*', 'x:y:32767', 'x:y:ANY']) assert.equal(itemRef(any)!.meta, null, any);
  assert.deepEqual(itemRef('x:y:{a:"b:c"}', 'Named'), { id: 'x:y', meta: 0, name: 'Named' });
  assert.deepEqual(itemRef('x:y:0:{a:[1,2]}', 'Named'), { id: 'x:y', meta: 0, name: 'Named' });
  for (const bad of ['', 'x', 'x:y:z']) assert.equal(itemRef(bad), null, bad);
  assert.ok(isItem(itemRef('x:part:*')!, 'x:Part@7#aa') && !isItem(itemRef('x:part')!, 'x:Part@7'));
  assert.deepEqual(filterOf('x:a:*&!x:b, x:c{k:[1,2]}').map((g) => g.map((term) => (term.not ? '!' : '') + term.ref.id)), [['x:a', '!x:b'], ['x:c']]);
  assert.equal(queryOf(tagOf('RecipeFor', { id: 'x:y' }))!.limit, 1);
  assert.equal(queryOf(tagOf('RecipesFor', { id: 'x:y' }))!.limit, Infinity);
  assert.deepEqual([queryOf(tagOf('RecipesUsage', { id: 'x:y', limit: '3' }))!.limit, queryOf(tagOf('Usage', { id: 'x:y' }))!.usage], [3, true]);
  for (const bad of [{}, { id: 'x:y', fluid: 'water' }, { id: '<Param name="a" />' }, { id: 'x:y', limit: '0' }, { id: 'x:y', recipeIndex: '-1' }]) assert.equal(queryOf(tagOf('RecipeFor', bad)), null);
});

test('handler filters go by id, class and name', () => {
  const all = listed(...handlers.map((_, i): [number, number[]] => [i, [0]]));
  const left = (attrs: Record<string, string>) => filterHandlers(all, queryOf(tagOf('RecipeFor', { id: 'x:out', ...attrs }))!, handlers).map((l) => l.handler);
  assert.deepEqual(left({}), [0, 1, 2, 3, 4]);
  assert.deepEqual(left({ handlerId: 'Shaped' }), [0, 2]);
  assert.deepEqual(left({ handlerId: 'codechicken.nei.recipe.ShapedRecipeHandler' }), [0]);
  assert.deepEqual(left({ handlerId: 'gt.recipe.assembler', handlerBlacklist: 'gt.recipe' }), [3]);
  assert.deepEqual(left({ handlerId: 'gt.recipe' }), []);
  assert.deepEqual(left({ handlerName: 'shaped craft' }), [0, 2]);
  assert.deepEqual(left({ handlerBlacklist: 'codechicken.nei.recipe.ShapelessRecipeHandler; bq_quest' }), [0, 2, 3]);
  assert.deepEqual(left({ handlerBlacklist: 'crafting', handlerWhitelist: 'ShapedRecipe' }), [0, 3, 4]);
  assert.deepEqual([left({ handlerOrder: '1' }), left({ handlerOrder: '9' })], [[1], []]);
});

test('a tag shows the first recipes that make its item and pass its filters', () => {
  const one = tagOf('RecipeFor', { id: 'x:out' }), all = tagOf('RecipesFor', { id: 'x:out' });
  const made = listed([0, [1, 2]], [3, [5, 6]]);
  const recipes = {
    '0:1': { input: [[1]], result: [[0]] }, '0:2': { input: [[2], [5]], result: [[0]] },
    // GregTech also lists what makes a related item.
    '3:5': { input: [[1]], result: [[2]] }, '3:6': { input: [[3]], other: [[0], [1]] },
  };
  assert.deepEqual(show(one, made, recipes), ['0:1']);
  assert.deepEqual(show(all, made, recipes), ['0:1', '0:2', '3:6']);
  assert.deepEqual(show(tagOf('RecipesFor', { id: 'x:out', limit: '2' }), made, recipes), ['0:1', '0:2']);
  assert.deepEqual(show(tagOf('RecipeFor', { id: 'x:out', input: 'x:part:*&!x:part:1' }), made, recipes), ['0:2']);
  assert.deepEqual(show(tagOf('RecipeFor', { id: 'x:out', inputFluid: 'Water' }), made, recipes), ['3:6']);
  assert.deepEqual(show(tagOf('RecipeFor', { id: 'x:out', output: 'x:part:1' }), made, recipes), ['3:6']);
  assert.deepEqual(show(tagOf('RecipesFor', { id: 'x:out', recipeIndex: '1' }), made, recipes), ['0:2', '3:6']);
  assert.deepEqual(show(tagOf('RecipeFor', { id: 'x:out:{a:1}' }, { ref: { name: 'Special' } }), listed([0, [1, 3]]), { ...recipes, '0:3': { result: [[4]] } }), ['0:3']);
  assert.deepEqual(show(tagOf('RecipeFor', { id: 'x:none' }), made, recipes), []);
  // Recipes that look alike show once.
  assert.deepEqual(show(all, listed([0, [1, 2]]), { '0:1': { result: [[0]], same: 'a' }, '0:2': { result: [[0]], same: 'a' } }), ['0:1']);
});

test('usages, and handlers named by the tag, show recipes that use the item', () => {
  const recipes = { '3:0': { input: [[5]], result: [[0]] }, '3:1': { input: [[1]], result: [[0]] } };
  assert.deepEqual(show(tagOf('RecipeUsage', { id: 'x:tool' }), [], recipes, listed([3, null])), ['u3:0']);
  assert.deepEqual(show(tagOf('RecipeFor', { id: 'x:tool' }), [], recipes, listed([3, [0]])), []);
  assert.deepEqual(show(tagOf('RecipeFor', { id: 'x:tool', handlerId: 'gt.recipe.assembler' }), [], recipes, listed([3, [0]])), ['u3:0']);
});

test('recipes wait for data, and a long list ends', () => {
  const all = tagOf('RecipesFor', { id: 'x:out' });
  assert.equal(show(tagOf('RecipeFor', { id: 'x:out' }), listed([0, [1, 2]]), { '0:2': { result: [[0]] } }), null);
  assert.equal(show(all, listed([0, [1, 2]]), { '0:1': { result: [[0]] } }), null);
  const many = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`0:${i}`, { result: [[0]] }]));
  const got = findRecipes(queryOf(all)!, listed([0, Array.from({ length: 100 }, (_, i) => i)]), [], sourceOf(many))!;
  assert.deepEqual([got.shown.length, got.more], [MAX_SHOWN, true]);
});

test('recipes are laid out in columns, scaled down to a narrow page, and never leave an empty box', () => {
  const boxes = [100, 40, 40, 40].map((h, recipe) => ({ handler: 0, recipe, usage: false, w: 178, h }));
  const at = (recipes: Recipes | null, w: number, attrs = {}) => layoutPage([tagOf('RecipesFor', { id: 'x:out', ...attrs }), el('p', [t('after')])], [], w, { ...env, recipes: () => recipes });
  const placed = (l: { ops: Op[] }) => l.ops.flatMap((o) => (o.kind === 'recipe' ? [[o.x, o.y, o.w, o.h]] : []));
  assert.deepEqual(placed(at({ boxes, more: false }, 400)), [[0, 0, 178, 100], [182, 0, 178, 40], [182, 44, 178, 40], [182, 88, 178, 40]]);
  assert.deepEqual(placed(at({ boxes: boxes.slice(0, 1), more: false }, 89)), [[0, 0, 89, 50]]);
  assert.deepEqual(placed(at({ boxes: boxes.slice(0, 1), more: false }, 400, { align: 'right', wrap: 'square' })), [[222, 0, 178, 100]]);
  const said = (r: Recipes | null) => texts(at(r, 400).ops).join(' ');
  assert.match(said(null), /Recipes: x:out \(loading\) after/);
  assert.match(said({ boxes: [], more: false }), /^\s*Recipes: x:out after/);
  assert.match(said({ boxes: [], more: false, fallback: 'Only in dungeons' }), /^Only in dungeons after/);
  assert.match(said({ boxes: boxes.slice(0, 1), more: true }), /^\s*More recipes of x:out after/);
  // What was in view stays there when the recipes above it load.
  const was = at(null, 400), now = at({ boxes, more: false }, 400);
  const y = (l: { ops: Op[] }) => l.ops.find((o) => o.kind === 'text' && o.text === 'after')!.y;
  assert.equal(keepPlace(was, now, y(was) - 3), y(now) - 3);
});

// ---------------------------------------------------------------- tabs, details, formulas, lists, charts

const buttons = (ops: Op[]) => ops.flatMap((o) => (o.kind === 'button' ? [o] : []));

test('one tab shows at a time, and picking one leaves its header where it was', () => {
  const tabs = el('ContentTabs', [el('Tab', [el('p', [t('first')])], { title: 'One' }), el('Tab', [el('h2', [t('Deep Down')])], { title: 'Two' })]);
  const tree = [el('p', [t('above')]), tabs];
  const at = (shown?: number, all = false) => layoutPage(tree, [], 200, { ...env, all, shown: () => shown });
  assert.deepEqual(texts(at().ops), ['above', 'One', 'Two', 'first']);
  assert.deepEqual(texts(at(1).ops), ['above', 'One', 'Two', 'Deep Down']);
  assert.equal(texts(at(0, true).ops).length, 5);
  assert.deepEqual(buttons(at().ops).map((b) => [b.of === tabs, b.to]), [[true, 0], [true, 1]]);
  assert.equal(keepButton(at(), at(1), tabs, 7), 7);
  const other = layoutPage([{ ...tabs, attributes: [{ name: 'default', value: 'Two' }] }], [], 200, env).ops;
  assert.ok(texts(other).includes('Deep Down'));
  // A link to a heading in a tab that isn't shown opens it.
  const details = el('details', [el('summary', [t('More')]), tabs]);
  assert.deepEqual(reveal([details], 'deep-down'), [[details, 1], [tabs, 1]]);
  assert.equal(reveal([details], 'nowhere'), null);
});

test('details open and close by the line with their summary', () => {
  const d = (attrs = {}) => el('details', [el('summary', [t('More')]), el('p', [t('inside')])], attrs);
  const at = (n: GuideNode, shown?: number) => layoutPage([n], [], 200, { ...env, shown: () => shown }).ops;
  assert.deepEqual(texts(at(d())), ['§l>', '§lMore']);
  assert.deepEqual(texts(at(d({ open: 'true' }))), ['§lv', '§lMore', 'inside']);
  assert.deepEqual(texts(at(d({ open: 'true' }), 0)), ['§l>', '§lMore']);
  assert.deepEqual(buttons([...at(d()), ...at(d(), 1)]).map((b) => b.to), [1, 0]);
});

test('formulas in text are found, and prices are left alone', () => {
  const pi = { src: 'latex/a.png', width: 28, height: 42, depth: 14, referenceHeight: 28 };
  const [p, code] = expandPage([el('p', [t('costs $5 or $$ x $$, then $$y$$.')]), el('pre', [t('$$x$$')])], () => undefined, { x: pi });
  assert.deepEqual(p.children!.map((c) => c.value ?? [c.name, c.latex?.src]), ['costs $5 or ', ['Latex', 'latex/a.png'], ', then ', ['Latex', undefined], '.']);
  assert.equal(code.children![0].value, '$$x$$');
  const { ops } = layoutPage([p], [], 400, env);
  const pic = ops.find((o) => o.kind === 'pic')!, text = ops.find((o) => o.kind === 'text')!;
  // It stands where the letters do, 8 below their top.
  assert.deepEqual([pic.w, pic.h, pic.y + pic.h - 5], [10, 15, text.y + 8]);
  assert.ok(texts(ops).includes('§oy'));
  const alone = layoutPage([{ ...p, children: [p.children![1]] }], [], 400, env).ops[0];
  assert.deepEqual([alone.x, alone.y], [195, 4]);
});

test('a formula or tooltip with tags in it shows them in its tooltip only', () => {
  const tip = el('Tooltip', [el('p', [t('see '), el('strong', [t('this')], {}, true)])], { label: 'word' }, true);
  const { ops } = layoutPage([el('p', [tip])], [], 200, env);
  assert.deepEqual(texts(ops), ['§nword']);
  assert.deepEqual(texts(ops[0].card!.ops), ['see ', '§lthis']);
  assert.deepEqual(layoutPage([el('p', [el('Tooltip', [t('plain')], { label: 'word' }, true)])], [], 200, env).ops[0].tip, ['plain']);
});

test('templates are put in with what they are given', () => {
  const template = [
    el('NoInclude', [el('p', [t('about')])]),
    el('p', [t('Hi '), el('Param', [], { name: 'who', default: 'you' }, true)]),
    el('If', [el('p', [t('yes')]), el('Else', [el('p', [t('no')])])], { test: 'extra' }),
    el('ItemImage', [], { id: '<Param name="item" />' }),
  ];
  const use = (attrs: Record<string, string>) => expandPage([el('Template', [], { name: 'hello_there', ...attrs })], (name) => (name === 'Hello there' ? template : undefined));
  const say = (n: GuideNode[]): string => n.map((c) => c.value ?? say(c.children ?? [])).join('');
  assert.equal(say(use({})), 'Hi youno');
  const got = use({ who: 'me', extra: '1', item: 'x:y' });
  assert.equal(say(got), 'Hi meyes');
  assert.equal(got.at(-1)!.attributes![0].value, 'x:y');
  assert.match(say(expandPage([el('Template', [], { name: 'gone' })], () => undefined)), /Unknown template: gone/);
  assert.deepEqual([templateOf('g:templates/hello_there.md'), templateOf('g:index.md')], ['Hello there', null]);
});

test('templates that use themselves or pile up end, with a warning', () => {
  const count = (n: GuideNode[]): number => n.reduce((a, c) => a + 1 + count(c.children ?? []), 0);
  const use = (name: string, kids: GuideNode[] = []) => el('Template', kids, { name });
  const run = (tree: GuideNode[], templates: Record<string, GuideNode[]>) => {
    const said: string[] = [];
    return { got: expandPage(tree, (name) => templates[name], {}, (s) => said.push(s)), said };
  };
  // Itself, and through another.
  for (const templates of [{ A: Array(4).fill(use('a')) }, { A: [use('b'), use('b')], B: [use('a'), use('a')] }] as Record<string, GuideNode[]>[]) {
    const { got, said } = run([use('a')], templates);
    assert.ok(count(got) <= 8, String(count(got)));
    assert.match(said.join('\n'), /^template a is used inside itself/);
  }
  // Its own use as what it is given is no loop.
  const twice = run([use('box', [el('Arg', [use('box', [el('Arg', [t('in')], { name: 'x' })])], { name: 'x' })])], { Box: [el('div', [el('Param', [], { name: 'x' })])] });
  assert.deepEqual([twice.said, count(twice.got)], [[], 3]);

  const piles: Record<string, GuideNode[]> = { T8: [el('p', [t('end')])] };
  for (let i = 0; i < 8; i++) piles[`T${i}`] = Array(6).fill(use(`t${i + 1}`));
  const pile = run([use('t0'), el('p', [t('after')])], piles);
  assert.ok(count(pile.got) <= MAX_NODES + 2);
  assert.deepEqual([pile.said.length, pile.got.at(-1)!.children![0].value], [1, 'after']);
  assert.match(pile.said[0], /more than 50000 nodes/);

  // Doubling what it is given, thirty times over.
  let tree = [t('x')];
  for (let i = 0; i < 30; i++) tree = [use('two', [el('Arg', tree, { name: 'x' })])];
  const two = run(tree, { Two: [el('b', [el('Param', [], { name: 'x' }), el('Param', [], { name: 'x' })])] });
  assert.ok(count(two.got) <= MAX_NODES * 2 && two.said.length === 1);
});

test('tags and tables left as code in a container are read back', () => {
  const [tab, code] = expandPage([el('Tab', [el('pre', [t('| A | B |\n| - | - |\n| <ItemLink id="x:y" /> | 2 |')])]), el('pre', [t('<Row />')])], () => undefined);
  assert.equal(tab.children![0].name, 'table');
  assert.equal(tab.children![0].children![1].children![0].children![0].name, 'ItemLink');
  assert.equal(code.name, 'pre');
});

test('a category lists its pages under their letters', () => {
  const pages = [page('a:one.md', { title: 'Zinc', categories: ['Ores|Alpha'] }), page('a:two.md', { title: 'Beta', categories: ['ores'] }), page('a:three.md', { title: '3D', categories: ['ores'] }), page('a:four.md')];
  const list = categoryPages(pages, 'Ores');
  assert.deepEqual(list.map((e) => e.page.id), ['a:three.md', 'a:one.md', 'a:two.md']);
  const at = (w: number) => layoutPage([el('Category', [], { name: 'Ores' })], [], w, { ...env, category: (n) => categoryPages(pages, n) }).ops;
  assert.deepEqual(texts(at(200)), ['§l0-9', '3D', '§lA', 'Zinc', '§lB', 'Beta']);
  assert.ok(new Set(at(600).filter((o) => o.link).map((o) => o.x)).size === 3);
  assert.match(texts(layoutPage([el('Category', [], { name: 'none' })], [], 300, env).ops).join(' '), /No pages/);
});

test('pages that can only show a note do', () => {
  const said = (n: GuideNode) => texts(layoutPage([n], [], 400, env).ops).join('|');
  assert.match(said(el('Mermaid', [t('graph TD\nA-->B')])), /can't draw.*graph TD\|A-->B/);
  assert.match(said(el('PieChart', [], { title: 'Pie' })), /Chart: Pie/);
  assert.match(said(el('Special')), /only in the game/);
});

test('functions are read as GuideNH reads them', () => {
  const at = (s: string, x = 2) => Math.round(parseFunction(s)(x) * 1000) / 1000;
  for (const [s, v] of [
    ['x^2', 4], ['y = 4.2 + 0.5x', 5.2], ['-x^2', -4], ['2^3^2', 512], ['2(x+1)', 6], ['|x-5|', 3], ['3!', 6], ['x²', 4], ['sqrt(16)/x', 2],
    ['1.5*e^((-0.005)/x)*100', 149.625], ['2pi', 6.283], ['max(x, 7)', 7], ['√16', 4], ['5%3', 2], ['1e-1x', 0.2],
  ] as const) assert.equal(at(s), v, s);
  for (const bad of ['', 'x +', 'foo(x)', 'constructor(x)', '(x', 'alert', 'max(x)']) assert.ok(Number.isNaN(at(bad)), bad);
  const inside = parseDomain('0..5, y<3');
  assert.deepEqual([inside(1, 1), inside(6, 1), inside(1, 4), parseDomain('nonsense')(9, 9)], [true, false, false, true]);
});

test('charts keep to their page, and say what is under the mouse', () => {
  const graph = el('FunctionGraph', [el('Plot', [], { expr: 'x', label: 'Same' }), el('Plot', [], { expr: '1/(x-5)' }), el('Point', [], { plot: '0', atX: '5' })], { title: 'A title too long for a phone\'s screen', xRange: '0..10' });
  const line = el('LineChart', [el('Series', [], { name: 'S', data: '1,5,3' })], { categories: 'a,b,c', title: 'T' });
  const column = el('ColumnChart', [el('Series', [], { name: 'S', data: '1,-5' })], { categories: 'a,b' });
  const scatter = el('ScatterChart', [el('Series', [], { points: '1:2, 3:4, bad' })]);
  for (const n of [graph, line, column, scatter, el('LineChart'), el('FunctionGraph'), el('LineChart', [el('Series', [], { data: 'x' })], { width: '10' })]) {
    for (const w of [30, 200, 420]) {
      const c = chartOf(n, w, env);
      assert.ok(c.w <= w);
      for (const o of c.ops) assert.ok([o.x, o.y, o.w, o.h].every(Number.isFinite) && (w < 200 || (o.x >= -1 && o.x + o.w <= w + 1)), JSON.stringify(o));
    }
  }
  const find = (n: GuideNode) => {
    const c = chartOf(n, 320, env), out = new Set<string>();
    for (let y = 0; y < c.h; y += 2) for (let x = 0; x < c.w; x += 2) out.add(c.at(x, y)?.tip.join('|') ?? '');
    return [...out];
  };
  assert.deepEqual(find(line).sort(), ['', 'S|a|y: 1', 'S|b|y: 5', 'S|c|y: 3']);
  assert.deepEqual(find(column).sort(), ['', 'S|a|y: 1', 'S|b|y: -5']);
  assert.ok(find(scatter).includes('x: 3|y: 4'));
  const on = find(graph);
  assert.ok(on.includes('Point|(5, 5)') && on.some((s) => /^Same\|y = x\|x = /.test(s)));
});

test('an axis without a usable range still ends', () => {
  const graph = (attrs: Record<string, string>) => chartOf(el('FunctionGraph', [el('Plot', [], { expr: 'x' })], attrs), 320, env).ops;
  const usual = graph({ xRange: '0..10', yRange: '0..10' });
  assert.deepEqual(texts(usual), ['0', '2', '4', '6', '8', '10', '0', '2', '4', '6', '8', '10']);
  const ranges = ['0..1e999', '-1e999..1e999', '1e17..', '1e17..1.0000000000000002e17', '-1.7e308..1.7e308', '0..5e-324', '0..1e-300', 'x..y', '5..5', '..'];
  for (const r of ranges) {
    const tries: Record<string, string>[] = [{ xRange: r }, { yRange: r }, { domain: r }, { xRange: r, xStep: '1e-9' }, { yRange: r, yStep: '1e999' }];
    for (const attrs of tries) {
      const ops = graph(attrs);
      assert.ok(ops.length < 1000, JSON.stringify(attrs));
      for (const o of ops) assert.ok([o.x, o.y, o.w, o.h].every(Number.isFinite), JSON.stringify([attrs, o]));
    }
  }
});

test('a link preview gets the start of the text and the first real picture', () => {
  const tree = [el('h1', [t('Title')]), el('p', [t('The &cbig&r '), { ...el('ItemLink', [], {}, true), ref: { name: 'Freezer' } }, t(' .')]), el('p', [t('word '.repeat(80))])];
  const said = summaryOf(tree);
  assert.match(said, /^The big Freezer\. word word/);
  assert.ok(said.length <= 203 && said.endsWith('word...'));
  const pic = (w: number): GuideNode => ({ name: 'img', asset: `img/${w}.webp`, assetSize: [w, 100] });
  assert.equal(pictureOf([el('p', [pic(16), pic(400)])])!.asset, 'img/400.webp');
  assert.equal(pictureOf(tree), null);
});
