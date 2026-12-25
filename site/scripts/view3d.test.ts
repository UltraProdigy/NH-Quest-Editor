// The 3D viewer's parts that run without a browser. All of the data here is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blocksOf as buildBlocksOf, writeBundle } from './build-structures.ts';
import {
  blocksOf, candidatesOf, controlsOf, findShape, firstShapeWith, localMeshes, materials, readBundle, shapeChoices, swapsFor, tierOf, turnAt, turnMesh, NONE,
  type Block, type Mesh, type StructureFile,
} from '../src/view3d/data.ts';
import { build, coverOf, frameAt, frameOrigin, pack, sortBackToFront, type Atlas } from '../src/view3d/geometry.ts';
import { invert, multiply, Orbit, pick } from '../src/view3d/camera.ts';
import { grid } from '../src/view3d/geometry.ts';

const S1 = '00000000000000a1', GLASS = '00000000000000b2';
/** Faces 1-6 (down, up, north, south, west, east), corners counter-clockwise seen from outside. */
const FACES = [
  [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]],
  [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]],
  [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]],
];

type Q = { sprite: string | null; corners: number[][]; face?: number; pass?: number; alpha?: number };
function bundle(meshes: Q[][]): Buffer {
  return writeBundle(meshes.map((qs) => {
    const quads = Buffer.alloc(qs.length * 60);
    qs.forEach((q, k) => {
      quads[k * 60 + 2] = q.face ?? 0;
      quads[k * 60 + 3] = q.pass ?? 0;
      q.corners.forEach((c, v) => {
        const o = k * 60 + 4 + v * 14;
        c.forEach((x, a) => quads.writeInt16LE(Math.round(x * 1024), o + a * 2));
        quads.writeUInt16LE(Math.round(c[0] * 65535), o + 6);
        quads.writeUInt16LE(Math.round(c[1] * 65535), o + 8);
        quads.writeUInt32BE((0xffffff00 | (q.alpha ?? 255)) >>> 0, o + 10);
      });
    });
    return { key: '', quads, sprites: qs.map((q) => q.sprite) };
  }));
}
const cube = (sprite: string | null, pass = 0): Q[] => FACES.map((corners, i) => ({ sprite, corners, face: i + 1, pass }));
const mesh = (qs: Q[]) => readBundle(bundle([qs]))[0];
const opaque = (s: string | null) => s !== GLASS;
const at = (x: number, y: number, z: number, mesh: number, palette = 0, element = NONE): Block => ({ x, y, z, mesh, palette, element });
const atlas: Atlas = { size: 64, at: new Map([['', { x: 0, y: 0, w: 4, h: 4 }], [S1, { x: 16, y: 0, w: 16, h: 16 }], [GLASS, { x: 32, y: 0, w: 16, h: 16 }]]) };
const quadsOf = (b: ReturnType<typeof build>) => [...b.solid, ...b.translucent].reduce((a, c) => a + c.quads, 0);

