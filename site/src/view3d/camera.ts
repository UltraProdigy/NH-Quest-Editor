// The orbit camera and picking a block under a point, without a browser.

import type { Block } from './data.ts';
import { blockAt } from './geometry.ts';

export type Mat4 = Float32Array;

export function multiply(a: Mat4, b: Mat4): Mat4 {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
    o[c * 4 + r] = s;
  }
  return o;
}

export function perspective(fovy: number, aspect: number, near: number, far: number): Mat4 {
  const f = 1 / Math.tan(fovy / 2), o = new Float32Array(16);
  o[0] = f / aspect;
  o[5] = f;
  o[10] = (far + near) / (near - far);
  o[11] = -1;
  o[14] = (2 * far * near) / (near - far);
  return o;
}

export function lookAt(eye: readonly number[], at: readonly number[], up: readonly number[]): Mat4 {
  const z = norm([eye[0] - at[0], eye[1] - at[1], eye[2] - at[2]]);
  const x = norm(cross(up, z)), y = cross(z, x);
  const o = new Float32Array(16);
  o.set([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0]);
  o[12] = -dot(x, eye);
  o[13] = -dot(y, eye);
  o[14] = -dot(z, eye);
  o[15] = 1;
  return o;
}

export function invert(m: Mat4): Mat4 | null {
  const inv = new Float32Array(16);
  const a = Array.from(m);
  // Gauss-Jordan on [m | I], column-major in, column-major out.
  const w = Array.from({ length: 4 }, (_, r) => [a[r], a[4 + r], a[8 + r], a[12 + r], +(r === 0), +(r === 1), +(r === 2), +(r === 3)]);
  for (let c = 0; c < 4; c++) {
    let p = c;
    for (let r = c + 1; r < 4; r++) if (Math.abs(w[r][c]) > Math.abs(w[p][c])) p = r;
    if (Math.abs(w[p][c]) < 1e-12) return null;
    [w[c], w[p]] = [w[p], w[c]];
    const d = w[c][c];
    for (let k = 0; k < 8; k++) w[c][k] /= d;
    for (let r = 0; r < 4; r++) if (r !== c) {
      const f = w[r][c];
      for (let k = 0; k < 8; k++) w[r][k] -= f * w[c][k];
    }
  }
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) inv[c * 4 + r] = w[r][4 + c];
  return inv;
}

const cross = (a: readonly number[], b: readonly number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function norm(v: number[]) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

const FOV = (35 * Math.PI) / 180;

/** Turns about a centre: yaw from south toward east, pitch up, distance in radii of the structure's sphere, pan in blocks on the view plane. */
export class Orbit {
  yaw = Math.PI / 6;
  pitch = Math.PI / 7;
  zoom = 1;
  pan = [0, 0];
  centre = [0, 0, 0];
  radius = 1;
  /** Width over height of the view last drawn: a narrow view backs off so the sides fit. */
  aspect = 1;

  fit(min: readonly number[], max: readonly number[]) {
    this.centre = [0, 1, 2].map((i) => (min[i] + max[i]) / 2);
    this.radius = Math.max(0.5, Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2);
  }

  distance() {
    const half = Math.atan(Math.min(1, this.aspect) * Math.tan(FOV / 2));
    return (this.radius / Math.sin(half)) * 1.02 / this.zoom;
  }

  /** The point the camera looks at (centre moved by the pan) and the eye. */
  eye(): { at: number[]; eye: number[]; right: number[]; up: number[] } {
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch), cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const back = [sy * cp, sp, cy * cp];
    const right = [cy, 0, -sy];
    const up = cross(back, right);
    const at = [0, 1, 2].map((i) => this.centre[i] + right[i] * this.pan[0] + up[i] * this.pan[1]);
    const d = this.distance();
    return { at, eye: at.map((v, i) => v + back[i] * d), right, up };
  }

  matrix(aspect: number): { m: Mat4; eye: number[] } {
    this.aspect = aspect;
    const { at, eye } = this.eye();
    const d = this.distance();
    const near = Math.max(0.05, d - this.radius * 2.5), far = d + this.radius * 2.5;
    return { m: multiply(perspective(FOV, aspect, near, far), lookAt(eye, at, [0, 1, 0])), eye };
  }

  rotate(dx: number, dy: number) {
    this.yaw -= dx;
    this.pitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, this.pitch + dy));
  }

  /** Moves by a drag of (dx, dy) of a view `h` high, so the structure follows the pointer. */
  move(dx: number, dy: number, h: number) {
    const perPixel = (2 * this.distance() * Math.tan(FOV / 2)) / Math.max(1, h);
    this.pan[0] -= dx * perPixel;
    this.pan[1] += dy * perPixel;
  }

  zoomBy(k: number) {
    this.zoom = Math.max(0.3, Math.min(30, this.zoom * k));
  }

  /** The ray through a point of the view (0-1 across, 0-1 down). */
  ray(fx: number, fy: number, aspect: number): { from: number[]; dir: number[] } | null {
    const inv = invert(this.matrix(aspect).m);
    if (!inv) return null;
    const nx = fx * 2 - 1, ny = 1 - fy * 2;
    const a = unproject(inv, nx, ny, -1), b = unproject(inv, nx, ny, 1);
    return { from: a, dir: norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]) };
  }
}

function unproject(inv: Mat4, x: number, y: number, z: number) {
  const o = [0, 0, 0, 0];
  for (let r = 0; r < 4; r++) o[r] = inv[r] * x + inv[4 + r] * y + inv[8 + r] * z + inv[12 + r];
  return [o[0] / o[3], o[1] / o[3], o[2] / o[3]];
}

/** The first block a ray meets, stepping cell by cell through the grid (Amanatides and Woo), and the face it enters by. */
export function pick(
  g: Map<number, Block>, from: readonly number[], dir: readonly number[], min: readonly number[], max: readonly number[],
): { block: Block; face: number } | null {
  // Start where the ray enters the blocks' box.
  let t0 = 0, t1 = Infinity, side = -1;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(dir[i]) < 1e-12) {
      if (from[i] < min[i] || from[i] > max[i]) return null;
      continue;
    }
    let a = (min[i] - from[i]) / dir[i], b = (max[i] - from[i]) / dir[i];
    if (a > b) [a, b] = [b, a];
    if (a > t0) {
      t0 = a;
      side = i;
    }
    t1 = Math.min(t1, b);
  }
  if (t0 > t1) return null;
  const p = from.map((v, i) => v + dir[i] * (t0 + 1e-6));
  const cell = p.map(Math.floor);
  const step = dir.map((d) => (d > 0 ? 1 : d < 0 ? -1 : 0));
  const next = cell.map((c, i) => (step[i] > 0 ? (c + 1 - p[i]) / dir[i] : step[i] < 0 ? (c - p[i]) / dir[i] : Infinity));
  const delta = dir.map((d) => (d ? Math.abs(1 / d) : Infinity));
  // Faces as in the mesh files: the one a ray moving along +axis enters by is the cell's negative side.
  const entry = [[6, 5], [2, 1], [4, 3]];
  let face = side < 0 ? 0 : entry[side][step[side] > 0 ? 1 : 0];
  for (let n = 0; n < 4096; n++) {
    const b = blockAt(g, cell[0], cell[1], cell[2]);
    if (b) return { block: b, face };
    const i = next[0] < next[1] ? (next[0] < next[2] ? 0 : 2) : next[1] < next[2] ? 1 : 2;
    if (next[i] + t0 > t1 + 1e-6) return null;
    cell[i] += step[i];
    next[i] += delta[i];
    face = entry[i][step[i] > 0 ? 1 : 0];
  }
  return null;
}
