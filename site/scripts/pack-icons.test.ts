import { test } from 'node:test';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { iconOrder, layout, packAll, packIcons, SHEET_BYTES } from './pack-icons.ts';
import { collect } from './version-objects.ts';
import { objectOf } from '../src/lib/versionData.ts';

/** RGBA pixels of a w x h strip, different per seed; noisy ones don't compress (to stay alone). */
function pixels(w: number, h: number, seed: number, noisy = false): Buffer {
  const b = Buffer.alloc(w * h * 4);
  let r = seed * 7919 + 1;
  for (let i = 0; i < b.length; i += 4) {
    r = (r * 1103515245 + 12345) & 0x7fffffff;
    b[i] = noisy ? r & 255 : (seed * 40 + (i >> 6)) & 255;
    b[i + 1] = noisy ? (r >> 8) & 255 : seed * 13;
    b[i + 2] = (i >> 2) % w;
    b[i + 3] = (i >> 2) % 5 === 0 ? 0 : 128 + seed; // some see-through pixels, some half
  }
  return b;
}
const png = (w: number, h: number, seed: number, noisy = false) => sharp(pixels(w, h, seed, noisy), { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();

const ref = (id: string, dmg = 0) => ({ id, dmg, n: 1 });

async function version(dir: string) {
  mkdirSync(join(dir, 'icons'), { recursive: true });
  const icons: Record<string, [number, number, number, boolean?]> = {
    'line.png': [32, 32, 1],
    'q1.png': [32, 96, 2], // three frames
    'q2.png': [64, 128, 3], // lit: colours and a light layer
    'task.png': [32, 32, 4],
    'big.png': [256, 256, 5, true], // over SHEET_BYTES: stays alone
    'recipe.png': [32, 64, 6],
  };
  for (const [name, [w, h, seed, noisy]] of Object.entries(icons)) writeFileSync(join(dir, 'icons', name), await png(w, h, seed, noisy));
  writeFileSync(join(dir, 'items.json'), JSON.stringify({
    format: 1,
    iconDir: 'icons/',
    items: {
      'x:line@0': { n: 'Line', i: 'line.png' },
      'x:q1@0': { n: 'Q1', i: 'q1.png', f: 3, t: [2, 2, 2] },
      'x:q2@0': { n: 'Q2', i: 'q2.png', l: 1 },
      'x:task@0': { n: 'Task', i: 'task.png' },
      'x:task@1': { n: 'Task too', i: 'task.png' },
      'x:big@0': { n: 'Big', i: 'big.png', g: 1 },
      'x:recipe@0': { n: 'Recipe', i: 'recipe.png', f: 2, t: [1, 1] },
      'x:none@0': { n: 'No icon' },
    },
    ore: { ingotTask: ['x:task@0', 'x:task@1'] },
  }));
  writeFileSync(join(dir, 'questbook.json'), JSON.stringify({
    lines: [{ icon: ref('x:line'), quests: [['A', 0, 0, 24, 24], ['B', 30, 0, 24, 24]] }],
    quests: {
      A: { icon: ref('x:q1'), tasks: [{ requiredItems: [{ id: 'x:task', dmg: 0, n: 1, ore: 'ingotTask' }] }] },
      B: { icon: ref('x:q2'), rewards: [{ rewards: [ref('x:big'), ref('x:recipe')] }] },
    },
  }));
  return icons;
}

async function region(file: string, x: number, y: number, w: number, h: number) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const out = Buffer.alloc(w * h * 4);
  for (let r = 0; r < h; r++) data.copy(out, r * w * 4, ((y + r) * info.width + x) * 4, ((y + r) * info.width + x + w) * 4);
  return out;
}

test('icons go in the order pages show them', () => {
  const index = {
    items: { 'a@0': { i: 'line.png' }, 'b@0': { i: 'q.png' }, 'c@0': { i: 't.png' }, 'c@1': { i: 't2.png' }, 'd@0': { i: 'rest.png' }, 'e@0': { i: 'q.png' } },
    ore: { o: ['c@0', 'c@1'] },
  };
  const book = {
    lines: [{ icon: ref('a'), quests: [['Q', 0, 0] as [string, number, number]] }],
    quests: { Q: { icon: ref('b'), tasks: [{ items: [{ id: 'c', dmg: 0, ore: 'o' }, ref('e')] }] } },
  };
  assert.deepEqual(iconOrder(index, book), [['line.png'], ['q.png'], ['t.png', 't2.png'], ['rest.png']]);
  assert.deepEqual(iconOrder(index, null), [['line.png', 'q.png', 't.png', 't2.png', 'rest.png']]);
});

test('strips are laid out in columns without overlapping', () => {
  const icons = [
    { name: 'a', w: 32, h: 96 }, { name: 'b', w: 32, h: 32 }, { name: 'c', w: 64, h: 128 }, { name: 'd', w: 32, h: 64 }, { name: 'e', w: 32, h: 32 },
  ];
  const s = layout(icons);
  assert.equal(s.h, 128);
  const boxes = icons.map((i) => ({ ...i, x: s.at.get(i.name)![0], y: s.at.get(i.name)![1] }));
  for (const a of boxes) {
    assert.ok(a.x + a.w <= s.w && a.y + a.h <= s.h, a.name);
    for (const b of boxes) if (a !== b) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${a.name} ${b.name}`);
  }
  assert.equal(s.w, 64 + 32 + 32); // 64 column, then 32 ones holding 96 + 32 and 64 + 32
});

test('packed icons are pixel for pixel the same, wherever they are written', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pack-'));
  try {
    const data = join(dir, 'data');
    const icons = await version(join(data, 'latest'));
    await version(join(data, 'v/2.9.0'));
    await version(join(data, 'v/2.9.1'));
    const before = Object.fromEntries(await Promise.all(Object.keys(icons).map(async (n) => [n, readFileSync(join(data, 'latest/icons', n))] as const)));
    assert.ok(before['big.png'].length > SHEET_BYTES);
    const log: string[] = [];
    // 2.9.1 is served from R2, so it keeps its own folder.
    await packAll(data, { '2.9.1': 'versions/2.9.1/manifest.x.json' }, (l) => log.push(l));
    assert.ok(!existsSync(join(data, 'latest/icons')) && !existsSync(join(data, 'v/2.9.0/icons')));
    const latest = JSON.parse(readFileSync(join(data, 'latest/items.json'), 'utf8'));
    const own = JSON.parse(readFileSync(join(data, 'v/2.9.1/items.json'), 'utf8'));
    assert.equal(latest.iconDir, '/data/icons/');
    assert.equal(own.iconDir, 'icons/');
    assert.equal(latest.packed, 1);
    // Same icons, same files: the three versions share them.
    assert.deepEqual(own.items, latest.items);
    assert.deepEqual(readdirSync(join(data, 'v/2.9.1/icons')).sort(), readdirSync(join(data, 'icons')).sort());
    // The line icon and big on their own; a sheet for the line's quest icons and one for its quests' items.
    assert.equal(readdirSync(join(data, 'icons')).length, 4, log.join('\n'));
    const it = latest.items;
    assert.equal(it['x:big@0'].x, undefined);
    assert.deepEqual(readFileSync(join(data, 'icons', it['x:big@0'].i)), before['big.png']);
    assert.equal(it['x:q1@0'].i, it['x:q2@0'].i);
    assert.equal(it['x:task@0'].i, it['x:recipe@0'].i);
    assert.notEqual(it['x:q1@0'].i, it['x:task@0'].i);
    assert.equal(it['x:task@0'].i, it['x:task@1'].i);
    assert.equal(it['x:none@0'].i, undefined);
    assert.deepEqual([it['x:q1@0'].f, it['x:q1@0'].t, it['x:q2@0'].l, it['x:big@0'].g], [3, [2, 2, 2], 1, 1]);
    for (const [key, name] of [['x:q1@0', 'q1.png'], ['x:q2@0', 'q2.png'], ['x:task@0', 'task.png'], ['x:line@0', 'line.png'], ['x:recipe@0', 'recipe.png']]) {
      const [w, h] = icons[name];
      const info = it[key];
      assert.equal(info.s ?? w, w, key);
      const want = await region(join(data, 'icons', info.i), info.x ?? 0, info.y ?? 0, w, h);
      const src = await sharp(before[name]).ensureAlpha().raw().toBuffer();
      assert.ok(want.equals(src), key);
    }
    // Packing again changes nothing.
    await packAll(data, {}, () => {});
    assert.deepEqual(JSON.parse(readFileSync(join(data, 'latest/items.json'), 'utf8')), latest);

    // In R2 the version comes out the same from its own folder or the shared one: files go by their names.
    const a = collect(data, '2.9.0'), b = collect(data, '2.9.1');
    assert.equal(a.manifest.files['items.json'], b.manifest.files['items.json']);
    assert.deepEqual([...a.objects.keys()].sort(), [...b.objects.keys()].sort());
    assert.equal(objectOf(a.manifest, `icons/${it['x:q1@0'].i}`), it['x:q1@0'].i);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('icon files with the same bytes are packed once, and each item still draws its own picture', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pack-'));
  try {
    const still = await png(32, 32, 1), moving = await png(32, 96, 2), other = await png(32, 64, 3), big = await png(256, 256, 4, true);
    const short = await png(32, 64, 5);
    const write = (from: string, files: Record<string, Buffer>) => {
      mkdirSync(from);
      for (const [n, b] of Object.entries(files)) writeFileSync(join(from, n), b);
    };
    const from = join(dir, 'in');
    write(from, {
      'still-b.png': still, 'still-a.PNG': still, 'moving.png': moving, 'lit.png': moving, 'other.png': other,
      'big-1.png': big, 'big-2.png': big, 'short-1.png': short, 'short-2.png': short,
    });
    type Info = { i?: string; x?: number; y?: number; s?: number; f?: number; l?: number; t?: number[]; g?: number };
    const items: Record<string, Info> = {
      'a@0': { i: 'still-b.png' }, 'b@0': { i: 'still-a.PNG', g: 1 },
      'c@0': { i: 'moving.png', f: 3, t: [2, 2, 2] }, 'd@0': { i: 'lit.png', f: 2, l: 1, t: [5, 1] }, // the same three layers, used differently
      'e@0': { i: 'other.png', f: 2, t: [1, 1] },
      'f@0': { i: 'big-1.png' }, 'g@0': { i: 'big-2.png', g: 1 },
      'h@0': { i: 'short-1.png' }, 'i@0': { i: 'short-2.png', f: 3, t: [1, 1, 1] }, // only the second asks for more than is drawn
      'j@0': { i: 'gone.png' },
    };
    const was = structuredClone(items);
    const p = await packIcons({ items }, null, from, join(dir, 'out'));
    assert.equal(p.icons, 5);
    assert.equal(p.sheets, 1);
    assert.equal(p.alone, 2);
    assert.deepEqual(p.warnings, ["short-1.png: 32x64 can't hold its 3 layers, kept on its own"]);
    assert.equal(readdirSync(join(dir, 'out')).length, 3);
    const place = ({ i, x, y, s }: Info) => ({ i, x, y, s });
    for (const [a, b] of ['ab', 'cd', 'fg', 'hi']) assert.deepEqual(place(items[`${a}@0`]), place(items[`${b}@0`]), a + b);
    assert.notDeepEqual(place(items['a@0']), place(items['c@0']));
    assert.equal(items['j@0'].i, undefined);
    for (const [k, info] of Object.entries(items)) {
      for (const m of ['f', 'l', 't', 'g'] as const) assert.deepEqual(info[m], was[k][m], k);
      if (!info.i) continue;
      const src = await sharp(join(from, was[k].i!)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const { width: w, height: h } = src.info;
      assert.equal(info.s ?? w, w, k);
      assert.ok((await region(join(dir, 'out', info.i), info.x ?? 0, info.y ?? 0, w, h)).equals(src.data), k);
    }
    // Other names for the same pictures give the same files and places.
    const from2 = join(dir, 'in2');
    write(from2, { 'z.png': still, 'y.png': moving, 'x.png': other, 'w.png': big, 'v.png': short });
    const names: Record<string, string> = { a: 'z', b: 'z', c: 'y', d: 'y', e: 'x', f: 'w', g: 'w', h: 'v', i: 'v' };
    const renamed = Object.fromEntries(Object.entries(was).map(([k, info]) => [k, { ...info, i: `${names[k[0]] ?? 'gone'}.png` }]));
    await packIcons({ items: renamed }, null, from2, join(dir, 'out2'));
    assert.deepEqual(renamed, items);
    assert.deepEqual(readdirSync(join(dir, 'out2')).sort(), readdirSync(join(dir, 'out')).sort());
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('odd icons stay their own file with a warning instead of failing or drawing a neighbour', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pack-'));
  try {
    const from = join(dir, 'in'), to = join(dir, 'out');
    mkdirSync(from);
    const files: Record<string, Buffer> = {
      'ok1.png': await png(32, 32, 1),
      'ok2.png': await png(32, 64, 2),
      'grey.png': await sharp(Buffer.alloc(32 * 32, 90), { raw: { width: 32, height: 32, channels: 1 } }).png().toBuffer(),
      'deep.png': await sharp(pixels(32, 32, 3), { raw: { width: 32, height: 32, channels: 4 } }).toColourspace('rgb16').png().toBuffer(),
      'short.png': await png(32, 64, 4), // three frames named, two drawn
      'unlit.png': await png(32, 32, 5), // lit, but no light layer
      'ragged.png': await png(32, 40, 6),
      'fake.png': Buffer.from('not a png at all, long enough to read a header'),
    };
    const good = await png(32, 32, 7);
    files['broken.png'] = Buffer.concat([good.subarray(0, 40), Buffer.alloc(good.length - 40)]); // header fine, data not
    for (const [n, b] of Object.entries(files)) writeFileSync(join(from, n), b);
    const items: Record<string, { i: string; f?: number; l?: number; x?: number; s?: number }> = {
      'a@0': { i: 'ok1.png' }, 'b@0': { i: 'grey.png' }, 'c@0': { i: 'deep.png' }, 'd@0': { i: 'short.png', f: 3 },
      'e@0': { i: 'unlit.png', l: 1 }, 'f@0': { i: 'ragged.png' }, 'g@0': { i: 'fake.png' }, 'h@0': { i: 'broken.png' },
      'i@0': { i: 'ok2.png', f: 2 },
    };
    const index = { items };
    const p = await packIcons(index, null, from, to);
    const odd = ['grey.png', 'deep.png', 'short.png', 'unlit.png', 'ragged.png', 'fake.png', 'broken.png'];
    assert.equal(p.warnings.length, odd.length, p.warnings.join('\n'));
    for (const n of odd) assert.ok(p.warnings.some((w) => w.startsWith(`${n}: `)), n);
    for (const info of Object.values(items)) {
      const src = Object.keys(files).find((n) => sha(files[n]) === sha(readFileSync(join(to, info.i))));
      if (src && odd.includes(src)) assert.equal(info.x, undefined, src); // whole file, as it was
    }
    // The good ones still share a sheet.
    assert.equal(items['a@0'].i, items['i@0'].i);
    assert.equal(items['a@0'].s, 32);
    assert.equal(p.sheets, 1);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('the sheet pixel cap counts the padding of short strips beside tall ones', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pack-'));
  try {
    const from = join(dir, 'in');
    mkdirSync(from);
    const solid = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 4, background: { r: 9, g: 9, b: 9, alpha: 1 } } }).png().toBuffer();
    writeFileSync(join(from, 'tall.png'), await solid(32, 16384)); // 0.5 Mpx of icon, 16384 rows
    writeFileSync(join(from, 'wide.png'), await solid(256, 256)); // beside it: a 256 x 16384 column
    writeFileSync(join(from, 'small.png'), await solid(32, 32));
    const items = { 'a@0': { i: 'tall.png', f: 512 }, 'b@0': { i: 'wide.png' }, 'c@0': { i: 'small.png' } } as Record<string, { i: string; f?: number; x?: number }>;
    const p = await packIcons({ items }, null, from, join(dir, 'out'));
    assert.deepEqual(p.warnings, []);
    assert.equal(items['a@0'].x, undefined); // its own file: the next icon would make the sheet too big
    assert.equal(items['b@0'].i, items['c@0'].i);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('a run stopped while swapping a moved version\'s icons is finished or undone on the next run', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pack-'));
  try {
    const clean = join(dir, 'clean'), data = join(dir, 'data');
    await version(join(clean, 'v/2.9.1'));
    cpSync(clean, data, { recursive: true });
    const moved = { '2.9.1': 'versions/2.9.1/manifest.x.json' };
    await packAll(clean, moved, () => {});
    const want = readFileSync(join(clean, 'v/2.9.1/items.json'), 'utf8');
    const v = join(data, 'v/2.9.1');
    // Stopped after the old icons moved aside and before items.json was swapped in.
    renameSync(join(v, 'icons'), join(v, 'icons.old'));
    mkdirSync(join(v, 'icons'));
    writeFileSync(join(v, 'icons', 'partial.png'), 'x');
    writeFileSync(join(v, 'items.json.packed'), '{}');
    mkdirSync(join(v, 'icons.packed'));
    await packAll(data, moved, () => {});
    assert.equal(readFileSync(join(v, 'items.json'), 'utf8'), want);
    assert.deepEqual(readdirSync(v).sort(), readdirSync(join(clean, 'v/2.9.1')).sort());
    assert.deepEqual(readdirSync(join(v, 'icons')).sort(), readdirSync(join(clean, 'v/2.9.1/icons')).sort());
    // Stopped after items.json was swapped in: only the old icons are left to remove.
    mkdirSync(join(v, 'icons.old'));
    await packAll(data, moved, () => {});
    assert.ok(!existsSync(join(v, 'icons.old')));
    assert.equal(readFileSync(join(v, 'items.json'), 'utf8'), want);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

const sha = (b: Buffer) => createHash('sha1').update(b).digest('hex');
