// GuideNH's charts (LytFunctionGraph, LytLineChart, LytScatterChart, LytColumnChart) as things to draw, with what
// the mouse shows over them. Free of the browser. Bar and pie charts aren't drawn: no page has any.

import { attr, hexColor, num, type GuideNode } from './model.ts';
import type { Op } from './layout.ts';

/** What the mouse over a chart shows, placed from the chart's corner. */
export interface Hover { tip: string[]; ops: Op[] }
export interface Chart { w: number; h: number; ops: Op[]; at(x: number, y: number): Hover | null }
export interface Pen {
  width(s: string): number;
  convert(s: string): string;
}

const LINE = 10;
const PAD = 8;
const PALETTE = [
  0xffe15759, 0xff4e79a7, 0xff59a14f, 0xfff28e2b, 0xff76b7b2, 0xffedc948, 0xffb07aa1, 0xffff9da7, 0xff9c755f, 0xffbab0ac,
  0xff1f77b4, 0xffff7f0e, 0xff2ca02c, 0xffd62728, 0xff9467bd, 0xff8c564b,
];
const GRAPH_PALETTE = [
  0xffe15759, 0xff4e79a7, 0xff59a14f, 0xfff28e2b, 0xff76b7b2, 0xffb07aa1, 0xffedc948, 0xff9c755f, 0xffff9da7, 0xff1f77b4,
  0xffff7f0e, 0xff2ca02c, 0xffd62728, 0xff9467bd,
];
const LABEL = 0xffb8c2cf;
const WHITE = 0xffffffff;

export const canDraw = (name: string) => /^(FunctionGraph|LineChart|ScatterChart|ColumnChart)$/.test(name);

/** The chart at most `w` wide. */
export const chartOf = (n: GuideNode, w: number, pen: Pen): Chart => (n.name === 'FunctionGraph' ? functionGraph(n, w, pen) : dataChart(n, w, pen));

// ---------------------------------------------------------------- formulas of x

const CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E, tau: 2 * Math.PI, phi: (1 + Math.sqrt(5)) / 2 };
const constant = (s: string) => (Object.hasOwn(CONSTANTS, s.toLowerCase()) ? CONSTANTS[s.toLowerCase()] : NaN);

function gamma(z: number): number {
  if (z < 0.5) return Math.PI / (Math.sin(Math.PI * z) * gamma(1 - z));
  const g = [676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  const a = g.reduce((s, c, i) => s + c / (z + i), 0.99999999999980993);
  const t = z + 6.5;
  return Math.sqrt(2 * Math.PI) * t ** (z - 0.5) * Math.exp(-t) * a;
}
function factorial(n: number): number {
  if (Number.isInteger(n) && n < 171) {
    if (n < 0) return NaN;
    let r = 1;
    for (let i = 2; i <= n; i++) r *= i;
    return r;
  }
  return gamma(n + 1);
}
const CALLS: Record<string, (a: number, b: number) => number> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  ln: Math.log, log: Math.log10, log10: Math.log10, log2: Math.log2, exp: Math.exp, sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, sign: Math.sign,
  floor: Math.floor, ceil: Math.ceil, round: Math.round, deg: (a) => (a * 180) / Math.PI, rad: (a) => (a * Math.PI) / 180, gamma,
  atan2: Math.atan2, min: Math.min, max: Math.max, pow: Math.pow, hypot: Math.hypot, mod: (a, b) => a % b,
};
const TWO = /^(atan2|min|max|pow|hypot|mod)$/;

type Fn = (v: number) => number;

