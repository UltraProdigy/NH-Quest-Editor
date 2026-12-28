// The Thaumonomicon's open book, on made-up research: which pages show and by which number, addresses, history steps,
// links, copies, a missing chunk, and closing back to the map.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readBook } from '../src/thaum/model.ts';
import { bodyFrom, childrenOf, leafAt, leavesOf, openAt, piecesOf, recipesOf, turned, type Page } from '../src/thaum/pages.ts';
import type { Screen } from '../src/gui/screen.ts';
import { siteModules } from './site-modules.ts';

const index = (moved = 'pages/before.json') => ({
  chunks: ['pages/a.json', 'pages/gone.json', moved],
  tabs: [{ key: 'ONE', name: 'First' }, { key: 'Two', name: 'Second' }],
  aspects: [{ tag: 'aqua', name: 'Aqua', color: '#3cd4fc' }],
  research: [
    { key: 'ROOT', tab: 0, at: [0, 0], name: 'Root', pages: 7, chunk: 0, aspects: { aqua: 2 }, warp: 1 },
    { key: 'CHILD', tab: 0, at: [2, 0], name: 'Child', pages: 1, chunk: 0, parents: [0] },
    { key: 'COPY', tab: 1, at: [0, 0], name: 'Root again', pages: 7, chunk: 0, from: 'ROOT', parents: [0] },
    { key: 'LOST', tab: 1, at: [2, 0], name: 'Lost', pages: 2, chunk: 1, parents: [0, 4] },
    { key: 'BARE', tab: 1, at: [4, 0], name: 'Bare' },
    { key: 'ODD', tab: 0, at: [4, 0], name: 'Odd', pages: 1, chunk: 0 },
    { key: 'MOVED', tab: 0, at: [6, 0], name: 'Moved', pages: 2, chunk: 2 },
  ],
});
const raw = (t: string): Page => ({ t, recipes: [{ out: 'a:b@0' }] });
const pages: Page[] = [{ t: 'blank' }, raw('arcane'), { t: 'blank' }, raw('crucible'), { t: 'nonsense' }, raw('infusion'), { t: 'compound', size: [3, 2, 3] }];
const chunk = { research: { ROOT: { words: 'Ours.', pages }, CHILD: { pages: [{ t: 'blank' }] } } };
const book = readBook(index());
const get = (key: string) => book.byKey.get(key)!;

test('pages keep the game\'s numbers, and only those with something to show are there', () => {
  const body = bodyFrom(chunk, get('ROOT'));
  const leaves = leavesOf(body);
  assert.deepEqual(leaves.map((l) => l.number), [0, 2, 4, 6, 7]);
  assert.deepEqual([2, 4, 7].map((n) => leafAt(leaves, n)), [1, 2, 4]);
  // Empty pages, unknown kinds and numbers past the end open the opening page.
  for (const n of [0, 1, 3, 5, 8, 99]) assert.equal(leafAt(leaves, n), 0);
  assert.deepEqual(leavesOf(null).map((l) => l.number), [0]);
  assert.deepEqual(leavesOf({ pages: [null, { t: 'constructor' }] as never }).length, 1);
});

test('only texts that are there show, never a message standing for one', () => {
  const out = (o?: string, needs?: string): Page => ({ t: 'text', ...(o ? { out: o } : {}), ...(needs ? { needs } : {}) });
  const leaves = leavesOf({ pages: [
    out('Shut'), out('unknown'), { t: 'text', text: 'Made up.' }, out(), { t: 'text', text: 'More.', needs: 'CHILD' }, out('Shut', 'CHILD'), raw('arcane'),
  ] });
  assert.deepEqual(leaves.map((l) => l.number), [0, 3, 5, 7]);
  // A page that doesn't show opens the opening page.
  assert.deepEqual([1, 3, 4, 5, 6].map((n) => leafAt(leaves, n)), [0, 1, 0, 2, 0]);
  // An entry with only withheld texts keeps its opening page alone.
  assert.deepEqual(leavesOf({ pages: [out('Shut'), out()] }).map((l) => l.number), [0]);
  // Our summary of a withheld text shows in its place.
  assert.deepEqual(leavesOf({ pages: [out('Shut'), { t: 'text', out: 'Shut', sum: 'Ours.' }] }).map((l) => l.number), [0, 2]);
});

