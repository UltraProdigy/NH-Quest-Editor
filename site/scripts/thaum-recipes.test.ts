// The Thaumonomicon's recipe pages, on made-up items and recipes: every kind, those NEI doesn't have, several on a
// page, unknown items, and recipes that can't load.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import type { Block, Hit } from '../src/book/leaf.ts';
import { ringOf } from '../src/book/ring.ts';
import type { PageEnv } from '../src/thaum/leaf.ts';
import { readBook } from '../src/thaum/model.ts';
import type { NeiRecipe } from '../src/nei/model.ts';
import type { NeiPlace, Page, PageRecipe } from '../src/thaum/pages.ts';
import { sumOf } from '../src/thaum/sum.ts';
import { siteModules } from './site-modules.ts';

const hash = (tag: string) => createHash('sha1').update(`{Aspect:"${tag}"}`).digest('hex').slice(0, 8);
const keys = ['A:gem@0', 'A:gem@1', 'A:rod@0', 'A:robe@0', `aspectrecipeindex:aspect@0#${hash('aqua')}`, 'Thaumcraft:WandCasting@0#0000aaaa', 'thaumichorizons:dummy@0'];
const items = {
  format: 2, keys, names: ['Gem', 'Blue Gem', 'Rod', 'Robe', 'Unknown Aspect', 'Iron Wand', 'Cow'], mods: keys.map(() => -1), modNames: [], icons: keys.map(() => -1), sheets: [], ore: [],
};
const tab = (id: string, kind: string, file: number, count: number) => ({ id, name: id, kind, count, chunks: [[file, count]], catalysts: [], height: 130, yShift: 0 });
const handlers = {
  format: 1, pics: [[0, 0, 166, 130], [0, 0, 20, 20]],
  handlers: [
    tab('thaumcraft.infusion', 'generic', 0, 2), tab('crafting.shaped', 'shaped', 1, 2), tab('smelting', 'smelting', 2, 1), tab('thaumcraft.arcane.shaped', 'generic', 3, 1),
    tab('thaumcraft.arcane.shapeless', 'generic', 4, 1), tab('thaumcraft.alchemy', 'generic', 5, 1), tab('crafting.shapeless', 'shapeless', 6, 1),
  ],
};
const stack = (x: number, y: number, r: number, s: unknown) => ({ x, y, r, s });
const water = { i: 4, n: 320 }, drawn = { bg: 0, fg: 1 };
/** What the site has as nei/recipes/<n>.json; 2 can't load until a test puts it there. */
const recipes: Record<number, object[]> = {
  0: [
    { ps: [stack(75, 63, 0, 3), stack(75, 23, 0, 0), stack(45, 105, 0, water), stack(75, 5, 1, 2)], tx: [['§lResearch', 0, 2, 0, 0, 1], ['X', 0, 0, 0, 0, 1], ['Instability: 3', 50, 120, 0, 0, 1]], ...drawn },
    { ps: [stack(75, 63, 0, 3), stack(75, 5, 1, 3)], ...drawn },
  ],
  1: [{ w: 1, g: [0, 2], o: { i: 1, n: 4 } }, { w: 1, g: [0], o: 2 }],
  3: [{ ps: [stack(47, 38, 0, 0), stack(103, 38, 0, 1), stack(75, 65, 0, 2), stack(28, 122, 2, water), stack(75, 5, 1, 3)], ...drawn }],
  4: [{ ps: [stack(47, 38, 0, 0), stack(75, 38, 0, 1), stack(28, 122, 2, water), stack(75, 5, 1, 3)], ...drawn }],
  5: [{ ps: [stack(54, 27, 0, 0), stack(64, 76, 0, water), stack(75, 5, 1, 3)], ...drawn }],
  6: [{ g: [0, 1], o: 3 }],
};
const SMELTED = [{ i: 0, o: 1 }];
const files: Record<string, unknown> = {
  'nei/items.json': items, 'nei/handlers.json': handlers, ...Object.fromEntries(Object.entries(recipes).map(([n, r]) => [`nei/recipes/${n}.json`, { h: 0, r }])),
};
/** A page's recipe that NEI has, as the build writes it. */
const at = (id: string, n: number, unregistered: 0 | 1 = 0): NeiPlace => {
  const rec = (id === 'smelting' ? SMELTED : recipes[handlers.handlers.find((h) => h.id === id)!.chunks[0][0]])[n] as NeiRecipe;
  return [id, n, unregistered, sumOf(rec, (i) => keys[i], () => [])];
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
/** The pictures asked for. */
const pictures: string[] = [];
Object.assign(globalThis, { Image: class {
  set src(url: string) {
    pictures.push(url);
  }
} });
/** A canvas that takes everything and does nothing. */
const canvas = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true }) as CanvasRenderingContext2D;

