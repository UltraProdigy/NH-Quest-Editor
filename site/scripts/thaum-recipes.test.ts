// The Thaumonomicon's recipe pages, on made-up items and recipes: every kind, those NEI doesn't have, several on a
// page, unknown items, and recipes that can't load.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { Block, Hit, PageEnv } from '../src/thaum/leaf.ts';
import { readBook } from '../src/thaum/model.ts';
import type { Page, PageRecipe } from '../src/thaum/pages.ts';
import { siteModules } from './site-modules.ts';

const hash = (tag: string) => createHash('sha1').update(`{Aspect:"${tag}"}`).digest('hex').slice(0, 8);
const keys = ['A:gem@0', 'A:gem@1', 'A:rod@0', 'A:robe@0', `aspectrecipeindex:aspect@0#${hash('aqua')}`, 'Thaumcraft:WandCasting@0#0000aaaa', 'thaumichorizons:dummy@0'];
const items = {
  format: 2, keys, names: ['Gem', 'Blue Gem', 'Rod', 'Robe', 'Unknown Aspect', 'Iron Wand', 'Cow'], mods: keys.map(() => -1), modNames: [], icons: keys.map(() => -1), sheets: [], ore: [],
};
const tab = (id: string, kind: string, file: number, count: number) => ({ id, name: id, kind, count, chunks: [[file, count]], catalysts: [], height: 130, yShift: 0 });
const handlers = { format: 1, handlers: [tab('thaumcraft.infusion', 'generic', 0, 2), tab('crafting.shaped', 'shaped', 1, 2), tab('smelting', 'smelting', 2, 1)] };
const stack = (x: number, y: number, r: number, s: unknown) => ({ x, y, r, s });
const files: Record<string, unknown> = {
  'nei/items.json': items, 'nei/handlers.json': handlers,
  'nei/recipes/0.json': { h: 0, r: [
    { ps: [stack(75, 63, 0, 3), stack(75, 23, 0, 0), stack(45, 105, 0,{ i: 4, n: 320 }), stack(75, 5, 1, 2)], tx: [['§lResearch', 0, 2, 0, 0, 1], ['X', 0, 0, 0, 0, 1], ['Instability: 3', 50, 120, 0, 0, 1]], fg: 0 },
    { ps: [stack(75, 63, 0, 3), stack(75, 5, 1, 3)] },
  ] },
  'nei/recipes/1.json': { h: 1, r: [{ w: 1, g: [0, 2], o: { i: 1, n: 4 } }, { w: 1, g: [0], o: 2 }] },
};
const book = readBook({
  tabs: [{ key: 'T', name: 'Tab' }],
  aspects: [{ tag: 'aqua', name: 'Aqua', color: '#3cd4fc' }, { tag: 'gelum', name: 'Gelum', color: '#e1ffff', parts: ['aqua', 'aqua'] }],
  research: [{ key: 'E', tab: 0, at: [0, 0], name: 'Entry' }, { key: 'OTHER', tab: 0, at: [2, 0], name: 'Other', pages: 1 }],
});

const src = siteModules(async (url) => {
  const name = Object.keys(files).find((f) => url.endsWith(f));
  return name ? Response.json(files[name]) : new Response('', { status: 404 });
});
Object.assign(document, { body: { classList: { contains: () => false } } });
/** A canvas that takes everything and does nothing. */
const canvas = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true }) as CanvasRenderingContext2D;

