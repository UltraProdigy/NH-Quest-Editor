// From blocks and meshes to vertex buffers: faces hidden by their neighbours left out, cutout and translucent quads apart.

import { NONE, QUAD, UNIT, type Block, type Mesh } from './data.ts';

/** Faces 1-6 (down, up, north, south, west, east): the step to the neighbour, and the face facing back. */
export const STEP: readonly (readonly [number, number, number])[] = [[0, 0, 0], [0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1], [-1, 0, 0], [1, 0, 0]];
export const OPPOSITE = [0, 2, 1, 4, 3, 6, 5];
const AXIS = [-1, 1, 1, 2, 2, 0, 0];
const GRID = 8;

/** Bits 1-6: faces a mesh covers whole. `opaque` with quads that hide what's behind; `any` with any quad (same block hides same). */
export interface Cover { opaque: number; any: number }

/** Whether a quad's sprite hides what's behind it (no see-through pixels); null sprite: plain colour. */
export type Opaque = (sprite: string | null) => boolean;

export function coverOf(m: Mesh, opaque: Opaque): Cover {
  const v = new DataView(m.quads.buffer, m.quads.byteOffset, m.quads.byteLength);
  const cells: Uint8Array[] = Array.from({ length: 7 }, () => new Uint8Array(GRID * GRID));
  const solid: Uint8Array[] = Array.from({ length: 7 }, () => new Uint8Array(GRID * GRID));
  for (let q = 0; q < m.sprites.length; q++) {
    const o = q * QUAD, face = m.quads[o + 2];
    if (!face) continue;
    const a = AXIS[face], b = (a + 1) % 3, c = (a + 2) % 3;
    let b0 = Infinity, b1 = -Infinity, c0 = Infinity, c1 = -Infinity, alpha = 255;
    const bs = new Set<number>(), cs = new Set<number>();
    for (let k = 0; k < 4; k++) {
      const p = o + 4 + k * 14;
      const pb = v.getInt16(p + b * 2, true), pc = v.getInt16(p + c * 2, true);
      bs.add(pb);
      cs.add(pc);
      b0 = Math.min(b0, pb); b1 = Math.max(b1, pb); c0 = Math.min(c0, pc); c1 = Math.max(c1, pc);
      alpha = Math.min(alpha, m.quads[p + 13]);
    }
    // Only rectangles along the axes (a triangle repeats its last corner).
    if (bs.size !== 2 || cs.size !== 2 || !isRect(v, o, b, c)) continue;
    const hides = m.quads[o + 3] === 0 && alpha === 255 && opaque(m.sprites[q]);
    const step = UNIT / GRID;
    for (let i = 0; i < GRID; i++) for (let j = 0; j < GRID; j++) {
      if (b0 <= i * step && b1 >= (i + 1) * step && c0 <= j * step && c1 >= (j + 1) * step) {
        cells[face][i * GRID + j] = 1;
        if (hides) solid[face][i * GRID + j] = 1;
      }
    }
  }
  let opaqueBits = 0, any = 0;
  for (let f = 1; f <= 6; f++) {
    if (cells[f].every((x) => x)) any |= 1 << f;
    if (solid[f].every((x) => x)) opaqueBits |= 1 << f;
  }
  return { opaque: opaqueBits, any };
}

function isRect(v: DataView, o: number, b: number, c: number) {
  // Each corner shares one coordinate with the next: no diagonal edges.
  for (let k = 0; k < 4; k++) {
    const p = o + 4 + k * 14, n = o + 4 + ((k + 1) % 4) * 14;
    const sameB = v.getInt16(p + b * 2, true) === v.getInt16(n + b * 2, true);
    const sameC = v.getInt16(p + c * 2, true) === v.getInt16(n + c * 2, true);
    if (sameB === sameC) return false;
  }
  return true;
}

const posKey = (x: number, y: number, z: number) => ((x + 512) * 1024 + (y + 512)) * 1024 + (z + 512);

/** Blocks by position. Coordinates within +-512 of the controller (the exporter's shapes are far smaller). */
export function grid(blocks: Block[]): Map<number, Block> {
  const g = new Map<number, Block>();
  for (const b of blocks) g.set(posKey(b.x, b.y, b.z), b);
  return g;
}
export const blockAt = (g: Map<number, Block>, x: number, y: number, z: number) => g.get(posKey(x, y, z));

/** Whether quad q of block b is hidden by the neighbour on its face. */
export function hidden(b: Block, face: number, g: Map<number, Block>, covers: Cover[]): boolean {
  if (!face) return false;
  const [dx, dy, dz] = STEP[face];
  const n = blockAt(g, b.x + dx, b.y + dy, b.z + dz);
  if (!n || n.mesh === NONE || !covers[n.mesh]) return false;
  const bit = 1 << OPPOSITE[face];
  return !!(covers[n.mesh].opaque & bit) || (n.mesh === b.mesh && !!(covers[n.mesh].any & bit));
}

