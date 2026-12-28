import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { selectStages, selectWithDev, publishName, draftProblem, compareBuilds, buildProblem, langDue, LANG_DAYS, layOut, mergeManifests, describe, inputsKey, STAGE_ASSETS, type Asset, type Selection, type Marker, type Published } from './game-data.ts';

const DAILY = 'daily-2026-12-18+897';
let nextId = 100;
const at = (min: number) => new Date(Date.UTC(2026, 11, 18, 12, min)).toISOString().replace('.000Z', 'Z');
const asset = (name: string, min: number, id = nextId++): Asset => ({ name, id, updated_at: at(min), digest: `sha256:${name}` });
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
  files: Object.fromEntries(Object.values(STAGE_ASSETS).flat().map((n) => [n, `sha256:${n}`])),
});
const fromOf = (sel: ReturnType<typeof selectStages>) =>
  Object.fromEntries(Object.entries(sel.stages).map(([k, v]) => [k, `${v.from} ${v.build}`]));
const id = (assets: Asset[], name: string) => assets.find((a) => a.name === name)!.id;

test('an old release (no stages.json) is a full export, keyed as before', () => {
  const r = full(0);
  const sel = selectStages(r, DAILY, {});
  assert.deepEqual(fromOf(sel), { data: `full ${DAILY}`, items: `full ${DAILY}`, quests: `full ${DAILY}` });
  assert.equal(sel.mixed, false);
  assert.equal(sel.tag, DAILY);
  // The build used `[export, icons ids] | sort | map(tostring) | join("-")`.
  assert.equal(sel.key, [id(r, 'export.json.gz'), id(r, 'icons-full.tar.gz')].sort((a, b) => a - b).join('-'));
  assert.deepEqual(sel.notes, []);
});

test('the key sorts ids as numbers, like the jq it replaces', () => {
  const r = [asset('export.json.gz', 0, 10), asset('icons-full.tar.gz', 0, 9), asset('daily-tag.txt', 0, 8)];
  assert.equal(selectStages(r, DAILY, {}).key, '9-10');
});

test('a full export with its stages.json is still read as full', () => {
  const r = full(0, true);
  const sel = selectStages(r, DAILY, {});
  assert.equal(sel.mixed, false);
  assert.equal(sel.key, selectStages(r.filter((a) => a.name !== 'stages.json'), DAILY, {}).key);
});

test('a data-only publish newer than the full export replaces only data', () => {
  const r = [...full(0), ...partial('data', 30)];
  const sel = selectStages(r, DAILY, { data: marker(['data']) });
  assert.deepEqual(fromOf(sel), { data: `partial ${DAILY}`, items: `full ${DAILY}`, quests: `full ${DAILY}` });
  assert.equal(sel.mixed, true);
  assert.equal(sel.stages.data.published, at(31));
  // Rebuilds once a partial is in, and again when it's replaced.
  assert.notEqual(sel.key, selectStages(full(0), DAILY, {}).key);
  for (const n of ['data.export.json.gz', 'data.nei-layouts.tar.gz', 'export.json.gz', 'icons-full.tar.gz']) {
    assert.ok(sel.key.split('-').includes(String(id(r, n))), n);
  }
  assert.deepEqual(describe('game-data', sel).data, { release: 'game-data', from: 'partial', build: DAILY, published: at(31) });
});

test('a quests-only publish newer than the full export replaces only quests', () => {
  const r = [...full(0), ...partial('quests', 30)];
  const sel = selectStages(r, DAILY, { quests: marker(['quests']) });
  assert.deepEqual(fromOf(sel), { data: `full ${DAILY}`, items: `full ${DAILY}`, quests: `partial ${DAILY}` });
  assert.equal(sel.tag, DAILY);
});

test('an items run publishes data and items; both are used', () => {
  const r = [...full(0), ...partial('data', 30), ...partial('items', 32)];
  const m = marker(['data', 'items']);
  const sel = selectStages(r, DAILY, { data: m, items: m });
  assert.deepEqual(fromOf(sel), { data: `partial ${DAILY}`, items: `partial ${DAILY}`, quests: `full ${DAILY}` });
});

test('a full export published after a partial one wins', () => {
  const r = [...partial('data', 0), ...partial('quests', 5), ...full(30, true)];
  const sel = selectStages(r, DAILY, { data: marker(['data']), quests: marker(['quests']) });
  assert.equal(sel.mixed, false);
  assert.deepEqual(sel.notes, []);
});

test('a partial publish in progress or stopped is skipped', () => {
  // data.export.json.gz re-uploaded after the old data.stages.json: a new publish under way.
  const r = [...full(0), ...partial('data', 30)];
  Object.assign(r.find((a) => a.name === 'data.export.json.gz')!, { updated_at: at(40), digest: 'sha256:other' });
  const sel = selectStages(r, DAILY, { data: marker(['data']) });
  assert.equal(sel.stages.data.from, 'full');
  assert.match(sel.notes.join(), /incomplete/);

  const missing = [...full(0), ...partial('data', 30)].filter((a) => a.name !== 'data.nei-layouts.tar.gz');
  const sel2 = selectStages(missing, DAILY, { data: marker(['data']) });
  assert.equal(sel2.stages.data.from, 'full');
  assert.match(sel2.notes.join(), /lacks data\.nei-layouts\.tar\.gz/);

  // No digest to check against: not trusted either.
  const bare = { ...marker(['data']), files: undefined };
  assert.equal(selectStages([...full(0), ...partial('data', 30)], DAILY, { data: bare }).stages.data.from, 'full');

  // Files up, stages.json not yet: nothing says the stage is there.
  const noMarker = [...full(0), ...partial('data', 30)].filter((a) => a.name !== 'data.stages.json');
  assert.equal(selectStages(noMarker, DAILY, {}).mixed, false);
});

