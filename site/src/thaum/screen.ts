// The Thaumonomicon: its research map, a tab at a time, in a frame as large as the window. Loaded when its
// tab is first opened (main.ts).

import { drawHoveringText, Screen } from '../gui/screen.ts';
import { BasePanel, CanvasEmpty, Rect, contains, pointer, type Gfx, type TipLine, type Tooltip } from '../gui/core.ts';
import { CanvasScrolling, FloatIO, PanelButton } from '../gui/widgets.ts';
import { PanelTextField } from '../gui/textfield.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { splitString } from '../gui/text.ts';
import { invalidate } from '../gui/frame.ts';
import { entityName } from '../screens/taskPanels.ts';
import { itemsReady, loadItemKeys, neiName } from '../itemKeys.ts';
import { isPhone, type MenuRow } from '../phoneMenu.ts';
import { loadThaum, thaum } from './data.ts';
import { argsOf, entryAt, placeOf, searchBook, type Aspect, type Book, type Entry, type Tab } from './model.ts';
import { areaOf, boxAt, CELL, cellAt, centreOf, startOf, TAB, tabSlots, type TabSlots } from './map.ts';
import { describe } from './tip.ts';
import { drawArrow, drawAspect, drawEntry, drawFrame, drawIcon, drawLink, drawPaper, drawTab, drawTabIcon } from './art.ts';

const TIP_W = 200;
const ROW = 14;
const LINE = 0xffc2c6d2, HIDDEN_LINE = 0xb0a7a0c8, TO_PARENT = 0xffffc845, TO_MANY = 0x60ffc845, TO_CHILD = 0xff7fd4ff;

/** The map as it was left: the tab, and each tab's middle and zoom. */
const left = { tab: 0, views: new Map<string, { x: number; y: number; zoom: number }>() };

function trim(s: string, w: number) {
  if (stringWidth(s) <= w) return s;
  while (s && stringWidth(s + '...') > w) s = s.slice(0, -1);
  return s + '...';
}

/** Two aspects side by side in the hover box. */
const aspectLine = (book: Book, list: [Aspect, number][], cell: number): TipLine => ({
  width: cell * list.length, height: 10,
  draw(gfx, x, y) {
    list.forEach(([a, n], i) => {
      drawAspect(gfx, book, a, x + i * cell, y, 8);
      drawString(gfx, `${a.name} §7${n}`, x + i * cell + 11, y, 0xffffffff, true);
    });
  },
});

const names = {
  item: (key: string) => (itemsReady ? neiName(key) : undefined) ?? key.replace(/@.*$/, ''),
  mob: entityName,
};

function tipOf(book: Book, e: Entry, here: number): (string | TipLine)[] {
  return describe(book, e, here, names).flatMap((p): (string | TipLine)[] => {
    if (typeof p === 'string') return splitString(p, TIP_W, true);
    const cell = Math.max(...p.aspects.map(([a, n]) => stringWidth(`${a.name} ${n}`))) + 18;
    const rows: TipLine[] = [];
    for (let i = 0; i < p.aspects.length; i += 2) rows.push(aspectLine(book, p.aspects.slice(i, i + 2), cell));
    return rows;
  });
}

class Paint extends BasePanel {
  private paint: (gfx: Gfx, mx: number, my: number) => void;
  constructor(r: Rect, paint: (gfx: Gfx, mx: number, my: number) => void) {
    super(r);
    this.paint = paint;
  }
  draw(gfx: Gfx, mx: number, my: number) {
    this.paint(gfx, mx, my);
  }
}

/** Something to press. */
class Press extends Paint {
  private press: () => void;
  private tip: string | null;
  constructor(r: Rect, paint: (gfx: Gfx, mx: number, my: number) => void, press: () => void, tip: string | null = null) {
    super(r, paint);
    this.press = press;
    this.tip = tip;
  }
  mouseDown(mx: number, my: number, b: number) {
    if (b !== 0 || !contains(this.transform, mx, my)) return false;
    this.press();
    return true;
  }
  scroll(mx: number, my: number) {
    return contains(this.transform, mx, my);
  }
  touchDrag(mx: number, my: number) {
    return contains(this.transform, mx, my) ? null : undefined;
  }
  tooltip(mx: number, my: number): Tooltip {
    return this.tip && contains(this.transform, mx, my) ? [this.tip] : null;
  }
}

