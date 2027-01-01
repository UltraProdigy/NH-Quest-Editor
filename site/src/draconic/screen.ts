// The Draconic Evolution tablet: its index beside the open entry, or one after the other where there is no room for
// both. Its recipes are NEI's. Loaded when its tab is first opened (main.ts).

import { Screen } from '../gui/screen.ts';
import { contains, keys, mouseButtons, pointer, Rect, type Gfx, type TipLine, type Tooltip } from '../gui/core.ts';
import { PanelTextField } from '../gui/textfield.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { bookUrl } from '../gui/assets.ts';
import { changesAt, invalidate, nextStep } from '../gui/frame.ts';
import { itemLookup, PanelButton } from '../gui/widgets.ts';
import { drawMultilineTip } from '../nei/draw.ts';
import { itemsReady, loadItemKeys, neiKey, neiName } from '../itemKeys.ts';
import { isPhone, type MenuRow } from '../phoneMenu.ts';
import { art, drawFitted } from '../book/art.ts';
import { drawAsNei } from '../book/draw.ts';
import { hitTip, itemKey, useHit } from '../book/items.ts';
import { gap, LeafPanel, LeafView, leafWidth, text, type Block, type Hit, type Room } from '../book/leaf.ts';
import { creditsRow, offerCredits } from '../book/credits.ts';
import { addMessage, drawTip, Paint, trim } from '../book/parts.ts';
import { splitString } from '../gui/text.ts';
import { BAR, drawResultSlot, drawSlot, drawTablet, frameOf, HOVER, INK, picture, TITLE } from './art.ts';
import { creditsOf } from './credits.ts';
import { fileUrl, loadTablet, tablet } from './data.ts';
import { argsOf, entryAt, entryOf, searchBook, type Book, type Entry, type Found, type Part } from './model.ts';

const NAME = 'Draconic Evolution';
/** Text and rows are larger on phones. */
const PAGE_ZOOM = 1.6, LIST_ZOOM = 1.5;
/** Room from which the index and an entry show side by side. */
const WIDE = 600;
const BOOK_ICON = 'minecraft:writable_book@0';

const tops = new Map<string, number>();

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
const rect = ({ x, y, w, h }: Box) => new Rect(x, y, w, h);
const inset = ({ x, y, w, h }: Box, d: number): Box => ({ x: x + d, y: y + d, w: w - 2 * d, h: h - 2 * d });

/** Where the tablets go: the index's and the entry's, either of them null where only the other shows. */
export function layoutOf(W: number, H: number, phone: boolean, open: boolean): { index: Box | null; page: Box | null } {
  const y = phone ? 2 : 4, h = H - 2 * y;
  if (!phone && W >= WIDE) {
    const iw = 230, pw = Math.min(380, W - iw - 24), x = Math.floor((W - iw - 8 - pw) / 2);
    return { index: { x, y, w: iw, h }, page: { x: x + iw + 8, y, w: pw, h } };
  }
  const w = phone ? W - 4 : Math.min(W - 8, 340), box = { x: Math.floor((W - w) / 2), y, w, h };
  return open ? { index: null, page: box } : { index: box, page: null };
}

export class DraconicScreen extends Screen {
  useMargins = false;
  private args: string[];
  private book: Book | null = null;
  private failed = false;
  private entry: Entry | null = null;
  private field = new PanelTextField(new Rect(0, 0, 0, 0));
  private found: Found[] = [];
  private page: LeafView<Entry | null> | null = null;
  private list: LeafView<null> | null = null;
  private built = false;
  /** The item under the mouse, for NEI's keys. */
  private item: string | null = null;
  private held: string | null = null;
  private nei = false;

  constructor(parent: Screen | null, args: readonly string[] = [], search = '') {
    super(parent);
    this.args = [...args];
    this.field.watermark = 'Search entries and items...';
    this.field.background = false;
    this.field.colors = { text: INK.text, watermark: INK.dim };
    this.field.text = search;
    this.field.onChange = () => {
      tops.delete('found');
      this.host.refresh();
    };
    this.field.onEnter = () => {
      if (this.found.length === 1) this.open(this.found[0].entry);
    };
    if (tablet) this.arrive(tablet);
    else void this.load();
  }

