// The Tinkers' Construct manuals: a shelf with a search, and each book as the game opens it, two pages side by side or
// one where there is no room for both. Items lead to NEI. Loaded when its tab is first opened (main.ts).

import { Screen } from '../gui/screen.ts';
import { BasePanel, contains, mouseButtons, Rect, SwipePager, type Gfx, type TipLine, type Tooltip } from '../gui/core.ts';
import { PanelTextField } from '../gui/textfield.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { bookUrl } from '../gui/assets.ts';
import { changesAt, invalidate, nextStep } from '../gui/frame.ts';
import { itemLookup, PanelButton } from '../gui/widgets.ts';
import { splitString } from '../gui/text.ts';
import { drawMultilineTip } from '../nei/draw.ts';
import { itemsReady, loadItemKeys, neiKey, neiName } from '../itemKeys.ts';
import { isPhone, type MenuRow } from '../phoneMenu.ts';
import { art } from '../book/art.ts';
import { drawArrow, drawAsNei } from '../book/draw.ts';
import { hitTip, itemKey, useHit } from '../book/items.ts';
import { LeafPanel, LeafView, leafWidth, PageWheel, text, type Block, type Hit } from '../book/leaf.ts';
import { DARK, type Ink } from '../book/ink.ts';
import { drawWhat, hitOf, whatOf, type What } from '../book/stacks.ts';
import { creditsRow, offerCredits } from '../book/credits.ts';
import { addMessage, drawTip, Paint, Press, trim } from '../book/parts.ts';
import { withTranslation } from '../language.ts';
import { creditsOf } from './credits.ts';
import { fileUrl, loadShelf, shelf } from './data.ts';
import { argsOf, itemOf, placeAt, placeOf, searchShelf, spreadOf, subjectOf, turned, type Book, type Found, type Place, type Shelf, type Stack } from './model.ts';
import { CORNER, fitOf, LINE, piecesOf, SIDE, type Env, type Piece } from './page.ts';

const NAME = 'Tinkers\' Construct';
/** A book's own item is on its paper without a tile. */
const PAPER: Ink = { ...DARK, text: 0xff000000, dim: 0xff4a3a28, over: 0x40ffffff };
const LIST_ZOOM = 1.5;

interface Box { x: number; y: number; w: number; h: number }
const rect = ({ x, y, w, h }: Box) => new Rect(x, y, w, h);

/** How the open book lies in a window: one page or two, and its size; with whole pixels where that doesn't make it much smaller. */
export function layoutOf(W: number, H: number, phone: boolean, scale: number): { pair: boolean; k: number; book: Box; foot: Box } {
  const foot = phone ? 30 : 20, room = { w: W - (phone ? 2 : 8), h: H - foot - (phone ? 4 : 8) };
  const fit = (sides: number) => Math.min(room.w / (SIDE.w * sides), room.h / SIDE.h);
  const pair = fit(2) >= 0.75 * fit(1) || (!phone && fit(2) >= 1);
  let k = fit(pair ? 2 : 1);
  const whole = Math.floor(k * scale + 1e-6) / scale;
  if (whole >= 0.8 * k) k = whole;
  const w = SIDE.w * (pair ? 2 : 1) * k, h = SIDE.h * k;
  const x = Math.floor((W - w) / 2), y = Math.max(phone ? 2 : 4, Math.floor((H - foot - h) / 2));
  const fw = Math.min(W - 8, Math.max(w, 180));
  return { pair, k, book: { x, y, w, h }, foot: { x: Math.floor((W - fw) / 2), y: Math.min(H - foot, Math.ceil(y + h)), w: fw, h: foot } };
}