test('a stages.json that is unreadable or lists other stages is skipped', () => {
  const r = [...full(0), ...partial('quests', 30)];
  assert.equal(selectStages(r, DAILY, { quests: null }).stages.quests.from, 'full');
  assert.equal(selectStages(r, DAILY, { quests: marker(['data']) }).stages.quests.from, 'full');
});

test('daily builds: a partial from an older build is skipped, a newer one is used and flagged', () => {
  const r = [...full(0), ...partial('data', 30)];
  const older = selectStages(r, DAILY, { data: marker(['data'], 'daily-2026-12-17+890') });
  assert.equal(older.stages.data.from, 'full');
  assert.match(older.notes.join(), /is older than/);

  const newer = selectStages(r, DAILY, { data: marker(['data'], 'daily-2026-12-19+901') });
  assert.equal(newer.stages.data.from, 'partial');
  assert.equal(newer.tag, 'daily-2026-12-19+901');
  assert.match(newer.notes.join(), /different builds/);

  const sameDayLater = selectStages(r, DAILY, { data: marker(['data'], 'daily-2026-12-18+898') });
  assert.equal(sameDayLater.stages.data.from, 'partial');

  const unknown = selectStages(r, DAILY, { data: marker(['data'], 'nightly-7') });
  assert.equal(unknown.stages.data.from, 'full');
});

test('saved versions: game-data-<version> works the same, the build is the version', () => {
  const r = [...full(0), ...partial('quests', 30)];
  const sel = selectStages(r, '2.9.3', { quests: marker(['quests'], '2.9.3', '2.9.3') });
  assert.deepEqual(fromOf(sel), { data: 'full 2.9.3', items: 'full 2.9.3', quests: 'partial 2.9.3' });
  const other = selectStages(r, '2.9.3', { quests: marker(['quests'], '2.9.2', '2.9.2') });
  assert.equal(other.stages.quests.from, 'full');
});

