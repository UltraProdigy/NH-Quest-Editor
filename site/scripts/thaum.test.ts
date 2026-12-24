// The Thaumonomicon's map, on made-up research: what shows and where, lines, hits, search, addresses, the hover
// box, and an index that is missing or broken.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { argsOf, entryAt, placeOf, readBook, searchBook, type Book } from '../src/thaum/model.ts';
import { boxAt, cellAt, centreOf, secretOf, shapeOf, startOf, tabSlots, tabWidths } from '../src/thaum/map.ts';
import { describe } from '../src/thaum/tip.ts';
import { drawnTabs, glyphOf, GLYPHS, MARKS, tabHue, tabPicture, TILE, tileOf } from '../src/thaum/pictures.ts';
import { matchPath, normRoute, pathOf } from '../src/routes.ts';
import { siteModules } from './site-modules.ts';

const names = { item: (k: string) => `item ${k}`, mob: (k: string) => `mob ${k}` };
const make = () => ({
  chunks: ['pages/a.json'],
  tabs: [{ key: 'ONE', name: 'First' }, { key: 'Two', name: 'Second' }, { key: 'EMPTY', name: 'Empty' }],
  aspects: [{ tag: 'aqua', name: 'Aqua', color: '#3cd4fc' }],
  research: [
    { key: 'ROOT', tab: 0, at: [0, 0], name: 'Root of it', pages: 2, flags: ['round', 'autoUnlock'] },
    { key: 'CHILD', tab: 0, at: [2, -1], name: '§4§lGreen §rTea', pages: 1, parents: [0, 4], hiddenParents: [3], flags: ['secondary', 'concealed', 'hidden'], aspects: { aqua: 3, odd: 9 }, complexity: 2, warp: 1, triggers: { items: ['a:b@0'], entities: ['X.Bat'], aspects: ['aqua'], kills: ['Ghast'] } },
    { key: 'CAP', tab: 0, at: [0, 0], name: 'Cap', flags: ['virtual'] },
    { key: 'AURA.x', tab: 0, at: [2, -1], name: 'tc.research_name.AURA.x', flags: ['virtual'] },
    { key: '@odd key: 1/2', tab: 1, at: [5, 5], name: 'Teapot', pages: 3, from: 'CHILD', siblings: [0] },
    { key: 'LOST', tab: 0, at: [1, 3], name: 'Steam', pages: 1, hiddenParents: [0, 1, 2, 6, 7, 8], flags: ['lost', 'special'] },
    ...[6, 7, 8].map((n) => ({ key: `N${n}`, tab: 0, at: [n, 0], name: `Extra ${n}`, pages: 1 })),
  ],
});
const book = readBook(make());
const get = (key: string, b: Book = book) => b.byKey.get(key)!;

test('everything shows but research with only a language key, each in a cell of its own', () => {
  assert.equal(book.entries[3], null);
  assert.equal(book.byKey.has('AURA.x'), false);
  assert.deepEqual(['CHILD', 'LOST', 'ROOT'].map((k) => secretOf(get(k))), ['hidden', 'lost', null]);
  assert.deepEqual(['ROOT', 'CHILD', 'LOST'].map((k) => shapeOf(get(k))), ['round', 'secondary', 'plain']);
  // The one the game never draws gives way.
  assert.deepEqual([get('ROOT').col, get('ROOT').row], [0, 0]);
  assert.equal(Math.abs(get('CAP').col) + Math.abs(get('CAP').row), 1);
  for (const t of book.tabs) assert.equal(t.cells.size, t.entries.length);
  assert.deepEqual(book.tabs[1].area, { x0: 5, y0: 5, x1: 5, y1: 5 });
  assert.equal(get('CHILD').plain, 'Green Tea');
});

test('lines join entries of one tab, and many hidden ones wait for the mouse', () => {
  const lines = book.tabs[0].lines.map((l) => [l.from.key, l.to.key, l.hidden, l.quiet]);
  assert.deepEqual(lines.filter((l) => l[1] === 'CHILD'), [['ROOT', 'CHILD', false, false]]);
  assert.equal(lines.filter((l) => l[1] === 'LOST' && l[2] && l[3]).length, 6);
  assert.deepEqual(book.tabs[1].lines, []);
});