/** A stack as the pages draw it: one with its own picture shows that. */
interface Shown { what: What; icon?: string }
const shownOf = (s: Stack): Shown | null => {
  const what = whatOf(s as Parameters<typeof whatOf>[0], {});
  if (!what || !s || typeof s === 'string' || !('icon' in s || 'name' in s)) return what && { what };
  const { slot, glyph } = what;
  // The game's own look and name for what the site only has without its tag, or not at all.
  return { what: { slot, ...(glyph && !s.icon ? { glyph } : {}), ...(s.name ? { name: s.name } : {}) }, icon: s.icon };
};
const nameOfStack = (s: Stack): string => {
  if (s && typeof s === 'object' && s.name) return s.name;
  const item = itemOf(s);
  return (item && neiName(item)) || '';
};
function drawShown(gfx: Gfx, { what, icon }: Shown, x: number, y: number, over: boolean) {
  const img = icon ? art(fileUrl(icon)) : null;
  if (!img) return drawWhat(gfx, what, x, y, over, true, PAPER);
  gfx.icon(img, 0, 0, img.naturalWidth, img.naturalHeight, x, y, 16, 16);
  if (over) gfx.fill(x, y, 16, 16, PAPER.over!);
}
/** A picture of a book, for the shelf and lists. */
const drawBook = (gfx: Gfx, book: Book, x: number, y: number, size: number) => drawAsNei(gfx, neiKey(itemOf(book.item) ?? 'minecraft:book@0'), x, y, size);

interface Placed { shown: Shown; x: number; y: number; size: number }
interface Side { x: number; side: 0 | 1; steps: { pieces: Piece[]; stacks: Placed[]; fit: number }[] }

/** The open book at the game's own size; its transform is where that lies on the screen. */
class OpenBook extends BasePanel {
  private sides: Side[] = [];
  private shelf: Shelf;
  private k: number;
  private use: (hit: Hit, b: number) => boolean;
  private hover: (hit: Hit) => Tooltip;
  private turn: (d: number) => void;
  private more: (d: number) => boolean;
  private arrows: boolean;
  private pressed: { x: number; y: number; b: number; hit: Hit } | null = null;
  constructor(at: Box, k: number, shelf: Shelf, { book, page }: Place, pair: boolean, on: { use: OpenBook['use']; hover: OpenBook['hover']; turn: OpenBook['turn']; more: OpenBook['more']; arrows: boolean }) {
    super(rect(at));
    this.k = k;
    this.shelf = shelf;
    this.use = on.use;
    this.hover = on.hover;
    this.turn = on.turn;
    this.more = on.more;
    this.arrows = on.arrows;
    const env: Env = { words: shelf.words, lines: (s, w) => splitString(s, w, true).length, width: stringWidth, name: nameOfStack };
    for (const i of pair ? [page, page + 1] : [page]) {
      const p = book.pages[i], side = (i % 2) as 0 | 1;
      const steps = Array.from({ length: Math.max(1, p?.steps?.length ?? 1) }, (_, step) => {
        const pieces = p ? piecesOf(p, side, env, step) : [];
        const stacks = pieces.flatMap((e): Placed[] => {
          const shown = e.t === 'stack' ? shownOf(e.of) : null;
          return shown && e.t === 'stack' ? [{ shown, x: e.x, y: e.y, size: 16 * e.k }] : [];
        });
        return { pieces, stacks, fit: fitOf(pieces, env.lines) };
      });
      this.sides.push({ x: pair && side ? SIDE.w : 0, side, steps });
    }
  }
  private step = (s: Side) => s.steps[Math.floor(performance.now() / 1000) % s.steps.length];
  private local(mx: number, my: number): [number, number] {
    return [(mx - this.transform.x()) / this.k, (my - this.transform.y()) / this.k];
  }
  /** The game's arrows, on the outer lower corners. */
  private arrowAt(x: number, y: number): number {
    if (!this.arrows) return 0;
    for (const s of this.sides) {
      const ax = s.x + (s.side ? 156 : 24), d = s.side ? 1 : -1;
      if (x >= ax && x < ax + 23 && y >= 172 && y < 185 && this.more(d)) return d;
    }
    return 0;
  }
  private at(mx: number, my: number): Hit | null {
    const [x, y] = this.local(mx, my);
    for (const s of this.sides) {
      const { stacks, fit } = this.step(s), px = (x - s.x - CORNER[s.side].x) / fit, py = (y - CORNER[s.side].y) / fit;
      const on = stacks.find((p) => px >= p.x && px < p.x + p.size && py >= p.y && py < p.y + p.size);
      if (on) return hitOf(on.shown.what);
    }
    const d = this.arrowAt(x, y);
    return d ? { tip: [d > 0 ? 'Next page' : 'Previous page'], press: () => this.turn(d) } : null;
  }

