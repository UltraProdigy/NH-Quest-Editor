// A structure loaded for viewing: its file, meshes, sprites packed into an atlas, and the chosen shape on the GPU.

import {
  blocksOf, localMeshes, readBundle, shapeChoices, turnAt, turnMesh, NONE,
  type Block, type Mesh, type ShapeChoice, type SpriteInfo, type SpritesFile, type StructureFile, type StructureIndex,
} from './data.ts';
import { build, coverOf, frameAt, frameOrigin, grid, pack, sortBackToFront, type Atlas, type Built, type Cover } from './geometry.ts';
import { Gl, type GpuScene } from './gl.ts';

/** Where the structures' files are: path in data/latest/structures -> address. */
export type Where = (path: string) => string;

const once = new Map<string, Promise<unknown>>();
function cached<T>(url: string, get: () => Promise<T>): Promise<T> {
  let p = once.get(url) as Promise<T> | undefined;
  if (!p) {
    p = get();
    p.catch(() => once.delete(url));
    once.set(url, p);
  }
  return p;
}
async function fetchOk(url: string) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r;
}
const json = <T>(url: string) => cached(url, async () => (await (await fetchOk(url)).json()) as T);
const bundle = (url: string) => cached(url, async () => readBundle(await (await fetchOk(url)).arrayBuffer()));
// Fetched rather than set as an image's address, so a link preview waits for them as for the rest.
const sheet = (url: string) => cached(url, async () => {
  const src = URL.createObjectURL(await (await fetchOk(url)).blob());
  try {
    return await new Promise<HTMLImageElement>((ok, no) => {
      const img = new Image();
      img.onload = () => ok(img);
      img.onerror = () => no(new Error(`${url} did not load`));
      img.src = src;
    });
  } finally {
    URL.revokeObjectURL(src);
  }
});

export const loadIndex = (where: Where) => json<StructureIndex>(where('index.json'));

interface Animated { id: string; info: SpriteInfo; frames: ImageData[]; x: number; y: number; shown: number }

/** BlockRenderer6343's hint dot colours (EnumColor), by dot number modulo 12. */
export const DOT_COLOURS = [0xff0000, 0x00ff00, 0x0000ff, 0xffff00, 0xff00ff, 0x00ffff, 0xffa500, 0x800080, 0x006400, 0x8b0000, 0x00008b, 0x008b8b];
const posKey = (b: { x: number; y: number; z: number }) => `${b.x},${b.y},${b.z}`;
const keyOf = (p: { item?: string; block: string; meta: number } | undefined) => (p ? p.item ?? `${p.block}@${p.meta}` : '');

export class Scene {
  readonly choices: ShapeChoice[];
  shape = 0;
  /** The shape's blocks, with the meshes of any candidates shown in their place. */
  blocks: Block[] = [];
  /** Those drawn: all, or one layer. */
  shown: Block[] = [];
  grid = new Map<number, Block>();
  built: Built | null = null;
  gpu: GpuScene | null = null;
  /** A channel's pick: element -> item shown for its blocks. */
  readonly swaps = new Map<number, string>();
  /** A picked block's candidate shown in its place: "x,y,z" -> item. */
  readonly pins = new Map<string, string>();
  /** The one layer (y) drawn, or null for all. */
  layer: number | null = null;
  private known = new Map<number, Block[]>();
  private covers: Cover[] = [];
  private itemMesh = new Map<string, number>();
  private anim: Animated[] = [];
  private atlas: Atlas = { size: 0, at: new Map() };
  private atlasCanvas: HTMLCanvasElement | null = null;
  private atlasTex: WebGLTexture | null = null;
  private texOf: HTMLCanvasElement | null = null;
  private gen = 0;
  private sheets = new Map<number, HTMLImageElement>();
  private lastEye: number[] = [];
  /** A composed scene's blocks, which no shape gives. */
  private fixed: Block[] | null = null;
  /** Quarter turns the shapes are shown at (turnAt); set before the first select. */
  turns = 0;
  private turned = new Map<number, number>();

