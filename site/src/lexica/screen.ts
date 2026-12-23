// The Lexica Botania: its categories and entries beside the open page, or one after the other where there is no room
// for both. Loaded when its tab is first opened (main.ts).

import { Screen } from '../gui/screen.ts';
import { contains, mouseButtons, Rect, type Gfx, type TipLine, type Tooltip } from '../gui/core.ts';
import { PanelTextField } from '../gui/textfield.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { dataUrl } from '../gui/assets.ts';
import { invalidate } from '../gui/frame.ts';
import { itemLookup } from '../gui/widgets.ts';
import { drawMultilineTip } from '../nei/draw.ts';
import { itemsReady, loadItemKeys, neiName } from '../itemKeys.ts';
import { isPhone, type MenuRow } from '../phoneMenu.ts';
import { drawArrow } from '../book/draw.ts';
import { hitTip, itemKey, useHit } from '../book/items.ts';
import { LeafPanel, LeafView, leafWidth, PageWheel, type Hit } from '../book/leaf.ts';
import { addMessage, drawTip, Paint, Press, trim } from '../book/parts.ts';
import type { Turn } from '../book/recipe.ts';
import { accentOf, drawBar, drawCategory, drawEntry, drawFrame, drawGround, drawPlate } from './art.ts';
import { lexica, loadBody, loadLexica } from './data.ts';
import { creditLines, layoutOf, type Box, type Layout, type Run } from './layout.ts';
import { ListView, RowsPanel } from './lists.ts';
import { argsOf, placeOf, searchBook, type Book, type Entry, type Found, type Place } from './model.ts';
import { blocksOf, type PageEnv } from './page.ts';
import { leafAt, leavesOf, type Body, type Leaf, type Page } from './pages.ts';
import { categoryColumn, foundRows, indexRows, START, type Row } from './rows.ts';

const NAME = 'Lexica Botania';
const FAN = 'Unofficial fan site with its own artwork.';
const creditOf = (book: Book | null): Run[] => (book?.botania ? [
  { text: 'Text by' }, { text: book.botania.author, link: book.botania.url }, { text: 'under the' }, { text: book.botania.license, link: book.botania.licenseUrl },
  { text: 'and by' }, { text: 'addon authors', link: new URL(dataUrl('books/lexica/NOTICE.txt'), location.href).href }, { text: `under theirs, reformatted for the web. ${FAN}` },
] : [{ text: 'Botania by Vazkii:' }, { text: 'botaniamod.net', link: 'https://botaniamod.net' }, { text: `- Its addons by their authors. ${FAN}` }]);
/** Text for reading and rows are larger on phones. */
const PAGE_ZOOM = 1.6, LIST_ZOOM = 1.5;
/** The strip of the search field over a list. */
const SEARCH_H = 20;

/** How far each list was scrolled. */
const tops = new Map<string, number>();

/** What a screen opened over another takes from it. */
interface Kept {
  /** An entry from the tutorial's list or a search stays beside that list. */
  start: boolean;
  search: string;
}

/** One place in the book. Going to another opens the next screen over it, so that Back returns here. */
export class LexicaScreen extends Screen {
  useMargins = false;
  /** What follows /lexica/ in the address, until the index says what it means. */
  private args: string[];
  private book: Book | null = null;
  private failed = false;
  private place: Place = { cat: null, entry: null, page: 0 };
  /** The category listed. */
  private listed: number | null = null;
  private start: boolean;
  private field = new PanelTextField(new Rect(0, 0, 0, 0));
  /** Whether the search was made here rather than on the screen before. */
  private typed = false;
  private found: Found[] = [];

  private body: Body | null = null;
  private bodyFailed = false;
  private leaves: Leaf[] = leavesOf(null);
  private whole = false;
  private turns = new Map<Page, Turn>();
  private view: LeafView<Leaf> | null = null;
  private list: ListView | null = null;
  private box: Layout | null = null;
  /** Set until the open entry has been brought into its list's view. */
  private find = true;
  private wheel = new PageWheel((d) => this.turn(d));
  private built = false;
  /** The item under the mouse: NEI's keys act on it. */
  private item: string | null = null;
  private nei = false;