test('reads bundles as the build writes them', () => {
  const b = bundle([cube(S1), [{ sprite: null, corners: FACES[0], face: 1 }]]);
  const [a, c] = readBundle(new Uint8Array(b.buffer, b.byteOffset, b.byteLength));
  assert.equal(a.sprites.length, 6);
  assert.deepEqual(a.sprites, Array(6).fill(S1));
  assert.deepEqual(c.sprites, [null]);
  assert.equal(new DataView(a.quads.buffer, a.quads.byteOffset).getInt16(4 + 14 * 2, true), 1024);
  assert.throws(() => readBundle(new Uint8Array(8)), /not a mesh bundle/);
  assert.throws(() => readBundle(b.subarray(0, b.length - 1)), /don't fill/);
});

const words = (signed: number, ...rows: number[][]) => {
  const b = Buffer.alloc(rows.flat().length * 2);
  let o = 0;
  for (const r of rows) r.forEach((v, i) => (o = i < signed ? b.writeInt16LE(v, o) : b.writeUInt16LE(v, o)));
  return b.toString('base64');
};

test('resolves shapes as the build does, keeping elements', () => {
  const shapes = [
    { tier: 1, blocks: words(3, [0, 0, 0, 0, NONE], [1, 0, 0, 1, 0], [0, 1, -1, 1, 0]), mesh: words(0, [0], [1], [1]) },
    { tier: 2, from: 0, set: words(3, [1, 0, 0, 2, 0], [2, 0, 0, 2, 0]), meshSet: words(3, [1, 0, 0, 2]) },
    { tier: 1, ch: { height: 3 }, as: 1 },
  ];
  const mine = blocksOf(shapes, 1);
  const theirs = buildBlocksOf(shapes, 1);
  assert.deepEqual(mine.map((b) => [b.x, b.y, b.z, b.palette, b.mesh]), theirs);
  assert.deepEqual(mine.find((b) => b.x === 1)!, { x: 1, y: 0, z: 0, palette: 2, element: 0, mesh: 2 });
  assert.equal(mine.find((b) => b.x === 2)!.mesh, NONE);
  const known = new Map();
  assert.equal(blocksOf(shapes, 2, known), blocksOf(shapes, 1, known));
  assert.throws(() => blocksOf([{ from: 0, set: '' }], 0), /refers to 0/);
  const file = { palette: [], shapes } as unknown as StructureFile;
  assert.deepEqual(shapeChoices(file).map((c) => c.label), ['tier 1', 'tier 2', 'height 3']);
});

test('finds meshes, candidates and materials', () => {
  const file: StructureFile = {
    palette: [{ item: 'm:casing', block: 'm:casing', meta: 0 }, { block: 'm:coil', meta: 2 }],
    shapes: [],
    elements: [{ hatch: 1, cand: ['m:casing', 'm:hatch'] }, { ch: ['coil'], tiers: ['m:coil', 'm:coil@1'], cand: ['m:coil@1', 'm:coil@2'] }],
    bundles: ['a', 'b'],
    meshAt: [1, 0, 0, 1],
  };
  const m = (n: number): Mesh => ({ quads: new Uint8Array(0), sprites: Array(n).fill(null) });
  const got = localMeshes(file, [[m(1), m(2)], [m(3)]]);
  assert.deepEqual(got.map((x) => x.sprites.length), [3, 2]);
  assert.throws(() => localMeshes({ ...file, meshAt: [1, 5] }, [[m(1)], [m(1)]]), /missing/);
  assert.deepEqual(candidatesOf(file, at(0, 0, 0, 0, 0, 0)), ['m:casing', 'm:hatch']);
  assert.deepEqual(candidatesOf(file, at(0, 0, 0, 0, 1, 1)), ['m:coil', 'm:coil@1', 'm:coil@2']);
  assert.deepEqual(candidatesOf(file, at(0, 0, 0, 0, 1)), ['m:coil@2']);
  assert.deepEqual(materials(file, [at(0, 0, 0, 0, 1), at(1, 0, 0, 0, 0), at(2, 0, 0, 0, 1)]), [['m:coil@2', 2], ['m:casing', 1]]);
});

test('knows which faces a mesh covers whole', () => {
  assert.deepEqual(coverOf(mesh(cube(S1)), opaque), { opaque: 0b1111110, any: 0b1111110 });
  assert.deepEqual(coverOf(mesh(cube(GLASS)), opaque), { opaque: 0, any: 0b1111110 });
  assert.deepEqual(coverOf(mesh(cube(S1, 1)), opaque), { opaque: 0, any: 0b1111110 });
  assert.deepEqual(coverOf(mesh(cube(S1).map((q) => ({ ...q, alpha: 128 }))), opaque).opaque, 0);
  // Connected textures: four quarters make a whole top.
  const quarters: Q[] = [[0, 0], [0.5, 0], [0, 0.5], [0.5, 0.5]].map(([x, z]) => ({
    sprite: S1, face: 2, corners: [[x, 1, z], [x, 1, z + 0.5], [x + 0.5, 1, z + 0.5], [x + 0.5, 1, z]],
  }));
  assert.equal(coverOf(mesh(quarters), opaque).opaque, 1 << 2);
  assert.equal(coverOf(mesh(quarters.slice(0, 3)), opaque).opaque, 0);
  // A triangle (last corner twice) covers nothing.
  assert.equal(coverOf(mesh([{ sprite: S1, face: 2, corners: [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 1]] }]), opaque).any, 0);
});

