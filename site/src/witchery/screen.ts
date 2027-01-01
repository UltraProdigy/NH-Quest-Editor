// The Witchery books: a shelf, each book's list, and a page for each rite, brew or plant in our own words, with circles and
// symbols drawn here. Items lead to NEI. Beside each other, or one at a time on phones. Loaded when its tab is first opened (main.ts).

import { Screen } from '../gui/screen.ts';
import { keys, mouseButtons, pointer, Rect, type Gfx, type TipLine, type Tooltip } from '../gui/core.ts';
import { PanelTextField } from '../gui/textfield.ts';
import { drawString } from '../gui/font.ts';
import { bookUrl } from '../gui/assets.ts';
import { invalidate } from '../gui/frame.ts';
import { itemLookup, PanelButton } from '../gui/widgets.ts';
import { drawMultilineTip } from '../nei/draw.ts';
import { itemsReady, loadItemKeys, neiKey } from '../itemKeys.ts';
import { isPhone, type MenuRow } from '../phoneMenu.ts';
import { drawAsNei } from '../book/draw.ts';
import { hitTip, itemKey, useHit } from '../book/items.ts';
import { gap, heading, LeafPanel, LeafView, leafWidth, text, type Block, type Hit, type Room } from '../book/leaf.ts';
import { gridPlan, planBlock, withResult } from '../book/recipe.ts';
import { DARK } from '../book/ink.ts';
import { drawWhat, hitOf, namesOf, whatOf, type Stack, type What } from '../book/stacks.ts';
import { creditsRow, offerCredits } from '../book/credits.ts';
import { addMessage, drawTip, Paint, trim } from '../book/parts.ts';
import { creditsOf } from './credits.ts';
import { witchery, loadWitchery } from './data.ts';
import { argsOf, DIRECTIONS, placeAt, placeFor, placeOf, searchShelf, type Page, type Place, type Ring, type Shelf } from './model.ts';

const NAME = 'Witchery', ACCENT = 0xff8fc46a, ZOOM = 1.5;
const tops = new Map<string, number>();
const SIZES = ['Small', 'Medium', 'Large'];
const CHALK = { ritual: { name: 'white', color: 0xffe8e8e8 }, otherwhere: { name: 'purple', color: 0xffb070ff }, infernal: { name: 'red', color: 0xffff6450 } };
/** A page's name; without one it is named after what it makes. */
function nameOf(p: Page): string {
  const what = p.name ? null : whatOf(p.item, {});
  return p.name || (what ? namesOf(what, 1000, 1).now(-1)[0] ?? '' : '');
}

/** The rings of a rite around the heart glyph, as squares of glyphs with cut corners. */
function ringsBlock(rings: readonly Ring[], env: Room): Block {
  const CELL = 6, most = Math.max(...rings.map((r) => r.size)), half = 3 + most * 2, side = (half * 2 + 1) * CELL;
  return {
    h: side + 6,
    draw(gfx) {
      const x = Math.floor((env.width - side) / 2), put = (dx: number, dy: number, color: number) => gfx.fill(x + (half + dx) * CELL + 1, (half + dy) * CELL + 1, CELL - 2, CELL - 2, color);
      put(0, 0, 0xffffc94a);
      for (const { size, chalk } of rings) {
        // 16, 28 and 40 glyphs: a straight side of 3, 5 or 7 and a stair in each corner.
        const r = 3 + size * 2, straight = 1 + size;
        for (let dx = -r; dx <= r; dx++) {
          for (let dy = -r; dy <= r; dy++) {
            const a = Math.max(Math.abs(dx), Math.abs(dy)), b = Math.min(Math.abs(dx), Math.abs(dy));
            if (a === r ? b <= straight : a + b === r + straight && b > straight) put(dx, dy, CHALK[chalk].color);
          }
        }
      }
    },
  };
}