test('the entry under a point is the one whose cell it is in', () => {
  for (const e of book.tabs[0].entries) {
    const [x, y] = centreOf(e);
    for (const d of [-12, 0, 11]) assert.equal(entryAt(book.tabs[0], ...cellAt(x + d, y + d)), e);
  }
  assert.equal(entryAt(book.tabs[0], ...cellAt(-1000, 3)), null);
});

test('a tab opens at its middle, or at most of its entries when it is larger than the view', () => {
  assert.deepEqual(startOf(book.tabs[1], 300, 300), [132, 132]);
  const [x] = startOf(book.tabs[0], 50, 300);
  assert.ok(x > 0 && x < 9 * 24);
  assert.ok(startOf(book.tabs[2], 300, 300).every(Number.isFinite));
});

test('tabs go down both sides, in pages when the window is low', () => {
  const all = tabSlots(27, 14 * 24, 0);
  assert.deepEqual([all.pages, all.slots.length, all.slots[13], all.slots[14]], [1, 27, { tab: 13, side: 0, row: 13 }, { tab: 14, side: 1, row: 0 }]);
  // The same in a tall window: half on each side.
  assert.deepEqual(tabSlots(27, 30 * 24, 0).slots, all.slots);
  const seen: number[] = [];
  const { pages } = tabSlots(27, 6 * 24, 0);
  for (let p = 0; p < pages; p++) {
    const s = tabSlots(27, 6 * 24, p);
    // The last place of a side is the page button's.
    assert.ok(s.slots.every((t) => t.row < 5) && s.perSide === 5);
    seen.push(...s.slots.map((t) => t.tab));
  }
  assert.deepEqual(seen, Array.from({ length: 27 }, (_, i) => i));
  assert.equal(tabSlots(27, 6 * 24, 99).page, pages - 1);
  assert.ok(tabSlots(27, 0, 0).slots.length > 0);
});

test('tabs show their names when the map keeps half the window and its header', () => {
  const names = [40, 90, 20, 60];
  // Two on each side: the longest of a side is its width.
  const wide = tabWidths(names, 640, 390);
  assert.deepEqual(wide, { named: true, sides: [119, 89] });
  const icons = { named: false, sides: [24, 24] };
  // The frame needs 280 for its header here, and both sides take 212.
  assert.deepEqual([tabWidths(names, 492, 390), tabWidths(names, 491, 390)], [wide, icons]);
  // Longer names: half the window counts.
  const long = [200, 200, 200, 200];
  assert.deepEqual([tabWidths(long, 924, 390).named, tabWidths(long, 923, 390)], [true, icons]);
  // In pages, a side has one width for all of them.
  assert.deepEqual(tabWidths([10, 20, 30, 80], 640, 48).sides, tabWidths([10, 20, 30, 80], 640, 390).sides);
  assert.deepEqual(tabWidths([10, 20, 30, 40, 90, 20], 640, 48).sides, [119, 69]);
  assert.deepEqual(tabWidths([], 640, 390).sides, [24, 24]);
});

test('a tapped entry\'s box stays inside the window', () => {
  for (const [x, y] of [[0, 0], [370, 0], [0, 580], [370, 580], [190, 300]]) {
    const [mx, my] = boxAt({ x, y, size: 24 }, 200, 90, 390, 600);
    assert.ok(mx + 12 >= 4 && mx + 12 + 200 + 4 < 390 && my - 12 >= 4 && my - 12 + 90 + 4 <= 600, `${x},${y}`);
  }
});

test('search finds names on every tab, without their colour codes', () => {
  const found = (q: string) => searchBook(book, q).map((e) => e.key);
  assert.deepEqual(found('tea'), ['@odd key: 1/2', 'CHILD', 'LOST']);
  assert.deepEqual(found('TEA green'), ['CHILD']);
  assert.deepEqual(found('§4§lgreen'), ['CHILD']);
  for (const q of ['', '  ', 'research_name', 'nothing']) assert.deepEqual(found(q), []);
  assert.equal(searchBook(book, 'e', 2).length, 2);
});

