// What the map is made of: a star chart for each tab, and the metal settings that entries sit in. No browser.

import { BRASS, cloud, COPPER, grain, IRON, PAPER_TONES, relief, Sheet, SILVER, tone, type Height, type Ramp } from './paint.ts';
import type { Shape } from './map.ts';

// ---------------------------------------------------------------- settings

/** A setting's size, with its cell's middle in its own. */
export const MEDAL = 30;
/** What icons lie on: dark enamel, or paper for those that are hard to see on it. */
export const ENAMEL = 0x2b2536, VELLUM = 0xe0cb9f;
const ENAMEL_TONES: Ramp = [0x100d16, 0x1a1622, 0x241e2e, 0x30293d, 0x3e364e, 0x4e4562];

/** How deep inside an entry's outline a pixel is, from the middle. */
function depth(shape: Shape, x: number, y: number): number {
  const ax = Math.abs(x), ay = Math.abs(y);
  if (shape === 'round') return 12 - Math.hypot(x, y);
  // A hexagon that points to both sides, and a square plate without its corners.
  if (shape === 'secondary') return Math.min(11.4 - ay, 11.4 - (ax * 0.866 + ay * 0.5));
  return Math.min(11 - ax, 11 - ay, 18.4 - ax - ay);
}

export interface Setting {
  shape: Shape;
  /** Gilt, with points to four sides. */
  special: boolean;
  /** Nothing to open: dull. */
  plain: boolean;
  over: boolean;
  ground: 'dark' | 'light';
}
const METALS: Record<Shape, Ramp> = { round: COPPER, secondary: SILVER, plain: IRON };

export function medal({ shape, special, plain, over, ground }: Setting): Sheet {
  const s = new Sheet(MEDAL, MEDAL), mid = (MEDAL - 1) / 2;
  const deep = (px: number, py: number) => {
    const x = px - mid, y = py - mid, d = depth(shape, x, y);
    if (!special) return d;
    // Between the points of a plate are its corners, so its points stand there.
    const [u, v] = shape === 'plain' ? [(Math.abs(x) + Math.abs(y)) * 0.707, Math.abs(Math.abs(x) - Math.abs(y)) * 0.707] : [Math.max(Math.abs(x), Math.abs(y)), Math.min(Math.abs(x), Math.abs(y))];
    const point = Math.min((shape === 'plain' ? 17 : 14.8) - u - v * 1.1, 4 - v);
    return Math.max(d, u > 9 ? point : -1);
  };
  const high: Height = (x, y) => {
    const d = deep(x, y), at = depth(shape, x - mid, y - mid);
    if (d < 0) return null;
    return at > 3.2 ? 0 : d < 1 ? 0.4 : at > 2.2 ? 0.9 : 2.2;
  };
  const metal = special ? BRASS : METALS[shape];
  relief(s, [0, 0, MEDAL, MEDAL], high, {
    ramp: metal, steep: 0.13,
    flat: (x, y) => (deep(x, y) < 0.9 ? 0.05 : (plain ? 0.26 : special ? 0.62 : 0.58) + (over ? 0.24 : 0) + (cloud(x, y, 5, 3) - 0.5) * 0.22),
  });
  for (let y = 0; y < MEDAL; y++) for (let x = 0; x < MEDAL; x++) {
    const d = depth(shape, x - mid, y - mid);
    if (d <= 3) continue;
    const r = Math.hypot(x - mid + 2, y - mid + 2) / 12, rim = d < 4 ? 0.3 : 0;
    s.put(x, y, ground === 'light' ? tone(PAPER_TONES, (over ? 1 : 0.88) - r * 0.2 - rim, x, y) : tone(ENAMEL_TONES, (over ? 0.95 : 0.72) - r * 0.5 - rim * 0.8, x, y));
  }
  return s;
}

/** A glow behind the entry that an address names. */
export function glow(size: number): Sheet {
  const s = new Sheet(size, size), mid = (size - 1) / 2;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const r = Math.hypot(x - mid, y - mid) / mid, ray = 0.75 + 0.25 * Math.cos(Math.atan2(y - mid, x - mid) * 12);
    if (r < 1) s.put(x, y, 0xffe08a, Math.round((1 - r) * ray * 9) / 9);
  }
  return s;
}

/** A small seal with a sign of 5 pixels on an entry's rim. */
export function seal(rows: readonly string[], color: number): Sheet {
  const s = new Sheet(11, 11);
  for (let y = 0; y < 11; y++) for (let x = 0; x < 11; x++) {
    const r = Math.hypot(x - 5, y - 5);
    if (r > 5.4) continue;
    s.put(x, y, r > 4.5 ? 0x07060a : r > 3.6 && r <= 4.5 ? tone(BRASS, 0.55 - (x + y - 10) * 0.05, x, y) : 0x120e18);
  }
  s.box(3, 3, 5, 5, 0x120e18);
  s.sign(rows, 3, 3, color);
  return s;
}

// ---------------------------------------------------------------- the star chart

