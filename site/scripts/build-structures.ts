// Turns the exporter's structures/ into the site's 3D data: index.json, one file per structure, mesh bundles shared by
// all structures and items (each mesh once), the sprite sheets and sprites.json. Everything but index.json is named by
// its content. Kept-out sprites stay a colour only; one with pixels stops the build. Latest only.
// A structure's file is the exporter's, with "meshes" (one bundle) replaced by "bundles" (names) and "meshAt"
// (bundle, mesh per local mesh index, flat), so its shapes' "mesh" and "meshSet" keep their numbers.
// The guide's scene files (.snbt) come as structures too, listed apart under "scenes" by the sha1 of their bytes.
// Usage: node scripts/build-structures.ts <structures dir> <out dir> [--summary]

import { createHash } from 'node:crypto';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { firstLine, kb } from './book-data.ts';

export const FORMAT = 'nh-quest-editor.site.structures.v1';
const SOURCE_FORMAT = 'nh-quest-editor.structures.v1';
const MAGIC = 'NHM1';
const QUAD = 60;
const NONE = 0xffff;
const UNIT = 1024;
/** Bundles are filled to about this many bytes. */
export const BUNDLE_BYTES = 64 * 1024;
/** Sprite namespaces whose art stays out: the exporter's ThaumRights.LEFT_OUT ids, lower-case, and MeshFiles.DOMAINS. */
export const KEPT_OUT = ['thaumcraft', 'automagy', 'railcraft', 'extrautilities', 'taintedmagic', 'extrautils'];

const sha = (b: Buffer | string, n = 16) => createHash('sha1').update(b).digest('hex').slice(0, n);
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** One mesh: its quads with the sprite field zeroed, the sprite id of each quad (null: none) and a key by content. */
export interface Mesh { key: string; quads: Buffer; sprites: (string | null)[] }

export function readBundle(b: Buffer): Mesh[] {
  if (b.length < 8 || b.toString('latin1', 0, 4) !== MAGIC) throw new Error('not a mesh bundle');
  const ns = b.readUInt16LE(4), nm = b.readUInt16LE(6);
  let o = 8;
  const ids: string[] = [];
  for (let i = 0; i < ns; i++, o += 8) ids.push(b.toString('hex', o, o + 8));
  const counts: number[] = [];
  for (let i = 0; i < nm; i++, o += 4) counts.push(b.readUInt32LE(o));
  if (b.length - o !== counts.reduce((a, c) => a + c, 0) * QUAD) throw new Error("a bundle's quads don't fill it");
  return counts.map((c) => {
    const quads = Buffer.from(b.subarray(o, o + c * QUAD));
    o += c * QUAD;
    const sprites = Array.from({ length: c }, (_, k) => {
      const s = quads.readUInt16LE(k * QUAD);
      if (s !== NONE && s >= ns) throw new Error('a quad names a sprite outside its bundle');
      quads.writeUInt16LE(0, k * QUAD);
      return s === NONE ? null : ids[s];
    });
    return { key: sha(Buffer.concat([quads, Buffer.from(JSON.stringify(sprites))]), 40), quads, sprites };
  });
}

/** The exporter's bundle layout, sprites in the order the meshes first use them. */
export function writeBundle(meshes: Mesh[]): Buffer {
  const ids = new Map<string, number>();
  for (const m of meshes) for (const s of m.sprites) if (s !== null && !ids.has(s)) ids.set(s, ids.size);
  if (ids.size >= NONE || meshes.length > NONE) throw new Error('too many sprites or meshes in one bundle');
  const head = Buffer.alloc(8 + 8 * ids.size + 4 * meshes.length);
  head.write(MAGIC, 0, 'latin1');
  head.writeUInt16LE(ids.size, 4);
  head.writeUInt16LE(meshes.length, 6);
  let o = 8;
  for (const id of ids.keys()) o += head.write(id, o, 'hex');
  for (const m of meshes) o = head.writeUInt32LE(m.sprites.length, o);
  const bodies = meshes.map((m) => {
    const q = Buffer.from(m.quads);
    m.sprites.forEach((s, k) => q.writeUInt16LE(s === null ? NONE : ids.get(s)!, k * QUAD));
    return q;
  });
  return Buffer.concat([head, ...bodies]);
}