test('leaves out faces their neighbours hide', () => {
  const meshes = [mesh(cube(S1)), mesh(cube(GLASS)), mesh([{ sprite: null, corners: [[0.2, 0.5, 0], [0.8, 0.5, 0], [0.8, 0.5, 1], [0.2, 0.5, 1]] }])];
  const covers = meshes.map((m) => coverOf(m, opaque));
  const two = build([at(0, 0, 0, 0), at(1, 0, 0, 0)], meshes, covers, atlas);
  assert.equal(quadsOf(two), 10);
  assert.equal(two.culled, 2);
  assert.deepEqual([two.min, two.max], [[0, 0, 0], [2, 1, 1]]);
  // Glass beside glass hides the faces between; beside stone only its own.
  assert.equal(build([at(0, 0, 0, 1), at(1, 0, 0, 1)], meshes, covers, atlas).culled, 2);
  const mixed = build([at(0, 0, 0, 0), at(1, 0, 0, 1)], meshes, covers, atlas);
  assert.equal(mixed.culled, 1);
  assert.equal(quadsOf(mixed), 11);
  // A shape without a sprite on no face gets a back side; blocks without a mesh draw nothing.
  const flat = build([at(0, 0, 0, 2), at(3, 0, 0, NONE)], meshes, covers, atlas);
  assert.equal(quadsOf(flat), 2);
  // Translucent quads go apart, and every corner's uv stays inside its sprite.
  const t = build([at(0, 0, 0, 0)], [mesh(cube(S1, 1))], [coverOf(mesh(cube(S1, 1)), opaque)], atlas);
  assert.equal(t.solid.length, 0);
  assert.equal(t.translucent[0].quads, 6);
  const u16 = new Uint16Array(two.solid[0].verts);
  for (let v = 0; v < 40; v++) {
    const u = (u16[v * 10 + 6] / 65535) * 64, w = (u16[v * 10 + 7] / 65535) * 64;
    assert.ok(u > 16 && u < 32 && w > 0 && w < 16, `uv ${u},${w}`);
  }
});

test('sorts translucent quads back to front', () => {
  const m = mesh(cube(GLASS, 1));
  const b = build([at(0, 0, 0, 0), at(5, 0, 0, 0)], [m], [coverOf(m, opaque)], atlas);
  const c = b.translucent[0];
  sortBackToFront(c, [10, 0.5, 0.5]);
  const firstQuad = c.index[0] / 4, lastQuad = c.index[c.index.length - 1] / 4 | 0;
  assert.ok(c.centres[firstQuad * 3] < 1 && c.centres[lastQuad * 3] > 5);
});

test('picks the first block a ray meets', () => {
  const blocks = [at(0, 0, 0, 0), at(0, 0, -3, 0), at(2, 1, 0, 0)];
  const g = grid(blocks);
  const hit = pick(g, [0.5, 0.5, 10], [0, 0, -1], [0, 0, -3], [3, 2, 1]);
  assert.deepEqual([hit?.block, hit?.face], [blocks[0], 4]);
  assert.equal(pick(g, [0.5, 0.5, -10], [0, 0, 1], [0, 0, -3], [3, 2, 1])?.block, blocks[1]);
  assert.equal(pick(g, [1.5, 0.5, 10], [0, 0, -1], [0, 0, -3], [3, 2, 1]), null);
  const d = Math.SQRT1_2;
  assert.equal(pick(g, [-1, -0.5, 0.5], [d, d, 0], [0, 0, -3], [3, 2, 1])?.block, blocks[0]);
  assert.equal(pick(g, [2.5, 5, 0.5], [0, -1, 0], [0, 0, -3], [3, 2, 1])?.face, 2);
});

