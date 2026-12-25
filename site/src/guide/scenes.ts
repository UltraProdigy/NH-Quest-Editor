// GameScene tags as the 3D viewer draws them, the way GuideNH reads them: what is placed, the camera, the buttons,
// the annotations and the scene's size. Free of the browser: the build, the layout and the viewer share it.

import { attr, hexColor, itemKeyOf, num, type GuideNode } from './model.ts';

export type Vec3 = [number, number, number];

/** GuideNH's orthographic camera: degrees, offsets in blocks; zoom 1 is 10 pixels a block. */
export interface Camera { zoom?: number; rotX: number; rotY: number; rotZ: number; offX: number; offY: number; center?: Vec3 }

/**
 * box: pts min and max; line: its points; diamond: pts [pos]; text: a bubble at pts[0], or with no pts at offY
 * pixels from the middle. kids: what hovering it shows.
 */
export interface Note {
  kind: 'box' | 'line' | 'diamond' | 'text';
  pts: Vec3[];
  color: number;
  thick: number;
  kids?: GuideNode[];
  text?: string;
  offY?: number;
  maxWidth?: number;
}

/** A ponder's first keyframe, as the build puts it in its tag. */
export interface PonderStart { label?: string; camera?: Partial<Camera>; notes: Note[]; cleared: Vec3[] }

export interface Plan {
  /** Structure files by the sha1 of their bytes, with their size when the build knew it. */
  imports: { scene: string; size?: Vec3; at: Vec3 }[];
  lib?: { item: string; tier: number; locked: boolean; facing?: string };
  blocks: { item: string; at: Vec3 }[];
  /** Block ids taken out, in lower case. */
  remove: string[];
  /** Places a ponder's first keyframe empties. */
  cleared: Vec3[];
  camera: Camera;
  w?: number;
  h?: number;
  interactive: boolean;
  background: boolean;
  layers: boolean;
  grid: boolean;
  showGrid: boolean;
  notes: Note[];
  label?: string;
}

export const SCALE = 10;
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 10;
export const DEFAULT_W = 320;
export const DEFAULT_H = 180;
/** The buttons' column beside an interactive scene. */
export const BUTTON = 16;
export const BUTTON_GAP = 2;
export const BUTTONS_OUT = 3;

const PRESETS: Record<string, [number, number, number]> = {
  'isometric-north-east': [225, 30, 0],
  'isometric-north-west': [135, 30, 0],
  up: [120, 0, 45],
};

const vec = (s: string | undefined): Vec3 | null => {
  const v = (s ?? '').trim().split(/[\s,]+/).map(Number);
  return v.length === 3 && v.every(Number.isFinite) ? (v as Vec3) : null;
};
const bool = (n: GuideNode, name: string, was: boolean) => {
  const v = attr(n, name);
  return v === undefined ? was : v.trim() !== 'false';
};
const int = (n: GuideNode, name: string) => Math.trunc(num(n, name) ?? 0);

/** Tags among a scene's children; those in a paragraph count too. */
export function sceneTags(n: GuideNode): GuideNode[] {
  return (n.children ?? []).flatMap((c) => (c.name === 'p' ? sceneTags(c) : c.name ? [c] : []));
}

const noteKids = (c: GuideNode) => ((c.children ?? []).some((k) => k.name || (k.value ?? '').trim()) ? c.children : undefined);

