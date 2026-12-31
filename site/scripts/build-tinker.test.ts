// The Tinkers' Construct manuals on made-up data: the build, the places on a page, addresses, turning, search and a translation.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildTinker, EXPORT, plainTree, report } from './build-tinker.ts';
import { tinkerOverlay } from './build-lang.ts';
import { sha } from './book-data.ts';
import { overlay } from '../src/lib/langData.ts';
import { argsOf, nameOf, placeAt, placeOf, readShelf, searchShelf, spreadOf, turned, type Page } from '../src/tinkers/model.ts';
import { fitOf, piecesOf, TEXT, type Env, type Piece } from '../src/tinkers/page.ts';
import { creditsOf } from '../src/tinkers/credits.ts';

const said = (text: string, lang?: string) => ({ ...(lang ? { lang } : {}), text });
const file = (dir: string, n: number) => `${dir}/${String(n).repeat(20)}.png`;
const NBT = '{InfiTool:{Head:2}}';

const made = () => ({
  format: EXPORT, tinkersVersion: '1.2', twilightVersion: '3.4', ores: {}, warnings: ['a warning'],
  words: { tool1: said('Parts', 'manual.page.tool1'), 'material.speed': said('Speed') },
  gui: { bookleft: file('pictures', 1), bookright: file('pictures', 9) },
  books: [
    {
      key: 'diary', item: { item: 'Made:book', n: 1 }, name: 'The Diary',
      pages: [
        { type: 'text', text: said('Day one\\nRain.', 'd.1') },
        { type: 'toolpage', title: said('Hammer'), text: said('Heavy.'), use: said('Hits things.'), icon: { item: 'Made:hammer', nbt: NBT, name: 'Iron Hammer', icon: file('icons', 2) }, rows: [{ text: said('Head'), icon: { item: 'Made:part@3' } }] },
        { type: 'crafting', text: said('Bench'), size: 2, recipe: [{ item: 'Made:bench', n: 2 }, { item: 'Made:gone' }, null, null, { unresolved: 'x' }] },
      ],
    },
    { key: 'twilight', item: { item: 'Other:book' }, name: 'Woods', pages: [{ type: 'picture', text: said('A map'), picture: file('pictures', 3) }, { type: 'blank' }] },
  ],
});

function world(f: (src: string, out: string, nei: string) => void) {
  const root = mkdtempSync(join(tmpdir(), 'tinker-')), src = join(root, 'src'), nei = join(root, 'nei');
  try {
    for (const d of ['icons', 'pictures']) mkdirSync(join(src, d), { recursive: true });
    mkdirSync(nei);
    writeFileSync(join(src, 'tinker.json'), JSON.stringify(made()));
    for (const p of [file('pictures', 1), file('icons', 2), file('pictures', 3)]) writeFileSync(join(src, p), p);
    writeFileSync(join(nei, 'items.json'), JSON.stringify({ keys: ['Made:book@0', 'Made:part@3', 'Made:bench@0', 'Other:book@0', 'Made:hammer@0'] }));
    f(src, join(root, 'out'), nei);
  } finally {
    rmSync(root, { recursive: true });
  }
}

test('the build: plain texts and stacks, the files that are there, what is missing said', () => world((src, out, nei) => {
  const s = buildTinker(src, out, nei);
  const shelf = readShelf(JSON.parse(readFileSync(join(out, 'index.json'), 'utf8')));
  const [diary, twilight] = shelf.books;
  assert.equal(diary.pages[0].text, 'Day one\nRain.');
  assert.deepEqual(diary.pages[1].icon, { item: `made:hammer@0#${sha(NBT)}`, name: 'Iron Hammer', icon: file('icons', 2) });
  assert.deepEqual(diary.pages[2].recipe, [{ item: 'made:bench@0', n: 2 }, 'made:gone@0', null, null, null]);
  assert.equal(shelf.words['material.speed'], 'Speed');
  assert.deepEqual(shelf.gui, { bookleft: file('pictures', 1) });
  assert.ok(existsSync(join(out, twilight.pages[0].picture!)) && existsSync(join(out, file('icons', 2))));
  assert.deepEqual([s.pages, s.blank, s.missingItems, s.missingFiles], [5, 1, ['made:gone'], [file('pictures', 9)]]);
  assert.match(report(s), /5 pages \(diary 3, twilight 2\)[\s\S]*a warning/);
  const previews = JSON.parse(readFileSync(join(out, 'previews.json'), 'utf8'));
  assert.deepEqual(previews.books, { diary: 'The Diary', twilight: 'Woods' });
  assert.deepEqual(previews.pages['diary/2'], ['Hammer', 'Heavy. Hits things. Head']);
  assert.equal(JSON.parse(readFileSync(join(out, 'icons.json'), 'utf8'))['diary/3'], 'made:bench@0');
  const notice = readFileSync(join(out, 'NOTICE.txt'), 'utf8');
  for (const w of ['LGPL-3.0', 'GPL-3.0', 'LGPL-2.1', 'MIT', '1.2', '3.4']) assert.ok(notice.includes(w), w);
  const credits = JSON.stringify(creditsOf(shelf, 'notice'));
  for (const x of shelf.sources) for (const w of [x.name, x.url, x.licenseUrl]) assert.ok(credits.includes(w), w);
}));