test('recipes the game hasn\'t registered don\'t show, nor a page left without one', () => {
  const nei = (u: 0 | 1) => ['thaumcraft.infusion', 1, u, 's'] as [string, number, 0 | 1, string];
  const pages: Page[] = [
    { t: 'infusion', recipes: [{ out: 'a:b@0', unregistered: 1 }] },
    { t: 'infusion', recipes: [nei(1)] },
    { t: 'arcane', recipes: [{ out: 'a:c@0', unregistered: 1 }, { out: 'a:d@0' }, nei(1), nei(0)] },
    { t: 'enchant', recipes: [{ name: 'Repair' }] },
    { t: 'compound', size: [1, 1, 1] },
    { t: 'crafting', recipes: [] },
  ];
  assert.deepEqual(leavesOf({ pages }).map((l) => l.number), [0, 3, 4, 5]);
  assert.deepEqual(recipesOf(pages[2]), [{ out: 'a:d@0' }, nei(0)]);
});

test('a text\'s breaks part paragraphs, its codes go on over them, and pictures are left out', () => {
  assert.deepEqual(piecesOf('One two.<BR>§lThree<BR/>four§r five<LINE>Six\n<IMG>a:b.png:0:0:9:9:1</IMG><br> <BR>§oSeven'), [
    { text: 'One two.' }, { text: '§lThree' }, { text: '§lfour§r five' }, { line: true }, { text: 'Six' }, { text: '§oSeven' },
  ]);
  // A colour ends the style before it.
  assert.equal((piecesOf('§l§6A<BR>B')[1] as { text: string }).text, '§6B');
  assert.deepEqual(piecesOf('<IMG>a:b.png</IMG>§r '), []);
  assert.deepEqual(piecesOf('§nHead§r<IMG>a:b.png</IMG>Body'), [{ text: '§nHead§r' }, { text: 'Body' }]);
});

test('pages turn one or two at a time and stop at the ends', () => {
  assert.deepEqual([0, 1, 2, 3].map((i) => openAt(i, true)), [0, 0, 2, 2]);
  assert.deepEqual([turned(5, 0, 1, false), turned(5, 4, 1, false), turned(5, 0, -1, false)], [1, null, null]);
  assert.deepEqual([turned(5, 1, 1, true), turned(5, 3, 1, true), turned(5, 4, 1, true), turned(5, 3, -1, true), turned(5, 1, -1, true)], [2, 4, null, 0, null]);
});

test('a copy has the original\'s pages, and a chunk without the entry is an error', () => {
  assert.deepEqual(bodyFrom(chunk, get('COPY')), { words: 'Ours.', pages });
  for (const c of [null, {}, { research: {} }, chunk]) assert.throws(() => bodyFrom(c, get('LOST')), /not where/);
  assert.deepEqual(childrenOf(book, get('ROOT')).map((e) => e.key), ['CHILD', 'COPY', 'LOST']);
});

