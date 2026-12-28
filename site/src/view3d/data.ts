// The site's structure files (data/latest/structures, scripts/build-structures.ts): parsing without a browser.

export const UNIT = 1024;
export const QUAD = 60;
export const NONE = 0xffff;

export interface PaletteEntry { item?: string; block: string; meta: number }
export interface ShapeDef { tier?: number; ch?: Record<string, number>; as?: number; from?: number; blocks?: string; set?: string; mesh?: string; meshSet?: string }
export interface ElementDef { hatch?: number; ch?: string[]; tiers?: string[]; cand?: string[] }
export interface StructureFile {
  tiers?: number;
  channels?: Record<string, { min?: number; max: number; shape: boolean }>;
  palette: PaletteEntry[];
  shapes: ShapeDef[];
  elements?: ElementDef[];
  hints?: Record<string, string>;
  bundles?: string[];
  meshAt?: number[];
}
export interface StructureIndex {
  format: string;
  items: string;
  sprites: string;
  structures: { id: string; item: string; file: string }[];
  /** The guide's scene files, by the sha1 of their bytes. */
  scenes?: { sha1: string; file: string }[];
}
export interface SpriteInfo {
  w: number; h: number; avg: string;
  sheet?: number; x?: number; y?: number;
  frames?: number; cols?: number; ticks?: number; anim?: [number, number][];
  withheld?: string;
}
export interface SpritesFile { sheets: string[]; sprites: Record<string, SpriteInfo> }

/** One block: position, palette entry, element (NONE: none) and local mesh (NONE: none). */
export interface Block { x: number; y: number; z: number; palette: number; element: number; mesh: number }

/** A bundle's mesh: its quads (60 bytes each, as in the file) and the sprite id of each (null: none). */
export interface Mesh { quads: Uint8Array; sprites: (string | null)[] }

export function readBundle(buf: ArrayBuffer | Uint8Array): Mesh[] {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < 8 || String.fromCharCode(b[0], b[1], b[2], b[3]) !== 'NHM1') throw new Error('not a mesh bundle');
  const ns = v.getUint16(4, true), nm = v.getUint16(6, true);
  let o = 8;
  const ids: string[] = [];
  for (let i = 0; i < ns; i++, o += 8) ids.push(Array.from(b.subarray(o, o + 8), (x) => x.toString(16).padStart(2, '0')).join(''));
  const counts: number[] = [];
  for (let i = 0; i < nm; i++, o += 4) counts.push(v.getUint32(o, true));
  if (b.length - o !== counts.reduce((a, c) => a + c, 0) * QUAD) throw new Error("a bundle's quads don't fill it");
  return counts.map((c) => {
    const quads = b.subarray(o, o + c * QUAD);
    const sprites = Array.from({ length: c }, (_, k) => {
      const s = v.getUint16(o + k * QUAD, true);
      if (s !== NONE && s >= ns) throw new Error('a quad names a sprite outside its bundle');
      return s === NONE ? null : ids[s];
    });
    o += c * QUAD;
    return { quads, sprites };
  });
}

function base64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Little-endian 16-bit numbers, `per` to a record, the first `signed` of each signed. */
function words(b64: string, per: number, signed: number): number[] {
  const b = base64(b64);
  if (b.length % (2 * per)) throw new Error('a shape has broken blocks');
  const v = new DataView(b.buffer);
  return Array.from({ length: b.length / 2 }, (_, i) => (i % per < signed ? v.getInt16(i * 2, true) : v.getUint16(i * 2, true)));
}

const key = (x: number, y: number, z: number) => `${x},${y},${z}`;

/** Shape i's blocks, following "as" and "from" (StructureFiles.blocksOf), in y, z, x order. */
export function blocksOf(shapes: ShapeDef[], i: number, known = new Map<number, Block[]>()): Block[] {
  let got = known.get(i);
  if (!got) known.set(i, (got = resolve(shapes, i, known)));
  return got;
}