/** A symbol's strokes, one after another from the dot, the last with a tip. */
function strokesBlock(strokes: readonly number[], env: Room): Block {
  const at: [number, number][] = [[0, 0]];
  for (const s of strokes) {
    const [dx, dy] = DIRECTIONS[s] ?? [0, 0], [x, y] = at[at.length - 1];
    at.push([x + dx, y + dy]);
  }
  const xs = at.map((p) => p[0]), ys = at.map((p) => p[1]), left = Math.min(...xs), top = Math.min(...ys), w = Math.max(...xs) - left, h = Math.max(...ys) - top;
  const step = Math.min(16, (env.width - 12) / Math.max(1, w));
  return {
    h: h * step + 12,
    draw(gfx) {
      const x0 = (env.width - w * step) / 2, px = ([x, y]: [number, number]) => [x0 + (x - left) * step, 6 + (y - top) * step] as const;
      for (let i = 1; i < at.length; i++) {
        const [a, b] = px(at[i - 1]), [c, d] = px(at[i]);
        gfx.line(a, b, c, d, 2 * gfx.s, i === at.length - 1 ? 0xffffffff : env.accent);
      }
      const [x, y] = px(at[0]);
      gfx.fill(x - 3, y - 3, 6, 6, 0xffffc94a);
    },
  };
}

const keyOfStack = (s: Stack) => (typeof s === 'string' ? s : 'item' in s ? s.item : 'minecraft:stone@0');

export class WitcheryScreen extends Screen {
  useMargins = false;
  private args: string[];
  private shelf: Shelf | null = null;
  private failed = false;
  private at: Place = { book: null, page: null };
  private field = new PanelTextField(new Rect(0, 0, 0, 0));
  private found: string[] = [];
  /** Not shown yet. */
  private fresh = true;
  private built = false;
  /** The item under the mouse, for NEI's keys. */
  private item: string | null = null;
  private held: string | null = null;
  private nei = false;

  constructor(parent: Screen | null, args: readonly string[] = [], search = '') {
    super(parent);
    this.args = [...args];
    this.field.watermark = 'Search the books...';
    this.field.text = search;
    this.field.onChange = () => {
      tops.delete('?');
      this.host.refresh();
    };
    this.field.onEnter = () => {
      if (this.found.length && this.shelf) this.open(placeOf(this.shelf, this.found[0]));
    };
    if (witchery) this.arrive(witchery);
    else void this.load();
  }

  private async load() {
    try {
      this.arrive(await loadWitchery());
    } catch (e) {
      console.warn(`${NAME}:`, e);
      this.failed = true;
    }
    if (this.host?.screen === this) {
      this.host.refresh();
      this.host.notify(this);
    }
  }
  private arrive(shelf: Shelf) {
    this.shelf = shelf;
    this.at = placeAt(shelf, this.args);
    void loadItemKeys().then(invalidate);
  }

  route() {
    return ['#/witchery', ...(this.shelf ? argsOf(this.at) : this.args).map(encodeURIComponent)].join('/');
  }
  /** What is found stays above the keyboard. */
  fitsKeyboard() {
    return isPhone();
  }
  title() {
    const { book, page } = this.at;
    return page ? `${nameOf(page)} · ${NAME}` : book ? `${book.name} · ${NAME}` : NAME;
  }
  get isIndex() {
    return !this.at.book;
  }
  shows(place: Place) {
    return this.at.page === place.page && this.at.book === place.book;
  }
  private open(place: Place) {
    this.field.unfocus();
    if (!this.shows(place)) this.host.show(new WitcheryScreen(this, argsOf(place), place.page ? this.field.text : ''));
  }
  /** Up from a page to its book, and from a book to the shelf: back where that is the way here. */
  private up() {
    const to: Place = { book: this.at.page ? this.at.book : null, page: null };
    if (this.parent instanceof WitcheryScreen && this.parent.shows(to)) this.host.back();
    else this.host.show(new WitcheryScreen(this.parent, argsOf(to), this.field.text), false);
  }

