// Puts painted sheets on the screen: each is painted once and kept, a pixel of it as large as one of the text's.

import type { Gfx } from '../gui/core.ts';
import type { Sheet } from './paint.ts';

const kept = new Map<string, HTMLCanvasElement>();
/** Pixels kept at most; what wasn't shown for longest goes first. */
const MOST = 4_000_000;
let held = 0;

function canvasOf(name: string, paint: () => Sheet): HTMLCanvasElement | null {
  let c = kept.get(name);
  if (c) kept.delete(name);
  else {
    c = document.createElement('canvas');
    const g = c.getContext('2d');
    if (!g) return null;
    const { w, h, px } = paint();
    c.width = w;
    c.height = h;
    const data = g.createImageData(w, h);
    data.data.set(px);
    g.putImageData(data, 0, 0);
    held += w * h;
    for (const [n, old] of kept) {
      if (held <= MOST) break;
      held -= old.width * old.height;
      kept.delete(n);
    }
  }
  kept.set(name, c);
  return c;
}

/** Draws the sheet called `name` with its corner at x, y; `paint` makes it the first time. */
export function lay(gfx: Gfx, name: string, x: number, y: number, paint: () => Sheet) {
  const c = canvasOf(name, paint);
  if (!c) return;
  const { g } = gfx, x0 = gfx.dx(x), y0 = gfx.dy(y), w = gfx.dx(x + c.width) - x0, h = gfx.dy(y + c.height) - y0, was = g.imageSmoothingEnabled;
  if (gfx.hidden(x0, y0, x0 + w, y0 + h)) return;
  // Smaller than it is, leaving pixels out would tear it.
  g.imageSmoothingEnabled = w < c.width;
  g.drawImage(c, x0, y0, w, h);
  g.imageSmoothingEnabled = was;
}

/** Covers a box with a sheet that goes on without a seam; offX and offY are how far it has moved. */
export function spread(gfx: Gfx, name: string, [x, y, w, h]: readonly number[], offX: number, offY: number, paint: () => Sheet) {
  const c = canvasOf(name, paint);
  if (!c) return;
  const W = Math.round(c.width * gfx.base), H = Math.round(c.height * gfx.base), x1 = gfx.dx(x + w), y1 = gfx.dy(y + h);
  if (gfx.hidden(gfx.dx(x), gfx.dy(y), x1, y1)) return;
  const start = (off: number, size: number) => -(((Math.round(off * gfx.base) % size) + size) % size);
  for (let py = gfx.dy(y) + start(offY, H); py < y1; py += H) for (let px = gfx.dx(x) + start(offX, W); px < x1; px += W) gfx.g.drawImage(c, px, py, W, H);
}