function resolve(shapes: ShapeDef[], i: number, known: Map<number, Block[]>): Block[] {
  const s = shapes[i];
  if (!s) throw new Error(`no shape ${i}`);
  const earlier = (ref: number) => {
    if (!(ref >= 0 && ref < i)) throw new Error(`shape ${i} refers to ${ref}`);
    return blocksOf(shapes, ref, known);
  };
  if (s.as !== undefined) return earlier(s.as);
  if (s.blocks !== undefined) {
    const v = words(s.blocks, 5, 3);
    const mesh = s.mesh ? words(s.mesh, 1, 0) : [];
    return Array.from({ length: v.length / 5 }, (_, k) => ({
      x: v[k * 5], y: v[k * 5 + 1], z: v[k * 5 + 2], palette: v[k * 5 + 3], element: v[k * 5 + 4], mesh: mesh[k] ?? NONE,
    }));
  }
  if (s.from === undefined || s.set === undefined) throw new Error(`shape ${i} has no blocks`);
  const all = new Map(earlier(s.from).map((b) => [key(b.x, b.y, b.z), { ...b }]));
  const set = words(s.set, 5, 3);
  for (let k = 0; k < set.length; k += 5) {
    const at = key(set[k], set[k + 1], set[k + 2]);
    all.set(at, { x: set[k], y: set[k + 1], z: set[k + 2], palette: set[k + 3], element: set[k + 4], mesh: all.get(at)?.mesh ?? NONE });
  }
  const ms = s.meshSet ? words(s.meshSet, 4, 3) : [];
  for (let k = 0; k < ms.length; k += 4) {
    const b = all.get(key(ms[k], ms[k + 1], ms[k + 2]));
    if (b) b.mesh = ms[k + 3];
  }
  return [...all.values()].sort((a, b) => a.y - b.y || a.z - b.z || a.x - b.x);
}

/** A shape to pick: its index and what sets it apart (tier, shape channels). */
export interface ShapeChoice { shape: number; tier: number; ch: Record<string, number>; label: string }

export function shapeChoices(s: StructureFile): ShapeChoice[] {
  return s.shapes.map((x, i) => {
    const tier = x.tier ?? 1;
    const ch = x.ch ?? {};
    const parts = Object.entries(ch).map(([k, v]) => `${k} ${v}`);
    if (!parts.length || tier > 1) parts.unshift(`tier ${tier}`);
    return { shape: i, tier, ch, label: parts.join(', ') };
  });
}

/** The meshes a structure's local numbers stand for, given its bundles as read. */
export function localMeshes(s: StructureFile, bundles: Mesh[][]): Mesh[] {
  const at = s.meshAt ?? [];
  const out: Mesh[] = [];
  for (let k = 0; k < at.length; k += 2) {
    const m = bundles[at[k]]?.[at[k + 1]];
    if (!m) throw new Error(`mesh ${k / 2} is missing from its bundle`);
    out.push(m);
  }
  return out;
}

/** Candidates for a block: the element's (tiered ones first), or the block itself. */
export function candidatesOf(s: StructureFile, b: Block): string[] {
  const e = b.element === NONE ? undefined : s.elements?.[b.element];
  const p = s.palette[b.palette];
  const self = p ? p.item ?? `${p.block}@${p.meta}` : '';
  const list = e ? [...new Set([...(e.tiers ?? []), ...(e.cand ?? [])])] : [];
  return list.length ? list : self ? [self] : [];
}

/** Materials of a shape: item key -> count, most first (the block list a view falls back to). */
export function materials(s: StructureFile, blocks: Block[]): [string, number][] {
  const n = new Map<string, number>();
  for (const b of blocks) {
    const p = s.palette[b.palette];
    if (!p) continue;
    const k = p.item ?? `${p.block}@${p.meta}`;
    n.set(k, (n.get(k) ?? 0) + 1);
  }
  return [...n].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
}

/** A slider of BlockRenderer6343's: the master tier, a channel that changes the shape, or one that swaps blocks. 0 is "not set". */
export interface Control { name: string; kind: 'tier' | 'shape' | 'swap'; values: number[] }