  draw(gfx: Gfx, mx: number, my: number) {
    const { transform: r, shelf } = this, [x, y] = this.local(mx, my);
    const gui = (name: string) => art(fileUrl(shelf.gui[name]));
    const base = gfx.base;
    gfx.push();
    gfx.translate(r.x(), r.y());
    gfx.scale(this.k);
    for (const s of this.sides) {
      const paper = gui(s.side ? 'bookright' : 'bookleft');
      if (paper) gfx.image(paper, s.side ? 0 : 256 - SIDE.w, 0, SIDE.w, SIDE.h, s.x, 0, SIDE.w, SIDE.h);
      else {
        gfx.fill(s.x, 0, SIDE.w, SIDE.h, 0xff5a3a22);
        gfx.fill(s.x + (s.side ? 0 : 6), 6, SIDE.w - 6, SIDE.h - 12, 0xffe6dcc0);
      }
    }
    const arrow = this.arrowAt(x, y), left = gui('bookleft');
    if (this.arrows) {
      for (const s of this.sides) {
        const d = s.side ? 1 : -1;
        if (left && this.more(d)) gfx.image(left, arrow === d ? 23 : 0, d > 0 ? 192 : 205, 23, 13, s.x + (s.side ? 156 : 24), 172, 23, 13);
      }
    }
    for (const s of this.sides) {
      const { pieces, stacks, fit } = this.step(s), corner = CORNER[s.side];
      if (s.steps.length > 1) changesAt(nextStep(performance.now(), 1000));
      gfx.push();
      gfx.translate(s.x + corner.x, corner.y);
      gfx.scale(fit);
      const px = (x - s.x - corner.x) / fit, py = (y - corner.y) / fit;
      for (const p of pieces) {
        if (p.t === 'art') {
          const img = gui(p.name), [sx, sy, sw, sh] = p.from;
          if (img) gfx.image(img, sx, sy, sw, sh, p.x, p.y, sw, sh);
        } else if (p.t === 'picture') {
          const img = art(fileUrl(p.file)), n = img ? img.naturalWidth / 256 : 1;
          // The game shows this part of a square, whatever the picture's size.
          if (img) gfx.image(img, 0, 0, 170 * n, 144 * n, p.x, p.y, 170, 144);
          else if (img === undefined) drawString(gfx, 'Loading...', p.x + 4, p.y + 4, PAPER.dim);
        }
      }
      for (const p of stacks) {
        gfx.push();
        gfx.translate(p.x, p.y);
        gfx.scale(p.size / 16);
        gfx.base = gfx.s;
        drawShown(gfx, p.shown, 0, 0, px >= p.x && px < p.x + p.size && py >= p.y && py < p.y + p.size);
        gfx.base = base;
        gfx.pop();
      }
      for (const p of pieces) if (p.t === 'text') splitString(p.s, p.w, true).forEach((l, i) => drawString(gfx, l, p.x, p.y + i * LINE, PAPER.text));
      gfx.pop();
    }
    gfx.pop();
  }
  mouseDown(mx: number, my: number, b: number) {
    const hit = contains(this.transform, mx, my) ? this.at(mx, my) : null;
    this.pressed = hit && (b === 0 || (b === 1 && hit.item)) ? { x: mx, y: my, b, hit } : null;
    return !!this.pressed;
  }
  mouseUp(mx: number, my: number, b: number) {
    const p = this.pressed;
    this.pressed = null;
    return !!p && p.b === b && Math.hypot(mx - p.x, my - p.y) <= 4 && this.use(p.hit, b);
  }
  touchDrag(mx: number, my: number, pinch = false) {
    return !pinch && contains(this.transform, mx, my) ? new SwipePager((d) => this.turn(d)) : undefined;
  }
  tooltip(mx: number, my: number): Tooltip {
    const hit = contains(this.transform, mx, my) ? this.at(mx, my) : null;
    return hit && this.hover(hit);
  }
}

let top = 0;

