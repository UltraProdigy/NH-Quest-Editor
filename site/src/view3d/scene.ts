// A structure loaded for viewing: its file, meshes, sprites packed into an atlas, and the chosen shape on the GPU.

import {
  blocksOf, localMeshes, readBundle, shapeChoices,
  type Block, type Mesh, type ShapeChoice, type SpriteInfo, type SpritesFile, type StructureFile, type StructureIndex,
} from './data.ts';
import { build, coverOf, frameAt, grid, pack, sortBackToFront, type Atlas, type Built, type Cover } from './geometry.ts';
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
const sheet = (url: string) => cached(url, () => new Promise<HTMLImageElement>((ok, no) => {
  const img = new Image();
  img.onload = () => ok(img);
  img.onerror = () => no(new Error(`${url} did not load`));
  if (new URL(url, location.href).origin !== location.origin) img.crossOrigin = 'anonymous';
  img.src = url;
}));

export const loadIndex = (where: Where) => json<StructureIndex>(where('index.json'));

interface Animated { id: string; info: SpriteInfo; frames: ImageData[]; x: number; y: number; shown: number }

export class Scene {
  readonly choices: ShapeChoice[];
  shape = 0;
  blocks: Block[] = [];
  grid = new Map<number, Block>();
  built: Built | null = null;
  gpu: GpuScene | null = null;
  private known = new Map<number, Block[]>();
  private covers: Cover[];
  private anim: Animated[] = [];
  private atlasTex: WebGLTexture | null = null;
  private lastEye: number[] = [];

  private constructor(
    readonly id: string, readonly item: string, readonly file: StructureFile, readonly meshes: Mesh[],
    private readonly atlas: Atlas, private readonly atlasCanvas: HTMLCanvasElement, sprites: SpritesFile, sheets: Map<number, HTMLImageElement>,
  ) {
    this.choices = shapeChoices(file);
    const opaque = (s: string | null) => s === null || (sprites.sprites[s]?.avg ?? '').slice(6) === 'ff';
    this.covers = meshes.map((m) => coverOf(m, opaque));
    for (const [id, at] of atlas.at) {
      const info = sprites.sprites[id];
      const img = info?.sheet !== undefined ? sheets.get(info.sheet) : undefined;
      if (!info || !img || (info.frames ?? 1) < 2) continue;
      this.anim.push({ id, info, frames: framesOf(img, info), x: at.x, y: at.y, shown: 0 });
    }
  }

  /** Loads a structure by id; null when there is none by that id. Throws when its files can't be read. */
  static async load(where: Where, id: string, maxTexture = 4096): Promise<Scene | null> {
    const index = await loadIndex(where);
    const entry = index.structures.find((s) => s.id === id);
    if (!entry) return null;
    const [file, sprites] = await Promise.all([json<StructureFile>(where(entry.file)), json<SpritesFile>(where(index.sprites))]);
    const bundles = await Promise.all((file.bundles ?? []).map((b) => bundle(where(b))));
    const meshes = localMeshes(file, bundles);
    const used = new Set<string>();
    for (const m of meshes) for (const s of m.sprites) if (s !== null && sprites.sprites[s]) used.add(s);
    const sheetIds = new Set<number>();
    for (const s of used) if (sprites.sprites[s].sheet !== undefined) sheetIds.add(sprites.sprites[s].sheet!);
    const sheets = new Map(await Promise.all([...sheetIds].map(async (n) => [n, await sheet(where(sprites.sheets[n]))] as const)));
    const atlas = pack([{ id: '', w: 4, h: 4 }, ...[...used].map((s) => ({ id: s, w: sprites.sprites[s].w, h: sprites.sprites[s].h }))], maxTexture);
    if (!atlas) throw new Error('its sprites do not fit one texture');
    return new Scene(id, entry.item, file, meshes, atlas, paintAtlas(atlas, sprites, sheets), sprites, sheets);
  }

  get animated() {
    return this.anim.length > 0;
  }

  /** Picks shape i and builds its geometry (on the GPU too when it is there). */
  select(i: number, gl: Gl | null) {
    this.shape = Math.max(0, Math.min(this.file.shapes.length - 1, i));
    this.blocks = blocksOf(this.file.shapes, this.shape, this.known);
    this.grid = grid(this.blocks);
    this.built = build(this.blocks, this.meshes, this.covers, this.atlas);
    this.lastEye = [];
    if (gl) this.upload(gl);
  }

  upload(gl: Gl) {
    if (!this.built) return;
    gl.free(this.gpu, true);
    this.atlasTex ??= gl.texture(this.atlasCanvas);
    for (const a of this.anim) a.shown = -1;
    this.gpu = {
      atlas: this.atlasTex,
      solid: this.built.solid.map((c) => gl.chunk(c)),
      translucent: this.built.translucent.map((c) => gl.chunk(c)),
      lines: null,
      lineCount: 0,
    };
  }

  /** Outlines a block (null: none). */
  outline(gl: Gl, b: Block | null) {
    if (!this.gpu) return;
    if (this.gpu.lines) gl.gl.deleteBuffer(this.gpu.lines);
    this.gpu.lines = b ? gl.lines(cubeEdges(b.x, b.y, b.z)) : null;
    this.gpu.lineCount = b ? 24 : 0;
  }

  /** Brings animated sprites to the frame for this time; true if any changed. */
  animate(gl: Gl, ms: number): boolean {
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
    if (!this.gpu || (this.lastEye.length && Math.hypot(eye[0] - this.lastEye[0], eye[1] - this.lastEye[1], eye[2] - this.lastEye[2]) < 1e-3)) return;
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
    gl?.free(this.gpu);
    this.gpu = null;
    this.atlasTex = null;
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

/** An animated sprite's frames, left to right and wrapped at "cols" on its sheet. */
function framesOf(img: HTMLImageElement, s: SpriteInfo): ImageData[] {
  const n = s.frames ?? 1, cols = s.cols ?? n;
  const c = document.createElement('canvas');
  c.width = s.w * Math.min(n, cols);
  c.height = s.h * Math.ceil(n / cols);
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, s.x!, s.y!, c.width, c.height, 0, 0, c.width, c.height);
  return Array.from({ length: n }, (_, f) => g.getImageData((f % cols) * s.w, Math.floor(f / cols) * s.h, s.w, s.h));
}

function cubeEdges(x: number, y: number, z: number): Float32Array {
  const e = 0.004, a = [x - e, y - e, z - e], b = [x + 1 + e, y + 1 + e, z + 1 + e];
  const p = (i: number) => [(i & 1 ? b : a)[0], (i & 2 ? b : a)[1], (i & 4 ? b : a)[2]];
  const out: number[] = [];
  for (let i = 0; i < 8; i++) for (const bit of [1, 2, 4]) if (!(i & bit)) out.push(...p(i), ...p(i | bit));
  return new Float32Array(out);
}