export function controlsOf(s: StructureFile, choices = shapeChoices(s)): Control[] {
  const out: Control[] = [];
  const tiers = [...new Set(choices.filter((c) => !Object.keys(c.ch).length).map((c) => c.tier))].sort((a, b) => a - b);
  if (tiers.length > 1) out.push({ name: 'tier', kind: 'tier', values: tiers });
  for (const [name, c] of Object.entries(s.channels ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (c.shape) {
      const values = [...new Set(choices.map((x) => x.ch[name]).filter((v) => v !== undefined))].sort((a, b) => a - b);
      if (values.length) out.push({ name, kind: 'shape', values: [0, ...values] });
    } else if (s.elements?.some((e) => e.ch?.includes(name) && e.tiers?.length)) {
      const top = Math.max(c.max, 1);
      out.push({ name, kind: 'swap', values: Array.from({ length: top + 1 }, (_, i) => i) });
    }
  }
  return out;
}

/** The shape for a tier and the shape channels set (0: not set): the same channels at the nearest tier, else the tier's own shape. */
export function findShape(choices: ShapeChoice[], tier: number, set: Record<string, number>): number {
  const want = Object.entries(set).filter(([, v]) => v);
  const same = (c: ShapeChoice) => Object.keys(c.ch).length === want.length && want.every(([k, v]) => c.ch[k] === v);
  let list = choices.filter(same);
  if (!list.length) list = choices.filter((c) => !Object.keys(c.ch).length);
  if (!list.length) return 0;
  return list.reduce((a, c) => (Math.abs(c.tier - tier) < Math.abs(a.tier - tier) ? c : a)).shape;
}

/** The blocks swapped by channels set (0: not set): element -> its tier's item. */
export function swapsFor(s: StructureFile, set: Record<string, number>): Map<number, string> {
  const out = new Map<number, string>();
  (s.elements ?? []).forEach((e, i) => {
    const v = e.ch?.map((c) => set[c] ?? 0).find((x) => x > 0);
    if (v && e.tiers?.length) out.set(i, e.tiers[Math.min(v, e.tiers.length) - 1]);
  });
  return out;
}

/** Where a block key sits in a structure's tiered elements: the channel and value that show it. */
export function tierOf(s: StructureFile, key: string): { ch: string; value: number } | null {
  const k = key.toLowerCase().replace(/@0$/, '');
  for (const e of s.elements ?? []) {
    const i = (e.tiers ?? []).findIndex((t) => t.toLowerCase().replace(/@0$/, '') === k);
    if (i >= 0 && e.ch?.length) return { ch: e.ch[0], value: i + 1 };
  }
  return null;
}

/** The first shape holding a block key, master tiers lowest first, then shape channels; null if none. */
export function firstShapeWith(s: StructureFile, choices: ShapeChoice[], key: string, blocks = (i: number) => blocksOf(s.shapes, i)): ShapeChoice | null {
  const norm = (k: string) => k.toLowerCase().replace(/@0$/, '');
  const k = norm(key);
  const has = (c: ShapeChoice) => blocks(c.shape).some((b) => candidatesOf(s, b).some((x) => norm(x) === k));
  const order = [...choices].sort((a, b) => Object.keys(a.ch).length - Object.keys(b.ch).length || a.tier - b.tier || a.shape - b.shape);
  return order.find(has) ?? null;
}

/** Quarter turns about y, each taking +z to +x, round the controller's block (at 0,0,0). */
export function turnAt(x: number, z: number, q: number): [number, number] {
  switch (((q % 4) + 4) % 4) {
    case 1: return [z, -x];
    case 2: return [-x, -z];
    case 3: return [-z, x];
    default: return [x, z];
  }
}

const TURN_FACE = [[0, 1, 2, 3, 4, 5, 6], [0, 1, 2, 5, 6, 4, 3], [0, 1, 2, 4, 3, 6, 5], [0, 1, 2, 6, 5, 3, 4]];

/** A mesh turned like turnAt, inside its block. */
export function turnMesh(m: Mesh, q: number): Mesh {
  q = ((q % 4) + 4) % 4;
  if (!q) return m;
  const quads = new Uint8Array(m.quads);
  const v = new DataView(quads.buffer, quads.byteOffset, quads.byteLength);
  for (let i = 0; i < m.sprites.length; i++) {
    const o = i * QUAD;
    quads[o + 2] = TURN_FACE[q][quads[o + 2]] ?? quads[o + 2];
    for (let k = 0; k < 4; k++) {
      const c = o + 4 + k * 14;
      const x = v.getInt16(c, true), z = v.getInt16(c + 4, true);
      const [nx, nz] = turnAt(x - UNIT / 2, z - UNIT / 2, q);
      v.setInt16(c, nx + UNIT / 2, true);
      v.setInt16(c + 4, nz + UNIT / 2, true);
    }
  }
  return { quads, sprites: m.sprites };
}
