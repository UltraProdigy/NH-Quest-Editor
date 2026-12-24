// The ink drawings on the pages: what recipes are made in and on, drawn as a thaumaturge would in a notebook. No browser.

import { BRASS, cloud, grain, PAPER_TONES, Sheet, tone } from './paint.ts';

export const SEPIA = 0x4a2a12, RED = 0x7c1c1c;

/** Small signs of our own, for the rims of circles. */
const RUNES = [
  ['#.#', '#.#', '.#.', '.#.', '.#.'], ['###', '..#', '.#.', '#..', '###'], ['.#.', '###', '.#.', '.#.', '#.#'], ['#..', '##.', '#.#', '##.', '#..'],
  ['#.#', '###', '#.#', '..#', '..#'], ['.#.', '#.#', '.#.', '#.#', '.#.'], ['##.', '.#.', '.##', '.#.', '.#.'], ['#.#', '.#.', '###', '.#.', '.#.'],
  ['..#', '.##', '#.#', '..#', '.##'], ['###', '#.#', '#.#', '.#.', '.#.'], ['#..', '#.#', '.#.', '#.#', '..#'], ['.#.', '.#.', '###', '#.#', '#.#'],
];

/** Ink that ran out here and there. */
function aged(s: Sheet, seed: number): Sheet {
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
    const i = (y * s.w + x) * 4 + 3;
    if (s.px[i]) s.px[i] *= 0.72 + 0.28 * Math.min(1, cloud(x, y, 6, seed) * 1.7);
  }
  return s;
}

/** Signs around a circle, upright, but for the turns that `skip` keeps free. */
function runes(s: Sheet, cx: number, cy: number, r: number, n: number, color: number, seed: number, skip: (x: number, y: number) => boolean = () => false) {
  for (let i = 0; i < n; i++) {
    const turn = ((i + 0.5) / n) * Math.PI * 2, x = cx + Math.sin(turn) * r, y = cy - Math.cos(turn) * r;
    if (!skip(x, y)) s.sign(RUNES[Math.floor(grain(i, n, seed) * RUNES.length)], Math.round(x) - 1, Math.round(y) - 2, color);
  }
}

/** A place for a stack: a light wash with an inked edge, or a round one. */
export function place(size: number, kind: 'slot' | 'middle' | 'result', round = false): Sheet {
  const s = new Sheet(size, size), mid = (size - 1) / 2, big = kind !== 'slot';
  const ink = kind === 'result' ? RED : SEPIA;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const d = round ? mid + 0.4 - Math.hypot(x - mid, y - mid) : Math.min(x, y, size - 1 - x, size - 1 - y);
    if (d < 0) continue;
    const corner = !round && Math.min(x, size - 1 - x) + Math.min(y, size - 1 - y);
    if (d < 1) {
      if (corner !== 0) s.put(x, y, ink, 0.95);
    } else if (big && d >= 2 && d < 3) s.put(x, y, ink, corner === 4 ? 0.9 : 0.4);
    else s.put(x, y, tone(PAPER_TONES, 0.97 - (d < 2 ? 0.1 : 0) - ((x + y) / size) * 0.07 + (cloud(x, y, 6, size) - 0.5) * 0.08, x, y), 0.92);
  }
  return s;
}

/** The arrow to what comes out. */
export function arrow(length: number, down: boolean): Sheet {
  const s = new Sheet(down ? 11 : length, down ? length : 11);
  const put = (a: number, b: number, alpha = 1) => (down ? s.put(5 + b, a, SEPIA, alpha) : s.put(a, 5 + b, SEPIA, alpha));
  for (let i = 0; i < length - 3; i++) {
    put(i, 0);
    if (i > 2) put(i, i % 3 ? 1 : 0, 0.7);
  }
  for (let i = 0; i < 5; i++) for (let b = -i; b <= i; b++) put(length - 1 - i, b, Math.abs(b) === i || i < 4 ? 1 : 0);
  return s;
}

