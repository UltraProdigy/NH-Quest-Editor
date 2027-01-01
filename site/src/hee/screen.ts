// The Ender Compendium: its phases with their objects where the game has them, a search, and a page for each in our own
// words. Items lead to NEI. Beside each other, or one at a time on phones. Loaded when its tab is first opened (main.ts).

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
import { drawWhat, hitOf, stackRow, whatOf, type Stack, type What } from '../book/stacks.ts';
import { creditsRow, offerCredits } from '../book/credits.ts';
import { addMessage, drawTip, Paint, trim } from '../book/parts.ts';
import { creditsOf } from './credits.ts';
import { compendium, loadCompendium } from './data.ts';
import { argsOf, pageAt, pageOf, phasesOf, searchBook, type Book, type Page, type Phase, type Spot } from './model.ts';

const NAME = 'Ender Compendium', ACCENT = 0xffb06fe0, ZOOM = 1.5, CELL = 20;
const tops = new Map<string, number>();
const keyOfStack = (s: Stack) => (typeof s === 'string' ? s : 'item' in s ? s.item : 'minecraft:stone@0');

export class HeeScreen extends Screen {
  useMargins = false;
  private args: string[];
  private book: Book | null = null;
  private failed = false;
  private page: string | null = null;
  private field = new PanelTextField(new Rect(0, 0, 0, 0));
  private found: string[] = [];
  private built = false;
  /** The item under the mouse, for NEI's keys. */
  private item: string | null = null;
  private held: string | null = null;
  private nei = false;

  constructor(parent: Screen | null, args: readonly string[] = [], search = '') {
    super(parent);
    this.args = [...args];
    this.field.watermark = 'Search the Compendium...';
    this.field.text = search;
    this.field.onChange = () => {
      tops.delete('?');
      this.host.refresh();
    };
    this.field.onEnter = () => {
      if (this.found.length) this.open(this.found[0]);
    };
    if (compendium) this.arrive(compendium);
    else void this.load();
  }