async function setup() {
  const { recipePage, knownOf, blocksOf } = await src<typeof import('../src/thaum/recipePage.ts')>('thaum/recipePage.ts');
  const { loadAspects } = await src<typeof import('../src/thaum/neiRecipes.ts')>('thaum/neiRecipes.ts');
  const { loadItemKeys } = await src<typeof import('../src/itemKeys.ts')>('itemKeys.ts');
  const { column } = await src<typeof import('../src/thaum/leaf.ts')>('thaum/leaf.ts');
  const { stackTip } = await src<typeof import('../src/guide/recipeBox.ts')>('guide/recipeBox.ts');
  const { Gfx } = await src<typeof import('../src/gui/core.ts')>('gui/core.ts');
  const { ringOf } = await src<typeof import('../src/thaum/recipeDraw.ts')>('thaum/recipeDraw.ts');
  const env = {
    book, entry: book.byKey.get('E')!, failed: false, width: 216, accent: 0xffffffff, whole: new Set<string>(), turns: new Map(), open() {}, retry() {}, tip: () => null, refresh() {},
    body: { pages: [], ores: { gems: ['a:gem@0', 'a:gem@1'], none: [] } },
  } as PageEnv;
  /** What the mouse can find on a page, each once, after drawing it. */
  const hits = (blocks: Block[], width = env.width) => {
    const all = column(blocks);
    all.draw(new Gfx(canvas), 100, 40);
    const seen = new Map<string, Hit>();
    for (let y = 0; y < all.h; y += 3) for (let x = 0; x < width; x += 3) {
      const h = all.at!(x, y);
      if (h) seen.set(JSON.stringify([h.item, h.stack?.ps.name, h.stack?.ps.tip, h.tip]), h);
    }
    return [...seen.values()];
  };
  const quiet = () => new Promise((r) => setTimeout(r, 20));
  /** A page's hits once what it needs has loaded. */
  const page = async (p: Page, width = env.width) => {
    knownOf(p);
    await quiet();
    return hits(recipePage(p, { ...env, width }), width);
  };
  const has = (list: Hit[]) => list.map((h) => h.stack?.ps.name ?? h.item ?? (h.tip?.[0] as string)).sort();
  await Promise.all([loadItemKeys(), loadAspects(book)]);
  return { recipePage, knownOf, blocksOf, stackTip, ringOf, env, hits, page, has, quiet };
}
const ready = setup();

test('NEI\'s recipes: loaded when the page asks, aspects named, a smaller drawing on a narrow page', async () => {
  const { page, has, knownOf, recipePage, env } = await ready;
  const p: Page = { t: 'infusion', recipes: [['thaumcraft.infusion', 0]] };
  const waiting = knownOf(p);
  const wide = await page(p);
  assert.notEqual(knownOf(p), waiting);
  assert.deepEqual(has(wide), ['A:gem@0', 'A:robe@0', 'A:rod@0', '§fAqua']);
  assert.deepEqual(has(await page(p, 100)), has(wide));
  assert.ok(recipePage(p, { ...env, width: 100 })[2].h < recipePage(p, env)[2].h);
  assert.deepEqual(has(await page({ t: 'crafting', recipes: [['crafting.shaped', 0]] })), ['A:gem@0', 'A:gem@1', 'A:rod@0']);
});

test('recipes NEI doesn\'t have draw from the book\'s data', async () => {
  const { page, has, stackTip } = await ready;
  const own = async (t: string, r: object) => has(await page({ t, recipes: [r] }));
  assert.deepEqual(await own('arcane', { out: 'a:rod@0', size: [3, 1], in: ['a:gem@0', null, 'a:gem@1'], aspects: { aqua: 5 } }), ['A:gem@0', 'A:gem@1', 'A:rod@0']);
  assert.deepEqual(await own('crafting', { out: { item: 'a:rod@0', n: 3 }, in: ['a:gem@0', 'a:robe@0'] }), ['A:gem@0', 'A:robe@0', 'A:rod@0']);
  assert.deepEqual(await own('crucible', { out: 'a:rod@0', catalyst: 'a:gem@1', aspects: { gelum: 2, odd: 1 } }), ['A:gem@1', 'A:rod@0']);
  assert.deepEqual(await own('smelting', { out: 'a:rod@0', in: 'a:robe@0' }), ['A:robe@0', 'A:rod@0']);
  // The result is the item in the middle with a tag: it shows all the same.
  const infused = await page({ t: 'infusion', recipes: [{ out: 'a:robe@0#12345678', in: 'a:robe@0', components: ['a:gem@0', 'a:gem@1', null], instability: 2, research: 'OTHER' }] });
  assert.ok(['A:gem@0', 'A:gem@1', 'A:robe@0'].every((k) => has(infused).includes(k)));
  assert.ok(infused.some((h) => h.stack?.ps.tip?.some((l) => /data that the site/.test(l))));
  const enchant = await page({ t: 'enchant', recipes: [{ name: 'Sharp', maxLevel: 3, xp: 2, instability: 1, components: ['a:gem@0'], aspects: { aqua: 1 } }] });
  assert.deepEqual(has(enchant), ['A:gem@0', 'The item to enchant']);
  // An ore name goes through its items, and NEI's tooltip lists them.
  const ore = (await page({ t: 'smelting', recipes: [{ out: 'a:rod@0', in: { ore: 'gems' } }] })).find((h) => h.item?.startsWith('A:gem'))!;
  assert.deepEqual(ore.stack!.ps.slot, { i: [0, 1], n: 1 });
  assert.equal(typeof stackTip(ore.stack!, []).at(-1), 'object');
});

