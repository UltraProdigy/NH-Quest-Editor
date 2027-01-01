// The OpenComputers manual, with Computronics' pages: the game's window at any size, its tabs beside it, and a search.
// Links lead to other pages, items to NEI. Loaded when its tab is first opened (main.ts).

import { Screen } from '../gui/screen.ts';
import { contains, keys, mouseButtons, pointer, Rect, type Gfx, type TipLine, type Tooltip } from '../gui/core.ts';
import { PanelTextField } from '../gui/textfield.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { bookUrl } from '../gui/assets.ts';
import { invalidate } from '../gui/frame.ts';
import { itemLookup } from '../gui/widgets.ts';
import { drawMultilineTip } from '../nei/draw.ts';
import { itemsReady, loadItemKeys, neiKey } from '../itemKeys.ts';
import { isPhone, type MenuRow } from '../phoneMenu.ts';
import { art, drawFitted, drawKept } from '../book/art.ts';
import { drawAsNei } from '../book/draw.ts';
import { hitTip, itemKey, useHit } from '../book/items.ts';
import { LeafPanel, LeafView, leafWidth, text, type Block, type Hit } from '../book/leaf.ts';
import { DARK, type Ink } from '../book/ink.ts';
import { drawWhat, hitOf, whatOf, type What } from '../book/stacks.ts';
import { creditsRow, offerCredits } from '../book/credits.ts';
import { addMessage, drawTip, Paint, Press, trim } from '../book/parts.ts';
import { creditsOf } from './credits.ts';
import { fileUrl, loadManual, manual } from './data.ts';
import { argsOf, HOME, pageAt, pageOf, searchBook, tabOf, type Book, type Found, type Tab } from './model.ts';
import { codesOf, layPage, scaleOf, type Laid, type Piece } from './page.ts';

const NAME = 'OpenComputers';
/** The game's colours. */
const INK: Ink = { ...DARK, text: 0xffdddddd };
const CODE = 0xffbfccff, LINK = 0xff66ff66, LIT = 0xffaaffaa, DEAD = 0xffff6666;
const PAGE_ZOOM = 1.5, LIST_ZOOM = 1.5;
const TAB = { w: 23, h: 26 };

interface Box { x: number; y: number; w: number; h: number }
const rect = ({ x, y, w, h }: Box) => new Rect(x, y, w, h);
const tops = new Map<string, number>();

/** Where the window and its tabs go: beside it as in the game, or over it on phones. */
export function layoutOf(W: number, H: number, phone: boolean): { window: Box; tabs: Box } {
  if (phone) return { window: { x: 2, y: 28, w: W - 4, h: H - 30 }, tabs: { x: 2, y: 2, w: W - 4, h: 27 } };
  const w = Math.min(420, W - TAB.w - 8), x = Math.floor((W - w + TAB.w) / 2), y = 4;
  return { window: { x, y, w, h: H - 8 }, tabs: { x: x - TAB.w, y: y + 7, w: TAB.w, h: H - 20 } };
}

/** The window's frame, stretched; the middle of its picture has one colour. */
function drawWindow(gfx: Gfx, book: Book | null, box: Box) {
  const img = art(fileUrl(book?.gui['opencomputers:textures/gui/manual.png'])), { x, y, w, h } = box;
  if (!img) {
    gfx.fill(x, y, w, h, 0xffc6c6c6);
    gfx.fill(x + 6, y + 6, w - 22, h - 12, 0xff111111);
    return;
  }
  drawKept(gfx, 'oc manual', box, (pen) => {
    const L = 8, R = 18, E = 8, W = 256, HH = 192;
    const cols = [[0, L, 0, L], [L, W - L - R, L, w - L - R], [W - R, R, w - R, R]], rows = [[0, E, 0, E], [E, HH - 2 * E, E, h - 2 * E], [HH - E, E, h - E, E]];
    for (const [sx, sw, dx, dw] of cols) for (const [sy, sh, dy, dh] of rows) pen.image(img, sx, sy, sw, sh, dx, dy, dw, dh);
  });
}

export class OpenComputersScreen extends Screen {
  useMargins = false;
  private args: string[];
  private book: Book | null = null;
  private failed = false;
  private page = HOME;
  private field = new PanelTextField(new Rect(0, 0, 0, 0));
  private found: Found[] = [];
  private view: LeafView<string> | null = null;
  private built = false;
  /** The item under the mouse, for NEI's keys. */
  private item: string | null = null;
  private held: string | null = null;
  private nei = false;

