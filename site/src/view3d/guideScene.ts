// The guide's 3D scenes, drawn as GuideNH draws them: its orthographic camera, annotations, background, grid and
// layer buttons. All share the one WebGL canvas; each keeps its last picture and draws again only when it changed.
// Loaded with the first scene on screen (guide/sceneHost.ts).

import { pointer, type Gfx, type TouchView } from '../gui/core.ts';
import { touchInput } from '../gui/screen.ts';
import { animating, invalidate } from '../gui/frame.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { isSnapshot } from '../version.ts';
import { structureUrl } from '../neiStructures.ts';
import type { GuideNode } from '../guide/model.ts';
import { scenePlaceholder } from '../guide/sceneHost.ts';
import {
  BUTTON, BUTTON_GAP, BUTTONS_OUT, MAX_ZOOM, MIN_ZOOM, SCALE, centreOf, fit, rotation, toView,
  type Bounds, type Camera, type Note, type Plan, type Vec3,
} from '../guide/scenes.ts';
import { controlsOf, findShape } from './data.ts';
import { Gl } from './gl.ts';
import { loadIndex, Scene } from './scene.ts';

/** What the page gives a scene: its tag, plan, box (scaled by k when the page is narrower) and annotation tooltips. */
export interface SceneOp { node: GuideNode; plan: Plan; x: number; y: number; w: number; h: number; k: number }
export interface Host { changed(node: GuideNode, b: Bounds): void }

const MAX_DPR = 1.5;
const TURN = 0.5;
const WHEEL = 1.1;
const CLICK_SLOP = 4;
/** Scenes that keep their buffers on the GPU when not drawn. */
const KEEP_GPU = 6;
const BG = 0xff0a0a10;
const BORDER = 0xff2e2e3a;
const BUBBLE = 0xcc0e0e20;

type Cam = Camera & { zoom: number };
interface State {
  scene: Scene | null;
  failed: boolean;
  loading: boolean;
  /** Failed loads so far, and when the next try may start (a dropped connection gets a few more). */
  tries: number;
  retryAt: number;
  bounds: Bounds | null;
  centre: Vec3;
  cam: Cam;
  /** The camera the scene starts with, for the reset button; and the box it was worked out for. */
  start: Cam;
  fitFor: string;
  touched: boolean;
  layer: number | null;
  grid: boolean;
  cache: HTMLCanvasElement;
  dirty: boolean;
  drawnAt: string;
  used: number;
  guiToCss: number;
  /** A StructureLib scene's tiers when the page lets them change, and the one shown. */
  tiers: number[];
  tier: number;
  stopLost?: () => void;
  stopRestored?: () => void;
  /** Failed because the context was lost: drawn again when it is back. */
  lost?: boolean;
  /** Tapped: an up or down drag turns it instead of scrolling the page. */
  active?: boolean;
}

const states = new WeakMap<GuideNode, State>();
const withGpu = new Set<State>();
let clock = 0;

function stateOf(op: SceneOp): State {
  let st = states.get(op.node);
  if (!st) {
    const cam = { ...op.plan.camera, zoom: op.plan.camera.zoom ?? 1 };
    st = {
      scene: null, failed: false, loading: false, tries: 0, retryAt: 0, bounds: null, centre: [0, 0, 0], cam, start: cam, fitFor: '', touched: false,
      layer: null, grid: op.plan.showGrid, cache: document.createElement('canvas'), dirty: true, drawnAt: '', used: 0, guiToCss: 1,
      tiers: [], tier: op.plan.lib?.tier ?? 1,
    };
    states.set(op.node, st);
  }
  return st;
}

const TURNS: Record<string, number> = { south: 0, east: 1, north: 2, west: 3 };
const sameItem = (a: string, b: string) => a.toLowerCase().replace(/@0$/, '') === b.toLowerCase().replace(/@0$/, '');
const at = (p: readonly number[]) => `${p[0]},${p[1]},${p[2]}`;