/** An arcane grid's circle: two rims with signs between them, and the grid's places joined. */
export function arcaneCircle(w: number, h: number, step: number, joined: boolean): { r: number; paint: () => Sheet } {
  const r = Math.max(30, Math.ceil(Math.hypot(w, h) / 2) + 3), size = r * 2 + 17, mid = r + 8;
  return {
    r: mid, paint() {
      const s = new Sheet(size, size), x0 = mid - w / 2, y0 = mid - h / 2;
      s.ring(mid, mid, r, SEPIA, 0.9);
      s.ring(mid, mid, r + 8, SEPIA, 0.9);
      s.ring(mid, mid, r - 2, SEPIA, 0.35);
      runes(s, mid, mid, r + 4, Math.round((r * 6.28) / 11), 0x5b2a7c, 21);
      // A square on its corner behind the places, seen between them and the rim.
      const c = [[0, -r], [r, 0], [0, r], [-r, 0]];
      c.forEach(([x, y], i) => s.line(mid + x, mid + y, mid + c[(i + 1) % 4][0], mid + c[(i + 1) % 4][1], SEPIA, 0.3));
      for (const [x, y] of c) {
        s.disc(mid + x, mid + y, 2.2, 0xdec698);
        s.ring(mid + x, mid + y, 2.4, SEPIA, 0.9);
      }
      if (joined) {
        const cols = Math.round((w - 18) / step), rows = Math.round((h - 18) / step);
        for (let i = 0; i <= cols; i++) s.box(Math.round(x0 + 8 + i * step), Math.round(y0 + 8), 2, Math.max(2, h - 16), SEPIA, 0.75);
        for (let j = 0; j <= rows; j++) s.box(Math.round(x0 + 8), Math.round(y0 + 8 + j * step), Math.max(2, w - 16), 2, SEPIA, 0.75);
        for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
          const x = Math.round(x0 + 8 + (i + 0.5) * step), y = Math.round(y0 + 8 + (j + 0.5) * step);
          for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1], [-1, 0], [-1, 1], [2, 0], [2, 1], [0, -1], [1, -1], [0, 2], [1, 2]]) s.put(x + dx, y + dy, 0x5b2a7c);
        }
      }
      return aged(s, 31);
    },
  };
}

/** An infusion's circle: a plinth in the middle and one under each thing around it. `star`: enchanting's, with a star through them. */
export function infusionCircle(at: readonly (readonly [number, number])[], star: boolean): { r: number; paint: () => Sheet } {
  const far = Math.max(28, ...at.map(([x, y]) => Math.max(Math.abs(x), Math.abs(y)))), circle = at.every(([x, y]) => Math.abs(Math.hypot(x, y) - Math.hypot(...(at[0] ?? [0, 0]))) < 2);
  const r = at.length && circle ? Math.round(Math.hypot(at[0][0], at[0][1])) : far, mid = far + 18;
  return {
    r: mid, paint() {
      const s = new Sheet(mid * 2 + 1, mid * 2 + 1), violet = 0x5b2a7c;
      const free = (x: number, y: number) => at.some(([u, v]) => Math.max(Math.abs(x - mid - u), Math.abs(y - mid - v)) < 13);
      if (circle) {
        s.ring(mid, mid, r - 5, SEPIA, 0.8);
        s.ring(mid, mid, r + 5, SEPIA, 0.8);
        s.ring(mid, mid, r + 7, SEPIA, 0.35);
        // As many as fit between two places, always one in the middle.
        const n = at.length || 1, some = Math.max(0, Math.floor(((r * 6.28) / n - 29) / 14)) * 2 + 1;
        runes(s, mid, mid, r, n * some, violet, 5 + n, free);
      } else for (const [k, a] of [[-5, 0.8], [5, 0.8], [7, 0.35]]) {
        const q = r + k;
        for (const [x0, y0, x1, y1] of [[-q, -q, q, -q], [q, -q, q, q], [q, q, -q, q], [-q, q, -q, -q]]) s.line(mid + x0, mid + y0, mid + x1, mid + y1, SEPIA, a);
      }
      // Threads to the middle, or from each to one across.
      const n = at.length, over = Math.max(2, Math.floor((n - 1) / 2));
      at.forEach(([x, y], i) => {
        if (star && n > 4) s.line(mid + x, mid + y, mid + at[(i + over) % n][0], mid + at[(i + over) % n][1], violet, 0.55);
        else s.line(mid + x, mid + y, mid, mid, SEPIA, 0.5, 2);
      });
      for (const [q, a] of [[17, 0.9], [19, 0.5]]) s.ring(mid, mid, q, star ? violet : SEPIA, a);
      s.disc(mid, mid, 16.4, 0xe7d3aa, 0.9);
      for (let i = 0; i < 8; i++) {
        const t = (i / 8) * Math.PI * 2;
        s.line(Math.round(mid + Math.sin(t) * 19), Math.round(mid + Math.cos(t) * 19), Math.round(mid + Math.sin(t) * 22), Math.round(mid + Math.cos(t) * 22), SEPIA, 0.7);
      }
      return aged(s, 33);
    },
  };
}