test('the open book: addresses, history steps, links, a missing chunk and closing', async () => {
  let there = false, deployed = false;
  const asked: string[] = [];
  const src = siteModules(async (url, init) => {
    asked.push(`${url.replace(/.*thaumonomicon\//, '')} ${init?.cache ?? ''}`.trim());
    if (url.endsWith('thaumonomicon/index.json')) return Response.json(index(deployed ? 'pages/after.json' : undefined));
    if (deployed && url.endsWith('pages/after.json')) return Response.json({ research: { MOVED: { pages: [raw('crafting'), raw('smelting')] } } });
    if (url.endsWith('pages/a.json') || (there && url.endsWith('pages/gone.json'))) {
      return Response.json(there && url.endsWith('gone.json') ? { research: { LOST: { pages: [raw('crafting'), raw('smelting')] } } } : chunk);
    }
    return new Response('', { status: 404 });
  });
  Object.assign(document, { body: { classList: { contains: () => false } } });
  const { ThaumScreen, thaumAt } = await src<typeof import('../src/thaum/screen.ts')>('thaum/screen.ts');
  const { loadThaum } = await src<typeof import('../src/thaum/data.ts')>('thaum/data.ts');
  await loadThaum();
  const quiet = () => new Promise((r) => setTimeout(r, 20));
  /** What the browser's history would hold. */
  const past: string[] = [];
  const host = {
    screen: null as Screen | null, size: [400, 260],
    show(s: Screen, push = true) {
      s.host = host as never;
      host.screen = s;
      s.layout(host.size[0], host.size[1]);
      if (push) past.push(s.route());
      else host.notify(s);
    },
    back() {
      const p = host.screen!.parent!;
      host.screen = p;
      p.layout(host.size[0], host.size[1]);
      past.pop();
    },
    refresh: () => host.screen!.layout(host.size[0], host.size[1]),
    notify: (s: Screen) => void past.splice(-1, 1, s.route()),
  };
  const inner = () => host.screen as unknown as {
    openEntry(e: unknown): void; view: { place(): Record<string, number>;centre(x: number, y: number, z: number): void }; entry: { key: string };
    paired: boolean; leaves: unknown[]; failed: boolean; env(w: number): { open(e: unknown): void; retry(): void }; menuRows(): { name: string; pick(): void }[];
  };
  const key = (k: string) => host.screen!.key({ key: k } as KeyboardEvent);
  const thaum = await loadThaum();
  const e = (k: string) => thaum.byKey.get(k)!;
  const at = (...a: string[]) => '#/' + ['thaumonomicon', ...a].join('/');

  // Opening is one step, turning none, and the map comes back as it was, with the entry marked.
  host.show(new ThaumScreen(null, ['ONE']));
  inner().view.centre(40, 10, 2);
  const place = () => Object.values(inner().view.place()).map((v: number) => Math.round(v * 100) / 100);
  const spot = place();
  inner().openEntry(e('ROOT'));
  assert.deepEqual(past, [at('ONE'), at('ONE', 'ROOT')]);
  await quiet();
  assert.equal(inner().paired, true);
  key('ArrowRight');
  assert.deepEqual(past, [at('ONE'), at('ONE', 'ROOT', '4')]);
  key('End');
  key('ArrowRight');
  assert.deepEqual(past, [at('ONE'), at('ONE', 'ROOT', '7')]);
  key('Escape');
  assert.deepEqual(past, [at('ONE')]);
  assert.deepEqual(place(), spot);
  assert.equal(inner().entry.key, 'ROOT');

  // A link is a step of its own; Backspace undoes one, Escape goes to the map from any depth.
  inner().openEntry(e('ROOT'));
  inner().env(100).open(e('CHILD'));
  await quiet();
  assert.deepEqual(past, [at('ONE'), at('ONE', 'ROOT'), at('ONE', 'CHILD')]);
  // Nothing but its opening page: no empty page beside it.
  assert.deepEqual([inner().paired, inner().leaves.length], [false, 1]);
  key('Backspace');
  assert.equal(host.screen!.route(), at('ONE', 'ROOT'));
  inner().env(100).open(e('LOST'));
  key('Escape');
  assert.deepEqual([past, place()], [[at('ONE')], spot]);

  // G on the book's own item goes to the map too, on another one to the guide.
  const { itemLookup } = await src<typeof import('../src/gui/widgets.ts')>('gui/widgets.ts');
  const guided: string[] = [];
  itemLookup.guide = (k) => void guided.push(k);
  const over = (item: string) => Object.assign(host.screen!, { item });
  inner().openEntry(e('ROOT'));
  inner().env(100).open(e('CHILD'));
  over('A:gem@0');
  key('g');
  assert.deepEqual([guided, host.screen!.route()], [['A:gem@0'], at('ONE', 'CHILD')]);
  over('Thaumcraft:ItemThaumonomicon@0');
  key('g');
  assert.deepEqual([guided.length, past, place(), inner().entry.key], [1, [at('ONE')], spot, 'CHILD']);

  // Forward again: over the map that is there.
  const map = host.screen;
  assert.equal(thaumAt(map, () => null as never, ['ONE', 'CHILD']).parent, map);

  // One page at a time in a narrow window. An address opens its page; an empty page's opens the opening page.
  host.size = [250, 300];
  const open = (...a: string[]) => host.show(thaumAt(null, () => null as never, a), false);
  open('Two', 'COPY', '4');
  await quiet();
  assert.deepEqual([past.at(-1), inner().paired], [at('Two', 'COPY', '4'), false]);
  key('ArrowRight');
  assert.equal(past.at(-1), at('Two', 'COPY', '6'));
  open('Two', 'COPY', '3');
  await quiet();
  assert.equal(past.at(-1), at('Two', 'COPY'));

  // A chunk that isn't there leaves the opening page, keeps the page asked for, and can be tried again.
  open('Two', 'LOST', '2');
  await quiet();
  assert.deepEqual([inner().failed, inner().leaves.length, past.at(-1)], [true, 1, at('Two', 'LOST', '2')]);
  there = true;
  inner().env(100).retry();
  await quiet();
  assert.deepEqual([inner().failed, inner().leaves.length, past.at(-1)], [false, 3, at('Two', 'LOST', '2')]);
  // Closed, the map has the entry in its middle.
  key('Escape');
  assert.deepEqual([place(), inner().entry.key], [[2 * 24 + 12, 12, 1], 'LOST']);

  // A deploy since the index loaded gave the chunk another name: a fresh index has it.
  deployed = true;
  asked.length = 0;
  open('ONE', 'MOVED', '2');
  await quiet();
  assert.deepEqual([inner().failed, inner().leaves.length, past.at(-1)], [false, 3, at('ONE', 'MOVED', '2')]);
  assert.deepEqual(asked.filter((a) => /^(pages|index)/.test(a)), ['pages/before.json', 'index.json reload', 'pages/after.json']);

  // An entry the chunk doesn't have fails by itself.
  open('ONE', 'ODD');
  await quiet();
  assert.equal(inner().failed, true);
  // A tab from the phone's menu closes the book.
  inner().menuRows()[1].pick();
  assert.equal(host.screen!.route(), at('Two'));

  // The credits: the tab bar's word opens them, over the book too; what loads leaves them open, Escape and a click beside them close only them.
  const { creditsOpener } = await src<typeof import('../src/book/credits.ts')>('book/credits.ts');
  const press = (x: number, y: number) => {
    host.screen!.mouseDown(x, y, 0);
    host.screen!.mouseUp(x, y, 0);
  };
  for (const where of [() => open('Two'), () => open('ONE', 'ROOT')]) {
    host.size = [640, 400];
    where();
    await quiet();
    const s = host.screen!, was = past.length;
    for (const close of [() => key('Escape'), () => key('Backspace'), () => press(3, 3)]) {
      creditsOpener(s)!();
      assert.ok(s.popup);
      host.refresh();
      key('ArrowRight');
      assert.ok(s.popup);
      close();
      assert.deepEqual([s.popup, host.screen, past.length], [null, s, was]);
    }
  }
});

