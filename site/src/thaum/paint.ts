// Paints the Thaumonomicon's art pixel by pixel, from nothing but numbers: leather, paper, brass and ink. The same
// numbers always give the same picture, at any size without stretching or repeating a part. No browser.

/** Colours from dark to light, 0xRRGGBB. */
export type Ramp = readonly number[];

export const LEATHER: Ramp = [0x170b07, 0x26130b, 0x371c10, 0x4a2816, 0x5e351e, 0x744528, 0x8c5834, 0xa87245];
export const PAPER_TONES: Ramp = [0x5a3c1f, 0x83613a, 0xab8754, 0xc8a974, 0xd4b985, 0xdec698, 0xe7d3aa, 0xefdfbd];
export const BRASS: Ramp = [0x2a1a08, 0x4d330f, 0x775118, 0xa47627, 0xc89b3e, 0xe5c366, 0xf8e6a4];
export const SILVER: Ramp = [0x14161f, 0x2c303f, 0x4c5266, 0x747b91, 0x9ea6ba, 0xc9d0de, 0xf2f5fa];
export const COPPER: Ramp = [0x210d08, 0x46200f, 0x71381b, 0x9d5630, 0xc57b4c, 0xe3a87a, 0xf9d9b6];
export const IRON: Ramp = [0x0f0f13, 0x212228, 0x35373f, 0x4c4f59, 0x686c77, 0x8b909b, 0xb9bec7];

export const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));

/** 0 up to 1, by place and seed. */
export function grain(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const soft = (t: number) => t * t * (3 - 2 * t);
/** Clouds about `size` pixels across; with `round` they come again after that many of them. */
export function cloud(x: number, y: number, size: number, seed: number, round = 0): number {
  const fx = x / size, fy = y / size, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = soft(fx - x0), ty = soft(fy - y0);
  const at = (i: number, j: number) => (round ? grain(((i % round) + round) % round, ((j % round) + round) % round, seed) : grain(i, j, seed));
  const top = at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx, low = at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx;
  return top * (1 - ty) + low * ty;
}
/** Large and small clouds together. */
export const uneven = (x: number, y: number, size: number, seed: number) =>
  cloud(x, y, size, seed) * 0.55 + cloud(x, y, size / 2.7, seed + 1) * 0.3 + cloud(x, y, Math.max(1.5, size / 7), seed + 2) * 0.15;

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** A ramp's colour for a lightness from 0 to 1; between two colours their pixels mix in a fixed pattern. */
export function tone(ramp: Ramp, v: number, x: number, y: number): number {
  const at = clamp(v) * (ramp.length - 1), i = Math.floor(at);
  const mixed = (at - i - 0.5) * 2 + 0.5;
  return ramp[Math.min(ramp.length - 1, i + (mixed > (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16 ? 1 : 0))];
}

/** A picture being painted: RGBA. */
export class Sheet {
  readonly w: number;
  readonly h: number;
  readonly px: Uint8ClampedArray<ArrayBuffer>;
  constructor(w: number, h: number) {
    this.w = Math.max(1, Math.round(w));
    this.h = Math.max(1, Math.round(h));
    this.px = new Uint8ClampedArray(this.w * this.h * 4);
  }
  put(x: number, y: number, color: number, alpha = 1) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h || alpha <= 0) return;
    const i = (y * this.w + x) * 4, { px } = this, under = (px[i + 3] / 255) * (1 - alpha), all = alpha + under;
    for (let c = 0; c < 3; c++) px[i + c] = (((color >>> (16 - c * 8)) & 255) * alpha + px[i + c] * under) / all;
    px[i + 3] = all * 255;
  }
  clear(x: number, y: number) {
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.px[(y * this.w + x) * 4 + 3] = 0;
  }
  /** 0xRRGGBB, or null where nothing is painted. */
  at(x: number, y: number): number | null {
    const i = (y * this.w + x) * 4, { px } = this;
    return px[i + 3] ? (px[i] << 16) | (px[i + 1] << 8) | px[i + 2] : null;
  }
  box(x: number, y: number, w: number, h: number, color: number, alpha = 1) {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.put(i, j, color, alpha);
  }
  line(x0: number, y0: number, x1: number, y1: number, color: number, alpha = 1, every = 1) {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let i = 0; i <= n; i += every) this.put(Math.round(x0 + ((x1 - x0) * i) / (n || 1)), Math.round(y0 + ((y1 - y0) * i) / (n || 1)), color, alpha);
  }
  /** A circle's outline, one pixel wide without gaps or doubled corners. `keep`: which part, by angle from the top (0 to 1). */
  ring(cx: number, cy: number, r: number, color: number, alpha = 1, keep: (turn: number) => boolean = () => true) {
    const seen = new Set<number>();
    const n = Math.ceil(r * 8);
    for (let i = 0; i < n; i++) {
      const turn = i / n;
      if (!keep(turn)) continue;
      const x = Math.round(cx + Math.sin(turn * Math.PI * 2) * r), y = Math.round(cy - Math.cos(turn * Math.PI * 2) * r), key = y * 4096 + x;
      if (!seen.has(key)) this.put(x, y, color, alpha);
      seen.add(key);
    }
  }
  disc(cx: number, cy: number, r: number, color: number, alpha = 1) {
    for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) if (Math.hypot(x - cx, y - cy) <= r) this.put(x, y, color, alpha);
  }
  /** A small picture in text: "#" and "a" are its two colours. */
  sign(rows: readonly string[], x: number, y: number, main: number, second = main, alpha = 1) {
    rows.forEach((row, j) => [...row].forEach((c, i) => c !== '.' && this.put(x + i, y + j, c === 'a' ? second : main, alpha)));
  }
}

/** How high a thing stands at a pixel; null: it isn't there. */
export type Height = (x: number, y: number) => number | null;
interface Matter {
  ramp: Ramp;
  /** Its lightness lying flat, by place where it isn't the same all over. */
  flat?: number | ((x: number, y: number) => number);
  /** How much a slope changes that. */
  steep?: number;
}

/** Paints a thing from its heights, lit from the top left. */
export function relief(s: Sheet, [x0, y0, w, h]: readonly [number, number, number, number], high: Height, { ramp, flat = 0.5, steep = 0.16 }: Matter) {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
    if (high(x, y) === null) continue;
    const slope = (high(x + 1, y + 1) ?? 0) - (high(x - 1, y - 1) ?? 0);
    s.put(x, y, tone(ramp, (typeof flat === 'number' ? flat : flat(x, y)) + slope * steep, x, y));
  }
}

/** How far a pixel is inside a box, whose corners are cut round by `r`; under 0 outside. */
export function within(x: number, y: number, w: number, h: number, r = 0): number {
  const dx = Math.min(x, w - 1 - x), dy = Math.min(y, h - 1 - y);
  if (dx < r && dy < r) return r - Math.hypot(r - dx, r - dy);
  return Math.min(dx, dy);
}