/** GuideNH's FunctionExprParser: "4.2 + 0.042x", "|sin x|", "2(x+1)!"; NaN everywhere for what it can't read. */
export function parseFunction(src: string): Fn {
  const s = src.trim().replace(/^(x|y|f\([xy]\))\s*=\s*/i, '');
  let i = 0;
  const ws = () => {
    while (/\s/.test(s[i] ?? '')) i++;
    return s[i] ?? '';
  };
  const take = (c: string) => {
    if (ws() !== c) throw new Error(c);
    i++;
  };
  const sum = (): Fn => {
    let a = product();
    for (;;) {
      const c = ws();
      if (c !== '+' && c !== '-' && c !== '−') return a;
      i++;
      const l = a, r = product();
      a = c === '+' ? (v) => l(v) + r(v) : (v) => l(v) - r(v);
    }
  };
  const product = (): Fn => {
    let a = unary();
    for (;;) {
      const c = ws();
      const l = a;
      if (c && '*×⋅/÷%'.includes(c)) {
        i++;
        const r = unary();
        a = c === '%' ? (v) => l(v) % r(v) : c === '/' || c === '÷' ? (v) => l(v) / r(v) : (v) => l(v) * r(v);
      } else if (c === '(' || c === '√' || c === '∛' || /\p{L}/u.test(c)) {
        const r = unary();
        a = (v) => l(v) * r(v);
      } else return a;
    }
  };
  const unary = (): Fn => {
    const c = ws();
    if (!'+-−√∛'.includes(c) || !c) return power();
    i++;
    const a = unary();
    return c === '+' ? a : c === '√' ? (v) => Math.sqrt(a(v)) : c === '∛' ? (v) => Math.cbrt(a(v)) : (v) => -a(v);
  };
  const power = (): Fn => {
    let a = primary();
    while (ws() === '!') {
      i++;
      const n = a;
      a = (v) => factorial(n(v));
    }
    const c = s[i];
    if (c === '^' || c === '∧') {
      i++;
      const r = unary();
      return (v) => a(v) ** r(v);
    }
    if (c !== '²' && c !== '³') return a;
    i++;
    return (v) => a(v) ** (c === '²' ? 2 : 3);
  };
  const primary = (): Fn => {
    const c = ws();
    if (c === '(' || c === '|') {
      i++;
      const a = sum();
      take(c === '(' ? ')' : '|');
      return c === '(' ? a : (v) => Math.abs(a(v));
    }
    const n = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(s.slice(i))?.[0];
    if (n) {
      i += n.length;
      return () => Number(n);
    }
    if (c === 'π' || c === 'τ') {
      i++;
      return () => (c === 'π' ? Math.PI : 2 * Math.PI);
    }
    const name = /^[\p{L}_][\p{L}\d_]*/u.exec(s.slice(i))?.[0];
    if (!name) throw new Error('unexpected');
    i += name.length;
    if (ws() === '(') {
      const f = Object.hasOwn(CALLS, name) ? CALLS[name] : null;
      if (!f) throw new Error(name);
      i++;
      const a = sum();
      let b: Fn = () => NaN;
      if (TWO.test(name)) {
        take(',');
        b = sum();
      }
      take(')');
      return (v) => f(a(v), b(v));
    }
    const k = constant(name);
    if (!Number.isNaN(k)) return () => k;
    if (name.length > 1) throw new Error(name);
    return (v) => v;
  };
  try {
    const f = sum();
    if (ws()) throw new Error('left over');
    return f;
  } catch {
    return () => NaN;
  }
}

const numberOf = (s: string | undefined) => {
  const t = (s ?? '').trim();
  const k = constant(t);
  return Number.isNaN(k) ? (t ? Number(t) : NaN) : k;
};
/** An end of an axis; one no axis can reach counts as left out. */
const endOf = (v: number) => (Math.abs(v) < 1e300 ? v : NaN);
/** "min..max"; NaN for an end left out. */
const rangeOf = (s: string | undefined): [number, number] => {
  const at = (s ?? '').indexOf('..');
  return at < 0 ? [NaN, NaN] : [numberOf(s!.slice(0, at)), numberOf(s!.slice(at + 2))];
};

/** Where a function is drawn: "0..5", "x>=0, y<3"; what makes no sense is left out. */
export function parseDomain(src: string | undefined): (x: number, y: number) => boolean {
  const tests = (src ?? '').split(',').flatMap((part): ((x: number, y: number) => boolean)[] => {
    if (part.includes('..')) {
      const [a, b] = rangeOf(part);
      return [(x) => !(x < a) && !(x > b)];
    }
    const m = /^\s*([^<>=]+?)\s*(<=|>=|==|<|>|=)\s*([^<>=]+?)\s*$/.exec(part);
    if (!m) return [];
    const side = (s: string) => (s === 'x' ? (x: number) => x : s === 'y' ? (_: number, y: number) => y : null);
    const l = side(m[1]), r = side(m[3]);
    const k = numberOf(l ? m[3] : m[1]);
    if ((!l && !r) || Number.isNaN(k)) return [];
    const a = l ?? (() => k), b = l ? () => k : r!;
    const cmp: Record<string, (p: number, q: number) => boolean> = { '<': (p, q) => p < q, '<=': (p, q) => p <= q, '>': (p, q) => p > q, '>=': (p, q) => p >= q };
    const is = cmp[m[2]] ?? ((p, q) => Math.abs(p - q) < 1e-9);
    return [(x, y) => is(a(x, y), b(x, y))];
  });
  return (x, y) => tests.every((t) => t(x, y));
}

// ---------------------------------------------------------------- shared drawing

const fmt = (v: number, digits: number) => (!Number.isFinite(v) ? String(v) : Math.abs(v - Math.round(v)) < 1e-6 ? String(Math.round(v)) : v.toFixed(digits));

