// Binnie's genetics databases: bees, trees, butterflies and flowers, listed by branch, with a search and a page for each: how it
// is bred, what it breeds into and what it gives. Items lead to NEI. Beside each other, or one at a time on phones. Loaded when its
// tab is first opened (main.ts).

import { Screen } from '../gui/screen.ts';
import { keys, mouseButtons, pointer, Rect, type Gfx, type TipLine, type Tooltip } from '../gui/core.ts';
import { PanelTextField } from '../gui/textfield.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { bookUrl } from '../gui/assets.ts';
import { invalidate } from '../gui/frame.ts';
import { itemLookup, PanelButton } from '../gui/widgets.ts';
import { drawMultilineTip } from '../nei/draw.ts';
import { speciesOf } from '../nei/data.ts';
import { itemsReady, loadItemKeys, neiKey } from '../itemKeys.ts';
import { isPhone, type MenuRow } from '../phoneMenu.ts';
import { drawAsNei } from '../book/draw.ts';
import { hitTip, itemKey, useHit } from '../book/items.ts';
import { gap, heading, LeafPanel, LeafView, leafWidth, text, type Block, type Hit, type Room } from '../book/leaf.ts';
import { DARK } from '../book/ink.ts';
import { drawWhat, hitOf, namesOf, whatOf, type Stack, type What } from '../book/stacks.ts';
import { creditsRow, offerCredits } from '../book/credits.ts';
import { addMessage, drawTip, Paint, trim } from '../book/parts.ts';
import { creditsOf } from './credits.ts';
import { binnie, loadBinnie } from './data.ts';
import { argsOf, leadsTo, madeBy, placeAt, placeFor, placeOf, searchBinnie, type Binnie, type Database, type Page, type Place } from './model.ts';

const NAME = 'Genetics', ACCENT = 0xffe0b04a, ZOOM = 1.5;
/** Rows of a search. */
const MOST = 200;
const tops = new Map<string, number>();
const LEVELS: Record<string, string> = { DOMAIN: 'Domain', KINGDOM: 'Kingdom', PHYLUM: 'Phylum', DIVISION: 'Division', CLASS: 'Class', ORDER: 'Order', FAMILY: 'Family', SUBFAMILY: 'Subfamily', TRIBE: 'Tribe', GENUS: 'Genus' };
/** A page's name; without one it is that of its item. */
function nameOf(p: Page): string {
  const what = p.name ? null : whatOf(p.item, {});
  return p.name || (what ? namesOf(what, 1000, 1).now(-1)[0] ?? '' : '');
}

/** A name on the left and what it is on the right. */
function fact(name: string, value: string, env: Room): Block {
  const x = Math.min(96, Math.floor(env.width * 0.42)), says = text(value, { ...env, width: env.width - x });
  return {
    h: Math.max(11, says.h),
    draw(gfx, mx, my) {
      drawString(gfx, trim(name, x - 4), 0, 0, DARK.dim);
      gfx.push();
      gfx.translate(x, 0);
      says.draw(gfx, mx - x, my);
      gfx.pop();
    },
  };
}
const swatch = (rgb: number, env: Room): Block => ({ h: 30, draw: (gfx) => gfx.fill(Math.floor(env.width / 2) - 12, 2, 24, 24, 0xff000000 | rgb) });

const keyOfStack = (s: Stack) => (typeof s === 'string' ? s : 'item' in s ? s.item : 'minecraft:stone@0');