  constructor(parent: Screen | null, args: readonly string[] = [], kept: Kept = { start: false, search: '' }) {
    super(parent);
    this.args = [...args];
    this.start = kept.start;
    this.field.watermark = 'Search entries and items...';
    this.field.text = kept.search;
    this.field.onChange = () => {
      this.typed = this.searching;
      tops.delete('found');
      this.host.refresh();
    };
    this.field.onEnter = () => {
      if (this.searching && this.found.length === 1) this.open(this.found[0].entry);
    };
    if (lexica) this.arrive(lexica);
    else void this.load();
  }

  private async load() {
    try {
      this.arrive(await loadLexica());
    } catch (e) {
      console.warn(`${NAME}:`, e);
      this.failed = true;
    }
    this.update();
  }

  private arrive(book: Book) {
    this.book = book;
    this.place = placeOf(book, this.args);
    this.listed = this.start ? null : this.place.cat;
    void loadItemKeys().then(invalidate);
    if (this.place.entry) void this.loadPages();
  }

  private async loadPages() {
    this.bodyFailed = false;
    try {
      this.body = await loadBody(this.book!, this.place.entry!);
      this.leaves = leavesOf(this.body);
      this.place.page = this.leaves[leafAt(this.leaves, this.place.page)].number;
    } catch (e) {
      console.warn(`${NAME}:`, e);
      this.bodyFailed = true;
    }
    this.update();
  }

  /** Something has loaded; another screen may be open by now. */
  private update() {
    if (this.host?.screen !== this) return;
    this.host.refresh();
    this.host.notify(this);
  }

  route() {
    return ['#/lexica', ...(this.book ? argsOf(this.book, this.place) : this.args).map(encodeURIComponent)].join('/');
  }
  title() {
    const { cat, entry } = this.place;
    return entry?.plain ?? (this.book && cat !== null ? `${this.book.categories[cat].name} · ${NAME}` : NAME);
  }

  // ---------------------------------------------------------------- going places

  private get searching() {
    return this.field.text.trim() !== '';
  }

  private go(place: Place, kept: Kept) {
    this.field.unfocus();
    this.host.show(new LexicaScreen(this, argsOf(this.book!, place), kept));
  }
  private open(entry: Entry) {
    if (entry === this.place.entry) return this.turnTo(0);
    this.go({ cat: entry.cat, entry, page: 0 }, { start: this.listed === null, search: this.field.text });
  }
  private category(cat: number | null) {
    if (this.place.entry || cat !== this.place.cat) return this.go({ cat, entry: null, page: 0 }, { start: false, search: '' });
    this.clear();
  }
  private clear() {
    this.typed = false;
    this.field.setText('');
    this.host.refresh();
  }

  /** From a page alone to the list it is in, from a category to the front: back where that is the way here. */
  private up() {
    const cat = this.place.entry ? this.listed : null;
    let s: Screen | null = this.parent, n = 1;
    for (; s instanceof LexicaScreen && s.place.entry; s = s.parent) n++;
    if (s instanceof LexicaScreen && (this.place.entry ? s.listed === cat || s.searching : s.place.cat === null)) {
      for (; n > 0; n--) this.host.back();
      return;
    }
    this.host.show(new LexicaScreen(this.parent, argsOf(this.book!, { cat, entry: null, page: 0 })), false);
  }

  /** Whether another place is one step from this one, when the browser goes forward to it. */
  leadsTo(to: Place) {
    return this.book !== null && !this.place.entry && (this.place.cat === null || (!!to.entry && this.place.cat === to.cat));
  }
  get listsStart() {
    return this.listed === null;
  }

  private get leaf() {
    return leafAt(this.leaves, this.place.page);
  }
  private turnTo(i: number) {
    const to = this.leaves[i];
    if (!to || !this.place.entry || to.number === this.place.page) return;
    this.place.page = to.number;
    this.view = null;
    this.host.refresh();
    this.host.notify(this);
  }
  private turn(d: number) {
    this.turnTo(this.leaf + d);
  }