test('search finds subtitles after names, and the box shows them', () => {
  const raw = make();
  Object.assign(raw.research[0], { about: '§oWhere tea begins' });
  const b = readBook(raw);
  assert.deepEqual(searchBook(b, 'tea').map((e) => e.key), ['@odd key: 1/2', 'CHILD', 'LOST', 'ROOT']);
  assert.deepEqual(searchBook(b, 'begins').map((e) => e.key), ['ROOT']);
  assert.deepEqual(describe(b, get('ROOT', b), 0, names).slice(0, 2), ['Root of it', '§7§oWhere tea begins']);
});

test('an address names a tab, an entry and its page, and an unknown one opens the map', () => {
  const at = (...args: string[]) => argsOf(book, placeOf(book, args, 1));
  assert.deepEqual(at(), ['Two']);
  assert.deepEqual(at('ONE'), ['ONE']);
  assert.deepEqual(at('ONE', 'CHILD'), ['ONE', 'CHILD']);
  assert.deepEqual(at('ONE', 'ROOT', '2'), ['ONE', 'ROOT', '2']);
  for (const page of ['3', '0', '-1', 'x', '1e1']) assert.deepEqual(at('ONE', 'ROOT', page), ['ONE', 'ROOT']);
  // An entry is found wherever it is; one that isn't there, or doesn't show, leaves its tab.
  assert.deepEqual(at('nope', 'CHILD'), ['ONE', 'CHILD']);
  assert.deepEqual(at('ONE', 'nope'), ['ONE']);
  assert.deepEqual(at('ONE', 'AURA.x'), ['ONE']);
  assert.deepEqual(at('nope', 'constructor'), ['Two']);
  assert.deepEqual(argsOf(book, placeOf(book, ['nope'], 99)), ['ONE']);
  // Any key survives the address bar.
  const args = ['Two', '@odd key: 1/2', '3'];
  const path = pathOf('thaumonomicon', args);
  assert.equal(path, '/thaumonomicon/Two/@odd%20key:%201%2F2/3');
  assert.deepEqual(matchPath(path)!.args.map(decodeURIComponent), args);
  assert.deepEqual(at(...args), args);
});

test('the box over an entry says what the map can\'t', () => {
  const said = (key: string, here = 0) => describe(book, get(key), here, names);
  const child = said('CHILD');
  const text = child.filter((l) => typeof l === 'string').join('\n');
  assert.equal(child[0], '§4§lGreen §rTea');
  for (const s of ['Needs: §fRoot of it, Teapot (Second)', 'Complexity: §f2', 'Warp: 1', 'Hidden:', 'Concealed:', 'item a:b@0, mob X.Bat', 'with: §fAqua', 'killing: §fmob Ghast', 'Opens in the book (1 page)'])assert.ok(text.includes(s), s);
  // The hidden parent without a name isn't listed.
  assert.ok(!text.includes('Also needs') && !text.includes('tc.research_name'));
  assert.deepEqual(child.filter((l) => typeof l !== 'string').map((l) => l.aspects.map(([a, n]) => [a.name, n])), [[['odd', 9], ['Aqua', 3]]]);
  assert.ok(said('LOST').join().includes('Also needs'));
  const copy = said('@odd key: 1/2').join('\n');
  for (const s of ['On the tab Second', 'Copied from: §fGreen Tea (First)', 'Comes with it: §fRoot of it (First)']) assert.ok(copy.includes(s), s);
  assert.ok(!said('@odd key: 1/2', 1).join().includes('On the tab'));
  assert.equal(said('CAP').at(-1), '§8No pages');
});

