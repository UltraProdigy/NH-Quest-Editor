// The pictures of the Lexica Botania, on a made-up book: how a frame grows, which picture goes where and how large, what
// stands there without them, that they load only when they show, and that everything on the paper can be read.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { contrast, inked, READABLE, wordsOn } from '../src/book/ink.ts';
import type { Block } from '../src/book/leaf.ts';
import type { Side } from '../src/book/grow.ts';
import { readBook, type Book } from '../src/lexica/model.ts';
import type { PageEnv } from '../src/lexica/page.ts';
import type { Page } from '../src/lexica/pages.ts';
import { siteModules } from './site-modules.ts';

const keys = ['A:gem@0', 'A:rod@0', 'A:altar@0'];
const src = siteModules(async (url) => {
  if (url.endsWith('nei/items.json')) return Response.json({ format: 2, keys, names: ['Gem', 'Rod', 'Altar'], mods: keys.map(() => -1), modNames: [], icons: keys.map(() => -1), sheets: [], ore: [] });
  if (url.endsWith('nei/handlers.json')) return Response.json({ format: 1, handlers: [{ id: 'x', name: 'x', kind: 'shaped', count: 0, chunks: [], catalysts: [], height: 130, yShift: 0 }] });
  return new Response('', { status: 404 });
});
Object.assign(document, { body: { classList: { contains: () => false } } });
/** The files asked for. */
const asked: string[] = [];
/** Pictures of 256 by 256 that load at once, but for those called "gone". */
class Picture {
  onload?: () => void;
  onerror?: () => void;
  url = '';
  naturalWidth = 256;
  naturalHeight = 256;
  width = 256;
  height = 256;
  set src(url: string) {
    this.url = url.replace(/.*\/books\/lexica\//, '');
    asked.push(this.url);
    queueMicrotask(() => (/gone/.test(url) ? this.onerror : this.onload)?.());
  }
}
Object.assign(globalThis, { Image: Picture });

type Drawn = { file: string; from: number[]; to: number[] };
/** A canvas that notes the pictures drawn on it. */
function sheet() {
  const drawn: Drawn[] = [];
  const g = new Proxy({} as Record<string, unknown>, {
    get: (t, k) => t[k as string] ?? (k === 'drawImage'
      ? (img: Picture, ...a: number[]) => void (img instanceof Picture && drawn.push({ file: img.url, from: a.slice(0, 4), to: a.slice(4) }))
      : () => ({ addColorStop() {} })),
    set: (t, k, v) => ((t[k as string] = v), true),
  });
  return { drawn, g: g as unknown as CanvasRenderingContext2D };
}

// Only the mana bar's coloured copy gets a canvas of its own; all else is drawn straight where it goes.
Object.assign(document, { createElement: () => ({ style: {}, width: 0, height: 0, getContext() {
  return this.height > 0 && this.height <= 5 ? sheet().g : null;
} }) });

const NAMES = ['lexicon', 'paper', 'craftingOverlay', 'manaInfusionOverlay', 'petalOverlay', 'terrasteelOverlay', 'elvenTradeOverlay', 'sheddingOverlay', 'multiblockOverlay', 'manaHud', 'categories/index', 'lexiconCraftingOverlay'];
const bookOf = (pictures: Record<string, string>): Book => readBook({
  categories: [{ key: 'one', name: 'One', ...(pictures.lexicon ? { pic: pictures.lexicon.replace('lexicon', 'one') } : {}) }], entries: [{ key: 'e', cat: 0, name: 'Entry', pages: 1, items: {} }], pictures,
  stations: { petal: 'a:altar@0', rune: 'a:altar@0', mana: 'a:altar@0', alchemy: 'a:altar@0', elven: 'a:altar@0', brew: 'a:altar@0', terrasteel: 'a:altar@0' },
});
const full = bookOf(Object.fromEntries(NAMES.map((n) => [n, `${n}.png`]))), bare = bookOf({}), broken = bookOf(Object.fromEntries(NAMES.map((n) => [n, `gone-${n}.png`])));

async function setup() {
  const { blocksOf, picturesFor, lieOf } = await src<typeof import('../src/lexica/page.ts')>('lexica/page.ts');
  const { loadItemKeys } = await src<typeof import('../src/itemKeys.ts')>('itemKeys.ts');
  const { column } = await src<typeof import('../src/book/leaf.ts')>('book/leaf.ts');
  const { artsReady } = await src<typeof import('../src/book/art.ts')>('book/art.ts');
  const { Gfx } = await src<typeof import('../src/gui/core.ts')>('gui/core.ts');
  const art = await src<typeof import('../src/lexica/art.ts')>('lexica/art.ts');
  await loadItemKeys();
  const env = (book: Book, width: number, scale: number): PageEnv => ({
    book, entry: book.byKey.get('e')!, body: { pages: [], ores: {} }, failed: false, whole: false, width, height: 300, scale, accent: 0xff000000, ink: art.INK, turns: new Map(), showWhole() {}, retry() {},
  });
  /** A page once its pictures are there or failed, and what is drawn of them. */
  const show = async (page: Page, book = full, width = 210, scale = 2) => {
    const leaf = { number: 1, page };
    await artsReady(picturesFor(leaf, book), 1000);
    const all: Block = column(blocksOf(leaf, env(book, width, scale))), { g, drawn } = sheet(), gfx = new Gfx(g);
    gfx.s = gfx.base = scale;
    all.draw(gfx, -1, -1);
    return { drawn: drawn.filter((d) => !/icons\//.test(d.file)), h: all.h, all };
  };
  return { show, art, artsReady, Gfx, lieOf, picturesFor };
}
const ready = setup();

const cell = 'a:gem@0', out = 'a:rod@0';
const PAGES: [Page, string[]][] = [
  [{ t: 'petal', recipes: [{ out, in: [cell, cell] }] }, ['petalOverlay']],
  [{ t: 'rune', recipes: [{ out, in: [cell], mana: 8000 }] }, ['petalOverlay', 'manaHud']],
  [{ t: 'mana', recipes: [{ out, in: [cell], mana: 120, with: 'alchemy' }] }, ['manaInfusionOverlay', 'manaHud']],
  [{ t: 'elven', recipes: [{ out, in: [cell] }] }, ['elvenTradeOverlay']],
  [{ t: 'terrasteel', recipes: [{ out, in: [cell, cell, cell], mana: 5 }] }, ['terrasteelOverlay', 'manaHud']],
  [{ t: 'crafting', recipes: [{ out, size: [3, 3], in: Array(9).fill(cell) }] }, ['craftingOverlay']],
  [{ t: 'crafting', recipes: [{ out, in: [cell, cell] }] }, ['craftingOverlay']],
  [{ t: 'extreme', recipes: [{ out, size: [9, 9], in: Array(81).fill(cell) }] }, ['lexiconCraftingOverlay']],
  [{ t: 'multiblock', size: [3, 2, 3], blocks: ['a:altar@0'] }, ['multiblockOverlay']],
  [{ t: 'shedding', entity: 'Pig', item: cell }, ['sheddingOverlay']],
  [{ t: 'image', pic: 'page.png' }, ['page']],
  [{ t: 'brew', recipes: [{ name: 'Calm', in: [cell], mana: 40, containers: [{ in: cell, out, mana: 80 }] }] }, []],
  [{ t: 'text', text: 'Made up.' }, []],
];

test('a side grows to any length: its ends stay, its middle goes on without a seam, stitches are never cut', async () => {
  const { pieces } = await src<typeof import('../src/book/grow.ts')>('book/grow.ts');
  const side: Side = { start: [2, 10], middle: [12, 24], end: [50, 14] };
  for (const s of [side, { ...side, step: 6 }, { ...side, plain: true }]) for (let length = 5; length < 200; length++) {
    const all = pieces(length, s);
    let at = 0;
    for (const p of all) {
      assert.equal(p.at, at);
      at += p.length;
      assert.ok(p.from >= 2 && p.from + p.size <= 64);
    }
    assert.equal(at, length);
    if (length < 24) continue;
    assert.deepEqual([all[0], all[all.length - 1]], [{ from: 2, size: 10, at: 0, length: 10 }, { from: 50, size: 14, at: length - 14, length: 14 }]);
    const middle = all.slice(1, -1);
    if (s.step) {
      const whole = middle.filter((p) => p.size === 6);
      assert.equal(whole.length, Math.floor((length - 24) / 6));
      assert.ok(whole.every((p) => p.length === 6 && (p.from - 12) % 6 === 0));
    } else if (!s.plain) {
      // Every pixel lies beside one that it lies beside in the picture, or beside itself.
      const row = middle.flatMap((p) => Array.from({ length: p.length }, (_, i) => (p.back ? p.from + p.size - 1 - i : p.from + i)));
      for (let i = 1; i < row.length; i++) assert.ok(Math.abs(row[i] - row[i - 1]) <= 1, `${length} ${i}`);
    }
  }
});

test('colours on paper: all of them can be read, and only those that can\'t are changed', async () => {
  const { art } = await ready;
  const { INK, WARN, KIND_COLOR, PAPER, RIBBON_INK, accentOf } = art;
  const colours = [INK.text, INK.dim, INK.link, INK.lit, WARN, KIND_COLOR.elven, KIND_COLOR.relic, accentOf(null), ...['basics', 'mana', 'generationFlowers', 'baubles', 'misc'].map(accentOf)];
  for (const c of colours) assert.ok(contrast(c, PAPER) >= READABLE, c.toString(16));
  assert.ok(contrast(RIBBON_INK, 0x1d581e) >= READABLE);
  assert.equal(inked(0x0000aa, PAPER), 0xff0000aa);
  const seen = [...wordsOn(PAPER)('§0§1§4§5§6§7§a§b§e§f§lx§r').matchAll(/§x((?:§[0-9a-f]){6})/g)].map((m) => parseInt(m[1].replaceAll('§', ''), 16));
  assert.ok(seen.length >= 6 && seen.every((c) => contrast(c, PAPER) >= READABLE));
  assert.equal(wordsOn(PAPER)('§0a§1b§lc§r'), '§0a§1b§lc§r');
});

test('every kind of page has the game\'s picture under it, inside the page at any width', async () => {
  const { show } = await ready;
  for (const [page, want] of PAGES) for (const [width, scale] of [[210, 2], [300, 2], [228, 1], [209, 4.8], [90, 2]]) {
    const { drawn, h } = await show(page, full, width, scale), at = `${page.t} at ${width}`;
    assert.deepEqual([...new Set(drawn.map((d) => d.file))], want.map((n) => `${n}.png`), at);
    for (const { from: [x, y, w, H], to: [X, Y, W, HH] } of drawn) {
      // Only what the game shows of them.
      assert.ok(x >= 0 && y >= 0 && x + w <= 146 && y + H <= 180, at);
      assert.ok(W > 0 && X >= -scale * 8 && X + W <= (width + 8) * scale && Y + HH <= h * scale + 1, `${at} ${[X, Y, W, HH]}`);
    }
  }
});

test('recipes\' pictures keep whole pixels, a page\'s own is as wide as the page', async () => {
  const { show } = await ready;
  for (const [page] of PAGES.filter(([p]) => !['image', 'text', 'brew'].includes(p.t))) for (const scale of [1, 2, 3, 4.8]) {
    const [{ from, to }] = (await show(page, full, 210, scale)).drawn;
    const k = to[2] / from[2];
    assert.ok(Number.isInteger(k) && k === to[3] / from[3], `${page.t} at ${scale}: ${k}`);
  }
  const [{ to }] = (await show({ t: 'image', pic: 'page.png' }, full, 210, 2)).drawn;
  assert.deepEqual([to[0], to[2]], [0, 420]);
  const { seenPart } = await src<typeof import('../src/book/art.ts')>('book/art.ts');
  const px = new Uint8Array(5 * 4 * 4);
  for (const [x, y] of [[1, 1], [3, 2]]) px[(y * 5 + x) * 4 + 3] = 255;
  assert.deepEqual([seenPart(px, 5, 4), seenPart(new Uint8Array(80), 5, 4)], [[1, 1, 3, 2], null]);
});

test('without the pictures, or with files that can\'t load, every page still shows everything', async () => {
  const { show, art, Gfx, lieOf } = await ready;
  const { warn } = console;
  console.warn = () => {};
  const items = (all: Block) => {
    const seen = new Set<string>();
    for (let y = 0; y < all.h; y += 2) for (let x = 0; x < 210; x += 2) seen.add(all.at!(x, y)?.item ?? '');
    return [...seen].sort();
  };
  for (const [page] of PAGES) {
    const p = page.pic ? { ...page, pic: 'gone.png' } : page;
    const [a, b, c] = [await show(page), await show(page.pic ? { t: 'image' } : p, bare), await show(p, broken)];
    assert.deepEqual([b.drawn, c.drawn], [[], []], page.t);
    assert.deepEqual([items(b.all), items(c.all)], [items(a.all), items(a.all)], page.t);
    assert.ok(b.h >= 10 && c.h >= 10);
  }
  for (const book of [null, bare, broken]) {
    if (book) await (await ready).artsReady(art.firstUrls(book), 1000);
    const { g, drawn } = sheet(), gfx = new Gfx(g);
    art.drawBook(gfx, book, { frame: { x: 8, y: 3, w: 300, h: 200 }, leaves: [{ box: { x: 14, y: 10, w: 286, h: 185 }, turned: false }] });
    art.drawRibbon(gfx, book, 0, 11, 90);
    art.drawBow(gfx, book, 0, 11, 90);
    art.arrowsOf(book)(gfx, 0, 0, 20, 14, true, true);
    art.drawCategory(gfx, book, book && book.categories[0], 0, 0, 16);
    assert.deepEqual(drawn, []);
  }
  assert.equal(lieOf({ number: 1, page: { t: 'lore', text: 'x' } }, bare).under, undefined);
  console.warn = warn;
});

test('the frame covers its box with whole pixels, one leaf or two', async () => {
  const { art, artsReady, Gfx } = await ready;
  await artsReady(art.firstUrls(full), 1000);
  const { layoutOf } = await import('../src/lexica/layout.ts');
  for (const [W, H, phone] of [[640, 400, false], [960, 540, false], [500, 800, false], [390, 844, true], [300, 240, false]] as const) {
    const box = layoutOf(W, H, { phone, open: false, cats: 150, foot: () => 13 }), { g, drawn } = sheet(), gfx = new Gfx(g);
    // No second canvas here: the parts are drawn where they go.
    art.drawBook(gfx, full, box);
    assert.ok(drawn.length > 20);
    let area = 0;
    for (const { from, to } of drawn) {
      area += to[2] * to[3];
      // Nothing is stretched but the gaps between stitches.
      assert.ok(from[2] === to[2] && (from[3] === to[3] || from[3] === 1), JSON.stringify([from, to]));
    }
    const leaves = box.leaves.reduce((n, { box: b }) => n + b.w * b.h, 0);
    assert.ok(area >= leaves + 2 * (box.frame.w * 7 + box.frame.h * 6), `${W}x${H}`);
  }
});

test('a page asks for its own pictures and nothing else, and for each once', async () => {
  const { picturesFor, show } = await ready;
  const names = (p: Page) => picturesFor({ number: 1, page: p }, full).filter(Boolean).map((u) => u!.replace(/.*\/books\/lexica\//, ''));
  assert.deepEqual([names({ t: 'text', text: 'a' }), names({ t: 'lore' }), names({ t: 'image', pic: 'p.png' })], [[], ['paper.png'], ['p.png']]);
  assert.deepEqual(names({ t: 'constructor' }), []);
  assert.deepEqual(picturesFor({ number: 0, page: null }, full), []);
  for (const [page, want] of PAGES) assert.deepEqual(names(page), want.map((n) => `${n}.png`), page.t);
  asked.length = 0;
  for (const [page] of PAGES) await show(page);
  assert.deepEqual(asked.filter((u) => !/icons/.test(u)), []);
});

test('the Thaumonomicon uses nothing of this, and shared parts stay dark without the paper\'s ink', async () => {
  const dir = new URL('../src/thaum/', import.meta.url);
  for (const f of readdirSync(dir)) assert.doesNotMatch(readFileSync(new URL(f, dir), 'utf8'), /lexica|book\/art\.ts/i, f);
  const { inkOf, DIM, BRIGHT, LINK } = await src<typeof import('../src/book/leaf.ts')>('book/leaf.ts');
  assert.deepEqual([DIM, BRIGHT, LINK], [0xffa7acb8, 0xffe6e6ea, 0xff8fc7ff]);
  assert.equal(inkOf({ width: 1, accent: 0 }).over, undefined);
});