test('the camera looks at the middle and its rays go through it', () => {
  const o = new Orbit();
  o.fit([0, 0, 0], [3, 3, 3]);
  const g = grid([at(1, 1, 1, 0)]);
  for (const [yaw, pitch] of [[0, 0], [1, 0.5], [-2, -1]]) {
    o.yaw = yaw;
    o.pitch = pitch;
    const r = o.ray(0.5, 0.5, 1.5)!;
    assert.equal(pick(g, r.from, r.dir, [0, 0, 0], [3, 3, 3])?.block.x, 1);
  }
  o.rotate(0, 10);
  assert.ok(o.pitch < Math.PI / 2);
  o.zoomBy(1000);
  assert.equal(o.zoom, 30);
  const { m } = o.matrix(1);
  const id = multiply(m, invert(m)!);
  for (let i = 0; i < 16; i++) assert.ok(Math.abs(id[i] - (i % 5 === 0 ? 1 : 0)) < 1e-3);
  // Moving by a drag: the middle moves the other way along the view's right.
  const p = new Orbit();
  p.fit([0, 0, 0], [2, 2, 2]);
  p.yaw = 0;
  const before = p.eye().at[0];
  p.move(10, 0, 100);
  assert.ok(p.eye().at[0] < before);
});

test('a narrow view backs off so the sides fit', () => {
  const o = new Orbit();
  o.fit([0, 0, 0], [3, 3, 3]);
  o.matrix(1);
  const square = o.distance();
  o.matrix(2);
  assert.equal(o.distance(), square);
  o.matrix(0.5);
  assert.ok(o.distance() > square * 1.8);
});

test('sliders: tier, shape channels and block channels, as BlockRenderer6343 has them', () => {
  const file = {
    tiers: 3,
    channels: { coil: { max: 3, shape: false }, height: { min: 3, max: 5, shape: true }, glass: { max: 2, shape: false } },
    palette: [],
    shapes: [{ tier: 1 }, { tier: 2 }, { tier: 3 }, { tier: 1, ch: { height: 3 } }, { tier: 1, ch: { height: 5 } }, { tier: 2, ch: { height: 5 } }],
    elements: [{ hatch: 1, cand: ['m:hatch'] }, { ch: ['coil'], tiers: ['m:coil', 'm:coil@1', 'm:coil@2'], cand: [] }, { ch: ['glass'], cand: ['m:glass'] }],
  } as unknown as StructureFile;
  const c = shapeChoices(file);
  assert.deepEqual(controlsOf(file, c).map((x) => [x.name, x.kind, x.values]), [
    ['tier', 'tier', [1, 2, 3]], ['coil', 'swap', [0, 1, 2, 3]], ['height', 'shape', [0, 3, 5]],
  ]);
  assert.equal(findShape(c, 2, {}), 1);
  assert.equal(findShape(c, 2, { height: 0 }), 1);
  assert.equal(findShape(c, 1, { height: 5 }), 4);
  assert.equal(findShape(c, 3, { height: 5 }), 5);
  assert.equal(findShape(c, 3, { height: 4 }), 2);
  assert.deepEqual([...swapsFor(file, { coil: 2 })], [[1, 'm:coil@1']]);
  assert.deepEqual([...swapsFor(file, { coil: 9 })], [[1, 'm:coil@2']]);
  assert.equal(swapsFor(file, { coil: 0 }).size, 0);
  assert.deepEqual(tierOf(file, 'm:coil@0'), { ch: 'coil', value: 1 });
  assert.deepEqual(tierOf(file, 'M:Coil@2'), { ch: 'coil', value: 3 });
  assert.equal(tierOf(file, 'm:hatch@0'), null);
});

