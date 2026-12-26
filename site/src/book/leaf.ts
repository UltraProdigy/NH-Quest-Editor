// A side of the open book: blocks one under the other, which scroll when they don't fit.

import { BasePanel, Rect, SwipePager, contains, keys, type Gfx, type Tooltip, type TouchView } from '../gui/core.ts';
import { invalidate } from '../gui/frame.ts';
import { CanvasScrolling } from '../gui/widgets.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { splitString } from '../gui/text.ts';
import { shiftSlot, slotItems } from '../nei/data.ts';
import type { PlacedSlot } from '../nei/handlers.ts';
import type { NeiHandler } from '../nei/model.ts';
import type { drawArrow } from './draw.ts';
import { DARK, type Ink } from './ink.ts';
import { trim } from './parts.ts';

/** What the mouse is over in a block. */
export interface Hit {
  tip?: Tooltip;
  /** A stack of a recipe, for NEI's tooltip. */
  stack?: { ps: PlacedSlot; item: number; h: NeiHandler };
  /** NEI's key of an item: a click shows its recipes, a right click its uses. */
  item?: string;
  press?: () => void;
}
/** A piece of a page as wide as the page; coordinates are from its own corner. */
export interface Block {
  h: number;
  draw(gfx: Gfx, mx: number, my: number): void;
  at?(mx: number, my: number): Hit | null;
  /** The editable text it is (textEdit.ts). */
  slot?: string;
}

/** The page a block is made for. */
export interface Room {
  /** The room between the margins. */
  width: number;
  accent: number;
  /** For a dark page when not given. */
  ink?: Ink;
  /** Draws the arrows that step through recipes. */
  arrow?: typeof drawArrow;
  /** The screen's pixels to one of its units, for pictures with whole pixels. */
  scale?: number;
}

export const { dim: DIM, text: BRIGHT, link: LINK } = DARK;
export const inkOf = (env: Room): Ink => env.ink ?? DARK;
const PAD = 9;
const innerWidth = (view: CanvasScrolling) => Math.floor(view.transform.w() / view.zoom.read());
export const leafWidth = (view: CanvasScrolling, pad = PAD) => innerWidth(view) - pad * 2;

export const gap = (h: number): Block => ({ h, draw() {} });

export function text(s: string, env: Room, color = inkOf(env).text, centred = false): Block {
  // A word wider than the page starts on its own line: after other words, splitString lets it run off the page.
  const lines = splitString(s.replace(/ +(\S+)/g, (m, word: string) => (stringWidth(word) > env.width ? `\n${word}` : m)), env.width, true);
  return {
    h: lines.length * 10,
    draw(gfx) {
      lines.forEach((l, i) => drawString(gfx, l, centred ? Math.floor((env.width - stringWidth(l)) / 2) : 0, i * 10, color));
    },
  };
}

export function heading(s: string, env: Room): Block {
  const name = trim(s, env.width);
  return {
    h: 14,
    draw(gfx) {
      const { hand, line } = inkOf(env);
      drawString(gfx, name, 0, hand ? 0 : 1, env.accent);
      if (hand) hand.stroke(gfx, 8, env.width);
      else gfx.fill(0, 11, env.width, 1, line);
    },
  };
}

/** A block that says more in the box at the mouse. */
export const saying = (block: Block, ...tip: string[]): Block => ({ ...block, at: () => ({ tip }) });

/** Words to press. */
export function button(s: string, env: Room, press: () => void): Block {
  const w = Math.min(env.width, stringWidth(s)), { link } = inkOf(env);
  const on = (mx: number, my: number) => mx >= 0 && mx < w && my >= 0 && my < 12;
  return {
    h: 12,
    draw(gfx, mx, my) {
      drawString(gfx, trim(s, env.width), 0, 2, link);
      if (on(mx, my)) gfx.fill(0, 11, w, 1, link);
    },
    at: (mx, my) => (on(mx, my) ? { press } : null),
  };
}

