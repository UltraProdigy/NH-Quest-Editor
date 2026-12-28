// The Thaumonomicon's book: its cover, leaves, fittings and frame, painted at the size they are shown at. No browser.

import { BRASS, clamp, cloud, grain, LEATHER, PAPER_TONES, relief, Sheet, tone, uneven, within, type Height, type Ramp } from './paint.ts';

/** The darkest of the paper that is written on. */
export const PAPER = 0xc8a974;
/** How far down the tones that is. */
const WRITTEN = 3 / (PAPER_TONES.length - 1) + 0.01;

/** How thick the book's parts are, in pixels. */
export interface Fit {
  /** The cover's edge around the pages. */
  cover: number;
  /** The edges of the pages under the open ones: at the sides and at the foot. */
  stack: number;
  under: number;
  /** The brass corners. */
  corner: number;
  /** What stays free of writing on a leaf: at its outer edges and towards the spine. */
  edge: number;
  gutter: number;
}
export const WIDE: Fit = { cover: 10, stack: 5, under: 4, corner: 21, edge: 7, gutter: 14 };
/** For phones, where a pixel is larger. */
export const SMALL: Fit = { cover: 6, stack: 2, under: 2, corner: 14, edge: 4, gutter: 9 };

const BEND = 5;
/** The cover's face: worn leather with a tooled line near the edge. `inner`: the hole in it, for pages or the map. */
function cover(s: Sheet, inner: readonly [number, number, number, number], seed: number, light: number) {
  const { w, h } = s, [ix, iy, iw, ih] = inner;
  const worn = (x: number, y: number) => uneven(x, y, 34, seed);
  const high: Height = (x, y) => {
    const d = within(x, y, w, h, BEND);
    if (d < 0) return null;
    const hole = x >= ix && x < ix + iw && y >= iy && y < iy + ih;
    if (hole) return 0;
    const line = d >= 4 && d < 5 ? -1.1 : 0;
    return Math.min(d, 2) * 1.2 + line + grain(x >> 1, y >> 1, seed + 5) * 0.55 + cloud(x, y, 5, seed + 6) * 1.1;
  };
  relief(s, [0, 0, w, h], high, {
    ramp: LEATHER,
    flat: (x, y) => {
      const d = within(x, y, w, h, BEND), age = worn(x, y);
      // Rubbed light where hands hold it, dark at the very edge.
      return d < 1 ? 0.06 : light + (age - 0.5) * 0.34 + (d < 3 && age > 0.56 ? 0.2 : 0);
    },
  });
}

/** A brass corner, for the corner at `x`, `y` whose sides go by `dx` and `dy`. */
function corner(s: Sheet, x: number, y: number, dx: 1 | -1, dy: 1 | -1, size: number) {
  const shape = (u: number, v: number): number | null => {
    if (u < 0 || v < 0 || (u === 0 && v === 0) || u > size || v > size) return null;
    const long = Math.max(u, v), short = Math.min(u, v);
    const tip = Math.hypot(long - (size - 3), short - 3.5) <= 3.4, body = u + v < size - 1 && Math.hypot(u - size, v - size) > size * 0.86;
    if (!tip && !body) return null;
    const rivet = Math.hypot(u - 5, v - 5), knob = Math.hypot(long - (size - 3), short - 3.5);
    if (rivet < 2.4) return 4 - rivet;
    if (knob < 1.3) return 3;
    return 1.6 - (Math.abs(u + v - (size - 6)) < 1 || Math.abs(rivet - 3.4) < 0.6 ? 0.8 : 0);
  };
  const high: Height = (px, py) => shape((px - x) * dx, (py - y) * dy);
  // Its shadow on the leather.
  for (let j = -1; j <= size + 2; j++) for (let i = -1; i <= size + 2; i++) {
    const px = x + i * dx, py = y + j * dy;
    if (high(px, py) === null && (high(px - 1, py - 1) !== null || high(px, py - 1) !== null || high(px - 1, py) !== null) && s.at(px, py) !== null) s.put(px, py, 0x120804, 0.6);
  }
  const x0 = Math.min(x, x + size * dx), y0 = Math.min(y, y + size * dy);
  relief(s, [x0, y0, size + 1, size + 1], high, { ramp: BRASS, flat: (px, py) => 0.5 + (cloud(px, py, 6, 71) - 0.5) * 0.35, steep: 0.15 });
}
function corners(s: Sheet, size: number) {
  corner(s, 0, 0, 1, 1, size);
  corner(s, s.w - 1, 0, -1, 1, size);
  corner(s, 0, s.h - 1, 1, -1, size);
  corner(s, s.w - 1, s.h - 1, -1, -1, size);
}