  constructor(parent: Screen | null, args: readonly string[] = []) {
    super(parent);
    this.args = [...args];
    this.field.watermark = 'Search the manual...';
    this.field.onChange = () => {
      tops.delete('?');
      this.host.refresh();
    };
    this.field.onEnter = () => {
      if (this.found.length) this.open(this.found[0].page);
    };
    if (manual) this.arrive(manual);
    else void this.load();
  }

  private async load() {
    try {
      this.arrive(await loadManual());
    } catch (e) {
      console.warn(`${NAME}:`, e);
      this.failed = true;
    }
    if (this.host?.screen === this) {
      this.host.refresh();
      this.host.notify(this);
    }
  }
  private arrive(book: Book) {
    this.book = book;
    this.page = pageAt(book, this.args);
    void loadItemKeys().then(invalidate);
  }

  route() {
    return ['#/opencomputers', ...(this.book ? argsOf(this.page) : this.args).map(encodeURIComponent)].join('/');
  }
  /** What is found stays above the keyboard. */
  fitsKeyboard() {
    return isPhone();
  }
  title() {
    return this.book && this.page !== HOME ? `${this.book.pages[this.page].title} · ${NAME}` : NAME;
  }
  get isHome() {
    return this.page === HOME;
  }
  shows(page: string) {
    return this.page === page;
  }

  private get searching() {
    return this.field.text.trim() !== '';
  }
  private open(page: string) {
    this.field.unfocus();
    if (page !== this.page) return this.host.show(new OpenComputersScreen(this, argsOf(page)));
    if (!this.searching) return;
    this.field.setText('');
    this.host.refresh();
  }

  menuRows(): MenuRow[] {
    const { book } = this;
    if (!book) return [];
    const here = tabOf(book, this.page);
    return [
      ...book.tabs.map((tab): MenuRow => ({ name: tab.name, here: tab === here, pick: () => this.open(tab.page), icon: (gfx, x, y) => this.drawTabIcon(gfx, book, tab, x - 1, y - 1, 14) })),
      creditsRow(this, this.credits),
    ];
  }
  private credits = () => creditsOf(this.book, new URL(bookUrl('opencomputers/NOTICE.txt'), location.href).href);

  // ---------------------------------------------------------------- building

  build() {
    const phone = isPhone(), { window: at, tabs } = layoutOf(this.width, this.height, phone), { book } = this;
    this.built = itemsReady;
    this.view = null;
    offerCredits(this, this.credits);
    if (book) this.buildTabs(book, tabs, phone);
    this.root.add(new Paint(rect(at), (gfx) => drawWindow(gfx, book, at)));
    const inner = { x: at.x + 8, y: at.y + 8, w: at.w - 26, h: at.h - 16 };
    if (!book) {
      return addMessage(this.root, rect(inner), this.failed ? 'The manual could not load.' : 'Loading...', this.failed ? () => {
        this.failed = false;
        this.host.refresh();
        void this.load();
      } : undefined, INK);
    }
    const fh = phone ? 30 : 14;
    this.field.transform = new Rect(inner.x, inner.y, inner.w, fh);
    if (phone) this.field.forTouch(1.5);
    this.root.add(this.field);
    this.found = this.searching ? searchBook(book, this.field.text) : [];
    // The view reaches over the window's groove, where its bar goes.
    const id = this.searching ? '?' : this.page, y = inner.y + fh + 4;
    const view = (this.view = this.root.add(new LeafView<string>(new Rect(inner.x, y, at.w - 14, at.y + at.h - 8 - y), id, () => {})));
    const zoom = phone ? (this.searching ? LIST_ZOOM : PAGE_ZOOM) : 1;
    view.setZoom(zoom);
    view.bar = [0, 0xff555555];
    const width = leafWidth(view, 0) - Math.ceil(14 / zoom);
    const blocks = !this.searching ? layPage(book.pages[this.page].text, width, stringWidth).map((l) => this.line(book, l))
      : this.found.length ? this.found.slice(0, 200).map((f) => this.row(f, width)) : [text('Nothing found.', { width, accent: 0, ink: INK }, INK.dim)];
    view.add(new LeafPanel(blocks, view, (hit, b) => this.use(hit, b), (hit) => this.hover(hit), { pad: 0, foot: 4 }));
    view.setScrollY(tops.get(id) ?? 0);
    const draw = view.draw.bind(view);
    view.draw = (gfx, mx, my) => {
      draw(gfx, mx, my);
      tops.set(id, view.getScrollY());
    };
  }