/** A label with its formulas as pictures, centred on each other; one longer than `max` gets smaller. */
function label(s: string, n: GuideNode, pen: Pen, color: number, max: number, codes = ''): { w: number; h: number; ops: Op[] } {
  const ops: Op[] = [];
  let x = 0, h = LINE;
  const parts = s.split(/\$\$([^$]+?)\$\$/);
  parts.forEach((part, i) => {
    const l = i % 2 ? n.formulas?.[part.trim()]?.latex : undefined;
    if (l?.src) {
      const k = LINE / (l.referenceHeight || 28);
      const w = Math.max(1, Math.ceil(l.width * k)), lh = Math.max(1, Math.ceil(l.height * k));
      ops.push({ kind: 'pic', src: l.src, crop: [0, 0, l.width, l.height], natural: l.width, x, y: 0, w, h: lh });
      h = Math.max(h, lh);
      x += w;
    } else if (part) {
      const text = codes + (i % 2 ? '§o' : '') + pen.convert(part);
      const w = pen.width(text);
      ops.push({ kind: 'text', text, scale: 1, color, x, y: 0, w, h: LINE });
      x += w;
    }
  });
  const k = Math.min(1, Math.max(1, max) / Math.max(1, x));
  for (const o of ops) {
    [o.x, o.w, o.h] = [o.x * k, o.w * k, o.h * k];
    if (o.kind === 'text') o.scale = k;
    o.y = Math.round((h - o.h) / 2);
  }
  return { w: Math.ceil(x * k), h, ops };
}

/** Collects what a chart is made of. */
class Sheet {
  ops: Op[] = [];
  pen: Pen;
  constructor(pen: Pen) {
    this.pen = pen;
  }
  rect(x: number, y: number, w: number, h: number, color: number) {
    this.ops.push({ kind: 'rect', x, y, w, h, color });
  }
  /** Lines one GUI pixel wide land on whole pixels. */
  across(x: number, y: number, w: number, color: number) {
    this.rect(x, Math.round(y), w, 1, color);
  }
  down(x: number, y: number, h: number, color: number) {
    this.rect(Math.round(x), y, 1, h, color);
  }
  text(s: string, x: number, y: number, color: number) {
    this.ops.push({ kind: 'text', text: s, scale: 1, color, x: Math.round(x), y: Math.round(y), w: this.pen.width(s), h: LINE });
  }
  put(l: { ops: Op[] }, x: number, y: number) {
    for (const o of l.ops) this.ops.push({ ...o, x: o.x + Math.round(x), y: o.y + Math.round(y) });
  }
  frame(w: number, h: number, n: GuideNode) {
    this.rect(0, 0, w, h, hexColor(attr(n, 'border'), 0xff3a4047));
    this.rect(1, 1, w - 2, h - 2, hexColor(attr(n, 'background'), 0xff1b1f23));
  }
}

const dot = (x: number, y: number, r: number, color: number): Op => ({ kind: 'dot', x: x - r, y: y - r, w: r * 2, h: r * 2, color });
const stroke = (pts: number[], thick: number, color: number): Op => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < pts.length; i += 2) {
    x0 = Math.min(x0, pts[i]);
    x1 = Math.max(x1, pts[i]);
    y0 = Math.min(y0, pts[i + 1]);
    y1 = Math.max(y1, pts[i + 1]);
  }
  return { kind: 'line', x: x0, y: y0, w: x1 - x0, h: y1 - y0, pts: pts.map((v, i) => v - (i % 2 ? y0 : x0)), thick, color };
};

/** Entries in rows of at most `w`: their places, and how tall they are together. */
function legendRows(widths: number[], gap: number, w: number): { at: [number, number][]; h: number } {
  let x = 0, y = 0;
  const at = widths.map((iw): [number, number] => {
    if (x > 0 && x + iw > w) {
      x = 0;
      y += LINE + 2;
    }
    const p: [number, number] = [x, y];
    x += iw + gap;
    return p;
  });
  return { at, h: at.length ? y + LINE : 0 };
}

const widthOf = (n: GuideNode, w: number) => {
  const own = Math.trunc(num(n, 'width') ?? 0);
  return Math.max(1, Math.min(own > 0 ? own : 320, Math.floor(w)));
};

/** A chart's size: narrower than it wants to be, what is around the plot keeps its height and the plot shrinks. */
function sizeOf(n: GuideNode, w: number, height: number, around: (w: number) => number, min: number): [number, number] {
  const own = Math.trunc(num(n, 'height') ?? 0);
  const h = own > 0 ? own : height;
  const width = widthOf(n, w), want = widthOf(n, Infinity);
  if (width >= want) return [width, h];
  const fixed = Math.max(0, Math.min(h - 1, around(width)));
  return [width, fixed + Math.max(min, Math.round(((h - fixed) * width) / want))];
}

const flag = (n: GuideNode, name: string) => attr(n, name) !== 'false';

// ---------------------------------------------------------------- functions

const MAX_TICKS = 200;

