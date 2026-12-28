// All of the data here is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { blocksOf, buildStructures, FORMAT, KEPT_OUT, kindOf, readBundle, report, usesOf, writeBundle, type Mesh } from './build-structures.ts';

const sha = (b: Buffer | string) => createHash('sha1').update(b).digest('hex').slice(0, 16);
const S1 = '00000000000000a1', S2 = '00000000000000b2', TC = '00000000000000c3';

/** One quad: sprite id or null, the corners in blocks. */
function quad(sprite: string | null, corners: number[][]): [string | null, Buffer] {
  const q = Buffer.alloc(60);
  corners.forEach((c, v) => {
    c.forEach((x, a) => q.writeInt16LE(x * 1024, 4 + v * 14 + a * 2));
    q.writeUInt32BE(0xffffffff, 4 + v * 14 + 10);
  });
  return [sprite, q];
}
const mesh = (quads: [string | null, Buffer][]): Mesh =>
  readBundle(writeBundle([{ key: '', quads: Buffer.concat(quads.map(([, q]) => q)), sprites: quads.map(([s]) => s) }]))[0];
const FACES = [
  [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]],
  [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]],
  [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]],
];
function box(): Mesh {
  const quads = FACES.map((f) => quad(null, f));
  quads.forEach(([, q], i) => (q[2] = i + 1));
  return mesh(quads);
}
const stone = mesh([quad(S1, FACES[1])]);
const glass = mesh([quad(S2, FACES[1]), quad(S2, FACES[0])]);
const wood = mesh([quad(TC, FACES[3])]);
const altar = mesh([quad(S1, FACES[1]), quad(null, [[0.25, 1.5, 0], [0.25, 1.5, 1], [0.75, 1.5, 1], [0.75, 1.5, 0]] as number[][])]);

/** int16 x, y, z, uint16 palette, element per block. */
function blocks(list: number[][]): string {
  const b = Buffer.alloc(list.length * 10);
  list.forEach((v, i) => v.forEach((x, k) => (k < 3 ? b.writeInt16LE(x, i * 10 + k * 2) : b.writeUInt16LE(x, i * 10 + k * 2))));
  return b.toString('base64');
}
const u16 = (list: number[]) => Buffer.from(new Uint16Array(list).buffer).toString('base64');
function meshSet(list: number[][]): string {
  const b = Buffer.alloc(list.length * 8);
  list.forEach((v, i) => v.forEach((x, k) => (k < 3 ? b.writeInt16LE(x, i * 8 + k * 2) : b.writeUInt16LE(x, i * 8 + k * 2))));
  return b.toString('base64');
}

function writeSource(root: string, sprites: Record<string, unknown> = {}) {
  const dir = join(root, 'structures');
  for (const d of ['s', 'meshes', 'sprites']) mkdirSync(join(dir, d), { recursive: true });
  const bundle = (ms: Mesh[]) => {
    const b = writeBundle(ms), name = `meshes/${sha(b)}.bin`;
    writeFileSync(join(dir, name), b);
    return name;
  };
  const sheet = Buffer.from('a sheet'), sheetName = `sprites/${sha(sheet)}.png`;
  writeFileSync(join(dir, sheetName), sheet);
  writeFileSync(join(dir, 'sprites/unused.png'), 'x');
  const one = {
    tiers: 2, channels: {}, palette: [{ item: 'm:stone', block: 'm:stone', meta: 0 }, { item: 'm:glass', block: 'm:glass', meta: 0 }, { block: 'm:water', meta: 0 }],
    shapes: [
      { tier: 1, blocks: blocks([[0, 0, 0, 0, 0], [1, 0, 0, 2, 65535]]), mesh: u16([0, 2]) },
      { tier: 2, from: 0, set: blocks([[0, 1, 0, 1, 65535]]), meshSet: meshSet([[0, 1, 0, 1]]) },
      { tier: 2, as: 1 },
    ],
    meshes: bundle([stone, glass, box()]),
    elements: [], hints: {},
  };
  const two = {
    tiers: 1, channels: {}, palette: [{ item: 'm:altar', block: 'm:altar', meta: 0 }, { item: 'tc:wood', block: 'tc:wood', meta: 0 }, { item: 'm:stone', block: 'm:stone', meta: 0 }],
    shapes: [{ tier: 1, blocks: blocks([[0, 0, 0, 0, 65535], [0, 1, 0, 1, 65535], [0, 2, 0, 2, 65535]]), mesh: u16([0, 1, 2]) }],
    meshes: bundle([altar, wood, stone]),
    elements: [], hints: {},
  };
  const three = { tiers: 1, channels: {}, palette: [{ block: 'm:x', meta: 0 }], shapes: [{ tier: 1, blocks: blocks([[0, 0, 0, 0, 65535]]) }], elements: [], hints: {} };
  const files = [one, two, three].map((c) => {
    const b = JSON.stringify(c), name = `s/${sha(b)}.json`;
    writeFileSync(join(dir, name), b);
    return name;
  });
  writeFileSync(join(dir, 'items.json'), JSON.stringify({ bundles: [bundle([glass, stone])], items: { 'm:stone': [0, 1], 'm:glass': [0, 0] } }));
  writeFileSync(join(dir, 'sprites.json'), JSON.stringify({
    sheets: [sheetName],
    sprites: {
      [S1]: { name: 'm:stone', w: 16, h: 16, avg: '808080ff', sheet: 0, x: 0, y: 0 },
      [S2]: { name: 'm:glass', w: 16, h: 16, avg: 'c0c0ffff', frames: 2, ticks: 3, sheet: 0, x: 16, y: 0 },
      [TC]: { name: 'thaumcraft:wood', w: 16, h: 16, avg: '402010ff', withheld: 'Thaumcraft' },
      ...sprites,
    },
  }));
  writeFileSync(join(dir, 'index.json'), JSON.stringify({
    format: 'nh-quest-editor.structures.v1', versions: { gregtech: '1' }, items: 'items.json', sprites: 'sprites.json',
    structures: [{ id: 'gt:1', item: 'm:c1', file: files[0] }, { id: 'gt:2', item: 'm:c2', file: files[1] }, { id: 'sl:x', item: 'm:c3', file: files[2] }],
  }));
  return dir;
}

