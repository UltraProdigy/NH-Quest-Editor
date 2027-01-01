// The Thaumonomicon: its research map, a tab at a time, in a frame as large as the window. Loaded when its
// tab is first opened (main.ts).

import { Screen } from '../gui/screen.ts';
import { withTranslation } from '../language.ts';
import { BasePanel, CanvasEmpty, Rect, contains, pointer, type Gfx, type TipLine, type Tooltip } from '../gui/core.ts';
import { CanvasScrolling, FloatIO } from '../gui/widgets.ts';
import { PanelTextField } from '../gui/textfield.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { splitString } from '../gui/text.ts';
import { invalidate } from '../gui/frame.ts';
import { loadItemKeys } from '../itemKeys.ts';
import { loadAspects } from './neiRecipes.ts';
import { isPhone, type MenuRow } from '../phoneMenu.ts';
import { offerCredits, creditsRow } from '../book/credits.ts';
import { addMessage, Paint, Press, tipScale, trim } from '../book/parts.ts';
import { plainName } from '../book/words.ts';
import { bookUrl } from '../gui/assets.ts';
import { BookScreen } from './book.ts';
import { EssentiaScreen } from './essentia.ts';
import { drawPicture } from '../book/draw.ts';
import type { Picture } from '../book/pictures.ts';
import { canEditBook, kit } from '../edit/mode.ts';
import { loadEditData } from '../edit/editData.ts';
import { creditsOf } from './credits.ts';
import { loadThaum, thaum } from './data.ts';
import { argsOf, entryAt, placeOf, searchBook, type Book, type Entry, type Tab } from './model.ts';
import { areaOf, boxAt, CELL, cellAt, centreOf, startOf, TAB, tabSlots, tabWidths, type TabSlots } from './map.ts';
import { tipOf } from './parts.ts';
import {
  CREAM, drawEntry, drawFrame, drawHideTip, drawIcon, drawLink, drawMenuRow, drawMore, drawPlate, drawSheetOf, drawSky, drawSlip, drawTab, drawTabIcon, giltArrow, GILT, INK, PLATE_PAD,
} from './art.ts';
import { SMALL, WIDE } from './tome.ts';

const ROW = 14;
const ESSENTIA = 'Essentia Sources';
/** A drop of essentia. */
const DROP: Picture = ['...#...', '..#.#..', '.#...#.', '#.....#', '#.....#', '.#...#.', '..###..'];
/** What the tabs leave free at the foot of the frame, for the credits' mark. */
const UNDER_TABS = 10;
/** Threads of gold and silver. */
const LINE = 0xffc19a52, HIDDEN_LINE = 0xff8f96ad, TO_PARENT = 0xffffdc7a, TO_MANY = 0x60ffc845, TO_CHILD = 0xff8fdcff;

/** Where a name plate `w` wide goes in `room`: its middle as near to `middle` as the room lets it. */
export function plateIn(room: { x: number; w: number }, w: number, middle: number): { x: number; w: number } {
  const width = Math.min(w, room.w);
  const x = Math.max(room.x, Math.min(room.x + room.w - width, Math.round(middle - width / 2)));
  return { x, w: width };
}