test('a usage opens at the lowest tier whose shape holds the block, master tiers before shape channels', () => {
  const file = {
    palette: [{ block: 'm:casing', meta: 0 }, { block: 'm:beacon', meta: 0 }, { block: 'm:pillar', meta: 0 }],
    shapes: [{ tier: 1 }, { tier: 2 }, { tier: 3 }, { tier: 1, ch: { height: 3 } }],
    elements: [],
  } as unknown as StructureFile;
  const shapes: Block[][] = [[at(0, 0, 0, 0)], [at(0, 0, 0, 0)], [at(0, 0, 0, 0), at(0, 1, 0, 0, 1)], [at(0, 0, 0, 0), at(0, 1, 0, 0, 2)]];
  const c = shapeChoices(file), get = (i: number) => shapes[i];
  assert.equal(firstShapeWith(file, c, 'm:beacon@0', get)?.tier, 3);
  assert.equal(firstShapeWith(file, c, 'M:Casing', get)?.shape, 0);
  assert.deepEqual(firstShapeWith(file, c, 'm:pillar@0', get)?.ch, { height: 3 });
  assert.equal(firstShapeWith(file, c, 'm:other@0', get), null);
});

test('packs sprites into the smallest square that holds them', () => {
  const rects = [{ id: '', w: 4, h: 4 }, ...Array.from({ length: 20 }, (_, i) => ({ id: `s${i}`, w: 16, h: i % 3 ? 16 : 32 }))];
  const a = pack(rects, 4096)!;
  assert.equal(a.size, 128);
  const placed = [...a.at.values()];
  for (const r of placed) assert.ok(r.x + r.w <= a.size && r.y + r.h <= a.size);
  for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) {
    const p = placed[i], q = placed[j];
    assert.ok(p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y, 'overlap');
  }
  assert.equal(pack([{ id: 'big', w: 128, h: 128 }], 64), null);
});

test('animated sprites show the frame for the time', () => {
  assert.equal(frameAt({ frames: 4, ticks: 2 }, 0), 0);
  assert.equal(frameAt({ frames: 4, ticks: 2 }, 5), 2);
  assert.equal(frameAt({ frames: 4, ticks: 2 }, 9), 0);
  const anim: [number, number][] = [[0, 1], [3, 2], [1, 1]];
  assert.deepEqual([0, 1, 2, 3, 4].map((t) => frameAt({ frames: 4, anim }, t)), [0, 3, 3, 1, 0]);
  assert.equal(frameAt({}, 100), 0);
});

test('animated sprite frames run down one column unless the exporter wrapped them at "cols"', () => {
  const s = { x: 32, y: 64, w: 16, h: 16 };
  assert.deepEqual([0, 1, 5].map((f) => frameOrigin(s, f)), [[32, 64], [32, 80], [32, 144]]);
  assert.deepEqual([0, 1, 2, 5].map((f) => frameOrigin({ ...s, cols: 2 }, f)), [[32, 64], [48, 64], [32, 80], [48, 96]]);
});

test('turning a structure a quarter at a time keeps each face on its new side', () => {
  assert.deepEqual([1, 2, 3, 4].map((q) => turnAt(2, 5, q)), [[5, -2], [-2, -5], [-5, 2], [2, 5]]);
  const corner = (m: Mesh, q: number) => { const v = new DataView(m.quads.buffer, m.quads.byteOffset); return [0, 1, 2].map((a) => v.getInt16(q * 60 + 4 + a * 2, true) / 1024); };
  const m = mesh(cube(S1));
  for (const q of [1, 2, 3]) {
    const t = turnMesh(m, q);
    for (let f = 0; f < 6; f++) {
      const face = t.quads[f * 60 + 2];
      const c = [0, 1, 2, 3].map((k) => { const v = new DataView(t.quads.buffer, t.quads.byteOffset); return [0, 1, 2].map((a) => v.getInt16(f * 60 + 4 + k * 14 + a * 2, true) / 1024); });
      const axis = [1, 1, 2, 2, 0, 0][face - 1], side = (face - 1) % 2;
      assert.ok(c.every((p) => p[axis] === side), `face ${face} after ${q} turns`);
    }
  }
  assert.deepEqual(corner(turnMesh(m, 2), 2), [1, 0, 1]);
  assert.equal(turnMesh(m, 0), m);
});
