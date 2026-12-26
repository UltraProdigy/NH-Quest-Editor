import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { unzipSync, strFromU8 } from 'fflate';
import type { BookEdit } from '../src/edit/bookStore.ts';
import type { GuideEdit } from '../src/edit/editData.ts';
import { bookZip } from '../src/edit/bookEdits.ts';
import { RawError } from '../src/edit/raw.ts';
import { guideLocate, keepMine, rebase } from '../src/edit/drift.ts';
import { guideExportable, idOfPath, isNewFile, navOf, newEntries, newPage, packPath, type Placed } from '../src/guide/editing.ts';
import { parsePage } from '../src/guide/markdown.ts';

const P = (id: string) => packPath(id)!;
const data: GuideEdit = {
  v: 1, repo: 'GTNewHorizons/GTNH-Guide-Pack', ref: '0.1.32',
  pages: Object.fromEntries(['gregtech:index.md', 'gregtech:power_index.md', 'gregtech:power/a.md', 'gregtech:power/b.md', 'gregtech:items_index.md', 'gregtech:x/one.md', 'gregtech:y/two.md'].map((id) => [id, P(id)])),
};
const pages: Placed[] = [
  { id: 'gregtech:index.md' },
  { id: 'gregtech:power_index.md', parent: 'gregtech:index.md', position: 1 },
  { id: 'gregtech:power/a.md', parent: 'gregtech:power_index.md', position: 0 },
  { id: 'gregtech:power/b.md', parent: 'gregtech:power_index.md', position: 4 },
  { id: 'gregtech:items_index.md', parent: 'gregtech:index.md', position: 2 },
  { id: 'gregtech:x/one.md', parent: 'gregtech:items_index.md', position: 0 },
  { id: 'gregtech:y/two.md', parent: 'gregtech:items_index.md', position: 0 },
];

test('new page: in the folder its siblings are in, after them, with front matter GuideNH reads', () => {
  const p = newPage(data, pages, 'gregtech:power_index.md', 'Steam Turbines');
  assert.ok(typeof p !== 'string');
  assert.equal(p.id, 'gregtech:power/steam_turbines.md');
  assert.equal(p.path, 'assets/gregtech/guidenh/_en_us/power/steam_turbines.md');
  assert.equal(p.text, '---\nnavigation:\n  title: Steam Turbines\n  parent: /power_index.md\n  position: 5\n---\n\n# Steam Turbines\n');
  assert.deepEqual(navOf(p.text), { title: 'Steam Turbines', parent: '/power_index.md', position: 5 });
  assert.deepEqual(parsePage(p.text).navigation, { title: 'Steam Turbines', parent: '/power_index.md', position: 5 });
  assert.equal(idOfPath(p.path), p.id);
  assert.ok(isNewFile(data, p.path));
});

test('new page: siblings spread out or none put it beside its parent; names and clashes', () => {
  const spread = newPage(data, pages, 'gregtech:items_index.md', 'Café: "Ores"');
  assert.ok(typeof spread !== 'string');
  assert.equal(spread.id, 'gregtech:cafe_ores.md');
  assert.match(spread.text, /title: "Café: \\"Ores\\""\n {2}parent: items_index.md\n {2}position: 1\n/);
  assert.equal(navOf(spread.text)!.title, 'Café: "Ores"');
  const first = newPage(data, pages, 'gregtech:power/a.md', 'Sub');
  assert.ok(typeof first !== 'string');
  assert.equal(first.id, 'gregtech:power/sub.md');
  assert.match(first.text, /parent: a.md\n {2}position: 0\n/);
  assert.equal(newPage(data, pages, 'gregtech:power_index.md', '  '), 'Name');
  assert.equal(newPage(data, pages, 'gregtech:power_index.md', '!!!'), 'Name');
  assert.equal(newPage(data, pages, 'gregtech:power_index.md', 'A'), 'Taken');
  assert.equal(newPage(data, pages, 'other:index.md', 'A'), 'Name');
});