export function planOf(n: GuideNode): Plan {
  const p: Plan = {
    imports: [], blocks: [], remove: [], cleared: [], notes: [],
    camera: { rotY: 225, rotX: 30, rotZ: 0, offX: 0, offY: 0 },
    interactive: bool(n, 'interactive', true),
    background: bool(n, 'showBackground', true),
    layers: bool(n, 'allowLayerSlider', true),
    grid: bool(n, 'gridButtonEnabled', true),
    showGrid: bool(n, 'showGrid', false),
  };
  const preset = PRESETS[(attr(n, 'perspective') ?? '').toLowerCase()];
  if (preset) [p.camera.rotY, p.camera.rotX, p.camera.rotZ] = preset;
  let ponder: PonderStart | undefined;
  for (const c of sceneTags(n)) {
    const color = (was: number) => hexColor(attr(c, 'color'), was);
    const thick = num(c, 'thickness') ?? 1;
    switch (c.name) {
      case 'ImportStructure': {
        const scene = (c as { scene?: string }).scene;
        const at: Vec3 = [0, 1, 2].map((i) => int(c, attr(c, `offset${'XYZ'[i]}`) !== undefined ? `offset${'XYZ'[i]}` : 'xyz'[i])) as Vec3;
        if (scene) p.imports.push({ scene, size: (c as { sceneSize?: Vec3 }).sceneSize, at });
        break;
      }
      case 'ImportStructureLib': {
        const id = attr(c, 'controller');
        if (id) {
          const tag = sceneTags(c).find((k) => k.name === 'Tier');
          const tier = int(c, 'tier') || (tag ? int(tag, 'value') || int(tag, 'tier') : 0);
          const ft = sceneTags(c).find((k) => k.name === 'Facing');
          const facing = (attr(c, 'facing') ?? (ft && attr(ft, 'value')))?.trim().toLowerCase();
          p.lib = { item: itemKeyOf(id), tier: Math.max(1, tier || 1), locked: tier > 0 && bool(tag ?? c, 'locked', false), ...(facing ? { facing } : {}) };
        }
        break;
      }
      case 'Block': {
        const id = attr(c, 'id');
        const meta = attr(c, 'meta');
        const item = c.ref?.item ?? (id ? itemKeyOf(meta && !/:\d+$/.test(id) ? `${id}:${meta}` : id) : undefined);
        if (item) p.blocks.push({ item, at: [int(c, 'x'), int(c, 'y'), int(c, 'z')] });
        break;
      }
      case 'RemoveBlocks': {
        const id = attr(c, 'id');
        if (id) p.remove.push(id.trim().toLowerCase());
        break;
      }
      case 'IsometricCamera':
        p.camera.rotY = num(c, 'yaw') ?? 0;
        p.camera.rotX = num(c, 'pitch') ?? 0;
        p.camera.rotZ = num(c, 'roll') ?? 0;
        break;
      case 'BoxAnnotation': {
        const a = vec(attr(c, 'min')), b = vec(attr(c, 'max'));
        if (a && b) p.notes.push({ kind: 'box', pts: [[0, 1, 2].map((i) => Math.min(a[i], b[i])) as Vec3, [0, 1, 2].map((i) => Math.max(a[i], b[i])) as Vec3], color: color(0xffffffff), thick, kids: noteKids(c) });
        break;
      }
      case 'BlockAnnotation': {
        const a = vec(attr(c, 'pos'));
        if (a) {
          const f = a.map(Math.floor) as Vec3;
          p.notes.push({ kind: 'box', pts: [f, [f[0] + 1, f[1] + 1, f[2] + 1]], color: color(0xffffffff), thick, kids: noteKids(c) });
        }
        break;
      }
      case 'LineAnnotation': {
        const pts = attr(c, 'points') !== undefined
          ? (attr(c, 'points') ?? '').split(';').map(vec)
          : [vec(attr(c, 'from')), vec(attr(c, 'to'))];
        if (pts.length >= 2 && pts.every(Boolean)) p.notes.push({ kind: 'line', pts: pts as Vec3[], color: color(0xffffffff), thick, kids: noteKids(c) });
        break;
      }
      case 'DiamondAnnotation': {
        const a = vec(attr(c, 'pos'));
        if (a) p.notes.push({ kind: 'diamond', pts: [a], color: color(0xff00e000), thick: 1, kids: noteKids(c) });
        break;
      }
      case 'ImportPonder':
        ponder = (c as { ponder?: PonderStart }).ponder;
        break;
    }
  }
  const z = num(n, 'zoom');
  if (z !== undefined) p.camera.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
  for (const [key, a] of [['rotX', 'rotateX'], ['rotY', 'rotateY'], ['rotZ', 'rotateZ'], ['offX', 'offsetX'], ['offY', 'offsetY']] as const) {
    const v = num(n, a);
    if (v !== undefined) p.camera[key] = v;
  }
  const cx = num(n, 'centerX'), cy = num(n, 'centerY'), cz = num(n, 'centerZ');
  if (cx !== undefined || cy !== undefined || cz !== undefined) p.camera.center = [cx ?? 0, cy ?? 0, cz ?? 0];
  const w = num(n, 'width'), h = num(n, 'height');
  if (w !== undefined && w > 0) p.w = Math.round(w);
  if (h !== undefined && h > 0) p.h = Math.round(h);
  if (ponder) {
    Object.assign(p.camera, ponder.camera);
    p.notes.push(...ponder.notes);
    p.cleared = ponder.cleared;
    p.label = ponder.label;
  }
  return p;
}