  /** The categories for the phone's side menu. */
  menuRows(): MenuRow[] {
    if (!this.book) return [];
    const row = (cat: number | null, key: string | null, name: string): MenuRow => ({
      name, here: cat === this.place.cat, icon: (gfx, x, y) => drawCategory(gfx, key, x, y, 12), pick: () => this.category(cat),
    });
    return [row(null, null, START), ...this.book.categories.map((c, i) => row(i, c.key, c.name))];
  }

  // ---------------------------------------------------------------- building

  build() {
    const { book, place } = this;
    const phone = isPhone();
    this.built = itemsReady;
    const credit = (w: number) => creditLines(creditOf(book), w, stringWidth);
    const cats = 32 + Math.max(110, ...(book?.categories ?? []).map((c) => stringWidth(c.name)));
    const box = (this.box = layoutOf(this.width, this.height, { phone, open: !!place.entry, cats, foot: (w) => credit(w).length * 10 + 3 }));
    const { frame, head } = box;
    const key = book && place.cat !== null ? book.categories[place.cat].key : null;
    this.root.add(new Paint(rect(frame), (gfx) => drawFrame(gfx, frame, head, key)));
    if (!book) {
      return addMessage(this.root, rect(frame), this.failed ? `The ${NAME} could not load.` : 'Loading...', this.failed ? () => {
        this.failed = false;
        this.host.refresh();
        void this.load();
      } : undefined);
    }
    if (box.foot) this.buildCredit(box.foot, credit(frame.w - 12));
    if (box.cats) this.buildList('categories', box.cats, 1, categoryColumn(book));
    if (box.list) this.buildIndex(book, box, box.list, phone);
    if (place.entry && box.page) this.buildPage(book, place.entry, box.page, box.bar!, phone);
    else if (box.page) this.buildEmpty(box.page, key);
    this.buildHead(book, box, key, phone);
  }

  private buildHead(book: Book, { frame, head, mode, page }: Layout, key: string | null, phone: boolean) {
    const { entry, cat } = this.place;
    const alone = mode === 'single' && !!entry;
    const y = frame.y + Math.floor((head - 12) / 2);
    let x = frame.x + 9;
    // Where there is no column of categories an arrow leads back to them.
    if (alone || (mode !== 'wide' && cat !== null)) {
      const r = new Rect(frame.x + 7, frame.y + 3, phone ? 26 : 20, head - 6);
      this.root.add(new Press(r, (gfx, mx, my) => drawArrow(gfx, r.rx, r.ry, r.rw, r.rh, false, contains(r, mx, my)), () => this.up(), alone ? 'Back to the list' : 'All categories'));
      x += r.rw + 4;
    }
    const end = page && !alone ? page.x : frame.x + frame.w - 9;
    const name = trim(alone ? entry!.plain : cat === null ? NAME : book.categories[cat].name, end - x - 18);
    this.root.add(new Paint(new Rect(x, frame.y, end - x, head), (gfx) => {
      if (alone) drawEntry(gfx, entry!, key!, x, y, 12);
      else drawCategory(gfx, key, x, y, 12);
      drawString(gfx, name, x + 17, y + 2, 0xffffffff, true);
    }));
    if (alone || !entry || !page) return;
    const own = trim(entry.plain, page.w - 32);
    this.root.add(new Paint(new Rect(page.x, frame.y, page.w, head), (gfx) => {
      drawEntry(gfx, entry, key!, page.x + 6, y, 12);
      drawString(gfx, own, page.x + 23, y + 2, 0xffffffff, true);
    }));
  }