async function setup() {
  const { recipePage, knownOf, blocksOf } = await src<typeof import('../src/thaum/recipePage.ts')>('thaum/recipePage.ts');
  const { loadAspects } = await src<typeof import('../src/thaum/neiRecipes.ts')>('thaum/neiRecipes.ts');
  const { loadItemKeys } = await src<typeof import('../src/itemKeys.ts')>('itemKeys.ts');
  const { column } = await src<typeof import('../src/book/leaf.ts')>('book/leaf.ts');
  const { stackTip } = await src<typeof import('../src/guide/recipeBox.ts')>('guide/recipeBox.ts');
  const { Gfx } = await src<typeof import('../src/gui/core.ts')>('gui/core.ts');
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
  return { recipePage, knownOf, blocksOf, stackTip, env, hits, page, has, quiet, column };
}
const ready = setup();

test('NEI\'s recipes: loaded when the page asks, every stack and aspect there, on a narrow page too', async () => {
  const { page, has, knownOf } = await ready;
  const p: Page = { t: 'infusion', recipes: [at('thaumcraft.infusion', 0)] };
  const waiting = knownOf(p);
  const wide = await page(p);
  assert.notEqual(knownOf(p), waiting);
  assert.deepEqual(has(wide), ['A:gem@0', 'A:robe@0', 'A:rod@0', '§fAqua']);
  assert.deepEqual(has(await page(p, 80)), has(wide));
  assert.deepEqual(has(await page({ t: 'crafting', recipes: [at('crafting.shaped', 0)] })), ['A:gem@0', 'A:gem@1', 'A:rod@0']);
  assert.deepEqual(has(await page({ t: 'crafting', recipes: [at('crafting.shapeless', 0)] })), ['A:gem@0', 'A:gem@1', 'A:robe@0']);
  assert.deepEqual(has(await page({ t: 'arcane', recipes: [at('thaumcraft.arcane.shaped', 0)] })), ['A:gem@0', 'A:gem@1', 'A:robe@0', 'A:rod@0', '§fAqua']);
  assert.deepEqual(has(await page({ t: 'arcane', recipes: [at('thaumcraft.arcane.shapeless', 0)] })), ['A:gem@0', 'A:gem@1', 'A:robe@0', '§fAqua']);
  assert.deepEqual(has(await page({ t: 'crucible', recipes: [at('thaumcraft.alchemy', 0)] })), ['A:gem@0', 'A:robe@0', '§fAqua']);
});