const FLAMES = [
  '...#.......#......#...', '..##..#....##....##.#.', '.#a#.##...#a#.#.#a#.#.', '.#aa#a#.#.#aa###aa##..', '##aaaa###aaaaa#aaaaa##', '#aaaaaaa#aaaaaaaaaaaa#',
];

export const POT_W = 58, POT_H = 47;
/** A crucible over its fire, cut open: `bands` are the aspects in it, each as wide as its share. */
export function crucible(bands: readonly { color: number; share: number }[]): Sheet {
  const s = new Sheet(POT_W, POT_H), mid = (POT_W - 1) / 2, top = 7, deep = 26;
  const wide = (y: number) => {
    const t = (y - top) / deep;
    return t < 0.14 ? 23.5 - t * 18 : 21 + Math.sin(Math.min(1, (t - 0.14) / 0.5) * 1.57) * 3.5 - Math.max(0, t - 0.6) ** 2 * 62;
  };
  for (let y = top; y < top + deep; y++) {
    const half = wide(y);
    for (let x = Math.ceil(mid - half); x <= mid + half; x++) {
      const side = half - Math.abs(x - mid);
      const wall = side < 1 ? 0.95 : side < 4 ? 0 : -1;
      if (wall > 0) s.put(x, y, SEPIA, wall);
      else if (!wall || y >= top + deep - 4) {
        // The wall's thickness, hatched on the side away from the light.
        s.put(x, y, tone(PAPER_TONES, x > mid ? 0.32 : 0.5, x, y));
        if ((x + y) % 3 === 0) s.put(x, y, SEPIA, x > mid ? 0.7 : 0.4);
      } else {
        const level = top + 5 + Math.round(Math.sin(x / 2.6) * 0.8);
        if (y < level) s.put(x, y, tone(PAPER_TONES, 0.22, x, y));
        else {
          const at = (x - (mid - 20)) / 41;
          let sum = 0;
          const band = bands.find((b) => (sum += b.share) >= at - 1e-6) ?? bands[bands.length - 1];
          s.put(x, y, band?.color ?? 0x5d7f9a);
          if (y === level) s.put(x, y, 0xffffff, 0.5);
          else if (grain(x, y, 12) > 0.93) s.put(x, y, 0xffffff, 0.45);
          s.put(x, y, 0x2a1206, ((y - level) / deep) * 0.4 + (side < 5 ? 0.25 : 0));
        }
      }
    }
  }
  const foot = top + deep;
  for (let x = Math.ceil(mid - wide(foot - 1)); x <= mid + wide(foot - 1); x++) s.put(x, foot, SEPIA, 0.95);
  // Its rim, handles and feet.
  for (let x = Math.round(mid - 25); x <= mid + 25; x++) {
    s.put(x, top - 2, SEPIA);
    s.put(x, top - 1, tone(BRASS, 0.5 + (grain(x, 1, 4) - 0.5) * 0.4, x, 0));
    s.put(x, top, SEPIA);
  }
  for (const k of [-1, 1]) {
    s.ring(mid + k * 26, top + 9, 2.6, SEPIA, 0.95);
    for (let i = 0; i < 6; i++) for (const d of [0, 1]) s.put(Math.round(mid + k * (15 + i * 0.5)) + d, foot + i - 1, SEPIA, 0.95);
  }
  s.sign(FLAMES, Math.round(mid) - 10, foot + 4, 0x9a3412, 0xd9822b, 0.92);
  s.line(4, POT_H - 1, POT_W - 5, POT_H - 1, SEPIA, 0.8);
  // Bubbles.
  for (const [x, y, r] of [[mid - 13, 2.5, 1.6], [mid + 14, 1.8, 1.4], [mid + 9, 3.4, 0.9]]) s.ring(x, y, r, SEPIA, 0.6);
  return aged(s, 35);
}