  private buildCredit(foot: Box, lines: Run[][]) {
    lines.forEach((line, i) => {
      let x = foot.x + Math.floor((foot.w - line.reduce((n, r) => n + stringWidth(r.text), 0)) / 2);
      const y = foot.y + 2 + i * 10;
      for (const { text, link } of line) {
        const at = x, w = stringWidth(text);
        x += w;
        if (!link) this.root.add(new Paint(new Rect(at, y, w, 10), (gfx) => drawString(gfx, text, at, y, 0xff8a968e)));
        else {
          const r = new Rect(at, y - 1, w, 11);
          this.root.add(new Press(r, (gfx, mx, my) => {
            drawString(gfx, text, at, y, 0xff8fc7ff);
            if (contains(r, mx, my)) gfx.fill(at, y + 8, w, 1, 0xff8fc7ff);
          }, () => void window.open(link, '_blank', 'noopener'), link));
        }
      }
    });
  }

  /** The search field, and under it the entries, or what was found. */
  private buildIndex(book: Book, box: Layout, at: Box, phone: boolean) {
    const strip = phone ? 24 : SEARCH_H;
    this.root.add(new Press(new Rect(at.x, at.y, at.w, strip), (gfx) => drawBar(gfx, { ...at, h: strip }), () => this.field.focus()));
    this.field.transform = new Rect(at.x + 2, at.y + Math.floor((strip - 16) / 2), at.w - 4, 16);
    this.root.add(this.field);
    this.found = this.searching ? searchBook(book, this.field.text, itemsReady ? neiName : () => undefined) : [];
    const rows = this.searching ? foundRows(book, this.found) : indexRows(book, this.listed, box.mode === 'wide');
    const id = this.searching ? 'found' : `${this.listed} ${box.mode}`;
    this.list = this.buildList(id, { ...at, y: at.y + strip, h: at.h - strip }, phone ? LIST_ZOOM : 1, rows);
    const here = rows.find((r) => r.t === 'entry' && r.entry === this.place.entry);
    if (this.find && here) {
      const { ry, rh } = this.list.window;
      if (here.y < ry || here.y + here.h > ry + rh) this.list.goTo(here.y - Math.floor((rh - here.h) / 2));
    }
    this.find = false;
  }

  private buildList(id: string, at: Box, zoom: number, rows: Row[]): ListView {
    this.root.add(new Paint(rect(at), (gfx) => drawGround(gfx, at)));
    const view = this.root.add(new ListView(rect(at), (y) => tops.set(id, y)));
    view.setZoom(zoom);
    const { cat, entry } = this.place;
    view.add(new RowsPanel(this.book!, rows, view, { cat, entry, category: (c) => this.category(c), open: (e) => this.open(e) }));
    view.goTo(tops.get(id) ?? 0);
    return view;
  }

  /** The page's place before an entry is picked. */
  private buildEmpty(at: Box, key: string | null) {
    const says = 'Pick an entry from the list.';
    this.root.add(new Paint(rect(at), (gfx) => {
      drawPlate(gfx, at);
      const y = at.y + Math.floor(at.h / 2) - 44, alpha = gfx.g.globalAlpha;
      gfx.g.globalAlpha = alpha * 0.14;
      drawCategory(gfx, key, at.x + Math.floor((at.w - 60) / 2), y, 60);
      gfx.g.globalAlpha = alpha;
      drawString(gfx, says, at.x + Math.floor((at.w - stringWidth(says)) / 2), y + 74, 0xffa7acb8);
    }));
  }

