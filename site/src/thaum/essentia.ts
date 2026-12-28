// Essentia sources: every aspect, what two make it, what it goes into, and the items that hold it. An open book over the map.

import { Screen } from '../gui/screen.ts';
import { contains, Rect, type Gfx, type TipLine, type Tooltip } from '../gui/core.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { invalidate } from '../gui/frame.ts';
import { drawMultilineTip } from '../nei/draw.ts';
import { aspectInfo, aspectKeyOf } from '../nei/aspects.ts';
import { slotAmount } from '../nei/data.ts';
import { loadItemKeys } from '../itemKeys.ts';
import { loadAspects } from './neiRecipes.ts';
import { isPhone, type MenuRow } from '../phoneMenu.ts';
import { offerCredits, creditsRow } from '../book/credits.ts';
import { hitTip, itemKey, useHit } from '../book/items.ts';
import { gap, heading, LeafPanel, LeafView, leafWidth, PageWheel, text, type Block, type Hit } from '../book/leaf.ts';
import { Paint, Press } from '../book/parts.ts';
import { drawWhat, hitOf, type What } from '../book/stacks.ts';
import { BAR, drawAspect, drawBook, drawClasp, drawHideTip, drawPlate, drawTurn, INK } from './art.ts';
import { bookLayout } from './layout.ts';
import type { Aspect, Book } from './model.ts';
import type { ThaumScreen } from './screen.ts';

const PHONE_ZOOM = 1.6;
const CELL = 20, SOURCE = 20, SOURCE_H = 28;
/** The accent of the pages: Thaumcraft's purple. */
const ACCENT = 0xff6a3d8f;

/** What an aspect's page lists: its items once NEI has said, null meanwhile; [] when NEI has none. */
type Sources = { item: number; n: number }[] | null;
const sources = new Map<string, Sources | 'failed'>();

async function loadSources(tag: string, done: () => void) {
  if (sources.has(tag)) return;
  sources.set(tag, null);
  try {
    const key = await aspectKeyOf(tag);
    sources.set(tag, key ? (await aspectInfo(key)).sources : []);
    await loadItemKeys();
  } catch (e) {
    console.warn('Essentia sources:', e);
    sources.set(tag, 'failed');
  }
  done();
}

const partsOf = (book: Book, a: Aspect) => (a.parts ?? []).flatMap((t) => (book.aspects.has(t) ? [book.aspects.get(t)!] : []));
export const aspectTip = (book: Book, a: Aspect) => [`§f${a.name}`, a.parts?.length ? `§7${partsOf(book, a).map((p) => p.name).join(' + ')}` : '§7Primal aspect'];

/** Aspects with their names, as many to a row as fit; a click picks one. */
function chips(book: Book, list: Aspect[], width: number, pick: (a: Aspect) => void, join = ''): Block[] {
  const w = (a: Aspect) => stringWidth(a.name) + 14;
  const rows: Aspect[][] = [[]];
  let x = 0;
  for (const a of list) {
    const need = w(a) + (join ? stringWidth(join) + 8 : 10);
    if (x && x + w(a) > width) {
      rows.push([]);
      x = 0;
    }
    rows[rows.length - 1].push(a);
    x += need;
  }
  return rows.filter((r) => r.length).map((row) => {
    const at: [Aspect, number][] = [];
    let cx = 0;
    for (const a of row) {
      at.push([a, cx]);
      cx += w(a) + (join ? stringWidth(join) + 8 : 10);
    }
    const under = (mx: number, my: number) => (my >= 0 && my < 14 ? at.find(([a, ax]) => mx >= ax - 1 && mx < ax + w(a) + 1) : undefined);
    return {
      h: 14,
      draw(gfx, mx, my) {
        const lit = under(mx, my)?.[0];
        at.forEach(([a, ax], i) => {
          if (a === lit) gfx.fill(ax - 1, 0, w(a) + 2, 13, INK.over!);
          drawAspect(gfx, a, ax, 2, 10);
          drawString(gfx, a.name, ax + 13, 3, a === lit ? INK.lit : INK.link);
          if (join && i < at.length - 1) drawString(gfx, join, ax + w(a) + 3, 3, INK.dim);
        });
      },
      at(mx, my) {
        const a = under(mx, my)?.[0];
        return a ? { tip: aspectTip(book, a), press: () => pick(a) } : null;
      },
    };
  });
}

/** Every aspect as a grid of its signs. */
function grid(book: Book, width: number, picked: string | null, pick: (a: Aspect) => void): Block[] {
  const all = [...book.aspects.values()], cols = Math.max(1, Math.floor(width / CELL)), left = Math.floor((width - cols * CELL) / 2);
  const rows: Block[] = [];
  for (let i = 0; i < all.length; i += cols) {
    const some = all.slice(i, i + cols);
    const under = (mx: number, my: number) => (my >= 0 && my < CELL && mx >= left ? some[Math.floor((mx - left) / CELL)] : undefined);
    rows.push({
      h: CELL,
      draw(gfx, mx, my) {
        const lit = under(mx, my);
        some.forEach((a, j) => {
          const x = left + j * CELL;
          if (a.tag === picked) gfx.fill(x, 0, CELL, CELL, INK.over!);
          if (a === lit || a.tag === picked) {
            gfx.fill(x, 0, CELL, 1, INK.dim);
            gfx.fill(x, CELL - 1, CELL, 1, INK.dim);
            gfx.fill(x, 0, 1, CELL, INK.dim);
            gfx.fill(x + CELL - 1, 0, 1, CELL, INK.dim);
          }
          drawAspect(gfx, a, x + 2, 2, CELL - 4);
        });
      },
      at(mx, my) {
        const a = under(mx, my);
        return a ? { tip: aspectTip(book, a), press: () => pick(a) } : null;
      },
    });
  }
  return rows;
}