/** Blocks one under the other, as one. */
export function column(blocks: Block[]): Block {
  return {
    h: blocks.reduce((n, b) => n + b.h, 0),
    draw(gfx, mx, my) {
      let y = 0;
      for (const b of blocks) {
        gfx.push();
        gfx.translate(0, y);
        b.draw(gfx, mx, my - y);
        gfx.pop();
        y += b.h;
      }
    },
    at(mx, my) {
      let y = 0;
      for (const b of blocks) {
        if (my >= y && my < y + b.h) return b.at?.(mx, my - y) ?? null;
        y += b.h;
      }
      return null;
    },
  };
}

/** How a page's blocks lie on it. */
export interface Lie {
  /** The margin. */
  pad?: number;
  /** What lies under them, at least as high as the page, and the room it wants below them. */
  under?: (gfx: Gfx, w: number, h: number) => void;
  foot?: number;
}

export class LeafPanel extends BasePanel {
  private lie: Lie;
  private pad: number;
  private blocks: Block[];
  private view: LeafView<unknown>;
  private use: (hit: Hit, b: number) => boolean;
  private hover: (hit: Hit) => Tooltip;
  private pressed: { x: number; y: number; b: number; top: number; hit: Hit | null } | null = null;
  constructor(blocks: Block[], view: LeafView<unknown>, use: (hit: Hit, b: number) => boolean, hover: (hit: Hit) => Tooltip, lie: Lie = {}) {
    const { pad = PAD, under, foot = 0 } = lie;
    const h = blocks.reduce((n, b) => n + b.h, pad * 2 + foot);
    super(new Rect(0, 0, innerWidth(view), under ? Math.max(h, Math.floor(view.transform.h() / view.zoom.read())) : h));
    this.lie = lie;
    this.pad = pad;
    this.blocks = blocks;
    this.view = view;
    this.use = use;
    this.hover = hover;
  }
  /** Where the block of an editable text lies, in the panel. */
  placeOf(slot: string): { y: number; h: number } | null {
    let y = this.pad;
    for (const b of this.blocks) {
      if (b.slot === slot) return { y, h: b.h };
      y += b.h;
    }
    return null;
  }
  private at(mx: number, my: number): Hit | null {
    let y = this.pad;
    for (const b of this.blocks) {
      if (my >= y && my < y + b.h) return b.at?.(mx - this.pad, my - y) ?? null;
      y += b.h;
    }
    return null;
  }
  draw(gfx: Gfx, mx: number, my: number) {
    const { ry, rh } = this.view.window, { pad } = this;
    this.lie.under?.(gfx, this.transform.w(), this.transform.h());
    let y = pad;
    for (const b of this.blocks) {
      if (y + b.h > ry - 8 && y < ry + rh + 8) {
        gfx.push();
        gfx.translate(pad, y);
        b.draw(gfx, mx - pad, my - y);
        gfx.pop();
      }
      y += b.h;
    }
  }
  mouseDown(mx: number, my: number, b: number) {
    const hit = this.at(mx, my);
    const uses = b === 1 && !!hit?.item;
    this.pressed = b === 0 || uses ? { x: mx, y: my, b, top: this.view.window.ry, hit } : null;
    // A left press can drag the page; a right click on nothing goes back.
    return uses;
  }
  mouseUp(mx: number, my: number, b: number) {
    const p = this.pressed;
    this.pressed = null;
    if (!p || b !== p.b || Math.abs(this.view.window.ry - p.top) > 3 || Math.hypot(mx - p.x, my - p.y) > 4) return false;
    // What was pressed: a cycling stack may have moved on since.
    return !!p.hit && this.use(p.hit, b);
  }
  /** NEI's Shift + scroll: the next item a stack can be. */
  scroll(mx: number, my: number, d: number) {
    const slot = keys.shift ? this.at(mx, my)?.stack?.ps.slot : undefined;
    if (slot === undefined || new Set(slotItems(slot)).size < 2) return false;
    shiftSlot(slot, d > 0 ? 1 : -1);
    invalidate();
    return true;
  }
  tooltip(mx: number, my: number): Tooltip {
    const hit = this.at(mx, my);
    return hit && this.hover(hit);
  }
}