test('new page: listed under its parent, exported as a new file, not outside the pack', () => {
  const p = newPage(data, pages, 'gregtech:power_index.md', 'New One') as { path: string; text: string };
  const e: BookEdit = { repo: data.repo, ref: data.ref, path: p.path, base: null, text: p.text };
  assert.deepEqual(newEntries(data, [e], pages as never), [{ id: 'gregtech:power/new_one.md', guide: 'gregtech:guidenh', chunk: -1, nav: true, title: 'New One', parent: 'gregtech:power_index.md', position: 5 }]);
  assert.deepEqual(guideExportable(data, [e]), [e]);
  for (const bad of [P('gregtech:power/a.md'), 'assets/other/guidenh/_en_us/z.md', 'assets/gregtech/guidenh/_zh_cn/z.md', 'assets/gregtech/guidenh/_en_us/../z.md', 'README.md']) {
    assert.deepEqual(guideExportable(data, [{ ...e, path: bad }]), [], bad);
  }
  assert.deepEqual(guideExportable(data, [{ ...e, ref: '0.1.31' }]), []);
});

test('new page: carried to a newer tag, flagged when upstream has added it, and kept mine in place of theirs', async () => {
  const e: BookEdit = { repo: data.repo, ref: '0.1.31', path: P('gregtech:power/c.md'), base: null, text: 'mine\n' };
  const missing = async (): Promise<string> => { throw new RawError('missing', 'not found'); };
  const r = await rebase([e], guideLocate(data), missing);
  assert.deepEqual(r.edits, [{ ...e, ref: '0.1.32' }]);
  assert.equal(r.drift.size, 0);
  assert.ok(r.moved);
  const later: GuideEdit = { ...data, ref: '0.1.33', pages: { ...data.pages, 'gregtech:power/c.md': e.path } };
  const moved = r.edits[0];
  const flagged = await rebase([moved], guideLocate(later), async () => 'theirs\n');
  const d = flagged.drift.get(moved)!;
  assert.deepEqual(d, { kind: 'changed', at: { repo: data.repo, ref: '0.1.33', path: e.path }, theirs: 'theirs\n' });
  assert.deepEqual(keepMine(moved, d as Extract<typeof d, { kind: 'changed' }>), { ...moved, ref: '0.1.33', base: 'theirs\n' });
  assert.equal((await rebase([moved], guideLocate(later), async () => 'mine\n')).edits.length, 0);
});

test('new page: the patch creates the file with git apply --3way', async (t) => {
  const p = newPage(data, pages, 'gregtech:power_index.md', 'Fresh') as { path: string; text: string };
  const e: BookEdit = { repo: data.repo, ref: data.ref, path: p.path, base: null, text: p.text };
  const zip = Object.fromEntries(Object.entries(unzipSync(await bookZip([e], async () => { throw new Error('no load'); }, { files: true }))).map(([k, v]) => [k, strFromU8(v)]));
  assert.deepEqual(Object.keys(zip), ['BASE.txt', 'GTNH-Guide-Pack.patch', `GTNH-Guide-Pack/${p.path}`]);
  assert.match(zip['GTNH-Guide-Pack.patch'], /^diff --git a\/(\S+) b\/\1\nnew file mode 100644\n/);
  try {
    execFileSync('git', ['--version']);
  } catch {
    return t.skip('no git');
  }
  const dir = mkdtempSync(join(tmpdir(), 'guide-new-'));
  try {
    const other = P('gregtech:power/a.md');
    mkdirSync(join(dir, dirname(other)), { recursive: true });
    writeFileSync(join(dir, other), 'a\n');
    execFileSync('git', ['init', '-q'], { cwd: dir });
    execFileSync('git', ['add', '-A'], { cwd: dir });
    writeFileSync(join(dir, 'x.patch'), zip['GTNH-Guide-Pack.patch']);
    execFileSync('git', ['apply', '--3way', 'x.patch'], { cwd: dir, stdio: 'pipe' });
    assert.ok(existsSync(join(dir, p.path)));
    assert.equal(readFileSync(join(dir, p.path), 'utf8'), p.text);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
