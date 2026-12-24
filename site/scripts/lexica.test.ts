// The Lexica Botania's reader, on a made-up book: its index, search, addresses, page numbers with and without the
// book's texts, where things go, history steps, and files that can't load.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { argsOf, entryOf, kindOf, placeOf, readBook, searchBook, standIn } from '../src/lexica/model.ts';
import { bodyFrom, leafAt, leavesOf, missingText, pageText, paperText, type Page } from '../src/lexica/pages.ts';
import { categoryColumn, foundRows, heightOf, indexRows, rowAt, type Row } from '../src/lexica/rows.ts';
import { creditLines } from '../src/book/words.ts';
import { layoutOf, type Box } from '../src/lexica/layout.ts';
import { categoryHue, HUE, knownCategories, LEAF, MARKS } from '../src/lexica/pictures.ts';
import type { Screen } from '../src/gui/screen.ts';
import { siteModules } from './site-modules.ts';

const index = (moved = 'pages/before.json') => ({
  format: 'nh-quest-editor.lexica.v1', chunks: ['pages/a.json', 'pages/gone.json', moved],
  categories: [{ key: 'one', name: 'First Things' }, { key: 'two', name: '§aSecond Things' }],
  start: [2, 0, 99],
  entries: [
    { key: 'pond', cat: 0, name: 'Pond', first: 1, type: 'minecraft', icon: 'a:gem@0', items: { 'a:gem@0': 1, 'a:rod@0': 2 }, chunk: 0, pages: 6 },
    { key: 'a:b.name', cat: 0, name: 'Apple', type: 'alfheim', from: '[Orchard]', chunk: 0, pages: 1 },
    { key: 'told', cat: 1, name: 'Told Tale', type: 'minecraft', tagline: 'Made up for this test', items: { 'a:robe@0': 1, 'gone:item@0': 1 }, chunk: 0, pages: 3 },
    { key: 'crown', cat: 1, name: 'Crown', first: 1, hidden: 1, type: 'relic', chunk: 1, pages: 1 },
    { key: 'moved', cat: 1, name: 'Rod Rack', type: 'minecraft', items: { 'a:rod@0': 1 }, chunk: 2, pages: 1 },
    { key: 'odd', cat: 9, name: 'Nowhere' }, null, { key: 'pond', cat: 1, name: 'Twice' },
  ],
});
const pages: Page[] = [{ t: 'text' }, { t: 'mana' }, { t: 'lore' }, { t: 'crafting', removed: 1 }, { t: 'nonsense' }, { t: 'image' }];
const told: Page[] = [{ t: 'text', text: 'One.<br>&4Two&0.' }, { t: 'text' }, { t: 'rune', text: 'Under it.' }];
const chunk = { entries: { pond: pages, told, 'a:b.name': [{ t: 'text' }] }, ores: {} };
const NAMES: Record<string, string> = { 'a:gem@0': 'Gem', 'a:rod@0': 'Rod', 'a:robe@0': '§eOld Robe' };
const nameOf = (key: string) => NAMES[key];
const book = readBook(index());
const get = (key: string) => book.byKey.get(key)!;

test('the index: categories with their priority entries first, addons named, and nothing that makes no sense', () => {
  assert.deepEqual(book.categories.map((c) => [c.name, c.entries.map((e) => e.key)]), [['First Things', ['pond', 'a:b.name']], ['Second Things', ['crown', 'told', 'moved']]]);
  assert.deepEqual(book.start.map((e) => e.key), ['told', 'pond']);
  assert.deepEqual([get('a:b.name').addon, get('pond').addon], ['Orchard', undefined]);
  assert.deepEqual([kindOf(get('pond')), kindOf(get('a:b.name'))?.id, kindOf(get('crown'))?.id], [null, 'elven', 'relic']);
  for (const bad of [null, {}, { categories: [] }, { categories: [{ key: 'a' }] }, []]) assert.throws(() => readBook(bad), /not readable/);
});