async function load(plan: Plan, gl: Gl): Promise<Scene> {
  if (isSnapshot()) throw new Error('saved versions have no 3D data');
  const index = await loadIndex(structureUrl);
  let scene: Scene | null;
  if (plan.lib) {
    const entry = index.structures.find((s) => sameItem(s.item, plan.lib!.item));
    if (!entry) throw new Error(`no structure for ${plan.lib.item}`);
    scene = await Scene.load(structureUrl, entry.id, gl.maxTexture);
    if (scene) {
      // GuideNH builds GregTech's controllers facing north, the export south; others as StructureLib's default (north).
      const want = TURNS[plan.lib.facing ?? 'north'] ?? 2;
      scene.turns = (want - (entry.id.startsWith('gt:') ? 0 : 2) + 4) % 4;
      scene.shape = findShape(scene.choices, plan.lib.tier, {});
    }
  } else {
    const parts = plan.imports.map((i) => {
      const e = index.scenes?.find((s) => s.sha1 === i.scene);
      if (!e) throw new Error(`no scene file ${i.scene}`);
      return { file: e.file, shape: () => 0, at: i.at };
    });
    scene = await Scene.compose(structureUrl, parts, gl.maxTexture);
  }
  if (!scene) throw new Error('no structure');
  if (plan.blocks.length || plan.remove.length || plan.cleared.length) {
    scene.fix();
    await scene.place(plan.blocks);
    const cleared = new Set(plan.cleared.map(at));
    scene.remove((b, p) => cleared.has(at([b.x, b.y, b.z])) || (!!p && plan.remove.includes(p.block)));
  }
  scene.select(scene.shape, null);
  if (!scene.blocks.length) throw new Error('nothing to draw');
  return scene;
}

function boundsOf(scene: Scene): Bounds {
  const lo: Vec3 = [Infinity, Infinity, Infinity], hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const b of scene.blocks) {
    lo[0] = Math.min(lo[0], b.x); lo[1] = Math.min(lo[1], b.y); lo[2] = Math.min(lo[2], b.z);
    hi[0] = Math.max(hi[0], b.x); hi[1] = Math.max(hi[1], b.y); hi[2] = Math.max(hi[2], b.z);
  }
  return [lo, hi];
}

/** The camera for the scene's box; kept once someone moved it. */
function fitCamera(st: State, op: SceneOp) {
  const key = `${op.w}x${op.h}`;
  if (st.fitFor === key || !st.bounds) return;
  const f = fit(op.plan, st.bounds);
  const cam = { ...f.camera, zoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, f.camera.zoom * (op.w / f.w))) };
  st.start = cam;
  st.centre = op.plan.camera.center ?? centreOf(st.bounds);
  if (!st.touched) st.cam = { ...cam };
  st.fitFor = key;
  st.dirty = true;
}

/** Clip space from world space, column-major, for a w x h box in GUI pixels. */
export function matrix(c: Cam, centre: Vec3, w: number, h: number): Float32Array {
  const r = rotation(c), s = SCALE * c.zoom, ax = (2 * s) / w, ay = (2 * s) / h;
  const rc = [0, 1, 2].map((i) => r[i * 3] * centre[0] + r[i * 3 + 1] * centre[1] + r[i * 3 + 2] * centre[2]);
  const m = new Float32Array(16);
  m[0] = ax * r[0]; m[4] = ax * r[1]; m[8] = ax * r[2]; m[12] = ax * (c.offX - rc[0]);
  m[1] = ay * r[3]; m[5] = ay * r[4]; m[9] = ay * r[5]; m[13] = ay * (c.offY - rc[1]);
  m[2] = -r[6] / 2000; m[6] = -r[7] / 2000; m[10] = -r[8] / 2000; m[14] = rc[2] / 2000 - 0.5;
  m[15] = 1;
  return m;
}

/** A point of the scene on the page, in GUI pixels from the box's corner. */
function project(st: State, op: SceneOp, p: readonly number[]): [number, number] {
  const v = toView(st.cam, rotation(st.cam), st.centre, p), s = SCALE * st.cam.zoom;
  return [op.w / 2 + v[0] * s, op.h / 2 - v[1] * s];
}

