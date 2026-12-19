import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { selectStages, compareBuilds, layOut, mergeManifests, describe, type Asset, type Marker } from './game-data.ts';

const DAILY = 'daily-2026-12-18+897';
let nextId = 100;
const at = (min: number) => new Date(Date.UTC(2026, 11, 18, 12, min)).toISOString().replace('.000Z', 'Z');
const asset = (name: string, min: number, id = nextId++): Asset => ({ name, id, updated_at: at(min) });
/** A release as a full export leaves it, published at minute `min`. */
const full = (min: number, withStages = false) => [
  asset('daily-tag.txt', min),
  asset('export.json.gz', min),
  asset('gui-textures.tar.gz', min),
  asset('icons-full.tar.gz', min),
  ...(withStages ? [asset('stages.json', min)] : []),
];
const partial = (stage: 'data' | 'items' | 'quests', min: number) => [
  ...(stage === 'data'
    ? [asset('data.export.json.gz', min), asset('data.nei-layouts.tar.gz', min), asset('data.gui-textures.tar.gz', min)]
    : [asset(`${stage}.icons.tar.gz`, min)]),
  asset(`${stage}.stages.json`, min + 1),
];
const marker = (stages: string[], build = DAILY, packVersion: string | null = null): Marker => ({
  stages,
  build,
  kind: packVersion ? 'stable' : 'daily',
  packVersion,
});
const fromOf = (sel: ReturnType<typeof selectStages>) =>
  Object.fromEntries(Object.entries(sel!.stages).map(([k, v]) => [k, `${v.from} ${v.build}`]));
const id = (assets: Asset[], name: string) => assets.find((a) => a.name === name)!.id;

test('an old release (no stages.json) is a full export, keyed as before', () => {
  const r = full(0);
  const sel = selectStages(r, DAILY, {})!;
  assert.deepEqual(fromOf(sel), { data: `full ${DAILY}`, items: `full ${DAILY}`, quests: `full ${DAILY}` });
  assert.equal(sel.mixed, false);
  assert.equal(sel.tag, DAILY);
  // The build used `[export, icons ids] | sort | map(tostring) | join("-")`.
  assert.equal(sel.key, [id(r, 'export.json.gz'), id(r, 'icons-full.tar.gz')].sort((a, b) => a - b).join('-'));
  assert.deepEqual(sel.notes, []);
});

test('the key sorts ids as numbers, like the jq it replaces', () => {
  const r = [asset('export.json.gz', 0, 10), asset('icons-full.tar.gz', 0, 9), asset('daily-tag.txt', 0, 8)];
  assert.equal(selectStages(r, DAILY, {})!.key, '9-10');
});

test('a full export with its stages.json is still read as full', () => {
  const r = full(0, true);
  const sel = selectStages(r, DAILY, {})!;
  assert.equal(sel.mixed, false);
  assert.equal(sel.key, selectStages(r.filter((a) => a.name !== 'stages.json'), DAILY, {})!.key);
});

test('a data-only publish newer than the full export replaces only data', () => {
  const r = [...full(0), ...partial('data', 30)];
  const sel = selectStages(r, DAILY, { data: marker(['data']) })!;
  assert.deepEqual(fromOf(sel), { data: `partial ${DAILY}`, items: `full ${DAILY}`, quests: `full ${DAILY}` });
  assert.equal(sel.mixed, true);
  assert.equal(sel.stages.data!.published, at(31));
  // Rebuilds once a partial is in, and again when it's replaced.
  assert.notEqual(sel.key, selectStages(full(0), DAILY, {})!.key);
  for (const n of ['data.export.json.gz', 'data.nei-layouts.tar.gz', 'export.json.gz', 'icons-full.tar.gz']) {
    assert.ok(sel.key.split('-').includes(String(id(r, n))), n);
  }
  assert.deepEqual(describe('game-data', sel).data, { release: 'game-data', from: 'partial', build: DAILY, published: at(31) });
});

test('a quests-only publish newer than the full export replaces only quests', () => {
  const r = [...full(0), ...partial('quests', 30)];
  const sel = selectStages(r, DAILY, { quests: marker(['quests']) })!;
  assert.deepEqual(fromOf(sel), { data: `full ${DAILY}`, items: `full ${DAILY}`, quests: `partial ${DAILY}` });
  assert.equal(sel.tag, DAILY);
});