test('no picture captured from the game: none is asked for, and the book\'s code has no way to draw one', async () => {
  const { page } = await ready;
  const list: [string, string][] = [
    ['infusion', 'thaumcraft.infusion'], ['arcane', 'thaumcraft.arcane.shaped'], ['arcane', 'thaumcraft.arcane.shapeless'], ['crucible', 'thaumcraft.alchemy'],
    ['crafting', 'crafting.shaped'], ['crafting', 'crafting.shapeless'],
  ];
  for (const [t, id] of list) assert.ok((await page({ t, recipes: [at(id, 0)] })).some((h) => h.item), id);
  await page({ t: 'smelting', recipes: [{ out: 'a:rod@0', in: 'a:robe@0' }] });
  assert.deepEqual(pictures.filter((url) => !/\/icons\//.test(url)), []);
  for (const d of ['thaum', 'lexica', 'book']) {
    const dir = new URL(`../src/${d}/`, import.meta.url);
    for (const f of readdirSync(dir)) {
      const code = readFileSync(new URL(f, dir), 'utf8'), at = `${d}/${f}`;
      assert.doesNotMatch(code, /drawRecipe(Widget|Background|Foreground|Box)|drawMob|\btexture\(|\.(bg|fg|pics|anim)\b/, at);
      // The Lexica has its mod's own art, which only one file loads and only from the book's folder.
      if (d === 'thaum') assert.doesNotMatch(code, /\bpicture\(|\bimage\(|book\/(art|grow)\.ts/, at);
      if (d === 'lexica') assert.doesNotMatch(code, /dataUrl\((?!['`]books\/lexica\/)/, at);
      if (at !== 'book/art.ts') assert.doesNotMatch(code, /loadImage|new Image\b/, at);
    }
  }
});

test('an arcane grid keeps its shape, and one without an order is a list', async () => {
  const { fromNei } = await src<typeof import('../src/thaum/made.ts')>('thaum/made.ts');
  const read = (id: string, kind: string) => fromNei(kind, handlers.handlers.find((h) => h.id === id) as never, recipes[handlers.handlers.find((h) => h.id === id)!.chunks[0][0]][0] as NeiRecipe);
  const shaped = read('thaumcraft.arcane.shaped', 'arcane');
  assert.deepEqual([shaped.cols, shaped.list.map((w) => w?.slot ?? null), shaped.out?.slot, shaped.aspects], [3, [0, null, 1, null, 2, null], 3, { aqua: 320 }]);
  const loose = read('thaumcraft.arcane.shapeless', 'arcane');
  assert.deepEqual([loose.cols, loose.list.map((w) => w?.slot)], [undefined, [0, 1]]);
  const infusion = read('thaumcraft.infusion', 'infusion');
  assert.deepEqual([infusion.middle?.slot, infusion.list.map((w) => w?.slot), infusion.instability], [3, [0], 3]);
});

test('a recipe that isn\'t the one the book was built with never shows: the page offers to load the site anew', async () => {
  const { page, has, recipePage, env, hits } = await ready;
  const [id, n, u, sum] = at('crafting.shaped', 0);
  // Another recipe there now, none by that number, no such tab, data from before there were sums.
  const others = [[id, 1, u, sum], [id, 99, u, sum], ['gone', 0, u, sum], [id, n]] as NeiPlace[];
  for (const r of others) {
    const list = await page({ t: 'crafting', recipes: [r] });
    assert.deepEqual([has(list), list.length, typeof list[0].press], [[undefined], 1, 'function'], r.join());
  }
  // Other items by the same numbers count too.
  assert.notEqual(sumOf(recipes[1][0] as NeiRecipe, (i) => keys[i + 1], () => []), sum);
  // The others of the page stay.
  const p: Page = { t: 'crafting', recipes: [others[0], { out: 'a:rod@0', in: ['a:robe@0'] }] };
  assert.ok(has(await page(p)).includes('A:robe@0'));
  const asked: string[] = [], { fetch } = globalThis;
  let anew = 0;
  Object.assign(globalThis, { fetch: async (url: string, init?: RequestInit) => (asked.push(`${init?.cache} ${url}`), new Response('')) });
  Object.assign(location, { reload: () => anew++ });
  hits(recipePage(p, env)).find((h) => h.press)!.press!();
  await new Promise((r) => setTimeout(r, 20));
  Object.assign(globalThis, { fetch });
  assert.equal(anew, 1);
  for (const f of ['thaumonomicon/index.json', 'nei/items.json', 'nei/handlers.json', 'nei/recipes/1.json']) assert.ok(asked.some((a) => a.startsWith('no-cache ') && a.endsWith(f)), f);
});

test('recipes NEI doesn\'t have draw from the book\'s data', async () => {
  const { page, has, stackTip } = await ready;
  const own = async (t: string, r: object) => has(await page({ t, recipes: [r] }));
  assert.deepEqual(await own('arcane', { out: 'a:rod@0', size: [3, 1], in: ['a:gem@0', null, 'a:gem@1'], aspects: { aqua: 5 } }), ['A:gem@0', 'A:gem@1', 'A:rod@0', '§fAqua']);
  assert.deepEqual(await own('crafting', { out: { item: 'a:rod@0', n: 3 }, in: ['a:gem@0', 'a:robe@0'] }), ['A:gem@0', 'A:robe@0', 'A:rod@0']);
  assert.deepEqual(await own('crucible', { out: 'a:rod@0', catalyst: 'a:gem@1', aspects: { gelum: 2, odd: 1 } }), ['A:gem@1', 'A:rod@0', '§fGelum', '§fodd']);
  assert.deepEqual(await own('smelting', { out: 'a:rod@0', in: 'a:robe@0' }), ['A:robe@0', 'A:rod@0']);
  // The result is the item in the middle with a tag: it shows all the same.
  const infused = await page({ t: 'infusion', recipes: [{ out: 'a:robe@0#12345678', in: 'a:robe@0', components: ['a:gem@0', 'a:gem@1', null], instability: 2, research: 'OTHER' }] });
  assert.ok(['A:gem@0', 'A:gem@1', 'A:robe@0'].every((k) => has(infused).includes(k)));
  assert.ok(infused.some((h) => h.stack?.ps.tip?.some((l) => /data that the site/.test(l))));
  const enchant = await page({ t: 'enchant', recipes: [{ name: 'Sharp', maxLevel: 3, xp: 2, instability: 1, components: ['a:gem@0'], aspects: { aqua: 1 } }] });
  assert.deepEqual(has(enchant), ['A:gem@0', 'The item to enchant', '§fAqua']);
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
  const { recipePage, env, hits, has, quiet, knownOf, column } = await ready;
  const p: Page = { t: 'crafting', recipes: [at('crafting.shaped', 0), { out: 'a:robe@0', in: ['a:gem@0'] }, at('crafting.shaped', 1)] };
  knownOf(p);
  await quiet();
  const look = () => hits(recipePage(p, env));
  /** The arrows and the word, from the left; the row is under the kind's name. */
  const PREVIOUS = 0, NEXT = 1, WORD = 2;
  const press = (which: number) => {
    const all = column(recipePage(p, env)), found: Hit[] = [];
    for (let x = 0, was: Hit | null = null; x < env.width; x++) {
      const h = all.at!(x, 20);
      if (h && !was) found.push(h);
      was = h;
    }
    assert.deepEqual(found.map((h) => h.tip), [undefined, undefined, undefined]);
    found[which].press!();
  };
  press(WORD);
  assert.equal(env.turns.get(p)!.still, true);
  env.turns.set(p, { still: true, at: 0 });
  press(NEXT);
  assert.ok(has(look()).includes('A:robe@0'));
  press(PREVIOUS);
  press(PREVIOUS);
  assert.deepEqual(env.turns.get(p), { still: true, at: 2 });
  assert.ok(!has(look()).includes('A:robe@0'));
  press(WORD);
  assert.equal(env.turns.get(p)!.still, false);
  // It goes on from the one it stood at.
  assert.ok(!has(look()).includes('A:robe@0'));
});

test('a recipe that can\'t load can be asked for again, and the others stay', async () => {
  const { page, has, recipePage, env, hits, knownOf, quiet } = await ready;
  const p: Page = { t: 'smelting', recipes: [at('smelting', 0), { out: 'a:rod@0', in: 'a:robe@0' }] };
  const { warn } = console;
  console.warn = () => {};
  const list = await page(p);
  console.warn = warn;
  assert.ok(has(list).includes('A:rod@0'));
  files['nei/recipes/2.json'] = { h: 2, r: SMELTED };
  list.find((h) => h.press && !h.tip)!.press!();
  knownOf(p);
  await quiet();
  // Only two recipes take turns.
  assert.equal(env.turns.has(p), false);
  assert.ok(hits(recipePage(p, env)).some((h) => h.item));
  assert.equal(env.turns.has(p), true);
  // Pages without recipes still make a page.
  for (const odd of [{ t: 'arcane', recipes: [] }, { t: 'crucible' }, { t: 'infusion', recipes: [{}] }] as Page[]) {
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

test('a recipe the game hasn\'t registered isn\'t drawn, whether NEI has it or not', async () => {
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
  assert.ok(await height({ ...raw, unregistered: 1 }) < await height(raw));
  assert.ok(await height(at('crafting.shaped', 0, 1)) < await height(at('crafting.shaped', 0)));
});

test('the slots around an infusion never touch', () => {
  for (let n = 0; n <= 32; n++) {
    const at = ringOf(n);
    assert.equal(at.length, n);
    for (const [i, [x, y]] of at.entries()) {
      assert.ok(Math.max(Math.abs(x), Math.abs(y)) > 18);
      for (const [u, v] of at.slice(i + 1)) assert.ok(Math.max(Math.abs(x - u), Math.abs(y - v)) > 18);
    }
  }
});