function gridLines(b: Bounds): Float32Array {
  const out: number[] = [], y = b[0][1], x0 = b[0][0] - 1, x1 = b[1][0] + 2, z0 = b[0][2] - 1, z1 = b[1][2] + 2;
  for (let x = x0; x <= x1; x++) out.push(x, y, z0, x, y, z1);
  for (let z = z0; z <= z1; z++) out.push(x0, y, z, x1, y, z);
  return new Float32Array(out);
}

function decorate(st: State, gl: Gl) {
  const s = st.scene;
  if (!s?.ready(gl)) return;
  for (const k of s.gpu.marks ?? []) gl.gl.deleteBuffer(k.buf);
  s.gpu.marks = [];
  if (st.grid && st.bounds) {
    const g = gridLines(st.bounds);
    s.gpu.marks.push({ buf: gl.lines(g), count: g.length / 3, col: [1, 1, 1, 0.3], depth: true });
  }
}

function render(st: State, op: SceneOp, gl: Gl, rw: number, rh: number) {
  const s = st.scene!;
  if (!s.ready(gl)) {
    s.upload(gl);
    decorate(st, gl);
  }
  if (!s.ready(gl)) return;
  const r = rotation(st.cam);
  s.sort(gl, [0, 1, 2].map((i) => st.centre[i] + r[6 + i] * 1000));
  gl.draw(s.gpu, matrix(st.cam, st.centre, op.w, op.h), rw, rh);
  if (st.cache.width !== rw || st.cache.height !== rh) {
    st.cache.width = rw;
    st.cache.height = rh;
  }
  const c = st.cache.getContext('2d')!;
  c.clearRect(0, 0, rw, rh);
  c.drawImage(gl.canvas, 0, gl.canvas.height - rh, rw, rh, 0, 0, rw, rh);
  st.dirty = false;
  st.drawnAt = `${rw}x${rh}`;
}

function fail(st: State, e: unknown) {
  if (!st.failed) console.warn('Guide scene:', e);
  st.failed = true;
  if (!st.lost) {
    st.stopLost?.();
    st.stopRestored?.();
  }
  invalidate();
}

/** The buttons beside an interactive scene, top to bottom. */
function buttons(st: State, op: SceneOp): { label: string; act: () => void }[] {
  if (!op.plan.interactive || st.failed || !st.scene) return [];
  const zoom = (k: number) => () => {
    st.cam.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, st.cam.zoom * k));
    st.touched = true;
  };
  const out = [
    { label: '+', act: zoom(WHEEL * WHEEL) },
    { label: '-', act: zoom(1 / (WHEEL * WHEEL)) },
    { label: '\u2302', act: () => {
      st.cam = { ...st.start };
      st.touched = false;
    } },
  ];
  if (op.plan.grid) out.push({ label: '#', act: () => {
    st.grid = !st.grid;
    const gl = Gl.get();
    if (gl) decorate(st, gl);
  } });
  const layers = st.scene.layers();
  if (op.plan.layers && layers.length > 1) {
    const step = (d: number) => () => {
      const i = st.layer === null ? (d > 0 ? -1 : layers.length) : layers.indexOf(st.layer);
      const next = i + d;
      st.layer = next < 0 || next >= layers.length ? null : layers[next];
      st.scene!.layer = st.layer;
      st.scene!.select(st.scene!.shape, Gl.get());
      const gl = Gl.get();
      if (gl) decorate(st, gl);
    };
    out.push({ label: '^', act: step(1) }, { label: 'v', act: step(-1) });
  }
  return out;
}

const buttonAt = (op: SceneOp, i: number): [number, number] => [op.x + op.w + BUTTONS_OUT, op.y + i * (BUTTON + BUTTON_GAP)];

function overButton(st: State, op: SceneOp, x: number, y: number): number {
  const list = buttons(st, op);
  for (let i = 0; i < list.length; i++) {
    const [bx, by] = buttonAt(op, i);
    if (x >= bx && x < bx + BUTTON && y >= by && y < by + BUTTON) return i;
  }
  return -1;
}

