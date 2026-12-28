import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { unzipSync, strFromU8 } from 'fflate';
import { bookStore, memoryStore, BOOK_WORK_VERSION, type BookEdit } from '../src/edit/bookStore.ts';
import { patchZip, repoPatch, blobId, type FileChange } from '../src/edit/patch.ts';
import { commitLoader, rawLoader, rawUrl, RawError } from '../src/edit/raw.ts';
import { langValue, setLangValue } from '../src/edit/lang.ts';
import { BookSession, bookZip } from '../src/edit/bookEdits.ts';
import { editAt, placeId, placesOf, slotName, whereOf } from '../src/lexica/editing.ts';
import type { GuideEdit, LexicaEdit, ThaumEdit } from '../src/edit/editData.ts';
import { diffRows, findIn, forField, fromField, lineOf } from '../src/edit/source.ts';
import { guideExportable, pageFile } from '../src/guide/editing.ts';
import * as thaum from '../src/thaum/editing.ts';
import { fieldStart, guideLocate, keepMine, lexicaLocate, rebase, thaumLocate } from '../src/edit/drift.ts';
import { bookExports, exportsOf } from '../src/edit/exports.ts';
import { EDIT_BOOKS } from '../src/edit/bookStore.ts';
import * as lexicaEditing from '../src/lexica/editing.ts';

const edit = (text: string): BookEdit => ({ repo: 'Example/Mod', ref: '1.0.0', path: 'lang/en_US.lang', key: 'a.b', base: 'old', text });

test('book store saves per book with a version and survives a bad record', async () => {
  const mem = memoryStore();
  const s = bookStore(mem);
  assert.equal(await s.load('lexica'), null);
  assert.ok(await s.save('lexica', [edit('new')], new Date('2026-01-01T00:00:00Z')));
  assert.ok(await s.save('guide', [{ ...edit('g'), key: undefined, base: null }]));
  const w = await s.load('lexica');
  assert.deepEqual(w, { v: BOOK_WORK_VERSION, savedAt: '2026-01-01T00:00:00.000Z', edits: [edit('new')] });
  assert.equal((await s.load('guide'))!.edits[0].base, null);
  assert.equal(await s.load('thaumonomicon'), null);
  assert.deepEqual([...mem.data.keys()].sort(), ['guide', 'lexica']);
  assert.ok(!mem.data.has('current'));

  mem.data.set('lexica', { v: 99, edits: [] });
  assert.equal(await s.load('lexica'), null);
  mem.data.set('lexica', { v: BOOK_WORK_VERSION, edits: [{ repo: 1 }] });
  assert.equal(await s.load('lexica'), null);

  assert.ok(await s.save('lexica', []));
  assert.ok(!mem.data.has('lexica'));
});

test('book store clear keeps the work aside for restore', async () => {
  const mem = memoryStore();
  const s = bookStore(mem);
  await s.save('thaumonomicon', [edit('x')]);
  assert.ok(await s.clear('thaumonomicon'));
  assert.equal(await s.load('thaumonomicon'), null);
  assert.equal((await s.restore('thaumonomicon'))!.edits[0].text, 'x');
  assert.equal((await s.load('thaumonomicon'))!.edits[0].text, 'x');
  assert.equal(await s.restore('thaumonomicon'), null);
  assert.ok(await s.clear('guide'));
  assert.equal(await s.restore('guide'), null);
});

test('book store reports a failing store instead of throwing', async () => {
  const s = bookStore({ get: async () => { throw new Error('x'); }, put: async () => { throw new Error('x'); }, delete: async () => { throw new Error('x'); } });
  assert.equal(await s.load('guide'), null);
  assert.equal(await s.save('guide', [edit('a')]), false);
  assert.equal(await s.clear('guide'), false);
  assert.equal(await s.restore('guide'), null);
});

const changes: FileChange[] = [
  { repo: 'Example/Guide', path: 'assets/x/guidenh/_en_us/b.md', base: 'one\ntwo\nthree\n', text: 'one\n2\nthree\n' },
  { repo: 'Example/Guide', path: 'assets/x/guidenh/_en_us/a.md', base: null, text: '# New\n' },
  { repo: 'Example/Guide', path: 'same.md', base: 'same\n', text: 'same\n' },
  { repo: 'Other/Mod', path: 'lang/en_US.lang', base: 'a=1\r\nb=2\r\n', text: 'a=1\r\nb=3\r\n' },
];
const bases = [{ repo: 'Example/Guide', ref: '0.1.0', commit: 'abc123' }, { repo: 'Other/Mod', ref: '2.0' }, { repo: 'Unused/Repo', ref: '1' }];