  private async load() {
    try {
      this.arrive(await loadCompendium());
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
    return ['#/hee', ...(this.book ? argsOf(this.page) : this.args).map(encodeURIComponent)].join('/');
  }
  /** What is found stays above the keyboard. */
  fitsKeyboard() {
    return isPhone();
  }
  title() {
    return this.book && this.page ? `${this.book.pages[this.page].name} · ${NAME}` : NAME;
  }
  get isIndex() {
    return !this.page;
  }
  shows(id: string) {
    return this.page === id;
  }
  private open(id: string) {
    this.field.unfocus();
    if (id !== this.page) this.host.show(new HeeScreen(this, argsOf(id), this.field.text));
  }
  /** Back to the phases: back where that is the way here. */
  private up() {
    if (this.parent instanceof HeeScreen && this.parent.isIndex) this.host.back();
    else this.host.show(new HeeScreen(this.parent, [], this.field.text), false);
  }

  menuRows(): MenuRow[] {
    const { book } = this;
    if (!book) return [];
    const icon = (item: Stack): MenuRow['icon'] => (gfx, x, y) => drawAsNei(gfx, neiKey(keyOfStack(item)), x - 1, y - 1, 14);
    return [
      { name: 'Phases', here: !this.page, pick: () => (this.page ? this.up() : undefined), icon: icon('minecraft:ender_eye@0') },
      ...book.phases.flatMap((p): MenuRow[] => (p.main ? [{ name: p.name, here: this.page === p.main, pick: () => this.open(p.main!), icon: icon(p.item) }] : [])),
      creditsRow(this, this.credits),
    ];
  }
  private credits = () => creditsOf(!!this.book, new URL(bookUrl('hee/NOTICE.txt'), location.href).href);

  // ---------------------------------------------------------------- building

  build() {
    const phone = isPhone(), { book } = this, m = phone ? 4 : 8;
    this.built = itemsReady;
    offerCredits(this, this.credits);
    if (!book) {
      return addMessage(this.root, new Rect(0, 0, this.width, this.height), this.failed ? 'The Compendium could not load.' : 'Loading...', this.failed ? () => {
        this.failed = false;
        this.host.refresh();
        void this.load();
      } : undefined);
    }
    const W = Math.min(this.width - m * 2, 620), x = Math.floor((this.width - W) / 2), H = this.height - m * 2;
    if (phone) {
      if (!this.page) return this.buildList(book, new Rect(x, m, W, H), phone);
      this.root.add(new PanelButton(new Rect(x, m, 70, 22), { text: 'Phases', onClick: () => this.up() }));
      return this.buildPage(book, book.pages[this.page], new Rect(x, m + 26, W, H - 26), phone);
    }
    const left = Math.min(290, Math.floor(W * 0.48));
    this.buildList(book, new Rect(x, m, left, H), phone);
    this.buildPage(book, this.page ? book.pages[this.page] : null, new Rect(x + left + 6, m, W - left - 6, H), phone);
  }

  /** The ground of a side. */
  private ground(r: Rect) {
    this.root.add(new Paint(r, (gfx) => {
      gfx.fill(r.rx, r.ry, r.rw, r.rh, 0xff4a3560);
      gfx.fill(r.rx + 1, r.ry + 1, r.rw - 2, r.rh - 2, 0xff15101c);
    }));
  }
  private leaf(id: string, r: Rect, zoom: number, blocks: (width: number) => Block[]) {
    const view = this.root.add(new LeafView<string>(r, id, () => {}));
    view.setZoom(zoom);
    view.add(new LeafPanel(blocks(leafWidth(view, 6)), view, (hit, b) => this.use(hit, b), (hit) => this.hover(hit), { pad: 6, foot: 6 }));
    view.setScrollY(tops.get(id) ?? 0);
    const draw = view.draw.bind(view);
    view.draw = (gfx, mx, my) => {
      draw(gfx, mx, my);
      tops.set(id, view.getScrollY());
    };
  }

  private buildList(book: Book, r: Rect, phone: boolean) {
    const fh = phone ? 30 : 16, searching = this.field.text.trim() !== '';
    this.field.transform = new Rect(r.rx, r.ry, r.rw, fh);
    if (phone) this.field.forTouch(1.5);
    this.root.add(this.field);
    const at = new Rect(r.rx, r.ry + fh + 4, r.rw, r.rh - fh - 4), found = searching ? searchBook(book, this.field.text) : [];
    this.found = found.map((f) => f.id);
    this.ground(at);
    this.leaf(searching ? '?' : 'phases', new Rect(at.rx + 1, at.ry + 1, at.rw - 2, at.rh - 2), phone ? ZOOM : 1, (width) => {
      if (searching) return found.length ? found.map((f) => this.row(book.pages[f.id], width, f.why)) : [text('Nothing found.', { width, accent: ACCENT }, DARK.dim)];
      return [gap(4), ...book.apart.map((id) => this.row(book.pages[id], width)), ...book.phases.flatMap((p) => this.phase(book, p, width))];
    });
  }

  /** A row for a page: its item, its name, and why a search found it. */
  private row(p: Page, width: number, why?: string): Block {
    const h = 22, what = whatOf(p.item, {}), on = (mx: number, my: number) => mx >= 0 && mx < width && my >= 0 && my < h;
    return {
      h,
      draw: (gfx, mx, my) => {
        const over = on(mx, my);
        if (over || p.id === this.page) gfx.fill(0, 0, width, h - 1, over ? 0x30ffffff : 0x40b06fe0);
        if (what) drawWhat(gfx, what, 2, 2);
        drawString(gfx, trim(p.name, width - 26), 24, why ? 2 : 7, over ? DARK.lit : DARK.text);
        if (why) drawString(gfx, trim(why, width - 26), 24, 12, DARK.dim);
      },
      at: (mx, my) => (on(mx, my) ? { press: () => this.open(p.id) } : null),
    };
  }

  /** A phase: its own page, then its objects, laid out as in the game. */
  private phase(book: Book, p: Phase, width: number): Block[] {
    const main = p.main ? book.pages[p.main] : null, cols = Math.max(...p.spots.map((s) => s.x), 0) + 2, rows = Math.max(...p.spots.map((s) => s.y), 0) + 2;
    // The game's steps are half an item's box.
    const step = Math.min(CELL / 2 + 1, (width - 2) / cols), size = step * 2 - 1, dx = Math.floor((width - cols * step) / 2);
    const whats = new Map<Spot, What | null>(p.spots.map((s) => [s, whatOf(s.item ?? book.pages[s.id].item, {})]));
    const find = (mx: number, my: number) => p.spots.find((s) => mx >= dx + s.x * step && mx < dx + s.x * step + size && my >= s.y * step && my < s.y * step + size);
    const grid: Block = {
      h: Math.ceil(rows * step) + 6,
      draw: (gfx, mx, my) => {
        const over = find(mx, my);
        for (const s of p.spots) {
          const x = dx + s.x * step, y = s.y * step, here = s.id === this.page;
          gfx.fill(x, y, size, size, here ? ACCENT : s === over ? 0xffd9c2ee : 0xff4a3560);
          gfx.fill(x + 1, y + 1, size - 2, size - 2, s === over ? 0xff3b2a50 : 0xff251a33);
          const what = whats.get(s);
          if (what) drawWhat(gfx, what, x + (size - 16) / 2, y + (size - 16) / 2, false, false);
        }
      },
      at: (mx, my) => {
        const s = find(mx, my);
        return s ? { tip: [book.pages[s.id].name], press: () => this.open(s.id) } : null;
      },
    };
    return [gap(8), ...(main ? [this.row({ ...main, item: p.item }, width)] : [heading(p.name, { width, accent: ACCENT })]), gap(4), grid];
  }

  private buildPage(book: Book, p: Page | null, r: Rect, phone: boolean) {
    this.ground(r);
    this.leaf(p ? `page ${p.id}` : 'welcome', new Rect(r.rx + 1, r.ry + 1, r.rw - 2, r.rh - 2), phone ? ZOOM : 1, (width) => (p ? this.about(book, p, { width, accent: ACCENT }) : this.welcome({ width, accent: ACCENT })));
  }
  private welcome(env: Room): Block[] {
    return [gap(6), heading(NAME, env), gap(4), text('The End as Hardcore Ender Expansion has it, phase by phase. Pick something on the left, or search.', env), gap(6),
      text('The pages are summaries in our own words, since the mod\'s texts are not free to show.', env, DARK.dim)];
  }

  private about(book: Book, p: Page, env: Room): Block[] {
    const out: Block[] = [gap(6)], main = whatOf(p.item, {}), said = (s: string) => out.push(gap(8), heading(s, env), gap(4));
    out.push(main ? this.named(p.name, main, env) : heading(p.name, env), gap(6));
    if (p.text) out.push(text(p.text, env), gap(2));
    if (p.enhancements) {
      if (p.text) said('Enhancements');
      out.push(text('Added with End Powder and this ingredient:', env, DARK.dim), gap(4));
      for (const e of p.enhancements) out.push(this.pair(e.name, whatOf(e.with, {}), env));
    }
    if (p.turns) {
      said(p.id === 'enhanced-brewing-stand' ? 'Special potions' : 'Becomes');
      for (const [from, to] of p.turns) out.push(planBlock(withResult(gridPlan([whatOf(from, {})], 1), whatOf(to, {}), env.width), env), gap(4));
    }
    if (p.crafts) {
      said('Crafting');
      for (const c of p.crafts) {
        const list = c.of.map((s) => whatOf(s, {}));
        out.push(planBlock(withResult(gridPlan(list, list.length === 9 ? 3 : undefined), whatOf(c.made, {}), env.width), env), gap(6));
      }
    }
    if (p.charms) {
      said('Runes for each Charm');
      for (const c of p.charms) out.push(planBlock(withResult(gridPlan(c.of.map((s) => whatOf(s, {})), Math.max(1, c.of.length)), whatOf(c.made, {}), env.width), env), gap(3));
    }
    if (p.gone) {
      said('Made otherwise in GTNH');
      out.push(text('The pack changed how these are made. Click one for its recipes in NEI.', env, DARK.dim), gap(4));
      for (const s of p.gone) {
        const what = whatOf(s, {});
        if (what) out.push(stackRow(what, env));
      }
    }
    const within = phasesOf(book, p.id).filter((f) => f.main && f.main !== p.id);
    if (within.length) {
      said('In the phase');
      for (const f of within) out.push(this.row({ ...book.pages[f.main!], name: f.name, item: f.item }, env.width));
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
  /** An enhancement and what adds it. */
  private pair(name: string, what: What | null, env: Room): Block {
    return {
      h: 20,
      draw: (gfx, mx, my) => {
        if (what) drawWhat(gfx, what, 2, 1, mx >= 2 && mx < 18 && my >= 1 && my < 17, false);
        drawString(gfx, trim(name, env.width - 26), 24, 5, DARK.text);
      },
      at: (mx, my) => (what && mx >= 2 && mx < 18 && my >= 1 && my < 17 ? hitOf(what) : null),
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
  const to = pageOf(await loadCompendium(), item);
  if (to && from.host.screen === from && !(from instanceof HeeScreen && from.shows(to))) from.host.show(new HeeScreen(from, argsOf(to)));
}

/** The screen for an address: over the phases when they are open already, else over `under`. */
export function heeAt(from: Screen | null, under: () => Screen, args: readonly string[]): Screen {
  if (compendium && pageAt(compendium, args) && from instanceof HeeScreen && from.isIndex) return new HeeScreen(from, args);
  return new HeeScreen(under(), args);
}