export function draw(gfx: Gfx, op: SceneOp, mx: number, my: number, host: Host) {
  const st = stateOf(op);
  st.used = ++clock;
  if (op.plan.background) {
    gfx.fill(op.x, op.y, op.w, op.h, BG);
    border(gfx, op, BORDER);
  }
  const gl = Gl.get();
  if (!gl && !st.failed && !Gl.lostOne()) fail(st, new Error('no WebGL'));
  if (!st.scene && !st.loading && !st.failed && gl && performance.now() >= st.retryAt) {
    st.loading = true;
    st.stopLost ??= gl.whenLost(() => {
      if (st.failed) return;
      st.lost = true;
      fail(st, new Error('WebGL context lost'));
    });
    st.stopRestored ??= gl.whenRestored(() => {
      if (!st.lost) return;
      st.lost = st.failed = false;
      st.drawnAt = '';
      st.dirty = true;
      invalidate();
    });
    load(op.plan, gl).then((scene) => {
      st.scene = scene;
      st.loading = false;
      st.bounds = boundsOf(scene);
      const lib = op.plan.lib;
      if (lib && !lib.locked && op.plan.interactive && !op.plan.blocks.length && !op.plan.remove.length) {
        st.tiers = controlsOf(scene.file, scene.choices).find((c) => c.kind === 'tier')?.values ?? [];
        st.tier = scene.choices.find((c) => c.shape === scene.shape)?.tier ?? lib.tier;
      }
      host.changed(op.node, st.bounds);
      invalidate();
    }, (e) => {
      st.loading = false;
      if (e instanceof TypeError && ++st.tries < 4) {
        st.retryAt = performance.now() + 3000 * st.tries;
        setTimeout(invalidate, 3000 * st.tries + 50);
      } else fail(st, e);
    });
  }
  if (st.failed || !gl) return scenePlaceholder(gfx, op);
  if (!st.scene) return;
  fitCamera(st, op);
  const x0 = gfx.dx(op.x), y0 = gfx.dy(op.y), w = gfx.dx(op.x + op.w) - x0, h = gfx.dy(op.y + op.h) - y0;
  const canvas = gfx.g.canvas;
  if (w < 2 || h < 2 || x0 >= canvas.width || y0 >= canvas.height || x0 + w <= 0 || y0 + h <= 0) return;
  const dpr = window.devicePixelRatio || 1;
  st.guiToCss = gfx.base / dpr;
  const k = Math.min(1, MAX_DPR / dpr);
  const rw = Math.max(1, Math.round(w * k)), rh = Math.max(1, Math.round(h * k));
  if (st.scene.animated) {
    animating();
    if (st.scene.animate(gl, gfx.now)) st.dirty = true;
  }
  if (st.dirty || st.drawnAt !== `${rw}x${rh}`) {
    try {
      render(st, op, gl, rw, rh);
    } catch (e) {
      fail(st, e);
      return;
    }
    withGpu.add(st);
    if (withGpu.size > KEEP_GPU) {
      const old = [...withGpu].sort((a, b) => a.used - b.used)[0];
      old.scene?.drop(gl);
      old.drawnAt = '';
      withGpu.delete(old);
    }
  }
  const g = gfx.g;
  g.save();
  g.imageSmoothingEnabled = k < 1;
  g.drawImage(st.cache, 0, 0, rw, rh, x0, y0, w, h);
  g.restore();
  gfx.clip(op.x, op.y, op.w, op.h);
  notes(gfx, st, op);
  if (op.plan.label) drawString(gfx, op.plan.label, op.x + 4, op.y + op.h - 12, 0xffffffff, true);
  drawTiers(gfx, st, op);
  if (st.layer !== null) {
    const layers = st.scene.layers();
    drawString(gfx, `${layers.indexOf(st.layer) + 1}/${layers.length}`, op.x + 4, op.y + 4, 0xffffffff, true);
  }
  gfx.endClip();
  const list = buttons(st, op), over = overButton(st, op, mx, my);
  list.forEach((b, i) => {
    const [bx, by] = buttonAt(op, i);
    gfx.fill(bx, by, BUTTON, BUTTON, i === over ? 0xff3c3c4c : 0xff1c1c26);
    border(gfx, { x: bx, y: by, w: BUTTON, h: BUTTON }, 0xff5a5a6a);
    drawString(gfx, b.label, bx + (BUTTON - stringWidth(b.label)) / 2, by + 4, 0xffe0e0e0);
  });
}