test('an items run publishes data and items; both are used', () => {
  const r = [...full(0), ...partial('data', 30), ...partial('items', 32)];
  const m = marker(['data', 'items']);
  const sel = selectStages(r, DAILY, { data: m, items: m })!;
  assert.deepEqual(fromOf(sel), { data: `partial ${DAILY}`, items: `partial ${DAILY}`, quests: `full ${DAILY}` });
});

test('a full export published after a partial one wins', () => {
  const r = [...partial('data', 0), ...partial('quests', 5), ...full(30, true)];
  const sel = selectStages(r, DAILY, { data: marker(['data']), quests: marker(['quests']) })!;
  assert.equal(sel.mixed, false);
  assert.deepEqual(sel.notes, []);
});

test('a partial publish in progress or stopped is skipped', () => {
  // data.export.json.gz re-uploaded after the old data.stages.json: a new publish under way.
  const r = [...full(0), ...partial('data', 30)];
  r.find((a) => a.name === 'data.export.json.gz')!.updated_at = at(40);
  const sel = selectStages(r, DAILY, { data: marker(['data']) })!;
  assert.equal(sel.stages.data!.from, 'full');
  assert.match(sel.notes.join(), /incomplete/);

  const missing = [...full(0), ...partial('data', 30)].filter((a) => a.name !== 'data.nei-layouts.tar.gz');
  const sel2 = selectStages(missing, DAILY, { data: marker(['data']) })!;
  assert.equal(sel2.stages.data!.from, 'full');
  assert.match(sel2.notes.join(), /lacks data\.nei-layouts\.tar\.gz/);

  // Files up, stages.json not yet: nothing says the stage is there.
  const noMarker = [...full(0), ...partial('data', 30)].filter((a) => a.name !== 'data.stages.json');
  assert.equal(selectStages(noMarker, DAILY, {})!.mixed, false);
});

test('a stages.json that is unreadable or lists other stages is skipped', () => {
  const r = [...full(0), ...partial('quests', 30)];
  assert.equal(selectStages(r, DAILY, { quests: null })!.stages.quests!.from, 'full');
  assert.equal(selectStages(r, DAILY, { quests: marker(['data']) })!.stages.quests!.from, 'full');
});

test('daily builds: a partial from an older build is skipped, a newer one is used and flagged', () => {
  const r = [...full(0), ...partial('data', 30)];
  const older = selectStages(r, DAILY, { data: marker(['data'], 'daily-2026-12-17+890') })!;
  assert.equal(older.stages.data!.from, 'full');
  assert.match(older.notes.join(), /not newer/);

  const newer = selectStages(r, DAILY, { data: marker(['data'], 'daily-2026-12-19+901') })!;
  assert.equal(newer.stages.data!.from, 'partial');
  assert.equal(newer.tag, 'daily-2026-12-19+901');
  assert.match(newer.notes.join(), /different builds/);

  const sameDayLater = selectStages(r, DAILY, { data: marker(['data'], 'daily-2026-12-18+898') })!;
  assert.equal(sameDayLater.stages.data!.from, 'partial');

  const unknown = selectStages(r, DAILY, { data: marker(['data'], 'nightly-7') })!;
  assert.equal(unknown.stages.data!.from, 'full');
});

test('saved versions: game-data-<version> works the same, the build is the version', () => {
  const r = [...full(0), ...partial('quests', 30)];
  const sel = selectStages(r, '2.9.3', { quests: marker(['quests'], '2.9.3', '2.9.3') })!;
  assert.deepEqual(fromOf(sel), { data: 'full 2.9.3', items: 'full 2.9.3', quests: 'partial 2.9.3' });
  const other = selectStages(r, '2.9.3', { quests: marker(['quests'], '2.9.2', '2.9.2') })!;
  assert.equal(other.stages.quests!.from, 'full');
});

test('no full export: a data publish alone is used, without one there is nothing to build', () => {
  const sel = selectStages(partial('data', 0), '', { data: marker(['data']) })!;
  assert.deepEqual(fromOf(sel), { data: `partial ${DAILY}` });
  assert.match(sel.notes.join(), /items: no full export/);
  assert.equal(selectStages(partial('quests', 0), '', { quests: marker(['quests']) }), null);
  assert.equal(selectStages([], '', {}), null);
});

