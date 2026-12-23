// A side of the open book: blocks one under the other, which scroll when they don't fit.

import { BasePanel, Rect, SwipePager, contains, type Gfx, type Tooltip, type TouchView } from '../gui/core.ts';
import { CanvasScrolling } from '../gui/widgets.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { splitString } from '../gui/text.ts';
import { drawIcon, drawItem } from './art.ts';
import type { Book, Entry } from './model.ts';
import type { Body, Leaf } from './pages.ts';
import { trim } from './parts.ts';

/** What the mouse is over in a block. */
export interface Hit {
  tip?: Tooltip;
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

/** An item with its name beside it. */
export function itemRow(key: string, name: string, n: number, env: PageEnv): Block {
  const lines = splitString(name, env.width - 22, true);
  const h = Math.max(20, lines.length * 10 + 2);
  const top = Math.floor((h - 16) / 2);
  return {
    h,
    draw(gfx, mx, my) {
      if (mx >= 0 && mx < 16 && my >= top && my < top + 16) gfx.fill(-1, top - 1, 18, 18, 0x30ffffff);
      drawItem(gfx, key, 0, top, 16, n > 1 ? String(n) : '');
      lines.forEach((l, i) => drawString(gfx, l, 22, Math.floor((h - lines.length * 10) / 2) + 1 + i * 10, BRIGHT));
    },
    at: (mx, my) => (mx >= 0 && mx < env.width && my >= 0 && my < h ? { item: key } : null),
  };
}

export class LeafPanel extends BasePanel {
  private blocks: Block[];
  private view: LeafView;
  private use: (hit: Hit, b: number) => boolean;
  private hover: (hit: Hit) => Tooltip;
  private pressed: { x: number; y: number; b: number; top: number } | null = null;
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
    const uses = b === 1 && !!this.at(mx, my)?.item;
    this.pressed = b === 0 || uses ? { x: mx, y: my, b, top: this.view.window.ry } : null;
    // A left press can drag the page; a right click on nothing goes back.
    return uses;
  }
  mouseUp(mx: number, my: number, b: number) {
    const p = this.pressed;
    this.pressed = null;
    if (!p || b !== p.b || Math.abs(this.view.window.ry - p.top) > 3 || Math.hypot(mx - p.x, my - p.y) > 4) return false;
    const hit = this.at(mx, my);
    return !!hit && this.use(hit, b);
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