  private constructor(
    readonly id: string, readonly item: string, readonly file: StructureFile, readonly meshes: Mesh[],
    private readonly where: Where, private readonly sprites: SpritesFile, private readonly maxTexture: number,
  ) {
    this.choices = shapeChoices(file);
    this.covers = meshes.map((m) => coverOf(m, this.opaque));
  }

  private opaque = (s: string | null) => s === null || (this.sprites.sprites[s]?.avg ?? '').slice(6) === 'ff';

  /** Loads a structure by id; null when there is none by that id. Throws when its files can't be read. */
  static async load(where: Where, id: string, maxTexture = 4096): Promise<Scene | null> {
    const index = await loadIndex(where);
    const entry = index.structures.find((s) => s.id === id);
    if (!entry) return null;
    const [file, sprites] = await Promise.all([json<StructureFile>(where(entry.file)), json<SpritesFile>(where(index.sprites))]);
    const bundles = await Promise.all((file.bundles ?? []).map((b) => bundle(where(b))));
    const scene = new Scene(id, entry.item, file, localMeshes(file, bundles), where, sprites, maxTexture);
    await scene.paint();
    return scene;
  }

  /** Blocks of several files in one scene, each moved by its offset (a guide scene); null when the index has none of them. */
  static async compose(where: Where, parts: { file: string; shape: (s: StructureFile) => number; at: readonly number[] }[], maxTexture = 4096): Promise<Scene | null> {
    const index = await loadIndex(where);
    const [files, sprites] = await Promise.all([Promise.all(parts.map((p) => json<StructureFile>(where(p.file)))), json<SpritesFile>(where(index.sprites))]);
    const palette: StructureFile['palette'] = [], meshes: Mesh[] = [], blocks: Block[] = [];
    for (let i = 0; i < parts.length; i++) {
      const f = files[i], at = parts[i].at;
      const local = localMeshes(f, await Promise.all((f.bundles ?? []).map((b) => bundle(where(b)))));
      const p0 = palette.length, m0 = meshes.length;
      palette.push(...f.palette);
      meshes.push(...local);
      for (const b of blocksOf(f.shapes, parts[i].shape(f))) {
        blocks.push({ x: b.x + at[0], y: b.y + at[1], z: b.z + at[2], palette: b.palette + p0, element: NONE, mesh: b.mesh === NONE ? NONE : b.mesh + m0 });
      }
    }
    const scene = new Scene('', '', { palette, shapes: [] }, meshes, where, sprites, maxTexture);
    scene.fixed = blocks;
    await scene.paint();
    return scene;
  }

  /** Turns a structure into a composed scene, so blocks can be added and taken out. */
  fix() {
    if (!this.fixed) this.fixed = this.shapeBlocks(this.shape).map((b) => ({ ...b, element: NONE }));
  }

  private shapeBlocks(i: number): Block[] {
    const list = blocksOf(this.file.shapes, i, this.known);
    if (!(this.turns % 4)) return list;
    return list.map((b) => {
      const [x, z] = turnAt(b.x, b.z, this.turns);
      return { ...b, x, z, mesh: b.mesh === NONE ? NONE : this.turnedMesh(b.mesh) };
    });
  }

  private turnedMesh(m: number): number {
    let t = this.turned.get(m);
    if (t === undefined) {
      const mesh = turnMesh(this.meshes[m], this.turns);
      t = this.meshes.length;
      this.meshes.push(mesh);
      this.covers.push(coverOf(mesh, this.opaque));
      this.turned.set(m, t);
    }
    return t;
  }