  menuRows(): MenuRow[] {
    const { shelf } = this;
    if (!shelf) return [];
    return [
      ...shelf.books.map((b): MenuRow => ({ name: b.name, here: this.at.book === b, pick: () => this.open({ book: b, page: null }), icon: (gfx, x, y) => drawAsNei(gfx, neiKey(keyOfStack(b.item)), x - 1, y - 1, 14) })),
      creditsRow(this, this.credits),
    ];
  }
  private credits = () => creditsOf(!!this.shelf, new URL(bookUrl('witchery/NOTICE.txt'), location.href).href);

  // ---------------------------------------------------------------- building

  build() {
    const phone = isPhone(), { shelf } = this, m = phone ? 4 : 8;
    this.built = itemsReady;
    offerCredits(this, this.credits);
    if (!shelf) {
      return addMessage(this.root, new Rect(0, 0, this.width, this.height), this.failed ? 'The books could not load.' : 'Loading...', this.failed ? () => {
        this.failed = false;
        this.host.refresh();
        void this.load();
      } : undefined);
    }
    const W = Math.min(this.width - m * 2, 620), x = Math.floor((this.width - W) / 2), H = this.height - m * 2;
    if (phone) {
      const top = this.at.book ? 26 : 0;
      if (top) this.root.add(new PanelButton(new Rect(x, m, 90, 22), { text: this.at.page ? 'Back to list' : 'All books', onClick: () => this.up() }));
      const r = new Rect(x, m + top, W, H - top);
      return this.at.page ? this.buildPage(r, phone) : this.buildList(shelf, r, phone);
    }
    const left = Math.min(270, Math.floor(W * 0.45));
    this.buildList(shelf, new Rect(x, m, left, H), phone);
    this.buildPage(new Rect(x + left + 6, m, W - left - 6, H), phone);
  }

  /** The ground of a side. */
  private ground(r: Rect) {
    this.root.add(new Paint(r, (gfx) => {
      gfx.fill(r.rx, r.ry, r.rw, r.rh, 0xff3c5236);
      gfx.fill(r.rx + 1, r.ry + 1, r.rw - 2, r.rh - 2, 0xff10160f);
    }));
  }
  /** `here`: the block to bring into view when the screen first shows. */
  private leaf(id: string, r: Rect, zoom: number, blocks: (width: number) => Block[], here?: () => Block | null) {
    const view = this.root.add(new LeafView<string>(r, id, () => {}));
    view.setZoom(zoom);
    const all = blocks(leafWidth(view, 6)), at = this.fresh ? all.indexOf(here?.() as Block) : -1;
    view.add(new LeafPanel(all, view, (hit, b) => this.use(hit, b), (hit) => this.hover(hit), { pad: 6, foot: 6 }));
    let top = tops.get(id) ?? 0;
    if (at >= 0) {
      const y = all.slice(0, at).reduce((sum, b) => sum + b.h, 6), high = r.rh / zoom;
      if (y < top || y + all[at].h > top + high) top = Math.max(0, y - high / 2);
      this.fresh = false;
    }
    view.setScrollY(top);
    const draw = view.draw.bind(view);
    view.draw = (gfx, mx, my) => {
      draw(gfx, mx, my);
      tops.set(id, view.getScrollY());
    };
  }

