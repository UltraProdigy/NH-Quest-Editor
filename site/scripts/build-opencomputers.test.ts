import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildOpenComputers, EXPORT, linkFrom, report } from './build-opencomputers.ts';
import { argsOf, pageAt, pageOf, plainText, readBook, searchBook, tabOf } from '../src/opencomputers/model.ts';
import { layLine, layPage, segmentsOf, sizeOf } from '../src/opencomputers/page.ts';

const png = (w: number, h: number) => {
  const b = Buffer.alloc(40);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return b;
};
const PIC = `pictures/${'a'.repeat(20)}.png`;
const EN = {
  index: '# The Manual\n\nSee [the case](block/case2.md), [tape](computronics/x.md) and [the web](https://a.b/c).',
  'block/index': '# Blocks\n* [Case](case1.md )',
  'block/case1': '# Case\n\n![A box.](oredict:oc:case1)\n\nHolds a [CPU](../item/cpu1.md). `![x](item:y)`',
  'block/case2': '#redirect case1.md',
  'item/loop': '#redirect loop.md',
  'item/cpu1': '# CPU\n\n![](opencomputers:/doc/img/a.png) ![](item:nope:x)',
  'computronics/item/index': '# Items',
  'computronics/item/tape': '# Tape\r\n\r\n![Old.](item:computronics:oc_parts@3)\r\n[Rack](/%LANGUAGE%/block/case1.md)',
};
function world(run: (src: string, out: string, nei: string) => void) {
  const root = mkdtempSync(join(tmpdir(), 'oc-'));
  try {
    const src = join(root, 'src'), nei = join(root, 'nei');
    mkdirSync(join(src, 'pictures'), { recursive: true });
    mkdirSync(nei);
    writeFileSync(join(src, PIC), png(300, 90));
    writeFileSync(join(nei, 'items.json'), JSON.stringify({ keys: ['OpenComputers:case1@0', 'OpenComputers:item@5', 'computronics:computronics.ocParts@3'] }));
    writeFileSync(join(src, 'oc.json'), JSON.stringify({
      format: EXPORT, openComputersVersion: '1', pages: { en_US: EN, ru_RU: { 'block/case1': '# Корпус\n\n![Ящик.](item:gone:x)', 'block/case2': '#redirect case1.md', 'item/only': '# x' } },
      words: { en_US: { 'oc:gui.Manual.Home': 'Home' }, ru_RU: { 'oc:gui.Manual.Home': 'Главная' } },
      items: { 'oc:case1': { item: 'opencomputers:case1' }, 'oc:case2': { item: 'opencomputers:case2' }, 'oc:cpu1': { item: 'opencomputers:item@5' }, 'oc:debugger': { item: 'opencomputers:item@9' } },
      pictures: { 'opencomputers:doc/img/a.png': PIC }, gui: { 'opencomputers:textures/gui/manual_home.png': PIC }, warnings: ['w'],
    }));
    run(src, join(root, 'out'), nei);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('the build: links, pictures and redirects as addresses, items to their pages, other languages apart', () => world((src, out, nei) => {
  const s = buildOpenComputers(src, out, nei), json = (f: string) => JSON.parse(readFileSync(join(out, f), 'utf8'));
  const book = readBook(json('index.json'));
  assert.deepEqual(Object.keys(book.pages), ['index', 'block/index', 'block/case1', 'item/cpu1', 'computronics/item/index', 'computronics/item/tape']);
  assert.equal(book.pages.index.text, '# The Manual\n\nSee [the case](/block/case1), [tape](!) and [the web](https://a.b/c).');
  assert.equal(book.pages['block/index'].text, '# Blocks\n* [Case](/block/case1)');
  assert.equal(book.pages['block/case1'].text, '# Case\n\n![A box.](item:opencomputers:case1@0)\n\nHolds a [CPU](/item/cpu1). `![x](item:y)`');
  assert.equal(book.pages['item/cpu1'].text, `# CPU\n\n![](picture:${PIC}:300:90) ![](missing:)`);
  assert.equal(book.pages['computronics/item/tape'].text, '# Tape\n\n![Old.](item:computronics:computronics.ocparts@3)\n[Rack](/block/case1)');
  assert.deepEqual(book.goes, { 'block/case2': 'block/case1' });
  assert.deepEqual(book.items, { 'opencomputers:case1': 'block/case1', 'opencomputers:case2': 'block/case1', 'opencomputers:item@5': 'item/cpu1', 'computronics:computronics.ocparts@3': 'computronics/item/tape' });
  assert.deepEqual(book.tabs.map((t) => [t.name, t.page, t.item]), [['Home', 'index', undefined], ['OpenComputers Blocks', 'block/index', 'opencomputers:case1@0'], ['Computronics: Items', 'computronics/item/index', undefined]]);
  const ru = json('index.ru_RU.json');
  assert.deepEqual([book.locales, ru.tabs[0].name, ru.pages], [['ru_RU'], 'Главная', { 'block/case1': { title: 'Корпус', text: '# Корпус\n\n![Ящик.](item:opencomputers:case1@0)' } }]);
  assert.deepEqual(json('previews.json').pages['block/case1'], ['Case', 'Holds a CPU.']);
  assert.equal(json('icons.json')['block/case1'], 'opencomputers:case1@0');
  assert.ok(existsSync(join(out, PIC)) && readFileSync(join(out, 'NOTICE.txt'), 'utf8').includes('Permission is hereby granted'));
  assert.deepEqual([s.missingItems, s.warnings], [['opencomputers:case2'], ['w']]);
  assert.match(report(s), /6 pages, 1 that lead/);
}));

test('an export of another format is refused, and links find their page from where they stand', () => {
  world((src, out) => {
    writeFileSync(join(src, 'oc.json'), JSON.stringify({ format: 'x', pages: { en_US: EN } }));
    assert.throws(() => buildOpenComputers(src, out), /unknown format/);
    assert.ok(!existsSync(out));
  });
  const cases: [string, string, string | null][] = [
    ['block/a', 'b.md', 'block/b'], ['block/a', '../item/c.md#x', 'item/c'], ['index', 'item/c.md', 'item/c'], ['computronics/item/a', 'x/b.md', 'computronics/item/x/b'],
    ['computronics/item/a', '../block/b.md', 'computronics/block/b'], ['computronics/item/a', '/%LANGUAGE%/block/b.md', 'block/b'],
    ['block/a', '/computronics/%LANGUAGE%/item/t.md', 'computronics/item/t'], ['index', '../../x.md', null], ['index', 'x.png', null],
  ];
  for (const [page, link, to] of cases) assert.equal(linkFrom(page, link), to, `${page} ${link}`);
});

test('addresses, tabs, an item\'s page and the search', () => world((src, out, nei) => {
  buildOpenComputers(src, out, nei);
  const book = readBook(JSON.parse(readFileSync(join(out, 'index.json'), 'utf8')));
  assert.deepEqual([['block', 'case1'], ['block', 'case2'], ['nope'], [], ['constructor']].map((a) => pageAt(book, a)), ['block/case1', 'block/case1', 'index', 'index', 'index']);
  assert.deepEqual([argsOf('index'), argsOf('computronics/item/tape')], [[], ['computronics', 'item', 'tape']]);
  assert.deepEqual(['index', 'block/case1', 'item/cpu1', 'computronics/item/tape'].map((p) => tabOf(book, p)?.page), ['index', 'block/index', undefined, 'computronics/item/index']);
  assert.deepEqual([pageOf(book, 'OpenComputers:case1@0#ab'), pageOf(book, 'a:b')], ['block/case1', null]);
  assert.deepEqual(searchBook(book, 'cpu').map((f) => f.page), ['item/cpu1', 'block/case1']);
  assert.deepEqual([searchBook(book, ' '), searchBook(book, 'zzz')], [[], []]);
  assert.equal(plainText('# A\n**b** `c` [d](/e) ![f](item:g)'), 'b c d');
}));

test('the Markdown is read as the game reads it', () => {
  assert.deepEqual(segmentsOf('## A `b`'), [{ t: 'text', s: 'A ', head: 2 }, { t: 'text', s: 'b', head: 2, code: true }]);
  assert.deepEqual(segmentsOf('a **bb** *cc* ~~dd~~ [e *ff*](/g) `*h*`'), [
    { t: 'text', s: 'a ' }, { t: 'text', s: 'bb', bold: true }, { t: 'text', s: ' ' }, { t: 'text', s: 'cc', italic: true }, { t: 'text', s: ' ' }, { t: 'text', s: 'dd', strike: true },
    { t: 'text', s: ' ' }, { t: 'text', s: 'e ', link: '/g' }, { t: 'text', s: 'ff', link: '/g', italic: true }, { t: 'text', s: ' ' }, { t: 'text', s: '*h*', code: true },
  ]);
  assert.deepEqual(segmentsOf('![t](item:a:b)'), [{ t: 'image', title: 't', of: 'item:a:b' }]);
  assert.deepEqual([sizeOf('item:a'), sizeOf(`picture:${PIC}:300:90`)], [[32, 32], [300, 90]]);
});

test('lines wrap in their width, lists under their text, and pictures stand in the middle', () => {
  const measure = (s: string) => s.replace(/§./g, '').length * 6, texts = (l: ReturnType<typeof layLine>) => l.pieces.flatMap((p) => (p.t === 'text' ? [[p.s, p.x, p.y]] : []));
  assert.deepEqual(texts(layLine('aaa bbb ccc', 45, measure)), [['aaa bbb', 0, 0], ['ccc', 0, 10]]);
  assert.deepEqual(texts(layLine('- aaa bbb', 40, measure)), [['- aaa', 0, 0], ['bbb', 12, 10]]);
  assert.deepEqual(texts(layLine('电脑很好。啊', 29, measure)), [['电脑很', 0, 0], ['好。啊', 0, 10]]);
  for (const s of ['aaaaaaaaaaaaaaaaaaaaaaaa', 'a [bbbbbbbbbbbbbbbbbb](/c) d', '## aaaa bbbbbbbbbbb cc', '- [aa bb](/c) (dd)']) {
    for (const p of layLine(s, 40, measure).pieces) assert.ok(p.x >= 0 && p.x + p.w <= 40.01, `${s}: ${JSON.stringify(p)}`);
  }
  assert.deepEqual(layPage('# T\n\nx', 100, measure).map((l) => l.h), [20, 10, 10]);
  const { h, pieces: [p] } = layLine('![t](item:a)', 100, measure);
  assert.deepEqual([h, p.x, p.y, p.w, p.h], [36, 34, 2, 32, 32]);
  const wide = layLine(`![t](picture:${PIC}:300:90)`, 100, measure);
  assert.deepEqual([wide.h, wide.pieces[0].w, wide.pieces[0].h], [34, 100, 30]);
});