function niceStep(range: number): number {
  if (!(range > 0) || !Number.isFinite(range)) return 1;
  const p = 10 ** Math.floor(Math.log10(range)), m = range / p;
  return p * (m < 1.5 ? 0.2 : m < 3 ? 0.5 : m < 7 ? 1 : 2);
}

function functionGraph(n: GuideNode, avail: number, pen: Pen): Chart {
  const LEFT = 28, UNDER = 14, GAP = 4;
  const kids = n.children ?? [];
  const plots = kids.filter((c) => /^(Plot|Function)$/.test(c.name ?? '') && attr(c, 'expr') !== undefined).map((c, i) => {
    const f = parseFunction(attr(c, 'expr')!), inside = parseDomain(attr(c, 'domain')), inverse = attr(c, 'inverse') !== undefined && flag(c, 'inverse');
    return {
      n: c, inverse, color: hexColor(attr(c, 'color'), GRAPH_PALETTE[i % GRAPH_PALETTE.length]), label: attr(c, 'label') ?? '',
      /** y for an x, or x for a y when it is inverse. */
      f: (v: number) => {
        const r = f(v);
        return Number.isFinite(r) && (inverse ? inside(r, v) : inside(v, r)) ? r : NaN;
      },
      xs: [] as number[], ys: [] as number[],
    };
  });
  const named = plots.filter((p) => p.label);
  const room = widthOf(n, avail) - PAD * 2;
  const legends = named.map((p) => label(p.label, p.n, pen, 0xffd7dee7, room - LEFT - 11));
  const title = attr(n, 'title') ? label(attr(n, 'title')!, n, pen, 0xffe6e6e6, room, '§l') : null;
  const xl = attr(n, 'xLabel') ? label(attr(n, 'xLabel')!, n, pen, LABEL, room - LEFT) : null;
  const yl = attr(n, 'yLabel') ? label(attr(n, 'yLabel')!, n, pen, LABEL, room - LEFT) : null;
  const rows = (w: number) => legendRows(legends.map((l) => l.w + 11), 10, w - PAD * 2 - LEFT);
  const over = PAD + (title ? title.h + GAP : 0) + (yl ? yl.h + GAP : 0);
  const under = (w: number) => {
    const h = rows(w).h;
    return PAD + UNDER + (xl ? xl.h + GAP : 0) + (h ? h + GAP : 0);
  };
  const [w, h] = sizeOf(n, avail, 220, (v) => over + under(v), 88);

  const s = new Sheet(pen);
  s.frame(w, h, n);
  if (title) s.put(title, (w - title.w) / 2, PAD);
  const left = PAD + LEFT, right = w - PAD, top = over, bottom = h - under(w);
  if (yl) s.put(yl, left, top - yl.h - GAP);
  const pw = right - left, ph = bottom - top;
  if (pw <= 16 || ph <= 16) return { w, h, ops: s.ops, at: () => null };

  // ---- ranges
  const given = (range: string, min: string, max: string) =>
    (attr(n, range) !== undefined ? rangeOf(attr(n, range)) : [numberOf(attr(n, min)), numberOf(attr(n, max))]).map(endOf);
  let [xMin, xMax] = given('xRange', 'xMin', 'xMax');
  if (attr(n, 'xRange') === undefined && Number.isNaN(xMin) && Number.isNaN(xMax)) [xMin, xMax] = rangeOf(attr(n, 'domain')).map(endOf);
  let [yMin, yMax] = given('yRange', 'yMin', 'yMax');
  const [ownYMin, ownYMax] = [!Number.isNaN(yMin), !Number.isNaN(yMax)];
  const quads = (attr(n, 'quadrants') ?? '').trim().toLowerCase();
  const quad = (...q: number[]) => quads === 'all' || q.some((v) => quads.split(',').some((t) => t.trim() === String(v)));
  const wide = (v: number) => Math.max(Math.abs(Number.isNaN(v) ? 10 : v), 10);
  if (Number.isNaN(xMin)) xMin = quad(2, 3) ? -wide(xMax) : 0;
  if (Number.isNaN(xMax)) xMax = quad(1, 4) ? wide(xMin) : 10;
  if (Number.isNaN(yMin)) yMin = quad(3, 4) ? -wide(yMax) : 0;
  if (Number.isNaN(yMax)) yMax = quad(1, 2) ? wide(yMin) : 10;
  // Adding 1 to a huge number changes nothing.
  const past = (v: number) => v + Math.max(1, Math.abs(v) * 1e-12);
  if (xMax <= xMin) xMax = past(xMin);
  if (yMax <= yMin) yMax = past(yMin);
  const count = Math.max(64, Math.min(1024, Math.round(pw * 2)));
  const sample = (p: (typeof plots)[number]) => {
    const [a, b] = p.inverse ? [yMin, yMax] : [xMin, xMax];
    const at = Array.from({ length: count }, (_, i) => a + ((b - a) * i) / (count - 1));
    const to = at.map(p.f);
    [p.xs, p.ys] = p.inverse ? [to, at] : [at, to];
  };
  for (const p of plots) if (!p.inverse) sample(p);
  let lo = yMin, hi = yMax;
  for (const p of plots) {
    if (p.inverse) continue;
    for (const v of p.ys) {
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  }
  if (!ownYMin && lo < yMin) yMin = Math.floor(lo);
  if (!ownYMax && hi > yMax) yMax = Math.ceil(hi);
  for (const p of plots) if (p.inverse) sample(p);
  const X = (v: number) => left + ((v - xMin) / (xMax - xMin)) * pw;
  const Y = (v: number) => bottom - ((v - yMin) / (yMax - yMin)) * ph;

  // ---- grid and axes
  const ticks = (a: number, b: number, own: string) => {
    const set = numberOf(attr(n, own));
    let step = set > 0 && set < Infinity ? set : niceStep(b - a);
    if ((b - a) / step > MAX_TICKS) step = niceStep(b - a);
    const first = Math.ceil(a / step), count = Math.floor(b / step + 1e-6) - first + 1;
    return Array.from({ length: Math.max(0, Math.min(MAX_TICKS + 1, count)) }, (_, i) => (first + i) * step);
  };
  const xt = ticks(xMin, xMax, 'xStep'), yt = ticks(yMin, yMax, 'yStep');
  if (flag(n, 'showGrid')) {
    const grid = hexColor(attr(n, 'gridColor'), 0x33b8c2cf);
    for (const v of xt) s.down(X(v), top, ph, grid);
    for (const v of yt) s.across(left, Y(v), pw, grid);
  }
  if (flag(n, 'showAxes')) {
    const axis = hexColor(attr(n, 'axisColor'), LABEL);
    s.down(X(0) < left || X(0) > right ? left : X(0), top, ph, axis);
    s.across(left, Y(0) < top || Y(0) > bottom ? bottom : Y(0), pw, axis);
    for (const v of yt) s.text(fmt(v, 2), Math.max(2, left - pen.width(fmt(v, 2)) - GAP), Y(v) - LINE / 2, LABEL);
    let free = -Infinity;
    for (const v of xt) {
      const t = fmt(v, 2), tw = pen.width(t), x = Math.min(X(v) - tw / 2, w - 2 - tw);
      if (x < free) continue;
      s.text(t, x, bottom + GAP, LABEL);
      free = x + tw + 2;
    }
  }

  // ---- curves
  /** A curve's unbroken pieces in the plot; what leaves it at the top or bottom ends at its edge. */
  const pieces = (p: (typeof plots)[number]) => {
    const out: number[][] = [];
    let cur: number[] = [];
    const end = () => {
      if (cur.length > 2) out.push(cur);
      cur = [];
    };
    for (let i = 0; i + 1 < count; i++) {
      let x1 = X(p.xs[i]), y1 = Y(p.ys[i]), x2 = X(p.xs[i + 1]), y2 = Y(p.ys[i + 1]);
      const off = [x1, y1, x2, y2].some(Number.isNaN) || Math.abs(y2 - y1) > ph / 2 || (y1 < top && y2 < top) || (y1 > bottom && y2 > bottom) || (x1 < left && x2 < left) || (x1 > right && x2 > right);
      if (off) {
        end();
        continue;
      }
      const cut = (x: number, y: number, ox: number, oy: number): [number, number] => {
        const e = y < top ? top : y > bottom ? bottom : y;
        return e === y ? [x, y] : [x + ((ox - x) * (e - y)) / (oy - y), e];
      };
      const [a, b] = [cut(x1, y1, x2, y2), cut(x2, y2, x1, y1)];
      if (a[1] !== y1) end();
      if (!cur.length) cur.push(...a);
      cur.push(...b);
      if (b[1] !== y2) end();
    }
    end();
    return out;
  };
  const lines = plots.map(pieces);
  lines.forEach((l, i) => s.ops.push(...l.map((pts) => stroke(pts, 1, plots[i].color))));

  // ---- marked points
  const marks = kids.filter((c) => c.name === 'Point').flatMap((c) => {
    let x = numberOf(attr(c, 'x')), y = numberOf(attr(c, 'y'));
    const p = plots[num(c, 'plot') ?? -1];
    if (Number.isNaN(x) || Number.isNaN(y)) {
      if (!p) return [];
      const atX = numberOf(attr(c, 'atX')), atY = numberOf(attr(c, 'atY'));
      if (!Number.isNaN(atX)) [x, y] = [atX, p.f(atX)];
      else [x, y] = [solve(p.f, atY, xMin, xMax), atY];
    }
    if (!Number.isFinite(x) || !Number.isFinite(y) || X(x) < left - 3 || X(x) > right + 3 || Y(y) < top - 3 || Y(y) > bottom + 3) return [];
    return [{ x, y, color: hexColor(attr(c, 'color'), p && attr(c, 'color') === undefined ? p.color : WHITE), name: attr(c, 'label') ?? 'Point' }];
  });
  for (const m of marks) s.ops.push(dot(X(m.x), Y(m.y), 4, WHITE), dot(X(m.x), Y(m.y), 3, m.color));

  // ---- what is under the plot
  const at = rows(w);
  legends.forEach((l, i) => {
    const x = left + at.at[i][0], y = bottom + UNDER + GAP + at.at[i][1];
    s.rect(x, y + 1, 7, 7, 0xff000000);
    s.rect(x + 1, y + 2, 5, 5, named[i].color);
    s.put(l, x + 11, y);
  });
  if (xl) s.put(xl, left + Math.max(0, (pw - xl.w) / 2), bottom + UNDER + GAP + (at.h ? at.h + GAP : 0));

  const hover = (mx: number, my: number): Hover | null => {
    if (mx < left || mx >= right || my < top || my >= bottom) return null;
    for (const m of marks) {
      if (Math.hypot(X(m.x) - mx, Y(m.y) - my) < 6) {
        return { tip: [pen.convert(m.name), `(${fmt(m.x, 3)}, ${fmt(m.y, 3)})`], ops: [dot(X(m.x), Y(m.y), 5, WHITE), dot(X(m.x), Y(m.y), 3, m.color)] };
      }
    }
    let best = 4, which = -1, bx = 0, by = 0;
    lines.forEach((l, i) => {
      for (const pts of l) {
        for (let k = 0; k + 3 < pts.length; k += 2) {
          const dx = pts[k + 2] - pts[k], dy = pts[k + 3] - pts[k + 1];
          const t = Math.max(0, Math.min(1, ((mx - pts[k]) * dx + (my - pts[k + 1]) * dy) / (dx * dx + dy * dy || 1)));
          const d = Math.hypot(pts[k] + t * dx - mx, pts[k + 1] + t * dy - my);
          if (d < best) [best, which, bx, by] = [d, i, pts[k] + t * dx, pts[k + 1] + t * dy];
        }
      }
    });
    const p = plots[which];
    if (!p) return null;
    let x = xMin + ((bx - left) / pw) * (xMax - xMin), y = yMin + ((bottom - by) / ph) * (yMax - yMin);
    if (p.inverse) x = p.f(y);
    else y = p.f(x);
    const expr = attr(p.n, 'expr')!.trim();
    const tip = [
      ...(p.label ? [pen.convert(p.label.replace(/\$\$/g, ''))] : []),
      ...(flag(p.n, 'showFunction') ? [/^[xy] =/.test(expr) ? expr : `${p.inverse ? 'x' : 'y'} = ${expr}`] : []),
      ...(flag(p.n, 'showValues') && Number.isFinite(x + y) ? [`x = ${fmt(x, 3)}, y = ${fmt(y, 3)}`] : []),
      ...(attr(p.n, 'tooltip') ? [pen.convert(attr(p.n, 'tooltip')!)] : []),
    ];
    return { tip, ops: [...lines[which].map((pts) => stroke(pts, 2, p.color)), dot(bx, by, 4, WHITE), dot(bx, by, 3, p.color)] };
  };
  return { w, h, ops: s.ops, at: hover };
}

/** An x in the range where f is y; NaN when it never is. */
function solve(f: Fn, y: number, min: number, max: number): number {
  let x0 = min;
  for (let i = 1; i < 64; i++) {
    const x1 = min + ((max - min) * i) / 63;
    if ((f(x0) - y) * (f(x1) - y) <= 0) {
      let lo = x0, hi = x1;
      for (let k = 0; k < 32; k++) {
        const mid = (lo + hi) / 2;
        if ((f(lo) - y) * (f(mid) - y) <= 0) hi = mid;
        else lo = mid;
      }
      return (lo + hi) / 2;
    }
    x0 = x1;
  }
  return NaN;
}

// ---------------------------------------------------------------- series of numbers

/** A range of round numbers around the data, with its step (AxisRange). */
function axisRange(n: GuideNode, axis: string, min: number, max: number): { min: number; max: number; step: number } {
  const nice = (v: number, round: boolean) => {
    if (v <= 0) return 1;
    const k = 10 ** Math.floor(Math.log10(v)), f = v / k;
    return k * (round ? (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) : f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10);
  };
  if (!(min <= max)) [min, max] = [0, 1];
  if (min === max) [min, max] = min === 0 ? [0, 1] : [min - Math.abs(min) / 2, max + Math.abs(max) / 2];
  const own = (k: string) => num(n, axis + k);
  const lo = own('Min') ?? min, hi = own('Max') ?? max;
  let step = own('Step') ?? 0;
  if (!(step > 0) || (hi - lo) / step > 200) step = nice(nice(hi - lo, false) / 5, true);
  const a = own('Min') ?? Math.floor(lo / step) * step;
  const b = own('Max') ?? Math.ceil(hi / step) * step;
  return { min: a, max: b > a ? b : a + step, step };
}

function dataChart(n: GuideNode, avail: number, pen: Pen): Chart {
  const GRID = 0x33ffffff, AXIS = 0xff7a7a7a, TICK = 0xffcccccc;
  const list = (s: string | undefined) => (s ?? '').split(',').map((v) => v.trim());
  const cats = attr(n, 'categories')?.trim() ? list(attr(n, 'categories')) : [];
  const columns = n.name === 'ColumnChart';
  const numeric = n.name === 'ScatterChart' || (!columns && ((attr(n, 'numericX') !== undefined && flag(n, 'numericX')) || !cats.length));
  const series = (n.children ?? []).filter((c) => c.name === 'Series').map((c, i) => {
    const pts = numeric
      ? list(attr(c, 'points')).map((p) => p.split(':').map((v) => (v.trim() ? Number(v) : NaN))).filter((p) => p.length === 2)
      : list(attr(c, 'data')).filter(Boolean).map((v, k) => [k, Number(v)]);
    return { n: c, name: attr(c, 'name') ?? '', color: hexColor(attr(c, 'color'), PALETTE[i % PALETTE.length]), pts: pts.filter((p) => p.every(Number.isFinite)) as [number, number][] };
  });
  const count = Math.max(cats.length, ...series.map((c) => (numeric ? 0 : c.pts.length)));
  const catOf = (i: number) => cats[i] ?? String(i + 1);

  const room = widthOf(n, avail) - PAD * 2;
  const title = attr(n, 'title') ? label(attr(n, 'title')!, n, pen, hexColor(attr(n, 'titleColor'), 0xffe6e6e6), room) : null;
  const legends = series.map((c) => label(c.name, c.n, pen, TICK, room - 12));
  const place = (attr(n, 'legend') ?? 'top').trim().toLowerCase();
  const shown = legends.length > 0 && place !== 'none';
  const rows = (w: number) => legendRows(legends.map((l) => l.w + 12), 12, w - PAD * 2);
  const [w, h] = sizeOf(n, avail, 200, (v) => PAD * 2 + (title ? title.h + 4 : 0) + (shown ? rows(v).h + 6 : 0), 72);
  const s = new Sheet(pen);
  s.frame(w, h, n);
  let top = PAD, bottom = h - PAD;
  if (title) {
    s.put(title, (w - title.w) / 2, top);
    top += title.h + 4;
  }
  if (shown) {
    // Legends at the sides go to the top as well.
    const at = rows(w);
    const y0 = place === 'bottom' ? bottom - at.h : top;
    const one = at.h === LINE ? Math.max(0, (w - PAD * 2 - legends.reduce((a, l) => a + l.w + 12, 12 * (legends.length - 1))) / 2) : 0;
    legends.forEach((l, i) => {
      const x = Math.round(PAD + one + at.at[i][0]), y = y0 + at.at[i][1];
      s.rect(x, y + 1, 8, 8, series[i].color);
      s.put(l, x + 12, y);
    });
    if (place === 'bottom') bottom -= at.h + 6;
    else top += at.h + 6;
  }

  const all = series.flatMap((c) => c.pts);
  const of = (k: 0 | 1, zero = false): [number, number] => all.reduce(([a, b], p) => [Math.min(a, p[k]), Math.max(b, p[k])], zero ? [0, 0] : [Infinity, -Infinity]);
  const yr = axisRange(n, 'yAxis', ...of(1, columns));
  const xr = numeric ? axisRange(n, 'xAxis', ...of(0)) : null;
  const tick = (axis: string, v: number) => fmt(v, 2) + (attr(n, `${axis}Unit`) ?? '');
  const steps = (r: { min: number; max: number; step: number }) => Array.from({ length: Math.min(256, Math.floor((r.max - r.min) / r.step + 1e-9) + 1) }, (_, i) => r.min + i * r.step);
  const xl = attr(n, 'xAxisLabel') ? label(attr(n, 'xAxisLabel')!, n, pen, TICK, room * 0.8) : null;
  const yl = attr(n, 'yAxisLabel') ? label(attr(n, 'yAxisLabel')!, n, pen, TICK, room * 0.8) : null;
  let left = PAD + Math.max(4, ...steps(yr).map((v) => pen.width(tick('yAxis', v)) + 10));
  const ends = xr ? ['', tick('xAxis', xr.max)] : count ? [catOf(0), catOf(count - 1)] : ['', ''];
  left = Math.max(left, PAD + pen.width(ends[0]) / 2 + 2);
  const right = w - PAD - Math.max(4, pen.width(ends[1]) / 2 + 2);
  top += yl ? yl.h + 4 : 4;
  bottom -= LINE + 4 + (xl ? xl.h + 2 : 0);
  left = Math.round(left);
  const pw = Math.floor(right - left), ph = bottom - top;
  if (pw <= 4 || ph <= 4) return { w, h, ops: s.ops, at: () => null };

  const each = pw / Math.max(1, count);
  const X = (v: number) => (xr ? left + ((v - xr.min) / (xr.max - xr.min)) * pw : left + each * (v + 0.5));
  const Y = (v: number) => bottom - ((v - yr.min) / (yr.max - yr.min)) * ph;
  let last = Infinity;
  for (const v of steps(yr)) {
    if (flag(n, 'showYGrid')) s.across(left, Y(v), pw, hexColor(attr(n, 'yGridColor'), GRID));
    if (last - Y(v) < LINE + 4) continue;
    last = Y(v);
    s.text(tick('yAxis', v), left - pen.width(tick('yAxis', v)) - 4, last - LINE / 2, TICK);
  }
  let free = -Infinity;
  for (const [v, t] of xr ? steps(xr).map((v): [number, string] => [v, tick('xAxis', v)]) : Array.from({ length: count }, (_, i): [number, string] => [i, catOf(i)])) {
    if (flag(n, 'showXGrid')) s.down(X(v), top, ph, hexColor(attr(n, 'xGridColor'), GRID));
    const tw = pen.width(t), x = X(v) - tw / 2;
    if (x < free) continue;
    s.text(t, x, bottom + 3, TICK);
    free = x + tw + 2;
  }
  s.down(left, top, ph, AXIS);
  s.across(left, bottom, pw, AXIS);
  if (xl) s.put(xl, left + Math.max(0, (pw - xl.w) / 2), bottom + LINE + 5);
  if (yl) s.put(yl, left, top - yl.h - 2);

  // ---- the data
  const inside = (v: number) => Math.max(top, Math.min(bottom, Y(v)));
  const bars: { x: number; y: number; w: number; h: number; c: number; i: number }[] = [];
  const points: { x: number; y: number; c: number; i: number }[] = [];
  const R = n.name === 'ScatterChart' ? 3 : 2;
  series.forEach((c, ci) => {
    if (columns) {
      const share = num(n, 'barWidthRatio') ?? 0.7;
      const bw = (each * (share > 0 && share <= 1 ? share : 0.7)) / series.length;
      c.pts.forEach(([k, v], i) => {
        const y0 = inside(v), y1 = inside(0);
        const b = { x: Math.round(X(k) - (bw * series.length) / 2 + bw * ci), y: Math.min(y0, y1), w: Math.max(1, Math.round(bw - 0.5)), h: Math.max(1, Math.abs(y1 - y0)), c: ci, i };
        bars.push(b);
        s.rect(b.x, b.y, b.w, b.h, c.color);
      });
      return;
    }
    const pts = c.pts.map(([x, y], i) => ({ x: X(x), y: Y(y), c: ci, i })).filter((p) => p.x >= left - 1 && p.x <= right + 1 && p.y >= top - 1 && p.y <= bottom + 1);
    points.push(...pts);
    if (n.name === 'LineChart' && pts.length > 1) s.ops.push(stroke(pts.flatMap((p) => [p.x, p.y]), 1, c.color));
    if (n.name === 'ScatterChart' || flag(n, 'showPoints')) for (const p of pts) s.ops.push(dot(p.x, p.y, R, c.color));
  });
  const tipOf = (ci: number, i: number) => {
    const c = series[ci];
    return [...(c.name ? [pen.convert(c.name)] : []), xr ? `x: ${fmt(c.pts[i][0], 2)}` : catOf(c.pts[i][0]), `y: ${fmt(c.pts[i][1], 2)}`];
  };
  return {
    w, h, ops: s.ops,
    at: (mx, my) => {
      const b = bars.find((v) => mx >= v.x && mx < v.x + v.w && my >= v.y && my < v.y + v.h);
      if (b) return { tip: tipOf(b.c, b.i), ops: [{ kind: 'rect', x: b.x, y: b.y, w: b.w, h: b.h, color: 0x40ffffff }] };
      let best = R + 3, hit: (typeof points)[number] | null = null;
      for (const p of points) {
        const d = Math.hypot(p.x - mx, p.y - my);
        if (d < best) [best, hit] = [d, p];
      }
      return hit && { tip: tipOf(hit.c, hit.i), ops: [dot(hit.x, hit.y, R + 3, 0xff000000), dot(hit.x, hit.y, R + 2, series[hit.c].color)] };
    },
  };
}
