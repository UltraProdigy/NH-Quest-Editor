// An entry's pages: our own book, open over the map. Two pages side by side where there is room for them.

import { isThaumonomicon } from '../books.ts';
import { Screen } from '../gui/screen.ts';
import { contains, mouseButtons, Rect, type Gfx, type TipLine, type Tooltip } from '../gui/core.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { invalidate } from '../gui/frame.ts';
import { itemLookup } from '../gui/widgets.ts';
import { stackTip } from '../guide/recipeBox.ts';
import { itemIndexOf, itemTooltipLines } from '../nei/data.ts';
import { drawMultilineTip, LINESPACE } from '../nei/draw.ts';
import { itemsReady, loadItemKeys } from '../itemKeys.ts';
import { isPhone, type MenuRow } from '../phoneMenu.ts';
import { accentOf, drawArrow, drawBook, drawClose, drawIcon, drawTabIcon } from './art.ts';
import { loadBody } from './data.ts';
import { LeafPanel, LeafView, leafWidth, text, type Block, type Hit, type PageEnv, type Turn } from './leaf.ts';
import { argsOf, type Book, type Entry } from './model.ts';
import { loadAspects } from './neiRecipes.ts';
import { openingPage } from './opening.ts';
import { leafAt, leavesOf, openAt, turned, type Body, type Leaf, type Page } from './pages.ts';
import { drawTip, Paint, Press, tipOf, trim } from './parts.ts';
import { knownOf, recipePage } from './recipePage.ts';
import type { ThaumScreen } from './screen.ts';

/** Room (GUI pixels) from which two pages show, the widest a page gets, and the tallest. */
const PAIR = 340, PAGE_W = 236, BOOK_H = 320;
/** Text for reading is larger on phones. */
const PHONE_ZOOM = 1.6;
/** Milliseconds the wheel rests before it turns a page: after the end of a page that scrolls, and after a turn. */
const REST = 300, PACE = 150;

/** What a page shows; a kind of page that is new here gets its drawing in this place. */
function blocksOf(leaf: Leaf, env: PageEnv): Block[] {
  try {
    return leaf.page ? recipePage(leaf.page, env) : openingPage(env);
  } catch (e) {
    console.error('Thaumonomicon page:', env.entry.key, leaf.number, e);
    return [text('This page can\'t be shown.', env)];
  }
}

export class BookScreen extends Screen {
  useMargins = false;
  private map: ThaumScreen;
  private book: Book;
  private entry: Entry;
  /** The page at the left, by the game's number; 0 is the opening page. */
  private page: number;
  private body: Body | null = null;
  private failed = false;
  private leaves: Leaf[] = leavesOf(null);
  private paired = false;
  private views: LeafView[] = [];
  /** How far each leaf is scrolled, for when the screen is built again. */
  private tops = new Map<Leaf, number>();
  private whole = new Set<string>();
  private built = '';
  private wheel = { at: -1e9, rest: 0 };
  /** The item under the mouse: NEI's keys act on it. */
  private item: string | null = null;
  /** Whether the tooltip is one of NEI's. */
  private nei = false;
  private turns = new Map<Page, Turn>();

  constructor(parent: Screen, map: ThaumScreen, book: Book, entry: Entry, page = 0) {
    super(parent);
    this.map = map;
    this.book = book;
    this.entry = entry;
    this.page = page;
    void Promise.all([loadItemKeys(), loadAspects(book)]).then(invalidate);
    void this.load();
  }

  private async load() {
    this.failed = false;
    try {
      this.body = await loadBody(this.book, this.entry);
      this.leaves = leavesOf(this.body);
      this.page = this.leaves[leafAt(this.leaves, this.page)].number;
    } catch (e) {
      console.warn('Thaumonomicon:', e);
      this.failed = true;
    }
    // Something else may be open by now.
    if (this.host?.screen !== this) return;
    this.host.refresh();
    this.host.notify(this);
  }

  route() {
    return ['#/thaumonomicon', ...argsOf(this.book, { tab: this.entry.tab, entry: this.entry, page: this.page }).map(encodeURIComponent)].join('/');
  }
  title() {
    return this.entry.plain;
  }

  // ---------------------------------------------------------------- going places

  private get leaf() {
    return leafAt(this.leaves, this.page);
  }

  private turnTo(i: number | null) {
    if (i === null || !this.leaves[i] || this.leaves[i].number === this.page) return;
    this.page = this.leaves[i].number;
    this.views = [];
    this.tops.clear();
    this.host.refresh();
    this.host.notify(this);
  }
  private turn(d: number) {
    this.turnTo(turned(this.leaves.length, this.leaf, d, this.paired));
  }

  /** The first of the books open over each other: a link opens an entry over the one it is in. */
  private get first(): BookScreen {
    return this.parent instanceof BookScreen && this.parent.map === this.map ? this.parent.first : this;
  }