test('whose texts: Botania\'s, or the addon\'s, which is also named where the game doesn\'t', () => {
  const made = (name: string) => ({ name, author: `${name}'s author`, license: 'Free', licenseUrl: 'https://a.b/l', url: 'https://a.b' });
  const raw = index();
  (raw.entries[2] as { by?: string }).by = 'orchard';
  const b = readBook({ ...raw, sources: { Botania: made('Botania'), orchard: made('Orchard') }, pictures: { frame: 'pictures/a.png' } });
  assert.deepEqual([b.byKey.get('told')!.source?.author, b.byKey.get('told')!.addon, b.byKey.get('pond')!.source?.name, b.byKey.get('pond')!.addon], ['Orchard\'s author', 'Orchard', 'Botania', undefined]);
  assert.deepEqual([b.botania?.name, b.pictures, book.botania, get('told').source], ['Botania', { frame: 'pictures/a.png' }, undefined, undefined]);
});

test('an entry without an icon borrows the item of its name, or the only one that leads to it', () => {
  const e = (name: string, ...items: string[]) => ({ ...get('pond'), plain: name, items: Object.fromEntries(items.map((i) => [i, 1])) });
  assert.equal(standIn(e('old robe', 'a:gem@0', 'a:robe@0'), nameOf), 'a:robe@0');
  assert.equal(standIn(e('Else', 'a:gem@0'), nameOf), 'a:gem@0');
  assert.equal(standIn(e('Else', 'a:gem@0', 'a:rod@0'), nameOf), null);
  assert.equal(standIn(e('Else'), nameOf), null);
});

test('an item\'s entry: by its page, by the entry\'s other items, and none when two entries have it', () => {
  const raw = index();
  Object.assign(raw.entries[1]!, { extra: ['a:twig@0', { item: 'a:leaf@0', n: 2 }, { ore: 'x' }, null, 'a:gem@0'] });
  const b = readBook(raw), of = (key: string) => {
    const to = entryOf(b, key);
    return to && [to.entry.key, to.page];
  };
  assert.deepEqual(of('A:Gem@0'), ['pond', 1]);
  assert.deepEqual([of('a:twig@0'), of('A:Leaf@0#12345678')], [['a:b.name', 0], ['a:b.name', 0]]);
  assert.deepEqual([of('a:rod@0'), of('a:gem@1'), of('constructor')], [null, null, null]);
});

test('addresses: category, entry and page, and what isn\'t known falls back', () => {
  const at = (...args: string[]) => argsOf(book, placeOf(book, args));
  assert.deepEqual(at(), []);
  assert.deepEqual(at('two'), ['two']);
  assert.deepEqual(at('one', 'a:b.name'), ['one', 'a:b.name']);
  assert.deepEqual(at('one', 'pond', '2'), ['one', 'pond', '2']);
  assert.deepEqual(at('one', 'pond', '7'), ['one', 'pond']);
  assert.deepEqual(at('one', 'pond', 'x'), ['one', 'pond']);
  assert.deepEqual(at('one', 'nope'), ['one']);
  assert.deepEqual(at('nope'), []);
  // An entry is known by its key alone.
  assert.deepEqual(at('nope', 'told'), ['two', 'told']);
  assert.deepEqual(at('constructor', 'toString'), []);
});

test('search finds entries by name, then by the items that lead to them', () => {
  const find = (q: string) => searchBook(book, q, nameOf).map((f) => [f.entry.key, f.item]);
  assert.deepEqual(find('rod'), [['moved', undefined], ['pond', 'Rod']]);
  assert.deepEqual(find('ROBE old'), [['told', 'Old Robe']]);
  assert.deepEqual(find('t'), [['told', undefined]]);
  assert.deepEqual(find('  '), []);
  assert.deepEqual(find('nothing like it'), []);
  // Taglines last, and only when nothing else fits.
  assert.deepEqual(searchBook(book, 'made test', nameOf), [{ entry: get('told'), says: 'Made up for this test' }]);
  // Before the items' names are there.
  assert.deepEqual(searchBook(book, 'rod', () => undefined).map((f) => f.entry.key), ['moved']);
});