const list = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? list(join(dir, e.name)).map((f) => `${e.name}/${f}`) : [e.name])).sort();

test('a mesh keeps its key whatever bundle and sprite table it is in', () => {
  const a = readBundle(writeBundle([stone, glass])), b = readBundle(writeBundle([glass, wood, stone]));
  assert.equal(a[0].key, b[2].key);
  assert.equal(a[1].key, b[0].key);
  assert.notEqual(a[0].key, a[1].key);
  assert.deepEqual(b[1].sprites, [TC]);
  assert.throws(() => readBundle(Buffer.from('NHM2\0\0\0\0')), /not a mesh bundle/);
});

test('boxes, shapes without texture and drawn meshes are told apart', () => {
  assert.deepEqual([kindOf(box()), kindOf(altar), kindOf(stone), kindOf(mesh(FACES.slice(0, 5).map((f) => quad(null, f))))], ['box', 'flat', 'drawn', 'flat']);
});

test('shapes resolve "as", "from" and "meshSet" in y, z, x order', () => {
  const shapes = [
    { blocks: blocks([[0, 0, 0, 0, 0], [1, 0, 0, 1, 0]]), mesh: u16([3, 4]) },
    { from: 0, set: blocks([[1, 0, 0, 2, 0], [0, -1, 0, 0, 0]]), meshSet: meshSet([[1, 0, 0, 5], [0, -1, 0, 6]]) },
    { as: 1 },
  ];
  assert.deepEqual(blocksOf(shapes, 2), [[0, -1, 0, 0, 6], [0, 0, 0, 0, 3], [1, 0, 0, 2, 5]]);
  assert.throws(() => blocksOf([{ as: 0 }], 0), /refers to 0/);
});

