// The Lexica Botania: its categories and entries beside the open page, or one after the other where there is no room
// for both. Loaded when its tab is first opened (main.ts).

import { isLexica, otherBook } from '../books.ts';
import { Screen } from '../gui/screen.ts';
import { contains, keys, mouseButtons, pointer, Rect, type Gfx, type TipLine, type Tooltip } from '../gui/core.ts';
import { PanelTextField } from '../gui/textfield.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { dataUrl } from '../gui/assets.ts';
import { invalidate } from '../gui/frame.ts';
import { itemLookup } from '../gui/widgets.ts';
import { drawMultilineTip } from '../nei/draw.ts';
import { itemsReady, loadItemKeys, neiName } from '../itemKeys.ts';
import { isPhone, type MenuRow } from '../phoneMenu.ts';
import { artsReady } from '../book/art.ts';
import { hitTip, itemKey, useHit } from '../book/items.ts';
import { LeafPanel, LeafView, leafWidth, PageWheel, type Hit } from '../book/leaf.ts';
import { addMark, creditsRow } from '../book/credits.ts';
import { addMessage, drawTip, Paint, Press, trim } from '../book/parts.ts';
import type { Turn } from '../book/recipe.ts';
import { creditsOf } from './credits.ts';
import { accentOf, arrowsOf, BAR, drawBack, drawBook, drawBow, drawCategory, drawEntry, drawLens, drawRibbon, INK, PAPER, RIBBON_H, RIBBON_INK } from './art.ts';
import { lexica, loadBody, loadIndex, loadLexica } from './data.ts';
import { layoutOf, type Box, type Layout } from './layout.ts';
import { ListView, RowsPanel } from './lists.ts';
import { argsOf, entryOf, placeOf, searchBook, type Book, type Category, type Entry, type Found, type Place } from './model.ts';
import { blocksOf, lieOf, picturesFor, type PageEnv } from './page.ts';
import { leafAt, leavesOf, type Body, type Leaf, type Page } from './pages.ts';
import { categoryColumn, foundRows, indexRows, START, type Row } from './rows.ts';
import { PanelButton } from '../gui/widgets.ts';
import { highlight } from '../screens/editor/textEditor.ts';
import { addEditsLink, editsRow } from '../screens/bookEdits.ts';
import { describers } from '../edit/bookEdits.ts';
import { bookSession, canEditBook } from '../edit/mode.ts';
import { loadEditData, type LexicaEdit } from '../edit/editData.ts';
import { loadRaw } from '../edit/raw.ts';
import { langValue } from '../edit/lang.ts';
import { editAt, placeId, placesOf, slotName, whereOf, type Where } from './editing.ts';

describers.set('lexica', async () => {
  const [data, book] = await Promise.all([loadEditData('lexica'), loadIndex()]);
  const places = data ? placesOf(data) : new Map<string, { entry: string; slot: string }[]>();
  return (e) => {
    const p = places.get(placeId(e))?.[0], entry = p && book.byKey.get(p.entry);
    return entry ? { group: entry.plain, part: slotName(p.slot) } : { group: e.key ?? e.path, part: '' };
  };
});

/** The text being changed on the open page. */
interface Editing {
  slot: string;
  leaf: number;
  where: Where;
  /** The value in the lang file at its ref; null until loaded. */
  base: string | null;
  error: string;
  field: PanelTextField;
}