/** The map's view: any entry can be brought to its middle. */
class MapView extends CanvasScrolling {
  private tab: Tab;
  private onDraw: () => void;
  zoom = new FloatIO(1, 0.3, 4, true, 1 / 100);
  /** Something drawn over the map, which has the mouse there. */
  cover: Rect | null = null;
  constructor(r: Rect, tab: Tab, onDraw: () => void) {
    super(r);
    this.tab = tab;
    this.onDraw = onDraw;
    this.setupAdvanceScroll(true, true, 0);
  }
  refreshScrollBounds() {
    const { x, y, w, h } = areaOf(this.tab);
    const z = this.zoom.read();
    const px = Math.max(0, this.transform.w() / 2 / z - CELL / 2), py = Math.max(0, this.transform.h() / 2 / z - CELL / 2);
    for (const c of this.children) Object.assign(c.transform, { rx: x - px, ry: y - py, rw: w + px * 2, rh: h + py * 2 });
    super.refreshScrollBounds();
  }
  /** What is in the middle, and the zoom. */
  place() {
    const z = this.zoom.read();
    return { x: this.getScrollX() + this.transform.w() / 2 / z, y: this.getScrollY() + this.transform.h() / 2 / z, zoom: z };
  }
  centre(x: number, y: number, z: number) {
    this.stopFling();
    this.setZoom(z);
    this.setScrollX(x - this.transform.w() / 2 / z);
    this.setScrollY(y - this.transform.h() / 2 / z);
  }
  draw(gfx: Gfx, mx: number, my: number) {
    if (this.cover && contains(this.cover, mx, my)) mx = my = -1e6;
    super.draw(gfx, mx, my);
  }
  tooltip(mx: number, my: number): Tooltip {
    return this.cover && contains(this.cover, mx, my) ? null : super.tooltip(mx, my);
  }
  protected drawChildren(gfx: Gfx, mx: number, my: number) {
    const z = this.zoom.read();
    const { rx, ry, rw, rh } = this.window;
    // The background goes at half the map's speed, and doesn't zoom.
    drawPaper(gfx, this.tab.key, rx, ry, rw + 1, rh + 1, (rx * z) / 2, (ry * z) / 2);
    super.drawChildren(gfx, mx, my);
    this.onDraw();
  }
}

class MapPanel extends BasePanel {
  private book: Book;
  private tab: Tab;
  private marked: () => Entry | null;
  private lit: () => Entry | null;
  private view: MapView;
  private open: (e: Entry | null) => void;
  private tip: (e: Entry) => Tooltip;
  private pressed: { x: number; y: number; vx: number; vy: number } | null = null;
  constructor(book: Book, tab: Tab, view: MapView, marked: () => Entry | null, lit: () => Entry | null, open: (e: Entry | null) => void, tip: (e: Entry) => Tooltip) {
    super(new Rect(0, 0, 0, 0));
    this.book = book;
    this.tab = tab;
    this.view = view;
    this.marked = marked;
    this.lit = lit;
    this.open = open;
    this.tip = tip;
  }
  private at(mx: number, my: number): Entry | null {
    return entryAt(this.tab, ...cellAt(mx, my));
  }
  draw(gfx: Gfx, mx: number, my: number) {
    const over = this.at(mx, my) ?? this.lit();
    const { rx, ry, rw, rh } = this.view.window;
    const [c0, r0] = cellAt(rx, ry), [c1, r1] = cellAt(rx + rw, ry + rh);
    const near = (a: number, b: number, lo: number, hi: number) => Math.max(a, b) >= lo - 1 && Math.min(a, b) <= hi + 1;
    const links = this.tab.lines.filter((l) => near(l.from.col, l.to.col, c0, c1) && near(l.from.row, l.to.row, r0, r1));
    const own = (l: (typeof links)[number]) => !!over && (l.from === over || l.to === over);
    for (const l of links) if (!l.quiet && !own(l)) drawLink(gfx, centreOf(l.from), centreOf(l.to), l.hidden, l.hidden ? HIDDEN_LINE : LINE);
    for (const l of links) if (own(l) && !(l.quiet && l.from === over)) drawLink(gfx, centreOf(l.from), centreOf(l.to), l.hidden, l.quiet ? TO_MANY : l.to === over ? TO_PARENT : TO_CHILD);
    for (const e of this.tab.entries) {
      if (near(e.col, e.col, c0, c1) && near(e.row, e.row, r0, r1)) drawEntry(gfx, this.book, e, ...centreOf(e), { over: e === over, marked: e === this.marked() });
    }
  }
  mouseDown(mx: number, my: number, b: number) {
    this.pressed = b === 0 ? { x: mx, y: my, vx: this.view.window.rx, vy: this.view.window.ry } : null;
    // The press can also drag the map.
    return false;
  }
  mouseUp(mx: number, my: number, b: number) {
    const p = this.pressed;
    this.pressed = null;
    if (!p || b !== 0 || Math.hypot(this.view.window.rx - p.vx, this.view.window.ry - p.vy) > 3 || Math.hypot(mx - p.x, my - p.y) > 4) return false;
    const e = this.at(mx, my);
    this.open(e);
    return !!e;
  }
  tooltip(mx: number, my: number): Tooltip {
    const e = this.at(mx, my);
    return e && this.tip(e);
  }
}