export class TinkersScreen extends Screen {
  useMargins = false;
  private args: string[];
  private shelf: Shelf | null = null;
  private failed = false;
  private place: Place | null = null;
  private pair = true;
  private field = new PanelTextField(new Rect(0, 0, 0, 0));
  private found: Found[] = [];
  private wheel = new PageWheel((d) => this.turn(d));
  private built = false;
  /** The item under the mouse, for NEI's keys. */
  private item: string | null = null;
  private nei = false;

  constructor(parent: Screen | null, args: readonly string[] = [], search = '') {
    super(parent);
    this.args = [...args];
    this.field.watermark = 'Search the manuals...';
    this.field.text = search;
    this.field.onChange = () => {
      top = 0;
      this.host.refresh();
    };
    this.field.onEnter = () => {
      if (this.found.length) this.open(this.found[0]);
    };
    if (shelf) this.arrive(shelf);
    else void this.load();
  }

  private async load() {
    try {
      this.arrive(await loadShelf());
    } catch (e) {
      console.warn(`${NAME}:`, e);
      this.failed = true;
    }
    if (this.host?.screen === this) {
      this.host.refresh();
      this.host.notify(this);
    }
  }
  private arrive(s: Shelf) {
    this.shelf = s;
    this.place = placeAt(s, this.args);
    void loadItemKeys().then(invalidate);
  }

  route() {
    return ['#/tinkers', ...(this.shelf ? argsOf(this.place) : this.args).map(encodeURIComponent)].join('/');
  }
  /** What is found stays above the keyboard. */
  fitsKeyboard() {
    return isPhone();
  }
  title() {
    return this.place ? `${this.place.book.name.replace(/§./g, '')} · ${NAME}` : NAME;
  }
  get isShelf() {
    return !this.place;
  }
  shows(to: Place) {
    return !!this.place && this.place.book === to.book && spreadOf(this.place.page, this.pair) === spreadOf(to.page, this.pair);
  }

  private open(to: Place) {
    this.field.unfocus();
    this.host.show(new TinkersScreen(this, argsOf(to), this.field.text));
  }
  /** Back to the shelf: back where that is the way here. */
  private up() {
    let s: Screen | null = this.parent, n = 1;
    for (; s instanceof TinkersScreen && s.place; s = s.parent) n++;
    if (s instanceof TinkersScreen) {
      for (; n > 0; n--) this.host.back();
      return;
    }
    this.host.show(new TinkersScreen(this.parent, [], this.field.text), false);
  }
  private turn(d: number) {
    if (this.place) this.goTo(turned(this.place.book, this.place.page, d, this.pair));
  }
  private goTo(page: number) {
    if (!this.place || page === this.place.page || page < 0 || page >= this.place.book.pages.length) return;
    this.place = { book: this.place.book, page };
    this.host.refresh();
    this.host.notify(this);
  }
  private more = (d: number) => {
    const { place } = this;
    return !!place && turned(place.book, place.page, d, this.pair) !== spreadOf(place.page, this.pair);
  };

  menuRows(): MenuRow[] {
    const { shelf: all } = this;
    if (!all) return [];
    return [
      { name: 'Shelf', here: !this.place, pick: () => (this.place ? this.up() : undefined), icon: (gfx, x, y) => drawAsNei(gfx, neiKey('minecraft:bookshelf@0'), x - 1, y - 1, 14) },
      ...all.books.map((book): MenuRow => ({
        name: book.name, here: this.place?.book === book, pick: () => (this.place?.book === book ? undefined : this.open({ book, page: 0 })),
        icon: (gfx, x, y) => drawBook(gfx, book, x - 1, y - 1, 14),
      })),
      creditsRow(this, this.credits),
    ];
  }
  private credits = () => withTranslation(creditsOf(this.shelf, new URL(bookUrl('tinkers/NOTICE.txt'), location.href).href), 'tinker');

  // ---------------------------------------------------------------- building

  build() {
    const phone = isPhone();
    this.built = itemsReady;
    offerCredits(this, this.credits);
    if (!this.shelf) {
      return addMessage(this.root, new Rect(0, 0, this.width, this.height), this.failed ? 'The manuals could not load.' : 'Loading...', this.failed ? () => {
        this.failed = false;
        this.host.refresh();
        void this.load();
      } : undefined);
    }
    if (this.place) this.buildBook(this.shelf, this.place, phone);
    else this.buildShelf(this.shelf, phone);
  }