test('compareBuilds orders daily tags by date, then build number', () => {
  assert.equal(compareBuilds(DAILY, DAILY), 0);
  assert.equal(compareBuilds('daily-2026-12-19+1', DAILY), 1);
  assert.equal(compareBuilds('daily-2026-12-18+90', DAILY), -1);
  assert.equal(compareBuilds('2.9.3', '2.9.2'), null);
});

test('quest manifests: the newer run wins for a key both have', () => {
  assert.deepEqual(mergeManifests({ a: 1, b: 1 }, { b: 2, c: 2 }), { a: 1, b: 2, c: 2 });
});

// ---------------------------------------------------------------- layout, with real tarballs

function tarOf(root: string, name: string, files: Record<string, string>, dirs: string[]) {
  const src = mkdtempSync(join(root, 'src-'));
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(join(src, path, '..'), { recursive: true });
    writeFileSync(join(src, path), body);
  }
  for (const d of dirs) mkdirSync(join(src, d), { recursive: true });
  const out = join(root, 'assets', name);
  mkdirSync(join(root, 'assets'), { recursive: true });
  assert.equal(spawnSync('tar', ['-czf', out, '-C', src, ...dirs]).status, 0);
  rmSync(src, { recursive: true });
}

function release(root: string) {
  const a = join(root, 'assets');
  mkdirSync(a, { recursive: true });
  // Full export: item icons, quest list + moving strips, NEI layouts.
  tarOf(root, 'icons-full.tar.gz', {
    'icons/stone-1.png': 'stone v1',
    'icons/gear-1.png': 'gear v1',
    'icons/quest/aaa.png': 'list A v1',
    'icons/quest/mmm.png': 'moving M v1',
    'icons/quest/manifest.json': JSON.stringify({ 'a@0': { icon: 'quest/aaa.png' }, 'm@0': { icon: 'quest/mmm.png', frames: 4 } }),
    'nei-layouts/handlers/x.png': 'layout v1',
    'nei-layouts/handlers/gone.png': 'old layout',
  }, ['icons', 'nei-layouts']);
  writeFileSync(join(a, 'export.json.gz'), 'export v1');
  writeFileSync(join(a, 'gui-textures.tar.gz'), 'gui v1');
  // An items run: new item icons and moving strips, data with it.
  tarOf(root, 'items.icons.tar.gz', {
    'icons/stone-1.png': 'stone v2',
    'icons/quest/mmm.png': 'moving M v2',
    'icons/quest/nnn.png': 'moving N v2',
    'icons/quest/manifest.json': JSON.stringify({ 'm@0': { icon: 'quest/mmm.png', frames: 8 }, 'n@0': { icon: 'quest/nnn.png', frames: 2 } }),
  }, ['icons']);
  tarOf(root, 'data.nei-layouts.tar.gz', { 'nei-layouts/handlers/x.png': 'layout v2' }, ['nei-layouts']);
  writeFileSync(join(a, 'data.export.json.gz'), 'export v2');
  writeFileSync(join(a, 'data.gui-textures.tar.gz'), 'gui v2');
  // A quests run: the list strips only.
  tarOf(root, 'quests.icons.tar.gz', {
    'icons/quest/aaa.png': 'list A v3',
    'icons/quest/bbb.png': 'list B v3',
    'icons/quest/mmm.png': 'moving M v3',
    'icons/quest/manifest.json': JSON.stringify({ 'a@0': { icon: 'quest/aaa.png', lit: 1 }, 'b@0': { icon: 'quest/bbb.png' }, 'm@0': { icon: 'quest/mmm.png', frames: 3 } }),
  }, ['icons']);
  return a;
}

function lay(root: string, sel: NonNullable<ReturnType<typeof selectStages>>) {
  const assets = release(root);
  const out = join(root, 'out');
  const dl = join(root, 'dl');
  mkdirSync(dl, { recursive: true });
  const got: string[] = [];
  layOut('game-data', sel, out, dl, (name) => {
    if (!existsSync(join(assets, name))) return null;
    got.push(name);
    cpSync(join(assets, name), join(dl, name));
    return join(dl, name);
  });
  const read = (p: string) => (existsSync(join(out, p)) ? readFileSync(join(out, p), 'utf8') : null);
  return { read, got, manifest: () => JSON.parse(read('icons/quest/manifest.json')!) };
}