/** Where a leaf lies on the cover. */
export interface LeafBox {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** The leaves of a book this large: two on both sides of `split`, or one with the spine at its left. */
export function leavesIn(w: number, h: number, split: number, { cover: c, stack: k, under }: Fit = WIDE): LeafBox[] {
  const y = c - 1, high = h - y - c - under + 1;
  if (!split) return [{ x: c - 2, y, w: w - c * 2 + 2 - k, h: high }];
  return [{ x: c + k, y, w: split - c - k, h: high }, { x: split, y, w: w - split - c - k, h: high }];
}

/** One leaf's paper; `spine`: the side its spine is at. */
function leaf(s: Sheet, { x, y, w, h }: LeafBox, spine: 'left' | 'right', seed: number, { edge, gutter }: Fit) {
  const spots = Array.from({ length: 7 }, (_, i) => ({
    x: x + grain(i, 1, seed) * w, y: y + grain(i, 2, seed) * h, r: 6 + grain(i, 3, seed) * 20, ring: grain(i, 4, seed) > 0.55,
  }));
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const px = x + i, py = y + j;
    const inner = spine === 'left' ? i : w - 1 - i, outer = Math.min(spine === 'left' ? w - 1 - i : i, j, h - 1 - j);
    // Its edge isn't straight, and it bends down to the spine.
    const torn = cloud(px, py, 5, seed + 11) * 1.7 + cloud(px, py, 23, seed + 12) * 1.6 - 1.1;
    const dip = 3.2 * Math.exp(-inner / 9);
    if (outer < torn || j < dip || h - 1 - j < dip * 0.6) continue;
    let v = 0.7 + (uneven(px, py, 60, seed) - 0.5) * 0.42 + (grain(px, py, seed + 3) - 0.5) * 0.07 + (cloud(px, py * 0.35, 3, seed + 4) - 0.5) * 0.06;
    for (const p of spots) {
      const d = Math.hypot(px - p.x, py - p.y) + (cloud(px, py, 7, seed + 8) - 0.5) * 7;
      if (d < p.r) v -= p.ring ? 0.02 + 0.07 * Math.exp(-(((d - p.r + 2) / 1.8) ** 2)) : 0.05 * (1 - d / p.r);
    }
    v -= 0.62 * Math.exp(-(outer - torn) / 4.2) * (0.45 + uneven(px, py, 18, seed + 9));
    v += 0.07 * Math.exp(-(((inner - 30) / 14) ** 2)) - 0.6 * Math.exp(-inner / 6.5);
    if (outer >= edge && inner >= gutter) v = Math.max(v, WRITTEN);
    s.put(px, py, tone(PAPER_TONES, v, px, py));
  }
}

/** The edges of the pages under a leaf. */
function stack(s: Sheet, { x, y, w, h }: LeafBox, spine: 'left' | 'right', { stack: STACK, under: UNDER }: Fit) {
  const shade = (n: number, along: number) => {
    const line = [0.62, 0.3, 0.7, 0.42, 0.56, 0.24][n % 6];
    return line + (cloud(along, n * 9, 14, 41) - 0.5) * 0.3 - n * 0.02;
  };
  const x0 = spine === 'left' ? x + w : x - 1, way = spine === 'left' ? 1 : -1;
  for (let j = 0; j < h + UNDER; j++) for (let n = -3; n < STACK; n++) {
    // Each lies a little lower than the one above it.
    if (j < Math.max(0, n) * 0.5 + 1 || j > h - 1 + Math.max(0, n + 1)) continue;
    s.put(x0 + n * way, y + j, tone(PAPER_TONES, shade(n + 3, j), x0 + n, y + j));
  }
  for (let i = 0; i < w; i++) for (let n = -3; n < UNDER; n++) s.put(x + i, y + h + n, tone(PAPER_TONES, shade(n + 3, i + 500), x + i, y + h + n));
}