test('an export of another format is refused, and nothing is left', () => world((src, out) => {
  writeFileSync(join(src, 'tinker.json'), '{"format":"other"}');
  assert.throws(() => buildTinker(src, out), /unknown format/);
  assert.equal(existsSync(out), false);
}));

test('a translation goes over the pages by place, only where English has a text', () => {
  const en = { books: plainTree(made().books), words: plainTree(made().words) } as Record<string, unknown>;
  const o = tinkerOverlay({
    texts: { 'books/diary/pages/0/text': 'Tag eins\\nRegen.', 'books/diary/pages/1/rows/0/text': 'Kopf', 'words/material.speed': 'Tempo', 'books/diary/pages/9/text': 'x', 'books/nope/pages/0/text': 'x', 'books/diary/pages/2/size': 'x' },
    names: { 'books/twilight/name': 'Wald', 'books/diary/pages/1/icon/name': 'Eisenhammer', 'books/diary/pages/2/recipe/0/name': 'x' },
  }, en);
  assert.deepEqual([o.texts, o.names, o.skipped], [3, 2, 4]);
  type Over = { books: { name: string; pages: Page[] }[]; words: Record<string, string> };
  const got = overlay(en, o.index.over) as unknown as Over;
  assert.equal(got.books[0].pages[0].text, 'Tag eins\nRegen.');
  assert.equal(got.books[0].pages[1].rows![0].text, 'Kopf');
  assert.equal((got.books[0].pages[1].icon as { name: string }).name, 'Eisenhammer');
  assert.deepEqual([got.books[1].name, got.words['material.speed'], got.words.tool1], ['Wald', 'Tempo', 'Parts']);
  assert.equal((en as unknown as Over).books[1].name, 'Woods');
});

const shelfOf = () => readShelf({ format: 'nh-quest-editor.tinkers.v1', books: plainTree(made().books), words: {} });

test('addresses and turning, two pages at a time and one', () => {
  const shelf = shelfOf(), at = (...a: string[]) => placeAt(shelf, a), diary = shelf.books[0];
  assert.equal(at(), null);
  assert.equal(at('nope', '2'), null);
  assert.deepEqual([at('diary')!.page, at('diary', '3')!.page, at('diary', '99')!.page, at('diary', 'x')!.page], [0, 2, 2, 0]);
  assert.deepEqual([argsOf(null), argsOf(at('diary')), argsOf(at('diary', '3'))], [[], ['diary'], ['diary', '3']]);
  assert.deepEqual([spreadOf(1, true), spreadOf(1, false)], [0, 1]);
  assert.deepEqual([turned(diary, 1, 1, true), turned(diary, 2, 1, true), turned(diary, 0, -1, true)], [2, 2, 0]);
  assert.deepEqual([turned(diary, 1, 1, false), turned(diary, 2, 1, false), turned(diary, 0, -1, false)], [2, 2, 0]);
});

test('search: names, then what a page is about, then its text; an item\'s page', () => {
  const shelf = shelfOf(), find = (q: string) => searchShelf(shelf, q, (k) => (k === 'made:bench@0' ? 'Work Table' : undefined)).map((f) => [f.book.key, f.page, f.name]);
  assert.deepEqual(find('hammer'), [['diary', 1, 'Hammer']]);
  assert.deepEqual(find('work table'), [['diary', 2, 'Bench']]);
  assert.deepEqual(find('rain'), [['diary', 0, 'Day one']]);
  assert.deepEqual([find(''), find('zzz')], [[], []]);
  assert.equal(nameOf({ type: 'text', text: `${'word '.repeat(30)}` }).length <= 60, true);
  assert.deepEqual([placeOf(shelf, 'Made:hammer')?.page, placeOf(shelf, 'Other:book@0')?.book.key, placeOf(shelf, 'Made:none')], [1, 'twilight', null]);
});