  /** Puts items' blocks in (those without a mesh are left out); a composed scene's only. */
  async place(list: { item: string; at: readonly number[] }[]) {
    if (!this.fixed || !list.length) return;
    await this.useItems(list.map((b) => b.item));
    for (const { item, at } of list) {
      const m = this.itemMesh.get(item);
      if (m === undefined) continue;
      const i = this.file.palette.findIndex((p) => p.item === item);
      if (i < 0) this.file.palette.push({ item, block: item.replace(/@\d+$/, ''), meta: Number(/@(\d+)$/.exec(item)?.[1] ?? 0) });
      this.fixed = this.fixed.filter((b) => b.x !== at[0] || b.y !== at[1] || b.z !== at[2]);
      this.fixed.push({ x: at[0], y: at[1], z: at[2], palette: i < 0 ? this.file.palette.length - 1 : i, element: NONE, mesh: m });
    }
  }

  /**
   * Makes it a scene of these items at these places, with the meshes its own shape has for them (a book's structure);
   * false, leaving it as it was, when the shape lacks one of them.
   */
  useBlocks(list: { item: string; at: readonly number[] }[]): boolean {
    const norm = (k: string) => k.toLowerCase().replace(/@0$/, '');
    const found = new Map<string, Block>();
    for (const b of blocksOf(this.file.shapes, this.shape, this.known)) {
      const k = norm(keyOf(this.file.palette[b.palette]));
      if (b.mesh !== NONE && !found.has(k)) found.set(k, b);
    }
    if (!list.length || list.some((b) => !found.has(norm(b.item)))) return false;
    this.fixed = list.map(({ item, at }) => ({ ...found.get(norm(item))!, x: at[0], y: at[1], z: at[2], element: NONE }));
    return true;
  }

  /** Takes a composed scene's blocks out where `drop` says. */
  remove(drop: (b: Block, p: StructureFile['palette'][number] | undefined) => boolean) {
    if (this.fixed) this.fixed = this.fixed.filter((b) => !drop(b, this.file.palette[b.palette]));
  }

  /** Packs every sprite the meshes use into the atlas, loading the sheets it lacks. */
  private async paint() {
    const sp = this.sprites.sprites;
    const used = new Set<string>();
    for (const m of this.meshes) for (const s of m.sprites) if (s !== null && sp[s]) used.add(s);
    if (this.atlasCanvas && [...used].every((s) => this.atlas.at.has(s))) return;
    const missing = new Set<number>();
    for (const s of used) if (sp[s].sheet !== undefined && !this.sheets.has(sp[s].sheet!)) missing.add(sp[s].sheet!);
    for (const [n, img] of await Promise.all([...missing].map(async (n) => [n, await sheet(this.where(this.sprites.sheets[n]))] as const))) this.sheets.set(n, img);
    const atlas = pack([{ id: '', w: 4, h: 4 }, ...[...used].map((s) => ({ id: s, w: sp[s].w, h: sp[s].h }))], this.maxTexture);
    if (!atlas) throw new Error('its sprites do not fit one texture');
    this.atlas = atlas;
    this.atlasCanvas = paintAtlas(atlas, this.sprites, this.sheets);
    this.anim = [];
    for (const [id, at] of atlas.at) {
      const info = sp[id];
      const img = info?.sheet !== undefined ? this.sheets.get(info.sheet) : undefined;
      if (!info || !img || (info.frames ?? 1) < 2) continue;
      this.anim.push({ id, info, frames: framesOf(img, info), x: at.x, y: at.y, shown: -1 });
    }
  }

  /** Loads the meshes of items (candidates) so they can stand in for a block; those without one are left out. */
  async useItems(keys: string[]) {
    const want = keys.filter((k) => !this.itemMesh.has(k));
    if (!want.length) return;
    const index = await loadIndex(this.where);
    const items = await json<{ bundles: string[]; items: Record<string, [number, number]> }>(this.where(index.items));
    const found = want.filter((k) => items.items[k] && items.bundles[items.items[k][0]]);
    const read = new Map(await Promise.all([...new Set(found.map((k) => items.items[k][0]))].map(async (b) => [b, await bundle(this.where(items.bundles[b]))] as const)));
    for (const k of found) {
      const m = read.get(items.items[k][0])?.[items.items[k][1]];
      if (!m || this.itemMesh.has(k)) continue;
      this.itemMesh.set(k, this.meshes.length);
      this.meshes.push(m);
      this.covers.push(coverOf(m, this.opaque));
    }
    await this.paint();
  }