/** Where each sprite sits in the atlas, in pixels; "" is a white spot for quads without a sprite. */
export interface Atlas { size: number; at: Map<string, { x: number; y: number; w: number; h: number }> }

export const VERTEX_BYTES = 20;
export const CHUNK_QUADS = 16384;

/** Vertices (xyz float, uv u16 across the atlas, rgba u8) and triangle indices for at most CHUNK_QUADS quads. */
export interface Chunk { verts: ArrayBuffer; index: Uint16Array; quads: number; centres: Float32Array }
export interface Built { solid: Chunk[]; translucent: Chunk[]; quads: number; culled: number; min: [number, number, number]; max: [number, number, number] }

class ChunkWriter {
  chunks: Chunk[] = [];
  private f = new Float32Array(0);
  private u16 = new Uint16Array(0);
  private u8 = new Uint8Array(0);
  private buf = new ArrayBuffer(0);
  private centres = new Float32Array(0);
  private n = 0;

  private open() {
    this.buf = new ArrayBuffer(CHUNK_QUADS * 4 * VERTEX_BYTES);
    this.f = new Float32Array(this.buf);
    this.u16 = new Uint16Array(this.buf);
    this.u8 = new Uint8Array(this.buf);
    this.centres = new Float32Array(CHUNK_QUADS * 3);
    this.n = 0;
  }

  /** One corner: position, atlas uv (0-65535) and rgba. */
  quad(p: Float64Array, uv: Float64Array, rgba: Uint8Array) {
    if (!this.buf.byteLength || this.n === CHUNK_QUADS) {
      this.close();
      this.open();
    }
    const base = this.n * 4;
    let cx = 0, cy = 0, cz = 0;
    for (let k = 0; k < 4; k++) {
      const v = base + k, fo = v * 5;
      this.f[fo] = p[k * 3];
      this.f[fo + 1] = p[k * 3 + 1];
      this.f[fo + 2] = p[k * 3 + 2];
      this.u16[v * 10 + 6] = uv[k * 2];
      this.u16[v * 10 + 7] = uv[k * 2 + 1];
      this.u8.set(rgba.subarray(k * 4, k * 4 + 4), v * VERTEX_BYTES + 16);
      cx += p[k * 3]; cy += p[k * 3 + 1]; cz += p[k * 3 + 2];
    }
    this.centres[this.n * 3] = cx / 4;
    this.centres[this.n * 3 + 1] = cy / 4;
    this.centres[this.n * 3 + 2] = cz / 4;
    this.n++;
  }

  close() {
    if (!this.n) return;
    const index = new Uint16Array(this.n * 6);
    for (let q = 0; q < this.n; q++) setQuad(index, q, q);
    this.chunks.push({ verts: this.buf.slice(0, this.n * 4 * VERTEX_BYTES), index, quads: this.n, centres: this.centres.slice(0, this.n * 3) });
    this.buf = new ArrayBuffer(0);
    this.n = 0;
  }
}

function setQuad(index: Uint16Array, at: number, q: number) {
  const v = q * 4, i = at * 6;
  index[i] = v; index[i + 1] = v + 1; index[i + 2] = v + 2;
  index[i + 3] = v; index[i + 4] = v + 2; index[i + 5] = v + 3;
}

/**
 * Every quad that shows, as vertex chunks. UVs are kept half a texel inside their sprite, so no neighbour bleeds in.
 * Quads without a sprite that lie on no face (a renderer's shapes) get a back side too, as the game draws them with culling off.
 */