  private buildList(shelf: Shelf, r: Rect, phone: boolean) {
    const fh = phone ? 30 : 16, searching = this.field.text.trim() !== '', { book } = this.at;
    this.field.transform = new Rect(r.rx, r.ry, r.rw, fh);
    if (phone) this.field.forTouch(1.5);
    this.root.add(this.field);
    const at = new Rect(r.rx, r.ry + fh + 4, r.rw, r.rh - fh - 4), found = searching ? searchShelf(shelf, this.field.text, nameOf) : [];
    this.found = found.map((f) => f.id);
    let open: Block | null = null;
    this.ground(at);
    this.leaf(searching ? '?' : `book ${book?.id ?? ''}`, new Rect(at.rx + 1, at.ry + 1, at.rw - 2, at.rh - 2), phone ? ZOOM : 1, (width) => {
      const env = { width, accent: ACCENT }, page = (id: string, why?: string) => {
        const row = this.row(nameOf(shelf.pages[id]), shelf.pages[id].item, width, () => this.open(placeOf(shelf, id)), id === this.at.page?.id, why);
        if (id === this.at.page?.id) open = row;
        return row;
      };
      if (searching) return found.length ? found.map((f) => page(f.id, f.why ?? shelf.books.find((b) => f.id.startsWith(`${b.id}/`))?.name)) : [text('Nothing found.', env, DARK.dim)];
      if (!book) return [gap(4), ...shelf.books.map((b) => this.row(b.name, b.item, width, () => this.open({ book: b, page: null }), false))];
      return [
        ...(phone ? [text(book.text, env), gap(6)] : [this.row('All books', null, width, () => this.open({ book: null, page: null }), false), this.row(book.name, book.item, width, () => this.open({ book, page: null }), !this.at.page)]),
        ...book.groups.flatMap((g) => [...(g.name ? [gap(8), heading(g.name, env), gap(3)] : [gap(4)]), ...g.pages.map((id) => page(id))]),
      ];
    }, () => open);
  }

  /** A row: an item, a name, and a line under it for what a search found. */
  private row(name: string, item: Stack | null | undefined, width: number, press: () => void, here: boolean, why?: string): Block {
    const h = 22, what = whatOf(item, {}), on = (mx: number, my: number) => mx >= 0 && mx < width && my >= 0 && my < h;
    return {
      h,
      draw: (gfx, mx, my) => {
        const over = on(mx, my);
        if (over || here) gfx.fill(0, 0, width, h - 1, over ? 0x30ffffff : 0x405f9e4a);
        if (what) drawWhat(gfx, what, 2, 2, false, false);
        drawString(gfx, trim(name, width - 26), 24, why ? 2 : 7, over ? DARK.lit : DARK.text);
        if (why) drawString(gfx, trim(why, width - 26), 24, 12, DARK.dim);
      },
      at: (mx, my) => (on(mx, my) ? { press } : null),
    };
  }

  private buildPage(r: Rect, phone: boolean) {
    const { book, page } = this.at;
    this.ground(r);
    this.leaf(page ? `page ${page.id}` : `about ${book?.id ?? ''}`, new Rect(r.rx + 1, r.ry + 1, r.rw - 2, r.rh - 2), phone ? ZOOM : 1, (width) => {
      const env = { width, accent: ACCENT };
      if (page) return this.about(page, env);
      return [gap(6), heading(book?.name ?? NAME, env), gap(4), text(book?.text ?? 'The books of Witchery. Pick one on the left, or search them all.', env), gap(6),
        ...(book ? [] : [text('The pages are summaries in our own words, since the mod\'s texts are not free to show. Recipes are those of GTNH.', env, DARK.dim)])];
    });
  }