test('an index that makes no sense is refused; an entry that doesn\'t is left out', () => {
  for (const raw of [null, {}, [], 'x', { tabs: [], research: [] }, { tabs: [{ key: 'A' }] }]) assert.throws(() => readBook(raw), /not readable/);
  const odd = make() as { research: unknown[]; aspects?: unknown };
  delete odd.aspects;
  odd.research.push(null, { key: 'A', tab: 9, at: [0, 0], name: 'A' }, { key: 'B', tab: 0, at: [0], name: 'B' }, { key: 'C', tab: 0, at: [0.5, 1], name: 'C' }, { tab: 0, at: [1, 1] }, { key: 'D', tab: 0, at: [4, 4], parents: [99, -1, 9, 0] });
  const b = readBook(odd);
  assert.equal(b.tabs[0].entries.length, book.tabs[0].entries.length + 1);
  assert.deepEqual([get('D', b).plain, get('D', b).parents, b.tabs[0].lines.filter((l) => l.to.key === 'D').length], ['D', [0], 1]);
  assert.ok(describe(b, get('CHILD', b), 0, names).length);
});

test('our own pictures: one per tab, all square, and backgrounds that repeat', () => {
  assert.equal(new Set(drawnTabs.map((k) => tabPicture(k).join())).size, 27);
  for (const p of [...drawnTabs.map(tabPicture), tabPicture('nope'), ...Object.values(GLYPHS), ...Object.values(MARKS)]) {
    assert.ok(p.every((row) => row.length === p.length && /^[.#a]+$/.test(row)), p.join('\n'));
  }
  assert.ok(tabHue('constructor') >= 0 && tabHue('constructor') < 360);
  for (const k of [...drawnTabs, 'nope']) {
    const t = tileOf(k);
    assert.equal(t.length, TILE * TILE);
    assert.ok(t.includes(1) && t.filter((v) => v === 0).length > t.length * 0.7, k);
  }
  const kind = (key: string, plain: string) => glyphOf({ key, plain });
  assert.deepEqual(['thaumcraft:iteminkwell@0', 'thaumcraft:itemthaumometer@0'].map((icon) => glyphOf({ key: 'X', plain: 'X', icon })), ['quill', 'notes']);
  assert.deepEqual([kind('A', 'Enchantment: B'),kind('B', 'Focus Upgrades'), kind('C', 'Auras and Nodes'), kind('D', 'Anything')], ['enchantment', 'upgrade', 'aura', 'notes']);
});

test('the screen keeps its address while loading, says when the index is gone, and finds an entry once it is there', async () => {
  let index: unknown = null;
  let asked = 0;
  const src = siteModules(async (url) => {
    if (!url.endsWith('books/thaumonomicon/index.json')) return new Response('', { status: 404 });
    asked++;
    return index ? Response.json(index) : new Response('', { status: 404 });
  });
  const { ThaumScreen, thaumAt } = await src<typeof import('../src/thaum/screen.ts')>('thaum/screen.ts');
  const { loadThaum } = await src<typeof import('../src/thaum/data.ts')>('thaum/data.ts');
  const at = (...args: string[]) => thaumAt(null, () => null as never, args);
  assert.equal(asked, 0);
  const screen = at('ONE', 'CHILD');
  assert.ok(screen instanceof ThaumScreen);
  assert.equal(normRoute(screen.route()), '#/thaumonomicon/ONE/CHILD');
  await assert.rejects(loadThaum(), /HTTP 404/);
  // Asked for again, not remembered as missing.
  index = make();
  await loadThaum();
  const again = at('nope', '@odd key: 1/2', '2');
  assert.equal(pathOf('thaumonomicon', matchPath(again.route().slice(1))!.args.map(decodeURIComponent)), '/thaumonomicon/Two/@odd%20key:%201%2F2/2');
  assert.equal(again.title(), 'Teapot');
  const map = again.parent as InstanceType<typeof ThaumScreen>;
  assert.deepEqual([map.route(), map.title()], ['#/thaumonomicon/Two', 'Second · Thaumonomicon']);
  assert.deepEqual(map.menuRows().map((r) => [r.name, r.here]), [['First', false], ['Second', true], ['Empty', false]]);
  // One without pages has no book: the map, marked, at its own address.
  const bare = at('ONE', 'CAP');
  assert.ok(bare instanceof ThaumScreen);
  assert.deepEqual([bare.route(), bare.title()], ['#/thaumonomicon/ONE/CAP', 'Cap']);
});