  /** Back to the map, also from an entry that a link opened. */
  private close() {
    this.map.mark(this.entry);
    const { host, first, map } = this;
    while (host.screen !== first && host.screen?.parent) host.back();
    if (first.parent === map) return host.back();
    // Opened from NEI or a quest: the map takes the book's place.
    map.parent = first.parent;
    host.show(map, false);
  }

  /** Escape: to the map, or back to where the book was opened from. */
  private leave() {
    if (this.first.parent === this.map) this.close();
    else this.host.back();
  }

  /** The tabs for the phone's side menu. */
  menuRows(): MenuRow[] {
    return this.map.menuRows().map((r) => ({
      ...r, pick: () => {
        this.close();
        r.pick();
      },
    }));
  }

  // ---------------------------------------------------------------- building

  private env(width: number): PageEnv {
    const { book, entry, body, failed, whole, turns } = this;
    return {
      book, entry, body, failed, whole, turns, width, accent: accentOf(book.tabs[entry.tab].key),
      open: (e) => this.host.show(new BookScreen(this, this.map, book, e)),
      retry: () => {
        void this.load();
        this.host.refresh();
      },
      tip: (e) => tipOf(book, e, entry.tab),
      refresh: () => this.host.refresh(),
    };
  }

  /** What the pages open now depend on besides the entry. */
  private known() {
    return [itemsReady, ...this.shown().map((l) => knownOf(l.page))].join();
  }
  private shown(): Leaf[] {
    const i = openAt(this.leaf, this.paired);
    return this.leaves.slice(i, i + (this.paired ? 2 : 1));
  }

  build() {
    const W = this.width, H = this.height;
    const phone = isPhone();
    this.map.host = this.host;
    if (!this.built || this.map.width !== W || this.map.height !== H) this.map.layout(W, H);

    const margin = phone ? 2 : 10, bar = phone ? 28 : 22;
    const room = W - margin * 2;
    // Only an entry known to have nothing after its opening page gets a single one in a wide window.
    this.paired = !phone && room >= PAIR && !(this.body && this.leaves.length === 1);
    const zoom = phone ? PHONE_ZOOM : 1;
    const w = Math.min(room, this.paired ? PAGE_W * 2 + 18 : PAGE_W * zoom + 10);
    const h = Math.min(H - margin * 2, phone ? H : BOOK_H);
    const x = Math.floor((W - w) / 2), y = Math.floor((H - h) / 2);
    const plateW = this.paired ? Math.floor((w - 18) / 2) : w - 10;
    const plates = (this.paired ? [x + 5, x + w - 5 - plateW] : [x + 5]).map((px) => new Rect(px, y + bar + 2, plateW, h - bar * 2 - 4));
    const { key } = this.book.tabs[this.entry.tab];
    this.root.add(new Paint(new Rect(x, y, w, h), (gfx) => drawBook(gfx, x, y, w, h, bar, plates, key)));

    // ---- the pages
    for (const v of this.views) this.tops.set(v.leaf, v.getScrollY());
    const shown = this.shown();
    this.built = this.known();
    this.views = [];
    plates.forEach((plate, i) => {
      const leaf = shown[i];
      if (!leaf) {
        // Nothing follows here: the tab's sign, faintly.
        this.root.add(new Paint(plate, (gfx) => {
          const alpha = gfx.g.globalAlpha;
          gfx.g.globalAlpha = alpha * 0.1;
          drawTabIcon(gfx, key, plate.rx + Math.floor((plate.rw - 48) / 2), plate.ry + Math.floor((plate.rh - 48) / 2), 48);
          gfx.g.globalAlpha = alpha;
        }));
        return;
      }
      const view = this.root.add(new LeafView(new Rect(plate.rx + 1, plate.ry + 1, plate.rw - 2, plate.rh - 2), leaf, (d) => this.turn(d)));
      view.setZoom(zoom);
      view.add(new LeafPanel(blocksOf(leaf, this.env(leafWidth(view))), view, (hit, b) => this.use(hit, b), (hit) => this.hover(hit)));
      view.setScrollY(this.tops.get(leaf) ?? 0);
      this.views.push(view);
    });

    // ---- the bars over and under them
    const size = bar - 6;
    const shut = new Rect(x + w - size - 4, y + 3, size, size - 1);
    this.root.add(new Paint(new Rect(x, y, w, bar), (gfx) => {
      const ty = y + Math.floor((bar - 12) / 2);
      drawIcon(gfx, this.book, this.entry, x + 7, ty, 12);
      drawString(gfx, trim(this.entry.plain, w - size - 38), x + 24, ty + 2, 0xffffffff, true);
    }));
    this.root.add(new Press(shut, (gfx, mx, my) => drawClose(gfx, shut.rx, shut.ry, shut.rw, shut.rh, contains(shut, mx, my)), () => this.close(), 'Back to the map'));
    const says = this.pageText(shown);
    this.root.add(new Paint(new Rect(x, y + h - bar, w, bar), (gfx) => {
      drawString(gfx, says, x + Math.floor((w - stringWidth(says)) / 2), y + h - bar + Math.floor((bar - 8) / 2), 0xffc2c6d2);
    }));
    for (const d of [-1, 1]) {
      if (turned(this.leaves.length, this.leaf, d, this.paired) === null) continue;
      const wide = size * 2;
      const r = new Rect(d < 0 ? x + 5 : x + w - 5 - wide, y + h - bar + 3, wide, size - 1);
      this.root.add(new Press(r, (gfx, mx, my) => drawArrow(gfx, r.rx, r.ry, r.rw, r.rh, d > 0, contains(r, mx, my)), () => this.turn(d)));
    }
  }