/** The open book: `split` is where its two leaves meet, 0 for one alone. */
export function openBook(w: number, h: number, split: number, fit: Fit = WIDE): Sheet {
  const s = new Sheet(w, h), leaves = leavesIn(s.w, s.h, split, fit);
  const left = leaves[0].x - (split ? fit.stack : 0), last = leaves[leaves.length - 1];
  const hole = [left, last.y, last.x + last.w + fit.stack - left, last.h + fit.under] as const;
  cover(s, hole, 7, 0.46);
  corners(s, fit.corner);
  // Under the pages.
  s.box(hole[0], hole[1], hole[2], hole[3], 0x1b0d07);
  // The spine's leather, with a raised band.
  if (split) for (let y = 0; y < s.h; y++) for (let x = split - 9; x < split + 9; x++) {
    if (s.at(x, y) === null || (y >= hole[1] && y < hole[1] + hole[3])) continue;
    const d = (x - split + 0.5) / 9;
    s.put(x, y, tone(LEATHER, 0.5 - Math.abs(d) * 0.42 - d * 0.12 + (grain(x, y, 3) - 0.5) * 0.1 + (y % 7 === 2 ? 0.18 : 0), x, y));
  }
  leaves.forEach((box, i) => {
    const spine = split && !i ? 'right' : 'left';
    stack(s, box, spine, fit);
    leaf(s, box, spine, 101 + i * 37, fit);
  });
  return s;
}

const CLOTH: Ramp = [0x23060c, 0x3d0a14, 0x5a101c, 0x7a1826, 0x992636, 0xb8404c];
/** The page marker: from the spine down over the page and out under the book. */
export function ribbon(w: number, h: number): Sheet {
  const s = new Sheet(w, h);
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
    const end = s.h - 1 - y, fork = Math.abs(x - (s.w - 1) / 2);
    if (end < (s.w / 2 - fork) * 0.9) continue;
    const fold = Math.sin(y / 13 + x * 0.5) * 0.08 + Math.sin(y / 5.3) * 0.03;
    s.put(x, y, tone(CLOTH, 0.56 - x * 0.05 + fold + (grain(x, y, 9) - 0.5) * 0.12 - (x === 0 || x === s.w - 1 ? 0.16 : 0) - Math.exp(-y / 5) * 0.4, x, y));
  }
  return s;
}

/** A name plate: dark leather in a brass rim whose ends are drawn to a point. */
export function plate(w: number, h: number): Sheet {
  const s = new Sheet(w, h), mid = (s.h - 1) / 2;
  const deep = (x: number, y: number) => {
    const end = Math.min(x, s.w - 1 - x), off = Math.abs(y - mid);
    // The ends: a point in the middle between two hollows.
    const from = off < 3 ? off * 1.1 : 3 + Math.sqrt(Math.max(0, 16 - (off - 6.5) ** 2)) * 0.9;
    return Math.min(end - from, y, s.h - 1 - y);
  };
  relief(s, [0, 0, s.w, s.h], (x, y) => {
    const d = deep(x, y);
    return d < 0 ? null : d < 3 ? Math.min(d, 2 - d * 0.4) * 1.5 + 0.6 : -0.4;
  }, { ramp: BRASS, flat: (x, y) => 0.46 + (cloud(x, y, 8, 5) - 0.5) * 0.3, steep: 0.17 });
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
    const d = deep(x, y);
    if (d >= 3) s.put(x, y, tone(LEATHER, 0.17 + (uneven(x, y, 12, 6) - 0.5) * 0.18 - (d < 4 ? 0.12 : 0), x, y));
  }
  return s;
}

