// A side of the open book: blocks one under the other, which scroll when they don't fit.

import { BasePanel, Rect, SwipePager, contains, keys, type Gfx, type Tooltip, type TouchView } from '../gui/core.ts';
import { invalidate } from '../gui/frame.ts';
import { CanvasScrolling } from '../gui/widgets.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { splitString } from '../gui/text.ts';
import { shiftSlot, slotItems } from '../nei/data.ts';
import type { PlacedSlot } from '../nei/handlers.ts';
import type { NeiHandler } from '../nei/model.ts';
import { drawIcon } from './art.ts';
import type { Book, Entry } from './model.ts';
import type { Body, Leaf, Page } from './pages.ts';
import { aspectCell, aspectLine, trim } from './parts.ts';
import { aspectOf, aspectsOf } from './tip.ts';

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
}

/** Which of a page's recipes shows: `at` is where they start from while they go round, or the one they stand still at. */
export interface Turn {
  still: boolean;
  at: number;
}

/** What drawing a page may use. */
export interface PageEnv {
  book: Book;
  entry: Entry;
  /** Null until the pages have loaded. */
  body: Body | null;
  failed: boolean;
  /** The room between the margins. */
  width: number;
  accent: number;
  open: (e: Entry) => void;
  retry: () => void;
  /** The box over an entry. */
  tip: (e: Entry) => Tooltip;
  /** Lists shown whole. */
  whole: Set<string>;
  turns: Map<Page, Turn>;
  refresh: () => void;
}

export const DIM = 0xffa7acb8, BRIGHT = 0xffe6e6ea, LINK = 0xff8fc7ff;
const PAD = 9;
const innerWidth = (view: CanvasScrolling) => Math.floor(view.transform.w() / view.zoom.read());
export const leafWidth = (view: CanvasScrolling) => innerWidth(view) - PAD * 2;

export const gap = (h: number): Block => ({ h, draw() {} });

export function text(s: string, env: PageEnv, color = BRIGHT, centred = false): Block {
  const lines = splitString(s, env.width, true);
  return {
    h: lines.length * 10,
    draw(gfx) {
      lines.forEach((l, i) => drawString(gfx, l, centred ? Math.floor((env.width - stringWidth(l)) / 2) : 0, i * 10, color));
    },
  };
}

export function heading(s: string, env: PageEnv): Block {
  const name = trim(s, env.width);
  return {
    h: 14,
    draw(gfx) {
      drawString(gfx, name, 0, 1, env.accent);
      gfx.fill(0, 11, env.width, 1, 0x40a7acb8);
    },
  };
}

/** Words to press. */
export function button(s: string, env: PageEnv, press: () => void): Block {
  const w = Math.min(env.width, stringWidth(s));
  const on = (mx: number, my: number) => mx >= 0 && mx < w && my >= 0 && my < 12;
  return {
    h: 12,
    draw(gfx, mx, my) {
      drawString(gfx, trim(s, env.width), 0, 2, LINK);
      if (on(mx, my)) gfx.fill(0, 11, w, 1, LINK);
    },
    at: (mx, my) => (on(mx, my) ? { press } : null),
  };
}

/** An entry to go to, after `before`; one without pages only has its box. */
export function link(e: Entry, env: PageEnv, before = ''): Block {
  const x = before ? stringWidth(before) + 4 : 0;
  // The tab's name is cut only when the entry's own needs the room.
  const spare = env.width - x - 23 - stringWidth(e.plain);
  const tab = e.tab === env.entry.tab ? '' : trim(env.book.tabs[e.tab].name, Math.max(spare, (env.width - x) * 0.4));
  const tx = env.width - (tab ? stringWidth(tab) : 0);
  const name = trim(e.plain, tx - x - 17 - (tab ? 6 : 0));
  const on = (mx: number, my: number) => mx >= x && mx < env.width && my >= 0 && my < 14;
  return {
    h: 14,
    draw(gfx, mx, my) {
      if (e.pages && on(mx, my)) gfx.fill(x - 2, 0, env.width - x + 4, 14, 0x24ffffff);
      if (before) drawString(gfx, before, 0, 3, DIM);
      drawIcon(gfx, env.book, e, x, 1, 12);
      drawString(gfx, name, x + 16, 3, e.pages ? LINK : BRIGHT);
      if (tab) drawString(gfx, tab, tx, 3, 0xff7d8494);
    },
    at: (mx, my) => (on(mx, my) ? { tip: env.tip(e), press: e.pages ? () => env.open(e) : undefined } : null),
  };
}

/** Aspects with their names and amounts, under a heading. */
export function aspectRows(of: { aspects?: Record<string, number> }, env: PageEnv): Block[] {
  const list = aspectsOf(env.book, of);
  if (!list.length) return [];
  const cell = aspectCell(list);
  const cols = Math.min(3, Math.max(1, Math.floor(env.width / cell)));
  const rows: Block[] = [heading('Aspects', env)];
  for (let i = 0; i < list.length; i += cols) {
    const some = list.slice(i, i + cols), line = aspectLine(env.book, some, cell);
    rows.push({
      h: 11, draw: (gfx) => line.draw(gfx, 0, 1),
      at(mx) {
        const a = some[Math.floor(mx / cell)]?.[0];
        return a ? { tip: [`§f${a.name}`, a.parts?.length ? `§7${a.parts.map((t) => aspectOf(env.book, t).name).join(' + ')}` : '§7Primal aspect'] } : null;
      },
    });
  }
  return [...rows, gap(6)];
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

export class LeafPanel extends BasePanel {
  private blocks: Block[];
  private view: LeafView;
  private use: (hit: Hit, b: number) => boolean;
  private hover: (hit: Hit) => Tooltip;
  private pressed: { x: number; y: number; b: number; top: number; hit: Hit | null } | null = null;
  constructor(blocks: Block[], view: LeafView, use: (hit: Hit, b: number) => boolean, hover: (hit: Hit) => Tooltip) {
    super(new Rect(0, 0, innerWidth(view), blocks.reduce((n, b) => n + b.h, PAD * 2)));
    this.blocks = blocks;
    this.view = view;
    this.use = use;
    this.hover = hover;
  }
  private at(mx: number, my: number): Hit | null {
    let y = PAD;
    for (const b of this.blocks) {
      if (my >= y && my < y + b.h) return b.at?.(mx - PAD, my - y) ?? null;
      y += b.h;
    }
    return null;
  }
  draw(gfx: Gfx, mx: number, my: number) {
    const { ry, rh } = this.view.window;
    let y = PAD;
    for (const b of this.blocks) {
      if (y + b.h > ry - 8 && y < ry + rh + 8) {
        gfx.push();
        gfx.translate(PAD, y);
        b.draw(gfx, mx - PAD, my - y);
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

export class LeafView extends CanvasScrolling {
  private turn: (d: number) => void;
  private from: [number, number] = [0, 0];
  private way: '' | 'turn' | 'turned' | 'scroll' = '';
  readonly leaf: Leaf;
  constructor(r: Rect, leaf: Leaf, turn: (d: number) => void) {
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
    if (this.scrollBounds.rh <= 0) return;
    const h = this.transform.h() - 4;
    const size = Math.max(10, Math.round((h * this.window.rh) / (this.window.rh + this.scrollBounds.rh)));
    const x = this.transform.x() + this.transform.w() - 4;
    gfx.fill(x, this.transform.y() + 2, 2, h, 0x30ffffff);
    gfx.fill(x, this.transform.y() + 2 + Math.round((h - size) * this.scrollY.read()), 2, size, 0xb0e6e6ea);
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