  private about(p: Page, env: Room): Block[] {
    const what = whatOf(p.item, {}), whats = (list: (Stack | null)[]) => list.map((s) => whatOf(s, {})), out: Block[] = [gap(6)];
    const said = (s: string) => out.push(gap(8), heading(s, env), gap(4)), dim = (s: string) => out.push(text(s, env, DARK.dim));
    // Rites and conjurings have no item of their own.
    const own = !p.rites && !p.id.startsWith('burning/');
    out.push(what && own ? this.named(nameOf(p), what, env) : heading(nameOf(p), env), gap(6));
    if (p.text) out.push(text(p.text, env), gap(2));
    for (const f of p.facts ?? []) dim(f);
    if (p.strokes) {
      said('Strokes');
      p.strokes.forEach((s, i) => {
        if (p.strokes!.length > 1) dim(`Level ${i + 1}`);
        out.push(strokesBlock(s, env), gap(6));
      });
    }
    p.rites?.forEach((way, i) => {
      if (p.rites!.length > 1) said(`Way ${i + 1}`);
      else out.push(gap(6));
      if (way.rings.length) {
        out.push(ringsBlock(way.rings, env));
        for (const r of way.rings) dim(`${SIZES[r.size]} ring, ${CHALK[r.chalk].name} chalk`);
      }
      for (const n of way.notes ?? []) dim(n);
      out.push(gap(4), planBlock(gridPlan(whats(way.items)), env));
      if (way.optional) out.push(gap(4), text('If you like, also:', env, DARK.dim), gap(2), planBlock(gridPlan(whats(way.optional)), env));
    });
    if (p.brew) {
      said(p.brew.length > 1 ? 'Throw in one of these' : 'Throw in');
      for (const way of p.brew) out.push(planBlock(gridPlan(whats(way), way.length), env), gap(4));
    }
    if (p.items) {
      out.push(gap(6));
      for (const [s, says] of p.items) out.push(this.pair(says, whatOf(s, {}), env));
    }
    if (p.crafts) {
      out.push(gap(8));
      for (const c of p.crafts) {
        const of = whats(c.of.filter(Boolean)), made = whats(c.made.filter(Boolean));
        if (made.length === 1) out.push(planBlock(withResult(gridPlan(of), made[0], env.width), env));
        else out.push(planBlock(gridPlan(of), env), gap(2), text('turns into', env, DARK.dim), gap(2), planBlock(gridPlan(made, made.length), env));
        for (const n of c.notes ?? []) dim(n);
        out.push(gap(6));
      }
    }
    if (p.list) {
      said(`${p.list.length} biomes`);
      out.push(text(p.list.join(', '), env));
    }
    return out;
  }
  /** The page's name with its item, large. */
  private named(name: string, what: What, env: Room): Block {
    const size = 32, title = heading(name, { ...env, width: env.width }), on = (mx: number, my: number) => Math.abs(mx - env.width / 2) <= size / 2 && my >= title.h + 4 && my < title.h + 4 + size;
    return {
      h: title.h + 4 + size,
      draw: (gfx, mx, my) => {
        title.draw(gfx, mx, my);
        const { base } = gfx;
        gfx.push();
        gfx.translate((env.width - size) / 2, title.h + 4);
        gfx.scale(size / 16);
        gfx.base = gfx.s;
        drawWhat(gfx, what, 0, 0, on(mx, my), false);
        gfx.base = base;
        gfx.pop();
      },
      at: (mx, my) => (on(mx, my) ? hitOf(what) : null),
    };
  }
  /** An item and a word on it; its name where there is none. */
  private pair(name: string, what: What | null, env: Room): Block {
    return {
      h: 20,
      draw: (gfx, mx, my) => {
        if (what) drawWhat(gfx, what, 2, 1, mx >= 2 && mx < 18 && my >= 1 && my < 17, false);
        drawString(gfx, trim(name || (what ? namesOf(what, env.width - 26, 1).now(-1)[0] ?? '' : ''), env.width - 26), 24, 5, DARK.text);
      },
      at: (mx, my) => (what && mx >= 2 && mx < 18 && my >= 1 && my < 17 ? hitOf(what) : null),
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
  private leadOf(item: string) {
    const to = this.shelf && placeFor(this.shelf, item);
    return to && !this.shows(to) ? to : null;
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
  const to = placeFor(await loadWitchery(), item);
  if (to && from.host.screen === from && !(from instanceof WitcheryScreen && from.shows(to))) from.host.show(new WitcheryScreen(from, argsOf(to)));
}

/** The screen for an address: over the shelf when it is open already, else over `under`. */
export function witcheryAt(from: Screen | null, under: () => Screen, args: readonly string[]): Screen {
  if (witchery && placeAt(witchery, args).book && from instanceof WitcheryScreen && from.isIndex) return new WitcheryScreen(from, args);
  return new WitcheryScreen(under(), args);
}