export const OVEN_W = 46, OVEN_H = 58;
/** A furnace of bricks with its fire; what it smelts lies in the opening over that. */
export function oven(): Sheet {
  const s = new Sheet(OVEN_W, OVEN_H), mid = (OVEN_W - 1) / 2;
  const shape = (x: number, y: number) => Math.abs(x - mid) <= mid - 1 && y >= 3 + Math.max(0, Math.abs(x - mid) - 13) ** 2 / 9 && y < OVEN_H - 3;
  const mouth = (x: number, y: number) => y > 35 && y < OVEN_H - 3 && Math.hypot((x - mid) / 12, Math.min(0, y - 45) / 9) <= 1;
  for (let y = 0; y < OVEN_H; y++) for (let x = 0; x < OVEN_W; x++) {
    if (!shape(x, y)) continue;
    const edge = !shape(x - 1, y) || !shape(x + 1, y) || !shape(x, y - 1);
    if (mouth(x, y)) {
      s.put(x, y, 0x2a1206, 0.85);
      continue;
    }
    const row = Math.floor(y / 6), joint = y % 6 === 0 || (x + (row % 2) * 5) % 10 === 0;
    s.put(x, y, tone(PAPER_TONES, 0.52 - (x / OVEN_W) * 0.16 + (grain(Math.floor((x + (row % 2) * 5) / 10), row, 6) - 0.5) * 0.18, x, y), 0.8);
    if (edge || joint || mouth(x, y + 1) || mouth(x - 1, y) || mouth(x + 1, y)) s.put(x, y, SEPIA, edge ? 1 : joint ? 0.55 : 1);
  }
  s.sign(FLAMES, Math.round(mid) - 10, OVEN_H - 9, 0xb5451b, 0xf0b040);
  s.box(0, OVEN_H - 3, OVEN_W, 1, SEPIA, 1);
  s.line(2, OVEN_H - 1, OVEN_W - 3, OVEN_H - 1, SEPIA, 0.5);
  return aged(s, 36);
}

/** The board a plain grid lies on. */
export function board(w: number, h: number): Sheet {
  const s = new Sheet(w + 14, h + 14);
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
    const d = Math.min(x, y, s.w - 1 - x, s.h - 1 - y), corner = Math.min(x, s.w - 1 - x) + Math.min(y, s.h - 1 - y);
    if (corner < 2) continue;
    if (d < 1 || corner === 2) s.put(x, y, SEPIA, 0.95);
    else if (d === 5) s.put(x, y, SEPIA, 0.6);
    else if (d < 5) s.put(x, y, tone(PAPER_TONES, 0.36 + (cloud(x * 0.3, y * 2, 3, 8) - 0.5) * 0.24, x, y), 0.75);
  }
  for (const x of [3, s.w - 4]) for (const y of [3, s.h - 4]) s.put(x, y, SEPIA);
  return aged(s, 37);
}