export function build(blocks: Block[], meshes: Mesh[], covers: Cover[], atlas: Atlas): Built {
  const g = grid(blocks);
  const solid = new ChunkWriter(), translucent = new ChunkWriter();
  const p = new Float64Array(12), uv = new Float64Array(8), rgba = new Uint8Array(16);
  const rp = new Float64Array(12), ruv = new Float64Array(8), rrgba = new Uint8Array(16);
  const min: [number, number, number] = [Infinity, Infinity, Infinity], max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  const white = atlas.at.get('')!;
  let quads = 0, culled = 0;
  for (const b of blocks) {
    if (b.mesh === NONE) continue;
    const m = meshes[b.mesh];
    if (!m) continue;
    const v = new DataView(m.quads.buffer, m.quads.byteOffset, m.quads.byteLength);
    for (let q = 0; q < m.sprites.length; q++) {
      const o = q * QUAD, face = m.quads[o + 2];
      if (hidden(b, face, g, covers)) {
        culled++;
        continue;
      }
      const sprite = m.sprites[q];
      const slot = (sprite !== null && atlas.at.get(sprite)) || white;
      const plain = !(sprite !== null && atlas.at.has(sprite));
      for (let k = 0; k < 4; k++) {
        const c = o + 4 + k * 14;
        const x = b.x + v.getInt16(c, true) / UNIT, y = b.y + v.getInt16(c + 2, true) / UNIT, z = b.z + v.getInt16(c + 4, true) / UNIT;
        p[k * 3] = x; p[k * 3 + 1] = y; p[k * 3 + 2] = z;
        if (x < min[0]) min[0] = x; if (y < min[1]) min[1] = y; if (z < min[2]) min[2] = z;
        if (x > max[0]) max[0] = x; if (y > max[1]) max[1] = y; if (z > max[2]) max[2] = z;
        const u = plain ? 0.5 : v.getUint16(c + 6, true) / 65535, w = plain ? 0.5 : v.getUint16(c + 8, true) / 65535;
        uv[k * 2] = texel(slot.x, slot.w, u, atlas.size);
        uv[k * 2 + 1] = texel(slot.y, slot.h, w, atlas.size);
        rgba.set(m.quads.subarray(c + 10, c + 14), k * 4);
      }
      const out = m.quads[o + 3] === 1 ? translucent : solid;
      out.quad(p, uv, rgba);
      quads++;
      if (sprite === null && face === 0) {
        for (let k = 0; k < 4; k++) {
          const r = 3 - k;
          rp.set(p.subarray(r * 3, r * 3 + 3), k * 3);
          ruv.set(uv.subarray(r * 2, r * 2 + 2), k * 2);
          rrgba.set(rgba.subarray(r * 4, r * 4 + 4), k * 4);
        }
        out.quad(rp, ruv, rrgba);
        quads++;
      }
    }
  }
  solid.close();
  translucent.close();
  if (min[0] === Infinity) for (const b of blocks) {
    min[0] = Math.min(min[0], b.x); min[1] = Math.min(min[1], b.y); min[2] = Math.min(min[2], b.z);
    max[0] = Math.max(max[0], b.x + 1); max[1] = Math.max(max[1], b.y + 1); max[2] = Math.max(max[2], b.z + 1);
  }
  return { solid: solid.chunks, translucent: translucent.chunks, quads, culled, min, max };
}

/** u (0-1 across a sprite) as 0-65535 across the atlas, at least half a texel from the sprite's edges. */
function texel(at: number, size: number, u: number, atlas: number) {
  const px = Math.min(size - 0.5, Math.max(0.5, u * size));
  return Math.round(((at + px) / atlas) * 65535);
}

/** Reorders a chunk's quads back to front as seen from `eye`, rewriting its index. */
export function sortBackToFront(c: Chunk, eye: readonly number[], order?: Uint32Array): Uint32Array {
  const n = c.quads;
  const d = new Float32Array(n);
  for (let q = 0; q < n; q++) {
    const dx = c.centres[q * 3] - eye[0], dy = c.centres[q * 3 + 1] - eye[1], dz = c.centres[q * 3 + 2] - eye[2];
    d[q] = dx * dx + dy * dy + dz * dz;
  }
  const ord = order && order.length === n ? order : new Uint32Array(n).map((_, i) => i);
  ord.sort((a, b) => d[b] - d[a]);
  for (let i = 0; i < n; i++) setQuad(c.index, i, ord[i]);
  return ord;
}

// ---------------------------------------------------------------- atlas

/** Shelf packing, tallest first, into the smallest square (a power of two up to `max`) that holds them all; null if none does. */
export function pack(rects: { id: string; w: number; h: number }[], max: number): Atlas | null {
  const sorted = [...rects].sort((a, b) => b.h - a.h || b.w - a.w || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (let size = 64; size <= max; size *= 2) {
    const at = new Map<string, { x: number; y: number; w: number; h: number }>();
    let x = 0, y = 0, row = 0, ok = true;
    for (const r of sorted) {
      if (r.w > size) {
        ok = false;
        break;
      }
      if (x + r.w > size) {
        y += row;
        x = 0;
        row = 0;
      }
      if (y + r.h > size) {
        ok = false;
        break;
      }
      at.set(r.id, { x, y, w: r.w, h: r.h });
      x += r.w;
      row = Math.max(row, r.h);
    }
    if (ok) return { size, at };
  }
  return null;
}

/** Where frame f of an animated sprite sits on its sheet: down one column, wrapped at "cols" (the exporter's MeshFiles layout). */
export function frameOrigin(s: { x?: number; y?: number; w: number; h: number; cols?: number }, f: number): [number, number] {
  const cols = s.cols ?? 1;
  return [(s.x ?? 0) + (f % cols) * s.w, (s.y ?? 0) + Math.floor(f / cols) * s.h];
}

/** The frame an animated sprite shows `ticks` game ticks in (20 a second). */
export function frameAt(s: { frames?: number; ticks?: number; anim?: [number, number][] }, ticks: number): number {
  if (s.anim?.length) {
    const total = s.anim.reduce((a, [, t]) => a + Math.max(1, t), 0);
    let t = Math.floor(ticks) % total;
    for (const [f, n] of s.anim) {
      if (t < Math.max(1, n)) return f;
      t -= Math.max(1, n);
    }
    return s.anim[0][0];
  }
  const frames = s.frames ?? 1;
  return frames > 1 ? Math.floor(ticks / Math.max(1, s.ticks ?? 1)) % frames : 0;
}