  /** Whether an item can be shown in a block's place. */
  hasItem(key: string) {
    return this.itemMesh.has(key);
  }

  /** The item a block shows: a pinned candidate, its channel's pick, or its own. */
  itemOf(b: Block): string {
    return this.pins.get(posKey(b)) ?? (b.element !== NONE ? this.swaps.get(b.element) : undefined) ?? keyOf(this.file.palette[b.palette]);
  }

  /** The heights there are blocks at, lowest first. */
  layers(): number[] {
    return [...new Set(this.blocks.map((b) => b.y))].sort((a, b) => a - b);
  }

  get animated() {
    return this.anim.length > 0;
  }

  /** Picks shape i and builds its geometry (on the GPU too when it is there). */
  select(i: number, gl: Gl | null) {
    this.shape = Math.max(0, Math.min(Math.max(0, this.file.shapes.length - 1), i));
    this.blocks = (this.fixed ?? this.shapeBlocks(this.shape)).map((b) => {
      const k = this.pins.get(posKey(b)) ?? (b.element !== NONE ? this.swaps.get(b.element) : undefined);
      const m = k === undefined ? undefined : this.itemMesh.get(k);
      return m === undefined ? b : { ...b, mesh: m };
    });
    this.shown = this.layer === null ? this.blocks : this.blocks.filter((b) => b.y === this.layer);
    this.grid = grid(this.shown);
    this.built = build(this.shown, this.meshes, this.covers, this.atlas);
    this.lastEye = [];
    if (gl) this.upload(gl);
  }

  /** Whether the scene is on the GPU of this context (not one lost since). */
  ready(gl: Gl): this is { gpu: GpuScene } {
    if (this.gen !== gl.generation) {
      this.gpu = null;
      this.atlasTex = null;
      this.texOf = null;
      this.gen = gl.generation;
    }
    return !!this.gpu;
  }

  upload(gl: Gl) {
    this.ready(gl);
    if (!this.built || !this.atlasCanvas) return;
    gl.free(this.gpu, true);
    if (this.texOf !== this.atlasCanvas) {
      if (this.atlasTex && !gl.lost) gl.gl.deleteTexture(this.atlasTex);
      this.atlasTex = gl.texture(this.atlasCanvas);
      this.texOf = this.atlasCanvas;
    }
    for (const a of this.anim) a.shown = -1;
    this.gpu = {
      atlas: this.atlasTex!,
      solid: this.built.solid.map((c) => gl.chunk(c)),
      translucent: this.built.translucent.map((c) => gl.chunk(c)),
      lines: null,
      lineCount: 0,
    };
  }

  /** Outlines a block (null: none). */
  outline(gl: Gl, b: Block | null) {
    if (!this.ready(gl)) return;
    if (this.gpu.lines) gl.gl.deleteBuffer(this.gpu.lines);
    this.gpu.lines = b ? gl.lines(cubeEdges([b])) : null;
    this.gpu.lineCount = b ? 24 : 0;
  }

  /** Outlines the hatch places shown, in their hint dot's colour (off: none). */
  markHatches(gl: Gl, on: boolean) {
    if (!this.ready(gl)) return;
    for (const k of this.gpu.marks ?? []) gl.gl.deleteBuffer(k.buf);
    this.gpu.marks = [];
    if (!on) return;
    const byDot = new Map<number, Block[]>();
    for (const b of this.shown) {
      const dot = b.element === NONE ? undefined : this.file.elements?.[b.element]?.hatch;
      if (dot !== undefined) (byDot.get(dot) ?? byDot.set(dot, []).get(dot)!).push(b);
    }
    for (const [dot, list] of byDot) {
      const c = DOT_COLOURS[dot % DOT_COLOURS.length];
      this.gpu.marks.push({ buf: gl.lines(cubeEdges(list, 0.02)), count: list.length * 24, col: [(c >> 16) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255, 0.9] });
    }
  }

