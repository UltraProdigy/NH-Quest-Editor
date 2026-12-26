// An entry's pages: our own book, open over the map. Two pages side by side where there is room for them.

import { isThaumonomicon, otherBook } from '../books.ts';
import { Screen } from '../gui/screen.ts';
import { contains, mouseButtons, Rect, type Gfx, type TipLine, type Tooltip } from '../gui/core.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { invalidate } from '../gui/frame.ts';
import { itemLookup } from '../gui/widgets.ts';
import { drawMultilineTip } from '../nei/draw.ts';
import { itemsReady, loadItemKeys } from '../itemKeys.ts';
import { isPhone, type MenuRow } from '../phoneMenu.ts';
import { addMark, creditsRow } from '../book/credits.ts';
import { hitTip, itemKey, useHit } from '../book/items.ts';
import { LeafPanel, LeafView, leafWidth, PageWheel, text, type Block, type Hit } from '../book/leaf.ts';
import { Paint, Press, trim } from '../book/parts.ts';
import type { Turn } from '../book/recipe.ts';
import { accentOf, BAR, drawBook, drawClasp, drawHideTip, drawPlate, drawPlateIcon, drawTabIcon, drawTurn, INK, penArrow, PLATE_PAD } from './art.ts';
import { loadBody } from './data.ts';
import { bookLayout } from './layout.ts';
import type { PageEnv } from './leaf.ts';
import { argsOf, type Book, type Entry } from './model.ts';
import { loadAspects } from './neiRecipes.ts';
import { openingPage } from './opening.ts';
import { leafAt, leavesOf, openAt, turned, type Body, type Leaf, type Page } from './pages.ts';
import { tipOf } from './parts.ts';
import { knownOf, recipePage } from './recipePage.ts';
import type { ThaumScreen } from './screen.ts';
import { textPage } from './textPage.ts';
import { TextEditor } from '../book/textEdit.ts';
import { addEditsLink, editsRow } from '../screens/bookEdits.ts';
import { describers, exportFilters, locators, openers } from '../edit/bookEdits.ts';
import { thaumLocate } from '../edit/drift.ts';
import { bookSession, canEditBook } from '../edit/mode.ts';
import { loadEditData, type ThaumEdit } from '../edit/editData.ts';
import { exportable, KEPT_OUT, placeId, placesOf, shownOf, slotName, stepsOf, whereOf } from './editing.ts';
import { loadThaum } from './data.ts';

describers.set('thaumonomicon', async () => {
  const [data, book] = await Promise.all([loadEditData('thaumonomicon'), loadThaum()]);
  const places = data ? placesOf(data) : new Map<string, { research: string; slot: string }[]>();
  return (e) => {
    const p = places.get(placeId(e))?.[0], entry = p && book.byKey.get(p.research);
    return entry ? { group: entry.plain, part: slotName(p.slot) } : { group: e.key ?? e.path, part: '' };
  };
});
locators.set('thaumonomicon', async () => ((d) => d && thaumLocate(d, KEPT_OUT))(await loadEditData('thaumonomicon')));
openers.set('thaumonomicon', async (from, e) => {
  const data = await loadEditData('thaumonomicon'), p = data && placesOf(data).get(placeId(e))?.[0];
  if (p) (await import('./screen.ts')).openResearch(from, p.research, Number(p.slot) || 0);
});
exportFilters.set('thaumonomicon', async (edits) => exportable(await loadEditData('thaumonomicon'), edits));

/** Text for reading is larger on phones. */
const PHONE_ZOOM = 1.6;