/** A chart's size; it goes on without a seam after that. */
export const CHART = 512;
const mod = (v: number) => ((v % CHART) + CHART) % CHART;
class Sky extends Sheet {
  constructor() {
    super(CHART, CHART);
  }
  put(x: number, y: number, color: number, alpha = 1) {
    super.put(mod(x), mod(y), color, alpha);
  }
}

/** The colours of a tab's sky. */
export interface SkyInk {
  /** The dark, from its deepest to its clouds. */
  sky: Ramp;
  line: number;
  star: number;
}

/** A dial as engraved on brass instruments: circles, marks around them and a figure inside. */
function dial(s: Sheet, cx: number, cy: number, r: number, seed: number, ink: SkyInk) {
  const at = (turn: number, k: number): [number, number] => [Math.round(cx + Math.sin(turn * Math.PI * 2) * k), Math.round(cy - Math.cos(turn * Math.PI * 2) * k)];
  const { line } = ink, GOLD = 0xb8955a;
  for (const [k, a] of [[1, 0.5], [0.93, 0.3], [0.62, 0.36], [0.58, 0.18], [0.2, 0.4]]) s.ring(cx, cy, Math.round(r * k), k === 1 || k === 0.2 ? GOLD : line, a);
  const marks = [48, 60, 72][seed % 3];
  for (let i = 0; i < marks; i++) s.line(...at(i / marks, r * (i % 6 ? 0.96 : 0.86)), ...at(i / marks, r), i % 6 ? line : GOLD, 0.34);
  const n = 3 + (seed % 5), step = n > 4 ? 2 : 1, off = grain(seed, 1, 2);
  for (let i = 0; i < n; i++) s.line(...at(off + i / n, r * 0.62), ...at(off + (i + step) / n, r * 0.62), line, 0.34);
  for (let i = 0; i < 3; i++) {
    const [x, y] = at(grain(i, seed, 7), r * [0.93, 0.62, 1][i]);
    s.disc(x, y, 2.3 + i * 0.6, ink.sky[2]);
    s.ring(x, y, 2.4 + i * 0.6, GOLD, 0.75);
    if (i) s.put(x, y, GOLD, 0.8);
  }
}

export function chart(ink: SkyInk, seed: number): Sheet {
  const s = new Sky(), pick = (i: number, k: number) => grain(i, k, seed);
  for (let y = 0; y < CHART; y++) for (let x = 0; x < CHART; x++) {
    const far = cloud(x, y, 128, seed, 4), near = cloud(x, y, 32, seed + 1, 16);
    // Clouds drawn along a slant, thickest where both meet.
    const mist = far * 0.6 + near * 0.26 + cloud(x, y, 8, seed + 2, 64) * 0.14;
    s.put(x, y, tone(ink.sky, (mist - 0.26) * 1.5, x, y));
  }
  dial(s, pick(1, 1) * CHART, pick(1, 2) * CHART, 92, Math.floor(pick(1, 3) * 97), ink);
  dial(s, pick(1, 1) * CHART + 250, pick(1, 2) * CHART + 190, 62, Math.floor(pick(1, 4) * 97), ink);
  dial(s, pick(1, 1) * CHART + 40, pick(1, 2) * CHART + 300, 44, Math.floor(pick(1, 5) * 97), ink);
  // A long orbit past all of them.
  s.ring(pick(2, 1) * CHART, pick(2, 2) * CHART, 210, ink.line, 0.2, (t) => Math.floor(t * 330) % 3 > 0);
  for (let i = 0; i < 620; i++) s.put(Math.floor(pick(i, 11) * CHART), Math.floor(pick(i, 12) * CHART), ink.star, 0.16 + pick(i, 13) ** 3 * 0.6);
  const spark = (x: number, y: number, bright: number) => {
    s.put(x, y, 0xffffff, bright);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) s.put(x + dx, y + dy, ink.star, bright * 0.5);
  };
  for (let i = 0; i < 26; i++) spark(Math.floor(pick(i, 21) * CHART), Math.floor(pick(i, 22) * CHART), 0.35 + pick(i, 23) * 0.35);
  // Constellations: a walk from star to star, one in each part of the sky.
  for (let i = 0; i < 9; i++) {
    let x = ((i % 3) + 0.2 + pick(i, 31) * 0.6) * (CHART / 3), y = (Math.floor(i / 3) + 0.2 + pick(i, 32) * 0.6) * (CHART / 3), way = pick(i, 33) * 6.28;
    const n = 4 + Math.floor(pick(i, 34) * 4);
    for (let k = 0; k < n; k++) {
      const far = 17 + pick(i * 9 + k, 35) * 24, nx = Math.round(x + Math.sin(way) * far), ny = Math.round(y + Math.cos(way) * far);
      x = Math.round(x);
      y = Math.round(y);
      if (k < n - 1) s.line(x, y, nx, ny, ink.star, 0.3, 2);
      spark(x, y, 0.55 + (k % 2) * 0.2);
      [x, y] = [nx, ny];
      way += (pick(i * 9 + k, 36) - 0.5) * 2.2;
    }
  }
  return s;
}