test('every mesh is written once, structures and items find theirs, kept-out sprites stay a colour', () => {
  const root = mkdtempSync(join(tmpdir(), 'structures-'));
  try {
    const src = writeSource(root), out = join(root, 'out');
    const s = buildStructures(src, out);
    const index = JSON.parse(readFileSync(join(out, 'index.json'), 'utf8'));
    assert.equal(index.format, FORMAT);
    assert.deepEqual(index.versions, { gregtech: '1' });
    assert.deepEqual(index.structures.map((x: { id: string; item: string }) => [x.id, x.item]), [['gt:1', 'm:c1'], ['gt:2', 'm:c2'], ['sl:x', 'm:c3']]);
    const read = (f: string) => JSON.parse(readFileSync(join(out, f), 'utf8'));
    const bundles = new Map<string, Mesh[]>();
    const meshOf = (names: string[], b: number, m: number) => {
      const n = names[b];
      if (!bundles.has(n)) bundles.set(n, readBundle(readFileSync(join(out, n))));
      return bundles.get(n)![m];
    };
    const [one, two, three] = index.structures.map((x: { file: string }) => read(x.file));
    assert.deepEqual([0, 1, 2].map((k) => meshOf(one.bundles, one.meshAt[2 * k], one.meshAt[2 * k + 1]).key), [stone.key, glass.key, box().key]);
    assert.deepEqual([0, 1, 2].map((k) => meshOf(two.bundles, two.meshAt[2 * k], two.meshAt[2 * k + 1]).key), [altar.key, wood.key, stone.key]);
    assert.ok(!('meshes' in one) && !('bundles' in three) && !('meshAt' in three));
    assert.equal(one.shapes[1].meshSet, meshSet([[0, 1, 0, 1]]));
    const items = read(index.items);
    assert.deepEqual(Object.keys(items.items), ['m:glass', 'm:stone']);
    assert.equal(meshOf(items.bundles, ...(items.items['m:glass'] as [number, number])).key, glass.key);
    const all = [...new Set(list(out).filter((f) => f.startsWith('meshes/')))].flatMap((f) => readBundle(readFileSync(join(out, f))).map((m) => m.key));
    assert.equal(all.length, 5);
    assert.equal(new Set(all).size, 5);

    const sprites = read(index.sprites);
    assert.deepEqual(sprites.sprites[TC], { w: 16, h: 16, avg: '402010ff', withheld: 'Thaumcraft' });
    assert.deepEqual(sprites.sprites[S2], { w: 16, h: 16, avg: 'c0c0ffff', frames: 2, ticks: 3, sheet: 0, x: 16, y: 0 });
    assert.ok(!JSON.stringify(sprites).includes('thaumcraft'));
    assert.equal(sprites.sheets.length, 1);
    assert.deepEqual(read(index.uses), { 'm:altar@0': [1], 'm:glass@0': [0], 'm:stone@0': [0, 1], 'm:water@0': [0], 'm:x@0': [2], 'tc:wood@0': [1] });
    for (const f of list(out)) if (f !== 'index.json') assert.match(f, /^(s|meshes|sprites|items|uses)\/[0-9a-f]{16}\.(json|bin|png)$/);
    assert.ok(!existsSync(join(out, 'sprites/unused.png')));
    for (const f of list(out).filter((f) => !f.endsWith('.png') && f !== 'index.json')) assert.equal(f.split('/')[1].slice(0, 16), sha(readFileSync(join(out, f))));

    assert.deepEqual(s.boxes, { 'm:water@0': [3, 1] });
    assert.deepEqual(s.flat, { 'm:altar': [1, 1] });
    assert.deepEqual([s.structures, s.shapes, s.blocks, s.meshes, s.sprites, s.withheld], [3, 5, 12, 5, 3, { Thaumcraft: 1 }]);
    assert.match(report(s), /Boxes \(drew nothing\): 3 blocks of 1 kinds, blocks \(structures\): m:water@0 3 \(1\)/);

    const again = join(root, 'again');
    buildStructures(src, again);
    assert.deepEqual(list(again), list(out));
    for (const f of list(out)) assert.ok(readFileSync(join(out, f)).equals(readFileSync(join(again, f))), f);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('guide scenes are listed apart by sha1 and stay out of the usages', () => {
  const root = mkdtempSync(join(tmpdir(), 'structures-'));
  try {
    const src = writeSource(root), out = join(root, 'out');
    const index = JSON.parse(readFileSync(join(src, 'index.json'), 'utf8'));
    const scene = { tiers: 1, channels: {}, palette: [{ item: 'm:lamp', block: 'm:lamp', meta: 0 }], shapes: [{ tier: 1, blocks: blocks([[0, 0, 0, 0, 65535]]) }], elements: [], hints: {} };
    const b = JSON.stringify(scene), name = `s/${sha(b)}.json`;
    writeFileSync(join(src, name), b);
    index.scenes = [{ id: 'guide:m:a.snbt', sha1: 'ab'.repeat(20), file: name }];
    writeFileSync(join(src, 'index.json'), JSON.stringify(index));
    const s = buildStructures(src, out);
    const got = JSON.parse(readFileSync(join(out, 'index.json'), 'utf8'));
    assert.equal(got.structures.length, 3);
    assert.deepEqual(got.scenes.map((x: { sha1: string }) => x.sha1), ['ab'.repeat(20)]);
    assert.deepEqual(JSON.parse(readFileSync(join(out, got.scenes[0].file), 'utf8')).palette, scene.palette);
    assert.ok(!('m:lamp@0' in JSON.parse(readFileSync(join(out, got.uses), 'utf8'))));
    assert.deepEqual([s.structures, s.scenes], [3, 1]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('usages list every block a structure accepts, but not its controller', () => {
  const uses = usesOf([
    { item: 'm:ctrl@1', s: { palette: [{ item: 'm:ctrl@1', block: 'm:ctrl', meta: 1 }, { block: 'm:casing', meta: 0 }], elements: [{ hatch: 1, cand: ['m:casing', 'm:hatch@3'] }] } },
    { item: 'm:other@0', s: { palette: [{ block: 'm:coil', meta: 0 }], elements: [{ tiers: ['m:coil', 'm:coil@1'], cand: ['m:coil@1', 'm:ctrl@1'] }] } },
  ]);
  assert.deepEqual(uses, { 'm:casing@0': [0], 'm:coil@0': [1], 'm:coil@1': [1], 'm:ctrl@1': [1], 'm:hatch@3': [0] });
});

test('a kept-out sprite with pixels, or a withheld one on a sheet, stops the build', () => {
  const root = mkdtempSync(join(tmpdir(), 'structures-'));
  try {
    const leak = writeSource(root, { [TC]: { name: 'thaumcraft:wood', w: 16, h: 16, avg: '402010ff', sheet: 0, x: 32, y: 0 } });
    assert.throws(() => buildStructures(leak, join(root, 'out')), /of thaumcraft has pixels/);
    rmSync(leak, { recursive: true });
    for (const domain of KEPT_OUT) {
      const kept = writeSource(root, { [TC]: { name: `${domain}:block`, w: 16, h: 16, avg: '402010ff', sheet: 0, x: 32, y: 0 } });
      assert.throws(() => buildStructures(kept, join(root, 'out')), new RegExp(`of ${domain} has pixels`));
      rmSync(kept, { recursive: true });
    }
    const onSheet = writeSource(root, { [TC]: { name: 'x:wood', w: 16, h: 16, avg: '402010ff', withheld: 'unknown', sheet: 0, x: 32, y: 0 } });
    assert.throws(() => buildStructures(onSheet, join(root, 'out')), /withheld sprite .* is on a sheet/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the kept-out namespaces are the Thaumonomicon's left-out mods", () => {
  const java = join(fileURLToPath(new URL('.', import.meta.url)), '../../exporter/src/main/java/dev/gtnhplanner/calcoracle');
  const rights = readFileSync(join(java, 'books/ThaumRights.java'), 'utf8');
  const constant = (name: string) => rights.match(new RegExp(`String ${name} = "([^"]+)"`))![1];
  const ids = [...rights.matchAll(/LEFT_OUT\.put\((\w+|"[^"]+"), /g)].map(([, k]) => (k.startsWith('"') ? k.slice(1, -1) : constant(k)).toLowerCase());
  const meshFiles = readFileSync(join(java, 'structures/MeshFiles.java'), 'utf8');
  const domains = [...meshFiles.matchAll(/DOMAINS\.put\("([^"]+)", "([^"]+)"\)/g)];
  assert.ok(ids.length >= 5 && domains.length >= 1);
  for (const [, , id] of domains) assert.ok(ids.includes(id), id);
  assert.deepEqual(KEPT_OUT, [...ids, ...domains.map(([, d]) => d)]);
});

test('a failing or missing build leaves only the 3D data out, with a warning and success', () => {
  const root = mkdtempSync(join(tmpdir(), 'structures-'));
  try {
    const script = fileURLToPath(new URL('./build-structures.ts', import.meta.url));
    const src = writeSource(root), out = join(root, 'site/structures');
    const ok = spawnSync(process.execPath, [script, src, out], { encoding: 'utf8' });
    assert.equal(ok.status, 0);
    assert.ok(existsSync(join(out, 'index.json')));
    writeFileSync(join(src, 'sprites.json'), '{');
    const broken = spawnSync(process.execPath, [script, src, out], { encoding: 'utf8' });
    assert.equal(broken.status, 0);
    assert.match(broken.stdout, /::warning title=No 3D structures::/);
    assert.ok(!existsSync(out) && !existsSync(`${out}.tmp`));
    const missing = spawnSync(process.execPath, [script, join(root, 'none'), out], { encoding: 'utf8' });
    assert.equal(missing.status, 0);
    assert.match(missing.stdout, /::warning title=No 3D structures::the game data has no structures/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