/** The names found, under the search field. */
class Results extends BasePanel {
  private book: Book;
  private found: Entry[];
  private pick: (e: Entry) => void;
  private view: CanvasScrolling;
  private pressed: { e: Entry; top: number } | null = null;
  constructor(w: number, book: Book, found: Entry[], view: CanvasScrolling, pick: (e: Entry) => void) {
    super(new Rect(0, 0, w, Math.max(1, found.length) * ROW));
    this.book = book;
    this.found = found;
    this.view = view;
    this.pick = pick;
  }
  private at(mx: number, my: number): Entry | null {
    return contains(this.transform, mx, my) ? (this.found[Math.floor(my / ROW)] ?? null) : null;
  }
  draw(gfx: Gfx, mx: number, my: number) {
    const w = this.transform.w();
    if (!this.found.length) drawString(gfx, 'No research by that name', 4, 3, 0xffa0a0a0);
    const over = this.at(mx, my);
    const { ry, rh } = this.view.window;
    this.found.forEach((e, i) => {
      const y = i * ROW;
      if (y + ROW < ry || y > ry + rh) return;
      if (e === over) gfx.fill(0, y, w, ROW, 0x30ffffff);
      drawIcon(gfx, this.book, e, 2, y + 1, 12);
      const tab = trim(this.book.tabs[e.tab].name, w * 0.4);
      const tx = w - stringWidth(tab) - 4;
      drawString(gfx, trim(e.plain, tx - 22), 17, y + 3, 0xffffffff);
      drawString(gfx, tab, tx, y + 3, 0xff8a90a0);
    });
  }
  mouseDown(mx: number, my: number, b: number) {
    const e = b === 0 ? this.at(mx, my) : null;
    this.pressed = e && { e, top: this.view.window.ry };
    return false;
  }
  mouseUp(mx: number, my: number, b: number) {
    const p = this.pressed;
    this.pressed = null;
    if (!p || b !== 0 || this.at(mx, my) !== p.e || Math.abs(this.view.window.ry - p.top) > 3) return false;
    this.pick(p.e);
    return true;
  }
  tooltip(mx: number, my: number): Tooltip {
    const e = this.at(mx, my);
    return e && stringWidth(e.plain) > this.transform.w() - stringWidth(this.book.tabs[e.tab].name) - 26 ? [e.name] : null;
  }
}

export class ThaumScreen extends Screen {
  useMargins = false;
  /** What follows /thaumonomicon/ in the address, until the index says what it means. */
  private args: string[];
  private book: Book | null = null;
  private failed = false;
  private tab = 0;
  /** The entry the address names, and its page (0: none named). */
  private entry: Entry | null = null;
  private page = 0;
  /** Set to bring the entry to the middle when the map is next built. */
  private find = false;
  /** Touch: the entry whose box the last tap opened. */
  private tapped: Entry | null = null;
  private view: MapView | null = null;
  private tabPage = -1;
  private field = new PanelTextField(new Rect(0, 0, 0, 0));
  private searching = false;

