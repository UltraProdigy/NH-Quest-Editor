// A book's picture files: loaded when they are asked for, and drawn with whole pixels.

import { loadImage } from '../gui/assets.ts';
import { Gfx } from '../gui/core.ts';
import { invalidate } from '../gui/frame.ts';

interface Art {
  img: HTMLImageElement | null;
  settled: boolean;
  done: Promise<void>;
}
const arts = new Map<string, Art>();

function ask(url: string): Art {
  let a = arts.get(url);
  if (!a) {
    const made: Art = (a = { img: null, settled: false, done: Promise.resolve() });
    made.done = loadImage(url).then((img) => void (made.img = img), (e) => console.warn('Book picture:', e)).then(() => {
      made.settled = true;
      invalidate();
    });
    arts.set(url, a);
  }
  return a;
}

/** A picture; undefined while it loads, null when there is none or it can't load. */
export function art(url: string | undefined): HTMLImageElement | null | undefined {
  if (!url) return null;
  const a = ask(url);
  return a.settled ? a.img : undefined;
}

/** Asks for pictures and waits for them, but not longer than `ms`; null when none of them is still loading. */
export function artsReady(urls: (string | undefined)[], ms: number): Promise<void> | null {
  const open = urls.flatMap((u) => (u ? [ask(u)] : [])).filter((a) => !a.settled);
  if (!open.length) return null;
  return Promise.race([Promise.all(open.map((a) => a.done)).then(() => {}), new Promise<void>((r) => setTimeout(r, ms))]);
}

const kept = new Map<string, HTMLCanvasElement>();
/** Draws something made of many parts, which are put together once for each `name` and size. `draw` starts at the box's corner. */
export function drawKept(gfx: Gfx, name: string, { x, y, w, h }: { x: number; y: number; w: number; h: number }, draw: (gfx: Gfx) => void) {
  const W = gfx.dx(x + w) - gfx.dx(x), H = gfx.dy(y + h) - gfx.dy(y), key = `${name} ${W} ${H} ${gfx.s}`;
  let c = kept.get(key);
  if (!c) {
    c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    if (!g) {
      gfx.push();
      gfx.translate(x, y);
      draw(gfx);
      gfx.pop();
      return;
    }
    g.imageSmoothingEnabled = false;
    const pen = new Gfx(g);
    pen.s = pen.base = gfx.s;
    draw(pen);
    if (kept.size > 5) kept.delete(kept.keys().next().value!);
  } else kept.delete(key);
  kept.set(key, c);
  const x0 = gfx.dx(x), y0 = gfx.dy(y);
  if (!gfx.hidden(x0, y0, x0 + W, y0 + H)) gfx.g.drawImage(c, x0, y0);
}

/** The largest size up to `most` at which each of a picture's `pixels` covers whole ones of the screen, `s` of them to a unit; just `most` where the picture has more pixels than that. */
export const wholeSize = (pixels: number, most: number, s: number) => {
  const k = Math.floor((most * s) / pixels + 1e-6);
  return k ? (k * pixels) / s : most;
};

/** A square picture in the middle of a square. */
export function drawSquare(gfx: Gfx, img: HTMLImageElement, x: number, y: number, size: number) {
  const n = img.naturalWidth, own = wholeSize(n, size, gfx.s), at = (size - own) / 2, { g } = gfx, was = g.imageSmoothingEnabled;
  // Smaller than it is, leaving pixels out would tear it.
  g.imageSmoothingEnabled = own * gfx.s < n;
  gfx.image(img, 0, 0, n, img.naturalHeight, x + at, y + at, own, own);
  g.imageSmoothingEnabled = was;
}

const larger = new WeakMap<HTMLImageElement, { k: number; c: HTMLCanvasElement }>();
/** Part of a picture over a box of any size. Where its pixels don't fit the screen's it is made larger by whole ones first and then fitted, which keeps their edges sharp. */
export function drawFitted(gfx: Gfx, img: HTMLImageElement, [sx, sy, sw, sh]: readonly number[], x: number, y: number, w: number, h: number) {
  const { g } = gfx, was = g.imageSmoothingEnabled, k = (w * gfx.s) / sw, up = Math.ceil(k - 1e-3);
  let from: CanvasImageSource = img, at = [sx, sy, sw, sh];
  if (k > 1 && up - k > 1e-3) {
    let l = larger.get(img);
    if (l?.k !== up) {
      const c = document.createElement('canvas'), pen = c.getContext('2d');
      c.width = sw * up;
      c.height = sh * up;
      if (pen) {
        pen.imageSmoothingEnabled = false;
        pen.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
        larger.set(img, (l = { k: up, c }));
      }
    }
    if (l) [from, at] = [l.c, [0, 0, l.c.width, l.c.height]];
  }
  g.imageSmoothingEnabled = from !== img || k < 1;
  gfx.image(from, at[0], at[1], at[2], at[3], x, y, w, h);
  g.imageSmoothingEnabled = was;
}

/** The part of a picture (RGBA, `w` wide) with something in it: x, y, width, height. */
export function seenPart(px: ArrayLike<number>, w: number, h: number): [number, number, number, number] | null {
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (px[(y * w + x) * 4 + 3] < 9) continue;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x + 1);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y + 1);
  }
  return x1 > x0 ? [x0, y0, x1 - x0, y1 - y0] : null;
}

const parts = new WeakMap<HTMLImageElement, [number, number, number, number]>();
/** What there is to see in a picture's top left `w` by `h` pixels. */
export function partOf(img: HTMLImageElement, w: number, h: number): [number, number, number, number] {
  let p = parts.get(img);
  if (p) return p;
  p = [0, 0, w, h];
  try {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    if (g) {
      g.drawImage(img, 0, 0);
      p = seenPart(g.getImageData(0, 0, w, h).data, w, h) ?? p;
    }
  } catch (e) {
    console.warn('Book picture:', e);
  }
  parts.set(img, p);
  return p;
}