test('pages keep the game\'s numbers; texts that aren\'t in the data leave one line', () => {
  const body = bodyFrom(chunk, get('pond')), leaves = leavesOf(body);
  assert.deepEqual(leaves.map((l) => l.number), [0, 2, 4, 6]);
  assert.deepEqual([2, 6, 1, 5, 99].map((n) => leafAt(leaves, n)), [1, 3, 0, 0, 0]);
  assert.equal(missingText(body), '2 pages of text are only in the game\'s book.');
  assert.deepEqual(leavesOf(null).map((l) => l.number), [0]);
  assert.deepEqual(leavesOf({ pages: [null, { t: 'constructor' }] as never }).length, 1);
  for (const c of [null, {}, { entries: {} }, chunk]) assert.throws(() => bodyFrom(c, get('crown')), /not where/);
});

test('texts that are in the data are pages like the others', () => {
  const body = bodyFrom(chunk, get('told'));
  assert.deepEqual(leavesOf(body).map((l) => l.number), [0, 1, 3]);
  assert.equal(missingText(body), '1 page of text is only in the game\'s book.');
  assert.equal(missingText({ pages: [told[0], told[2]] }), '');
  // On paper the game's own colours; its breaks leave a line empty and end the codes.
  assert.equal(paperText(told[0].text!), 'One.§r\n\n§4Two§0.');
  // Its dark colours get lighter ones in a tooltip's dark box.
  assert.equal(pageText(told[0].text!), 'One.§r\n\n§cTwo§r.');
  assert.equal(pageText('a &lb&r & c<br/>§1d<br>'), 'a §lb§r & c§r\n\n§bd');
  assert.equal(pageText('<b>a</b> &amp; b'), '<b>a</b> §amp; b');
});

test('the lists\' rows: categories, the tutorial, a line after the priority entries, what was found', () => {
  const say = (rows: Row[]) => rows.map((r) => (r.t === 'category' ? `#${r.cat}` : r.t === 'entry' ? r.entry.key + (r.under && `(${r.under})`) : r.t === 'line' ? '-' : r.text));
  assert.deepEqual(say(categoryColumn(book)), ['#null', '#0', '#1']);
  assert.deepEqual(say(indexRows(book, null, true)), ['Start here', 'told', 'pond']);
  assert.deepEqual(say(indexRows(book, null, false)), ['#0', '#1', 'Start here', 'told', 'pond']);
  assert.deepEqual(say(indexRows(book, 0, false)), ['pond', '-', 'a:b.name(Orchard)']);
  assert.deepEqual(say(foundRows(book, searchBook(book, 'rod', nameOf))), ['moved(Second Things)', 'pond(Item: Rod)']);
  assert.deepEqual(say(foundRows(book, searchBook(book, 'apple', nameOf))), ['a:b.name(First Things, Orchard)']);
  assert.equal(foundRows(book, []).length, 1);
  const rows = indexRows(book, 0, false);
  assert.equal(heightOf(rows), rows.reduce((n, r) => n + r.h, 0));
  assert.deepEqual(rows.map((r) => rowAt(rows, r.y + 1)), [rows[0], null, rows[2]]);
  assert.equal(rowAt(rows, heightOf(rows)), null);
});

test('everything has its place in the frame at any size, and nothing lies over anything else', () => {
  for (const phone of [false, true]) for (const open of [false, true]) for (let W = 240; W <= 1000; W += 20) for (const H of [240, 400, 800]) {
    const l = layoutOf(W, H, { phone, open, cats: 150, foot: () => 23 }), at = `${W}x${H} ${phone} ${open}`;
    const parts = [l.cats, l.list, l.page, l.bar, l.foot, open ? l.name : null].filter((b): b is Box => !!b);
    const within = (b: Box, c: Box) => b.x >= c.x && b.x + b.w <= c.x + c.w && b.y >= c.y && b.y + b.h <= c.y + c.h;
    for (const b of parts) {
      assert.ok(b.w > 100 && b.h >= (b === l.name ? 11 : 18), `${at} ${JSON.stringify(b)}`);
      // On a leaf, clear of its stitches and of the edges of the pages under it; the credit under the book.
      if (b !== l.foot) assert.ok(l.leaves.some(({ box, turned }) => within(b, { ...box, x: box.x + (turned ? 14 : 8), w: box.w - 22 })), `${at} ${JSON.stringify(b)}`);
      for (const c of parts) assert.ok(b === c || b.x + b.w <= c.x || c.x + c.w <= b.x || b.y + b.h <= c.y || c.y + c.h <= b.y, at);
    }
    assert.ok(within(l.frame, { x: 0, y: 0, w: W, h: H }) && (!l.foot || l.foot.y + l.foot.h <= H), at);
    // Two leaves meet in the middle, their stitches side by side.
    for (const { box } of l.leaves) assert.ok(within(box, l.frame), at);
    assert.deepEqual(l.leaves.map((x) => x.turned), l.mode === 'single' ? [false] : [true, false], at);
    if (l.leaves[1]) assert.equal(l.leaves[0].box.x + l.leaves[0].box.w, l.leaves[1].box.x, at);
    assert.ok(l.ribbon.x >= 0 && l.ribbon.most > 100, at);
    assert.deepEqual([!!l.cats, !!l.list, !!l.page], l.mode === 'wide' ? [true, true, true] : l.mode === 'pair' ? [false, true, true] : [false, !open, open], at);
    // The credit is there wherever the index is.
    assert.equal(!!l.foot, !!l.list, at);
    if (phone) assert.equal(l.mode, 'single');
  }
});