  private buildBook(all: Shelf, place: Place, phone: boolean) {
    const { pair, k, book: at, foot } = layoutOf(this.width, this.height, phone, this.host.scale);
    this.pair = pair;
    const page = spreadOf(place.page, pair), n = place.book.pages.length;
    this.root.add(new OpenBook(at, k, all, { book: place.book, page }, pair, {
      use: (hit, b) => this.use(hit, b), hover: (hit) => this.hover(hit), turn: (d) => this.turn(d), more: this.more, arrows: pair,
    }));
    const bh = phone ? 22 : 14, y = foot.y + Math.floor((foot.h - bh) / 2), bw = phone ? 60 : 50;
    this.root.add(new PanelButton(new Rect(foot.x, y, bw, bh), { text: 'Shelf', onClick: () => this.up() }));
    const last = Math.min(n, page + (pair ? 2 : 1)), label = `${page + 1}${last > page + 1 ? `-${last}` : ''} / ${n}`;
    const right = foot.x + foot.w, aw = phone ? 34 : 18;
    [1, -1].forEach((d, i) => {
      const r = new Rect(right - (i + 1) * aw - i * 2, y, aw, bh);
      if (this.more(d)) this.root.add(new Press(r, (gfx, mx, my) => drawArrow(gfx, r.rx, r.ry, aw, bh, d > 0, contains(r, mx, my)), () => this.turn(d), d > 0 ? 'Next page' : 'Previous page'));
    });
    const from = foot.x + bw + 4, room = right - 2 * aw - 8 - from, name = trim(place.book.name, room - stringWidth(label) - 10), said = `${name}  §7${label}`;
    this.root.add(new Paint(new Rect(from, y, room, bh), (gfx) => drawString(gfx, said, from + Math.floor((room - stringWidth(said)) / 2), y + Math.floor((bh - 8) / 2), DARK.text, true)));
  }

  private buildShelf(all: Shelf, phone: boolean) {
    const w = Math.min(this.width - (phone ? 8 : 24), 380), x = Math.floor((this.width - w) / 2), y = phone ? 4 : 12, fh = phone ? 30 : 16;
    this.field.transform = new Rect(x, y, w, fh);
    if (phone) this.field.forTouch(1.5);
    this.root.add(this.field);
    const searching = this.field.text.trim() !== '', at = { x, y: y + fh + 6, w, h: this.height - y - fh - 10 };
    this.found = searching ? searchShelf(all, this.field.text, itemsReady ? neiName : () => undefined) : [];
    const view = this.root.add(new LeafView<null>(rect(at), null, () => {}));
    view.setZoom(phone ? LIST_ZOOM : 1);
    const width = leafWidth(view, 2);
    const blocks = !searching ? this.books(all, width) : this.found.length ? this.found.slice(0, 200).map((f) => this.row(f, width)) : [text('Nothing found.', { width, accent: 0 }, DARK.dim)];
    view.add(new LeafPanel(blocks, view, (hit, b) => this.use(hit, b), (hit) => this.hover(hit), { pad: 2 }));
    view.setScrollY(top);
    const draw = view.draw.bind(view);
    view.draw = (gfx, mx, my) => {
      draw(gfx, mx, my);
      top = view.getScrollY();
    };
  }

  /** The books, in rows of as many as fit, each on its board. */
  private books(all: Shelf, width: number): Block[] {
    const cols = Math.max(2, Math.min(3, Math.floor(width / 110))), cw = Math.floor(width / cols), h = 84, size = 48;
    const rows: Block[] = [];
    for (let i = 0; i < all.books.length; i += cols) {
      const books = all.books.slice(i, i + cols);
      const on = (mx: number, my: number) => (my >= 0 && my < h - 4 && mx >= 0 ? books[Math.floor(mx / cw)] : undefined);
      rows.push({
        h,
        draw: (gfx, mx, my) => {
          const over = on(mx, my);
          books.forEach((book, c) => {
            const cx = c * cw;
            if (book === over) gfx.fill(cx + 2, 0, cw - 4, h - 4, 0x30ffffff);
            drawBook(gfx, book, cx + Math.floor((cw - size) / 2), 2, size);
            gfx.fill(cx, size + 3, cw, 4, 0xff6b4a2b);
            gfx.fill(cx, size + 7, cw, 1, 0xff3d2a18);
            splitString(book.name, cw - 8, true).slice(0, 2).forEach((l, n) => drawString(gfx, l, cx + Math.floor((cw - stringWidth(l)) / 2), size + 11 + n * 10, book === over ? DARK.lit : DARK.text, true));
          });
        },
        at: (mx, my) => {
          const book = on(mx, my);
          return book ? { tip: [book.name, `§7${book.pages.length} pages`], press: () => this.open({ book, page: 0 }) } : null;
        },
      });
    }
    return rows;
  }