/** box: the exporter's stand-in for a block that drew nothing; flat: shapes without a texture (a renderer's, through feedback). */
export function kindOf(m: Mesh): 'box' | 'flat' | 'drawn' {
  if (m.sprites.every((s) => s !== null)) return 'drawn';
  if (m.sprites.length !== 6 || m.sprites.some((s) => s !== null)) return 'flat';
  const faces = new Set<number>();
  for (let k = 0; k < 6; k++) {
    faces.add(m.quads[k * QUAD + 2]);
    for (let v = 0; v < 4; v++) for (let a = 0; a < 3; a++) {
      const x = m.quads.readInt16LE(k * QUAD + 4 + v * 14 + a * 2);
      if (x !== 0 && x !== UNIT) return 'flat';
    }
  }
  return faces.size === 6 && !faces.has(0) ? 'box' : 'flat';
}

// ---------------------------------------------------------------- shapes

type Shape = { tier?: number; as?: number; from?: number; blocks?: string; set?: string; mesh?: string; meshSet?: string };
const NO_MESH = 0xffff;

function u16s(b64: string, signed: (i: number) => boolean, per: number): number[] {
  const b = Buffer.from(b64, 'base64');
  if (b.length % (2 * per)) throw new Error('a shape has broken blocks');
  return Array.from({ length: b.length / 2 }, (_, i) => (signed(i) ? b.readInt16LE(i * 2) : b.readUInt16LE(i * 2)));
}
const pos = (x: number, y: number, z: number) => `${x},${y},${z}`;

/** Shape i's blocks as [x, y, z, palette, mesh] in y, z, x order, following "as" and "from". */
export function blocksOf(shapes: Shape[], i: number, known = new Map<number, number[][]>()): number[][] {
  let got = known.get(i);
  if (!got) known.set(i, (got = resolveShape(shapes, i, known)));
  return got;
}

function resolveShape(shapes: Shape[], i: number, known: Map<number, number[][]>): number[][] {
  const s = shapes[i];
  const earlier = (ref: number) => {
    if (!(ref >= 0 && ref < i)) throw new Error(`shape ${i} refers to ${ref}`);
    return blocksOf(shapes, ref, known);
  };
  if (s.as !== undefined) return earlier(s.as);
  if (s.blocks !== undefined) {
    const v = u16s(s.blocks, (k) => k % 5 < 3, 5);
    const mesh = s.mesh ? u16s(s.mesh, () => false, 1) : [];
    return Array.from({ length: v.length / 5 }, (_, k) => [v[k * 5], v[k * 5 + 1], v[k * 5 + 2], v[k * 5 + 3], mesh[k] ?? NO_MESH]);
  }
  if (s.from === undefined || s.set === undefined) throw new Error(`shape ${i} has no blocks`);
  const all = new Map(earlier(s.from).map((b) => [pos(b[0], b[1], b[2]), [...b]]));
  const set = u16s(s.set, (k) => k % 5 < 3, 5);
  for (let k = 0; k < set.length; k += 5) {
    const at = pos(set[k], set[k + 1], set[k + 2]);
    all.set(at, [set[k], set[k + 1], set[k + 2], set[k + 3], all.get(at)?.[4] ?? NO_MESH]);
  }
  const ms = s.meshSet ? u16s(s.meshSet, (k) => k % 4 < 3, 4) : [];
  for (let k = 0; k < ms.length; k += 4) {
    const b = all.get(pos(ms[k], ms[k + 1], ms[k + 2]));
    if (b) b[4] = ms[k + 3];
  }
  return [...all.values()].sort((a, b) => a[1] - b[1] || a[2] - b[2] || a[0] - b[0]);
}

// ---------------------------------------------------------------- build