// ---------------------------------------------------------------- tier slider

const SLIDER_H = 12;
const sliderBox = (op: SceneOp) => ({ x: op.x + 4, y: op.y + op.h - SLIDER_H - 3, w: op.w - 8, h: SLIDER_H });
const tierLabel = (st: State) => `Tier ${st.tier}`;
const trackOf = (st: State, op: SceneOp) => {
  const b = sliderBox(op), lw = stringWidth(`Tier ${Math.max(...st.tiers)}`) + 6;
  return { x: b.x + lw, y: b.y, w: Math.max(10, b.w - lw), h: b.h };
};
const onSlider = (st: State, op: SceneOp, x: number, y: number) => {
  if (st.tiers.length < 2) return false;
  const b = sliderBox(op);
  return x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;
};

function drawTiers(gfx: Gfx, st: State, op: SceneOp) {
  if (st.tiers.length < 2) return;
  const b = sliderBox(op), t = trackOf(st, op);
  drawString(gfx, tierLabel(st), b.x, b.y + 2, 0xffffffff, true);
  gfx.fill(t.x, t.y + 5, t.w, 2, 0xff5a5a6a);
  const i = Math.max(0, st.tiers.indexOf(st.tier));
  const kx = t.x + Math.round((i / (st.tiers.length - 1)) * (t.w - 4));
  gfx.fill(kx, t.y + 1, 4, 10, 0xffe0e0e0);
  border(gfx, { x: kx, y: t.y + 1, w: 4, h: 10 }, 0xff1c1c26);
}

function setTierAt(st: State, op: SceneOp, x: number) {
  const t = trackOf(st, op);
  const i = Math.max(0, Math.min(st.tiers.length - 1, Math.round(((x - t.x) / Math.max(1, t.w - 4)) * (st.tiers.length - 1))));
  if (st.tiers[i] === st.tier || !st.scene) return;
  st.tier = st.tiers[i];
  st.layer = null;
  st.scene.layer = null;
  const gl = Gl.get();
  st.scene.select(findShape(st.scene.choices, st.tier, {}), gl);
  if (gl) decorate(st, gl);
  st.dirty = true;
  invalidate();
}

function border(gfx: Gfx, r: { x: number; y: number; w: number; h: number }, c: number) {
  gfx.fill(r.x, r.y, r.w, 1, c);
  gfx.fill(r.x, r.y + r.h - 1, r.w, 1, c);
  gfx.fill(r.x, r.y + 1, 1, r.h - 2, c);
  gfx.fill(r.x + r.w - 1, r.y + 1, 1, r.h - 2, c);
}

const css = (c: number) => `rgba(${(c >>> 16) & 255},${(c >>> 8) & 255},${c & 255},${((c >>> 24) & 255) / 255})`;
const BOX_EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
const corners = (n: Note) => Array.from({ length: 8 }, (_, i) => [n.pts[i & 1 ? 1 : 0][0], n.pts[i & 2 ? 1 : 0][1], n.pts[i & 4 ? 1 : 0][2]]);