/** The clasp that shuts the book: a round brass boss with a cross cut into it. */
export function clasp(size: number, over: boolean): Sheet {
  const s = new Sheet(size, size), mid = (s.w - 1) / 2, arm = Math.round(size * 0.19);
  relief(s, [0, 0, s.w, s.h], (x, y) => {
    const r = Math.hypot(x - mid, y - mid), dx = Math.abs(x - mid), dy = Math.abs(y - mid);
    if (r > mid + 0.3) return null;
    if (Math.abs(dx - dy) < 1 && dx <= arm) return -1.2;
    return r > mid - 2.2 ? (mid + 0.3 - r) * 1.3 : r > mid - 3.4 ? 1 : 2.2 - (r / mid) * 0.8;
  }, { ramp: BRASS, flat: over ? 0.68 : 0.5, steep: 0.16 });
  for (let i = -arm; i <= arm; i++) for (const k of [i, -i]) for (const j of [0, 1]) s.put(Math.round(mid + i), Math.round(mid + k) - j, over ? 0x7a1010 : 0x2a1206);
  return s;
}

/** The lower outer corner of a leaf, turned up where a page follows: at the right, or mirrored at the left. */
export function turnedCorner(size: number, right: boolean, over: boolean): Sheet {
  const s = new Sheet(size, size), n = s.w - (over ? 1 : 4);
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
    // u and v from the leaf's corner inwards.
    const u = s.w - 1 - x, v = s.h - 1 - y, px = right ? x : s.w - 1 - x, sum = u + v;
    if (sum < n - 1) {
      // What was under the corner: the next page, dark by the fold.
      s.put(px, y, tone(PAPER_TONES, 0.3 + (sum / n) * -0.22 + (cloud(x, y, 4, 5) - 0.5) * 0.12, x, y));
    } else if (u < n && v < n && sum <= n * 1.5 && Math.abs(u - v) <= (n * 1.5 - sum) * 1.9) {
      const d = (sum - n) / (n * 0.5);
      s.put(px, y, tone(PAPER_TONES, sum < n + 1 ? 0.98 : 0.86 - d * 0.42 + (grain(x, y, 8) - 0.5) * 0.06, x, y));
    } else if (u < n + 2 && v < n + 2 && sum <= n * 1.5 + 4) s.put(px, y, 0x3a2410, 0.3);
  }
  return s;
}

// ---------------------------------------------------------------- the map's frame

/** The frame around the map: leather with a brass rim round the hole. */
export function frame(w: number, h: number, hole: readonly [number, number, number, number], fit: Fit = WIDE): Sheet {
  const s = new Sheet(w, h), [x, y, iw, ih] = hole;
  cover(s, hole, 19, 0.32);
  const gold = (px: number, py: number, a = 0.8) => s.put(px, py, tone(BRASS, 0.62 + (cloud(px, py, 9, 4) - 0.5) * 0.7, px, py), a);
  relief(s, [x - 3, y - 3, iw + 6, ih + 6], (px, py) => {
    const d = within(px - x + 3, py - y + 3, iw + 6, ih + 6);
    return d < 0 || d > 2 ? null : d === 1 ? 1.8 : 0.7;
  }, { ramp: BRASS, flat: (px, py) => 0.42 + (cloud(px, py, 11, 8) - 0.5) * 0.4, steep: 0.2 });
  for (let i = 0; i < iw; i++) {
    s.put(x + i, y, 0, 0.7);
    s.put(x + i, y + 1, 0, 0.4);
    s.put(x + i, y + 2, 0, 0.2);
  }
  for (let i = 0; i < ih; i++) {
    s.put(x, y + i, 0, 0.6);
    s.put(x + 1, y + i, 0, 0.3);
  }
  // Small gilt stars along the foot's and the header's ends.
  for (const px of [x + 4, x + iw - 5]) for (const py of [y - 9, y + ih + 9]) {
    if (py < 6 || py > s.h - 6) continue;
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [0, 2], [0, -2]]) gold(px + dx, py + dy);
  }
  corners(s, fit.corner);
  return s;
}

/** Leather dyed in a tab's hue. */
export const dyed = (hue: (l: number) => number): Ramp => [0.035, 0.07, 0.11, 0.155, 0.205, 0.265, 0.34, 0.44].map(hue);