test('a page of text: the text, after the research it waits for', async () => {
  const { textPage } = await import('../src/thaum/textPage.ts');
  const env = { width: 150, book, entry: get('ROOT') } as never;
  assert.equal(textPage({ t: 'text', text: 'One<LINE>Two' }, 1, env).length, 5);
  assert.equal(textPage({ t: 'text', text: 'One', needs: 'CHILD' }, 1, env).length, 4);
  // A summary is marked as ours, with a box saying why.
  const [mark, words] = textPage({ t: 'text', out: 'Shut', sum: 'Our words.' }, 1, env);
  assert.match(String(mark.at?.(0, 2)?.tip), /Summary.*Our own words/);
  assert.ok(words.h >= 10 && !words.at);
});

test('opened from NEI or a quest: Back and Escape return there, the cross leads to the map', async () => {
  const { openResearch, ThaumScreen } = await import('../src/thaum/screen.ts');
  const { Screen: Base } = await import('../src/gui/screen.ts');
  class Other extends Base {
    build() {}
    route() {
      return '#/nei';
    }
  }
  const from = new Other(null);
  const past = ['#/nei'];
  const host = {
    screen: from as Screen,
    show(s: Screen, push = true) {
      s.host = host as never;
      host.screen = s;
      s.layout(400, 260);
      if (!push) past.pop();
      past.push(s.route());
    },
    back() {
      host.screen = host.screen.parent!;
      past.pop();
    },
    refresh: () => host.screen.layout(400, 260),
    notify: (s: Screen) => void past.splice(-1, 1, s.route()),
  };
  from.host = host as never;
  const key = (k: string) => host.screen.key({ key: k } as KeyboardEvent);
  await openResearch(from, 'ROOT', 4);
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(past, ['#/nei', '#/thaumonomicon/ONE/ROOT/4']);
  key('Escape');
  assert.deepEqual([past, host.screen], [['#/nei'], from]);

  await openResearch(from, 'ROOT', 0);
  const book = host.screen as unknown as { env(w: number): { open(e: unknown): void }; book: { byKey: Map<string, unknown> } };
  book.env(100).open(book.book.byKey.get('CHILD'));
  assert.equal(past.length, 3);
  // From an entry a link opened, the map takes the first book's place, one step from where it all began.
  (host.screen as unknown as { close(): void }).close();
  assert.ok(host.screen instanceof ThaumScreen);
  assert.deepEqual([past, host.screen.parent], [['#/nei', '#/thaumonomicon/ONE'], from]);

  // G on the book's own item is the same way out.
  host.screen = from;
  past.length = 1;
  await openResearch(from, 'ROOT', 0);
  Object.assign(host.screen, { item: 'Thaumcraft:ItemThaumonomicon@0' });
  key('g');
  assert.ok(host.screen instanceof ThaumScreen);
  assert.deepEqual(past, ['#/nei', '#/thaumonomicon/ONE']);

  host.screen = from;
  past.length = 1;
  // An entry without pages is marked on the map; without a key the map opens; a screen left meanwhile stays left.
  await openResearch(from, 'BARE', 0);
  assert.deepEqual(past, ['#/nei', '#/thaumonomicon/Two/BARE']);
  const late = openResearch(from, 'ROOT', 0);
  await late;
  assert.equal(past.length, 2);
});