/** The items holding an aspect, in rows of slots with the amount each gives under it; only the rows on the screen are drawn. */
function slots(list: { item: number; n: number }[], width: number): Block[] {
  const cols = Math.max(1, Math.floor(width / SOURCE)), left = Math.floor((width - cols * SOURCE) / 2);
  const rows: Block[] = [];
  for (let i = 0; i < list.length; i += cols) {
    const some: What[] = list.slice(i, i + cols).map(({ item, n }) => ({ slot: { i: item, n } }));
    const under = (mx: number, my: number) => {
      const off = (mx - left) % SOURCE;
      return my >= 1 && my < 17 && mx >= left && off >= 2 && off < 18 ? some[Math.floor((mx - left) / SOURCE)] : undefined;
    };
    rows.push({
      h: SOURCE_H,
      draw(gfx, mx, my) {
        const top = gfx.dy(0);
        if (top > gfx.g.canvas.height || top + SOURCE_H * gfx.s < 0) return;
        const lit = under(mx, my);
        some.forEach((w, j) => {
          const x = left + j * SOURCE, n = `×${slotAmount(w.slot)}`;
          drawWhat(gfx, w, x + 2, 1, w === lit, false, INK);
          drawString(gfx, n, x + Math.floor((SOURCE - stringWidth(n)) / 2) + 1, 18, INK.dim);
        });
      },
      at(mx, my) {
        const w = under(mx, my);
        return w ? hitOf(w) : null;
      },
    });
  }
  return rows;
}

type Side = 'all' | 'one';

export class EssentiaScreen extends Screen {
  useMargins = false;
  private map: ThaumScreen;
  private book: Book;
  private tag: string;
  /** On a phone, which side shows: the grid, or the aspect picked. */
  private side: Side;
  private views: LeafView<Side>[] = [];
  private wheel = new PageWheel((d) => this.turn(d));
  private item: string | null = null;
  private nei = false;
  private laid = false;

  constructor(parent: Screen, map: ThaumScreen, book: Book, tag: string | null = null) {
    super(parent);
    this.map = map;
    this.book = book;
    const known = !!tag && book.aspects.has(tag);
    this.tag = known ? tag : ([...book.aspects.keys()][0] ?? '');
    this.side = known ? 'one' : 'all';
    this.load(this.tag);
    void Promise.all([loadItemKeys(), loadAspects(book)]).then(invalidate);
  }

  route() {
    return ['#/thaumonomicon', 'essentia', encodeURIComponent(this.tag)].join('/');
  }
  title() {
    return `${this.book.aspects.get(this.tag)?.name ?? ''} · Essentia Sources`;
  }

  private load(tag: string) {
    void loadSources(tag, () => {
      if (this.host?.screen === this && this.tag === tag) this.host.refresh();
    });
  }

  private pick(a: Aspect) {
    this.tag = a.tag;
    this.side = 'one';
    this.views = this.views.filter((v) => v.leaf === 'all');
    this.load(a.tag);
    this.host.refresh();
    this.host.notify(this);
  }
  private turn(d: number) {
    const to: Side = d > 0 ? 'one' : 'all';
    if (to === this.side) return;
    this.side = to;
    this.host.refresh();
  }
  private close() {
    this.host.back();
  }

  menuRows(): MenuRow[] {
    return [...this.map.tabRows().map((r) => ({
      ...r, pick: () => {
        this.close();
        r.pick();
      },
    })), creditsRow(this, this.credits)];
  }
  private credits = () => this.map.credits();

  // ---------------------------------------------------------------- the pages

  private allPage(width: number): Block[] {
    return [heading('Aspects', { width, accent: ACCENT, ink: INK }), gap(3), ...grid(this.book, width, this.tag, (a) => this.pick(a)), gap(4)];
  }

