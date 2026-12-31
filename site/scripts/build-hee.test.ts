import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildHee, check, EXPORT, idOf, readSummaries, report, SUMMARIES } from './build-hee.ts';
import { argsOf, pageAt, pageOf, phasesOf, readBook, searchBook } from '../src/hee/model.ts';

const RAW = {
  format: EXPORT, heeVersion: '1', warnings: ['w'],
  phases: [
    { name: 'Tower', item: { item: 'a:brick@1' }, objects: [
      { key: 'TOWER', name: 'Tower', kind: 'dummy', main: true, item: { item: 'a:brick@1' }, fragments: [{ id: 1 }] },
      { key: 'BRICK', name: 'Brick', kind: 'block', x: 12, y: 0, item: { item: 'a:brick@1' }, fragments: [{ id: 2 }, { id: 3, made: { item: 'a:brick@1' }, of: [{ item: 'a:x' }, null] }, { id: 4, made: { item: 'a:slab', n: 2 }, gone: true }] },
      { key: 'PERLS', name: 'Pearls', kind: 'dummy', x: 36, y: 24, item: { item: 'a:pearl' }, fragments: [{ id: 5, enhancement: 'Freeze', with: { item: 'a:snow' } }] },
    ] },
    { name: 'Biome Island - Forest', item: { item: 'a:leaf' }, objects: [
      { key: 'BRICK_LINKED', name: 'Brick', x: 24, y: 12, item: { item: 'a:other' }, same: 'BRICK' },
      { key: 'EYE', name: 'Eye', kind: 'item', x: 12, y: 0, item: { item: 'a:eye' }, fragments: [{ id: 6, from: { item: 'a:eye' }, to: { item: 'a:caller' } }, { id: 7, made: { item: 'a:charm' }, runes: [{ item: 'a:rune', n: 3 }, null] }] },
    ] },
  ],
  apart: [{ key: 'HELP', name: 'Number', kind: 'dummy', item: { item: 'a:n' }, fragments: [{ id: 0 }] }],
};
const WORDS = { TOWER: 'A tall place.', BRICK: 'It is what towers are built of.', HELP: 'All of it.', LOST: 'x' };
function world(run: (src: string, out: string) => void) {
  const root = mkdtempSync(join(tmpdir(), 'hee-'));
  try {
    mkdirSync(join(root, 'src'));
    writeFileSync(join(root, 'src', 'hee.json'), JSON.stringify(RAW));
    run(join(root, 'src'), join(root, 'out'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('the build: the layout, our own words, recipes and what the pack changed', () => world((src, out) => {
  const s = buildHee(src, out, WORDS), read = (f: string) => JSON.parse(readFileSync(join(out, f), 'utf8')), book = readBook(read('index.json'));
  assert.deepEqual(Object.keys(book.pages), ['tower', 'brick', 'perls', 'eye', 'help']);
  assert.deepEqual(book.phases.map((p) => [p.name, p.main, p.spots]), [
    ['Tower', 'tower', [{ id: 'brick', x: 0, y: 0 }, { id: 'perls', x: 2, y: 2 }]],
    ['Forest', undefined, [{ id: 'brick', x: 1, y: 1, item: 'a:other@0' }, { id: 'eye', x: 0, y: 0 }]],
  ]);
  assert.deepEqual(book.pages.brick, { id: 'brick', name: 'Brick', item: 'a:brick@1', text: WORDS.BRICK, crafts: [{ made: 'a:brick@1', of: ['a:x@0', null] }], gone: [{ item: 'a:slab@0', n: 2 }] });
  assert.deepEqual([book.pages.perls.enhancements, book.pages.eye.turns, book.pages.eye.charms], [[{ name: 'Freeze', with: 'a:snow@0' }], [['a:eye@0', 'a:caller@0']], [{ made: 'a:charm@0', of: [{ item: 'a:rune@0', n: 3 }] }]]);
  assert.deepEqual([s.without, s.unused, s.gone], [['EYE'], ['LOST'], 1]);
  assert.match(report(s), /5 pages in 2 phases/);
  assert.deepEqual(read('previews.json').pages.tower, ['Tower', 'A tall place.']);
  assert.match(readFileSync(join(out, 'NOTICE.txt'), 'utf8'), /all rights reserved/);

  assert.deepEqual([pageAt(book, ['brick']), pageAt(book, ['constructor']), pageAt(book, []), argsOf('brick'), argsOf(null)], ['brick', null, null, ['brick'], []]);
  // The tower only borrows the brick's item.
  assert.deepEqual(['A:brick@1#ab', 'a:other', 'a:pearl', 'a:zzz'].map((k) => pageOf(book, k)), ['brick', 'brick', null, null]);
  assert.deepEqual(phasesOf(book, 'brick').map((p) => p.name), ['Tower', 'Forest']);
  assert.deepEqual([searchBook(book, 'tower').map((f) => f.id), searchBook(book, 'freeze').map((f) => f.id), searchBook(book, ' ')], [['tower', 'brick'], ['perls'], []]);
}));

test('an export of another format is refused, and a summary too close to the mod\'s text is named', () => world((src, out) => {
  const lang = 'ec.reg.1=A very $b:x:tall tower$ of many bricks.\nec.reg.2=$b:~brick is found in towers and elsewhere around.';
  assert.deepEqual(check(src, lang, WORDS), []);
  assert.match(check(src, lang, { TOWER: 'a very tall tower of many bricks' })[0], /^TOWER: 7 words/);
  writeFileSync(join(src, 'hee.json'), '{"format":"x"}');
  assert.throws(() => buildHee(src, out, WORDS), /unknown format/);
  assert.ok(!existsSync(out));
}));

test('our summaries are well formed and hold none of the game\'s codes', () => {
  const words = readSummaries(JSON.parse(readFileSync(SUMMARIES, 'utf8')));
  assert.ok(Object.keys(words).length > 100);
  for (const [key, text] of Object.entries(words)) assert.ok(/^[A-Z][A-Z0-9_]*$/.test(key) && idOf(key) && !/[$§]|\s\s/.test(text) && /[.!?]$/.test(text), key);
  assert.throws(() => readSummaries({ v: 2 }), /known form/);
});