// ---------------------------------------------------------------- ponders

const color = (v: unknown, was: number) => (typeof v === 'number' ? v >>> 0 : hexColor(typeof v === 'string' ? v : undefined, was));
const point = (v: unknown): Vec3 | null => (Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number') ? (v as Vec3) : null);

/** What a ponder shows before it plays: the first keyframe's camera, annotations and label, and the blocks it clears. */
export function ponderStart(json: unknown): PonderStart | null {
  const k = (json as { keyframes?: Record<string, unknown>[] })?.keyframes?.[0];
  if (!k) return null;
  const out: PonderStart = { notes: [], cleared: [] };
  if (typeof k.label === 'string') out.label = k.label;
  const cam = k.camera as Record<string, number> | undefined;
  if (cam) {
    const zoom = typeof cam.zoom === 'number' ? cam.zoom : undefined;
    out.camera = {};
    if (zoom !== undefined) out.camera.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
    for (const key of ['rotX', 'rotY', 'rotZ'] as const) if (typeof cam[key] === 'number') out.camera[key] = cam[key];
    // A ponder's offsets are screen pixels.
    const px = SCALE * (zoom ?? 1);
    if (typeof cam.offX === 'number') out.camera.offX = cam.offX / px;
    if (typeof cam.offY === 'number') out.camera.offY = cam.offY / px;
  }
  for (const b of (k.blockChanges ?? []) as Record<string, unknown>[]) {
    if (b.block === 'minecraft:air' && [b.x, b.y, b.z].every((v) => typeof v === 'number')) out.cleared.push([b.x, b.y, b.z] as Vec3);
  }
  for (const a of (k.annotations ?? []) as Record<string, unknown>[]) {
    const thick = typeof a.lineWidth === 'number' ? a.lineWidth : 1;
    if (a.type === 'text' && typeof a.text === 'string') {
      const at = point(a.pos) ?? ([a.x, a.y, a.z].every((v) => typeof v === 'number') ? ([a.x, a.y, a.z] as Vec3) : null);
      out.notes.push({
        kind: 'text', pts: a.independent === false && at ? [at] : [], color: color(a.color, 0xffffffff), thick: 1, text: a.text,
        offY: typeof a.yOffset === 'number' ? a.yOffset : 0, maxWidth: typeof a.maxWidth === 'number' ? a.maxWidth : 0,
      });
    } else if (a.type === 'box' && ['minX', 'minY', 'minZ', 'maxX', 'maxY', 'maxZ'].every((key) => typeof a[key] === 'number')) {
      out.notes.push({ kind: 'box', pts: [[a.minX, a.minY, a.minZ] as Vec3, [a.maxX, a.maxY, a.maxZ] as Vec3], color: color(a.color, 0xffffffff), thick });
    } else if (a.type === 'block' && point(a.pos)) {
      const f = point(a.pos)!.map(Math.floor) as Vec3;
      out.notes.push({ kind: 'box', pts: [f, [f[0] + 1, f[1] + 1, f[2] + 1]], color: color(a.color, 0xffffffff), thick });
    }
  }
  return out;
}

/** The size an .snbt structure file says it has. */
export function snbtSize(text: string): Vec3 | null {
  const m = /\bsize\s*:\s*\[\s*(?:I;\s*)?(-?\d+)\s*,\s*(-?\d+)\s*,\s*(-?\d+)/.exec(text);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

// ---------------------------------------------------------------- camera

/** Rows of Rz · Rx · Ry, as GuideNH's view matrix turns. */
export function rotation(c: Camera): number[] {
  const r = Math.PI / 180;
  const [sx, cx, sy, cy, sz, cz] = [Math.sin(c.rotX * r), Math.cos(c.rotX * r), Math.sin(c.rotY * r), Math.cos(c.rotY * r), Math.sin(c.rotZ * r), Math.cos(c.rotZ * r)];
  const ry = [cy, 0, sy, 0, 1, 0, -sy, 0, cy];
  const rx = [1, 0, 0, 0, cx, -sx, 0, sx, cx];
  const rz = [cz, -sz, 0, sz, cz, 0, 0, 0, 1];
  return mul3(rz, mul3(rx, ry));
}

export function mul3(a: number[], b: number[]): number[] {
  const o = new Array<number>(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
  return o;
}

/** A point in view space (x right, y up, z toward the eye), in blocks. */
export function toView(c: Camera, rot: number[], centre: Vec3, p: readonly number[]): Vec3 {
  const d = [p[0] - centre[0], p[1] - centre[1], p[2] - centre[2]];
  return [
    rot[0] * d[0] + rot[1] * d[1] + rot[2] * d[2] + c.offX,
    rot[3] * d[0] + rot[4] * d[1] + rot[5] * d[2] + c.offY,
    rot[6] * d[0] + rot[7] * d[1] + rot[8] * d[2],
  ];
}

/** Lowest and highest block positions, inclusive. */
export type Bounds = [Vec3, Vec3];

export const centreOf = (b: Bounds): Vec3 => [0, 1, 2].map((i) => (b[0][i] + b[1][i] + 1) / 2) as Vec3;

/** How wide and high the blocks' box looks, in pixels at zoom 1. */
export function spans(c: Camera, b: Bounds): [number, number] {
  const rot = rotation(c), centre = c.center ?? centreOf(b);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let k = 0; k < 8; k++) {
    const v = toView({ ...c, offX: 0, offY: 0 }, rot, centre, [k & 1 ? b[1][0] + 1 : b[0][0], k & 2 ? b[1][1] + 1 : b[0][1], k & 4 ? b[1][2] + 1 : b[0][2]]);
    x0 = Math.min(x0, v[0]); x1 = Math.max(x1, v[0]); y0 = Math.min(y0, v[1]); y1 = Math.max(y1, v[1]);
  }
  return [(x1 - x0) * SCALE, (y1 - y0) * SCALE];
}

const clampSide = (span: number) => Math.max(64, Math.min(512, Math.ceil(span) + 16));

/** The scene's size and its camera with the zoom worked out, as GuideNH sizes a scene; bounds null: not known yet. */
export function fit(p: Plan, b: Bounds | null): { w: number; h: number; camera: Camera & { zoom: number } } {
  const c = { ...p.camera };
  let w = p.w ?? DEFAULT_W, h = p.h ?? DEFAULT_H;
  if (c.zoom === undefined) {
    c.zoom = 1;
    if (b) {
      const [sx, sy] = spans(c, b);
      if (sx > 0.5 || sy > 0.5) c.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.min(sx > 0.5 ? w / sx : Infinity, sy > 0.5 ? h / sy : Infinity) * 0.85));
    }
  }
  if (b && (p.w === undefined || p.h === undefined)) {
    const [sx, sy] = spans(c, b);
    if (p.w === undefined && sx * c.zoom > 0.5) w = clampSide(sx * c.zoom);
    if (p.h === undefined && sy * c.zoom > 0.5) h = clampSide(sy * c.zoom);
  }
  return { w, h, camera: c as Camera & { zoom: number } };
}

/** The bounds a plan's files say, without loading them: null when a part's size isn't known. */
export function knownBounds(p: Plan): Bounds | null {
  if (p.lib || p.imports.some((i) => !i.size)) return null;
  const lo: Vec3 = [Infinity, Infinity, Infinity], hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  const add = (a: readonly number[], b: readonly number[]) => {
    for (let i = 0; i < 3; i++) {
      lo[i] = Math.min(lo[i], a[i]);
      hi[i] = Math.max(hi[i], b[i]);
    }
  };
  for (const i of p.imports) add(i.at, i.at.map((v, k) => v + i.size![k] - 1));
  for (const bl of p.blocks) add(bl.at, bl.at);
  return lo[0] === Infinity ? null : [lo, hi];
}
