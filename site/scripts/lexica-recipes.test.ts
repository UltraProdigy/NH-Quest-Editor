// The Lexica Botania's recipe, structure and creature pages, on a made-up book: every kind with all its stacks, mana,
// several recipes on a page, removed ones, made-up texts, unknown items, and no picture captured from the game.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Block, Hit } from '../src/book/leaf.ts';
import { readBook } from '../src/lexica/model.ts';
import type { PageEnv } from '../src/lexica/page.ts';
import { KINDS, type Page } from '../src/lexica/pages.ts';
import { siteModules } from './site-modules.ts';

const keys = ['A:gem@0', 'A:gem@1', 'A:rod@0', 'A:robe@0', 'A:altar@0', 'A:pool@0', 'A:stone@0', 'A:flask@0', 'A:drink@0#0000aaaa', 'A:drink@0'];
const names = ['Gem', 'Blue Gem', 'Rod', 'Robe', 'Altar', 'Pool', 'Stone', 'Flask', 'Strong Drink', 'Drink'];
const src = siteModules(async (url) => {
  if (url.endsWith('nei/items.json')) return Response.json({ format: 2, keys, names, mods: keys.map(() => -1), modNames: [], icons: keys.map(() => -1), sheets: [], ore: [] });
  if (url.endsWith('nei/handlers.json')) return Response.json({ format: 1, handlers: [{ id: 'x', name: 'x', kind: 'shaped', count: 0, chunks: [], catalysts: [], height: 130, yShift: 0 }] });
  return new Response('', { status: 404 });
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

const book = readBook({
  categories: [{ key: 'one', name: 'One' }], entries: [{ key: 'e', cat: 0, name: 'Entry', pages: 1, items: {} }],
  stations: { petal: 'a:altar@0', rune: 'a:altar@0', mana: 'a:pool@0', alchemy: 'a:stone@0', elven: 'a:altar@0', brew: 'a:altar@0', terrasteel: 'a:altar@0' },
});

async function setup() {
  const { blocksOf } = await src<typeof import('../src/lexica/page.ts')>('lexica/page.ts');
  const { partOfPool } = await src<typeof import('../src/lexica/recipePage.ts')>('lexica/recipePage.ts');
  const { loadItemKeys } = await src<typeof import('../src/itemKeys.ts')>('itemKeys.ts');
  const { column } = await src<typeof import('../src/book/leaf.ts')>('book/leaf.ts');
  const { Gfx } = await src<typeof import('../src/gui/core.ts')>('gui/core.ts');
  const env = (width = 200): PageEnv => ({
    book, entry: book.byKey.get('e')!, body: { pages: [], ores: { gems: ['a:gem@0', 'a:gem@1'] } }, failed: false, whole: false, width, accent: 0xffffffff,
    turns: new Map(), showWhole() {}, retry() {},
  });
  const blocks = (p: Page, e = env()) => blocksOf({ number: 1, page: p }, e);
  /** What the mouse finds, each once, after drawing the page. */
  const hits = (list: Block[], width = 200) => {
    const all = column(list), seen = new Map<string, Hit>();
    all.draw(new Gfx(canvas), 100, 40);
    for (let y = 0; y < all.h; y += 3) for (let x = 0; x < width; x += 3) {
      const h = all.at!(x, y);
      if (h?.item || h?.stack || h?.press) seen.set(JSON.stringify([h.item, h.stack?.ps.slot, h.stack?.ps.name]), h);
    }
    return [...seen.values()];
  };
  const items = (p: Page, width = 200) => [...new Set(hits(blocks(p, env(width)), width).map((h) => h.stack?.ps.name ?? h.item))].sort();
  const height = (list: Block[]) => list.reduce((n, b) => n + b.h, 0);
  await loadItemKeys();
  return { partOfPool, env, blocks, hits, items, height, column };
}
const ready = setup();

const MADE: [Page, string[]][] = [
  [{ t: 'petal', recipes: [{ out: 'a:rod@0', in: ['a:gem@0', 'a:gem@1'] }] }, ['A:altar@0', 'A:gem@0', 'A:gem@1', 'A:rod@0']],
  [{ t: 'rune', recipes: [{ out: { item: 'a:rod@0', n: 2 }, in: ['a:gem@0', 'a:robe@0', 'a:gem@1'], mana: 8000 }] }, ['A:altar@0', 'A:gem@0', 'A:gem@1', 'A:robe@0', 'A:rod@0']],
  [{ t: 'mana', recipes: [{ out: 'a:rod@0', in: ['a:gem@0'], mana: 120, with: 'alchemy' }] }, ['A:gem@0', 'A:pool@0', 'A:rod@0', 'A:stone@0']],
  [{ t: 'mana', recipes: [{ out: 'a:rod@0', in: ['a:gem@0'], mana: 120 }] }, ['A:gem@0', 'A:pool@0', 'A:rod@0']],
  [{ t: 'elven', recipes: [{ out: 'a:rod@0', in: ['a:gem@0', 'a:robe@0'] }] }, ['A:altar@0', 'A:gem@0', 'A:robe@0', 'A:rod@0']],
  [{ t: 'brew', recipes: [{ name: 'Calm', in: ['a:gem@0', 'a:rod@0', 'a:robe@0'], mana: 40, containers: [{ in: 'a:flask@0', out: 'a:drink@0#0000aaaa', mana: 80 }] }] },
    ['A:altar@0', 'A:drink@0#0000aaaa', 'A:flask@0', 'A:gem@0', 'A:robe@0', 'A:rod@0']],
  [{ t: 'terrasteel', recipes: [{ out: 'a:rod@0', in: ['a:gem@0', 'a:gem@1'], mana: 500000, blocks: [{ item: 'a:stone@0', n: 5 }, 'a:altar@0'] }] },
    ['A:altar@0', 'A:gem@0', 'A:gem@1', 'A:rod@0', 'A:stone@0']],
  [{ t: 'crafting', recipes: [{ out: 'a:rod@0', size: [2, 2], in: ['a:gem@0', null, null, 'a:robe@0'] }] }, ['A:gem@0', 'A:robe@0', 'A:rod@0']],
  [{ t: 'crafting', recipes: [{ out: 'a:rod@0', in: ['a:gem@0', 'a:robe@0', 'a:stone@0'] }] }, ['A:gem@0', 'A:robe@0', 'A:rod@0', 'A:stone@0']],
  [{ t: 'extreme', recipes: [{ out: 'a:rod@0', size: [9, 9], in: Array.from({ length: 81 }, (_, i) => (i === 80 ? 'a:robe@0' : i ? null : 'a:gem@0')) }] }, ['A:gem@0', 'A:robe@0', 'A:rod@0']],
  [{ t: 'shedding', entity: 'Pig', item: 'a:gem@0' }, ['A:gem@0']],
  [{ t: 'multiblock', size: [3, 2, 3], blocks: ['a:altar@0', { item: 'a:stone@0', n: 9 }] }, ['A:altar@0', 'A:stone@0']],
];

test('every kind shows its result, all its ingredients and its station, on narrow pages too', async () => {
  const { items } = await ready;
  for (const [p, want] of MADE) for (const width of [200, 300, 90]) assert.deepEqual(items(p, width), want, `${p.t} at ${width}`);
  // No kind of page is without a test here, but for those that have nothing to show but words.
  assert.deepEqual(Object.keys(KINDS).filter((k) => !MADE.some(([p]) => p.t === k)), ['image', 'entity']);
});

test('no picture captured from the game: pages ask for nothing but item icons', async () => {
  const { hits, blocks } = await ready;
  // The names NEI's data has for them do nothing here either.
  for (const [p] of MADE) hits(blocks({ ...p, bg: 0, fg: 1, pics: [[0, 0, 9, 9]], recipes: p.recipes?.map((r) => ({ ...r, bg: 0, fg: 1 })) } as Page));
  for (const p of [{ t: 'image', texture: 'a:page.png' }, { t: 'entity', entity: 'Pig' }] as Page[]) hits(blocks(p));
  assert.deepEqual(pictures.filter((url) => !/\/icons\//.test(url)), []);
});

test('mana as a part of a full pool', async () => {
  const { partOfPool, blocks, height } = await ready;
  assert.deepEqual([25, 3000, 31250, 500000, 1000000, 2500000].map(partOfPool), ['0.0025%', '0.3%', '3.125%', '50%', '100%', '250%']);
  assert.equal(partOfPool(123456), 'about 12.35%');
  const recipe = { out: 'a:rod@0', in: ['a:gem@0'] };
  assert.ok(height(blocks({ t: 'mana', recipes: [{ ...recipe, mana: 5 }] })) > height(blocks({ t: 'mana', recipes: [recipe] })));
});

test('several recipes take turns: arrows step through all of them, Stop holds one', async () => {
  const { env, blocks, hits, column } = await ready;
  const p: Page = { t: 'crafting', recipes: Array.from({ length: 256 }, (_, i) => ({ out: { item: 'a:rod@0', n: i + 1 }, in: ['a:gem@0'] })) };
  const e = env();
  const row = () => {
    const all = column(blocks(p, e)), found: Hit[] = [];
    for (let x = 0, was: Hit | null = null; x < 200; x++) {
      const h = all.at!(x, 24);
      if (h && !was) found.push(h);
      was = h;
    }
    return found;
  };
  assert.equal(row().length, 3);
  row()[2].press!();
  assert.equal(e.turns.get(p)!.still, true);
  e.turns.set(p, { still: true, at: 0 });
  const made = () => hits(blocks(p, e)).map((h) => h.stack?.ps.slot).filter((s) => s && typeof s === 'object' && s.i === 2).map((s) => (s as { n: number }).n);
  assert.deepEqual(made(), [1]);
  row()[0].press!();
  assert.deepEqual([e.turns.get(p), made()], [{ still: true, at: 255 }, [256]]);
  row()[1].press!();
  assert.deepEqual(made(), [1]);
  row()[2].press!();
  assert.equal(e.turns.get(p)!.still, false);
});

test('what the pack removed: a line for a page, and a mark on a recipe that still shows', async () => {
  const { blocks, height, items } = await ready;
  const p: Page = { t: 'petal', recipes: [{ out: 'a:rod@0', in: ['a:gem@0'] }] }, dead: Page = { t: 'petal', recipes: [{ ...p.recipes![0], removed: 1 }] };
  assert.deepEqual(items(dead), items(p));
  assert.ok(height(blocks(dead)) > height(blocks(p)));
  assert.deepEqual(items({ t: 'crafting', removed: 1 }), []);
  assert.ok(height(blocks({ t: 'crafting', removed: 1 })) >= 20);
});

test('an ore name goes through its items; what the site doesn\'t have is said to be unknown; odd pages still make a page', async () => {
  const { blocks, hits, items } = await ready;
  const ore = hits(blocks({ t: 'mana', recipes: [{ out: 'a:rod@0', in: [{ ore: 'gems' }] }] })).find((h) => h.item?.startsWith('A:gem'))!;
  assert.deepEqual(ore.stack!.ps.slot, { i: [0, 1], n: 1 });
  assert.ok(items({ t: 'mana', recipes: [{ out: 'b:gone@0', in: ['a:gem@0'] }] }).includes('Unknown item'));
  const { error } = console;
  const said: unknown[] = [];
  console.error = (...a) => said.push(a);
  for (const t of Object.keys(KINDS)) for (const more of [{}, { recipes: [] }, { recipes: [{}] }]) assert.ok(blocks({ t, ...more }).length > 0, t);
  console.error = error;
  assert.deepEqual(said, []);
});

test('texts that are in the data stand over and under what a page shows', async () => {
  const { blocks, height } = await ready;
  for (const [p] of [...MADE, [{ t: 'image' }]] as [Page][]) {
    const plain = height(blocks(p)), under = height(blocks({ ...p, text: 'Made up.' }));
    assert.ok(under > plain, p.t);
    assert.ok(height(blocks({ ...p, text: 'Made up.', top: 'Made up too.<br>Really.' })) > under, p.t);
  }
  // Read as text: what looks like HTML is only words.
  const tag = '<img src=x onerror=boom()>';
  assert.ok(height(blocks({ t: 'text', text: tag })) >= 10);
});