/** Lines, boxes and diamonds over the picture, and ponder text bubbles. */
function notes(gfx: Gfx, st: State, op: SceneOp) {
  const g = gfx.g, s = SCALE * st.cam.zoom;
  const X = (x: number) => gfx.ox + (op.x + x) * gfx.s, Y = (y: number) => gfx.oy + (op.y + y) * gfx.s;
  for (const n of op.plan.notes) {
    g.save();
    g.strokeStyle = g.fillStyle = css(n.color);
    g.lineWidth = Math.max(1, (n.thick / 32) * s * gfx.s);
    g.lineJoin = 'round';
    if (n.kind === 'box' || n.kind === 'line') {
      g.beginPath();
      if (n.kind === 'box') {
        const c = corners(n).map((p) => project(st, op, p));
        for (const [a, b] of BOX_EDGES) {
          g.moveTo(X(c[a][0]), Y(c[a][1]));
          g.lineTo(X(c[b][0]), Y(c[b][1]));
        }
      } else n.pts.forEach((p, i) => {
        const [x, y] = project(st, op, p);
        if (i) g.lineTo(X(x), Y(y));
        else g.moveTo(X(x), Y(y));
      });
      g.stroke();
    } else if (n.kind === 'diamond') {
      const [x, y] = project(st, op, n.pts[0]), r = 6 * gfx.s;
      g.beginPath();
      g.moveTo(X(x), Y(y) - r);
      g.lineTo(X(x) + r, Y(y));
      g.lineTo(X(x), Y(y) + r);
      g.lineTo(X(x) - r, Y(y));
      g.closePath();
      g.fill();
      g.lineWidth = Math.max(1, gfx.s);
      g.strokeStyle = 'rgba(0,0,0,0.7)';
      g.stroke();
    }
    g.restore();
    if (n.kind === 'text' && n.text) bubble(gfx, st, op, n);
  }
}

function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (line && stringWidth(next) > width) {
        out.push(line);
        line = word;
      } else line = next;
    }
    out.push(line);
  }
  return out;
}

function bubble(gfx: Gfx, st: State, op: SceneOp, n: Note) {
  const room = Math.max(40, op.w - 16);
  const lines = wrap(n.text!, n.maxWidth ? Math.min(n.maxWidth, room) : room);
  const bw = Math.max(...lines.map(stringWidth)) + 8, bh = lines.length * 10 + 5;
  const [cx, cy] = n.pts.length ? project(st, op, n.pts[0]) : [op.w / 2, op.h / 2 + (n.offY ?? 0)];
  const bx = op.x + Math.max(0, Math.min(op.w - bw, Math.round(cx - bw / 2))), by = op.y + Math.max(0, Math.min(op.h - bh, Math.round(cy - bh / 2)));
  gfx.fill(bx, by, bw, bh, BUBBLE);
  border(gfx, { x: bx, y: by, w: bw, h: bh }, n.color);
  lines.forEach((l, i) => drawString(gfx, l, bx + 4, by + 3 + i * 10, 0xffffffff, true));
}

/** The annotation under a point of the page with something to show, or -1. */
export function noteAt(op: SceneOp, x: number, y: number): number {
  const st = states.get(op.node);
  if (!st?.scene || st.failed || x < op.x || y < op.y || x >= op.x + op.w || y >= op.y + op.h) return -1;
  const px = x - op.x, py = y - op.y;
  let hit = -1;
  op.plan.notes.forEach((n, i) => {
    if (!n.kids) return;
    if (n.kind === 'diamond') {
      const [dx, dy] = project(st, op, n.pts[0]);
      if (Math.abs(px - dx) + Math.abs(py - dy) <= 7) hit = i;
    } else if (n.kind === 'line') {
      for (let k = 1; k < n.pts.length; k++) if (segment(project(st, op, n.pts[k - 1]), project(st, op, n.pts[k]), px, py) <= 4) hit = i;
    } else if (n.kind === 'box' && inside(corners(n).map((p) => project(st, op, p)), px, py)) hit = i;
  });
  return hit;
}

function segment(a: [number, number], b: [number, number], x: number, y: number) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l)) : 0;
  return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
}

/** Inside the outline of a box's projected corners (their convex hull). */
function inside(pts: [number, number][], x: number, y: number) {
  const s = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: [number, number][]) => {
    const h: [number, number][] = [];
    for (const p of list) {
      while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop();
      h.push(p);
    }
    return h.slice(0, -1);
  };
  const hull = [...half(s), ...half([...s].reverse())];
  if (hull.length < 3) return false;
  return hull.every((p, i) => cross(p, hull[(i + 1) % hull.length], [x, y]) >= 0);
}