  constructor(parent: Screen | null, args: readonly string[] = []) {
    super(parent);
    this.args = [...args];
    this.field.watermark = 'Search...';
    this.field.onChange = () => {
      this.searching = true;
      this.tapped = null;
      this.host.refresh();
    };
    this.field.onEnter = () => {
      const first = this.book && searchBook(this.book, this.field.text, 1)[0];
      if (first) this.goTo(first);
    };
    if (thaum) this.arrive(thaum);
    else void this.load();
  }

  private async load() {
    try {
      this.arrive(await loadThaum());
    } catch (e) {
      console.warn('Thaumonomicon:', e);
      this.failed = true;
    }
    // Loading may be done before the screen is first shown.
    if (!this.host || this.host.screen !== this) return;
    this.host.refresh();
    this.host.notify(this);
  }

  private arrive(book: Book) {
    this.book = book;
    ({ tab: this.tab, entry: this.entry, page: this.page } = placeOf(book, this.args, left.tab));
    this.find = !!this.entry;
    void loadItemKeys().then(invalidate);
  }

  route() {
    const args = this.book ? argsOf(this.book, { tab: this.tab, entry: this.entry, page: this.page }) : this.args;
    return ['#/thaumonomicon', ...args.map(encodeURIComponent)].join('/');
  }
  title() {
    return this.entry?.plain ?? (this.book ? `${this.book.tabs[this.tab].name} · Thaumonomicon` : 'Thaumonomicon');
  }

  // ---------------------------------------------------------------- going places

  private showTab(tab: number) {
    if (tab === this.tab) return;
    this.tab = tab;
    this.entry = null;
    this.page = 0;
    this.moved();
  }

  /** Shows an entry in the middle of its tab's map. */
  goTo(e: Entry) {
    this.tab = e.tab;
    this.entry = e;
    this.page = 0;
    this.find = true;
    this.field.setText('');
    this.field.unfocus();
    this.moved();
  }

  /** What a click on an entry does: 6e's place to open its pages (from `page`), when it has any. Until then it is marked. */
  private openEntry(e: Entry) {
    this.entry = e;
    this.page = 0;
    this.host.notify(this);
  }

  private moved() {
    this.view = null;
    this.tapped = null;
    this.searching = false;
    this.tabPage = -1;
    this.host.refresh();
    this.host.notify(this);
  }

  /** The tabs for the phone's side menu. */
  menuRows(): MenuRow[] {
    return (this.book?.tabs ?? []).map((t, i) => ({
      name: t.name, here: i === this.tab, icon: (gfx, x, y) => drawTabIcon(gfx, t.key, x, y, 12), pick: () => this.showTab(i),
    }));
  }

  // ---------------------------------------------------------------- building