test('layout: all full is the full export as it was', () => {
  const root = mkdtempSync(join(tmpdir(), 'game-data-'));
  const { read, got, manifest } = lay(root, selectStages(full(0), DAILY, {})!);
  assert.deepEqual(got.sort(), ['export.json.gz', 'gui-textures.tar.gz', 'icons-full.tar.gz']);
  assert.equal(read('export.json.gz'), 'export v1');
  assert.equal(read('icons/stone-1.png'), 'stone v1');
  assert.equal(read('nei-layouts/handlers/gone.png'), 'old layout');
  assert.deepEqual(Object.keys(manifest()), ['a@0', 'm@0']);
  assert.equal(read('daily-tag.txt'), `${DAILY}\n`);
  assert.equal(JSON.parse(read('sources.json')!).stages.items.from, 'full');
  rmSync(root, { recursive: true });
});

test('layout: data, items and quests from three publishes', () => {
  const root = mkdtempSync(join(tmpdir(), 'game-data-'));
  const r = [...full(0), ...partial('data', 20), ...partial('items', 22), ...partial('quests', 40)];
  const m = marker(['data', 'items']);
  const sel = selectStages(r, DAILY, { data: m, items: m, quests: marker(['quests'], 'daily-2026-12-18+899') })!;
  const { read, manifest } = lay(root, sel);
  assert.equal(read('export.json.gz'), 'export v2');
  assert.equal(read('gui-textures.tar.gz'), 'gui v2');
  // NEI layouts are replaced as a whole, not merged.
  assert.equal(read('nei-layouts/handlers/x.png'), 'layout v2');
  assert.equal(read('nei-layouts/handlers/gone.png'), null);
  assert.equal(read('icons/stone-1.png'), 'stone v2');
  // Every stage is partial, so the full export isn't downloaded at all.
  assert.equal(read('icons/gear-1.png'), null);
  // m@0 is in both icon runs: the quests run is newer, so its strip and entry are used together.
  assert.equal(read('icons/quest/mmm.png'), 'moving M v3');
  assert.equal(read('icons/quest/aaa.png'), 'list A v3');
  assert.deepEqual(manifest(), {
    'a@0': { icon: 'quest/aaa.png', lit: 1 },
    'm@0': { icon: 'quest/mmm.png', frames: 3 },
    'b@0': { icon: 'quest/bbb.png' },
    'n@0': { icon: 'quest/nnn.png', frames: 2 },
  });
  const src = JSON.parse(read('sources.json')!);
  assert.equal(src.stages.quests.build, 'daily-2026-12-18+899');
  assert.equal(src.stages.data.from, 'partial');
  rmSync(root, { recursive: true });
});

test('layout: quests older than items, so items wins the key both have', () => {
  const root = mkdtempSync(join(tmpdir(), 'game-data-'));
  const r = [...full(0), ...partial('quests', 10), ...partial('items', 30)];
  const sel = selectStages(r, DAILY, { quests: marker(['quests']), items: marker(['data', 'items']) })!;
  const { read, manifest } = lay(root, sel);
  assert.equal(read('export.json.gz'), 'export v1');
  assert.equal(read('nei-layouts/handlers/gone.png'), 'old layout');
  assert.equal(read('icons/quest/mmm.png'), 'moving M v2');
  assert.equal(manifest()['m@0'].frames, 8);
  assert.equal(manifest()['a@0'].lit, 1);
  rmSync(root, { recursive: true });
});

test('layout: data only, icons all from the full export', () => {
  const root = mkdtempSync(join(tmpdir(), 'game-data-'));
  const sel = selectStages([...full(0), ...partial('data', 30)], DAILY, { data: marker(['data']) })!;
  const { read, got, manifest } = lay(root, sel);
  assert.deepEqual(got.sort(), ['data.export.json.gz', 'data.gui-textures.tar.gz', 'data.nei-layouts.tar.gz', 'icons-full.tar.gz']);
  assert.equal(read('export.json.gz'), 'export v2');
  assert.equal(read('nei-layouts/handlers/gone.png'), null);
  assert.equal(read('icons/stone-1.png'), 'stone v1');
  assert.deepEqual(Object.keys(manifest()), ['a@0', 'm@0']);
  rmSync(root, { recursive: true });
});