  private onePage(width: number): Block[] {
    const room = { width, accent: ACCENT, ink: INK };
    const a = this.book.aspects.get(this.tag);
    if (!a) return [];
    const parts = partsOf(this.book, a);
    const into = [...this.book.aspects.values()].filter((b) => b.parts?.includes(a.tag));
    const pick = (b: Aspect) => this.pick(b);
    const list = sources.get(a.tag);
    const out: Block[] = [{
      h: 30,
      draw: (gfx) => {
        drawAspect(gfx, a, 0, 2, 24);
        drawString(gfx, a.name, 32, parts.length ? 11 : 5, INK.text);
        if (!parts.length) drawString(gfx, 'Primal aspect', 32, 17, INK.dim);
      },
    }, gap(4)];
    if (parts.length) out.push(heading('Made from', room), gap(2), ...chips(this.book, parts, width, pick, '+'), gap(6));
    if (into.length) out.push(heading('Goes into', room), gap(2), ...chips(this.book, into, width, pick), gap(6));
    out.push(heading(Array.isArray(list) && list.length ? `Found in ${list.length} items` : 'Found in', room), gap(3));
    if (list === 'failed') out.push(text('The items could not load.', room, INK.dim));
    else if (!Array.isArray(list)) out.push(text('Loading...', room, INK.dim));
    else if (!list.length) out.push(text('No items hold it.', room, INK.dim));
    else out.push(...slots(list, width));
    return [...out, gap(4)];
  }

  // ---------------------------------------------------------------- building

  build() {
    const W = this.width, H = this.height, phone = isPhone();
    this.map.host = this.host;
    if (!this.laid || this.map.width !== W || this.map.height !== H) this.map.layout(W, H);
    this.laid = true;
    const zoom = phone ? PHONE_ZOOM : 1, pad = phone ? 3 : 5;
    const at = bookLayout(W, H, { phone, alone: false, zoom });
    const rect = (b: { x: number; y: number; w: number; h: number }) => new Rect(b.x, b.y, b.w, b.h);
    this.root.add(new Paint(rect(at.frame), (gfx) => drawBook(gfx, at)));
    const tops = new Map(this.views.map((v) => [v.leaf, v.getScrollY()]));
    const shown: Side[] = at.split > 0 ? ['all', 'one'] : [this.side];
    this.views = [];
    at.pages.forEach((page, i) => {
      const side = shown[i];
      const view = this.root.add(new LeafView(rect(page), side, (d) => this.turn(d)));
      view.setZoom(zoom);
      view.bar = BAR;
      const width = leafWidth(view, pad);
      view.add(new LeafPanel(side === 'all' ? this.allPage(width) : this.onePage(width), view, useHit, (hit) => this.hover(hit), { pad }));
      view.setScrollY(tops.get(side) ?? 0);
      this.views.push(view);
    });
    const { plate, clasp } = at, shut = rect(clasp), name = 'Essentia Sources';
    const a = this.book.aspects.get(this.tag);
    this.root.add(new Paint(rect(plate), (gfx) => drawPlate(gfx, name, plate.x, plate.y, plate.w, plate.h, (x, y) => a && drawAspect(gfx, a, x, y, 12))));
    this.root.add(new Press(shut, (gfx, mx, my) => drawClasp(gfx, shut.rx, shut.ry, clasp.w, contains(shut, mx, my)), () => this.close(), 'Back to the map'));
    if (at.split === 0) {
      const d = this.side === 'all' ? 1 : -1;
      const r = rect(d < 0 ? at.back : at.on);
      this.root.add(new Press(r, (gfx, mx, my) => drawTurn(gfx, r.rx, r.ry, r.rw, r.rh, d > 0, contains(r, mx, my), true), () => this.turn(d)));
    }
    offerCredits(this, this.credits);
  }

  // ---------------------------------------------------------------- drawing and input

  draw(gfx: Gfx, mx: number, my: number) {
    this.map.draw(gfx, -1, -1);
    gfx.fill(0, 0, this.width, this.height, 0xb00c0806);
    super.draw(gfx, mx, my);
  }

  tooltip(mx: number, my: number): Tooltip {
    this.item = null;
    this.nei = false;
    return super.tooltip(mx, my);
  }
  private hover(hit: Hit): Tooltip {
    const a = this.book.aspects.get(this.tag);
    const { tip, nei, item } = hitTip(hit, () => (hit.stack && a ? [`§7Gives ${slotAmount(hit.stack.ps.slot)} ${a.name}`] : []));
    this.nei = nei;
    this.item = item;
    return tip;
  }
  drawTooltip(gfx: Gfx, lines: (string | TipLine)[], mx: number, my: number) {
    if (this.nei) drawMultilineTip(gfx, lines, mx + 12, my - 12, this.width, this.height);
    else drawHideTip(gfx, lines, mx, my, this.width, this.height);
  }

  scroll(mx: number, my: number, d: number) {
    return this.popup ? super.scroll(mx, my, d) : this.wheel.scroll(this.views, mx, my, d);
  }

  key(e: KeyboardEvent) {
    if (this.popup || e.ctrlKey || e.metaKey || e.altKey) return super.key(e);
    const k = e.key.toLowerCase();
    if (this.item && itemKey(this.item, e)) return true;
    if (k === 'escape') this.close();
    else if (k === 'arrowleft' || k === 'pageup') this.turn(-1);
    else if (k === 'arrowright' || k === 'pagedown') this.turn(1);
    else if (k === 'arrowup' || k === 'arrowdown') {
      for (const v of this.views) v.setScrollY(Math.max(0, Math.min(v.scrollBounds.rh, v.getScrollY() + (k === 'arrowup' ? -24 : 24))));
      invalidate();
    } else return super.key(e);
    return true;
  }
}