  build() {
    const W = this.width, H = this.height;
    const phone = isPhone();
    const side = phone ? 2 : TAB + 2;
    const head = phone ? 26 : 22;
    const box = new Rect(side, 3, W - side * 2, H - 6);
    const book = this.book;
    const tab = book?.tabs[this.tab];
    this.root.add(new Paint(box, (gfx) => drawFrame(gfx, box.rx, box.ry, box.rw, box.rh, head, tab?.key ?? '')));
    if (!book || !tab) return this.buildMessage(box);
    left.tab = this.tab;

    // ---- the map
    const inner = new Rect(box.rx + 3, box.ry + head, box.rw - 6, box.rh - head - 3);
    const was = this.view ? this.view.place() : left.views.get(tab.key);
    const view: MapView = new MapView(inner, tab, () => left.views.set(tab.key, view.place()));
    this.root.add(view);
    view.add(new MapPanel(book, tab, view, () => this.entry, () => this.tapped, (e) => this.click(e), (e) => tipOf(book, e, this.tab)));
    const zoom = was?.zoom ?? (phone ? 1.6 : 1);
    if (this.find && this.entry) view.centre(...centreOf(this.entry), zoom);
    else if (was) view.centre(was.x, was.y, zoom);
    else view.centre(...startOf(tab, inner.rw / zoom, inner.rh / zoom), zoom);
    this.find = false;
    this.view = view;

    // ---- the header
    const fieldW = Math.round(Math.min(150, box.rw * 0.38));
    const fieldX = box.rx + box.rw - fieldW - 5;
    this.field.transform = new Rect(fieldX, box.ry + Math.floor((head - 16) / 2), fieldW, 16);
    // A finger that misses the field by a little still reaches it.
    if (phone) this.root.add(new Press(new Rect(fieldX, box.ry, fieldW, head), () => {}, () => this.field.focus()));
    let nx = box.rx + 7;
    const nameW = box.rw - fieldW - 24 - (phone ? 48 : 0);
    if (phone) {
      const step = (x: number, right: boolean) => {
        const r = new Rect(x, box.ry + 3, 22, 20);
        this.root.add(new Press(r, (gfx, mx, my) => drawArrow(gfx, r.rx, r.ry, r.rw, r.rh, right, contains(r, mx, my)), () => this.step(right ? 1 : -1)));
      };
      step(box.rx + 4, false);
      step(box.rx + box.rw - fieldW - 30, true);
      nx += 24;
    }
    const title = trim(tab.name, nameW - 16);
    this.root.add(new Paint(new Rect(nx, box.ry, nameW, head), (gfx) => {
      const y = box.ry + Math.floor((head - 12) / 2);
      drawTabIcon(gfx, tab.key, nx, y, 12);
      drawString(gfx, title, nx + 16, y + 2, 0xffffffff, true);
    }));
    if (!phone) this.buildTabs(book, box);
    this.root.add(this.field);
    if (this.searching && this.field.text.trim()) this.buildResults(book, box, head, phone);
  }

  private buildMessage(box: Rect) {
    const text = this.failed ? 'The Thaumonomicon could not load.' : 'Loading...';
    const y = box.ry + Math.floor(box.rh / 2) - 14;
    this.root.add(new Paint(box, (gfx) => drawString(gfx, text, box.rx + Math.floor((box.rw - stringWidth(text)) / 2), y, 0xffe6e6ea, true)));
    if (!this.failed) return;
    this.root.add(new PanelButton(new Rect(box.rx + Math.floor(box.rw / 2) - 40, y + 14, 80, 16), {
      text: 'Try again',
      onClick: () => {
        this.failed = false;
        this.host.refresh();
        void this.load();
      },
    }));
  }

  /** The tabs down both sides of the frame. */
  private buildTabs(book: Book, box: Rect) {
    const top = box.ry + 2, room = box.rh - 4;
    const { perSide } = tabSlots(book.tabs.length, room, 0);
    if (this.tabPage < 0) this.tabPage = Math.floor(this.tab / (perSide * 2));
    const s: TabSlots = tabSlots(book.tabs.length, room, this.tabPage);
    const x = (side: 0 | 1) => (side === 0 ? box.rx - TAB + 1 : box.rx + box.rw - 1);
    for (const { tab, side, row } of s.slots) {
      const r = new Rect(x(side), top + row * TAB, TAB, TAB - 1);
      const { key, name } = book.tabs[tab];
      this.root.add(new Press(r, (gfx, mx, my) => drawTab(gfx, key, r.rx, r.ry, side, tab === this.tab, contains(r, mx, my)), () => this.showTab(tab), name));
    }
    if (s.pages < 2) return;
    for (const side of [0, 1] as const) {
      const to = s.page + (side ? 1 : -1);
      if (to < 0 || to >= s.pages) continue;
      const r = new Rect(x(side), top + s.perSide * TAB, TAB, TAB - 1);
      this.root.add(new Press(r, (gfx, mx, my) => drawArrow(gfx, r.rx, r.ry, r.rw, r.rh, side === 1, contains(r, mx, my)), () => {
        this.tabPage = to;
        this.host.refresh();
      }, `More tabs (${s.page + 1} of ${s.pages})`));
    }
  }