test('items the site doesn\'t have are named or said to be unknown, never taken for another', async () => {
  const { page, stackTip } = await ready;
  const out = async (key: string) => {
    const hit = (await page({ t: 'infusion', recipes: [{ out: key, in: 'a:gem@0', components: [] }] })).find((h) => h.item !== 'A:gem@0')!;
    return [hit.item, stackTip(hit.stack!, [])[0]];
  };
  assert.deepEqual(await out('thaumichorizons:dummy@6#b779eafa'), [undefined, 'Endersteed']);
  assert.deepEqual(await out('thaumichorizons:dummy@6'), [undefined, 'Horse']);
  assert.deepEqual(await out('thaumichorizons:dummy@7'), [undefined, 'Creature']);
  assert.deepEqual(await out('thaumcraft:wandcasting@0#ffffffff'), [undefined, 'Wand, Scepter or Staff']);
  assert.equal((await out('thaumcraft:wandcasting@0#0000aaaa'))[0], 'Thaumcraft:WandCasting@0#0000aaaa');
  assert.deepEqual(await out('a:rod@7'), [undefined, 'Unknown item']);
  assert.deepEqual(await out('b:gone@0'), [undefined, 'Unknown item']);
  const ore = (await page({ t: 'smelting', recipes: [{ out: 'a:rod@0', in: { ore: 'none' } }] })).map((h) => h.stack?.ps.name);
  assert.ok(ore.includes('none'));
  // Any variant of an item.
  const any = (await page({ t: 'smelting', recipes: [{ out: 'a:rod@0', in: 'a:gem@32767' }] })).find((h) => h.item?.startsWith('A:gem'))!;
  assert.deepEqual(any.stack!.ps.slot, { i: [0, 1], n: 1 });
});

test('several recipes take turns, step and stop', async () => {
  const { recipePage, env, hits, has, quiet, knownOf } = await ready;
  const p: Page = { t: 'crafting', recipes: [['crafting.shaped', 0], { out: 'a:robe@0', in: ['a:gem@0'] }, ['crafting.shaped', 1]] };
  knownOf(p);
  await quiet();
  const look = () => hits(recipePage(p, env));
  const press = (tip: string) => look().find((h) => h.tip?.[0] === tip)!.press!();
  press('Stay on this recipe');
  assert.equal(env.turns.get(p)!.still, true);
  env.turns.set(p, { still: true, at: 0 });
  press('Next recipe');
  assert.ok(has(look()).includes('A:robe@0'));
  press('Previous recipe');
  press('Previous recipe');
  assert.deepEqual(env.turns.get(p), { still: true, at: 2 });
  assert.ok(!has(look()).includes('A:robe@0'));
  press('Show them in turn');
  assert.equal(env.turns.get(p)!.still, false);
  // It goes on from the one it stood at.
  assert.ok(!has(look()).includes('A:robe@0'));
});

