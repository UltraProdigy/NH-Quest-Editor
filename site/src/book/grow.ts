// Grows a picture of a page, cover or ribbon to any size out of its parts: corners and edges keep their pixels, and
// what lies between them is repeated, every other time turned round so that it goes on without a seam.

import type { Gfx } from '../gui/core.ts';

/** A stretch of a picture: where it starts and how long it is. */
type Part = readonly [from: number, size: number];
export interface Side {
  start: Part;
  /** Repeated; none for a side that doesn't grow. */
  middle?: Part;
  end?: Part;
  /** The middle is the same all along and is only drawn longer. */
  plain?: boolean;
  /** The middle's pattern (stitches) comes again after this much: it is never cut, only set a little wider apart. */
  step?: number;
}
export interface Piece {
  from: number;
  size: number;
  at: number;
  length: number;
  /** Turned round. */
  back?: boolean;
}

/** The pieces that make one side `length` long. */
export function pieces(length: number, { start, middle, end = [0, 0], plain, step }: Side): Piece[] {
  const out: Piece[] = [];
  let at = 0;
  const put = (from: number, size: number, len = size, back = false) => {
    if (size > 0 && len > 0) out.push({ from, size, at, length: len, ...(back ? { back } : {}) });
    at += Math.max(0, len);
  };
  const room = length - start[1] - end[1];
  // Too short even for the ends: each gives half of what is missing.
  const less = Math.max(0, -room), first = Math.min(start[1], Math.floor(less / 2)), last = less - first;
  put(start[0], start[1] - first);
  if (middle && room > 0) {
    const [from, size] = middle;
    if (plain) put(from, size, room);
    else if (step) {
      const steps = Math.floor(room / step), more = room - steps * step, inUnit = Math.floor(size / step);
      for (let i = 0; i < steps; i++) {
        const back = Math.floor(i / inUnit) % 2 === 1, n = i % inUnit;
        put(from + (back ? inUnit - 1 - n : n) * step, step, step, back);
        const wider = Math.floor(((i + 1) * more) / steps) - Math.floor((i * more) / steps);
        // The pattern's last row, which lies between two.
        put(from + step - 1, 1, wider);
      }
      if (!steps) put(from + step - 1, 1, more);
    } else {
      for (let left = room, back = false; left > 0; left -= size, back = !back) {
        const n = Math.min(size, left);
        put(back ? from + size - n : from, n, n, back);
      }
    }
  }
  put(end[0] + last, end[1] - last);
  return out;
}

export interface Sheet {
  x: Side;
  y: Side;
  /** Only its edges. */
  hollow?: boolean;
}

/** Draws a picture's parts over a box; `turned`: as in a mirror. */
export function drawSheet(gfx: Gfx, img: CanvasImageSource, sheet: Sheet, { x, y, w, h }: { x: number; y: number; w: number; h: number }, turned = false) {
  const columns = pieces(w, sheet.x), rows = pieces(h, sheet.y);
  const inner = (p: Piece, side: Side) => !!side.middle && p.at >= side.start[1] && p.at + p.length <= (side === sheet.x ? w : h) - (side.end?.[1] ?? 0);
  for (const r of rows) for (const c of columns) {
    if (sheet.hollow && inner(r, sheet.y) && inner(c, sheet.x)) continue;
    drawPiece(gfx, img, c.from, r.from, c.size, r.size, x + (turned ? w - c.at - c.length : c.at), y + r.at, c.length, r.length, !!c.back !== turned, !!r.back);
  }
}

function drawPiece(gfx: Gfx, img: CanvasImageSource, sx: number, sy: number, sw: number, sh: number, x: number, y: number, w: number, h: number, backX: boolean, backY: boolean) {
  if (!backX && !backY) return gfx.image(img, sx, sy, sw, sh, x, y, w, h);
  const { g } = gfx, x0 = gfx.dx(x), y0 = gfx.dy(y), x1 = gfx.dx(x + w), y1 = gfx.dy(y + h);
  if (gfx.hidden(x0, y0, x1, y1)) return;
  g.save();
  g.translate(backX ? x0 + x1 : 0, backY ? y0 + y1 : 0);
  g.scale(backX ? -1 : 1, backY ? -1 : 1);
  g.drawImage(img, sx, sy, sw, sh, x0, y0, x1 - x0, y1 - y0);
  g.restore();
}