  private buildResults(book: Book, box: Rect, head: number, phone: boolean) {
    const found = searchBook(book, this.field.text);
    const z = phone ? 1.5 : 1;
    const w = phone ? box.rw - 8 : Math.min(300, box.rw - 8);
    const h = Math.min(Math.max(1, found.length) * ROW * z, (box.rh - head - 12) * (phone ? 0.5 : 0.7));
    const r = new Rect(box.rx + box.rw - w - 4, box.ry + head, w, Math.floor(h) + 2);
    this.view!.cover = r;
    const back = this.root.add(new CanvasEmpty(r));
    back.add(new Press(new Rect(0, 0, r.rw, r.rh), (gfx) => {
      gfx.fill(r.rx, r.ry, r.rw, r.rh, 0xff0b0c10);
      gfx.fill(r.rx + 1, r.ry, r.rw - 2, r.rh - 1, 0xff23262e);
    }, () => {}));
    const list = new CanvasScrolling(new Rect(1, 0, r.rw - 2, r.rh - 1));
    list.scrollSpeed = ROW * 2;
    back.add(list);
    list.setZoom(z);
    list.add(new Results(Math.floor((r.rw - 2) / z), book, found, list, (e) => this.goTo(e)));
  }

  private step(d: number) {
    const n = this.book!.tabs.length;
    this.showTab((this.tab + d + n) % n);
  }

  // ---------------------------------------------------------------- input

  /** With the mouse a click opens an entry; with touch the first tap shows its box, the second opens it. */
  private click(e: Entry | null) {
    if (!pointer.touch || (e && e === this.tapped)) {
      this.tapped = null;
      if (e) this.openEntry(e);
    } else this.tapped = e;
    invalidate();
  }

  mouseDown(mx: number, my: number, b: number) {
    const open = this.searching;
    const used = super.mouseDown(mx, my, b);
    // The names found close with a click elsewhere and come back with one on the field.
    this.searching = this.field.focused;
    if (this.searching !== open && this.host.screen === this) this.host.refresh();
    return used;
  }

  scroll(mx: number, my: number, d: number) {
    this.tapped = null;
    return super.scroll(mx, my, d);
  }

  key(e: KeyboardEvent) {
    if (e.key === 'Escape' && (this.field.text || this.tapped)) {
      this.field.setText('');
      this.searching = false;
      this.tapped = null;
      this.host.refresh();
      return true;
    }
    const by: Record<string, [number, number]> = { ArrowLeft: [-CELL, 0], ArrowRight: [CELL, 0], ArrowUp: [0, -CELL], ArrowDown: [0, CELL] };
    if (this.view && !this.field.focused && Object.hasOwn(by, e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const { x, y, zoom } = this.view.place();
      this.view.centre(x + by[e.key][0] * 2, y + by[e.key][1] * 2, zoom);
      return true;
    }
    return super.key(e);
  }

  // ---------------------------------------------------------------- the hover box

  draw(gfx: Gfx, mx: number, my: number) {
    super.draw(gfx, mx, my);
    const e = this.tapped, view = this.view;
    // A finger resting on something shows that one's box instead.
    if (!e || !view || !this.book || this.popup || (mx >= 0 && this.tooltip(mx, my))) return;
    const z = view.zoom.read();
    const [cx, cy] = centreOf(e);
    const at = { x: view.transform.x() + (cx - CELL / 2 - view.lsx) * z, y: view.transform.y() + (cy - CELL / 2 - view.lsy) * z, size: CELL * z };
    const lines = tipOf(this.book, e, this.tab);
    const k = this.tipScale();
    const w = Math.max(...lines.map((l) => (typeof l === 'string' ? stringWidth(l) : l.width)));
    const h = lines.reduce((n, l) => n + (typeof l === 'string' ? 10 : l.height), 0);
    const [tx, ty] = boxAt({ x: at.x / k, y: at.y / k, size: at.size / k }, w, h, this.width / k, this.height / k);
    this.drawTooltip(gfx, lines, tx * k, ty * k);
  }

  /** Text for reading is larger on phones. */
  private tipScale() {
    return isPhone() ? 1.4 : 1;
  }
  drawTooltip(gfx: Gfx, lines: (string | TipLine)[], mx: number, my: number) {
    const k = this.tipScale();
    gfx.push();
    gfx.scale(k);
    drawHoveringText(gfx, lines, mx / k, my / k, this.width / k, this.height / k);
    gfx.pop();
  }
}