  private drawTabIcon(gfx: Gfx, book: Book, tab: Tab, x: number, y: number, size: number) {
    const img = tab.art ? art(fileUrl(book.gui[tab.art])) : null;
    if (img) drawFitted(gfx, img, [0, 0, img.naturalWidth, img.naturalWidth], x, y, size, size);
    else if (tab.item) drawAsNei(gfx, neiKey(tab.item), x, y, size);
  }
  private buildTabs(book: Book, at: Box, phone: boolean) {
    const here = this.searching ? undefined : tabOf(book, this.page), w = phone ? Math.min(44, Math.floor(at.w / book.tabs.length)) : TAB.w;
    book.tabs.forEach((tab, i) => {
      const r = phone ? new Rect(at.x + i * (w - 1), at.y, w, at.h) : new Rect(at.x, at.y + i * (TAB.h - 1), w, TAB.h);
      this.root.add(new Press(r, (gfx, mx, my) => {
        const lit = tab === here || contains(r, mx, my), img = phone ? null : art(fileUrl(book.gui['opencomputers:textures/gui/manual_tab.png']));
        if (img) gfx.image(img, 0, lit ? TAB.h : 0, TAB.w, TAB.h, r.rx, r.ry, TAB.w, TAB.h);
        else {
          gfx.fill(r.rx, r.ry, w, at.h, 0xff000000);
          gfx.fill(r.rx + 1, r.ry + 1, w - 2, at.h - 1, 0xffffffff);
          gfx.fill(r.rx + 2, r.ry + 2, w - 3, at.h - 2, lit ? 0xffd4d4d4 : 0xffa6a6a6);
        }
        if (phone) this.drawTabIcon(gfx, book, tab, r.rx + Math.floor((w - 16) / 2), r.ry + 5, 16);
        else this.drawTabIcon(gfx, book, tab, r.rx + 5, r.ry + 5, 16);
      }, () => this.open(tab.page), tab.name));
    });
  }

  /** A line of the page. */
  private line(book: Book, { h, pieces }: Laid): Block {
    const items = new Map(pieces.flatMap((p): [Piece, What][] => {
      if (p.t !== 'image' || p.of.startsWith('picture:')) return [];
      const what = p.of.startsWith('item:') ? whatOf(p.of.slice('item:'.length), {}) : null;
      return what ? [[p, { ...what, tip: [...(p.title ? [`§7${p.title}`] : []), ...(what.tip ?? [])] }]] : [];
    }));
    const at = (mx: number, my: number): Piece | undefined => pieces.find((p) => mx >= p.x && mx < p.x + p.w && my >= p.y && my < p.y + p.h);
    return {
      h,
      draw: (gfx, mx, my) => {
        const over = at(mx, my);
        for (const p of pieces) {
          if (p.t === 'text') {
            const { look } = p, k = scaleOf(look), { link } = look;
            const color = link ? (link === '!' ? DEAD : p === over ? LIT : LINK) : look.code ? CODE : INK.text;
            gfx.push();
            gfx.translate(p.x, p.y);
            gfx.scale(k);
            drawString(gfx, codesOf(look) + p.s, 0, 0, color);
            gfx.pop();
            continue;
          }
          const what = items.get(p), img = p.of.startsWith('picture:') ? art(fileUrl(p.of.split(':')[1])) : null;
          if (img) drawFitted(gfx, img, [0, 0, img.naturalWidth, img.naturalHeight], p.x, p.y, p.w, p.h);
          else if (what) {
            const { base } = gfx;
            gfx.push();
            gfx.translate(p.x, p.y);
            gfx.scale(p.w / 16);
            gfx.base = gfx.s;
            drawWhat(gfx, what, 0, 0, p === over, true, INK);
            gfx.base = base;
            gfx.pop();
          } else if (p.of === 'missing:') {
            gfx.fill(p.x, p.y, p.w, p.h, 0xff2a2a2a);
            drawString(gfx, '?', p.x + p.w / 2 - 3, p.y + p.h / 2 - 4, DEAD);
          }
        }
      },
      at: (mx, my) => {
        const p = at(mx, my);
        if (!p) return null;
        if (p.t === 'image') {
          const what = items.get(p);
          return what ? hitOf(what) : p.title ? { tip: [p.title] } : null;
        }
        const { link } = p.look;
        if (!link) return null;
        if (link === '!') return { tip: ['§cThis link leads nowhere in the game either'] };
        if (!link.startsWith('/')) return { tip: [link], press: () => window.open(link, '_blank', 'noopener') };
        const page = link.slice(1), to = book.pages[page];
        return to ? { tip: [to.title], press: () => this.open(page) } : null;
      },
    };
  }