  private async load() {
    try {
      this.arrive(await loadTablet());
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
    this.entry = entryAt(book, this.args);
    void loadItemKeys().then(invalidate);
  }

  route() {
    return ['#/draconic', ...(this.book ? argsOf(this.entry) : this.args).map(encodeURIComponent)].join('/');
  }
  /** What is found stays above the keyboard. */
  fitsKeyboard() {
    return isPhone();
  }
  title() {
    return this.entry ? `${this.entry.plain} · ${NAME}` : NAME;
  }
  shows(id: string) {
    return this.entry?.id === id;
  }
  get isIndex() {
    return !this.entry;
  }

  private get searching() {
    return this.field.text.trim() !== '';
  }
  private open(entry: Entry) {
    if (entry === this.entry) return;
    this.field.unfocus();
    this.host.show(new DraconicScreen(this, argsOf(entry), this.field.text));
  }
  /** Back to the index: back where that is the way here. */
  private up() {
    let s: Screen | null = this.parent, n = 1;
    for (; s instanceof DraconicScreen && s.entry; s = s.parent) n++;
    if (s instanceof DraconicScreen) {
      for (; n > 0; n--) this.host.back();
      return;
    }
    this.host.show(new DraconicScreen(this.parent, [], this.field.text), false);
  }

  menuRows(): MenuRow[] {
    if (!this.book) return [];
    return [
      {
        name: 'Index', here: !this.entry, pick: () => (this.entry ? this.up() : undefined),
        icon: (gfx, x, y) => drawAsNei(gfx, neiKey(BOOK_ICON), x - 1, y - 1, 14),
      },
      creditsRow(this, this.credits),
    ];
  }
  private credits = () => creditsOf(this.book, new URL(bookUrl('draconic/NOTICE.txt'), location.href).href);

  // ---------------------------------------------------------------- building

  build() {
    const phone = isPhone(), k = phone ? 0.5 : 1, edge = frameOf(k) + (phone ? 3 : 5);
    this.built = itemsReady;
    const { index, page } = layoutOf(this.width, this.height, phone, !!this.entry);
    for (const box of [index, page]) if (box) this.root.add(new Paint(rect(box), (gfx) => drawTablet(gfx, this.book, box, k)));
    offerCredits(this, this.credits);
    const book = this.book;
    if (!book) {
      const box = inset((page ?? index)!, edge);
      return addMessage(this.root, rect(box), this.failed ? `The ${NAME} tablet could not load.` : 'Loading...', this.failed ? () => {
        this.failed = false;
        this.host.refresh();
        void this.load();
      } : undefined, INK);
    }
    if (index) this.buildIndex(book, inset(index, edge), phone);
    if (page && this.entry) this.buildPage(book, this.entry, inset(page, edge), phone, !index);
    else if (page) this.buildFront(book, inset(page, edge));
  }

  private buildIndex(book: Book, at: Box, phone: boolean) {
    const strip = phone ? 36 : 18, fh = phone ? 30 : 16, y = at.y + Math.floor((strip - fh) / 2), w = at.w;
    this.root.add(new Paint(new Rect(at.x, at.y, at.w, strip), (gfx) => {
      gfx.fill(at.x, y, w, fh, 0xff2c2c2c);
      gfx.fill(at.x + 1, y + 1, w - 2, fh - 2, this.field.focused ? 0xffd0d0d0 : 0xffb4b4b4);
    }));
    this.field.transform = new Rect(at.x + 2, y, w - 4, fh);
    if (phone) this.field.forTouch(1.5);
    this.root.add(this.field);
    this.found = this.searching ? searchBook(book, this.field.text, itemsReady ? neiName : () => undefined) : [];
    const rows: Found[] = this.searching ? this.found : book.entries.map((entry) => ({ entry }));
    const id = this.searching ? 'found' : 'index';
    const view = (this.list = this.root.add(new LeafView<null>(new Rect(at.x, at.y + strip + 2, at.w, at.h - strip - 2), null, () => {})));
    view.setZoom(phone ? LIST_ZOOM : 1);
    view.bar = BAR;
    const width = leafWidth(view, 2);
    const blocks: Block[] = rows.length ? rows.map((f) => this.row(book, f, width)) : [text('Nothing found.', { width, accent: 0, ink: INK }, INK.dim)];
    view.add(new LeafPanel(blocks, view, (hit, b) => this.use(hit, b), (hit) => this.hover(hit), { pad: 2 }));
    view.setScrollY(tops.get(id) ?? 0);
    const here = rows.findIndex((r) => r.entry === this.entry);
    if (here >= 0 && !tops.has(id)) view.setScrollY(Math.max(0, here * 20 - 60));
    const draw = view.draw.bind(view);
    view.draw = (gfx, mx, my) => {
      draw(gfx, mx, my);
      tops.set(id, view.getScrollY());
    };
  }

  /** A line of the index: the entry's item in a slot, and its name; what the search found it by under that. */
  private row(book: Book, { entry, why }: Found, width: number): Block {
    const h = why ? 22 : 20, key = neiKey(entry.item ?? BOOK_ICON);
    const on = (mx: number, my: number) => mx >= 0 && mx < width && my >= 0 && my < h;
    return {
      h,
      draw: (gfx, mx, my) => {
        const over = on(mx, my), here = entry === this.entry;
        drawSlot(gfx, book, 1, 1, over);
        drawAsNei(gfx, key, 2, 2, 16);
        const name = trim(entry.plain, width - 24);
        drawString(gfx, name, 22, why ? 2 : 6, over || here ? HOVER : INK.text);
        if (why) drawString(gfx, trim(why, width - 24), 22, 12, INK.dim);
      },
      at: (mx, my) => (on(mx, my) ? { press: () => this.open(entry) } : null),
    };
  }

  /** The front of the tablet, where an entry would be: the game's banner and its words. */
  private buildFront(book: Book, at: Box) {
    const says = splitString(book.intro, Math.min(at.w - 20, 200));
    this.root.add(new Paint(rect(at), (gfx) => {
      const img = picture(book, 'banner'), size = Math.min(at.w - 20, 200, at.h - says.length * 10 - 30);
      const x = at.x + Math.floor((at.w - size) / 2), y = at.y + Math.max(10, Math.floor((at.h - size - says.length * 10 - 12) / 2));
      if (img && size > 40) drawFitted(gfx, img, [0, 0, img.naturalWidth, img.naturalHeight], x, y, size, size);
      says.forEach((l, i) => drawString(gfx, l, at.x + Math.floor((at.w - stringWidth(l)) / 2), y + size + 12 + i * 10, INK.text));
    }));
  }

  private buildPage(book: Book, entry: Entry, at: Box, phone: boolean, alone: boolean) {
    const foot = alone ? (phone ? 26 : 18) : 0;
    const top = this.page?.leaf === entry ? this.page.getScrollY() : 0;
    const view = (this.page = this.root.add(new LeafView<Entry | null>(new Rect(at.x, at.y, at.w, at.h - foot), entry, () => {})));
    const zoom = phone ? PAGE_ZOOM : 1;
    view.setZoom(zoom);
    view.bar = BAR;
    const env: Room = { width: leafWidth(view, 4), accent: TITLE, ink: INK, scale: this.host.scale * zoom };
    const blocks = [...this.heading(entry, book, env), gap(6), ...entry.parts.flatMap((p) => [this.part(book, entry, p, env), gap(5)])];
    view.add(new LeafPanel(blocks, view, (hit, b) => this.use(hit, b), (hit) => this.hover(hit), { pad: 4 }));
    view.setScrollY(top);
    if (alone) {
      const bw = phone ? 90 : 60, bh = phone ? 22 : 14;
      this.root.add(new PanelButton(new Rect(at.x + Math.floor((at.w - bw) / 2), at.y + at.h - bh, bw, bh), { text: 'Back', onClick: () => this.up() }));
    }
  }

  /** The entry's name, and its item in a slot under it. */
  private heading(entry: Entry, book: Book, env: Room): Block[] {
    const lines = splitString(entry.name, env.width);
    const name: Block = {
      h: lines.length * 10 + 2,
      draw: (gfx) => lines.forEach((l, i) => drawString(gfx, l, Math.floor((env.width - stringWidth(l)) / 2), i * 10, TITLE)),
    };
    if (!entry.item) return [name];
    const key = neiKey(entry.item), x = Math.floor((env.width - 18) / 2);
    return [name, {
      h: 20,
      draw: (gfx, mx, my) => {
        drawSlot(gfx, book, x, 1, mx >= x && mx < x + 18 && my >= 1 && my < 19);
        drawAsNei(gfx, key, x + 1, 2, 16);
      },
      at: (mx, my) => (mx >= x && mx < x + 18 && my >= 1 && my < 19 ? { item: key } : null),
    }];
  }

  private part(book: Book, entry: Entry, p: Part, env: Room): Block {
    if (typeof p === 'string') return text(INK.words!(p), env, INK.text);
    if ('recipe' in p) return this.recipe(book, p.recipe, env);
    return this.picture(book, `${entry.id} ${p.pic.join()}`, p.pic, env);
  }

  /** In the game the item's recipes; here its slot, which opens them in NEI. */
  private recipe(book: Book, item: string, env: Room): Block {
    const key = neiKey(item), name = trim(neiName(key) ?? item, env.width - 34), go = pointer.touch ? 'Tap: recipes in NEI' : 'Click: recipes in NEI';
    const on = (mx: number, my: number) => mx >= 0 && mx < Math.min(env.width, 34 + Math.max(stringWidth(name), stringWidth(go))) && my >= 0 && my < 28;
    return {
      h: 28,
      draw: (gfx, mx, my) => {
        drawResultSlot(gfx, book, 1, 1);
        drawAsNei(gfx, key, 6, 6, 16);
        const over = on(mx, my);
        drawString(gfx, name, 32, 5, INK.text);
        drawString(gfx, trim(go, env.width - 34), 32, 16, INK.link);
        if (over) gfx.fill(32, 25, Math.min(env.width - 34, stringWidth(go)), 1, INK.link);
      },
      at: (mx, my) => (on(mx, my) ? { item: key } : null),
    };
  }

  /** A picture as wide as the page; several are shown in turn, and a click stops and starts them. */
  private picture(book: Book, id: string, names: string[], env: Room): Block {
    const pics = names.map((n) => book.pictures[n]).filter(Boolean);
    const first = pics[0];
    const h = first ? Math.round((env.width * first.h) / first.w) : 0;
    const shown = () => (pics.length < 2 ? 0 : stopped.get(id) ?? Math.floor(performance.now() / 1200) % pics.length);
    return {
      h: h + (pics.length > 1 ? 11 : 0),
      draw: (gfx) => {
        const i = shown(), p = pics[i], img = art(fileUrl(p.file));
        if (pics.length > 1) {
          if (!stopped.has(id)) changesAt(nextStep(performance.now(), 1200));
          art(fileUrl(pics[(i + 1) % pics.length].file));
        }
        const ph = Math.round((env.width * p.h) / p.w);
        if (img) drawFitted(gfx, img, [0, 0, p.w, p.h], 0, 0, env.width, Math.min(h, ph));
        else {
          gfx.fill(0, 0, env.width, h, 0x40000000);
          if (img === undefined) drawString(gfx, 'Loading...', 4, 4, INK.dim);
        }
        if (pics.length > 1) drawString(gfx, `${i + 1} / ${pics.length}${stopped.has(id) ? ' · stopped' : ''}`, 0, h + 2, INK.dim);
      },
      at: (_mx, my) => (pics.length > 1 && my < h ? {
        tip: [stopped.has(id) ? (pointer.touch ? 'Tap to go on' : 'Click to go on') : (pointer.touch ? 'Tap to stop' : 'Click to stop')],
        press: () => {
          if (!stopped.delete(id)) stopped.set(id, shown());
          invalidate();
        },
      } : null),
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
  private hover(hit: Hit): Tooltip {
    const { tip, nei, item } = hitTip(hit, (key) => (this.leadOf(key) ? [pointer.touch ? '§8Tap it now: its entry' : '§8Shift+click: its entry'] : []));
    this.nei = nei;
    this.item = item;
    return tip;
  }
  private leadOf(item: string) {
    const to = this.book && entryOf(this.book, item);
    return to && to !== this.entry ? to : null;
  }
  /** A click on an item goes to NEI; with Shift (or a second tap) to its entry. */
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
  scroll(mx: number, my: number, d: number) {
    if (!this.popup && keys.shift && this.page && contains(this.page.transform, mx, my) && this.page.shift(mx, my, d)) return true;
    return super.scroll(mx, my, d);
  }
  key(e: KeyboardEvent) {
    if (this.popup || e.ctrlKey || e.metaKey || e.altKey) return super.key(e);
    const k = e.key.toLowerCase();
    if (this.item && itemKey(this.item, e)) return true;
    if (this.item && k === 'g') {
      itemLookup.guide(this.item);
      return true;
    }
    if (k === 'escape' && this.searching && !this.entry) {
      this.field.setText('');
      this.host.refresh();
      return true;
    }
    if (!this.field.focused && (k === 'arrowup' || k === 'arrowdown' || k === 'pageup' || k === 'pagedown')) {
      const v = this.page ?? this.list, step = k.startsWith('page') ? 200 : 24;
      v?.setScrollY(Math.max(0, Math.min(v.scrollBounds.rh, v.getScrollY() + (k.endsWith('up') ? -step : step))));
      invalidate();
      return true;
    }
    return super.key(e);
  }
}

/** The slide shows that were stopped, and where. */
const stopped = new Map<string, number>();

/** Opens an entry over another tab's screen, which Back returns to. */
export async function openEntry(from: Screen, id: string) {
  await loadTablet().catch(() => null);
  if (from.host.screen === from) from.host.show(new DraconicScreen(from, [id]));
}
/** The same for an item; nothing happens without an entry. */
export async function openItem(from: Screen, item: string) {
  const to = entryOf(await loadTablet(), item);
  if (to && !(from instanceof DraconicScreen && from.shows(to.id))) await openEntry(from, to.id);
}

/** The screen for an address: over the index when that is open already, else over `under`. */
export function draconicAt(from: Screen | null, under: () => Screen, args: readonly string[]): Screen {
  const entry = tablet && entryAt(tablet, args);
  if (entry && from instanceof DraconicScreen && from.isIndex) return new DraconicScreen(from, args);
  return new DraconicScreen(under(), args);
}