  private pageText(shown: Leaf[]): string {
    if (!this.body) return '';
    const numbers = shown.map((l) => l.number).filter(Boolean);
    if (!numbers.length) return '';
    return `Page${numbers.length > 1 ? 's' : ''} ${numbers.join(' and ')} of ${this.body.pages.length}`;
  }

  // ---------------------------------------------------------------- drawing

  draw(gfx: Gfx, mx: number, my: number) {
    this.map.draw(gfx, -1, -1);
    gfx.fill(0, 0, this.width, this.height, 0xa0101014);
    super.draw(gfx, mx, my);
    // A recipe or the items' names have loaded: lay the pages out again, but not under a finger.
    if (this.known() !== this.built && !mouseButtons[0]) this.host.refresh();
  }

  tooltip(mx: number, my: number): Tooltip {
    this.item = null;
    this.nei = false;
    return super.tooltip(mx, my);
  }
  private hover(hit: Hit): Tooltip {
    this.nei = !!hit.stack;
    if (hit.stack) {
      this.item = hit.item ?? null;
      return stackTip(hit.stack, []);
    }
    const i = hit.item === undefined ? undefined : itemIndexOf(hit.item);
    if (i === undefined) return hit.tip ?? null;
    this.item = hit.item!;
    const lines = itemTooltipLines(i);
    lines[0] += LINESPACE;
    return lines;
  }
  drawTooltip(gfx: Gfx, lines: (string | TipLine)[], mx: number, my: number) {
    if (this.item || this.nei) drawMultilineTip(gfx, lines, mx + 12, my - 12, this.width, this.height);
    else drawTip(gfx, lines, mx, my, this.width, this.height);
  }

  // ---------------------------------------------------------------- input

  private use(hit: Hit, b: number): boolean {
    if (hit.item) itemLookup.open(hit.item, b === 1 ? 'usage' : 'recipe');
    else if (hit.press && b === 0) hit.press();
    else return false;
    return true;
  }

  /** The wheel scrolls a page that doesn't fit, then turns. */
  scroll(mx: number, my: number, d: number) {
    const now = performance.now();
    const waited = now - this.wheel.at;
    const view = this.views.find((v) => contains(v.transform, mx, my));
    if (view?.shift(mx, my, d)) return true;
    if (view?.canScroll(d)) {
      this.wheel = { at: now, rest: REST };
      view.scroll(mx, my, d);
    } else if (waited < this.wheel.rest) {
      // The rest of the movement that reached the end.
      if (this.wheel.rest === REST) this.wheel.at = now;
    } else {
      this.wheel = { at: now, rest: PACE };
      this.turn(d);
    }
    return true;
  }

  key(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return super.key(e);
    const k = e.key.toLowerCase();
    if (this.item && (k === 'r' || k === 'u')) itemLookup.open(this.item, k === 'r' ? 'recipe' : 'usage');
    else if (this.item && k === 'a') itemLookup.bookmark(this.item, e.shiftKey);
    else if (this.item && k === 'g') {
      if (isThaumonomicon(this.item)) this.close();
      else itemLookup.guide(this.item);
    }
    else if (k === 'escape') this.leave();
    else if (k === 'arrowleft' || k === 'pageup') this.turn(-1);
    else if (k === 'arrowright' || k === 'pagedown') this.turn(1);
    else if (k === 'home') this.turnTo(0);
    else if (k === 'end') this.turnTo(openAt(this.leaves.length - 1, this.paired));
    else if (k === 'arrowup' || k === 'arrowdown') {
      for (const v of this.views) v.setScrollY(Math.max(0, Math.min(v.scrollBounds.rh, v.getScrollY() + (k === 'arrowup' ? -24 : 24))));
      invalidate();
    } else return super.key(e);
    return true;
  }
}