  /** What a search found: the page's name, and the words it was found by. */
  private row(f: Found, width: number): Block {
    const h = f.why ? 24 : 14, on = (mx: number, my: number) => mx >= 0 && mx < width && my >= 0 && my < h;
    return {
      h,
      draw: (gfx, mx, my) => {
        const over = on(mx, my);
        if (over) gfx.fill(0, 0, width, h - 1, 0x30ffffff);
        drawString(gfx, trim(f.title, width - 4), 2, 2, over ? LIT : LINK);
        if (f.why) drawString(gfx, trim(f.why, width - 4), 2, 12, INK.dim);
      },
      at: (mx, my) => (on(mx, my) ? { press: () => this.open(f.page) } : null),
    };
  }

  // ---------------------------------------------------------------- drawing and input

  draw(gfx: Gfx, mx: number, my: number) {
    super.draw(gfx, mx, my);
    if (this.book && this.built !== itemsReady && !mouseButtons[0]) this.host.refresh();
  }
  tooltip(mx: number, my: number): Tooltip {
    this.item = null;
    this.nei = false;
    return super.tooltip(mx, my);
  }
  private leadOf(item: string) {
    const to = this.book && pageOf(this.book, item);
    return to && to !== this.page ? to : null;
  }
  private hover(hit: Hit): Tooltip {
    const { tip, nei, item } = hitTip(hit, (key) => (this.leadOf(key) ? [pointer.touch ? '§8Tap it now: its page' : '§8Shift+click: its page'] : []));
    this.nei = nei;
    this.item = item;
    return tip;
  }
  /** A click on an item goes to NEI; with Shift (or a second tap) to its page. */
  private use(hit: Hit, b: number): boolean {
    const to = hit.item && b === 0 && (keys.shift || (pointer.touch && this.held === hit.item)) ? this.leadOf(hit.item) : null;
    if (!to) return useHit(hit, b);
    this.open(to);
    return true;
  }
  mouseUp(mx: number, my: number, b: number) {
    const used = super.mouseUp(mx, my, b);
    this.held = null;
    return used;
  }
  drawTooltip(gfx: Gfx, lines: (string | TipLine)[], mx: number, my: number) {
    if (pointer.touch) this.held = this.item;
    if (this.nei) drawMultilineTip(gfx, lines, mx + 12, my - 12, this.width, this.height);
    else drawTip(gfx, lines, mx, my, this.width, this.height);
  }
  key(e: KeyboardEvent) {
    if (this.popup || e.ctrlKey || e.metaKey || e.altKey) return super.key(e);
    const k = e.key.toLowerCase();
    if (this.item && itemKey(this.item, e)) return true;
    if (this.item && k === 'g') {
      itemLookup.guide(this.item);
      return true;
    }
    if (k === 'escape' && this.searching) {
      this.field.setText('');
      this.host.refresh();
      return true;
    }
    const v = this.view;
    if (v && !this.field.focused && ['arrowup', 'arrowdown', 'pageup', 'pagedown', 'home', 'end'].includes(k)) {
      const step = k.startsWith('page') ? 160 : 30, now = v.getScrollY(), most = v.scrollBounds.rh;
      v.setScrollY(k === 'home' ? 0 : k === 'end' ? most : Math.max(0, Math.min(most, now + (k.endsWith('up') ? -step : step))));
      invalidate();
      return true;
    }
    return super.key(e);
  }
}

/** Opens the page about an item over another tab's screen, which Back returns to; nothing happens without one. */
export async function openItem(from: Screen, item: string) {
  const to = pageOf(await loadManual(), item);
  if (to && from.host.screen === from && !(from instanceof OpenComputersScreen && from.shows(to))) from.host.show(new OpenComputersScreen(from, argsOf(to)));
}

/** The screen for an address: over the first page when that is open already, else over `under`. */
export function openComputersAt(from: Screen | null, under: () => Screen, args: readonly string[]): Screen {
  if (manual && pageAt(manual, args) !== HOME && from instanceof OpenComputersScreen && from.isHome) return new OpenComputersScreen(from, args);
  return new OpenComputersScreen(under(), args);
}