const env: Env = { words: { 'material.attack': 'Attack', material2: 'Heart', material3: 'Hearts', modifier1: 'Station', modifier2: 'Wide', modifier3: 'Forge' }, lines: (s, w) => s.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil((l.length * 6) / w)), 0), width: (s) => s.length * 6, name: () => 'Name' };
const stacks = (all: Piece[]) => all.flatMap((p) => (p.t === 'stack' ? [[p.x, p.y, p.k]] : []));
const texts = (all: Piece[]) => all.flatMap((p) => (p.t === 'text' ? [p] : []));

test('places on a page are the game\'s', () => {
  const recipe = ['a:o@0', 'a:1@0', null, 'a:3@0', 'a:4@0'];
  assert.deepEqual(stacks(piecesOf({ type: 'crafting', size: 2, text: 'T', recipe }, 0, env)), [[126, 80, 2], [14, 64, 2], [14, 100, 2], [50, 100, 2]]);
  // The large grid stands 6 further right on a left page.
  const x = (side: 0 | 1) => stacks(piecesOf({ type: 'crafting', size: 3, recipe: ['a:o@0', 'a:1@0'] }, side, env));
  assert.deepEqual([x(0), x(1)], [[[144, 82, 2], [4, 46, 2]], [[138, 82, 2], [-2, 46, 2]]]);
  assert.deepEqual(stacks(piecesOf({ type: 'furnace', fuel: 'a:c@0', recipe: ['a:o@0', 'a:i@0'] }, 0, env)), [[38, 110, 2], [106, 74, 2], [38, 38, 2]]);
  const steps = [{ tool: 't:a@0', recipe: ['a:o@0', 'a:1@0', null] }, { tool: 't:b@0', recipe: ['a:o@0', 'a:1@0', 'a:2@0', 'a:3@0', null] }];
  assert.deepEqual(stacks(piecesOf({ type: 'modifier', steps }, 0, env, 0)), [[54, 54, 2], [130, 54, 2], [18, 36, 2]]);
  assert.deepEqual(stacks(piecesOf({ type: 'modifier', steps }, 0, env, 3)), [[74, 54, 2], [140, 54, 2], [-2, 36, 2], [-2, 74, 2], [36, 36, 2]]);
  assert.equal(texts(piecesOf({ type: 'modifier', steps }, 0, env, 1))[0].s, '§nForge');
});

test('a title stays on the page, and longer texts push down what is under them', () => {
  const long = texts(piecesOf({ type: 'sectionpage', title: 'x'.repeat(25), text: 'a' }, 0, env))[0];
  assert.ok(long.x + env.width(`x`.repeat(25)) <= TEXT + 1);
  const rows = [{ text: 'one', icon: 'a:1@0' }, { text: 'y'.repeat(60), icon: 'a:2@0' }, { text: 'three', icon: 'a:3@0' }];
  const ys = stacks(piecesOf({ type: 'sidebar', text: 'z', rows }, 0, env)).map((s) => s[1]);
  assert.deepEqual(ys, [13, 31, 59]);
  const picture = (text: string) => piecesOf({ type: 'picture', text, picture: 'p' }, 0, env).flatMap((p) => (p.t === 'picture' ? [p.y] : []));
  assert.deepEqual([picture('short'), picture('z'.repeat(40))], [[12], [21]]);
  const parts = (tool1: string) => stacks(piecesOf({ type: 'toolpage', text: 'a', rows }, 0, { ...env, words: { tool1 } })).map((s) => s[1]);
  assert.deepEqual([parts('Parts'), parts('Crafting Parts')], [[38, 56, 74], [47, 65, 83]]);
});

test('a material\'s stats as Java writes them', () => {
  const stats = { durability: 250, handleDurability: 1.3, toolSpeed: 600, harvestLevel: 2, attack: 3, reinforced: 1, shoddy: -1, level: 'Iron' };
  const lines = (s: typeof stats) => texts(piecesOf({ type: 'materialstats', title: 'Iron', text: 'Hard.', stats: s }, 0, env)).map((t) => t.s);
  const all = lines(stats);
  for (const l of ['1.3x', ': 325', ': 6.0', '2 (Iron)', 'Attack: 1.5 Hearts', ': 1.0']) assert.ok(all.some((s) => s.includes(l)), l);
  assert.ok(lines({ ...stats, attack: 2 }).includes('Attack: 1 Heart'));
  assert.ok(lines({ ...stats, handleDurability: 1 }).some((s) => s.endsWith('1.0x')));
});

test('a page whose text would leave the paper is drawn smaller', () => {
  const lines = (s: string) => s.length, text = (n: number, y: number): Piece[] => [{ t: 'text', s: 'x'.repeat(n), x: 0, y, w: 9 }];
  assert.deepEqual([fitOf([], lines), fitOf(text(19, 0), lines), fitOf(text(20, 172), lines)], [1, 1, 0.5]);
});