test('patch writer makes one zip for every repo, deterministic', () => {
  const z = patchZip(bases, changes, { files: true });
  assert.deepEqual(patchZip(bases, [...changes].reverse(), { files: true }), z);
  const files = Object.fromEntries(Object.entries(unzipSync(z)).map(([k, v]) => [k, strFromU8(v)]));
  assert.deepEqual(Object.keys(files), [
    'BASE.txt', 'Guide.patch', 'Guide/assets/x/guidenh/_en_us/a.md', 'Guide/assets/x/guidenh/_en_us/b.md', 'Mod.patch', 'Mod/lang/en_US.lang',
  ]);
  assert.equal(files['BASE.txt'], 'Example/Guide 0.1.0 abc123\nOther/Mod 2.0\n');
  assert.equal(files['Guide/assets/x/guidenh/_en_us/a.md'], '# New\n');
  const p = files['Guide.patch'];
  assert.ok(p.indexOf('a/assets/x/guidenh/_en_us/a.md') < p.indexOf('a/assets/x/guidenh/_en_us/b.md'));
  assert.match(p, /new file mode 100644\nindex 0{40}\.\.[0-9a-f]{40}\n--- \/dev\/null\n\+\+\+ b\/assets\/x\/guidenh\/_en_us\/a\.md\n@@ -0,0 \+1,1 @@\n\+# New\n/);
  assert.ok(p.includes(`index ${blobId('one\ntwo\nthree\n')}..${blobId('one\n2\nthree\n')} 100644`));
  assert.ok(!p.includes('same.md'));
  assert.ok(!Object.keys(files).some((k) => k.includes('Unused')));
  assert.ok(!Object.keys(unzipSync(patchZip(bases, changes))).some((k) => k.includes('/')));
});

test('patch writer names repos apart when they share a name, and needs a base', () => {
  const two = [{ repo: 'A/Mod', path: 'x', base: 'a\n', text: 'b\n' }, { repo: 'B/Mod', path: 'x', base: 'a\n', text: 'c\n' }];
  const k = Object.keys(unzipSync(patchZip([{ repo: 'A/Mod', ref: '1' }, { repo: 'B/Mod', ref: '1' }], two)));
  assert.deepEqual(k, ['A_Mod.patch', 'BASE.txt', 'B_Mod.patch']);
  assert.throws(() => patchZip([], two), /No base for A\/Mod, B\/Mod/);
  assert.equal(repoPatch([]), '');
});

test('patches apply with git', (t) => {
  try {
    execFileSync('git', ['--version']);
  } catch {
    return t.skip('no git');
  }
  for (const repo of ['Example/Guide', 'Other/Mod']) {
    const dir = mkdtempSync(join(tmpdir(), 'book-patch-'));
    try {
      const mine = changes.filter((c) => c.repo === repo);
      for (const c of mine) if (c.base !== null) {
        mkdirSync(dirname(join(dir, c.path)), { recursive: true });
        writeFileSync(join(dir, c.path), c.base);
      }
      execFileSync('git', ['init', '-q'], { cwd: dir });
      execFileSync('git', ['add', '-A'], { cwd: dir });
      writeFileSync(join(dir, 'x.patch'), repoPatch(mine));
      execFileSync('git', ['apply', '--3way', 'x.patch'], { cwd: dir });
      for (const c of mine) assert.equal(readFileSync(join(dir, c.path), 'utf8'), c.text);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('blob ids are git\'s own, and --3way merges through them where a plain apply fails', (t) => {
  assert.equal(blobId(''), 'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391');
  assert.equal(blobId('one\ntwo\nthree\n'), '4cb29ea38f70d7c61b2a3a25b02e3bdf44905402');
  assert.equal(blobId('a=1\r\nb=2\r\n'), '37f325c092da2a0ec00cc85dc3e6b70463c3ae4f');
  assert.equal(blobId('Flüssigkeit é ✓ 🌸'), '4d2146a03ccbfafd741fbc3e18bce8a5883eeb44');
  try {
    execFileSync('git', ['--version']);
  } catch {
    return t.skip('no git');
  }
  const base = 'one\ntwo\nthree\nfour\nfive\n', dir = mkdtempSync(join(tmpdir(), 'book-3way-'));
  const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: dir, stdio: 'pipe' });
  try {
    writeFileSync(join(dir, 'f.txt'), base);
    git('init', '-q');
    git('add', '-A');
    git('commit', '-qm', 'base');
    writeFileSync(join(dir, 'f.txt'), base.replace('three', 'three upstream'));
    git('commit', '-qam', 'upstream');
    writeFileSync(join(dir, 'x.patch'), repoPatch([{ repo: 'A/B', path: 'f.txt', base, text: base.replace('one', 'ONE') }]));
    assert.throws(() => git('apply', '--check', 'x.patch'));
    git('apply', '--3way', 'x.patch');
    assert.equal(readFileSync(join(dir, 'f.txt'), 'utf8'), 'ONE\ntwo\nthree upstream\nfour\nfive\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const res = (status: number, body = '') => new Response(status === 204 ? null : body, { status });

test('raw loader fetches once per file and explains failures', async () => {
  assert.equal(rawUrl('A/B', '1.0', 'a b/c#.md'), 'https://raw.githubusercontent.com/A/B/1.0/a%20b/c%23.md');
  const asked: string[] = [];
  let mode = 'ok';
  const load = rawLoader((async (u: string) => {
    asked.push(u);
    if (mode === 'offline') throw new TypeError('Failed to fetch');
    if (u.endsWith('gone.md')) return res(404, '404: Not Found');
    if (u.endsWith('busy.md')) return res(500);
    return res(200, `text of ${u.split('/').pop()}`);
  }) as typeof fetch);
  const [a, b] = await Promise.all([load('A/B', '1.0', 'x.md'), load('A/B', '1.0', 'x.md')]);
  assert.equal(a, 'text of x.md');
  assert.equal(b, a);
  assert.equal(asked.length, 1);
  await assert.rejects(load('A/B', '1.0', 'gone.md'), (e: RawError) => e.kind === 'missing' && e.message === 'gone.md not found in A/B at 1.0');
  await assert.rejects(load('A/B', '1.0', 'busy.md'), (e: RawError) => e.kind === 'failed');
  mode = 'offline';
  await assert.rejects(load('A/B', '1.0', 'y.md'), (e: RawError) => e.kind === 'offline' && e.message === 'Could not reach GitHub');
  assert.equal(await load('A/B', '1.0', 'x.md'), 'text of x.md');
  mode = 'ok';
  assert.equal(await load('A/B', '1.0', 'y.md'), 'text of y.md');
  assert.equal(asked.filter((u) => u.endsWith('/y.md')).length, 2);
});

test('lang values: last line of a key wins, only its value changes', () => {
  const file = '# a=comment\r\na.b=one\r\nc=x=y\r\na.b=two\r\nd=\r\n';
  assert.equal(langValue(file, 'a.b'), 'two');
  assert.equal(langValue(file, 'c'), 'x=y');
  assert.equal(langValue(file, 'd'), '');
  assert.equal(langValue(file, '# a'), null);
  assert.equal(langValue(file, 'a'), null);
  assert.equal(setLangValue(file, 'a.b', 'line1\nline2'), '# a=comment\r\na.b=one\r\nc=x=y\r\na.b=line1<br>line2\r\nd=\r\n');
  assert.equal(setLangValue('k=v', 'k', 'w'), 'k=w');
  assert.throws(() => setLangValue(file, 'nope', 'x'), /nope is not in the file/);
});

test('book session saves each change, reverts one, clears and restores', async () => {
  const mem = memoryStore();
  const s = new BookSession('lexica', bookStore(mem));
  await s.load();
  assert.equal(s.edits.length, 0);
  const at = { repo: 'Example/Mod', path: 'lang/en_US.lang' };
  await s.set({ ...at, ref: '1.0', key: 'a', base: 'A', text: 'A2' });
  await s.set({ ...at, ref: '1.0', key: 'b', base: 'B', text: 'B2' });
  await s.set({ ...at, ref: '1.0', key: 'a', base: 'A', text: 'A3' });
  assert.deepEqual(s.edits.map((e) => e.text), ['B2', 'A3']);
  await s.set({ ...at, ref: '1.0', key: 'b', base: 'B', text: 'B' });
  assert.deepEqual(s.edits.map((e) => e.key), ['a']);
  const again = new BookSession('lexica', bookStore(mem));
  await again.load();
  assert.equal(again.find({ ...at, key: 'a' })!.text, 'A3');
  await again.revert({ ...at, key: 'a' });
  assert.equal(await bookStore(mem).load('lexica'), null);
  await again.set({ ...at, ref: '1.0', key: 'c', base: 'C', text: 'C2' });
  await again.clear();
  assert.ok(again.canRestore);
  assert.equal(again.edits.length, 0);
  await again.restore();
  assert.deepEqual(again.edits.map((e) => e.key), ['c']);
  assert.ok(!again.canRestore);
});

test('book edits export one patch per repo that git applies with --3way', async (t) => {
  try {
    execFileSync('git', ['--version']);
  } catch {
    return t.skip('no git');
  }
  const files: Record<string, string> = {
    'Example/Botania lang/en_US.lang': 'x.name=Flower\nx.page.0=Old &ltext<br>more\nx.tagline=Pretty\n',
    'Example/Addon lang/en_US.lang': 'y.name=Bee\r\ny.page.0=Buzz\r\n',
  };
  const asked: string[] = [];
  const load = async (repo: string, ref: string, path: string) => {
    asked.push(`${repo}@${ref}`);
    return files[`${repo} ${path}`];
  };
  const edits: BookEdit[] = [
    { repo: 'Example/Botania', ref: '1.0-GTNH', path: 'lang/en_US.lang', key: 'x.page.0', base: 'Old &ltext<br>more', text: 'New &ltext' },
    { repo: 'Example/Botania', ref: '1.0-GTNH', path: 'lang/en_US.lang', key: 'x.tagline', base: 'Pretty', text: 'Very pretty' },
    { repo: 'Example/Addon', ref: '2.0', path: 'lang/en_US.lang', key: 'y.name', base: 'Bee', text: 'Honey Bee' },
  ];
  const zip = Object.fromEntries(Object.entries(unzipSync(await bookZip(edits, load))).map(([k, v]) => [k, strFromU8(v)]));
  assert.deepEqual(Object.keys(zip), ['Addon.patch', 'BASE.txt', 'Botania.patch']);
  assert.equal(zip['BASE.txt'], 'Example/Addon 2.0\nExample/Botania 1.0-GTNH\n');
  assert.deepEqual(asked.sort(), ['Example/Addon@2.0', 'Example/Botania@1.0-GTNH']);
  for (const [repo, name, want] of [
    ['Example/Botania', 'Botania', 'x.name=Flower\nx.page.0=New &ltext\nx.tagline=Very pretty\n'],
    ['Example/Addon', 'Addon', 'y.name=Honey Bee\r\ny.page.0=Buzz\r\n'],
  ]) {
    const dir = mkdtempSync(join(tmpdir(), 'book-edits-'));
    try {
      mkdirSync(join(dir, 'lang'));
      writeFileSync(join(dir, 'lang/en_US.lang'), files[`${repo} lang/en_US.lang`]);
      execFileSync('git', ['init', '-q'], { cwd: dir });
      execFileSync('git', ['add', '-A'], { cwd: dir });
      writeFileSync(join(dir, 'x.patch'), zip[`${name}.patch`]);
      execFileSync('git', ['apply', '--3way', 'x.patch'], { cwd: dir });
      assert.equal(readFileSync(join(dir, 'lang/en_US.lang'), 'utf8'), want);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('lexica edit data: where a slot is written, and every place of a key', () => {
  const data: LexicaEdit = {
    v: 1,
    files: [{ mod: 'Botania', repo: 'A/Botania', path: 'b.lang', ref: '1' }, { mod: 'Addon', repo: 'A/Addon', path: 'a.lang', ref: '2' }],
    entries: {
      flower: { name: ['x.name', 0], tagline: ['x.tag', 0], pages: { '1': ['x.p0', 0], '2': ['code.made'], '2.top': ['x.top', 0] } },
      copy: { pages: { '1': ['x.p0', 0] } },
      bee: { name: ['y.name', 1] },
    },
  };
  assert.deepEqual(whereOf(data, 'flower', 'tagline'), { file: data.files[0], key: 'x.tag' });
  assert.deepEqual(whereOf(data, 'bee', 'name'), { file: data.files[1], key: 'y.name' });
  assert.equal(whereOf(data, 'flower', '2'), null);
  assert.equal(whereOf(data, 'flower', '9'), null);
  assert.equal(whereOf(data, 'nope', 'name'), null);
  assert.equal(whereOf(null, 'flower', 'name'), null);
  assert.deepEqual(editAt(whereOf(data, 'bee', 'name')!, 'Bee', 'Honey Bee'), { repo: 'A/Addon', ref: '2', path: 'a.lang', key: 'y.name', base: 'Bee', text: 'Honey Bee' });
  const places = placesOf(data);
  assert.deepEqual(places.get(placeId({ path: 'b.lang', key: 'x.p0' })), [{ entry: 'flower', slot: '1' }, { entry: 'copy', slot: '1' }]);
  assert.equal(places.get(placeId({ path: 'b.lang', key: 'code.made' })), undefined);
  assert.deepEqual([slotName('name'), slotName('3'), slotName('3.top')], ['name', 'page 3', 'page 3, above']);
});

test('thaumonomicon edit data: slots, copies, code-made texts, and no kept-out text editable or exported', () => {
  const data: ThaumEdit = {
    v: 1,
    files: [
      { mod: 'ThaumicTinkerer', repo: 'A/TT', path: 't.lang', ref: '2.9' },
      { mod: 'Thaumcraft', repo: 'A/Thaumcraft', path: 'tc.lang', ref: '4' },
      { mod: 'Automagy', repo: 'A/Automagy', path: 'am.lang', ref: '1' },
    ],
    research: {
      LAMP: { name: ['tc.research_name.LAMP', 0], about: ['tt.about.LAMP', 0], pages: { '1': ['tt.page.LAMP.1', 0, '%d vis<IMG>x</IMG>'], '2': ['gt.research.page.LAMP'] } },
      COPY: { name: ['tc.research_name.COPY', 0] },
      SHUT: { name: ['tc.research_name.SHUT', 1], about: ['am.about', 2], pages: { '1': ['tc.research_page.SHUT.1', 1] } },
    },
  };
  const tt = data.files[0];
  assert.deepEqual(thaum.whereOf(data, { key: 'LAMP' }, '1'), { file: tt, key: 'tt.page.LAMP.1' });
  assert.deepEqual(thaum.whereOf(data, { key: 'COPY', from: 'LAMP' }, 'about'), { file: tt, key: 'tt.about.LAMP' });
  assert.deepEqual(thaum.whereOf(data, { key: 'COPY', from: 'LAMP' }, 'name'), { file: tt, key: 'tc.research_name.COPY' });
  assert.equal(thaum.whereOf(data, { key: 'LAMP' }, '2'), null);
  assert.equal(thaum.whereOf(data, { key: 'LAMP' }, '3'), null);
  for (const slot of ['name', 'about', '1']) assert.equal(thaum.whereOf(data, { key: 'SHUT' }, slot), null, slot);
  assert.equal(thaum.whereOf(null, { key: 'LAMP' }, 'name'), null);

  const places = thaum.placesOf(data);
  assert.deepEqual([...places.values()].flat().map((p) => `${p.research} ${p.slot}`).sort(), ['COPY name', 'LAMP 1', 'LAMP about', 'LAMP name']);
  assert.ok([...places.keys()].every((k) => k.startsWith('A/TT\0')));
  assert.deepEqual([thaum.slotName('name'), thaum.slotName('about'), thaum.slotName('4')], ['name', 'subtitle', 'page 4']);

  const at = (repo: string, ref: string, path: string, key: string): BookEdit => ({ repo, ref, path, key, base: 'old', text: 'new' });
  const ok = at('A/TT', '2.9', 't.lang', 'tt.page.LAMP.1');
  const out = [
    at('A/Thaumcraft', '4', 'tc.lang', 'tc.research_name.SHUT'), at('A/Thaumcraft', '4', 'tc.lang', 'tc.research_page.SHUT.1'), at('A/Automagy', '1', 'am.lang', 'am.about'),
    at('A/TT', '2.9', 't.lang', 'gt.research.page.LAMP'), at('A/TT', '2.8', 't.lang', 'tt.page.LAMP.1'), at('A/TT', '2.9', 't.lang', 'tc.research_page.SHUT.1'),
    { ...ok, key: undefined },
  ];
  assert.deepEqual(thaum.exportable(data, [...out, ok]), [ok]);
  assert.deepEqual(thaum.exportable(null, [ok]), []);
  assert.deepEqual(thaum.editAt(thaum.whereOf(data, { key: 'LAMP' }, 'about')!, 'a', 'b'), { repo: 'A/TT', ref: '2.9', path: 't.lang', key: 'tt.about.LAMP', base: 'a', text: 'b' });
});

test('thaumonomicon preview: an edited value shown the way the game made the old one', () => {
  const steps = thaum.stepsOf('Holds %d vis, %d%% more.<BR>Done', '[TT]Holds 100 vis, 20% more.<BR>Done')!;
  assert.deepEqual(steps, { pictures: false, before: '[TT]', fills: ['100', '20', '%'] });
  assert.equal(thaum.shownOf('Now holds %d vis and %d%%!', steps), '[TT]Now holds 100 vis and 20%!');
  assert.equal(thaum.shownOf('One %d, two %d, three %d', { pictures: false, before: '', fills: ['1'] }), 'One 1, two %d, three %d');
  const pics = thaum.stepsOf('Text.<IMG>pic</IMG>', 'Text.')!;
  assert.equal(pics.pictures, true);
  assert.equal(thaum.shownOf('New.<IMG>pic</IMG> more', pics), 'New. more');
  assert.deepEqual(thaum.stepsOf('Same', 'Same'), { pictures: false, before: '', fills: [] });
  assert.equal(thaum.stepsOf('The secret of Mana', '[FM] The secret of mana'), null);
  assert.equal(thaum.shownOf('As written', null), 'As written');
});

test('guide source: line endings kept, the diff numbered, find around the end', () => {
  const crlf = 'a\r\nb\r\n';
  assert.equal(forField(crlf), 'a\nb\n');
  assert.equal(fromField('a\nB\nc\n', crlf), 'a\r\nB\r\nc\r\n');
  assert.equal(fromField('a\nB\n', 'a\nb\n'), 'a\nB\n');
  const base = Array.from({ length: 10 }, (_, i) => `line ${i + 1}`).join('\n') + '\n';
  const rows = diffRows(base, base.replace('line 5\n', 'line five\nmore\n'));
  assert.deepEqual(rows[0], { kind: '@', text: '@@ -2,7 +2,8 @@' });
  assert.deepEqual(rows.filter((r) => r.kind !== ' ').slice(1), [
    { kind: '-', text: 'line 5', old: 5, parts: [['line ', false], ['5', true]] },
    { kind: '+', text: 'line five', now: 5, parts: [['line ', false], ['five', true]] },
    { kind: '+', text: 'more', now: 6 },
  ]);
  assert.deepEqual(rows.at(-1), { kind: ' ', text: 'line 8', old: 8, now: 9 });
  assert.deepEqual(diffRows(crlf, 'a\nb\n'), []);
  assert.equal(findIn('Foo bar foo', 'FOO', 1), 8);
  assert.equal(findIn('Foo bar foo', 'foo', 9), 0);
  assert.equal(findIn('Foo bar foo', 'foo', 8, true), 0);
  assert.equal(findIn('Foo bar foo', 'foo', 0, true), 8);
  assert.equal(findIn('Foo', 'x', 0), -1);
  assert.equal(lineOf('a\nb\nc', 4), 2);
});

test('guide edits: pages at the tag only, exported as changed files and one patch that git applies', async (t) => {
  const data: GuideEdit = { v: 1, repo: 'GTNewHorizons/GTNH-Guide-Pack', ref: '0.1.32', pages: { 'gregtech:a.md': 'assets/gregtech/guidenh/_en_us/a.md' } };
  assert.deepEqual(pageFile(data, 'gregtech:a.md'), { repo: data.repo, ref: '0.1.32', path: 'assets/gregtech/guidenh/_en_us/a.md' });
  assert.equal(pageFile(data, 'gregtech:b.md'), null);
  assert.equal(pageFile(data, 'toString'), null);
  assert.equal(pageFile(null, 'gregtech:a.md'), null);
  const at = { repo: data.repo, ref: '0.1.32', path: 'assets/gregtech/guidenh/_en_us/a.md' };
  const old = '---\ntitle: A\n---\n\n# A\n\nSome text.\n';
  const edit: BookEdit = { ...at, base: old, text: old.replace('Some text.', 'Some better text.') };
  assert.deepEqual(guideExportable(data, [edit, { ...edit, ref: '0.1.31' }, { ...edit, path: 'assets/x.md' }, { ...edit, key: 'k' }]), [edit]);
  assert.deepEqual(guideExportable(null, [edit]), []);
  const zip = Object.fromEntries(Object.entries(unzipSync(await bookZip([edit], async () => old, { files: true }))).map(([k, v]) => [k, strFromU8(v)]));
  assert.deepEqual(Object.keys(zip), ['BASE.txt', 'GTNH-Guide-Pack.patch', `GTNH-Guide-Pack/${at.path}`]);
  assert.equal(zip['BASE.txt'], 'GTNewHorizons/GTNH-Guide-Pack 0.1.32\n');
  assert.equal(zip[`GTNH-Guide-Pack/${at.path}`], edit.text);
  try {
    execFileSync('git', ['--version']);
  } catch {
    return t.skip('no git');
  }
  const dir = mkdtempSync(join(tmpdir(), 'guide-edits-'));
  try {
    mkdirSync(join(dir, dirname(at.path)), { recursive: true });
    writeFileSync(join(dir, at.path), old);
    execFileSync('git', ['init', '-q'], { cwd: dir });
    execFileSync('git', ['add', '-A'], { cwd: dir });
    writeFileSync(join(dir, 'x.patch'), zip['GTNH-Guide-Pack.patch']);
    execFileSync('git', ['apply', '--3way', 'x.patch'], { cwd: dir });
    assert.equal(readFileSync(join(dir, at.path), 'utf8'), edit.text);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- drift: saved edits against a newer export

const drifted = () => {
  const files: Record<string, string> = {
    'Ex/Mod@1.0 lang/en_US.lang': 'a=A\nb=B\nc=C\nd=D\n',
    'Ex/Mod@1.1 lang/en_US.lang': 'a=A\nb=B upstream\nd=D2\n',
    'Ex/Guide@0.1 p.md': 'one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\n',
    'Ex/Guide@0.2 p.md': 'one\ntwo\nthree\nfour\nfive\nsix\nseven\neight changed\n',
    'Ex/Guide@0.2 q.md': 'same\n',
  };
  const asked: string[] = [];
  const load = async (repo: string, ref: string, path: string) => {
    asked.push(`${repo}@${ref} ${path}`);
    const f = files[`${repo}@${ref} ${path}`];
    if (f === undefined) throw new RawError('missing', `${path} not found`);
    return f;
  };
  const lexica: LexicaEdit = { v: 1, files: [{ mod: 'Mod', repo: 'Ex/Mod', path: 'lang/en_US.lang', ref: '1.1' }],
    entries: { e: { name: ['a', 0], tagline: ['b', 0], pages: { '1': ['c', 0], '2': ['d', 0] } } } };
  return { files, asked, load, lexica };
};
const lang = (key: string, base: string, text: string, ref = '1.0'): BookEdit => ({ repo: 'Ex/Mod', ref, path: 'lang/en_US.lang', key, base, text });

test('drift: an edit whose text upstream left alone carries over to the new tag', async () => {
  const { load, lexica, asked } = drifted();
  const r = await rebase([lang('a', 'A', 'A mine')], lexicaLocate(lexica), load);
  assert.deepEqual(r.edits, [lang('a', 'A', 'A mine', '1.1')]);
  assert.equal(r.drift.size, 0);
  assert.ok(r.moved);
  assert.deepEqual(asked, ['Ex/Mod@1.1 lang/en_US.lang']);
  const still = await rebase([lang('a', 'A', 'A mine', '1.1')], lexicaLocate(lexica), load);
  assert.ok(!still.moved);
  assert.equal(asked.length, 1);
});

test('drift: a text changed upstream is flagged with theirs, a gone key or file is flagged and kept', async () => {
  const { load, lexica } = drifted();
  const changed = lang('b', 'B', 'B mine'), keyGone = lang('c', 'C', 'C mine'), notInData = lang('zz', 'Z', 'Z mine');
  const same = lang('d', 'D', 'D2');
  const r = await rebase([changed, keyGone, notInData, same], lexicaLocate(lexica), load);
  assert.deepEqual(r.edits, [changed, keyGone, notInData]);
  assert.deepEqual(r.drift.get(changed), { kind: 'changed', at: { repo: 'Ex/Mod', ref: '1.1', path: 'lang/en_US.lang' }, theirs: 'B upstream' });
  assert.deepEqual(r.drift.get(keyGone), { kind: 'gone', why: 'Key gone' });
  assert.deepEqual(r.drift.get(notInData), { kind: 'gone', why: 'Key gone' });
  const offline = await rebase([changed], lexicaLocate(lexica), async () => { throw new RawError('offline', 'Could not reach GitHub'); });
  assert.deepEqual(offline.drift.get(changed), { kind: 'unchecked', why: 'Could not reach GitHub' });
});

test('drift: guide files carry over, flag, merge mine onto theirs, or are gone', async () => {
  const { load } = drifted();
  const data: GuideEdit = { v: 1, repo: 'Ex/Guide', ref: '0.2', pages: { 'g:p.md': 'p.md', 'g:q.md': 'q.md' } };
  const base = 'one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\n';
  const mine: BookEdit = { repo: 'Ex/Guide', ref: '0.1', path: 'p.md', base, text: base.replace('one', 'ONE') };
  const gone: BookEdit = { ...mine, path: 'old.md' };
  const r = await rebase([mine, gone], guideLocate(data), load);
  const d = r.drift.get(mine)!;
  assert.equal(d.kind, 'changed');
  assert.equal(r.drift.get(gone)!.kind, 'gone');
  const kept = keepMine(mine, d as Extract<typeof d, { kind: 'changed' }>)!;
  assert.equal(kept.ref, '0.2');
  assert.equal(kept.text, 'ONE\ntwo\nthree\nfour\nfive\nsix\nseven\neight changed\n');
  const clash = { ...mine, text: base.replace('eight', 'EIGHT') };
  assert.equal(keepMine(clash, d as Extract<typeof d, { kind: 'changed' }>), null);
});

test('drift: thaumonomicon keys of a kept-out mod count as gone', async () => {
  const data: ThaumEdit = { v: 1, files: [{ mod: 'Thaumcraft', repo: 'Ex/Mod', path: 'lang/en_US.lang', ref: '1.1' }], research: { R: { pages: { '1': ['a', 0] } } } };
  const { load } = drifted();
  const e = lang('a', 'A', 'A mine');
  assert.equal(thaumLocate(data, thaum.KEPT_OUT)(e), null);
  assert.equal((await rebase([e], thaumLocate(data, thaum.KEPT_OUT), load)).drift.get(e)!.kind, 'gone');
});

test('drift: the session carries over and saves, flags on the page, resolves, and exports only the current tag', async (t) => {
  const { load, lexica, files } = drifted();
  const mem = memoryStore();
  await bookStore(mem).save('lexica', [lang('a', 'A', 'A mine'), lang('b', 'B', 'B mine'), lang('c', 'C', 'C mine')]);
  const s = new BookSession('lexica', bookStore(mem), async () => lexicaLocate(lexica), load);
  await s.load();
  const saved = (await bookStore(mem).load('lexica'))!.edits;
  assert.deepEqual(saved.map((e) => `${e.key}@${e.ref}`), ['a@1.1', 'b@1.0', 'c@1.0']);
  const at = { repo: 'Ex/Mod', path: 'lang/en_US.lang' };
  assert.equal(s.flag({ ...at, key: 'a' }), null);
  assert.equal(s.flag({ ...at, key: 'b' })!.kind, 'changed');
  assert.equal(s.flag({ ...at, key: 'c' })!.kind, 'gone');
  assert.deepEqual((await s.exportable()).map((e) => e.key), ['a']);

  // Keep mine: rebased on theirs and exported.
  assert.ok(s.keep(s.find({ ...at, key: 'b' })!));
  assert.deepEqual(s.find({ ...at, key: 'b' }), lang('b', 'B upstream', 'B mine', '1.1'));
  assert.equal(s.flag({ ...at, key: 'b' }), null);
  assert.deepEqual((await s.exportable()).map((e) => e.key).sort(), ['a', 'b']);

  // Take theirs drops it; editing it again replaces the flagged one.
  await bookStore(mem).save('lexica', [lang('b', 'B', 'B mine')]);
  const s2 = new BookSession('lexica', bookStore(mem), async () => lexicaLocate(lexica), load);
  await s2.load();
  await s2.revert({ ...at, key: 'b' });
  assert.equal(s2.edits.length, 0);
  await bookStore(mem).save('lexica', [lang('b', 'B', 'B mine')]);
  const s3 = new BookSession('lexica', bookStore(mem), async () => lexicaLocate(lexica), load);
  await s3.load();
  await s3.set(lang('b', 'B upstream', 'B edited', '1.1'));
  assert.deepEqual(s3.edits, [lang('b', 'B upstream', 'B edited', '1.1')]);
  assert.equal(s3.drift.size, 0);

  try {
    execFileSync('git', ['--version']);
  } catch {
    return t.skip('no git');
  }
  const zip = Object.fromEntries(Object.entries(unzipSync(await bookZip(await s.exportable(), load))).map(([k, v]) => [k, strFromU8(v)]));
  assert.equal(zip['BASE.txt'], 'Ex/Mod 1.1\n');
  const dir = mkdtempSync(join(tmpdir(), 'book-drift-'));
  try {
    mkdirSync(join(dir, 'lang'));
    writeFileSync(join(dir, 'lang/en_US.lang'), files['Ex/Mod@1.1 lang/en_US.lang']);
    execFileSync('git', ['init', '-q'], { cwd: dir });
    execFileSync('git', ['add', '-A'], { cwd: dir });
    writeFileSync(join(dir, 'x.patch'), zip['Mod.patch']);
    execFileSync('git', ['apply', '--3way', 'x.patch'], { cwd: dir });
    assert.equal(readFileSync(join(dir, 'lang/en_US.lang'), 'utf8'), 'a=A mine\nb=B mine\nd=D2\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  await assert.rejects(bookZip([lang('a', 'A', 'x', '1.0'), lang('b', 'B upstream', 'y', '1.1')], load), /at 1.0 and 1.1/);
});

test('kept-out texts never export: a forged edit in any book, with or without edit data', async () => {
  const forged: BookEdit = { repo: 'GTNewHorizons/Railcraft', ref: '9.18.4', path: 'src/main/resources/assets/railcraft/lang/en_US.lang',
    key: 'thaumcraft.research.RC_Crowbar.page.1', base: 'Upstream text.', text: 'Mine.' };
  const keptFile = { mod: 'Railcraft', repo: forged.repo, path: forged.path, ref: forged.ref };
  const ok: BookEdit = { repo: 'A/Botania', ref: '1', path: 'b.lang', key: 'x.name', base: 'Flower', text: 'Bloom' };
  const lexica: LexicaEdit = { v: 1, files: [{ mod: 'Botania', repo: 'A/Botania', path: 'b.lang', ref: '1' }, keptFile],
    entries: { flower: { name: ['x.name', 0], pages: { '1': [forged.key!, 1] } } } };
  const thaumData: ThaumEdit = { v: 1, files: [keptFile], research: { RC: { pages: { '1': [forged.key!, 0] } } } };
  const guide: GuideEdit = { v: 1, repo: 'GTNewHorizons/GTNH-Guide-Pack', ref: '0.1.32', pages: { 'x:a.md': 'a.md' } };
  const datas = { lexica, thaumonomicon: thaumData, guide };
  const forgedFile: BookEdit = { ...forged, key: undefined };

  assert.deepEqual(Object.keys(bookExports).sort(), [...EDIT_BOOKS].sort());
  for (const book of EDIT_BOOKS) {
    assert.deepEqual(exportsOf(book, null, [forged, forgedFile, ok]), [], `${book} without edit data`);
    assert.deepEqual(exportsOf(book, datas[book], [forged, forgedFile]), [], `${book} with edit data`);
  }
  assert.deepEqual(exportsOf('lexica', lexica, [forged, ok, { ...ok, ref: '0' }, { ...ok, repo: 'B/Botania' }]), [ok]);
  assert.equal(lexicaEditing.whereOf(lexica, 'flower', '1'), null);
  assert.equal(lexicaEditing.placesOf(lexica).get(lexicaEditing.placeId(forged)), undefined);

  // Edit mode off: no edit data, so the session itself lets nothing through either.
  const mem = memoryStore();
  await bookStore(mem).save('lexica', [forged, ok]);
  const off = new BookSession('lexica', bookStore(mem));
  assert.deepEqual(await off.exportable(), []);
  const on = new BookSession('lexica', bookStore(mem), async () => lexicaLocate(lexica), async () => 'x.name=Flower\n');
  assert.deepEqual(exportsOf('lexica', lexica, await on.exportable()), [ok]);
});

test('drift: a guide page changed upstream and edited again keeps upstream\'s other changes', async () => {
  const { load, files } = drifted();
  const data: GuideEdit = { v: 1, repo: 'Ex/Guide', ref: '0.2', pages: { 'g:p.md': 'p.md' } };
  const base = files['Ex/Guide@0.1 p.md'], theirs = files['Ex/Guide@0.2 p.md'];
  const mem = memoryStore();
  await bookStore(mem).save('guide', [{ repo: 'Ex/Guide', ref: '0.1', path: 'p.md', base, text: base.replace('one', 'ONE') }]);
  const s = new BookSession('guide', bookStore(mem), async () => guideLocate(data), load);
  await s.load();
  const at = { repo: 'Ex/Guide', ref: '0.2', path: 'p.md' };
  const e = s.find({ ...at, key: undefined })!, d = s.drift.get(e)!;
  assert.equal(d.kind, 'changed');
  const start = fieldStart(e, d, theirs);
  assert.deepEqual(start, { text: 'ONE\ntwo\nthree\nfour\nfive\nsix\nseven\neight changed\n', locked: false });
  await s.set({ ...at, base: theirs, text: start.text.replace('two', 'TWO') });
  assert.equal(s.drift.size, 0);
  const [only] = exportsOf('guide', data, await s.exportable());
  assert.equal(only.text, 'ONE\nTWO\nthree\nfour\nfive\nsix\nseven\neight changed\n');

  const clash: BookEdit = { ...e, text: base.replace('eight', 'EIGHT') };
  assert.deepEqual(fieldStart(clash, d, theirs), { text: clash.text, locked: true });
  assert.deepEqual(fieldStart(null, null, theirs), { text: theirs, locked: false });
  assert.deepEqual(fieldStart(only, null, theirs), { text: only.text, locked: false });
});

test('BASE.txt names the commit of each tag where GitHub says it', async () => {
  const sha = '1f18441' + '0'.repeat(33), asked: string[] = [];
  let fail = true;
  const commit = commitLoader(async (url, init) => {
    asked.push(`${url} ${new Headers(init?.headers).get('accept')}`);
    if (fail) throw new Error('offline');
    return new Response(`${sha}\n`);
  });
  assert.equal(await commit('A/Guide', '0.1.32'), undefined);
  fail = false;
  assert.equal(await commit('A/Guide', '0.1.32'), sha);
  assert.equal(await commit('A/Guide', '0.1.32'), sha);
  assert.equal(await commit('A/Guide', 'b'.repeat(40)), 'b'.repeat(40));
  assert.deepEqual(asked, Array(2).fill('https://api.github.com/repos/A/Guide/commits/0.1.32 application/vnd.github.sha'));
  const nope = commitLoader(async () => new Response('Not Found', { status: 404 }));
  assert.equal(await nope('A/Guide', 'x y'), undefined);

  const e: BookEdit = { repo: 'A/Guide', ref: '0.1.32', path: 'p.md', base: 'a\n', text: 'b\n' };
  const base = async (z: Uint8Array) => strFromU8(unzipSync(z)['BASE.txt']);
  assert.equal(await base(await bookZip([e], async () => 'a\n', { commit })), `A/Guide 0.1.32 ${sha}\n`);
  assert.equal(await base(await bookZip([e], async () => 'a\n', { commit: nope })), 'A/Guide 0.1.32\n');
});
