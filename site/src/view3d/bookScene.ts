// A book page's structure turning slowly, as the Lexica Botania shows its multiblocks. Loaded with the first such page
// on screen (book/spin.ts); shares the one WebGL canvas with every other view.

import type { Gfx } from '../gui/core.ts';
import { animating, invalidate } from '../gui/frame.ts';
import { isSnapshot } from '../version.ts';
import { structureUrl, type StructureEntry } from '../neiStructures.ts';
import { rotation, type Vec3 } from '../guide/scenes.ts';
import { Gl } from './gl.ts';
import { matrix } from './guideScene.ts';
import { Scene } from './scene.ts';

export interface SpinOp { key: object; entry: StructureEntry; parts?: Record<string, number[]>; x: number; y: number; w: number; h: number }

const MAX_DPR = 1.5;
/** Degrees a second: the game turns it one degree a tick. */
const TURN = 20;
const TILT = 25;
const KEEP_GPU = 4;

interface State { scene: Scene | null; failed: boolean; loading: boolean; tries: number; retryAt: number; centre: Vec3; reach: number; high: number; cache: HTMLCanvasElement; used: number }
const states = new WeakMap<object, State>();
const withGpu = new Set<State>();
let clock = 0;

async function load(op: SpinOp, gl: Gl): Promise<Scene> {
  if (isSnapshot()) throw new Error('saved versions have no 3D data');
  const scene = await Scene.load(structureUrl, op.entry.id, gl.maxTexture);
  if (!scene) throw new Error(`no structure ${op.entry.id}`);
  scene.select(0, null);
  const list = Object.entries(op.parts ?? {}).flatMap(([item, at]) => Array.from({ length: Math.floor(at.length / 3) }, (_, i) => ({ item, at: at.slice(i * 3, i * 3 + 3) })));
  if (scene.useBlocks(list)) scene.select(0, null);
  if (!scene.blocks.length) throw new Error('nothing to draw');
  return scene;
}

function measure(st: State, scene: Scene) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const b of scene.blocks) for (const [i, v] of [b.x, b.y, b.z].entries()) {
    lo[i] = Math.min(lo[i], v);
    hi[i] = Math.max(hi[i], v + 1);
  }
  st.centre = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  st.reach = Math.hypot(hi[0] - lo[0], hi[2] - lo[2]) / 2;
  st.high = hi[1] - lo[1];
}

function fail(st: State, e: unknown) {
  if (!st.failed) console.warn('Book structure:', e);
  st.failed = true;
  invalidate();
}

/** Draws it; false when it can't be (no WebGL, no data), so the page shows what it has instead. */
export function drawSpin(gfx: Gfx, op: SpinOp): boolean {
  let st = states.get(op.key);
  if (!st) states.set(op.key, (st = { scene: null, failed: false, loading: false, tries: 0, retryAt: 0, centre: [0, 0, 0], reach: 1, high: 1, cache: document.createElement('canvas'), used: 0 }));
  st.used = ++clock;
  const gl = Gl.get();
  // A lost context comes back: wait for it.
  if (!gl && !Gl.lostOne()) fail(st, new Error('no WebGL'));
  if (st.failed || !gl) return false;
  if (!st.scene && !st.loading && performance.now() >= st.retryAt) {
    st.loading = true;
    const s = st;
    load(op, gl).then((scene) => {
      s.scene = scene;
      s.loading = false;
      measure(s, scene);
      invalidate();
    }, (e) => {
      s.loading = false;
      if (e instanceof TypeError && ++s.tries < 4) {
        s.retryAt = performance.now() + 3000 * s.tries;
        setTimeout(invalidate, 3000 * s.tries + 50);
      } else fail(s, e);
    });
  }
  if (!st.scene) return true;
  const x0 = gfx.dx(op.x), y0 = gfx.dy(op.y), w = gfx.dx(op.x + op.w) - x0, h = gfx.dy(op.y + op.h) - y0;
  if (w < 2 || h < 2) return true;
  const k = Math.min(1, MAX_DPR / (window.devicePixelRatio || 1));
  const rw = Math.max(1, Math.round(w * k)), rh = Math.max(1, Math.round(h * k));
  animating();
  const scene = st.scene;
  try {
    if (!scene.ready(gl)) scene.upload(gl);
    if (scene.animated) scene.animate(gl, gfx.now);
    const t = TILT * (Math.PI / 180);
    const tall = st.high * Math.cos(t) + 2 * st.reach * Math.sin(t), wide = 2 * st.reach;
    const zoom = (Math.min(op.w / wide, op.h / tall) * 0.92) / 10;
    const cam = { rotX: TILT, rotY: (gfx.now / 1000) * TURN, rotZ: 0, offX: 0, offY: 0, zoom };
    const r = rotation(cam), c0 = st.centre;
    scene.sort(gl, [0, 1, 2].map((i) => c0[i] + r[6 + i] * 1000));
    gl.draw(scene.gpu!, matrix(cam, st.centre, op.w, op.h), rw, rh);
    if (st.cache.width !== rw || st.cache.height !== rh) {
      st.cache.width = rw;
      st.cache.height = rh;
    }
    const c = st.cache.getContext('2d')!;
    c.clearRect(0, 0, rw, rh);
    c.drawImage(gl.canvas, 0, gl.canvas.height - rh, rw, rh, 0, 0, rw, rh);
  } catch (e) {
    fail(st, e);
    return false;
  }
  withGpu.add(st);
  if (withGpu.size > KEEP_GPU) {
    const old = [...withGpu].sort((a, b) => a.used - b.used)[0];
    old.scene?.drop(gl);
    withGpu.delete(old);
  }
  const g = gfx.g;
  g.save();
  g.imageSmoothingEnabled = k < 1;
  g.drawImage(st.cache, 0, 0, rw, rh, x0, y0, w, h);
  g.restore();
  return true;
}