/** A tab: a leather tongue out of the book's side, stitched along its edge. `side`: 0 at the left. */
export function tongue(w: number, h: number, ramp: Ramp, side: 0 | 1, here: boolean, over: boolean, seed: number): Sheet {
  const s = new Sheet(w, h);
  const far = (x: number) => (side ? s.w - 1 - x : x);
  const deep = (x: number, y: number) => {
    const u = far(x), v = Math.min(y, s.h - 1 - y);
    return u < 4 && v < 4 ? 4 - Math.hypot(4 - u, 4 - v) - 0.2 : Math.min(u, v);
  };
  relief(s, [0, 0, s.w, s.h], (x, y) => {
    const d = deep(x, y);
    return d < 0 ? null : Math.min(d, 2) * 1.1 + cloud(x, y, 4, seed) * 0.9;
  }, {
    ramp, steep: 0.13,
    flat: (x, y) => {
      const d = deep(x, y), inner = s.w - 1 - far(x);
      if (d < 1) return 0.04;
      return (here ? 0.66 : over ? 0.56 : 0.4) + (uneven(x, y, 20, seed) - 0.5) * 0.24 - (here ? 0 : 0.45 * Math.exp(-inner / 4));
    },
  });
  // Stitches.
  for (let x = 0; x < s.w; x++) for (let y = 0; y < s.h; y++) {
    const u = far(x), row = y === 3 || y === s.h - 4;
    if ((row && u > 4 && u % 4 < 2) || (u === 3 && y > 4 && y < s.h - 5 && y % 4 < 2)) s.put(x, y, here ? 0xf0d078 : 0xc9a45c, here ? 0.95 : 0.42);
  }
  return s;
}

/** A slip of paper let into the leather, to write on. */
export function slip(w: number, h: number, lit: boolean): Sheet {
  const s = new Sheet(w, h);
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
    const d = within(x, y, s.w, s.h, 2);
    if (d < 0) continue;
    if (d < 1) s.put(x, y, tone(BRASS, y === 0 || x === 0 ? 0.22 : 0.62, x, y));
    else s.put(x, y, tone(PAPER_TONES, Math.max(WRITTEN, (lit ? 0.86 : 0.72) + (uneven(x, y, 24, 31) - 0.5) * 0.3 - (y === 1 || x === 1 ? 0.3 : 0)), x, y));
  }
  return s;
}

/** A loose sheet: what was found in a search. */
export function looseSheet(w: number, h: number): Sheet {
  const s = new Sheet(w, h);
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
    const d = Math.min(x, s.w - 1 - x, s.h - 1 - y), torn = cloud(x, y, 4, 61) * 2.2 - 0.7;
    if (d < torn) continue;
    const v = 0.74 + (uneven(x, y, 50, 62) - 0.5) * 0.4 + (grain(x, y, 63) - 0.5) * 0.06 - 0.6 * Math.exp(-(d - torn) / 2.2) - 0.3 * Math.exp(-y / 2);
    s.put(x, y, tone(PAPER_TONES, d >= 5 ? Math.max(v, WRITTEN) : v, x, y));
  }
  return s;
}

/** The box at the mouse: dark hide with a brass thread round it. */
export function tipBox(w: number, h: number): Sheet {
  const s = new Sheet(w, h);
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
    const d = within(x, y, s.w, s.h, 2);
    if (d < 0) continue;
    if (d < 1) s.put(x, y, 0x0b0504);
    else if (d < 2) s.put(x, y, tone(BRASS, 0.4 + (1 - y / s.h) * 0.25 + (cloud(x, y, 9, 3) - 0.5) * 0.4, x, y));
    else s.put(x, y, tone(LEATHER, clamp(0.1 + (uneven(x, y, 26, 77) - 0.5) * 0.12, 0, 0.2), x, y), 0.96);
  }
  // A small stud in each corner.
  for (const x of [3, s.w - 4]) for (const y of [3, s.h - 4]) s.put(x, y, 0xc89b3e);
  return s;
}