interface Palette { item?: string; block: string; meta: number }
interface Structure { palette: Palette[]; shapes: Shape[]; meshes?: string; [k: string]: unknown }
interface Sprite { name?: string; w: number; h: number; avg: string; withheld?: string; sheet?: number; [k: string]: unknown }

export interface Stats {
  structures: number;
  scenes: number;
  shapes: number;
  blocks: number;
  meshes: number;
  /** Mesh bytes as the export had them (bundle per structure) and as written. */
  bundlesIn: [files: number, bytes: number];
  bundlesOut: [files: number, bytes: number];
  /** Per view: bundles and their bytes, median, p90, max. */
  view: { bundles: number[]; bytes: number[] };
  sprites: number;
  withheld: Record<string, number>;
  sheets: number;
  /** Block -> [blocks over all shapes, structures]: boxes (drew nothing) and shapes without texture. */
  boxes: Record<string, [number, number]>;
  flat: Record<string, [number, number]>;
  /** Candidates (items.json) that are boxes. */
  boxItems: string[];
  files: Record<string, number>;
}

const quantiles = (list: number[]) => {
  const s = [...list].sort((a, b) => a - b), at = (p: number) => s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? 0;
  return [at(0.5), at(0.9), s[s.length - 1] ?? 0];
};

export function buildStructures(src: string, out: string): Stats {
  const readJson = <T>(name: string): T => JSON.parse(readFileSync(join(src, name), 'utf8')) as T;
  const index = readJson<{ format: string; versions?: unknown; items?: string; sprites?: string; structures: { id: string; item: string; file: string }[]; scenes?: { id: string; sha1: string; file: string }[] }>('index.json');
  if (index.format !== SOURCE_FORMAT) throw new Error(`unknown structures format ${index.format}`);
  if (!index.items || !index.sprites) throw new Error('the export has no block geometry');
  const stats: Stats = {
    structures: 0, scenes: 0, shapes: 0, blocks: 0, meshes: 0, bundlesIn: [0, 0], bundlesOut: [0, 0], view: { bundles: [], bytes: [] },
    sprites: 0, withheld: {}, sheets: 0, boxes: {}, flat: {}, boxItems: [], files: {},
  };

  // Every mesh once, with the structures that use it.
  const meshes = new Map<string, Mesh>();
  const users = new Map<string, number[]>();
  const itemOf = new Map<string, string>();
  const readCache = new Map<string, Mesh[]>();
  const bundle = (name: string) => {
    if (!/^meshes\/[0-9a-f]{16}\.bin$/.test(name)) throw new Error(`odd bundle name ${name}`);
    let got = readCache.get(name);
    if (!got) {
      const b = readFileSync(join(src, name));
      if (`meshes/${sha(b)}.bin` !== name) throw new Error(`${name} doesn't match its bytes`);
      got = readBundle(b);
      readCache.set(name, got);
      stats.bundlesIn[0]++;
      stats.bundlesIn[1] += b.length;
    }
    for (const m of got) if (!meshes.has(m.key)) meshes.set(m.key, m);
    return got;
  };
  const all = [...index.structures, ...(index.scenes ?? []).map(({ id, sha1, file }) => ({ id, item: '', file, sha1 }))];
  const structures = all.map(({ id, item, file, ...more }, n) => {
    const s = readJson<Structure>(file);
    const local = s.meshes ? bundle(s.meshes).map((m) => m.key) : [];
    for (const k of new Set(local)) (users.get(k) ?? users.set(k, []).get(k)!).push(n);
    return { id, item, s, local, sha1: (more as { sha1?: string }).sha1 };
  });
  const items = readJson<{ bundles: string[]; items: Record<string, [number, number]> }>(index.items);
  const itemKeys = Object.fromEntries(Object.entries(items.items).sort(([a], [b]) => compare(a, b)).map(([key, [b, m]]) => {
    if (!items.bundles[b]) throw new Error(`item ${key} is in a bundle that isn't listed`);
    const got = bundle(items.bundles[b])[m];
    if (!got) throw new Error(`item ${key} has no mesh`);
    if (!itemOf.has(got.key)) itemOf.set(got.key, key);
    return [key, got.key];
  }));

  // First used first, so a structure's meshes sit together; meshes only of candidates last, by item.
  const order = [...meshes.keys()].sort((a, b) => {
    const ua = users.get(a), ub = users.get(b);
    if (ua && ub) return ua[0] - ub[0] || compare(ua.join(), ub.join()) || compare(a, b);
    if (ua || ub) return ua ? -1 : 1;
    return compare(itemOf.get(a) ?? '', itemOf.get(b) ?? '') || compare(a, b);
  });
  const groups: Mesh[][] = [];
  let group: Mesh[] = [], size = 0;
  for (const k of order) {
    const m = meshes.get(k)!;
    if (group.length && size + m.quads.length > BUNDLE_BYTES) {
      groups.push(group);
      group = [];
      size = 0;
    }
    group.push(m);
    size += m.quads.length;
  }
  if (group.length) groups.push(group);
  stats.meshes = meshes.size;

  rmSync(out, { recursive: true, force: true });
  for (const d of ['s', 'meshes', 'sprites', 'items', 'uses']) mkdirSync(join(out, d), { recursive: true });
  const save = (name: string, data: Buffer) => {
    writeFileSync(join(out, name), data);
    stats.files[name] = data.length;
  };
  const json = (dir: string, data: unknown) => {
    const b = Buffer.from(JSON.stringify(data));
    const name = `${dir}/${sha(b)}.json`;
    save(name, b);
    return name;
  };
  const at = new Map<string, [number, number]>();
  const names = groups.map((g, i) => {
    const b = writeBundle(g);
    const name = `meshes/${sha(b)}.bin`;
    save(name, b);
    stats.bundlesOut[0]++;
    stats.bundlesOut[1] += b.length;
    g.forEach((m, j) => at.set(m.key, [i, j]));
    return name;
  });

  const count = (to: Record<string, [number, number]>, key: string, n: number) => {
    const c = (to[key] ??= [0, 0]);
    c[0] += n;
    c[1]++;
  };
  const list = structures.map(({ id, item, s, local, sha1 }) => {
    const used = [...new Set(local.map((k) => at.get(k)![0]))].sort((a, b) => a - b);
    const bundles = used.map((i) => names[i]);
    const meshAt = local.flatMap((k) => [used.indexOf(at.get(k)![0]), at.get(k)![1]]);
    const kinds: Record<string, Record<string, number>> = { box: {}, flat: {} };
    const known = new Map<number, number[][]>();
    for (let i = 0; i < s.shapes.length; i++) {
      stats.shapes++;
      for (const [, , , p, m] of blocksOf(s.shapes, i, known)) {
        stats.blocks++;
        const entry = s.palette[p];
        if (!entry) throw new Error(`${id}: a block outside the palette`);
        if (m === NO_MESH) continue;
        if (m >= local.length) throw new Error(`${id}: a block names mesh ${m} of ${local.length}`);
        const kind = kindOf(meshes.get(local[m])!);
        if (kind === 'drawn') continue;
        const key = entry.item ?? `${entry.block}@${entry.meta}`;
        kinds[kind][key] = (kinds[kind][key] ?? 0) + 1;
      }
    }
    for (const kind of ['box', 'flat'] as const) for (const [key, n] of Object.entries(kinds[kind])) count(kind === 'box' ? stats.boxes : stats.flat, key, n);
    const { meshes: _, ...rest } = s;
    const file = json('s', local.length ? { ...rest, bundles, meshAt } : rest);
    if (local.length) {
      stats.view.bundles.push(bundles.length);
      stats.view.bytes.push(bundles.reduce((a, n) => a + stats.files[n], 0));
    }
    if (sha1 === undefined) stats.structures++;
    else stats.scenes++;
    return { id, item, file, sha1 };
  });
  const scenes = list.filter((e) => e.sha1 !== undefined).map(({ sha1, file }) => ({ sha1: sha1!, file }));

  const usesFile = json('uses', usesOf(structures.filter((e) => e.sha1 === undefined)));

  const usedBundles: number[] = [];
  const itemsOut = Object.fromEntries(Object.entries(itemKeys).map(([key, k]) => {
    const [b, m] = at.get(k)!;
    if (!usedBundles.includes(b)) usedBundles.push(b);
    if (kindOf(meshes.get(k)!) === 'box') stats.boxItems.push(key);
    return [key, [b, m]];
  }));
  usedBundles.sort((a, b) => a - b);
  const itemsFile = json('items', {
    bundles: usedBundles.map((b) => names[b]),
    items: Object.fromEntries(Object.entries(itemsOut).map(([key, [b, m]]) => [key, [usedBundles.indexOf(b), m]])),
  });

  // Sprites: every one a mesh uses, without names; kept-out ones as their colour only.
  const spritesIn = readJson<{ sheets: string[]; sprites: Record<string, Sprite> }>(index.sprites);
  const wanted = new Set<string>();
  for (const m of meshes.values()) for (const s of m.sprites) if (s !== null) wanted.add(s);
  const sheets: string[] = [];
  const sheetOf = new Map<number, number>();
  const sprites: Record<string, Sprite> = {};
  for (const id of [...wanted].sort(compare)) {
    const sp = spritesIn.sprites[id];
    if (!sp) throw new Error(`a mesh uses sprite ${id}, which sprites.json lacks`);
    const { name, ...rest } = sp;
    const domain = (name ?? '').includes(':') ? name!.split(':')[0].toLowerCase() : 'minecraft';
    if (sp.withheld !== undefined) {
      if (sp.sheet !== undefined) throw new Error(`withheld sprite ${id} is on a sheet`);
      stats.withheld[sp.withheld] = (stats.withheld[sp.withheld] ?? 0) + 1;
      sprites[id] = { w: sp.w, h: sp.h, avg: sp.avg, withheld: sp.withheld };
      continue;
    }
    if (KEPT_OUT.includes(domain)) throw new Error(`sprite ${id} of ${domain} has pixels`);
    if (sp.sheet === undefined || !spritesIn.sheets[sp.sheet]) throw new Error(`sprite ${id} is on no sheet`);
    if (!sheetOf.has(sp.sheet)) {
      const from = spritesIn.sheets[sp.sheet];
      const b = readFileSync(join(src, from));
      if (!/^sprites\/[0-9a-f]{16}\.png$/.test(from) || `sprites/${sha(b)}.png` !== from) throw new Error(`${from} doesn't match its bytes`);
      copyFileSync(join(src, from), join(out, from));
      stats.files[from] = b.length;
      sheetOf.set(sp.sheet, sheets.length);
      sheets.push(from);
    }
    sprites[id] = { ...rest, sheet: sheetOf.get(sp.sheet)! };
  }
  stats.sprites = Object.keys(sprites).length;
  stats.sheets = sheets.length;
  const spritesFile = json('sprites', { sheets, sprites });

  const indexOut = Buffer.from(JSON.stringify({ format: FORMAT, versions: index.versions, items: itemsFile, sprites: spritesFile, uses: usesFile, structures: list.filter((e) => e.sha1 === undefined).map(({ id, item, file }) => ({ id, item, file })), ...(scenes.length ? { scenes } : {}) }));
  // Last: the 3D data is there once this is.
  save('index.json', indexOut);
  return stats;
}