  /** What a search found: the page's subject, its name, and its book. */
  private row(f: Found, width: number): Block {
    const h = 24, shown = shownOf(subjectOf(f.book.pages[f.page])), on = (mx: number, my: number) => mx >= 0 && mx < width && my >= 0 && my < h;
    const under = trim(`${f.book.name}, page ${f.page + 1}${f.why ? ` · ${f.why}` : ''}`, width - 26);
    return {
      h,
      draw: (gfx, mx, my) => {
        const over = on(mx, my);
        if (over) gfx.fill(0, 0, width, h - 1, 0x30ffffff);
        if (shown) drawShown(gfx, shown, 3, 3, false);
        else drawBook(gfx, f.book, 3, 3, 16);
        drawString(gfx, trim(f.name, width - 26), 24, 3, over ? DARK.lit : DARK.text);
        drawString(gfx, under, 24, 13, DARK.dim);
      },
      at: (mx, my) => (on(mx, my) ? { press: () => this.open(f) } : null),
    };
  }

  // ---------------------------------------------------------------- drawing and input

  draw(gfx: Gfx, mx: number, my: number) {
    super.draw(gfx, mx, my);
    if (this.shelf && this.built !== itemsReady && !mouseButtons[0]) this.host.refresh();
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
  private use(hit: Hit, b: number): boolean {
    return useHit(hit, b);
  }
  drawTooltip(gfx: Gfx, lines: (string | TipLine)[], mx: number, my: number) {
    if (this.nei) drawMultilineTip(gfx, lines, mx + 12, my - 12, this.width, this.height);
    else drawTip(gfx, lines, mx, my, this.width, this.height);
  }
  scroll(mx: number, my: number, d: number) {
    return this.popup || !this.place ? super.scroll(mx, my, d) : this.wheel.scroll([], mx, my, d);
  }
  key(e: KeyboardEvent) {
    if (this.popup || e.ctrlKey || e.metaKey || e.altKey) return super.key(e);
    const k = e.key.toLowerCase();
    if (this.item && itemKey(this.item, e)) return true;
    if (this.item && k === 'g') {
      itemLookup.guide(this.item);
      return true;
    }
    if (this.place) {
      if (k === 'arrowleft' || k === 'pageup') this.turn(-1);
      else if (k === 'arrowright' || k === 'pagedown') this.turn(1);
      else if (k === 'home') this.goTo(0);
      else if (k === 'end') this.goTo(spreadOf(this.place.book.pages.length - 1, this.pair));
      else return super.key(e);
      return true;
    }
    if (k === 'escape' && this.field.text) {
      this.field.setText('');
      this.host.refresh();
      return true;
    }
    return super.key(e);
  }
}

/** Opens the page about an item over another tab's screen, which Back returns to; nothing happens without one. */
export async function openItem(from: Screen, item: string) {
  const to = placeOf(await loadShelf(), item);
  if (to && from.host.screen === from && !(from instanceof TinkersScreen && from.shows(to))) from.host.show(new TinkersScreen(from, argsOf(to)));
}

/** The screen for an address: over the shelf when that is open already, else over `under`. */
export function tinkersAt(from: Screen | null, under: () => Screen, args: readonly string[]): Screen {
  if (shelf && placeAt(shelf, args) && from instanceof TinkersScreen && from.isShelf) return new TinkersScreen(from, args);
  return new TinkersScreen(under(), args);
}