export class BinnieScreen extends Screen {
  useMargins = false;
  private args: string[];
  private all: Binnie | null = null;
  private failed = false;
  private at: Place = { base: null, page: null };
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
    this.field.watermark = 'Search the databases...';
    this.field.text = search;
    this.field.onChange = () => {
      tops.delete('?');
      this.host.refresh();
    };
    this.field.onEnter = () => {
      if (this.found.length && this.all) this.open(placeOf(this.all, this.found[0]));
    };
    if (binnie) this.arrive(binnie);
    else void this.load();
  }

  private async load() {
    try {
      this.arrive(await loadBinnie());
    } catch (e) {
      console.warn(`${NAME}:`, e);
      this.failed = true;
    }
    if (this.host?.screen === this) {
      this.host.refresh();
      this.host.notify(this);
    }
  }
  private arrive(all: Binnie) {
    this.all = all;
    this.at = placeAt(all, this.args);
    void loadItemKeys().then(invalidate);
  }

  route() {
    return ['#/binnie', ...(this.all ? argsOf(this.at) : this.args).map(encodeURIComponent)].join('/');
  }
  /** What is found stays above the keyboard. */
  fitsKeyboard() {
    return isPhone();
  }
  title() {
    const { base, page } = this.at;
    return page ? `${nameOf(page)} · ${NAME}` : base ? `${base.name} · ${NAME}` : NAME;
  }
  get isIndex() {
    return !this.at.base;
  }
  shows(place: Place) {
    return this.at.page === place.page && this.at.base === place.base;
  }
  private open(place: Place) {
    this.field.unfocus();
    if (!this.shows(place)) this.host.show(new BinnieScreen(this, argsOf(place), place.page ? this.field.text : ''));
  }
  /** Up from a page to its book, and from a book to the shelf: back where that is the way here. */
  private up() {
    const to: Place = { base: this.at.page ? this.at.base : null, page: null };
    if (this.parent instanceof BinnieScreen && this.parent.shows(to)) this.host.back();
    else this.host.show(new BinnieScreen(this.parent, argsOf(to), this.field.text), false);
  }

  menuRows(): MenuRow[] {
    const { all } = this;
    if (!all) return [];
    return [
      ...all.bases.map((b): MenuRow => ({ name: b.name, here: this.at.base === b, pick: () => this.open({ base: b, page: null }), icon: (gfx, x, y) => drawAsNei(gfx, neiKey(keyOfStack(b.item)), x - 1, y - 1, 14) })),
      creditsRow(this, this.credits),
    ];
  }
  private credits = () => creditsOf(!!this.all, new URL(bookUrl('binnie/NOTICE.txt'), location.href).href);

  // ---------------------------------------------------------------- building

  build() {
    const phone = isPhone(), { all } = this, m = phone ? 4 : 8;
    this.built = itemsReady;
    offerCredits(this, this.credits);
    if (!all) {
      return addMessage(this.root, new Rect(0, 0, this.width, this.height), this.failed ? 'The databases could not load.' : 'Loading...', this.failed ? () => {
        this.failed = false;
        this.host.refresh();
        void this.load();
      } : undefined);
    }
    const W = Math.min(this.width - m * 2, 620), x = Math.floor((this.width - W) / 2), H = this.height - m * 2;
    if (phone) {
      const top = this.at.base ? 26 : 0;
      if (top) this.root.add(new PanelButton(new Rect(x, m, 90, 22), { text: this.at.page ? 'Back to list' : 'All databases', onClick: () => this.up() }));
      const r = new Rect(x, m + top, W, H - top);
      return this.at.page ? this.buildPage(all, r, phone) : this.buildList(all, r, phone);
    }
    const left = Math.min(270, Math.floor(W * 0.45));
    this.buildList(all, new Rect(x, m, left, H), phone);
    this.buildPage(all, new Rect(x + left + 6, m, W - left - 6, H), phone);
  }

  /** The ground of a side. */
  private ground(r: Rect) {
    this.root.add(new Paint(r, (gfx) => {
      gfx.fill(r.rx, r.ry, r.rw, r.rh, 0xff5a4a28);
      gfx.fill(r.rx + 1, r.ry + 1, r.rw - 2, r.rh - 2, 0xff17140d);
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

  private buildList(all: Binnie, r: Rect, phone: boolean) {
    const fh = phone ? 30 : 16, searching = this.field.text.trim() !== '', { base } = this.at;
    this.field.transform = new Rect(r.rx, r.ry, r.rw, fh);
    if (phone) this.field.forTouch(1.5);
    this.root.add(this.field);
    const at = new Rect(r.rx, r.ry + fh + 4, r.rw, r.rh - fh - 4), found = searching ? searchBinnie(all, this.field.text, base?.id) : [];
    this.found = found;
    let open: Block | null = null;
    this.ground(at);
    this.leaf(searching ? '?' : `base ${base?.id ?? ''}`, new Rect(at.rx + 1, at.ry + 1, at.rw - 2, at.rh - 2), phone ? ZOOM : 1, (width) => {
      const env = { width, accent: ACCENT }, page = (id: string, why?: string) => {
        const row = this.row(all.pages[id], width, () => this.open(placeOf(all, id)), id === this.at.page?.id, why);
        if (id === this.at.page?.id) open = row;
        return row;
      };
      if (searching) return found.length ? found.slice(0, MOST).map((id) => page(id, all.bases.find((b) => id.startsWith(`${b.id}/`))?.short)) : [text('Nothing found.', env, DARK.dim)];
      if (!base) return [gap(4), ...all.bases.map((b) => this.row(b, width, () => this.open({ base: b, page: null }), false))];
      return [
        ...(phone ? [] : [this.row({ name: 'All databases' }, width, () => this.open({ base: null, page: null }), false), this.row(base, width, () => this.open({ base, page: null }), !this.at.page)]),
        ...base.groups.flatMap((g) => [gap(8), heading(g.name, env), gap(3), ...g.pages.map((id) => page(id))]),
      ];
    }, () => open);
  }

  /** A row: an item, a name, and a line under it for what a search found. */
  private row(p: Pick<Page, 'item' | 'rgb' | 'name'>, width: number, press: () => void, here: boolean, why?: string): Block {
    const h = 22, what = whatOf(p.item, {}), name = nameOf(p as Page), on = (mx: number, my: number) => mx >= 0 && mx < width && my >= 0 && my < h;
    return {
      h,
      draw: (gfx, mx, my) => {
        const over = on(mx, my);
        if (over || here) gfx.fill(0, 0, width, h - 1, over ? 0x30ffffff : 0x40c89a3a);
        if (what) drawWhat(gfx, what, 2, 2, false, false);
        if (p.rgb !== undefined) gfx.fill(4, 4, 12, 12, 0xff000000 | p.rgb);
        drawString(gfx, trim(name, width - 26), 24, why ? 2 : 7, over ? DARK.lit : DARK.text);
        if (why) drawString(gfx, trim(why, width - 26), 24, 12, DARK.dim);
      },
      at: (mx, my) => (on(mx, my) ? { press } : null),
    };
  }

  private buildPage(all: Binnie, r: Rect, phone: boolean) {
    const { base, page } = this.at;
    this.ground(r);
    this.leaf(page ? `page ${page.id}` : `about ${base?.id ?? ''}`, new Rect(r.rx + 1, r.ry + 1, r.rw - 2, r.rh - 2), phone ? ZOOM : 1, (width) => {
      const env = { width, accent: ACCENT };
      if (page && base) return this.about(all, base, page, env);
      const species = (b: Database) => Object.values(all.pages).filter((p) => p.kind === 'species' && p.id.startsWith(`${b.id}/`)).length;
      if (!base) return [gap(6), heading(NAME, env), gap(4), text('Every bee, tree, butterfly and flower of GTNH: how it is bred, what it breeds into and what it gives. Pick a database on the left, or search them all.', env)];
      return [gap(6), heading(base.name, env), gap(4), text(`${species(base)} species, ${base.mutations.length} mutations. Pick one on the left.`, env)];
    });
  }

  private about(all: Binnie, base: Database, p: Page, env: Room): Block[] {
    const what = whatOf(p.item, {}), out: Block[] = [gap(6)], said = (s: string) => out.push(gap(8), heading(s, env), gap(4));
    out.push(what ? this.named(nameOf(p), what, env) : heading(nameOf(p), env), gap(4));
    if (p.rgb !== undefined) out.push(swatch(p.rgb, env));
    if (p.latin) out.push(text(`§o${p.latin}`, env, DARK.dim, true));
    if (p.by) out.push(text(`Discovered by ${p.by}`, env, DARK.dim, true));
    if (p.secret) out.push(text('A secret species', env, DARK.dim, true));
    if (p.text) out.push(gap(6), text(`§o${p.text}`, env));
    if (p.signed) out.push(gap(2), text(`- ${p.signed}`, env, DARK.dim));
    const from = madeBy(base, p.id), to = leadsTo(base, p.id), page = (id: string) => all.pages[id];
    if (from.length) {
      said(p.kind === 'colour' ? 'Mixed from' : 'Bred from');
      for (const [a, b, , chance, needs] of from) out.push(this.pairOf(all, page(a), page(b), '+', chance, env), ...(needs ?? []).map((n) => text(n, env, DARK.dim)));
    }
    if (to.length) {
      said(p.kind === 'colour' ? 'Mixes into' : 'Breeds into');
      for (const [a, b, made, chance, needs] of to) out.push(this.pairOf(all, page(a === p.id ? b : a), page(made), '=', chance, env), ...(needs ?? []).map((n) => text(n, env, DARK.dim)));
    }
    for (const g of p.gives ?? []) {
      said(g.name);
      for (const [s, chance] of g.items) out.push(this.pair('', whatOf(s, {}), env, chance === null ? '' : `${Math.round(chance * 1000) / 10}%`));
    }
    if (p.facts?.length) {
      said(base.id === 'bees' || base.id === 'trees' || base.id === 'flowers' ? 'Genome' : 'About');
      out.push(...p.facts.map(([n, v]) => fact(n, v, env)));
    }
    for (const l of p.lists ?? []) {
      said(l.name);
      out.push(...l.pages.map((id) => this.row(page(id), env.width, () => this.open(placeOf(all, id)), false)));
    }
    if (p.levels?.length) {
      said('Classification');
      out.push(...p.levels.map(([level, name]) => fact(LEVELS[level] ?? level, name, env)));
    }
    return out;
  }

  /** Two species beside each other with a sign between, each leading to its page, and how likely it is. */
  private pairOf(all: Binnie, a: Page, b: Page, sign: string, chance: number, env: Room): Block {
    const h = 20, likely = `${chance}%`, end = stringWidth('100%') + 4, half = Math.floor((env.width - end - 10) / 2), sides = [[a, 0], [b, half + 10]] as const;
    const over = (x: number, mx: number, my: number) => mx >= x && mx < x + half && my >= 0 && my < h;
    return {
      h,
      draw: (gfx, mx, my) => {
        for (const [p, x] of sides) {
          const what = whatOf(p.item, {}), on = over(x, mx, my);
          if (on) gfx.fill(x, 0, half, h - 1, 0x30ffffff);
          if (what) drawWhat(gfx, what, x + 1, 1, false, false);
          if (p.rgb !== undefined) gfx.fill(x + 3, 3, 12, 12, 0xff000000 | p.rgb);
          drawString(gfx, trim(nameOf(p), half - 21), x + 20, 5, on ? DARK.lit : DARK.text);
        }
        drawString(gfx, sign, half + 2, 5, DARK.dim);
        drawString(gfx, likely, env.width - stringWidth(likely), 5, DARK.dim);
      },
      at: (mx, my) => {
        const to = sides.find(([, x]) => over(x, mx, my));
        return to ? { press: () => this.open(placeOf(all, to[0].id)) } : null;
      },
    };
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
  /** An item, its name, and a word at the end. */
  private pair(name: string, what: What | null, env: Room, last = ''): Block {
    const end = last ? stringWidth(last) + 4 : 0;
    return {
      h: 20,
      draw: (gfx, mx, my) => {
        if (what) drawWhat(gfx, what, 2, 1, mx >= 2 && mx < 18 && my >= 1 && my < 17, false);
        drawString(gfx, trim(name || (what ? namesOf(what, env.width, 1).now(-1)[0] ?? '' : ''), env.width - 26 - end), 24, 5, DARK.text);
        if (last) drawString(gfx, last, env.width - end + 4, 5, DARK.dim);
      },
      at: (mx, my) => (what && mx >= 2 && mx < 18 && my >= 1 && my < 17 ? hitOf(what) : null),
    };
  }

  // ---------------------------------------------------------------- drawing and input

  draw(gfx: Gfx, mx: number, my: number) {
    super.draw(gfx, mx, my);
    if (this.all && this.built !== itemsReady && !mouseButtons[0]) this.host.refresh();
  }
  tooltip(mx: number, my: number): Tooltip {
    this.item = null;
    this.nei = false;
    return super.tooltip(mx, my);
  }
  private leadOf(item: string) {
    const to = this.all && placeFor(this.all, item, speciesOf(item));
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
  const to = placeFor(await loadBinnie(), item, speciesOf(item));
  if (to && from.host.screen === from && !(from instanceof BinnieScreen && from.shows(to))) from.host.show(new BinnieScreen(from, argsOf(to)));
}

/** The screen for an address: over the shelf when it is open already, else over `under`. */
export function binnieAt(from: Screen | null, under: () => Screen, args: readonly string[]): Screen {
  if (binnie && placeAt(binnie, args).base && from instanceof BinnieScreen && from.isIndex) return new BinnieScreen(from, args);
  return new BinnieScreen(under(), args);
}