/** An item key as NEI writes it: a candidate without meta is meta 0. */
export const neiKey = (key: string) => (key.includes('@') ? key : `${key}@0`);

/** NEI usages: every block a structure accepts (its own and its elements' candidates) -> structure numbers, the controller left out. */
export function usesOf(list: { item: string; s: { palette: Palette[]; elements?: unknown } }[]): Record<string, number[]> {
  const out = new Map<string, number[]>();
  list.forEach(({ item, s }, n) => {
    const keys = new Set<string>();
    for (const p of s.palette) keys.add(neiKey(p.item ?? `${p.block}@${p.meta}`));
    for (const e of (s.elements ?? []) as { tiers?: string[]; cand?: string[] }[]) for (const k of [...(e.tiers ?? []), ...(e.cand ?? [])]) keys.add(neiKey(k));
    keys.delete(neiKey(item));
    for (const k of keys) (out.get(k) ?? out.set(k, []).get(k)!).push(n);
  });
  return Object.fromEntries([...out].sort(([a], [b]) => compare(a, b)));
}

const top = (counts: Record<string, [number, number]>, n: number) => Object.entries(counts).sort(([a, x], [b, y]) => y[0] - x[0] || compare(a, b)).slice(0, n)
  .map(([k, [blocks, in_]]) => `${k} ${blocks} (${in_})`).join(', ');