  private buildPage(book: Book, entry: Entry, at: Box, bar: Box, phone: boolean) {
    this.root.add(new Paint(rect(at), (gfx) => drawPlate(gfx, at)));
    const leaf = this.leaves[this.leaf], top = this.view?.leaf === leaf ? this.view.getScrollY() : 0;
    const view = this.root.add(new LeafView(rect(at), leaf, (d) => this.turn(d)));
    view.setZoom(phone ? PAGE_ZOOM : 1);
    const env: PageEnv = {
      book, entry, body: this.body, failed: this.bodyFailed, whole: this.whole, turns: this.turns, width: leafWidth(view), accent: accentOf(book.categories[entry.cat].key),
      showWhole: () => {
        this.whole = true;
        this.host.refresh();
      },
      retry: () => {
        void this.loadPages();
        this.host.refresh();
      },
    };
    view.add(new LeafPanel(blocksOf(leaf, env), view, useHit, (hit) => this.hover(hit)));
    view.setScrollY(top);
    this.view = view;

    const says = !this.body ? '' : leaf.number ? `Page ${leaf.number} of ${this.body.pages.length}` : `${this.body.pages.length} page${this.body.pages.length === 1 ? '' : 's'}`;
    this.root.add(new Paint(rect(bar), (gfx) => {
      drawBar(gfx, bar);
      drawString(gfx, says, bar.x + Math.floor((bar.w - stringWidth(says)) / 2), bar.y + Math.floor((bar.h - 8) / 2), 0xffc9d2cb);
    }));
    const h = bar.h - 6, w = h * 2;
    for (const d of [-1, 1]) {
      if (!this.leaves[this.leaf + d]) continue;
      const r = new Rect(d < 0 ? bar.x + 3 : bar.x + bar.w - 3 - w, bar.y + 3, w, h);
      this.root.add(new Press(r, (gfx, mx, my) => drawArrow(gfx, r.rx, r.ry, r.rw, r.rh, d > 0, contains(r, mx, my)), () => this.turn(d)));
    }
  }

  // ---------------------------------------------------------------- drawing

  draw(gfx: Gfx, mx: number, my: number) {
    super.draw(gfx, mx, my);
    // The items' names have loaded: lay everything out again, but not under a finger.
    if (this.book && this.built !== itemsReady && !mouseButtons[0]) this.host.refresh();
  }

  tooltip(mx: number, my: number): Tooltip {
    this.item = null;
    this.nei = false;
    return super.tooltip(mx, my);
  }
  private hover(hit: Hit): Tooltip {
    const { tip, nei, item } = hitTip(hit);
    this.nei = nei;
    this.item = item;
    return tip;
  }
  drawTooltip(gfx: Gfx, lines: (string | TipLine)[], mx: number, my: number) {
    if (this.nei) drawMultilineTip(gfx, lines, mx + 12, my - 12, this.width, this.height);
    else drawTip(gfx, lines, mx, my, this.width, this.height);
  }

  // ---------------------------------------------------------------- input

  scroll(mx: number, my: number, d: number) {
    const page = this.place.entry && this.box?.page;
    if (page && mx >= page.x && mx < page.x + page.w && my >= page.y) return this.wheel.scroll(this.view ? [this.view] : [], mx, my, d);
    return super.scroll(mx, my, d);
  }

  key(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return super.key(e);
    const k = e.key.toLowerCase();
    if (this.item && itemKey(this.item, e)) return true;
    if (this.item && k === 'g') {
      itemLookup.guide(this.item);
      return true;
    }
    if (k === 'escape' && this.typed) {
      this.clear();
      return true;
    }
    const open = !!this.place.entry;
    if (open && (k === 'arrowleft' || k === 'pageup')) this.turn(-1);
    else if (open && (k === 'arrowright' || k === 'pagedown')) this.turn(1);
    else if (open && k === 'home') this.turnTo(0);
    else if (open && k === 'end') this.turnTo(this.leaves.length - 1);
    else if (k === 'arrowup' || k === 'arrowdown') {
      const v = open ? this.view : this.list;
      v?.setScrollY(Math.max(0, Math.min(v.scrollBounds.rh, v.getScrollY() + (k === 'arrowup' ? -24 : 24))));
      invalidate();
    } else return super.key(e);
    return true;
  }
}

const rect = ({ x, y, w, h }: Box) => new Rect(x, y, w, h);

/** The screen for an address: over the list it was opened from when that is open already, else over `under`. */
export function lexicaAt(from: Screen | null, under: () => Screen, args: readonly string[]): Screen {
  const at = lexica && placeOf(lexica, args);
  for (let s = from; s && at && (at.entry || at.cat !== null); s = s.parent) {
    if (s instanceof LexicaScreen && s.leadsTo(at)) return new LexicaScreen(s, args, { start: !!at.entry && s.listsStart && lexica!.start.includes(at.entry), search: '' });
  }
  return new LexicaScreen(under(), args);
}