/** The map as it was left: the tab, and each tab's middle and zoom. */
const left = { tab: 0, views: new Map<string, { x: number; y: number; zoom: number }>() };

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
    drawSky(gfx, this.tab.key, rx, ry, rw + 1, rh + 1, (rx * z) / 2, (ry * z) / 2);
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
    for (const l of links) if (own(l) && !(l.quiet && l.from === over)) drawLink(gfx, centreOf(l.from), centreOf(l.to), l.hidden, l.quiet ? TO_MANY : l.to === over ? TO_PARENT : TO_CHILD, !l.quiet);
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
    if (!this.found.length) drawString(gfx, 'No research by that name', 4, 3, INK.dim);
    const over = this.at(mx, my);
    const { ry, rh } = this.view.window;
    this.found.forEach((e, i) => {
      const y = i * ROW;
      if (y + ROW < ry || y > ry + rh) return;
      if (e === over) gfx.fill(0, y, w, ROW, INK.over!);
      drawIcon(gfx, this.book, e, 2, y + 1, 12, true);
      const tab = trim(this.book.tabs[e.tab].name, w * 0.4);
      const tx = w - stringWidth(tab) - 4;
      drawString(gfx, trim(e.plain, tx - 22), 17, y + 3, e === over ? INK.lit : INK.text);
      drawString(gfx, tab, tx, y + 3, INK.dim);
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
    // A subtitle may be what was found.
    if (e?.about) return [e.name, ...splitString(`§7§o${plainName(e.about)}`, 200, true)];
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
  /** The entry marked: the one the address names, or that was open last. */
  private entry: Entry | null = null;
  /** The page the address names, until the book opens at it. */
  private wanted: number | null = null;
  /** The aspect of essentia sources the address names ('' for none), until they open. */
  private essentia: string | null = null;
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
    this.field.background = false;
    this.field.colors = { text: INK.text, watermark: INK.dim };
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
    const open = this.opened();
    if (open) return this.host.show(open, false);
    this.host.refresh();
    this.host.notify(this);
  }

  private arrive(book: Book) {
    this.book = book;
    const place = placeOf(book, this.args, left.tab);
    this.tab = place.tab;
    this.entry = place.entry;
    this.wanted = place.entry?.pages ? place.page : null;
    this.essentia = this.args[0] === 'essentia' ? (this.args[1] ?? '') : null;
    this.find = !!this.entry;
    void Promise.all([loadItemKeys(), loadAspects(book)]).then(invalidate);
  }

  /** The book over this map, once, when the address names an entry with pages; Back goes to `parent`. */
  opened(parent: Screen = this): BookScreen | EssentiaScreen | null {
    const { book, entry, wanted, essentia } = this;
    this.wanted = this.essentia = null;
    if (book && essentia !== null) return new EssentiaScreen(parent, this, book, essentia);
    return book && entry && wanted !== null ? new BookScreen(parent, this, book, entry, wanted) : null;
  }

  /** An entry's address is its book's; the map has it only for one without pages. */
  route() {
    const args = this.book ? argsOf(this.book, { tab: this.tab, entry: this.entry?.pages ? null : this.entry, page: 0 }) : this.args;
    return ['#/thaumonomicon', ...args.map(encodeURIComponent)].join('/');
  }
  /** What is found stays above the keyboard. */
  fitsKeyboard() {
    return isPhone();
  }
  title() {
    if (this.entry && !this.entry.pages) return this.entry.plain;
    return this.book ? `${this.book.tabs[this.tab].name} · Thaumonomicon` : 'Thaumonomicon';
  }

  // ---------------------------------------------------------------- going places

  private showTab(tab: number) {
    if (tab === this.tab) return;
    this.tab = tab;
    this.entry = null;
    this.moved();
  }

  /** Marks an entry when its tab is the one shown. */
  mark(e: Entry) {
    if (e.tab === this.tab) this.entry = e;
  }
  shows(tab: number) {
    return this.book !== null && this.tab === tab;
  }

  /** Shows an entry in the middle of its tab's map. */
  goTo(e: Entry) {
    this.tab = e.tab;
    this.entry = e;
    this.find = true;
    this.field.setText('');
    this.field.unfocus();
    this.moved();
  }

  /** Marks an entry and opens its pages, when it has any. */
  private openEntry(e: Entry) {
    this.entry = e;
    this.host.notify(this);
    if (e.pages) this.host.show(new BookScreen(this, this, this.book!, e));
  }

  private moved() {
    this.view = null;
    this.tapped = null;
    this.searching = false;
    this.tabPage = -1;
    this.host.refresh();
    this.host.notify(this);
  }

  /** For the phone's side menu: the tabs, and the credits. */
  menuRows(): MenuRow[] {
    return [...this.tabRows(), ...(this.canEdit() ? [kit().editsRow(this, 'thaumonomicon')] : []), creditsRow(this, () => this.credits())];
  }
  /** Dev only: whether the build has edit data, once it has loaded. */
  private editData: boolean | null = null;
  private canEdit() {
    if (!canEditBook('thaumonomicon')) return false;
    if (this.editData === null) {
      this.editData = false;
      void Promise.all([loadEditData('thaumonomicon'), kit().bookSession('thaumonomicon').load()]).then(([d]) => {
        this.editData = !!d;
        if (d && this.host?.screen === this) this.host.refresh();
      });
    }
    return this.editData;
  }
  /** Those of an open entry first. */
  credits(entry: Entry | null = null) {
    return withTranslation(creditsOf(this.book, entry, new URL(bookUrl('thaumonomicon/NOTICE.txt'), location.href).href), 'thaum');
  }
  tabRows(): MenuRow[] {
    return (this.book?.tabs ?? []).map((t, i) => ({
      name: t.name, here: i === this.tab, icon: (gfx, x, y) => drawTabIcon(gfx, t.key, x, y, 12), pick: () => this.showTab(i),
      back: (gfx, x, y, w, h) => drawMenuRow(gfx, t.key, x, y, w, h, i === this.tab), color: i === this.tab ? GILT : CREAM,
    }));
  }

  // ---------------------------------------------------------------- building

  build() {
    this.buildMap();
    if (this.canEdit()) kit().addEditsLink(this, 'thaumonomicon');
    offerCredits(this, () => this.credits());
  }
  private buildMap() {
    const W = this.width, H = this.height;
    const phone = isPhone();
    const book = this.book;
    const tabs = tabWidths((book?.tabs ?? []).map((t) => stringWidth(t.name)), W, H - 10 - UNDER_TABS);
    const [before, after] = phone ? [2, 2] : tabs.sides.map((w) => w + 2);
    const box = new Rect(before, 3, W - before - after, H - 6);
    const tab = book?.tabs[this.tab];
    // The search field goes under the name where both have no room beside each other.
    const fit = phone ? SMALL : WIDE, low = phone && box.rw < 330, bar = phone ? 28 : 27, fh = phone ? 26 : 16, head = low ? bar + fh + 5 : bar, side = phone ? 6 : 10;
    const inner = new Rect(box.rx + side, box.ry + head, box.rw - side * 2, box.rh - head - side);
    this.root.add(new Paint(box, (gfx) => drawFrame(gfx, box.rx, box.ry, box.rw, box.rh, [side, head, inner.rw, inner.rh], fit)));
    if (!book || !tab) return this.buildMessage(box);
    left.tab = this.tab;

    // ---- the map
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
    const clear = phone ? 10 : 18;
    // Essentia sources on the left, as wide as the search field on the right; under the name, it takes what it needs.
    const fieldY = low ? box.ry + bar - 2 : box.ry + Math.floor((bar - fh) / 2);
    // Beside the name, both leave room for the longest tab's name, so they stay put from tab to tab.
    const longest = Math.max(...book.tabs.map((t) => stringWidth(t.name))) + 16 + PLATE_PAD * 2 + (phone ? 52 : 0);
    const beside = Math.max(64, Math.min(150, Math.round(box.rw * 0.38), Math.floor((box.rw - clear * 2 - longest) / 2) - 4));
    const sourcesW = low ? stringWidth(ESSENTIA) + 24 : beside;
    const sources = new Rect(low ? box.rx + side + 4 : box.rx + clear, fieldY, sourcesW, fh);
    const fieldW = low ? box.rw - side * 2 - 12 - sourcesW : sourcesW;
    const fieldX = low ? sources.rx + sourcesW + 4 : box.rx + box.rw - fieldW - clear;
    const field = new Rect(fieldX, fieldY, fieldW, fh);
    const words = stringWidth(ESSENTIA) <= sourcesW - 22 ? ESSENTIA : trim(ESSENTIA.split(' ')[0], sourcesW - 22);
    this.root.add(new Press(sources, (gfx, mx, my) => {
      const over = contains(sources, mx, my);
      drawSlip(gfx, sources.rx, sources.ry, sourcesW, fh, over);
      const tx = sources.rx + Math.floor((sourcesW - stringWidth(words) - 14) / 2);
      const ty = sources.ry + Math.floor((fh - 8) / 2);
      drawPicture(gfx, DROP, tx + 2, ty, 7, over ? INK.lit : INK.link);
      drawString(gfx, words, tx + 14, ty, over ? INK.lit : INK.link);
    }, () => this.host.show(new EssentiaScreen(this, this, book))));
    this.field.transform = field;
    if (phone) this.field.forTouch(1.25);
    const lit = () => this.field.focused;
    this.root.add(new Press(field, (gfx) => drawSlip(gfx, field.rx, field.ry, field.rw, field.rh, lit()), () => this.field.focus()));
    const room = { x: box.rx + clear + (low ? 0 : sourcesW + 4), w: box.rw - clear * 2 - (low ? 0 : (fieldW + 4) * 2) };
    if (phone) {
      const step = (x: number, right: boolean) => {
        const r = new Rect(x, box.ry + 2, 24, 24);
        this.root.add(new Press(r, (gfx, mx, my) => giltArrow(gfx, r.rx, r.ry, r.rw, r.rh, right, contains(r, mx, my)), () => this.step(right ? 1 : -1)));
      };
      step(room.x, false);
      step(room.x + room.w - 24, true);
      room.x += 26;
      room.w -= 52;
    }
    const title = trim(tab.name, room.w - 16 - PLATE_PAD * 2), py = box.ry + Math.floor((bar - 22) / 2);
    const plate = plateIn(room, stringWidth(title) + 16 + PLATE_PAD * 2, box.rx + box.rw / 2);
    this.root.add(new Paint(new Rect(plate.x, py, plate.w, 22), (gfx) => drawPlate(gfx, title, plate.x, py, plate.w, 22, (x, y) => drawTabIcon(gfx, tab.key, x, y, 12))));
    if (!phone) this.buildTabs(book, box, tabs);
    this.root.add(this.field);
    if (this.searching && this.field.text.trim()) this.buildResults(book, inner, phone);
  }

  private buildMessage(box: Rect) {
    if (!this.failed) return addMessage(this.root, box, 'Loading...');
    addMessage(this.root, box, 'The Thaumonomicon could not load.', () => {
      this.failed = false;
      this.host.refresh();
      void this.load();
    });
  }

  /** The tabs down both sides of the frame. */
  private buildTabs(book: Book, box: Rect, { named, sides }: ReturnType<typeof tabWidths>) {
    const top = box.ry + 2, room = box.rh - 4 - UNDER_TABS;
    const { perSide } = tabSlots(book.tabs.length, room, 0);
    if (this.tabPage < 0) this.tabPage = Math.floor(this.tab / (perSide * 2));
    const s: TabSlots = tabSlots(book.tabs.length, room, this.tabPage);
    const x = (side: 0 | 1) => (side === 0 ? box.rx - sides[0] + 1 : box.rx + box.rw - 1);
    for (const { tab, side, row } of s.slots) {
      const r = new Rect(x(side), top + row * TAB, sides[side], TAB - 1);
      const { key, name } = book.tabs[tab];
      this.root.add(new Press(r, (gfx, mx, my) => drawTab(gfx, key, named ? name : '', r.rx, r.ry, r.rw, side, tab === this.tab, contains(r, mx, my)), () => this.showTab(tab), named ? null : name));
    }
    if (s.pages < 2) return;
    for (const side of [0, 1] as const) {
      const to = s.page + (side ? 1 : -1);
      if (to < 0 || to >= s.pages) continue;
      const r = new Rect(x(side), top + s.perSide * TAB, sides[side], TAB - 1);
      this.root.add(new Press(r, (gfx, mx, my) => drawMore(gfx, r.rx, r.ry, r.rw, side, contains(r, mx, my)), () => {
        this.tabPage = to;
        this.host.refresh();
      }, `More tabs (${s.page + 1} of ${s.pages})`));
    }
  }

  /** What was found, on a sheet over the map. */
  private buildResults(book: Book, map: Rect, phone: boolean) {
    const found = searchBook(book, this.field.text);
    const z = phone ? 1.5 : 1, edge = 5;
    const w = phone ? map.rw - 2 : Math.min(310, map.rw - 6);
    const h = Math.min(Math.max(1, found.length) * ROW * z, (map.rh - 12) * (phone ? 0.5 : 0.7));
    const r = new Rect(map.rx + map.rw - w - (phone ? 1 : 3), map.ry + 1, w, Math.floor(h) + edge * 2);
    this.view!.cover = r;
    const back = this.root.add(new CanvasEmpty(r));
    back.add(new Press(new Rect(0, 0, r.rw, r.rh), (gfx) => {
      gfx.fill(r.rx + 2, r.ry, r.rw, r.rh + 2, 0x70000000);
      drawSheetOf(gfx, r.rx, r.ry, r.rw, r.rh);
    }, () => {}));
    const list = new CanvasScrolling(new Rect(edge, edge, r.rw - edge * 2, r.rh - edge * 2));
    list.scrollSpeed = ROW * 2;
    back.add(list);
    list.setZoom(z);
    list.add(new Results(Math.floor((r.rw - edge * 2) / z), book, found, list, (e) => this.goTo(e)));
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
    if (this.popup) return super.key(e);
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
    const k = tipScale();
    const w = Math.max(...lines.map((l) => (typeof l === 'string' ? stringWidth(l) : l.width)));
    const h = lines.reduce((n, l) => n + (typeof l === 'string' ? 10 : l.height), 0);
    const [tx, ty] = boxAt({ x: at.x / k, y: at.y / k, size: at.size / k }, w, h, this.width / k, this.height / k);
    this.drawTooltip(gfx, lines, tx * k, ty * k);
  }

  drawTooltip(gfx: Gfx, lines: (string | TipLine)[], mx: number, my: number) {
    drawHideTip(gfx, lines, mx, my, this.width, this.height);
  }
}

/** Opens an entry's pages over another tab's screen, which Back returns to; without a key the map. */
export async function openResearch(from: Screen, key: string, page: number) {
  // Without the index the map opens, which says so and can try again.
  await loadThaum().catch(() => null);
  if (from.host.screen !== from) return;
  const map = new ThaumScreen(from, key ? ['', key, String(page)] : []);
  from.host.show(map.opened(from) ?? map);
}

/** The screen for an address: the map, with the book open over it when it names an entry with pages. */
export function thaumAt(from: Screen | null, under: () => Screen, args: readonly string[]): Screen {
  const at = thaum && placeOf(thaum, args);
  // Forward to an entry again: over the map that is open already, which stays where it was.
  for (let s = from; s && at?.entry?.pages; s = s.parent) {
    if (!(s instanceof ThaumScreen) || !s.shows(at.tab)) continue;
    s.mark(at.entry);
    return new BookScreen(s, s, thaum!, at.entry, at.page);
  }
  const map = new ThaumScreen(under(), args);
  return map.opened() ?? map;
}