/** Two fingers do nothing here; without this the host would take a pinch for the wheel and turn pages. */
const STILL: TouchView = Object.assign(Object.create(new SwipePager(() => {})) as SwipePager, { zoomable: true });

/** GUI pixels a finger goes before it is known to scroll or to turn the page, and to turn it. */
const SURE = 6, SWIPE = 24;

/** How far a view is scrolled, at its right edge. */
export function scrollBar(gfx: Gfx, view: CanvasScrolling, track = 0x30ffffff, knob = 0xb0e6e6ea) {
  const { transform: r, scrollBounds, window } = view;
  if (scrollBounds.rh <= 0) return;
  const h = r.h() - 4;
  const size = Math.max(10, Math.round((h * window.rh) / (window.rh + scrollBounds.rh)));
  const x = r.x() + r.w() - 4;
  gfx.fill(x, r.y() + 2, 2, h, track);
  gfx.fill(x, r.y() + 2 + Math.round((h - size) * view.scrollY.read()), 2, size, knob);
}

/** `leaf`: what the screen shows in it. */
export class LeafView<L> extends CanvasScrolling {
  private turn: (d: number) => void;
  private from: [number, number] = [0, 0];
  private way: '' | 'turn' | 'turned' | 'scroll' = '';
  readonly leaf: L;
  /** The scroll bar's colours. */
  bar: [track?: number, knob?: number] = [];
  constructor(r: Rect, leaf: L, turn: (d: number) => void) {
    super(r);
    this.leaf = leaf;
    this.turn = turn;
    this.scrollSpeed = 24;
  }
  /** Whether there is more that way. */
  canScroll(d: number) {
    const at = this.scrollY.readRaw();
    return this.scrollBounds.rh > 0 && (d < 0 ? at > 0 : at < 1);
  }
  /** Shift and the wheel over a stack; false when there is none to move on. */
  shift(mx: number, my: number, d: number) {
    const [x, y] = this.toLocal(mx, my);
    return this.children.some((c) => c.scroll(x, y, d));
  }
  draw(gfx: Gfx, mx: number, my: number) {
    super.draw(gfx, mx, my);
    scrollBar(gfx, this, ...this.bar);
  }
  touchDrag(mx: number, my: number, pinch = false): TouchView | null | undefined {
    if (!contains(this.transform, mx, my)) return undefined;
    return pinch ? STILL : this;
  }
  beginDrag(mx: number, my: number) {
    this.from = [mx, my];
    this.way = '';
    super.beginDrag(mx, my);
  }
  dragTo(mx: number, my: number) {
    const dx = mx - this.from[0], dy = my - this.from[1];
    if (!this.way && Math.hypot(dx, dy) >= SURE) {
      this.way = Math.abs(dx) > Math.abs(dy) ? 'turn' : 'scroll';
      if (this.way === 'turn') super.endDrag(0, 0);
    }
    if (this.way === 'turn' && Math.abs(dx) >= SWIPE) {
      this.way = 'turned';
      this.turn(dx < 0 ? 1 : -1);
    }
  }
  endDrag(vx: number, vy: number) {
    if (this.way !== 'turn' && this.way !== 'turned') super.endDrag(vx, vy);
  }
}

/** Milliseconds the wheel rests before it turns a page: after the end of a page that scrolls, and after a turn. */
const REST = 300, PACE = 150;

/** The wheel over the pages: it scrolls one that doesn't fit, then turns. */
export class PageWheel {
  private at = -1e9;
  private rest = 0;
  private turn: (d: number) => void;
  constructor(turn: (d: number) => void) {
    this.turn = turn;
  }
  scroll(views: LeafView<unknown>[], mx: number, my: number, d: number): true {
    const now = performance.now();
    const waited = now - this.at;
    const view = views.find((v) => contains(v.transform, mx, my));
    if (view?.shift(mx, my, d)) return true;
    if (view?.canScroll(d)) {
      this.at = now;
      this.rest = REST;
      view.scroll(mx, my, d);
    } else if (waited < this.rest) {
      // The rest of the movement that reached the end.
      if (this.rest === REST) this.at = now;
    } else {
      this.at = now;
      this.rest = PACE;
      this.turn(d);
    }
    return true;
  }
}
