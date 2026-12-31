// Redraw scheduling. The GUI is drawn on demand instead of every display frame: input, resizes
// and loaded images ask for a redraw. What changes on its own says so while it draws, best first:
// - Gfx.moves(): this rectangle changes at this time. Only it is painted again, then.
// - changesAt(): something changes at this time, anywhere. Everything is painted again, then.
// - animating(): it moves all the time. Everything is painted at a capped rate, or at every
//   display frame (smooth) for motion the viewer is driving (zoom and scroll lerps, opening trays).
// Times are on performance.now()'s clock. What isn't drawn any more stops asking.

/** Frame interval of continuous motion. */
export const ANIMATION_FRAME_MS = 1000 / 30;

/** Left, top, right and bottom in device pixels. */
export type Box = readonly [number, number, number, number];

export const overlaps = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/** The next multiple of `step` after `now`, so that things at one pace change in the same frame. */
export const nextStep = (now: number, step: number) => {
  const t = (Math.floor(now / step) + 1) * step;
  return t > now ? t : t + step;
};

/** What will look different, where and when. */
export class Changes {
  private boxes = new Map<string, { box: Box; at: number }>();
  /** When everything has to be painted again. */
  all = Infinity;

  clear() {
    this.boxes.clear();
    this.all = Infinity;
  }

  add(box: Box, at: number) {
    const key = box.join();
    const old = this.boxes.get(key);
    if (!old || at < old.at) this.boxes.set(key, { box, at });
  }

  next() {
    let t = this.all;
    for (const b of this.boxes.values()) t = Math.min(t, b.at);
    return t;
  }

  /**
   * What to paint at `now`: null for everything, else the boxes that are due, with those they touch
   * (half a moving thing must not show an older moment than the other half). They are taken out.
   */
  take(now: number, width: number, height: number): Box[] | null {
    if (this.all <= now) return null;
    const out: Box[] = [];
    for (const [k, b] of this.boxes) {
      if (b.at > now) continue;
      out.push(b.box);
      this.boxes.delete(k);
    }
    for (let i = 0; i < out.length; i++) {
      for (const [k, b] of this.boxes) {
        if (!overlaps(b.box, out[i])) continue;
        out.push(b.box);
        this.boxes.delete(k);
      }
    }
    const area = out.reduce((sum, b) => sum + (b[2] - b[0]) * (b[3] - b[1]), 0);
    if (out.length <= 24 && area < width * height * 0.7) return out;
    this.boxes.clear();
    return [[0, 0, width, height]];
  }
}

/** Something that moves by itself, with what it takes to draw it again without the rest of the screen. */
export interface Mover {
  box: Box;
  /** It lies on this layer of what stands still, under the next. */
  layer: number;
  draw: () => void;
  ox: number;
  oy: number;
  s: number;
  base: number;
  /** What cuts it off, if anything does. */
  clip?: Box;
  alpha: number;
}

/** Layers of still things kept at most. */
export const MAX_LAYERS = 4;

/**
 * Sorts what a screen draws into what moves and layers of what stands still, so that a layer, its
 * movers, the next layer and so on give the same picture. The screen is drawn once per layer,
 * each time keeping only what `still` says is on it.
 */
export class Sorting {
  movers: Mover[] = [];
  /** Something moves that can't be drawn alone. */
  failed = false;
  /** How many layers there are. */
  layers = 1;
  private above: { box: Box; layer: number }[] = [];
  private pass: number;

  constructor(pass: number) {
    this.pass = pass;
  }

  private layerOf(box: Box, over: number) {
    let n = 0;
    for (const m of this.movers) if (m.layer + over > n && overlaps(m.box, box)) n = m.layer + over;
    for (const a of this.above) if (a.layer > n && overlaps(a.box, box)) n = a.layer;
    return n;
  }

  /** Something still is drawn there; whether it is on this pass's layer. `tight`: where it really is, asked when it matters. */
  still(box: Box, tight?: () => Box): boolean {
    let layer = this.layerOf(box, 1);
    if (layer && tight) layer = this.layerOf((box = tight()), 1);
    if (layer) this.above.push({ box, layer });
    this.layers = Math.max(this.layers, layer + 1);
    if (this.layers > MAX_LAYERS) this.failed = true;
    return layer === this.pass;
  }

  move(m: Omit<Mover, 'layer'>) {
    this.movers.push({ ...m, layer: this.layerOf(m.box, 0) });
  }
}

export const redraw = {
  changes: new Changes(),
  /** Set during a frame by motion that should run at the display's full frame rate. */
  smooth: false,
  /** Installed by the screen host. */
  request: () => {},
  /** Number of the frame drawn last (counts up). */
  frame: 0,
};

/** Something being drawn, anywhere on the screen, looks different from `at` on. */
export function changesAt(at: number) {
  redraw.changes.all = Math.min(redraw.changes.all, at);
}

/** Mark the frame being drawn as animated, so another one follows (at the display rate if smooth). */
export function animating(smooth = false) {
  if (smooth) redraw.smooth = true;
  else changesAt(nextStep(performance.now(), ANIMATION_FRAME_MS));
}

/** Ask for a redraw (state changed outside of input the host already listens to). */
export function invalidate() {
  redraw.request();
}