test('a recipe that can\'t load can be asked for again, and the others stay', async () => {
  const { page, has, recipePage, env, hits, knownOf, quiet } = await ready;
  const p: Page = { t: 'smelting', recipes: [['smelting', 0], { out: 'a:rod@0', in: 'a:robe@0' }] };
  const { warn } = console;
  console.warn = () => {};
  const list = await page(p);
  console.warn = warn;
  assert.ok(has(list).includes('A:rod@0'));
  files['nei/recipes/2.json'] = { h: 2, r: [{ i: 0, o: 1 }] };
  list.find((h) => h.press && !h.tip)!.press!();
  knownOf(p);
  await quiet();
  const again = hits(recipePage(p, env));
  assert.ok(!again.some((h) => h.press && !h.tip));
  // One NEI has no longer, and pages without recipes, still make a page.
  for (const odd of [{ t: 'arcane', recipes: [['gone', 3], ['crafting.shaped', 99]] }, { t: 'arcane', recipes: [] }, { t: 'crucible' }, { t: 'infusion', recipes: [{}] }] as Page[]) {
    assert.ok(Array.isArray(await page(odd)));
  }
});

test('multiblocks list their blocks, equal ones together and empty places left out', async () => {
  const { page, has, blocksOf } = await ready;
  const blocks = ['a:gem@0', 'thaumcraft:blockhole@15', 'a:robe@0', null, 'a:robe@0', { ore: 'gems' }];
  assert.deepEqual(blocksOf(blocks), [['a:robe@0', 2], ['a:gem@0', 1], [{ ore: 'gems' }, 1]]);
  assert.ok(has(await page({ t: 'compound', size: [2, 1, 3], blocks, aspects: { aqua: 4 } })).includes('A:robe@0'));
  assert.ok(Array.isArray(await page({ t: 'compound' })));
});

test('a recipe the game hasn\'t registered says so, whether NEI has it or not', async () => {
  const { recipePage, knownOf, env, quiet, hits } = await ready;
  const height = async (r: PageRecipe) => {
    const p: Page = { t: 'crafting', recipes: [r] };
    knownOf(p);
    await quiet();
    const blocks = recipePage(p, env);
    hits(blocks);
    return blocks.reduce((n, b) => n + b.h, 0);
  };
  const raw = { out: 'a:rod@0', in: ['a:gem@0'] };
  assert.ok(await height({ ...raw, unregistered: 1 }) > await height(raw));
  assert.ok(await height(['crafting.shaped', 0, 1]) > await height(['crafting.shaped', 0]));
});

test('amounts of three digits: ten different digits in whole dots, no wider than their aspect\'s place', async () => {
  const { digitsAt } = await src<typeof import('../src/thaum/recipeDraw.ts')>('thaum/recipeDraw.ts');
  for (const s of [1, 1.2, 1.5, 1.77, 2, 2.6, 3, 4.8, 6]) {
    const { font, dot } = digitsAt(3, s);
    assert.ok(Number.isInteger(dot) && dot >= 1);
    assert.equal(new Set(font.map((d) => d.join())).size, 10);
    for (const d of font) assert.ok(d.length === font[0].length && d.every((row) => /^[.#]+$/.test(row) && row.length === font[0][0].length));
    if (s >= 1) assert.ok((3 * (font[0][0].length + 1) + 1) * dot <= 18 * s || dot === 1, String(s));
  }
  assert.deepEqual([digitsAt(3, 2).dot, digitsAt(3, 1.5).dot], [2, 2]);
});

test('the slots around an infusion never touch', async () => {
  const { ringOf } = await ready;
  for (let n = 0; n <= 32; n++) {
    const at = ringOf(n);
    assert.equal(at.length, n);
    for (const [i, [x, y]] of at.entries()) {
      assert.ok(Math.max(Math.abs(x), Math.abs(y)) > 18);
      for (const [u, v] of at.slice(i + 1)) assert.ok(Math.max(Math.abs(x - u), Math.abs(y - v)) > 18);
    }
  }
});