/** The outline of a building this many blocks wide, high and deep, seen from a corner. */
export function building(w: number, h: number, d: number): Sheet {
  const k = Math.max(2, Math.min(9, Math.floor(70 / Math.max(w + d, h * 1.4)))), half = k / 2;
  const s = new Sheet((w + d) * k + 5, (w + d) * half + h * k + 6), ox = d * k + 2, oy = h * k + 2;
  const at = (x: number, y: number, z: number): [number, number] => [Math.round(ox + (x - z) * k), Math.round(oy + (x + z) * half - y * k)];
  const face = (a: [number, number, number], u: [number, number, number], v: [number, number, number], n: number, m: number, light: number) => {
    for (let i = 0; i < n * k * 2; i++) for (let j = 0; j < m * k * 2; j++) {
      const p = i / k / 2, q = j / k / 2, [x, y] = at(a[0] + u[0] * p + v[0] * q, a[1] + u[1] * p + v[1] * q, a[2] + u[2] * p + v[2] * q);
      s.px[(y * s.w + x) * 4 + 3] = 0;
      s.put(x, y, tone(PAPER_TONES, light, x, y));
    }
    const line = (p0: number, q0: number, p1: number, q1: number, alpha: number) => {
      const [x0, y0] = at(a[0] + u[0] * p0 + v[0] * q0, a[1] + u[1] * p0 + v[1] * q0, a[2] + u[2] * p0 + v[2] * q0), [x1, y1] = at(a[0] + u[0] * p1 + v[0] * q1, a[1] + u[1] * p1 + v[1] * q1, a[2] + u[2] * p1 + v[2] * q1);
      s.line(x0, y0, x1, y1, SEPIA, alpha);
    };
    for (let i = 0; i <= n; i++) line(i, 0, i, m, i % n ? 0.45 : 0.95);
    for (let j = 0; j <= m; j++) line(0, j, n, j, j % m ? 0.45 : 0.95);
  };
  face([0, h, 0], [1, 0, 0], [0, 0, 1], w, d, 0.92);
  face([0, 0, d], [1, 0, 0], [0, 1, 0], w, h, 0.66);
  face([w, 0, 0], [0, 0, 1], [0, 1, 0], d, h, 0.42);
  return aged(s, 38);
}

/** The line under a heading: a small knot, then a stroke that thins out. */
export function stroke(w: number, color: number): Sheet {
  const s = new Sheet(w, 5);
  for (const [x, y] of [[2, 0], [1, 1], [3, 1], [0, 2], [2, 2], [4, 2], [1, 3], [3, 3], [2, 4]]) s.put(x, y, color);
  for (let x = 6; x < s.w; x++) {
    const left = 1 - x / s.w;
    s.put(x, 2, color, 0.2 + left * 0.75);
    if (left > 0.7) s.put(x, 3, color, (left - 0.7) * 1.6);
  }
  s.put(9, 1, color, 0.8);
  s.put(9, 3, color, 0.8);
  return s;
}

/** A curl beside a title, thinning out away from it; `right`: the one after it. */
export function flourish(w: number, color: number, right: boolean): Sheet {
  const s = new Sheet(w, 7), put = (x: number, y: number, a = 1) => s.put(right ? x : s.w - 1 - x, y, color, a);
  for (const [x, y] of [[1, 3], [2, 2], [2, 4], [3, 1], [3, 5], [4, 2], [4, 4], [5, 3], [3, 3]]) put(x, y);
  for (let x = 6; x < s.w - 1; x++) put(x, 3, 1 - (x / s.w) * 0.8);
  for (const [x, y] of [[8, 2], [9, 1], [10, 1], [11, 2], [14, 4], [15, 5], [16, 5], [17, 4]]) if (x < s.w - 2) put(x, y, 0.8);
  return s;
}

/** A line across the page with a sign in its middle. */
export function divider(w: number, color: number): Sheet {
  const s = new Sheet(w, 7), mid = Math.floor(w / 2);
  for (let x = 0; x < s.w; x++) {
    const d = Math.abs(x - mid);
    if (d > 8) s.put(x, 3, color, 0.85 * (1 - d / (w / 2 + 6)) + 0.1);
  }
  s.sign(['...#...', '..#.#..', '.#.#.#.', '#.###.#', '.#.#.#.', '..#.#..', '...#...'], mid - 3, 0, color);
  for (const d of [-7, 7]) s.put(mid + d, 3, color);
  return s;
}