test('a partial publish with files of two runs is skipped, even under a later marker', () => {
  const r = [...full(0), ...partial('data', 30)];
  r.find((a) => a.name === 'data.nei-layouts.tar.gz')!.digest = 'sha256:the other run';
  const sel = selectStages(r, DAILY, { data: marker(['data']) });
  assert.equal(sel.stages.data.from, 'full');
  assert.match(sel.notes.join(), /don't match data\.stages\.json/);
});

test('a full export that is not all there throws, with or without a partial beside it', () => {
  for (const gone of ['export.json.gz', 'icons-full.tar.gz']) {
    const r = full(30).filter((a) => a.name !== gone);
    assert.throws(() => selectStages(r, DAILY, {}), new RegExp(`lacks ${gone}`));
    assert.throws(() => selectStages([...r, ...partial('data', 0)], DAILY, { data: marker(['data']) }), /lacks/);
  }
  assert.throws(() => selectStages([], '', {}), /lacks export\.json\.gz, icons-full\.tar\.gz/);
});

test('a stage the full export never holds outlives newer full exports', () => {
  const table = { ...STAGE_ASSETS, books: ['books.tar.gz'] };
  const books = [asset('books.tar.gz', 0), asset('books.stages.json', 1)];
  const m = (build: string) => ({ books: { stages: ['books'], build, files: { 'books.tar.gz': 'sha256:books.tar.gz' } } });
  const r = [...books, ...full(30)];
  const sel = selectStages(r, DAILY, m('daily-2026-12-10+850'), table);
  assert.equal(sel.stages.books.from, 'partial');
  assert.equal(sel.stages.data.from, 'full');
  assert.equal(sel.recipesKey, selectStages(r, DAILY, {}).key);
  // Still the same version for a saved one, and absent rather than "full" without a publish.
  assert.equal(selectStages(r, '2.9.3', m('2.9.2'), table).stages.books, undefined);
  assert.equal(selectStages(full(30), DAILY, {}, table).stages.books, undefined);
});

test('the recipe key changes with data and items, not with quests', () => {
  const base = full(0);
  const before = selectStages(base, DAILY, {});
  assert.equal(before.recipesKey, before.key);
  const quests = selectStages([...base, ...partial('quests', 30)], DAILY, { quests: marker(['quests']) });
  assert.equal(quests.recipesKey, before.key);
  assert.notEqual(quests.key, before.key);
  for (const stage of ['data', 'items'] as const) {
    const sel = selectStages([...base, ...partial(stage, 30)], DAILY, { [stage]: marker([stage]) });
    assert.notEqual(sel.recipesKey, before.key, stage);
  }
});

test('a saved version\'s key changes with every asset it is built from', () => {
  const keyOf = (assets: Asset[], markers = {}) => inputsKey('game-data-2.9.3', selectStages(assets, '2.9.3', markers));
  const swap = (assets: Asset[], name: string) => assets.map((a) => (a.name === name ? { ...a, id: nextId++ } : a));
  const r = full(0, true);
  for (const n of ['export.json.gz', 'icons-full.tar.gz', 'gui-textures.tar.gz']) assert.notEqual(keyOf(swap(r, n)), keyOf(r), n);
  for (const n of ['daily-tag.txt', 'stages.json']) assert.equal(keyOf(swap(r, n)), keyOf(r), n);
  assert.notEqual(keyOf(r.filter((a) => a.name !== 'gui-textures.tar.gz')), keyOf(r));
  // With partials, the record of where the stages came from is in items.json, the markers' dates included.
  const mixed = [...r, ...partial('data', 30)];
  const m = { data: marker(['data'], '2.9.3', '2.9.3') };
  for (const n of [...STAGE_ASSETS.data, 'data.stages.json', 'export.json.gz']) assert.notEqual(keyOf(swap(mixed, n), m), keyOf(mixed, m), n);
  assert.equal(keyOf(swap(mixed, 'gui-textures.tar.gz'), m), keyOf(mixed, m));
  assert.notEqual(keyOf(mixed.map((a) => (a.name === 'data.stages.json' ? { ...a, updated_at: at(45) } : a)), m), keyOf(mixed, m));
  // dev and production share it while they use the same assets.
  const prod: Published = { release: 'game-data-2.9.3', assets: r, fullTag: '', markers: {} };
  assert.equal(inputsKey('game-data-2.9.3', selectWithDev(prod, null)!), keyOf(r));
});

test('compareBuilds orders daily tags by date, then build number', () => {
  assert.equal(compareBuilds(DAILY, DAILY), 0);
  assert.equal(compareBuilds('daily-2026-12-19+1', DAILY), 1);
  assert.equal(compareBuilds('daily-2026-12-18+90', DAILY), -1);
  assert.equal(compareBuilds('2.9.3', '2.9.2'), null);
  assert.equal(compareBuilds('', ''), null);
});

test('quest manifests: the newer run wins for a key both have', () => {
  assert.deepEqual(mergeManifests({ a: 1, b: 1 }, { b: 2, c: 2 }), { a: 1, b: 2, c: 2 });
});

// ---------------------------------------------------------------- the dev releases

const NEWER = 'daily-2026-12-19+901';
const prodOf = (assets: Asset[], fullTag = DAILY, markers = {}): Published => ({ release: 'game-data', assets, fullTag, markers });
const devOf = (assets: Asset[], markers = {}, fullTag = ''): Published => ({ release: 'dev-game-data', assets, fullTag, markers });
/** A saved version's. */
const savedOf = (p: Published): Published => ({ ...p, release: 'dev-game-data-2.9.3' });
const where = (sel: ReturnType<typeof selectWithDev>) =>
  Object.fromEntries(Object.entries(sel!.stages).map(([k, v]) => [k, `${v.release ?? 'prod'} ${v.from}`]));

test('releases are named by branch', () => {
  assert.equal(publishName('game-data', true), 'game-data');
  assert.equal(publishName('game-data-2.9.3', true), 'game-data-2.9.3');
  assert.equal(publishName('game-data', false), 'dev-game-data');
  assert.equal(publishName('game-data-2.9.3', false), 'dev-game-data-2.9.3');
});

test('dev: without a dev release, or with an older one, the selection and cache key are production\'s', () => {
  const r = full(30);
  const prod = selectStages(r, DAILY, {});
  assert.deepEqual(selectWithDev(prodOf(r), null), prod);
  const older = selectWithDev(prodOf(r), savedOf(devOf([...full(0), ...partial('data', 10)], { data: marker(['data']) }, DAILY)))!;
  assert.deepEqual([older.key, older.recipesKey, older.mixed], [prod.key, prod.recipesKey, false]);
  assert.equal(selectWithDev(null, null), null);
});

test('dev: a newer stage alone in the dev release is used, the rest stays production\'s', () => {
  const sel = selectWithDev(prodOf(full(0)), devOf(partial('data', 30), { data: marker(['data']) }))!;
  assert.deepEqual(where(sel), { data: 'dev-game-data partial', items: 'prod full', quests: 'prod full' });
  assert.equal(describe('game-data', sel).data.release, 'dev-game-data');
  assert.equal(describe('game-data', sel).items.release, 'game-data');
  // From an older build than production's it isn't, and neither is one that isn't complete.
  const old = selectWithDev(prodOf(full(0)), savedOf(devOf(partial('data', 30), { data: marker(['data'], 'daily-2026-12-17+890') })))!;
  assert.equal(where(old).data, 'prod full');
  assert.match(old.notes.join(), /older than/);
  const { files: _files, ...bare } = marker(['data']);
  assert.equal(where(selectWithDev(prodOf(full(0)), devOf(partial('data', 30), { data: bare }))).data, 'prod full');
});

test('dev: no stage stays dev\'s when production\'s is newer', () => {
  const assets = [...partial('data', 0), ...partial('items', 5), ...partial('quests', 5)];
  const old = 'daily-2026-12-17+890';
  const m = { data: marker(['data'], old), items: marker(['items'], old), quests: marker(['quests'], old) };
  const prod = prodOf(full(60));
  const all = { data: 'prod full', items: 'prod full', quests: 'prod full' };
  const sel = selectWithDev(prod, devOf(assets, m))!;
  assert.deepEqual(where(sel), all);
  assert.equal(sel.mixed, false);
  assert.deepEqual(where(selectWithDev(prod, devOf(assets, { data: marker(['data']), items: marker(['items']), quests: marker(['quests']) }))), all);
});

test('dev: the newest of both releases\' full and partial publishes wins, stage by stage', () => {
  const prod = prodOf([...full(0), ...partial('quests', 60)], DAILY, { quests: marker(['quests'], NEWER) });
  const sel = selectWithDev(prod, devOf([...full(30), ...partial('items', 40)], { items: marker(['items'], NEWER) }, NEWER))!;
  assert.deepEqual(where(sel), { data: 'dev-game-data full', items: 'dev-game-data partial', quests: 'prod partial' });
  // A dev full export counts as dev data even where every stage is full.
  assert.equal(selectWithDev(prodOf(full(0)), devOf(full(30), {}, DAILY))!.mixed, true);
});

test('dev: a stage production lacks comes from dev however old, and a version only dev has works', () => {
  const table = { ...STAGE_ASSETS, books: ['books.tar.gz'] };
  const books = [asset('books.tar.gz', 0), asset('books.stages.json', 1)];
  const m = { books: { stages: ['books'], build: 'daily-2026-12-10+850', files: { 'books.tar.gz': 'sha256:books.tar.gz' } } };
  assert.equal(where(selectWithDev(prodOf(full(30)), devOf(books, m), table)).books, 'dev-game-data partial');
  assert.equal(selectStages(full(30), DAILY, {}, table).stages.books, undefined);
  const only = selectWithDev(null, devOf(full(0), {}, '2.9.4'))!;
  assert.deepEqual([only.tag, where(only).data], ['2.9.4', 'dev-game-data full']);
  assert.equal(selectWithDev(null, devOf(partial('data', 0), { data: marker(['data']) })), null);
});

test('a draft blocks only beside a published release of the same name', () => {
  const r = (id: number, tag_name: string, draft: boolean) => ({ id, tag_name, draft });
  assert.equal(draftProblem('game-data', [r(1, 'game-data', false), r(2, 'game-data-2.9.3', true)]), null);
  assert.equal(draftProblem('game-data', [r(1, 'game-data', false), r(2, 'game-data', true)])?.blocks, true);
  assert.equal(draftProblem('game-data', [r(2, 'game-data', true)])?.blocks, false);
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

function lay(root: string, sel: ReturnType<typeof selectStages>) {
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
  const { read, got, manifest } = lay(root, selectStages(full(0), DAILY, {}));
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
  const sel = selectStages(r, DAILY, { data: m, items: m, quests: marker(['quests'], 'daily-2026-12-18+899') });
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
  const sel = selectStages(r, DAILY, { quests: marker(['quests']), items: marker(['data', 'items']) });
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
  const sel = selectStages([...full(0), ...partial('data', 30)], DAILY, { data: marker(['data']) });
  const { read, got, manifest } = lay(root, sel);
  assert.deepEqual(got.sort(), ['data.export.json.gz', 'data.gui-textures.tar.gz', 'data.nei-layouts.tar.gz', 'icons-full.tar.gz']);
  assert.equal(read('export.json.gz'), 'export v2');
  assert.equal(read('nei-layouts/handlers/gone.png'), null);
  assert.equal(read('icons/stone-1.png'), 'stone v1');
  assert.deepEqual(Object.keys(manifest()), ['a@0', 'm@0']);
  rmSync(root, { recursive: true });
});

test('layout: items and quests both partial leave no entries of the full export', () => {
  const root = mkdtempSync(join(tmpdir(), 'game-data-'));
  const r = [...full(0), ...partial('items', 10), ...partial('quests', 30)];
  const sel = selectStages(r, DAILY, { items: marker(['data', 'items']), quests: marker(['quests']) });
  const assets = release(root);
  tarOf(root, 'icons-full.tar.gz', {
    'icons/quest/old.png': 'stopped moving',
    'icons/quest/manifest.json': JSON.stringify({ 'old@0': { icon: 'quest/old.png', frames: 4 } }),
  }, ['icons']);
  const dl = join(root, 'dl');
  mkdirSync(dl);
  layOut('game-data', sel, join(root, 'out'), dl, (name) => {
    cpSync(join(assets, name), join(dl, name));
    return join(dl, name);
  });
  const manifest = JSON.parse(readFileSync(join(root, 'out/icons/quest/manifest.json'), 'utf8'));
  assert.deepEqual(Object.keys(manifest).sort(), ['a@0', 'b@0', 'm@0', 'n@0']);
  rmSync(root, { recursive: true });
});

test('layout: the guide comes from its own publish, older than the full export, and replaces an old one', () => {
  const root = mkdtempSync(join(tmpdir(), 'game-data-'));
  const r = [asset('books.guide.tar.gz', -30), asset('books.stages.json', -29), ...full(0)];
  const sel = selectStages(r, DAILY, { books: marker(['books']) });
  assert.equal(fromOf(sel).books, `partial ${DAILY}`);
  assert.equal(fromOf(sel).data, `full ${DAILY}`);
  const assets = release(root);
  tarOf(root, 'books.guide.tar.gz', { 'books/guide/guide.json': 'guide v1', 'books/guide/pages/a.json': 'page a' }, ['books']);
  const out = join(root, 'out');
  mkdirSync(join(out, 'books', 'guide'), { recursive: true });
  writeFileSync(join(out, 'books', 'guide', 'stale.json'), 'old');
  const dl = join(root, 'dl');
  mkdirSync(dl);
  const got: string[] = [];
  layOut('game-data', sel, out, dl, (name) => {
    got.push(name);
    cpSync(join(assets, name), join(dl, name));
    return join(dl, name);
  });
  assert.ok(got.includes('books.guide.tar.gz'));
  assert.equal(readFileSync(join(out, 'books/guide/guide.json'), 'utf8'), 'guide v1');
  assert.equal(existsSync(join(out, 'books/guide/stale.json')), false);
  assert.equal(readFileSync(join(out, 'export.json.gz'), 'utf8'), 'export v1');
  assert.equal(JSON.parse(readFileSync(join(out, 'sources.json'), 'utf8')).stages.books.from, 'partial');
  rmSync(root, { recursive: true });
});

test('layout: without a guide publish nothing is laid out for books and the key is the old one', () => {
  const sel = selectStages(full(0), DAILY, {});
  assert.equal(sel.stages.books, undefined);
  assert.equal(sel.mixed, false);
});

const guide = (min: number) => [asset('books.guide.tar.gz', min), asset('books.stages.json', min + 1)];
const thaum = (min: number) => [asset('books.thaum.tar.gz', min), asset('books.thaum.stages.json', min + 1)];

test('either book can be missing, broken or of another build without the other noticing', () => {
  const m = { books: marker(['books']), 'books.thaum': marker(['books'], 'daily-2026-12-19+901') };
  const base = selectStages(full(0), DAILY, {});
  const g = guide(10), t = thaum(20), f = full(0);
  const only = selectStages([...f, ...g], DAILY, { books: m.books });
  assert.equal(only.stages['books.thaum'], undefined);
  const without = selectStages([...f, ...t], DAILY, { 'books.thaum': m['books.thaum'] });
  assert.equal(without.stages.books, undefined);
  assert.equal(without.stages['books.thaum'].build, 'daily-2026-12-19+901');
  const both = selectStages([...f, ...g, ...t], DAILY, m);
  assert.deepEqual(both.stages.books, only.stages.books);
  assert.equal(both.recipesKey, selectStages(f, DAILY, {}).recipesKey);
  assert.equal(both.key, [...f.filter((a) => /export|icons/.test(a.name)), g[0], t[0]].map((a) => a.id).sort((a, b) => a - b).join('-'));
  assert.deepEqual(Object.keys(base.stages), ['data', 'items', 'quests']);
  // An upload that stopped halfway takes only its own book out.
  const half = selectStages([...f, ...g, { ...t[0], digest: 'sha256:other' }, t[1]], DAILY, m);
  assert.deepEqual([half.stages.books?.from, half.stages['books.thaum']], ['partial', undefined]);
  assert.equal(half.key, only.key);
  // On dev, each from whichever release has it.
  const dev = selectWithDev(prodOf([...f, ...g], DAILY, { books: m.books }), devOf(t, { 'books.thaum': m['books.thaum'] }))!;
  assert.deepEqual([where(dev).books, where(dev)['books.thaum']], ['prod partial', 'dev-game-data partial']);
});

const lexica = (min: number) => [asset('books.lexica.tar.gz', min), asset('books.lexica.stages.json', min + 1)];

test('the Lexica Botania comes and goes without the other two books noticing', () => {
  const m = { books: marker(['books']), 'books.thaum': marker(['books']), 'books.lexica': marker(['books'], 'daily-2026-12-19+901') };
  const f = full(0), g = guide(10), t = thaum(20), l = lexica(30);
  const two = selectStages([...f, ...g, ...t], DAILY, m), three = selectStages([...f, ...g, ...t, ...l], DAILY, m);
  assert.equal(two.stages['books.lexica'], undefined);
  assert.equal(three.stages['books.lexica'].build, 'daily-2026-12-19+901');
  for (const st of ['books', 'books.thaum']) assert.deepEqual(three.stages[st], two.stages[st]);
  assert.notEqual(three.key, two.key);
  assert.equal(three.recipesKey, two.recipesKey);
  const half = selectStages([...f, ...g, ...t, { ...l[0], digest: 'sha256:other' }, l[1]], DAILY, m);
  assert.deepEqual([half.stages['books.lexica'], half.key], [undefined, two.key]);
  const alone = selectStages([...f, ...l], DAILY, { 'books.lexica': m['books.lexica'] });
  assert.deepEqual(Object.keys(alone.stages), ['data', 'items', 'quests', 'books.lexica']);
  const dev = selectWithDev(prodOf([...f, ...g], DAILY, { books: m.books }), devOf(l, { 'books.lexica': m['books.lexica'] }))!;
  assert.deepEqual([where(dev).books, where(dev)['books.lexica']], ['prod partial', 'dev-game-data partial']);
});

const draconic = (min: number) => [asset('books.draconic.tar.gz', min), asset('books.draconic.stages.json', min + 1)];

test('the Draconic Evolution tablet is laid out beside the other books, from its own publish', () => {
  const m = { books: marker(['books']), 'books.draconic': marker(['books'], 'daily-2026-12-19+901') };
  const alone = selectStages([...full(0), ...draconic(30)], DAILY, { 'books.draconic': m['books.draconic'] });
  assert.deepEqual(Object.keys(alone.stages), ['data', 'items', 'quests', 'books.draconic']);
  assert.equal(selectStages([...full(0), ...draconic(30)], DAILY, { 'books.draconic': marker(['data']) }).stages['books.draconic'], undefined);
  const root = mkdtempSync(join(tmpdir(), 'game-data-'));
  try {
    const assets = release(root);
    tarOf(root, 'books.guide.tar.gz', { 'books/guide/guide.json': 'guide' }, ['books']);
    tarOf(root, 'books.draconic.tar.gz', { 'books/draconic/draconic.json': 'tablet' }, ['books']);
    const out = join(root, 'out'), dl = join(root, 'dl');
    mkdirSync(dl);
    const sel = selectStages([...full(0), ...guide(10), ...draconic(20)], DAILY, m);
    layOut('game-data', sel, out, dl, (name) => {
      cpSync(join(assets, name), join(dl, name));
      return join(dl, name);
    });
    assert.deepEqual([existsSync(join(out, 'books/guide/guide.json')), readFileSync(join(out, 'books/draconic/draconic.json'), 'utf8')], [true, 'tablet']);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test('layout: any mix of the three books', () => {
  for (let mix = 1; mix < 8; mix++) {
    const [withGuide, withThaum, withLexica] = [1, 2, 4].map((bit) => !!(mix & bit));
    const root = mkdtempSync(join(tmpdir(), 'game-data-'));
    const assets = release(root);
    tarOf(root, 'books.guide.tar.gz', { 'books/guide/guide.json': 'guide' }, ['books']);
    tarOf(root, 'books.thaum.tar.gz', { 'books/thaum/thaum.json': 'thaum' }, ['books']);
    tarOf(root, 'books.lexica.tar.gz', { 'books/lexica/lexica.json': 'lexica' }, ['books']);
    const out = join(root, 'out'), dl = join(root, 'dl');
    for (const b of ['guide', 'thaum', 'lexica']) {
      mkdirSync(join(out, 'books', b), { recursive: true });
      writeFileSync(join(out, 'books', b, 'stale.json'), 'old');
    }
    mkdirSync(dl);
    const books = [...(withGuide ? guide(10) : []), ...(withThaum ? thaum(10) : []), ...(withLexica ? lexica(10) : [])];
    const sel = selectStages([...full(0), ...books], DAILY, { books: marker(['books']), 'books.thaum': marker(['books']), 'books.lexica': marker(['books']) });
    layOut('game-data', sel, out, dl, (name) => {
      cpSync(join(assets, name), join(dl, name));
      return join(dl, name);
    });
    assert.equal(existsSync(join(out, 'books/guide/guide.json')), withGuide);
    assert.equal(existsSync(join(out, 'books/thaum/thaum.json')), withThaum);
    assert.equal(existsSync(join(out, 'books/lexica/lexica.json')), withLexica);
    for (const b of ['guide', 'thaum', 'lexica']) assert.equal(existsSync(join(out, 'books', b, 'stale.json')), false);
    rmSync(root, { recursive: true });
  }
});

const structures = (min: number) => [asset('structures.tar.gz', min), asset('structures.stages.json', min + 1)];

test('structures come from their own publish, and a release without them is as before', () => {
  const m = { books: marker(['books']), structures: marker(['structures'], 'daily-2026-12-19+901') };
  const f = full(0), g = guide(10), st = structures(20);
  const without = selectStages([...f, ...g], DAILY, m), withIt = selectStages([...f, ...g, ...st], DAILY, m);
  assert.equal(without.stages.structures, undefined);
  assert.deepEqual(Object.keys(without.stages), ['data', 'items', 'quests', 'books']);
  assert.equal(withIt.stages.structures.build, 'daily-2026-12-19+901');
  assert.deepEqual(withIt.stages.books, without.stages.books);
  assert.equal(withIt.recipesKey, without.recipesKey);
  assert.notEqual(withIt.key, without.key);
  // An older build than the full export is fine (not in the full export); a stopped upload or another stage's marker isn't.
  assert.ok(selectStages([...f, ...st], DAILY, { structures: marker(['structures'], 'daily-2026-12-01+800') }).stages.structures);
  assert.equal(selectStages([...f, { ...st[0], digest: 'sha256:other' }, st[1]], DAILY, m).stages.structures, undefined);
  assert.equal(selectStages([...f, ...st], DAILY, { structures: marker(['books']) }).stages.structures, undefined);
  const dev = selectWithDev(prodOf([...f, ...g], DAILY, { books: m.books }), devOf(st, { structures: m.structures }))!;
  assert.deepEqual([where(dev).books, where(dev).structures], ['prod partial', 'dev-game-data partial']);
});

test('layout: structures replace an old folder, and are left alone without a publish', () => {
  for (const withStructures of [true, false]) {
    const root = mkdtempSync(join(tmpdir(), 'game-data-'));
    const assets = release(root);
    tarOf(root, 'structures.tar.gz', { 'structures/index.json': 'index', 'structures/s/0123456789abcdef.json': 'shape' }, ['structures']);
    const out = join(root, 'out'), dl = join(root, 'dl');
    mkdirSync(join(out, 'structures', 's'), { recursive: true });
    writeFileSync(join(out, 'structures', 's', 'stale.json'), 'old');
    mkdirSync(dl);
    const sel = selectStages([...full(0), ...(withStructures ? structures(10) : [])], DAILY, { structures: marker(['structures']) });
    const got: string[] = [];
    layOut('game-data', sel, out, dl, (name) => {
      got.push(name);
      cpSync(join(assets, name), join(dl, name));
      return join(dl, name);
    });
    assert.equal(got.includes('structures.tar.gz'), withStructures);
    assert.equal(existsSync(join(out, 'structures/index.json')), withStructures);
    assert.equal(existsSync(join(out, 'structures/s/0123456789abcdef.json')), withStructures);
    assert.equal(existsSync(join(out, 'structures/s/stale.json')), !withStructures);
    rmSync(root, { recursive: true });
  }
});

const langMarker = (files: string[], build = DAILY): Marker => ({ stages: ['lang'], build, kind: 'daily', packVersion: null, files: Object.fromEntries(files.map((n) => [n, `sha256:${n}`])) });

test('lang: only the files its marker lists, a language whose files don\'t match is left out, none is as before', () => {
  const f = full(0);
  const zh = [asset('lang.zh_CN.json.gz', 10), asset('lang.zh_CN.books.tar.gz', 10)];
  const ru = [asset('lang.ru_RU.json.gz', 10), asset('lang.ru_RU.books.tar.gz', 10)];
  // ja_JP failed in this run: its file is an older one, not in the marker.
  const old = asset('lang.ja_JP.json.gz', -100);
  const m = asset('lang.stages.json', 11);
  const names = [...zh, ...ru].map((a) => a.name);
  const sel = selectStages([...f, ...zh, ...ru, old, m], DAILY, { lang: langMarker(names) });
  assert.deepEqual(sel.stages.lang.assets.map((a) => a.name), [...names.sort(), 'lang.stages.json']);
  assert.deepEqual(sel.notes, []);
  assert.equal(sel.recipesKey, selectStages(f, DAILY, {}).recipesKey);
  const half = selectStages([...f, ...zh, { ...ru[1], digest: 'sha256:other' }, ru[0], m], DAILY, { lang: langMarker(names) });
  assert.deepEqual(half.stages.lang.assets.map((a) => a.name), ['lang.zh_CN.books.tar.gz', 'lang.zh_CN.json.gz', 'lang.stages.json']);
  assert.match(half.notes.join('\n'), /ru_RU's files don't match/);
  const none = selectStages([...f, m], DAILY, { lang: langMarker(['lang.zh_CN.json.gz']) });
  assert.equal(none.stages.lang, undefined);
  assert.equal(none.key, selectStages(f, DAILY, {}).key);
  assert.equal(selectStages(f, DAILY, {}).stages.lang, undefined);
  assert.equal(selectStages([...f, ...zh, m], DAILY, { lang: langMarker(['lang.zh_CN.json.gz'], 'nightly') }).stages.lang, undefined);
  const dev = selectWithDev(prodOf(f), devOf([...zh, m], { lang: langMarker(zh.map((a) => a.name)) }))!;
  assert.equal(where(dev).lang, 'dev-game-data partial');
});

test('layout: lang files go to lang/, each language\'s books into lang/<locale>/', () => {
  const root = mkdtempSync(join(tmpdir(), 'game-data-'));
  const assets = release(root);
  tarOf(root, 'lang.zh_CN.books.tar.gz', { 'guide/guide.json': 'zh guide', 'guide/pages/a.json': 'zh page' }, ['guide']);
  writeFileSync(join(assets, 'lang.zh_CN.json.gz'), 'zh names');
  writeFileSync(join(assets, 'lang.stages.json'), '{"stages":["lang"]}');
  const out = join(root, 'out'), dl = join(root, 'dl');
  mkdirSync(join(out, 'lang'), { recursive: true });
  writeFileSync(join(out, 'lang', 'lang.ja_JP.json.gz'), 'stale');
  mkdirSync(dl);
  const r = [...full(0), asset('lang.zh_CN.json.gz', 10), asset('lang.zh_CN.books.tar.gz', 10), asset('lang.stages.json', 11)];
  const sel = selectStages(r, DAILY, { lang: langMarker(['lang.zh_CN.json.gz', 'lang.zh_CN.books.tar.gz']) });
  layOut('game-data', sel, out, dl, (name) => {
    cpSync(join(assets, name), join(dl, name));
    return join(dl, name);
  });
  const read = (p: string) => readFileSync(join(out, p), 'utf8');
  assert.equal(read('lang/lang.zh_CN.json.gz'), 'zh names');
  assert.equal(read('lang/zh_CN/guide/guide.json'), 'zh guide');
  assert.equal(read('lang/zh_CN/guide/pages/a.json'), 'zh page');
  assert.equal(read('lang/lang.stages.json'), '{"stages":["lang"]}');
  assert.equal(existsSync(join(out, 'lang', 'lang.ja_JP.json.gz')), false);
  rmSync(root, { recursive: true });
});

// ---------------------------------------------------------------- the script, against a stand-in for gh

/** Runs game-data.ts on master with gh reading `states` (one release per read, the last one repeated; null = 404) and no waiting. */
function script(states: (Record<string, string> | null | 'down')[], args: string[]) {
  const root = mkdtempSync(join(tmpdir(), 'game-data-'));
  const bin = join(root, 'bin');
  mkdirSync(bin);
  const bodies: Record<number, string> = {};
  let n = 1;
  const releases = states.map((files, i) => files && files !== 'down' && {
    assets: Object.entries(files).map(([name, body]) => {
      bodies[n] = body;
      return { name, id: n++, state: body === 'failed' ? 'starter' : 'uploaded', updated_at: at(i), digest: 'sha256:' + createHash('sha256').update(body).digest('hex') };
    }),
  });
  writeFileSync(join(root, 'data.json'), JSON.stringify({ states: states.map((s, i) => (typeof s === 'string' ? s : releases[i])), bodies }));
  writeFileSync(join(bin, 'gh'), `#!${process.execPath}
const fs = require('fs');
const { states, bodies } = JSON.parse(fs.readFileSync(${JSON.stringify(join(root, 'data.json'))}, 'utf8'));
const url = process.argv.at(-1);
const asset = /assets\\/(\\d+)$/.exec(url);
if (asset) { process.stdout.write(bodies[asset[1]]); process.exit(0); }
const log = ${JSON.stringify(join(root, 'reads'))};
const read = fs.existsSync(log) ? fs.readFileSync(log).length : 0;
fs.appendFileSync(log, '.');
const s = states[Math.min(read, states.length - 1)];
if (!s) { console.error('gh: Not Found (HTTP 404)'); process.exit(1); }
if (s === 'down') { console.error('gh: Bad Gateway (HTTP 502)'); process.exit(1); }
process.stdout.write(JSON.stringify(s));
`, { mode: 0o755 });
  writeFileSync(join(bin, 'sleep'), '#!/bin/sh\n', { mode: 0o755 });
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('./game-data.ts', import.meta.url)), 'game-data', ...args.map((a) => a.replace('OUT', join(root, 'out'))), '--repo', 'o/r'], {
    encoding: 'utf8',
    env: { ...process.env, GITHUB_REF: 'refs/heads/master', PATH: bin + delimiter + process.env.PATH },
  });
  const reads = existsSync(join(root, 'reads')) ? readFileSync(join(root, 'reads')).length : 0;
  rmSync(root, { recursive: true });
  return { status: r.status, out: r.stdout, err: r.stderr, reads };
}
const whole = { 'export.json.gz': 'e', 'icons-full.tar.gz': 'i', 'daily-tag.txt': `${DAILY}\n` };
const { 'icons-full.tar.gz': _icons, ...half } = whole;

test('script: an upload in progress is waited for, a failed one fails, in --plan too', () => {
  const waited = script([half, whole], ['--plan']);
  assert.equal(waited.status, 0, waited.err);
  assert.equal(waited.reads, 2);
  assert.match(waited.out, /^found=true$/m);
  assert.match(waited.out, /^version=3-4$/m);
  assert.match(waited.out, /^recipes=3-4$/m);

  for (const args of [['--plan'], ['OUT']]) {
    const failed = script([half], args);
    assert.equal(failed.status, 1);
    assert.equal(failed.reads, 3);
    assert.match(failed.out, /::error .*lacks icons-full\.tar\.gz/);
    assert.doesNotMatch(failed.out, /found=/);
  }
  // What a broken upload can leave behind: listed, but not uploaded.
  assert.equal(script([{ ...whole, 'icons-full.tar.gz': 'failed' }], ['--plan']).status, 1);
});

test('script: no release at all is "not found"; GitHub being down is an error', () => {
  const none = script([null], ['--plan']);
  assert.equal(none.status, 0);
  assert.match(none.out, /^found=false$/m);
  const down = script(['down'], ['--plan']);
  assert.equal(down.status, 1);
  assert.equal(down.reads, 6);
  assert.doesNotMatch(down.out, /found=/);
  // A short outage is sat out, and doesn't use up the waits for an upload in progress.
  assert.equal(script(['down', 'down', 'down', 'down', half, whole], ['--plan']).status, 0);
});

test('script: --can-publish refuses exactly the builds the site build would skip', () => {
  for (const tag of [DAILY, 'daily-2026-12-19+901', 'daily-2026-12-17+896', 'daily-2026-12-18', 'daily-2026-12-19-rc1', 'nightly-7', '2.9.3']) {
    const used = selectStages([...full(0), ...partial('data', 30)], DAILY, { data: marker(['data'], tag) }).stages.data.from === 'partial';
    assert.equal(buildProblem(tag, DAILY) === null, used, tag);
    assert.equal(script([whole], ['--can-publish', tag]).status, used ? 0 : 1, tag);
  }
  assert.equal(script([{ ...whole, 'daily-tag.txt': '2.9.3' }], ['--can-publish', '2.9.3']).status, 0);
  assert.equal(script([null], ['--can-publish', DAILY]).status, 1);
  assert.equal(script([half], ['--can-publish', DAILY]).status, 1);
});

/** Runs game-data.ts on a branch with both releases there, the dev one holding a newer data stage; returns what it laid out and read. */
function both(ref: string) {
  const root = mkdtempSync(join(tmpdir(), 'game-data-'));
  const bin = join(root, 'bin'), out = join(root, 'out');
  mkdirSync(bin);
  const dir = release(root);
  const digest = (n: string) => 'sha256:' + createHash('sha256').update(readFileSync(join(dir, n))).digest('hex');
  writeFileSync(join(dir, 'daily-tag.txt'), `${DAILY}\n`);
  writeFileSync(join(dir, 'data.stages.json'), JSON.stringify({ ...marker(['data']), files: Object.fromEntries(STAGE_ASSETS.data.map((n) => [n, digest(n)])) }));
  const names = ['export.json.gz', 'icons-full.tar.gz', 'gui-textures.tar.gz', 'daily-tag.txt', ...STAGE_ASSETS.data, 'data.stages.json'];
  const rel = (list: string[], min: number) => ({ assets: list.map((name) => ({ name, id: names.indexOf(name) + 1, state: 'uploaded', updated_at: at(min), digest: digest(name) })) });
  writeFileSync(join(root, 'data.json'), JSON.stringify({ 'game-data': rel(names.slice(0, 4), 0), 'dev-game-data': rel(names.slice(4), 30) }));
  writeFileSync(join(bin, 'gh'), `#!${process.execPath}
const fs = require('fs');
const url = process.argv.at(-1);
fs.appendFileSync(${JSON.stringify(join(root, 'calls'))}, url + '\\n');
const a = /assets\\/(\\d+)$/.exec(url);
if (a) { process.stdout.write(fs.readFileSync(${JSON.stringify(dir)} + '/' + ${JSON.stringify(names)}[a[1] - 1])); process.exit(0); }
process.stdout.write(JSON.stringify(JSON.parse(fs.readFileSync(${JSON.stringify(join(root, 'data.json'))}, 'utf8'))[url.split('/').pop()]));
`, { mode: 0o755 });
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('./game-data.ts', import.meta.url)), 'game-data', out, '--repo', 'o/r'], {
    encoding: 'utf8', env: { ...process.env, GITHUB_REF: ref, PATH: bin + delimiter + process.env.PATH },
  });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const read = (p: string) => readFileSync(join(out, p), 'utf8');
  const result = {
    export: read('export.json.gz'), layout: read('nei-layouts/handlers/x.png'), icon: read('icons/stone-1.png'),
    data: JSON.parse(read('sources.json')).stages.data.release, readsDev: readFileSync(join(root, 'calls'), 'utf8').includes('dev-game-data'),
  };
  rmSync(root, { recursive: true });
  return result;
}