/** What a page shows; a kind of page that is new here gets its drawing in this place. */
function blocksOf(leaf: Leaf, env: PageEnv): Block[] {
  try {
    if (!leaf.page) return openingPage(env);
    return leaf.page.t === 'text' ? textPage(leaf.page, leaf.number, env) : recipePage(leaf.page, env);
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
  private views: LeafView<Leaf>[] = [];
  /** How far each leaf is scrolled, for when the screen is built again. */
  private tops = new Map<Leaf, number>();
  private whole = new Set<string>();
  private built = '';
  private wheel = new PageWheel((d) => this.turn(d));
  /** The item under the mouse: NEI's keys act on it. */
  private item: string | null = null;
  /** Whether the tooltip is one of NEI's. */
  private nei = false;
  private turns = new Map<Page, Turn>();
  private editData: ThaumEdit | null = null;
  private editor = new TextEditor(this, 'thaumonomicon', INK, '<BR>', () => this.host?.screen === this && this.host.refresh());

  constructor(parent: Screen, map: ThaumScreen, book: Book, entry: Entry, page = 0) {
    super(parent);
    this.map = map;
    this.book = book;
    this.entry = entry;
    this.page = page;
    void Promise.all([loadItemKeys(), loadAspects(book)]).then(invalidate);
    void this.load();
    if (canEditBook('thaumonomicon')) {
      void Promise.all([loadEditData('thaumonomicon'), bookSession('thaumonomicon').load()]).then(([d]) => {
        this.editData = d;
        if (this.host?.screen === this) this.host.refresh();
      });
    }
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
    this.editor.close();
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

  /** For the phone's side menu: the tabs, and the credits. */
  menuRows(): MenuRow[] {
    return [...this.map.tabRows().map((r) => ({
      ...r, pick: () => {
        this.close();
        r.pick();
      },
    })), ...(this.canEdit ? [editsRow(this, 'thaumonomicon')] : []), creditsRow(this, this.credits)];
  }
  private credits = () => this.map.credits(this.entry);

  // ---------------------------------------------------------------- building

  private env(width: number): PageEnv {
    const { book, entry, body, failed, whole, turns } = this;
    const other = otherBook.ofResearch(entry.key, () => this.host.screen === this && this.host.refresh());
    return {
      other: other && { title: other.title, press: () => other.open(this) },
      book, entry, body, failed, whole, turns, width, accent: accentOf(book.tabs[entry.tab].key), ink: INK, arrow: penArrow,
      open: (e) => this.host.show(new BookScreen(this, this.map, book, e)),
      retry: () => {
        void this.load();
        this.host.refresh();
      },
      tip: (e) => tipOf(book, e, entry.tab),
      refresh: () => this.host.refresh(),
      edit: this.pageEdit(),
    };
  }

  // ---------------------------------------------------------------- editing (dev only)

  private get canEdit() {
    return canEditBook('thaumonomicon') && !!this.editData;
  }
  private pageEdit() {
    if (!this.canEdit) return null;
    const where = (slot: string) => whereOf(this.editData, this.entry, slot);
    return {
      can: (slot: string) => !!where(slot),
      changed: (slot: string) => !!this.editor.find(where(slot)),
      flagged: (slot: string) => !!this.editor.flag(where(slot)),
      say: (slot: string, shown: string | undefined) => {
        const e = this.editor.find(where(slot));
        const d = this.editor.flag(where(slot)), base = d?.kind === 'changed' ? d.theirs : e?.base;
        return e && shown !== undefined && base != null ? shownOf(e.text, stepsOf(base, shown)) : e?.text ?? shown;
      },
      open: (slot: string) => {
        const w = where(slot);
        if (w) this.editor.open(slot, slot === 'name' || slot === 'about' ? 0 : Number(slot), w);
      },
      editing: this.editor.editing?.slot,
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

    const zoom = phone ? PHONE_ZOOM : 1, pad = phone ? 3 : 5;
    // Only an entry known to have nothing after its opening page gets a single one in a wide window.
    const at = bookLayout(W, H, { phone, alone: !!this.body && this.leaves.length === 1, zoom });
    this.paired = at.split > 0;
    const rect = (b: { x: number; y: number; w: number; h: number }) => new Rect(b.x, b.y, b.w, b.h);
    const { key } = this.book.tabs[this.entry.tab];
    this.root.add(new Paint(rect(at.frame), (gfx) => drawBook(gfx, at)));

    // ---- the pages
    for (const v of this.views) this.tops.set(v.leaf, v.getScrollY());
    const shown = this.shown();
    this.built = this.known();
    this.views = [];
    at.pages.forEach((page, i) => {
      const leaf = shown[i], foot = at.feet[i];
      if (!leaf) {
        // Nothing follows here: the tab's sign, faintly.
        this.root.add(new Paint(rect(page), (gfx) => {
          const alpha = gfx.g.globalAlpha;
          gfx.g.globalAlpha = alpha * 0.16;
          drawTabIcon(gfx, key, page.x + Math.floor((page.w - 72) / 2), page.y + Math.floor((page.h - 72) / 2), 72, true);
          gfx.g.globalAlpha = alpha;
        }));
        return;
      }
      let paint = () => {};
      const box = this.editor.editing?.leaf === leaf.number ? this.editor.build(page, () => {
        paint();
        this.editor.follow(view);
      }) : page;
      const view = this.root.add(new LeafView(rect(box), leaf, (d) => this.turn(d)));
      view.setZoom(zoom);
      view.bar = BAR;
      paint = () => {
        view.children = [];
        view.add(new LeafPanel(blocksOf(leaf, this.env(leafWidth(view, pad))), view, useHit, (hit) => this.hover(hit), { pad }));
      };
      paint();
      view.setScrollY(this.tops.get(leaf) ?? 0);
      this.views.push(view);
      const says = this.pageText(leaf);
      this.root.add(new Paint(rect(foot), (gfx) => drawString(gfx, says, foot.x + Math.floor((foot.w - stringWidth(says)) / 2), foot.y + foot.h - 9, INK.dim)));
    });

    // ---- what lies on them
    const { plate, clasp } = at, shut = rect(clasp);
    const name = trim(this.entry.plain, plate.w - 16 - PLATE_PAD * 2);
    this.root.add(new Paint(rect(plate), (gfx) => drawPlate(gfx, name, plate.x, plate.y, plate.w, plate.h, (x, y) => drawPlateIcon(gfx, this.book, this.entry, x, y))));
    this.root.add(new Press(shut, (gfx, mx, my) => drawClasp(gfx, shut.rx, shut.ry, clasp.w, contains(shut, mx, my)), () => this.close(), 'Back to the map'));
    for (const d of [-1, 1]) {
      if (turned(this.leaves.length, this.leaf, d, this.paired) === null) continue;
      const r = rect(d < 0 ? at.back : at.on);
      this.root.add(new Press(r, (gfx, mx, my) => drawTurn(gfx, r.rx, r.ry, r.rw, r.rh, d > 0, contains(r, mx, my), d > 0 || this.paired), () => this.turn(d)));
    }
    if (this.canEdit) addEditsLink(this, 'thaumonomicon');
    addMark(this, this.credits);
  }

  private pageText({ number, last }: Leaf): string {
    return this.body && number ? `Page${last ? 's' : ''} ${last ? `${number}-${last}` : number} of ${this.body.pages.length}` : '';
  }

  // ---------------------------------------------------------------- drawing

  draw(gfx: Gfx, mx: number, my: number) {
    this.map.draw(gfx, -1, -1);
    gfx.fill(0, 0, this.width, this.height, 0xb00c0806);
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
    const { tip, nei, item } = hitTip(hit);
    this.nei = nei;
    this.item = item;
    return tip;
  }
  drawTooltip(gfx: Gfx, lines: (string | TipLine)[], mx: number, my: number) {
    if (this.nei) drawMultilineTip(gfx, lines, mx + 12, my - 12, this.width, this.height);
    else drawHideTip(gfx, lines, mx, my, this.width, this.height);
  }

  // ---------------------------------------------------------------- input

  scroll(mx: number, my: number, d: number) {
    return this.popup ? super.scroll(mx, my, d) : this.wheel.scroll(this.views, mx, my, d);
  }

  key(e: KeyboardEvent) {
    if (this.popup || e.ctrlKey || e.metaKey || e.altKey) return super.key(e);
    const k = e.key.toLowerCase();
    if (this.editor.editing && k === 'escape') {
      this.editor.close();
      this.host.refresh();
      return true;
    }
    if (this.item && itemKey(this.item, e)) return true;
    if (this.item && k === 'g') {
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