  /** Brings animated sprites to the frame for this time; true if any changed. */
  animate(gl: Gl, ms: number): boolean {
    this.ready(gl);
    if (!this.atlasTex) return false;
    let changed = false;
    const ticks = ms / 50;
    for (const a of this.anim) {
      const f = Math.min(a.frames.length - 1, frameAt(a.info, ticks));
      if (f === a.shown) continue;
      gl.patch(this.atlasTex, a.x, a.y, a.frames[f]);
      a.shown = f;
      changed = true;
    }
    return changed;
  }

  /** Sorts translucent quads for an eye that moved. */
  sort(gl: Gl, eye: number[]) {
    if (!this.ready(gl) || (this.lastEye.length && Math.hypot(eye[0] - this.lastEye[0], eye[1] - this.lastEye[1], eye[2] - this.lastEye[2]) < 1e-3)) return;
    this.lastEye = eye;
    for (const g of this.gpu.translucent) {
      sortBackToFront(g.chunk, eye);
      gl.reindex(g);
    }
    // Chunks too: farthest first.
    const far = (g: { chunk: { centres: Float32Array } }) => {
      const c = g.chunk.centres;
      return Math.hypot(c[0] - eye[0], c[1] - eye[1], c[2] - eye[2]);
    };
    this.gpu.translucent.sort((a, b) => far(b) - far(a));
  }

  drop(gl: Gl | null) {
    if (gl) this.ready(gl);
    gl?.free(this.gpu, true);
    if (gl && !gl.lost && this.atlasTex) gl.gl.deleteTexture(this.atlasTex);
    this.gpu = null;
    this.atlasTex = null;
    this.texOf = null;
  }
}

function paintAtlas(atlas: Atlas, sprites: SpritesFile, sheets: Map<number, HTMLImageElement>): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = atlas.size;
  const g = c.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  for (const [id, at] of atlas.at) {
    const info = sprites.sprites[id];
    const img = info?.sheet !== undefined ? sheets.get(info.sheet) : undefined;
    if (!info) {
      g.fillStyle = '#fff';
      g.fillRect(at.x, at.y, at.w, at.h);
    } else if (img && info.x !== undefined && info.y !== undefined) {
      g.drawImage(img, info.x, info.y, info.w, info.h, at.x, at.y, at.w, at.h);
    } else {
      // Kept out (or no sheet): its average colour only.
      g.fillStyle = `#${info.avg}`;
      g.fillRect(at.x, at.y, at.w, at.h);
    }
  }
  return c;
}

/** An animated sprite's frames, as the exporter lays them out on its sheet. */
function framesOf(img: HTMLImageElement, s: SpriteInfo): ImageData[] {
  const n = s.frames ?? 1;
  const c = document.createElement('canvas');
  c.width = s.w;
  c.height = s.h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  return Array.from({ length: n }, (_, f) => {
    const [x, y] = frameOrigin(s, f);
    g.clearRect(0, 0, s.w, s.h);
    g.drawImage(img, x, y, s.w, s.h, 0, 0, s.w, s.h);
    return g.getImageData(0, 0, s.w, s.h);
  });
}

function cubeEdges(list: { x: number; y: number; z: number }[], e = 0.004): Float32Array {
  const out: number[] = [];
  for (const { x, y, z } of list) {
    const a = [x - e, y - e, z - e], b = [x + 1 + e, y + 1 + e, z + 1 + e];
    const p = (i: number) => [(i & 1 ? b : a)[0], (i & 2 ? b : a)[1], (i & 4 ? b : a)[2]];
    for (let i = 0; i < 8; i++) for (const bit of [1, 2, 4]) if (!(i & bit)) out.push(...p(i), ...p(i | bit));
  }
  return new Float32Array(out);
}