const total = (counts: Record<string, [number, number]>) => Object.values(counts).reduce((a, [n]) => a + n, 0);
const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MiB`;

export function report(s: Stats, all = false): string {
  const sizes = Object.entries(s.files), sum = (re: RegExp) => sizes.filter(([n]) => re.test(n)).reduce((a, [, b]) => a + b, 0);
  const [vb, vb90, vbMax] = quantiles(s.view.bundles), [vs, vs90, vsMax] = quantiles(s.view.bytes);
  const n = all ? Infinity : 12;
  return [
    `**Structures (3D)**: ${s.structures} structures, ${s.scenes} guide scenes, ${s.shapes} shapes, ${s.blocks} blocks; ${sizes.length} files, ${mb(sum(/./))} ` +
      `(s/ ${mb(sum(/^s\//))}, ${s.bundlesOut[0]} mesh bundles ${mb(s.bundlesOut[1])} for ${s.meshes} meshes, exported as ${s.bundlesIn[0]} ${mb(s.bundlesIn[1])}; ` +
      `${s.sheets} sheets ${mb(sum(/^sprites\/.*\.png$/))}, sprites ${kb(sum(/^sprites\/.*\.json$/))}, items ${kb(sum(/^items\//))}, uses ${kb(sum(/^uses\//))}).`,
    `- A view: ${vb} bundles, ${kb(vs)} (p90 ${vb90}, ${kb(vs90)}; most ${vbMax}, ${kb(vsMax)}).`,
    `- ${s.sprites} sprites, ${Object.values(s.withheld).reduce((a, b) => a + b, 0)} as a colour only (${Object.entries(s.withheld).map(([m, c]) => `${m} ${c}`).join(', ') || 'none'}).`,
    `- Boxes (drew nothing): ${total(s.boxes)} blocks of ${Object.keys(s.boxes).length} kinds, blocks (structures): ${top(s.boxes, n) || 'none'}.`,
    `- Shapes without texture (renderers): ${total(s.flat)} blocks of ${Object.keys(s.flat).length} kinds: ${top(s.flat, n) || 'none'}.`,
    `- Candidates that are boxes: ${s.boxItems.length}${s.boxItems.length ? `: ${s.boxItems.slice(0, n).join(', ')}` : ''}.`,
  ].join('\n');
}

function main(argv: string[]) {
  const summary = argv.includes('--summary');
  const [src, out] = argv.filter((a) => !a.startsWith('--'));
  if (!src || !out) {
    console.error('Usage: node scripts/build-structures.ts <structures dir> <out dir> [--summary]');
    process.exit(2);
  }
  const say = (text: string) => {
    if (summary && process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n\n');
  };
  const dest = resolve(out), tmp = `${dest}.tmp`;
  try {
    if (!existsSync(join(resolve(src), 'index.json'))) throw new Error('the game data has no structures');
    const s = buildStructures(resolve(src), tmp);
    rmSync(dest, { recursive: true, force: true });
    mkdirSync(dirname(dest), { recursive: true });
    renameSync(tmp, dest);
    console.log(report(s, true));
    say(report(s));
  } catch (e) {
    // The site keeps its block lists; only the 3D data is left out.
    rmSync(tmp, { recursive: true, force: true });
    rmSync(dest, { recursive: true, force: true });
    console.error(e);
    console.log(`::warning title=No 3D structures::${firstLine(e)}`);
    say(`**Structures (3D)**: not built, so the site has none. ${firstLine(e)}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