test('script: master never reads a dev release, other branches lay out its newer stages', () => {
  assert.deepEqual(both('refs/heads/master'), { export: 'export v1', layout: 'layout v1', icon: 'stone v1', data: 'game-data', readsDev: false });
  for (const ref of ['refs/heads/dev', 'refs/heads/recipe-previews']) {
    assert.deepEqual(both(ref), { export: 'export v2', layout: 'layout v2', icon: 'stone v1', data: 'dev-game-data', readsDev: true });
  }
});

test('the weekly lang run is due without translations or once they are LANG_DAYS old', () => {
  const now = Date.parse(at(0));
  const sel = (published?: string) => ({ stages: published ? { lang: { published } } : {} }) as unknown as Selection;
  assert.equal(langDue(sel(), now), true);
  assert.equal(langDue(sel(new Date(now - (LANG_DAYS - 0.1) * 86400e3).toISOString()), now), false);
  assert.equal(langDue(sel(new Date(now - LANG_DAYS * 86400e3).toISOString()), now), true);
});

test('a lang publish older than the full export can be published, a data one not', () => {
  assert.equal(buildProblem('daily-2026-12-25+918', 'daily-2026-12-26+920', false), null);
  assert.match(buildProblem('daily-2026-12-25+918', 'daily-2026-12-26+920', true) ?? '', /older/);
});
