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
