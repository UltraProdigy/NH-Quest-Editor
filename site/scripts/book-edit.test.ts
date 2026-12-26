import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { unzipSync, strFromU8 } from 'fflate';
import { bookStore, memoryStore, BOOK_WORK_VERSION, type BookEdit } from '../src/edit/bookStore.ts';
import { patchZip, repoPatch, blobId, type FileChange } from '../src/edit/patch.ts';
import { rawLoader, rawUrl, RawError } from '../src/edit/raw.ts';
import { langValue, setLangValue } from '../src/edit/lang.ts';
import { BookSession, bookZip } from '../src/edit/bookEdits.ts';
import { editAt, placeId, placesOf, slotName, whereOf } from '../src/lexica/editing.ts';
import type { LexicaEdit } from '../src/edit/editData.ts';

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