function turn(st: State, dx: number, dy: number) {
  st.cam.rotY += dx * TURN;
  st.cam.rotX += dy * TURN;
  st.touched = true;
  st.dirty = true;
  invalidate();
}

function pan(st: State, dx: number, dy: number) {
  const s = SCALE * st.cam.zoom;
  st.cam.offX += dx / s;
  st.cam.offY -= dy / s;
  st.touched = true;
  st.dirty = true;
  invalidate();
}

/** A press on a scene or its buttons; true when the scene takes it. */
export function mouseDown(op: SceneOp, x: number, y: number, b: number): boolean {
  const st = states.get(op.node);
  if (!st?.scene || st.failed || !op.plan.interactive) return false;
  const i = overButton(st, op, x, y);
  if (i >= 0) {
    if (b === 0) buttons(st, op)[i].act();
    st.dirty = true;
    invalidate();
    return true;
  }
  if (x < op.x || y < op.y || x >= op.x + op.w || y >= op.y + op.h) return false;
  if (pointer.touch) st.active = true;
  if (b === 0 && onSlider(st, op, x, y)) {
    setTierAt(st, op, x);
    let from: number | null = null;
    const move = (e: MouseEvent) => {
      from ??= e.clientX;
      setTierAt(st, op, x + (e.clientX - from) / st.guiToCss);
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    return true;
  }
  let last: [number, number] | null = null, moved = 0;
  const move = (e: MouseEvent) => {
    if (last) {
      const dx = (e.clientX - last[0]) / st.guiToCss, dy = (e.clientY - last[1]) / st.guiToCss;
      moved += Math.abs(dx) + Math.abs(dy);
      if (moved > CLICK_SLOP) (b === 0 ? turn : pan)(st, dx, dy);
    }
    last = [e.clientX, e.clientY];
  };
  const up = () => {
    window.removeEventListener('mousemove', move);
    window.removeEventListener('mouseup', up);
  };
  window.addEventListener('mousemove', move);
  window.addEventListener('mouseup', up);
  return true;
}

export function scroll(op: SceneOp, x: number, y: number, d: number): boolean {
  const st = states.get(op.node);
  if (!st?.scene || st.failed || !op.plan.interactive || x < op.x || y < op.y || x >= op.x + op.w || y >= op.y + op.h) return false;
  st.cam.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, st.cam.zoom * (d < 0 ? WHEEL : 1 / WHEEL)));
  st.touched = true;
  st.dirty = true;
  invalidate();
  return true;
}

/** One finger turns the scene (up or down only once tapped, else the page scrolls), two zoom and move it. */
export function touchView(op: SceneOp, x: number, y: number): TouchView | undefined {
  const st = states.get(op.node);
  if (!st?.scene || st.failed || !op.plan.interactive || x < op.x || y < op.y || x >= op.x + op.w || y >= op.y + op.h) return undefined;
  let finger: [number, number] | null = null, pinchAt: [number, number] | null = null, zoom0 = st.cam.zoom;
  if (touchInput.vertical && !st.active) return undefined;
  if (onSlider(st, op, x, y)) {
    return {
      zoomable: false,
      beginDrag(mx) { setTierAt(st, op, mx); },
      dragTo(mx) { setTierAt(st, op, mx); },
      endDrag() {},
      stopFling() {},
      pointAt: (mx, my) => [mx, my],
      zoomLevel: () => 1,
      pinchTo() {},
    };
  }
  return {
    zoomable: true,
    beginDrag(mx, my) {
      finger = [mx, my];
      pinchAt = null;
      zoom0 = st.cam.zoom;
    },
    dragTo(mx, my) {
      if (!finger) return;
      turn(st, mx - finger[0], my - finger[1]);
      finger = [mx, my];
    },
    endDrag() {
      finger = null;
    },
    stopFling() {},
    pointAt: (mx, my) => [mx, my],
    zoomLevel: () => 1,
    pinchTo(z, px, py, mx, my) {
      const from = pinchAt ?? [px, py];
      st.cam.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom0 * z));
      pan(st, mx - from[0], my - from[1]);
      pinchAt = [mx, my];
    },
  };
}