test('the credit goes on as many lines as it needs, its link in one piece', () => {
  const parts = [{ text: 'By somebody' }, { text: 'some.where', link: 'https://some.where' }, { text: 'and by others too.' }];
  const lines = (w: number) => creditLines(parts, w, (s) => s.length);
  for (const w of [12, 20, 25, 80]) {
    const all = lines(w);
    assert.equal(all.map((l) => l.map((r) => r.text).join('')).join(' ').replace(/ +/g, ' '), 'By somebody some.where and by others too.', String(w));
    assert.deepEqual(all.flat().filter((r) => r.link).map((r) => r.text), ['some.where']);
    // A space at a line's end may stick out.
    for (const l of all) assert.ok(l.map((r) => r.text).join('').trimEnd().length <= w, String(w));
  }
  assert.equal(lines(80).length, 1);
});

test('every category has a colour of its own, and the site\'s own drawings are whole', () => {
  const keys = knownCategories();
  assert.deepEqual([keys.length, new Set(keys.map(categoryHue)).size], [11, 11]);
  for (const k of ['new', 'constructor', null]) assert.equal(categoryHue(k), HUE);
  assert.ok(LEAF.length === 12 && LEAF.every((r) => /^[.#a]{12}$/.test(r)));
  for (const p of [MARKS.elven, MARKS.relic]) assert.ok(p.length === 7 && p.every((r) => r.length === 7));
});

// ---------------------------------------------------------------- the screen

const keys = ['a:gem@0', 'a:rod@0', 'a:robe@0'];
let there = false, deployed = false, readable = false;
const asked: string[] = [];
const src = siteModules(async (url, init) => {
  asked.push(`${url.replace(/.*\/latest\//, '')} ${init?.cache ?? ''}`.trim());
  if (url.endsWith('nei/items.json')) return Response.json({ format: 2, keys, names: ['Gem', 'Rod', 'Old Robe'], mods: keys.map(() => -1), modNames: [], icons: keys.map(() => -1), sheets: [], ore: [] });
  if (url.endsWith('nei/handlers.json')) return Response.json({ format: 1, handlers: [{ id: 'x', name: 'x', kind: 'shaped', count: 0, chunks: [], catalysts: [], height: 130, yShift: 0 }] });
  if (url.endsWith('lexica/index.json') && readable) return Response.json(index(deployed ? 'pages/after.json' : undefined));
  if (url.endsWith('lexica/pages/a.json')) return Response.json(chunk);
  if (url.endsWith('lexica/pages/gone.json') && there) return Response.json({ entries: { crown: [{ t: 'crafting' }] } });
  if (url.endsWith('lexica/pages/after.json') && deployed) return Response.json({ entries: { moved: [{ t: 'petal' }] } });
  return new Response('', { status: 404 });
});
const body = { classList: { contains: () => false } };
Object.assign(document, { body });
const canvas = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true }) as CanvasRenderingContext2D;
const quiet = () => new Promise((r) => setTimeout(r, 20));

interface Inner {
  open(e: unknown): void;
  category(cat: number | null): void;
  up(): void;
  loadPages(): Promise<void>;
  load(): Promise<void>;
  field: { text: string; onChange(): void; onEnter(): void };
  failed: boolean;
  bodyFailed: boolean;
  leaves: unknown[];
  listed: number | null;
  found: unknown[];
  box: { mode: string };
  view: { draw(...a: unknown[]): void; tooltip(x: number, y: number): unknown[] | null } | null;
  list: { draw(...a: unknown[]): void; tooltip(x: number, y: number): unknown[] | null } | null;
  menuRows(): { name: string; here: boolean; pick(): void }[];
}

async function setup() {
  const { LexicaScreen, lexicaAt } = await src<typeof import('../src/lexica/screen.ts')>('lexica/screen.ts');
  const { Gfx } = await src<typeof import('../src/gui/core.ts')>('gui/core.ts');
  /** What the browser's history would hold. */
  const past: string[] = [];
  const host = {
    screen: null as Screen | null, size: [640, 400],
    show(s: Screen, push = true) {
      s.host = host as never;
      host.screen = s;
      s.layout(host.size[0], host.size[1]);
      if (push || !past.length) past.push(s.route());
      else past.splice(-1, 1, s.route());
    },
    back() {
      host.screen = host.screen!.parent!;
      host.screen.layout(host.size[0], host.size[1]);
      past.pop();
    },
    refresh: () => host.screen!.layout(host.size[0], host.size[1]),
    notify: (s: Screen) => void past.splice(-1, 1, s.route()),
  };
  const inner = () => host.screen as unknown as Inner;
  const key = (k: string) => host.screen!.key({ key: k } as KeyboardEvent);
  const search = (text: string) => {
    inner().field.text = text;
    inner().field.onChange();
  };
  /** Opens an address in a tab of its own. */
  const go = async (size: [number, number], ...args: string[]) => {
    host.size = size;
    past.length = 0;
    host.show(new LexicaScreen(null, args));
    await quiet();
  };
  /** The words of all boxes over a list or page. */
  const tips = (of: Inner['view'], h = 380) => {
    const seen = new Set<string>();
    of!.draw(new Gfx(canvas), 60, 60);
    for (let y = 0; y < h; y += 5) for (let x = 0; x < 640; x += 10) for (const l of of!.tooltip(x, y) ?? []) if (typeof l === 'string') seen.add(l);
    return [...seen].join('\n');
  };
  return { LexicaScreen, lexicaAt, past, host, inner, key, search, go, tips };
}
let made: ReturnType<typeof setup> | null = null;
const ready = () => (made ??= setup());
const at = (...a: string[]) => ['#/lexica', ...a.map(encodeURIComponent)].join('/');
const WIDE: [number, number] = [640, 400], NARROW: [number, number] = [300, 400];

test('an index that can\'t load says so, keeps the address, and can be asked for again', async () => {
  const { go, inner, past } = await ready();
  const { warn } = console;
  console.warn = () => {};
  await go(WIDE, 'one', 'pond', '2');
  console.warn = warn;
  assert.deepEqual([inner().failed, past], [true, [at('one', 'pond', '2')]]);
  assert.deepEqual(inner().menuRows(), []);
  readable = true;
  inner().failed = false;
  await inner().load();
  await quiet();
  assert.deepEqual([inner().failed, past, inner().leaves.length], [false, [at('one', 'pond', '2')], 4]);
  // Nothing of the other book.
  assert.ok(!asked.some((a) => a.includes('thaumonomicon')));
});

test('beside each other: every place is a step, turning pages is none, Back returns', async () => {
  const { go, inner, past, key, host } = await ready();
  await go(WIDE);
  assert.deepEqual([inner().box.mode, past], ['wide', [at()]]);
  inner().category(1);
  inner().open(get2(inner(), 'told'));
  await quiet();
  assert.deepEqual(past, [at(), at('two'), at('two', 'told')]);
  key('ArrowRight');
  key('ArrowRight');
  key('ArrowRight');
  assert.deepEqual(past, [at(), at('two'), at('two', 'told', '3')]);
  key('Home');
  assert.deepEqual(past, [at(), at('two'), at('two', 'told')]);
  // The one that is open doesn't open again.
  inner().open(get2(inner(), 'told'));
  assert.equal(past.length, 3);
  key('Escape');
  assert.deepEqual(past, [at(), at('two')]);
  key('Backspace');
  assert.deepEqual([past, host.screen!.title()], [[at()], 'Lexica Botania']);
  // From the tutorial's list the entry stays beside that list.
  inner().open(get2(inner(), 'told'));
  assert.deepEqual([past, inner().listed, host.screen!.title()], [[at(), at('two', 'told')], null, 'Told Tale']);
});

test('one at a time: the arrow leads from the page to its list and from there to the categories', async () => {
  const { go, inner, past } = await ready();
  await go(NARROW, 'two', 'told');
  assert.equal(inner().box.mode, 'single');
  // Opened by its address: the list takes its place.
  inner().up();
  assert.deepEqual(past, [at('two')]);
  inner().open(get2(inner(), 'told'));
  assert.equal(past.length, 2);
  inner().up();
  assert.deepEqual(past, [at('two')]);
  inner().up();
  assert.deepEqual(past, [at()]);
  inner().open(get2(inner(), 'pond'));
  inner().up();
  assert.deepEqual(past, [at()]);
  // The phone's menu.
  assert.deepEqual(inner().menuRows().map((r) => [r.name, r.here]), [['Start here', true], ['First Things', false], ['Second Things', false]]);
  inner().menuRows()[2].pick();
  assert.deepEqual(past, [at(), at('two')]);
});

test('search: Enter opens a single hit, Back returns to what was found, Escape clears it', async () => {
  const { go, inner, past, key, search } = await ready();
  await go(NARROW);
  search('rod');
  assert.equal(inner().found.length, 2);
  inner().field.onEnter();
  assert.deepEqual(past, [at()]);
  search('old robe');
  inner().field.onEnter();
  await quiet();
  assert.deepEqual(past, [at(), at('two', 'told')]);
  key('Escape');
  assert.deepEqual([past, inner().field.text, inner().found.length], [[at()], 'old robe', 1]);
  key('Escape');
  assert.deepEqual([past, inner().field.text], [[at()], '']);
  // Side by side the names found stay beside the page.
  await go(WIDE);
  search('rod');
  inner().open(get2(inner(), 'moved'));
  assert.equal(inner().found.length, 2);
  key('Escape');
  assert.deepEqual([past, inner().found.length], [[at()], 2]);
});

test('from NEI or a quest Back and Escape return there; an item leads to its entry with Shift, or with a second tap', async () => {
  const { go, host, past, key, LexicaScreen } = await ready();
  const { openEntry, openItem } = await src<typeof import('../src/lexica/screen.ts')>('lexica/screen.ts');
  const { Screen: Base } = await src<typeof import('../src/gui/screen.ts')>('gui/screen.ts');
  const { keys, pointer } = await src<typeof import('../src/gui/core.ts')>('gui/core.ts');
  const { itemLookup } = await src<typeof import('../src/gui/widgets.ts')>('gui/widgets.ts');
  const from = new (class extends Base {
    build() {}
    route() {
      return '#/nei';
    }
  })(null);
  for (const back of ['Escape', 'Backspace']) {
    past.length = 0;
    host.show(from);
    await openEntry(from, 'told', 3);
    await quiet();
    assert.deepEqual(past, ['#/nei', at('two', 'told', '3')]);
    key(back);
    assert.deepEqual([past, host.screen], [['#/nei'], from]);
  }
  await openItem(from, 'a:rod@0');
  assert.equal(host.screen, from);
  await openItem(from, 'A:Robe@0');
  assert.deepEqual(past, ['#/nei', at('two', 'told', '1')]);
  // Not over itself, and not once something else is open.
  await openItem(host.screen!, 'A:Robe@0');
  await openEntry(from, 'pond', 0);
  assert.equal(past.length, 2);
  await openEntry(host.screen!, '', 0);
  assert.equal(past.at(-1), at());

  await go(WIDE, 'two', 'told');
  const nei: string[] = [];
  itemLookup.open = (k, mode) => void nei.push(`${mode} ${k}`);
  type Uses = { use(hit: { item: string }, b: number): boolean; hover(hit: { item: string }): unknown[] | null; held: string | null };
  const s = () => host.screen as unknown as Uses, gem = { item: 'a:gem@0' };
  s().use(gem, 0);
  assert.ok(JSON.stringify(s().hover(gem)).includes('Shift+click: its entry'));
  // The entry that is open has no way to itself.
  assert.ok(!JSON.stringify(s().hover({ item: 'a:robe@0' })).includes('its entry'));
  keys.shift = true;
  s().use({ item: 'a:robe@0' }, 0);
  s().use(gem, 1);
  assert.deepEqual([nei, past.length], [['recipe a:gem@0', 'recipe a:robe@0', 'usage a:gem@0'], 1]);
  s().use(gem, 0);
  keys.shift = false;
  assert.deepEqual([past, nei.length], [[at('two', 'told'), at('one', 'pond', '1')], 3]);
  key('Escape');
  pointer.touch = true;
  s().use(gem, 0);
  assert.equal(nei.length, 4);
  assert.ok(JSON.stringify(s().hover(gem)).includes('Tap it now: its entry'));
  s().held = gem.item;
  s().use(gem, 0);
  pointer.touch = false;
  assert.deepEqual([past.at(-1), nei.length], [at('one', 'pond', '1'), 4]);

  // G on the book's own item goes to its front.
  Object.assign(host.screen!, { item: 'Botania:lexicon@0' });
  key('g');
  assert.deepEqual([past.at(-1), host.screen instanceof LexicaScreen], [at(), true]);
});

test('Forward opens a place over the list that is open already', async () => {
  const { go, inner, host, lexicaAt, LexicaScreen } = await ready();
  await go(WIDE);
  const front = host.screen;
  assert.equal(lexicaAt(front, () => null as never, ['two']).parent, front);
  inner().category(1);
  const list = host.screen;
  assert.equal(lexicaAt(list, () => null as never, ['two', 'told']).parent, list);
  assert.equal(lexicaAt(list, () => null as never, ['one', 'pond']).parent, front);
  // Nothing to go over: whatever lies under the book.
  const under = new LexicaScreen(null, []);
  assert.equal(lexicaAt(null, () => under, ['one', 'pond']).parent, under);
});

test('pages that can\'t load leave the first page, and a new build\'s names are found', async () => {
  const { go, inner, past } = await ready();
  const { warn } = console;
  console.warn = () => {};
  await go(WIDE, 'two', 'crown', '1');
  console.warn = warn;
  assert.deepEqual([inner().bodyFailed, inner().leaves.length, past], [true, 1, [at('two', 'crown', '1')]]);
  there = true;
  await inner().loadPages();
  assert.deepEqual([inner().bodyFailed, inner().leaves.length, past], [false, 2, [at('two', 'crown', '1')]]);
  deployed = true;
  asked.length = 0;
  await go(WIDE, 'two', 'moved', '1');
  assert.deepEqual([inner().bodyFailed, past], [false, [at('two', 'moved', '1')]]);
  assert.deepEqual(asked.filter((a) => a.includes('lexica')), ['books/lexica/pages/before.json', 'books/lexica/index.json reload', 'books/lexica/pages/after.json']);
});

test('taglines show in the list\'s box when the data has them, and every page draws', async () => {
  const { go, inner, tips, key } = await ready();
  await go(WIDE, 'two', 'told');
  assert.match(tips(inner().list), /Told Tale\n[^]*Made up for this test/);
  assert.match(tips(inner().list), /Relic/);
  // The items that lead here, with NEI's boxes.
  assert.match(tips(inner().view), /Old Robe/);
  for (let i = 0; i < 2; i++) {
    key('ArrowRight');
    tips(inner().view);
  }
  await go(WIDE, 'one', 'pond');
  assert.doesNotMatch(tips(inner().list), /undefined|Made up/);
  assert.match(tips(inner().list), /From Orchard/);
  for (let i = 0; i < 3; i++) {
    key('ArrowRight');
    tips(inner().view);
  }
});

/** An entry of the book that the screen has. */
const get2 = (s: Inner, key: string) => (s as unknown as { book: { byKey: Map<string, unknown> } }).book.byKey.get(key);