const NAME = 'Lexica Botania';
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
  /** The pages whose pictures were waited for. */
  private waited = new Set<Leaf>();
  private view: LeafView<Leaf> | null = null;
  private list: ListView | null = null;
  private box: Layout | null = null;
  /** Set until the open entry has been brought into its list's view. */
  private find = true;
  private wheel = new PageWheel((d) => this.turn(d));
  private built = false;
  /** The item under the mouse: NEI's keys act on it. */
  private item: string | null = null;
  /** The item whose box a resting finger opened. */
  private held: string | null = null;
  private nei = false;
  private editData: LexicaEdit | null = null;
  private editing: Editing | null = null;

  constructor(parent: Screen | null, args: readonly string[] = [], kept: Kept = { start: false, search: '' }) {
    super(parent);
    this.args = [...args];
    this.start = kept.start;
    this.field.watermark = 'Search entries and items...';
    this.field.background = false;
    this.field.colors = { text: INK.text, watermark: INK.dim };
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
    if (canEditBook('lexica')) {
      void Promise.all([loadEditData('lexica'), bookSession('lexica').load()]).then(([d]) => {
        this.editData = d;
        this.update();
      });
    }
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
  shows(entry: string) {
    return this.place.entry?.key === entry;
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
    this.closeEdit();
    this.host.refresh();
    this.host.notify(this);
  }
  private turn(d: number) {
    this.turnTo(this.leaf + d);
  }

  /** For the phone's side menu: the categories, and the credits. */
  menuRows(): MenuRow[] {
    if (!this.book) return [];
    const { book } = this;
    const row = (cat: number | null, name: string): MenuRow => ({
      name, here: cat === this.place.cat, pick: () => this.category(cat),
      icon(gfx, x, y) {
        // The icons are made for the book's paper; the menu is dark.
        gfx.fill(x - 2, y - 2, 16, 16, 0xff000000 | PAPER);
        drawCategory(gfx, book, cat === null ? null : book.categories[cat], x - 1, y - 1, 14);
      },
    });
    return [row(null, START), ...book.categories.map((c, i) => row(i, c.name)), ...(this.canEdit ? [editsRow(this, 'lexica')] : []), creditsRow(this, this.credits)];
  }
  private credits = () => creditsOf(this.book, this.place.entry, new URL(dataUrl('books/lexica/NOTICE.txt'), location.href).href);

  // ---------------------------------------------------------------- building

  build() {
    this.buildBook();
    if (this.canEdit) addEditsLink(this, 'lexica');
    addMark(this, this.credits);
  }
  private buildBook() {
    const { book, place } = this;
    const phone = isPhone();
    this.built = itemsReady;
    const cats = 32 + Math.max(110, ...(book?.categories ?? []).map((c) => stringWidth(c.name)));
    const box = (this.box = layoutOf(this.width, this.height, { phone, open: !!place.entry, cats }));
    const { frame, leaves } = box;
    this.root.add(new Paint(rect(frame), (gfx) => drawBook(gfx, book, box)));
    if (!book) {
      return addMessage(this.root, rect(leaves[leaves.length - 1].box), this.failed ? `The ${NAME} could not load.` : 'Loading...', this.failed ? () => {
        this.failed = false;
        this.host.refresh();
        void this.load();
      } : undefined, INK);
    }
    const category = place.cat === null ? null : book.categories[place.cat];
    if (box.cats) {
      this.buildList('categories', box.cats, 1, categoryColumn(book));
      const { x, y, w, h } = box.cats;
      this.root.add(new Paint(rect(box.cats), (gfx) => gfx.fill(x + w + 1, y + 2, 1, h - 4, INK.line)));
    }
    if (box.list) this.buildIndex(book, box, box.list, phone);
    if (place.entry && box.page) this.buildPage(book, place.entry, box.page, box.bar!, phone);
    else if (box.page) this.buildEmpty(box.page, category);
    this.buildHead(book, box, category);
  }

  /** The ribbons: one with the name of the list, or of a page alone, and one over a page beside a list. */
  private buildHead(book: Book, { mode, ribbon: { x: left, y, most }, name: over }: Layout, category: Category | null) {
    const { entry } = this.place;
    const alone = mode === 'single' && !!entry;
    // Where there is no column of categories an arrow leads back to them.
    const back = alone || (mode !== 'wide' && category !== null);
    const x = left + (back ? 32 : 11), POINT = 14;
    const name = trim(alone ? entry!.plain : category?.name ?? NAME, most - (x - left) - 20 - POINT), w = x - left + 20 + stringWidth(name) + POINT;
    this.root.add(new Paint(new Rect(left, y, w, RIBBON_H), (gfx) => {
      drawRibbon(gfx, book, left, y, w);
      // Some icons are as green as the ribbon.
      gfx.fill(x - 1, y + 3, 18, 18, 0xff000000 | PAPER);
      if (alone) drawEntry(gfx, entry!, category!.key, x, y + 4, 16);
      else drawCategory(gfx, book, category, x, y + 4, 16);
      drawString(gfx, name, x + 20, y + 8, RIBBON_INK);
    }));
    if (back) {
      const r = new Rect(left, y - 2, 31, RIBBON_H + 5);
      this.root.add(new Press(r, (gfx, mx, my) => drawBack(gfx, book, left + 10, y + 7, contains(r, mx, my)), () => this.up(), alone ? 'Back to the list' : 'All categories'));
    }
    if (!over || !entry) return;
    const own = trim(entry.plain, over.w - 24), bow = stringWidth(own) + 20, at = over.x + Math.floor((over.w - bow) / 2);
    this.root.add(new Paint(new Rect(at, over.y, bow, over.h), (gfx) => {
      drawBow(gfx, book, at, over.y, bow);
      drawString(gfx, own, at + 10, over.y + 2, RIBBON_INK);
    }));
  }

  /** The search field, and under it the entries, or what was found. */
  private buildIndex(book: Book, box: Layout, at: Box, phone: boolean) {
    const strip = phone ? 24 : SEARCH_H;
    const y = at.y + Math.floor((strip - 16) / 2), w = at.w - 4;
    this.root.add(new Press(new Rect(at.x, at.y, at.w, strip), (gfx) => {
      gfx.fill(at.x, y, w, 16, INK.line);
      gfx.fill(at.x + 1, y + 1, w - 2, 14, this.field.focused ? 0xc0ffffff : 0x80ffffff);
      drawLens(gfx, book, at.x + w - 15, y + 2);
    }, () => this.field.focus()));
    this.field.transform = new Rect(at.x, y, w - 17, 16);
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
    const view = this.root.add(new ListView(rect(at), (y) => tops.set(id, y)));
    view.setZoom(zoom);
    const { cat, entry } = this.place;
    view.add(new RowsPanel(this.book!, rows, view, { cat, entry, category: (c) => this.category(c), open: (e) => this.open(e) }));
    view.goTo(tops.get(id) ?? 0);
    return view;
  }

  /** The page's place before an entry is picked. */
  private buildEmpty(at: Box, category: Category | null) {
    const says = 'Pick an entry from the list.';
    this.root.add(new Paint(rect(at), (gfx) => {
      const y = at.y + Math.floor(at.h / 2) - 44, alpha = gfx.g.globalAlpha;
      gfx.g.globalAlpha = alpha * 0.45;
      drawCategory(gfx, this.book, category, at.x + Math.floor((at.w - 64) / 2), y, 64);
      gfx.g.globalAlpha = alpha;
      drawString(gfx, says, at.x + Math.floor((at.w - stringWidth(says)) / 2), y + 76, INK.dim);
    }));
  }

  /** Whether a page can show: with its pictures, or without those that take too long. */
  private hasPictures(leaf: Leaf): boolean {
    if (this.waited.has(leaf)) return true;
    const files = picturesFor(leaf, this.book!), wait = artsReady(files, leaf.page?.pic ? 4000 : 1500);
    void wait?.then(() => {
      this.waited.add(leaf);
      this.update();
      void artsReady(files, 60000)?.then(() => this.update());
    });
    return !wait;
  }

  private buildPage(book: Book, entry: Entry, page: Box, bar: Box, phone: boolean) {
    const leaf = this.leaves[this.leaf], top = this.view?.leaf === leaf ? this.view.getScrollY() : 0;
    const editing = this.editing?.leaf === leaf.number ? this.editing : null;
    const at = editing ? this.buildEditor(editing, page) : page;
    const view = this.root.add(new LeafView(rect(at), leaf, (d) => this.turn(d))), zoom = phone ? PAGE_ZOOM : 1;
    view.setZoom(zoom);
    view.bar = BAR;
    const ready = this.hasPictures(leaf), lie = lieOf(leaf, book), other = otherBook.ofLexica(entry.research);
    const env: PageEnv = {
      book, entry, body: this.body, failed: this.bodyFailed, whole: this.whole, turns: this.turns, accent: accentOf(book.categories[entry.cat].key), ink: INK, arrow: arrowsOf(book),
      width: leafWidth(view, lie.pad), height: Math.floor(at.h / zoom) - lie.pad * 2, scale: this.host.scale * zoom,
      showWhole: () => {
        this.whole = true;
        this.host.refresh();
      },
      retry: () => {
        void this.loadPages();
        this.host.refresh();
      },
      other: other && { title: other.title, press: () => other.open(this) },
      edit: this.pageEdit(entry),
    };
    const paint = () => {
      view.children = [];
      view.add(new LeafPanel(ready ? blocksOf(leaf, env) : [], view, (hit, b) => this.use(hit, b), (hit) => this.hover(hit), ready ? lie : {}));
    };
    paint();
    view.setScrollY(top);
    this.view = view;
    if (editing) editing.field.onChange = (s) => {
      this.store(editing, s);
      paint();
    };

    const says = !this.body ? '' : leaf.number ? `Page ${leaf.number} of ${this.body.pages.length}` : `${this.body.pages.length} page${this.body.pages.length === 1 ? '' : 's'}`;
    this.root.add(new Paint(rect(bar), (gfx) => drawString(gfx, says, bar.x + Math.floor((bar.w - stringWidth(says)) / 2), bar.y + Math.floor((bar.h - 8) / 2) + 1, INK.dim)));
    const h = bar.h - 2, w = phone ? 48 : 26;
    for (const d of [-1, 1]) {
      if (!this.leaves[this.leaf + d]) continue;
      const r = new Rect(d < 0 ? bar.x + 1 : bar.x + bar.w - 1 - w, bar.y + 1, w, h);
      this.root.add(new Press(r, (gfx, mx, my) => env.arrow!(gfx, r.rx, r.ry, r.rw, r.rh, d > 0, contains(r, mx, my)), () => this.turn(d)));
    }
  }

  // ---------------------------------------------------------------- editing (dev only)

  private get canEdit() {
    return canEditBook('lexica') && !!this.editData;
  }
  private pageEdit(entry: Entry) {
    if (!this.canEdit) return null;
    const session = bookSession('lexica'), where = (slot: string) => whereOf(this.editData, entry.key, slot);
    const edited = (slot: string) => {
      const w = where(slot);
      return w && session.find({ repo: w.file.repo, path: w.file.path, key: w.key });
    };
    return {
      can: (slot: string) => !!where(slot),
      changed: (slot: string) => !!edited(slot),
      say: (slot: string, shown: string | undefined) => edited(slot)?.text ?? shown,
      open: (slot: string) => this.openEdit(slot),
      editing: this.editing?.slot,
    };
  }
  private openEdit(slot: string) {
    const where = this.place.entry && whereOf(this.editData, this.place.entry.key, slot);
    if (!where) return;
    const field = new PanelTextField(new Rect(0, 0, 0, 0));
    field.wrap = true;
    field.displayFormatter = highlight;
    field.background = false;
    field.colors = { text: INK.text, watermark: INK.dim };
    const e: Editing = (this.editing = { slot, leaf: this.leaves[this.leaf].number, where, base: null, error: '', field });
    this.host.refresh();
    loadRaw(where.file.repo, where.file.ref, where.file.path).then((text) => {
      const base = langValue(text, where.key);
      if (base === null) throw new Error(`${where.key} is not in ${where.file.path} at ${where.file.ref}`);
      e.base = base;
      field.setText(bookSession('lexica').find({ repo: where.file.repo, path: where.file.path, key: where.key })?.text ?? base);
      if (this.editing === e) queueMicrotask(() => {
        field.focus();
        field.setSelection(field.text.length, field.text.length);
      });
    }, (err: Error) => (e.error = err.message)).finally(() => this.editing === e && this.update());
  }
  private store(e: Editing, text: string) {
    if (e.base === null) return;
    void bookSession('lexica').set(editAt(e.where, e.base, text.replace(/\r?\n/g, '<br>')));
  }
  private closeEdit() {
    this.editing?.field.unfocus();
    this.editing = null;
  }
  /** The field over the page, and what is left of the page under it. */
  private buildEditor(e: Editing, page: Box): Box {
    const h = Math.max(70, Math.floor(page.h * 0.4)), y = page.y + h - 18;
    if (e.base === null) {
      addMessage(this.root, new Rect(page.x, page.y, page.w, h - 20), e.error || 'Loading...', e.error ? () => this.openEdit(e.slot) : undefined, INK);
    } else {
      const r = (e.field.transform = new Rect(page.x, page.y + 2, page.w - 4, h - 24));
      this.root.add(new Paint(r, (gfx) => {
        gfx.fill(r.rx, r.ry, r.rw, r.rh, INK.line);
        gfx.fill(r.rx + 1, r.ry + 1, r.rw - 2, r.rh - 2, e.field.focused ? 0xc0ffffff : 0x80ffffff);
      }));
      this.root.add(e.field);
    }
    this.root.add(new PanelButton(new Rect(page.x, y, 60, 16), { text: 'Done', onClick: () => {
      this.closeEdit();
      this.host.refresh();
    } }));
    this.root.add(new PanelButton(new Rect(page.x + 64, y, 60, 16), { text: 'Revert', active: e.base !== null, onClick: () => {
      e.field.setText(e.base!);
      void bookSession('lexica').revert({ repo: e.where.file.repo, path: e.where.file.path, key: e.where.key });
      this.host.refresh();
    } }));
    return { ...page, y: page.y + h, h: page.h - h };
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
    const { tip, nei, item } = hitTip(hit, (key) => (this.leadOf(key) ? [pointer.touch ? '§8Tap it now: its entry' : '§8Shift+click: its entry'] : []));
    this.nei = nei;
    this.item = item;
    return tip;
  }
  /** The entry of an item, unless it is the one that is open. */
  private leadOf(item: string) {
    const to = entryOf(this.book!, item);
    return to && to.entry !== this.place.entry ? to : null;
  }
  /** A click goes to NEI; as in the game Shift leads to the item's entry. A finger has that on the item whose box it has just opened. */
  private use(hit: Hit, b: number): boolean {
    const to = hit.item && b === 0 && (keys.shift || (pointer.touch && this.held === hit.item)) ? this.leadOf(hit.item) : null;
    if (!to) return useHit(hit, b);
    this.go({ cat: to.entry.cat, entry: to.entry, page: to.page }, { start: false, search: '' });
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

  // ---------------------------------------------------------------- input

  scroll(mx: number, my: number, d: number) {
    const page = !this.popup && this.place.entry && this.box?.page;
    if (page && mx >= page.x && mx < page.x + page.w && my >= page.y) return this.wheel.scroll(this.view ? [this.view] : [], mx, my, d);
    return super.scroll(mx, my, d);
  }

  key(e: KeyboardEvent) {
    if (this.popup || e.ctrlKey || e.metaKey || e.altKey) return super.key(e);
    const k = e.key.toLowerCase();
    if (this.editing && k === 'escape') {
      this.closeEdit();
      this.host.refresh();
      return true;
    }
    if (this.item && itemKey(this.item, e)) return true;
    if (this.item && k === 'g') {
      if (isLexica(this.item)) this.category(null);
      else itemLookup.guide(this.item);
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

/** Opens an entry over another tab's screen, which Back returns to; without a key the book. */
export async function openEntry(from: Screen, key: string, page: number) {
  const book = await loadIndex().catch(() => null);
  if (from.host.screen === from) from.host.show(new LexicaScreen(from, book && key ? argsOf(book, placeOf(book, ['', key, String(page)])) : []));
}
/** The same for an item; nothing happens without an entry. */
export async function openItem(from: Screen, item: string) {
  const to = entryOf(await loadIndex(), item);
  if (to && !(from instanceof LexicaScreen && from.shows(to.entry.key))) await openEntry(from, to.entry.key, to.page);
}

/** The screen for an address: over the list it was opened from when that is open already, else over `under`. */
export function lexicaAt(from: Screen | null, under: () => Screen, args: readonly string[]): Screen {
  const at = lexica && placeOf(lexica, args);
  for (let s = from; s && at && (at.entry || at.cat !== null); s = s.parent) {
    if (s instanceof LexicaScreen && s.leadsTo(at)) return new LexicaScreen(s, args, { start: !!at.entry && s.listsStart && lexica!.start.includes(at.entry), search: '' });
  }
  return new LexicaScreen(under(), args);
}
