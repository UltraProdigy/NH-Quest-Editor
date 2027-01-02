// NEI's recipe window (GuiRecipe, GTNH NotEnoughItems): the recipes ("R") or usages ("U") of an
// item, one tab per handler, paged, with the handler's catalysts in a panel on the left.
//
// Layout, all in GUI pixels, follows GuiRecipe.initGui with GTNH's settings (JEI-style 24 px tabs,
// catalysts in a grid, a window at most 370 high):
// - the window is 176 wide, centred, drawn from recipebg.png as a nine-slice with 5 px borders;
// - row 1 (y + 3): "<" handler ">" buttons around the handler name;
// - row 2 (y + 17): "<" page ">" buttons, the recipe search toggle and "Page n/m";
// - recipes from y + 32, each RecipeWidget handler height + yShift tall, as many as fit;
// - tabs above the window, catalysts to its left.
//
// NEI 2.9.19 redrew the window with textures of its own (nei:textures/gui/recipe/), and versions
// that ship them (neiGui 2) get that layout instead:
// - the window from window.png, with the header in two 12 px bars at y + 5 and y + 19;
// - recipes from y + 33, spread evenly down the page;
// - 24x27 tabs, 23 apart, overlapping the window by 4 px;
// - catalysts on the left and the recipe options on the right, each in a panel of its own.

import { Screen } from '../gui/screen.ts';
import { type Gfx, type GuiRect, type Tooltip, type TipLine, type TouchView, keys as heldKeys, pointer, SwipePager } from '../gui/core.ts';
import { texture } from '../gui/assets.ts';
import { animating, invalidate } from '../gui/frame.ts';
import { PanelTextField } from '../gui/textfield.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { splitString } from '../gui/text.ts';
import { word, hotkey } from '../lib/gameWords.ts';
import {
  handlerList, recipe as getRecipe, recipesFor, usagesFor, slotItem, slotItems, slotObj, slotAmount, drawNeiItem, drawStackSize,
  itemTooltipLines, itemKeyAt, itemName, itemIndexOf, shiftSlot, questTab, extraRecipes, structureTab, loadRecipe, loadTooltips, tooltipData,
  type HandlerRecipes, type RecipeNote, type StructurePage,
} from './data.ts';
import { getRecipeFilter, type RecipeStackRef } from './search.ts';
import { recipeSlots, recipeHeight, drawRecipeWidget, formatChance, questTitle, type PlacedSlot } from './handlers.ts';
import type { NeiHandler, NeiRecipe } from './model.ts';
import { descriptionPlaces } from './gt.ts';
import {
  Btn, type Rect, inside, nineSlice, guiButton, neiButton, drawMultilineTip, hotkeyLines, LINESPACE,
  drawSprite, skinButton, recipeTex, OPTION_ICON_COLORS, ICON_COLORS, FAVORITE_ICON_COLORS,
} from './draw.ts';
import { isPhone, type MenuRow } from '../phoneMenu.ts';
import { actionRects, actionRow, actionShift, barHeight, phoneLayout, phoneScale, type PhoneLayout } from './phoneRecipe.ts';
import { ItemPanelOverlay, addToHistory, bookmarkHotkeys, searchItemOf } from './itemPanel.ts';
import { toggleItem, toggleRecipe, recipeAmount, recipeIdOf, parseRecipeId, isRecipeBookmarked, type RecipeStack } from './bookmarks.ts';
import { favoriteOf, setFavorite, favoritesFirst, favoritesFirstOn, toggleFavoritesFirst, allFavorites } from './favorites.ts';
import { neiGui } from '../version.ts';
import { shareLink, recipeRoute } from '../share.ts';
import { copy, showLink } from '../copyLink.ts';
import { drawAsNei } from '../book/draw.ts';
import { previewMode } from '../address.ts';
import { previewHeight, previewGap } from '../previewSize.ts';

export type RecipeMode = 'recipe' | 'usage';

const X_SIZE = 176;
const TAB = 24;
const MAX_HEIGHT = 370;
const BUTTON_W = 13, BUTTON_H = 12;
const BORDER = 5, TRANSPARENCY = 4;
// NEI 2.9.19+: tab size and spacing, header height, nav button size.
const TAB2_H = 27, TAB2_STEP = 23, HEADER2 = 33, NAV = 12;

/** On phones: the room for an arrow beside the tabs, and how far a swipe goes before it turns a page. */
const TAB_ARROW = 15, PHONE_SWIPE = 16;

/** Where a recipe widget sits on the current page. */
interface Placed { recipe: number; x: number; y: number; h: number }

/** A one-pixel box. */
function outline(gfx: Gfx, x: number, y: number, w: number, h: number, color: number) {
  gfx.fill(x, y, w, 1, color);
  gfx.fill(x, y + h - 1, w, 1, color);
  gfx.fill(x, y + 1, 1, h - 2, color);
  gfx.fill(x + w - 1, y + 1, 1, h - 2, color);
}

/** A vanilla button of any size. */
function plainButton(gfx: Gfx, r: Rect, label: string, state: Btn) {
  const img = texture('minecraft:textures/gui/widgets.png');
  if (img) nineSlice(gfx, img, 0, 46 + state * 20, 200, 20, img.width / 256, r.x, r.y, r.w, r.h, 3);
  drawString(gfx, label, r.x + Math.trunc((r.w - stringWidth(label)) / 2), r.y + Math.trunc((r.h - 8) / 2), state === Btn.DISABLED ? 0xffa0a0a0 : state === Btn.HOVER ? 0xffffffa0 : 0xffe0e0e0, true);
}

/** NEIClientUtils.cropText. */
function cropText(s: string, w: number) {
  if (stringWidth(s) <= w) return s;
  if (w <= stringWidth('...')) return '...';
  let out = '';
  for (const ch of s) {
    if (stringWidth(out + ch) > w - stringWidth('...')) break;
    out += ch;
  }
  return out + '...';
}

/** Called when an item in a recipe is clicked: open its recipes (left) or usages (right). */
export type OpenLookup = (from: Screen, key: string, mode: RecipeMode, rid?: string) => void;

export class RecipeScreen extends Screen {
  useMargins = false;
  /** An NEI screen: the E key closes all of them at once. */
  readonly neiScreen = true;
  /** On phones the window covers the place of NEI's options button. */
  get coversOptions() {
    return !!this.phone;
  }
  /** Index into `list` of the open handler, and the page within it. */
  type = 0;
  page = 0;
  private tabPage = -1;
  private gl = 0;
  private gt = 0;
  private xSize = X_SIZE;
  /** Where everything is on a phone; null elsewhere. */
  private phone: PhoneLayout | null = null;
  private catPage = 0;
  private ySize = 0;
  private pages: number[][] = [];
  /** Space above the first recipe and between recipes, per page (RecipePageManager.buildSpreadGaps). */
  private gaps: { top: number; gap: number }[] = [];
  /** The window NEI 2.9.19 redrew. */
  private readonly modern = neiGui() >= 2;
  /** NEI's item panel and search around the window. */
  private overlay = new ItemPanelOverlay((key, mode, rid) => this.open(this, key, mode, rid));
  /** A recipe to show first (a bookmark's saved recipe): its page is found once paginated. */
  private pendingRecipe: number | undefined;
  /** That recipe, which link previews show alone and which a visit lights up briefly once drawn (at = when). */
  private target: { recipe: number; at: number } | null = null;
  /** RecipeSearchBar: whether its field is open, and the open handler's recipes that pass it once worked out. */
  private searchOpen = false;
  private found: Set<number> | null = null;
  private searchRun = 0;
  private searchTimer = 0;
  private readonly searchField = this.makeSearchField();

  constructor(
    parent: Screen | null,
    public mode: RecipeMode,
    public itemKey: string,
    public list: HandlerRecipes[],
    private open: OpenLookup,
    start?: { handler?: string; page?: number; recipe?: number },
  ) {
    super(parent);
    if (start?.handler) {
      const i = list.findIndex((e) => handlerList()[e.handler]?.id === start.handler);
      if (i >= 0) {
        this.type = i;
        this.pendingRecipe = start.recipe;
        if (start.recipe !== undefined) this.target = { recipe: start.recipe, at: 0 };
      }
    }
    if (start?.page) this.page = Math.max(0, start.page - 1);
  }

  route() {
    const h = this.handler();
    let r = `#/${this.mode}/${encodeURIComponent(this.itemKey)}`;
    if (h && (this.type > 0 || this.page > 0)) r += `/${encodeURIComponent(h.id)}`;
    if (this.page > 0) r += `/${this.page + 1}`;
    return r;
  }
  title() {
    const i = itemIndexOf(this.itemKey);
    const name = i !== undefined ? itemName(i) : this.itemKey;
    return `${name} · ${this.mode === 'recipe' ? 'Recipes' : 'Uses'}`;
  }

  /** The machines, for the phone menu. */
  menuRows(): MenuRow[] {
    return this.list.flatMap(({ handler }, i): MenuRow[] => {
      const h = handlerList()[handler];
      if (!h) return [];
      const icon = h.icon !== undefined ? slotItems(h.icon)[0] : undefined;
      return [{
        name: (h.tab ?? h.name).trim(),
        here: i === this.type,
        pick: () => i !== this.type && this.setType(i),
        icon: (gfx, x, y) => void (icon !== undefined && icon >= 0 && drawAsNei(gfx, itemKeyAt(icon), x - 1, y - 1, 14)),
      }];
    });
  }

  private handler(): NeiHandler | undefined {
    return handlerList()[this.list[this.type]?.handler];
  }
  /** Recipe numbers of the open handler (all of them for a catalyst lookup). */
  /** BlockRenderer6343's tab: the page of the structure shown, made when first needed. */
  private sp: { key: string; page: StructurePage | null } | null = null;
  private structurePage(): StructurePage | null {
    const h = this.handler();
    const r = this.pages[this.page]?.[0];
    if (h?.kind !== 'structure' || r === undefined) return null;
    const key = `${h.id}/${r}`;
    if (this.sp?.key !== key) {
      this.sp = { key, page: null };
      this.sp.page = structureTab.page(h, r, {
        key: this.itemKey,
        mode: this.mode,
        open: (k, m) => this.open(this, k, m),
        changed: () => this.layoutOverlay(),
      });
    }
    return this.sp.page;
  }

  private allRecipes(): number[] {
    const e = this.list[this.type];
    if (!e) return [];
    const h = handlerList()[e.handler];
    const all = e.recipes ?? Array.from({ length: h?.count ?? 0 }, (_, i) => i);
    return h && favoritesFirstOn() && h.kind !== 'structure' ? favoritesFirst(all, h.id, allFavorites()) : all;
  }
  private recipes(): number[] {
    const all = this.allRecipes(), found = this.found;
    return found ? all.filter((r) => found.has(r)) : all;
  }

  // ---------------------------------------------------------------- recipe search

  private searchable() {
    const h = this.handler();
    return !!h && h.kind !== 'structure' && h.kind !== 'quest';
  }
  private searching() {
    return this.searchOpen && this.searchable();
  }

  private makeSearchField() {
    const box = (): Rect => this.searchBox();
    // The field draws its text 4 px in; NEI's sits 3 px down in a 14 px box.
    const rect: GuiRect = { parent: null, x: () => box().x, y: () => box().y - 1, w: () => box().w, h: () => box().h, depth: () => 0 };
    const f = new PanelTextField(rect);
    f.background = false;
    f.onChange = () => this.refilter();
    f.onEnter = () => f.unfocus();
    return f;
  }

  /** RecipeSearchBar.place: the field after the toggle, leaving 40 px of the plate for the page count. */
  private searchBox(): Rect {
    if (this.phone) {
      const { page, search, sort, wide } = this.phone;
      if (wide) return page;
      const x = search.x + search.w + 1, end = sort ? sort.x + sort.w : page.x + page.w;
      return { x, y: page.y + Math.trunc((page.h - 14) / 2), w: end - x, h: 14 };
    }
    const sb = this.searchButton(), pa = this.pageArea();
    const x = sb.x + sb.w + 1;
    return { x, y: sb.y - 1, w: pa.x + pa.w - sb.x - sb.w - 40, h: 14 };
  }

  private toggleSearch() {
    this.searchOpen = !this.searchOpen;
    if (this.searchOpen) this.searchField.focus();
    else {
      this.searchField.setText('');
      this.searchField.unfocus();
    }
    this.refilter(true);
  }

  private clearSearch() {
    this.searchField.setText('');
    this.refilter(true);
  }

  /** Works out which of the open handler's recipes pass the search (their chunks loaded first). */
  private refilter(now = false) {
    clearTimeout(this.searchTimer);
    const run = ++this.searchRun;
    const filter = this.searching() ? getRecipeFilter(this.searchField.text) : null;
    if (!filter) {
      if (this.found) {
        this.found = null;
        this.repaginate();
      }
      return;
    }
    this.searchTimer = window.setTimeout(async () => {
      const e = this.list[this.type], h = this.handler();
      if (!e || !h) return;
      const all = this.allRecipes();
      if (!tooltipData()) await loadTooltips();
      const recs = await Promise.all(all.map((r) => loadRecipe(e.handler, r)));
      if (run !== this.searchRun) return;
      const t = performance.now(), found = new Set<number>();
      all.forEach((r, i) => {
        const rec = recs[i];
        if (!rec) return;
        const stacks: RecipeStackRef[] = recipeSlots(h, rec, t).map((ps) => ({ role: ps.other ? 'other' : ps.input ? 'input' : 'output', items: slotItems(ps.slot) }));
        if (filter(stacks, searchItemOf)) found.add(r);
      });
      this.found = found;
      this.repaginate();
    }, now ? 0 : 120);
  }

  private repaginate() {
    this.page = 0;
    this.target = null;
    this.scrollY = 0;
    this.paginate();
    this.layoutOverlay();
    this.host.notify(this);
    invalidate();
  }

  /** The open field over the page bar, with the page count in the 40 px after it. */
  private drawSearch(gfx: Gfx, mx: number, my: number) {
    const r = this.searchBox();
    gfx.fill(r.x, r.y, r.w, r.h, 0xffa0a0a0);
    gfx.fill(r.x + 1, r.y + 1, r.w - 2, r.h - 2, 0xff000000);
    const f = this.searchField, none = !!f.text.trim() && !!this.found && !this.found.size;
    f.colors = { text: none ? (f.focused ? 0xffcc3300 : 0xff993300) : f.focused ? 0xffe0e0e0 : 0xff909090, watermark: 0 };
    f.draw(gfx, mx, my);
    if (this.phone) return;
    const count = cropText(`${this.page + 1}/${Math.max(1, this.pages.length)}`, 40 - 2);
    const sb = this.searchButton();
    drawString(gfx, count, r.x + r.w + 20 - Math.trunc(stringWidth(count) / 2), sb.y + Math.trunc((sb.h - 9) / 2) + 1, 0xffffffff, true);
  }

  /** On phones, whatever shows the open handler's recipes best. */
  ownScale(W: number, H: number, dpr: number) {
    const h = this.handler();
    if (!h || previewMode || !isPhone()) return null;
    const tallest = h.heights && h.kind !== 'structure' ? this.allRecipes().reduce((n, r) => Math.max(n, recipeHeight(h, null, r)), 0) : h.height;
    return phoneScale(W, H, dpr, Math.max(166, h.width ?? 166), tallest + h.yShift, this.catalystCount(h));
  }

  /** A multiblock's blocks aren't known until it has loaded: their place is kept. */
  private catalystCount(h: NeiHandler) {
    return h.kind === 'structure' ? 99 : h.catalysts.length;
  }

  build() {
    const W = this.width, H = this.height, h = this.handler();
    this.phone = null;
    if (h && !previewMode && isPhone()) {
      this.phone = phoneLayout(W, H, barHeight(this.host.scale, window.devicePixelRatio || 1), this.catalystCount(h), this.modern);
      ({ x: this.gl, y: this.gt, w: this.xSize, h: this.ySize } = this.phone.window);
      this.tabPage = -1;
      return this.paginate();
    }
    this.xSize = X_SIZE;
    this.gl = Math.floor((W - X_SIZE) / 2);
    if (this.modern) {
      // GuiRecipe.initGui (2.9): the subset widget above, the centred search field below.
      const avail = H - 18 - 20 - TAB2_H;
      this.ySize = Math.min(avail, MAX_HEIGHT);
      this.gt = 18 + TAB2_H - 3 + Math.trunc((avail - this.ySize) / 2);
    } else {
      this.ySize = Math.min(H - 22 - 22 - TAB, MAX_HEIGHT);
      this.gt = Math.max(22 - 3 + TAB, Math.floor((H - this.ySize) / 2));
    }
    this.paginate();
    // Link preview pictures: a window just tall enough for the page shown, or for the recipe a link names.
    if (previewMode) {
      const page = this.pages[this.page];
      if (this.target && page?.includes(this.target.recipe)) {
        this.pages[this.page] = [this.target.recipe];
        this.gaps[this.page] = { top: 0, gap: 0 };
      }
      this.fitToPage();
    }
    this.layoutOverlay();
  }

  private fitToPage() {
    const h = this.handler();
    const page = this.pages[this.page];
    if (!h || !page) return;
    const used = page.reduce((n, r) => n + recipeHeight(h, null, r) + h.yShift, 0);
    const y = previewHeight(used, this.ySize, this.ySize - this.container().h);
    this.gt += Math.trunc((this.ySize - y) / 2);
    this.ySize = y;
    if (page.length === 1 && this.target) return;
    if (this.pages.length === 1) return this.paginate();
    // Paginating again at this height would move recipes to other pages: only the spacing follows.
    if (this.modern && h.multiple !== false && this.gaps[this.page].gap > 0) {
      const gap = previewGap(this.container().h, used, page.length);
      this.gaps[this.page] = { top: gap, gap };
    }
  }

  /**
   * GuiRecipe.hideItemPanelSlot: no item panel slot under the window (tabs included), the
   * catalysts or the recipe container, which a wide handler (Avaritia's) makes wider than the window.
   */
  private layoutOverlay() {
    if (this.phone) return;
    const cat = this.catalysts();
    const c = this.container();
    const cw = Math.max(c.w, this.handler()?.width ?? 166);
    const tabs = this.modern ? TAB2_H - 4 : TAB;
    const opts = this.options();
    this.overlay.layout(this.width, this.height, { x: this.gl, y: this.gt, w: X_SIZE, h: this.ySize }, [
      { x: this.gl, y: this.gt - tabs, w: X_SIZE, h: this.ySize + tabs },
      { x: c.x, y: c.y, w: cw, h: c.h },
      ...(cat ? [cat.rect] : []),
      ...(opts?.panel ? [opts.panel] : []),
    ]);
  }

  /** The height a recipe takes on a page, on phones with the buttons under it. */
  private stepOf(h: NeiHandler, r: number) {
    const rh = recipeHeight(h, null, r) + h.yShift;
    return rh + (this.phone && h.kind !== 'structure' ? actionRow(this.phone, rh) : 0);
  }

  /** RecipePageManager.rebuildPages: as many recipe widgets per page as fit (at least one). */
  private paginate() {
    const h = this.handler();
    const avail = this.container().h;
    this.pages = [];
    this.gaps = [];
    if (!h) return;
    let page: number[] = [];
    let used = 0;
    // HandlerInfo.multipleWidgetsAllowed: some handlers show one recipe per page.
    const one = h.multiple === false;
    for (const r of this.recipes()) {
      const rh = this.stepOf(h, r);
      if (page.length && (one || used + rh > avail)) {
        this.pages.push(page);
        page = [];
        used = 0;
      }
      page.push(r);
      used += rh;
    }
    if (page.length) this.pages.push(page);
    this.gaps = this.pages.map(() => ({ top: 0, gap: 0 }));
    if (this.modern && !one) this.spreadGaps(h, avail);
    if (this.pendingRecipe !== undefined) {
      const at = this.pages.findIndex((p) => p.includes(this.pendingRecipe!));
      if (at >= 0) this.page = at;
      this.pendingRecipe = undefined;
    }
    this.page = Math.min(this.page, Math.max(0, this.pages.length - 1));
    this.scrollY = Math.min(this.scrollY, this.overflow());
    if (this.tabPage < 0) this.tabPage = Math.floor(this.type / this.tabsPerPage());
  }

  /**
   * RecipePageManager.buildSpreadGaps (evenRecipeSpacing, on by default): the space left on a page
   * goes evenly above and between its recipes. The last page keeps the spacing of a full one.
   */
  private spreadGaps(h: NeiHandler, avail: number) {
    const height = (r: number) => this.stepOf(h, r);
    const max = this.pages.reduce((m, p) => p.reduce((n, r) => Math.max(n, height(r)), m), 0);
    const slots = max > 0 ? Math.trunc(avail / max) : 0;
    if (slots <= 1) return;
    this.pages.forEach((page, i) => {
      const total = page.reduce((n, r) => n + height(r), 0);
      let gap = Math.trunc((avail - total) / (page.length + 1));
      if (i === this.pages.length - 1) {
        gap = Math.min(gap, i > 0 ? this.gaps[i - 1].top : Math.trunc((avail - slots * max) / (slots + 1)));
      }
      if (gap >= 0) this.gaps[i] = { top: gap, gap };
    });
  }

  private setType(i: number) {
    const n = this.list.length;
    this.type = ((i % n) + n) % n;
    this.page = 0;
    this.target = null;
    this.scrollY = 0;
    this.found = null;
    this.catPage = 0;
    // Another handler's recipes may need another scale.
    if (this.phone) this.host.refresh();
    this.tabPage = Math.floor(this.type / this.tabsPerPage());
    this.paginate();
    this.layoutOverlay();
    this.host.notify(this);
    this.refilter(true);
  }
  private changePage(d: number) {
    const n = this.pages.length;
    if (n <= 1) return;
    this.page = (((this.page + d) % n) + n) % n;
    this.target = null;
    this.scrollY = 0;
    this.host.notify(this);
  }

  // ---------------------------------------------------------------- geometry

  /** 2.9: NavigationBar.place, the handler bar at y + 5 and the page bar under it. */
  private navBar(row: 0 | 1): Rect {
    return { x: this.gl + BORDER, y: this.gt + 5 + row * (NAV + 2), w: X_SIZE - 2 * BORDER, h: NAV };
  }
  private navButtons(row: 0 | 1): [Rect, Rect] {
    if (this.phone) return row ? this.phone.pages : this.phone.types;
    const b = this.navBar(row);
    return [
      { x: b.x, y: b.y, w: NAV, h: NAV },
      { x: b.x + b.w - NAV, y: b.y, w: NAV, h: NAV },
    ];
  }
  /** 2.9: the bar's plate between its buttons, after the search toggle on the page bar. */
  private navPlate(row: 0 | 1): Rect {
    if (this.phone) return row ? this.phone.page : this.phone.type;
    const b = this.navBar(row);
    const inset = row ? NAV + 2 : 0;
    return { x: b.x + NAV + 2 + inset, y: b.y, w: b.w - (NAV + 2) * 2 - inset, h: NAV };
  }

  private typeButtons(): [Rect, Rect] {
    if (this.modern || this.phone) return this.navButtons(0);
    const y = this.gt + 3;
    return [
      { x: this.gl + BORDER, y, w: BUTTON_W, h: BUTTON_H },
      { x: this.gl + X_SIZE - BORDER - BUTTON_W + 1, y, w: BUTTON_W, h: BUTTON_H },
    ];
  }
  private pageButtons(): [Rect, Rect] {
    if (this.modern || this.phone) return this.navButtons(1);
    const y = this.gt + 17;
    return [
      { x: this.gl + BORDER, y, w: BUTTON_W, h: BUTTON_H },
      { x: this.gl + X_SIZE - BORDER - BUTTON_W + 1, y, w: BUTTON_W, h: BUTTON_H },
    ];
  }
  private typeArea(): Rect {
    if (this.modern || this.phone) return this.navPlate(0);
    const [p, n] = this.typeButtons();
    return { x: p.x + BUTTON_W, y: p.y, w: n.x - p.x - BUTTON_W - 1, h: BUTTON_H };
  }
  private pageArea(): Rect {
    if (this.modern || this.phone) return this.navPlate(1);
    const [p, n] = this.pageButtons();
    return { x: p.x + BUTTON_W, y: p.y, w: n.x - p.x - BUTTON_W - 1, h: BUTTON_H };
  }
  private searchButton(): Rect {
    if (this.phone) return this.phone.search;
    if (this.modern) {
      const b = this.navBar(1);
      return { x: b.x + NAV + 2, y: b.y, w: NAV, h: NAV };
    }
    return { x: this.gl + BORDER + BUTTON_W, y: this.gt + 17, w: 12, h: 12 };
  }
  private container(): Rect {
    if (this.phone) return this.phone.recipes;
    if (this.modern) return { x: this.gl + BORDER, y: this.gt + HEADER2, w: X_SIZE - 2 * BORDER, h: this.ySize - HEADER2 - BORDER };
    return { x: this.gl + 3, y: this.gt + 32, w: X_SIZE - 6, h: this.ySize - 32 - 4 };
  }

  /** 2.9: GuiRecipeTabs.place, with the tabs centred in the navigation's width. */
  private tabsWidth() {
    return Math.min(this.width, X_SIZE);
  }
  private tabsPerPage() {
    if (this.phone) {
      const step = this.modern ? TAB2_STEP : TAB, w = this.phone.tabs.w;
      const all = Math.floor(w / step);
      return Math.max(1, this.list.length <= all ? all : Math.floor((w - 2 * TAB_ARROW) / step));
    }
    if (this.modern) return Math.max(1, Math.floor((this.tabsWidth() - 4) / TAB2_STEP));
    return Math.max(1, Math.floor((X_SIZE - 4) / TAB));
  }
  private tabArea(): Rect {
    if (this.phone) {
      const { x, w: room } = this.phone.tabs, h = this.modern ? TAB2_H : TAB;
      const w = this.tabsPerPage() * (this.modern ? TAB2_STEP : TAB);
      return { x: x + Math.trunc((room - w) / 2), y: this.gt + (this.modern ? 4 : 3) - h, w, h };
    }
    if (this.modern) {
      const w = this.tabsPerPage() * TAB2_STEP, tw = this.tabsWidth();
      const x = Math.trunc((this.width - tw) / 2) + Math.trunc((tw - w) / 2);
      return { x, y: this.gt - TAB2_H + 4, w, h: TAB2_H };
    }
    return { x: this.gl + 4, y: this.gt - TAB + 3, w: this.tabsPerPage() * TAB, h: TAB };
  }
  private tabArrows(): [Rect, Rect] | null {
    if (this.list.length <= this.tabsPerPage()) return null;
    const a = this.tabArea();
    if (this.phone) {
      const y = this.gt - 23, w = TAB_ARROW - 1;
      return [
        { x: a.x - w, y, w, h: 22 },
        { x: a.x + a.w + 1, y, w, h: 22 },
      ];
    }
    if (this.modern) {
      const y = this.gt - 20 + 1;
      return [
        { x: a.x - 8 + 1, y, w: 8, h: 20 },
        { x: a.x + a.w - 1, y, w: 8, h: 20 },
      ];
    }
    return [
      { x: a.x - 8 + 1, y: a.y + 2, w: 8, h: TAB - 4 },
      { x: a.x + a.w - 1, y: a.y + 2, w: 8, h: TAB - 4 },
    ];
  }
  private tabs(): { i: number; r: Rect }[] {
    const per = this.tabsPerPage();
    const a = this.tabArea();
    const step = this.modern ? TAB2_STEP : TAB;
    const size = this.modern ? { w: 24, h: TAB2_H } : { w: TAB, h: TAB };
    const out = [];
    for (let k = 0; k < per; k++) {
      const i = this.tabPage * per + k;
      if (i >= this.list.length) break;
      out.push({ i, r: { x: a.x + k * step, y: a.y, ...size } });
    }
    return out;
  }

  /**
   * 2.9: GuiRecipeOptions, right of the window. Of its buttons only "favourites first" applies
   * here ("craftable first" needs an inventory), off as it starts.
   */
  private options(): { panel: Rect | null; button: Rect } | null {
    if (this.phone) return this.phone.sort && !(this.searching() && !this.phone.wide) ? { panel: null, button: this.phone.sort } : null;
    if (!this.modern || !this.handler()) return null;
    const x = this.gl + X_SIZE - BORDER, y = this.gt;
    return { panel: { x, y, w: 2 + 5 + 16, h: 5 * 2 + 16 }, button: { x: x + 2, y: y + 5, w: 16, h: 16 } };
  }

  /** GuiRecipeCatalyst: a grid of 16 px slots, filled column by column from the right. */
  private catalysts(): { rect: Rect; slots: { x: number; y: number; slot: number; n: number }[]; more?: Rect } | null {
    const h = this.handler();
    const sp = this.structurePage();
    const items = sp ? sp.catalysts() : (h?.catalysts ?? []).map((c) => ({ i: slotItems(c)[0], n: 1 })).filter(({ i }) => i !== undefined && i >= 0);
    if (!items.length) return null;
    if (this.phone) {
      const at = this.phone.catalysts;
      if (!at) return null;
      const { rect, cols, rows } = at;
      const cell = (i: number) => ({ x: rect.x + Math.floor(i / rows) * 18 + 1, y: rect.y + (i % rows) * 18 + 1 });
      // Those that don't fit are a page further, with a button for it in the last place.
      const room = cols * rows, more = items.length > room, per = more ? room - 1 : room;
      const page = this.catPage % Math.ceil(items.length / per);
      return {
        rect,
        slots: items.slice(page * per, (page + 1) * per).map(({ i: slot, n }, i) => ({ ...cell(i), slot, n })),
        ...(more ? { more: { ...cell(room - 1), w: 16, h: 16 } } : {}),
      };
    }
    const avail = this.ySize - 5;
    const perCol = Math.floor(Math.max(0, avail - 2 - 12) / 16);
    if (perCol <= 0) return null;
    const cols = Math.ceil(items.length / perCol);
    const rows = Math.ceil(items.length / cols);
    // 2.9 pads by 6 (3 on the window's side) and overlaps the window by 5.
    const padBlock = this.modern ? 6 : 7, padStart = this.modern ? 6 : 7, padEnd = 3;
    const w = cols * 16 + padStart + padEnd;
    const hh = rows * 16 + padBlock * 2;
    const x = this.gl - w + (this.modern ? 5 : 4), y = this.gt;
    const slots = items.map(({ i: slot, n }, i) => ({
      x: x + padStart + cols * 16 - 16 - Math.floor(i / rows) * 16,
      y: y + padBlock + (i % rows) * 16,
      slot,
      n,
    }));
    return { rect: { x, y, w, h: hh }, slots };
  }

  /** The recipe widgets on the current page. */
  private placed(): Placed[] {
    const h = this.handler();
    const c = this.container();
    const out: Placed[] = [];
    if (!h) return out;
    // GuiRecipe.updateContainerSize: a handler wider than the container widens it (overflow is
    // allowed by default), and each widget (at least 166 wide) is centred in it.
    const w = Math.max(166, h.width ?? 166);
    const cw = Math.max(c.w, h.width ?? 166);
    const { top, gap } = this.gaps[this.page] ?? { top: 0, gap: 0 };
    let y = c.y + top - this.scrollY;
    for (const r of this.pages[this.page] ?? []) {
      const rh = recipeHeight(h, null, r) + h.yShift;
      const left = this.phone ? actionShift(this.phone, w, rh) : 0;
      out.push({ recipe: r, x: c.x + Math.trunc((cw - w) / 2) - left, y, h: rh });
      y += this.stepOf(h, r) + gap;
    }
    return out;
  }

  /** How far a page taller than the recipe area is scrolled down (NEI's ScrollContainer). */
  private scrollY = 0;
  /** How much of the page does not fit the recipe area. */
  private overflow(): number {
    const h = this.handler();
    const page = this.pages[this.page];
    if (!h || !page || this.structurePage()) return 0;
    const used = page.reduce((n, r) => n + this.stepOf(h, r), 0);
    return Math.max(0, used - this.container().h);
  }
  private scrollTo(y: number) {
    const v = Math.max(0, Math.min(this.overflow(), Math.round(y)));
    if (v === this.scrollY) return false;
    this.scrollY = v;
    this.host.invalidate();
    return true;
  }
  /** Whether the mouse is where the recipes show: a scrolled page's stacks outside its area are hidden. */
  private inRecipes(mx: number, my: number) {
    return this.scrollY === 0 && this.overflow() === 0 ? true : inside(this.container(), mx, my);
  }
  private scroller: TouchView = (() => {
    let y0 = 0, x0 = 0, s0 = 0, turned = false;
    return {
      zoomable: false,
      beginDrag: (mx: number, my: number) => {
        x0 = mx;
        y0 = my;
        s0 = this.scrollY;
        turned = false;
      },
      dragTo: (mx: number, my: number) => {
        if (turned) return;
        const dx = mx - x0, dy = my - y0;
        if (Math.abs(dx) > 24 && Math.abs(dx) > 2 * Math.abs(dy)) {
          turned = true;
          this.changePage(dx < 0 ? 1 : -1);
        } else this.scrollTo(s0 - dy);
      },
      endDrag: () => {},
      stopFling: () => {},
      pointAt: (): [number, number] => [0, 0],
      zoomLevel: () => 1,
      pinchTo: () => {},
    };
  })();

  /** The quest whose name is under the mouse, in BetterQuesting's tab. */
  private questAt(mx: number, my: number): string | null {
    const h = this.handler();
    if (h?.kind !== 'quest' || !this.inRecipes(mx, my)) return null;
    for (const p of this.placed()) {
      const rec = getRecipe(this.list[this.type].handler, p.recipe);
      if (!rec?.q) continue;
      const t = questTitle(rec).rect;
      if (inside({ x: p.x + t.x, y: p.y + h.yShift + t.y, w: t.w, h: t.h }, mx, my)) return rec.q;
    }
    return null;
  }

  /**
   * GuiRecipe.getFocusedRecipe: the recipe widget under the mouse, with its ingredients and results
   * as NEI's Recipe.of(handler, index) collects them (not the furnace's fuel or other extras).
   */
  private focusedRecipe(mx: number, my: number) {
    const h = this.handler();
    if (!h || !this.inRecipes(mx, my)) return null;
    const w = Math.max(166, h.width ?? 166);
    for (const p of this.placed()) {
      if (inside({ x: p.x, y: p.y, w, h: p.h }, mx, my)) return this.recipeStacks(p.recipe);
    }
    return null;
  }

  /** Recipe.of(handler, index): a recipe of the open handler's ingredients and results. */
  private recipeStacks(recipe: number) {
    const h = this.handler();
    const rec = h && getRecipe(this.list[this.type].handler, recipe);
    if (!h || !rec) return null;
    const now = performance.now();
    const stack = (ps: PlacedSlot): RecipeStack => {
      const o = slotObj(ps.slot);
      return { item: slotItem(ps.slot, now), n: slotAmount(ps.slot), ...(o.c !== undefined ? { c: o.c } : {}), perms: slotItems(ps.slot) };
    };
    const slots = recipeSlots(h, rec, now).filter((ps) => !ps.other && slotItem(ps.slot, now) >= 0);
    return {
      h,
      recipe,
      ingredients: slots.filter((ps) => ps.input).map((ps) => ({ ps, stack: stack(ps) })),
      results: slots.filter((ps) => !ps.input).map((ps) => ({ ps, stack: stack(ps) })),
    };
  }

  /** A recipe its B button saves, when it has a result. */
  private bookmarkable(recipe: number) {
    if (this.structurePage()) return null;
    const focus = this.recipeStacks(recipe);
    return focus?.results.length ? focus : null;
  }

  /** Ctrl + Shift + A on a recipe: saved with its amounts, or removed when it is saved. */
  private bookmarkRecipe(recipe: number) {
    const focus = this.bookmarkable(recipe);
    if (!focus) return;
    const own = this.mode === 'recipe' ? focus.results.find((x) => x.stack.perms.some((i) => itemKeyAt(i) === this.itemKey)) : undefined;
    toggleRecipe(recipeIdOf(focus.h, focus.recipe), (own ?? focus.results[0]).stack, focus.ingredients.map((x) => x.stack));
  }

  /** A generic handler's own tooltip for the area under the mouse (IRecipeHandler.handleTooltip). */
  private areaTooltip(mx: number, my: number): string[] | null {
    const h = this.handler();
    if (h?.kind !== 'generic') return null;
    for (const p of this.placed()) {
      const rec = getRecipe(this.list[this.type].handler, p.recipe);
      const oy = p.y + h.yShift;
      for (const [x, y, w, hh, lines] of rec?.tp ?? []) {
        if (mx >= p.x + x && mx <= p.x + x + w && my >= oy + y && my <= oy + y + hh) return lines;
      }
    }
    return null;
  }

  /** The stack under the mouse: in a recipe or in the catalyst panel. */
  private hovered(mx: number, my: number): { item: number; ps?: PlacedSlot; h?: NeiHandler; px?: number; py?: number } | null {
    const h = this.handler();
    if (h && this.inRecipes(mx, my)) {
      for (const p of this.placed()) {
        const rec = getRecipe(this.list[this.type].handler, p.recipe);
        if (!rec) continue;
        const ox = p.x, oy = p.y + h.yShift;
        for (const ps of recipeSlots(h, rec, performance.now())) {
          if (inside({ x: ox + ps.x, y: oy + ps.y, w: ps.w ?? 16, h: ps.h ?? 16 }, mx, my)) {
            const item = slotItem(ps.slot, performance.now());
            if (item >= 0) return { item, ps, h, px: ox + ps.x, py: oy + ps.y };
          }
        }
      }
    }
    for (const s of this.catalysts()?.slots ?? []) {
      if (inside({ x: s.x, y: s.y, w: 16, h: 16 }, mx, my)) return { item: s.slot };
    }
    return null;
  }

  /** The tab shown, for link previews. */
  previewLabel(): string {
    return this.handler()?.name.trim() ?? '';
  }

  /** The window with its tabs and side panels, for link preview pictures. */
  previewRect(): Rect {
    const c = this.container();
    const cat = this.catalysts();
    const opts = this.options();
    const tabs = this.tabArea();
    const rects: Rect[] = [
      { x: this.gl - TRANSPARENCY, y: this.gt - TRANSPARENCY, w: X_SIZE + 2 * TRANSPARENCY, h: this.ySize + 2 * TRANSPARENCY },
      tabs,
      { x: c.x, y: c.y, w: Math.max(c.w, this.handler()?.width ?? 0), h: c.h },
      ...(this.tabArrows() ?? []),
      ...(cat ? [cat.rect] : []),
      ...(opts?.panel ? [opts.panel] : []),
    ];
    const x0 = Math.min(...rects.map((r) => r.x)) - 4, y0 = Math.min(...rects.map((r) => r.y)) - 4;
    const x1 = Math.max(...rects.map((r) => r.x + r.w)) + 4, y1 = Math.max(...rects.map((r) => r.y + r.h)) + 4;
    return { x: Math.max(0, x0), y: Math.max(0, y0), w: Math.min(this.width, x1) - Math.max(0, x0), h: Math.min(this.height, y1) - Math.max(0, y0) };
  }

  // ---------------------------------------------------------------- drawing

  draw(gfx: Gfx, mx: number, my: number) {
    const now = gfx.now;
    if (this.modern) {
      // 2.9: the window and tabs, then the panels, recipes and navigation bars over them.
      drawSprite(gfx, recipeTex.WINDOW, this.gl, this.gt, this.xSize, this.ySize);
      this.drawTabs(gfx, mx, my);
      this.drawCatalysts(gfx, mx, my);
      this.drawOptions(gfx, mx, my);
      this.drawRecipes(gfx, mx, my, now);
      this.drawNavigation(gfx, mx, my);
    } else {
      this.drawWindow(gfx);
      this.drawHeader(gfx, mx, my);
      this.drawTabs(gfx, mx, my);
      this.drawRecipes(gfx, mx, my, now);
      this.drawCatalysts(gfx, mx, my);
    }
    if (!previewMode && !this.phone) this.overlay.draw(gfx, mx, my);
  }

  /** 2.9: NavigationBar and RecipeSearchBar. */
  private drawNavigation(gfx: Gfx, mx: number, my: number) {
    const ta = this.typeArea(), pa = this.pageArea();
    gfx.fill(ta.x, ta.y, ta.w, ta.h, 0x30000000);
    gfx.fill(pa.x, pa.y, pa.w, pa.h, 0x30000000);
    const label = (text: string, r: Rect, hoverable: boolean) => {
      const t = cropText(text, r.w - 2);
      const tw = stringWidth(t);
      const x = r.x + Math.trunc(r.w / 2) - Math.trunc(tw / 2), y = r.y + Math.trunc((r.h - 9) / 2) + 1;
      const hover = hoverable && inside({ x, y, w: tw, h: 9 }, mx, my);
      drawString(gfx, t, x, y, hover ? 0xffffff55 : 0xffffffff, true);
    };
    const h = this.handler();
    const name = h && (this.structurePage()?.title() ?? h.name.trim());
    if (name && !this.drawLongName(gfx, name, ta)) label(name, ta, this.list.length > 1);
    if (!this.searching()) label(this.pageText(pa), pa, false);
    const icons = [recipeTex.ICON_PREV, recipeTex.ICON_NEXT];
    const types = this.list.length > 1, paged = this.pages.length > 1;
    for (const [i, b] of this.typeButtons().entries()) skinButton(gfx, b, icons[i], types, inside(b, mx, my));
    for (const [i, b] of this.pageButtons().entries()) skinButton(gfx, b, icons[i], paged, inside(b, mx, my));
    const sb = this.searchButton();
    skinButton(gfx, sb, recipeTex.ICON_SEARCH, this.searchable(), inside(sb, mx, my), this.searching());
    if (this.searching()) this.drawSearch(gfx, mx, my);
  }

  /** 2.9: the recipe options panel. */
  private drawOptions(gfx: Gfx, mx: number, my: number) {
    const o = this.options();
    if (!o) return;
    if (o.panel) drawSprite(gfx, o.panel.h < this.ySize ? recipeTex.OPTIONS_TAB_JOINED : recipeTex.OPTIONS_TAB, o.panel.x, o.panel.y, o.panel.w, o.panel.h);
    skinButton(gfx, o.button, recipeTex.SORT_FAVORITES, true, inside(o.button, mx, my), favoritesFirstOn(), OPTION_ICON_COLORS);
  }

  /** recipebg.png as a nine-slice with the window's 5 px border (plus 4 px of transparency). */
  private drawWindow(gfx: Gfx) {
    const img = texture('nei:textures/gui/recipebg.png');
    if (!img) return;
    const s = img.width / 256;
    nineSlice(gfx, img, 0, 0, 176 + 2 * TRANSPARENCY, 166 + 2 * TRANSPARENCY, s,
      this.gl - TRANSPARENCY, this.gt - TRANSPARENCY, this.xSize + 2 * TRANSPARENCY, this.ySize + 2 * TRANSPARENCY, BORDER + TRANSPARENCY);
  }

  /** On phones, a name too long for its plate goes on two lines where there is room. */
  private drawLongName(gfx: Gfx, name: string, r: Rect) {
    if (!this.phone || r.h < 20 || stringWidth(name) <= r.w - 2) return false;
    const [first, ...rest] = splitString(name, r.w - 4, true);
    for (const [i, line] of [first, rest.join(' ')].entries()) {
      const t = cropText(line.trim(), r.w - 2);
      drawString(gfx, t, r.x + Math.trunc((r.w - stringWidth(t)) / 2), r.y + Math.trunc((r.h - 18) / 2) + 1 + i * 9, 0xffffffff, true);
    }
    return true;
  }

  /** "Page n/m", or the numbers alone where that doesn't fit. */
  private pageText(r: Rect) {
    const n = this.page + 1, m = Math.max(1, this.pages.length), t = word('nei.recipe.page', n, m);
    return this.phone && stringWidth(t) > r.w - 2 ? `${n}/${m}` : t;
  }

  private drawHeader(gfx: Gfx, mx: number, my: number) {
    const ta = this.typeArea(), pa = this.pageArea();
    gfx.fill(ta.x, ta.y, ta.w, ta.h, 0x30000000);
    gfx.fill(pa.x, pa.y, pa.w, pa.h, 0x30000000);
    const h = this.handler();
    const middle = (r: Rect) => r.y + Math.trunc((r.h + 1 - 9) / 2);
    const name = h && (this.structurePage()?.title() ?? h.name.trim());
    if (name && !this.drawLongName(gfx, name, ta)) {
      const title = cropText(name, ta.w - 2);
      const tw = stringWidth(title);
      const mid = this.phone ? ta.x + Math.trunc(ta.w / 2) : this.gl + X_SIZE / 2;
      const tx = mid - Math.ceil(tw / 2), ty = middle(ta);
      const hover = inside({ x: tx, y: ty, w: tw, h: 9 }, mx, my);
      drawString(gfx, title, mid - Math.trunc(tw / 2), ty, hover ? 0xffffff55 : 0xffffffff, true);
    }
    const sb = this.searchButton();
    neiButton(gfx, sb, !this.searchable() ? Btn.DISABLED : inside(sb, mx, my) || this.searching() ? Btn.HOVER : Btn.NORMAL);
    const sprites = texture('nei:textures/nei_sprites.png');
    if (sprites) {
      const k = sprites.width / 256;
      gfx.image(sprites, 0, 76 * k, 10 * k, 10 * k, sb.x + Math.trunc((sb.w - 10) / 2), sb.y + Math.trunc((sb.h - 10) / 2), 10, 10);
    }
    const pageText = this.pageText(pa), pageMid = this.phone ? pa.x + Math.trunc(pa.w / 2) : this.gl + X_SIZE / 2;
    if (this.searching()) this.drawSearch(gfx, mx, my);
    else drawString(gfx, pageText, pageMid - Math.trunc(stringWidth(pageText) / 2), middle(pa), 0xffffffff, true);

    const button = this.phone ? plainButton : guiButton;
    for (const [i, b] of this.typeButtons().entries()) button(gfx, b, i ? '>' : '<', inside(b, mx, my) ? Btn.HOVER : Btn.NORMAL);
    const paged = this.pages.length > 1;
    for (const [i, b] of this.pageButtons().entries()) button(gfx, b, i ? '>' : '<', !paged ? Btn.DISABLED : inside(b, mx, my) ? Btn.HOVER : Btn.NORMAL);
  }

  private drawTabs(gfx: Gfx, mx: number, my: number) {
    if (this.modern) return this.drawTabs2(gfx, mx, my);
    const img = texture('nei:textures/nei_tabbed_sprites.png');
    for (const { i, r } of this.tabs()) {
      if (img) {
        const k = img.width / 256;
        const sel = i === this.type;
        gfx.image(img, (sel ? 0 : 24) * k, 16 * k, 24 * k, 24 * k, r.x, r.y, 24, 24);
      }
      const h = handlerList()[this.list[i].handler];
      const icon = h?.icon !== undefined ? slotItems(h.icon)[0] : undefined;
      if (icon !== undefined && icon >= 0) drawNeiItem(gfx, icon, r.x + 4, r.y + 4);
      else if (h) {
        const t = h.name.slice(0, 2);
        drawString(gfx, t, r.x + 12 - Math.trunc(stringWidth(t) / 2), r.y + 12 - 3, i === this.type ? 0xffffffa0 : 0xffe0e0e0, true);
      }
    }
    const arrows = this.tabArrows();
    if (arrows) for (const [i, b] of arrows.entries()) neiButton(gfx, b, inside(b, mx, my) ? Btn.HOVER : Btn.NORMAL, i ? '>' : '<');
  }

  /** 2.9: GuiRecipeTab, the icon 6 px above the tab's bottom. */
  private drawTabs2(gfx: Gfx, mx: number, my: number) {
    for (const { i, r } of this.tabs()) {
      const sel = i === this.type;
      drawSprite(gfx, sel ? recipeTex.TAB_SELECTED : recipeTex.TAB_UNSELECTED, r.x, r.y);
      const ix = r.x + Math.trunc((r.w - 16) / 2), iy = r.y + r.h - 16 - 6;
      const h = handlerList()[this.list[i].handler];
      const icon = h?.icon !== undefined ? slotItems(h.icon)[0] : undefined;
      if (icon !== undefined && icon >= 0) drawNeiItem(gfx, icon, ix, iy);
      else if (h) {
        const t = h.name.slice(0, 2);
        drawString(gfx, t, ix + 8 - Math.trunc(stringWidth(t) / 2), iy + 4, sel ? 0xffffffa0 : 0xffe0e0e0, true);
      }
    }
    const arrows = this.tabArrows();
    if (arrows) for (const [i, b] of arrows.entries()) skinButton(gfx, b, i ? recipeTex.ICON_NEXT : recipeTex.ICON_PREV, true, inside(b, mx, my));
  }

  /** The recipe a link opened: lit up, then fading out over about two seconds. */
  private drawTarget(gfx: Gfx, p: Placed, h: NeiHandler) {
    const t = this.target!;
    if (!t.at) t.at = gfx.now;
    const k = Math.min(1, Math.max(0, 1 - (gfx.now - t.at - 500) / 1500));
    if (k <= 0) return void (this.target = null);
    animating(true);
    const x = p.x - 2, y = p.y + h.yShift - 2, w = Math.max(166, h.width ?? 166) + 4, hh = p.h - h.yShift + 4;
    const a = (n: number) => (Math.round(n * k) << 24) >>> 0;
    gfx.fill(x, y, w, hh, a(0x50) | 0xffffa0);
    outline(gfx, x, y, w, hh, a(0xff) | 0xffffa0);
  }

  private drawRecipes(gfx: Gfx, mx: number, my: number, now: number) {
    const h = this.handler();
    if (!h) return;
    const sp = this.structurePage();
    if (sp) return sp.draw(gfx, this.container(), mx, my);
    const hi = this.list[this.type].handler;
    // A page that fits its container is drawn without a scissor (ScrollContainer.draw): what a
    // handler draws outside its area, or a wide handler past the window, shows. A recipe taller
    // than the container is cut at its top and bottom.
    const c = this.container();
    const placed = this.placed();
    const tall = placed.reduce((n, p) => n + this.stepOf(h, p.recipe), 0) > c.h;
    if (tall) gfx.clip(0, c.y, this.width, c.h);
    for (const p of placed) {
      const rec = getRecipe(hi, p.recipe);
      if (!rec) continue;
      const ox = p.x, oy = p.y + h.yShift;
      drawRecipeWidget(gfx, h, rec, ox, oy, now, mx, my, tall ? [c.y, c.y + c.h] : undefined);
      this.drawRecipeButtons(gfx, p, mx, my);
      if (this.target?.recipe === p.recipe && !previewMode) this.drawTarget(gfx, p, h);
      const note = extraRecipes.note(hi, p.recipe);
      if (note) this.drawNote(gfx, h, p, rec, note);
    }
    if (tall) gfx.endClip();
  }

  /**
   * When comparing versions: a bar down the recipe's left edge in its version's colour (the version
   * is named in the tooltips), and a box in that colour around each stack or line that changed.
   */
  private drawNote(gfx: Gfx, h: NeiHandler, p: Placed, rec: NeiRecipe, note: RecipeNote) {
    gfx.fill(p.x - 3, p.y + h.yShift, 2, Math.max(8, p.h - h.yShift), note.color);
    const m = note.marks;
    if (!m || (!m.slots.size && !m.lines.size)) return;
    const ox = p.x, oy = p.y + h.yShift;
    if (m.slots.size) {
      for (const ps of recipeSlots(h, rec, 0)) {
        if (!m.slots.has(`${ps.x},${ps.y}`)) continue;
        outline(gfx, ox + ps.x - 1, oy + ps.y - 1, (ps.w ?? 16) + 2, (ps.h ?? 16) + 2, note.color);
      }
    }
    if (m.lines.size) {
      for (const d of descriptionPlaces(h, rec)) {
        if (m.lines.has(d.line)) outline(gfx, ox + d.x - 2, oy + d.y - 2, stringWidth(d.text) + 3, 11, note.color);
      }
    }
  }

  /** The compare note of the recipe whose bar or stacks are under the mouse. */
  private noteAt(mx: number, my: number, barOnly: boolean): RecipeNote | null {
    const h = this.handler();
    if (!h || !this.list.length) return null;
    const w = Math.max(166, h.width ?? 166);
    for (const p of this.placed()) {
      const area = barOnly ? { x: p.x - 5, y: p.y + h.yShift, w: 5, h: p.h - h.yShift } : { x: p.x - 5, y: p.y, w: w + 5, h: p.h };
      if (inside(area, mx, my)) return extraRecipes.note(this.list[this.type].handler, p.recipe);
    }
    return null;
  }

  /**
   * The buttons at a recipe's right edge (RecipeWidget.getDefaultButtons): overlay, favourite and
   * GTNH's "P". 2.9: RecipeWidget.layoutButtons, stacked up from 6 px above the recipe's bottom, 2
   * apart, in another column when they reach the top.
   */
  private recipeButtons(p: Placed): { overlay: Rect; favorite: Rect; extra: Rect } {
    const h = this.handler()!;
    if (this.phone) {
      const [overlay, favorite, extra] = actionRects(this.phone, p.x, p.y, Math.max(166, h.width ?? 166), p.h);
      return { overlay, favorite, extra };
    }
    if (!this.modern) {
      const x = p.x + 166 - 12, y = p.y + p.h - 12 - 6;
      return { overlay: { x, y, w: 12, h: 12 }, favorite: { x, y: y - 13, w: 12, h: 12 }, extra: { x, y: y - 26, w: 12, h: 12 } };
    }
    const c = this.container();
    const w = Math.max(166, h.width ?? 166);
    const space = Math.max(c.w, w) - w - (p.x - c.x);
    const bottom = p.h - 6, top = h.yShift;
    const pos: [number, number][] = [];
    let col = 0, y = bottom;
    for (let i = 0; i < 3; i++) {
      if (y !== bottom && y - 12 < top) {
        col += 12 + 2;
        y = bottom;
      }
      y -= 12;
      pos.push([col, y]);
      y -= 2;
    }
    const left = w + Math.min(2, space - col - 12);
    const [overlay, favorite, extra] = pos.map(([bx, by]) => ({ x: p.x + left + bx, y: p.y + by, w: 12, h: 12 }));
    return { overlay, favorite, extra };
  }

  /** The recipe whose link was just copied, and until when its tooltip says so. */
  private copied: { recipe: number; until: number } | null = null;

  /** The public address of one of the open handler's recipes, or null where a link can't name it (compare, structures). */
  private recipeLink(recipe: number): string | null {
    const h = this.handler();
    if (!h || !this.itemKey || this.structurePage() || previewMode) return null;
    return shareLink(recipeRoute(this.mode, this.itemKey, h.id, recipe), location.search);
  }

  private async shareRecipe(recipe: number) {
    const link = this.recipeLink(recipe);
    if (!link) return;
    if (await copy(link)) {
      const ms = pointer.touch ? 2500 : 1500;
      this.copied = { recipe, until: performance.now() + ms };
      this.host.invalidate();
      setTimeout(() => this.host.invalidate(), ms + 20);
    } else {
      const app = document.getElementById('app') ?? document.body;
      showLink(app, link, 0);
    }
  }

  /** The placed recipe whose share button (NEI's overlay button) is under the mouse. */
  private shareAt(mx: number, my: number): Placed | null {
    if (!this.handler() || this.structurePage() || !this.inRecipes(mx, my)) return null;
    for (const p of this.placed()) if (inside(this.recipeButtons(p).overlay, mx, my) && this.recipeLink(p.recipe)) return p;
    return null;
  }

  /** The result a hovered favourite button has picked with the mouse wheel (GuiFavoriteButton.selectedResult). */
  private favPick: { recipe: number; key: string } | null = null;

  /**
   * GuiFavoriteButton: the recipe's distinct results, the one the button stands for (the item it is
   * the favourite of, else the first result, else the one picked with the wheel) and whether it is
   * that item's favourite. Null when the recipe has no result (the button is hidden).
   */
  private favoriteState(recipe: number) {
    const focus = this.recipeStacks(recipe);
    if (!focus) return null;
    const results: { key: string; ps: PlacedSlot }[] = [];
    for (const r of focus.results) {
      const key = itemKeyAt(r.stack.item);
      if (key && !results.some((x) => x.key === key)) results.push({ key, ps: r.ps });
    }
    if (!results.length) return null;
    const rid = recipeIdOf(focus.h, recipe);
    const fav = favoriteOf(rid);
    const picked = this.favPick?.recipe === recipe ? results.find((x) => x.key === this.favPick!.key) : undefined;
    const result = picked ?? results.find((x) => x.key === fav) ?? results[0];
    return { rid, results, result, favorite: fav !== undefined && result.key === fav };
  }

  private toggleFavorite(recipe: number) {
    const st = this.favoriteState(recipe);
    if (!st) return;
    setFavorite(st.result.key, st.favorite ? null : st.rid);
  }

  /** Whether a recipe can be bookmarked by its B button, and whether it is. */
  private bookmarkState(recipe: number) {
    const focus = this.bookmarkable(recipe);
    return focus && { saved: isRecipeBookmarked(recipeIdOf(focus.h, recipe)) };
  }

  /** The placed recipe whose B button is under the mouse. */
  private bookmarkAt(mx: number, my: number): Placed | null {
    if (!this.handler() || this.structurePage() || !this.inRecipes(mx, my)) return null;
    for (const p of this.placed()) if (inside(this.recipeButtons(p).extra, mx, my) && this.bookmarkable(p.recipe)) return p;
    return null;
  }

  /** The placed recipe whose favourite button is under the mouse. */
  private favoriteAt(mx: number, my: number): Placed | null {
    if (!this.handler() || this.structurePage() || !this.inRecipes(mx, my)) return null;
    for (const p of this.placed()) if (inside(this.recipeButtons(p).favorite, mx, my)) return p;
    return null;
  }

  /**
   * There is no inventory to fill here, so the overlay button copies a link to the recipe instead;
   * the favourite button works as in game.
   */
  private drawRecipeButtons(gfx: Gfx, p: Placed, mx: number, my: number) {
    const { overlay, favorite, extra } = this.recipeButtons(p);
    const st = this.favoriteState(p.recipe);
    const overFav = !!st && inside(favorite, mx, my);
    // Touch shows no tooltip, so a copied link greys its button for a moment.
    const copied = pointer.touch && this.copied?.recipe === p.recipe && performance.now() < this.copied.until;
    const share = !!this.recipeLink(p.recipe) && !copied;
    const overShare = share && inside(overlay, mx, my);
    const bm = this.bookmarkState(p.recipe);
    const overBm = !!bm && inside(extra, mx, my);
    const bColors = bm?.saved ? FAVORITE_ICON_COLORS : ICON_COLORS;
    const bColor = !bm ? bColors[3] : overBm ? bColors[1] : bColors[0];
    if (!overFav && this.favPick?.recipe === p.recipe) this.favPick = null;
    if (!this.modern) {
      const sprites = texture('nei:textures/nei_sprites.png');
      const k = sprites ? sprites.width / 256 : 1;
      const icon = (r: Rect, u: number) => {
        if (sprites) gfx.image(sprites, u * k, 76 * k, 9 * k, 10 * k, r.x + Math.trunc((r.w - 9 - 1) / 2), r.y + Math.trunc((r.h - 10) / 2), 9, 10);
      };
      const button = this.phone ? plainButton : guiButton;
      button(gfx, overlay, '', !share ? Btn.DISABLED : overShare ? Btn.HOVER : Btn.NORMAL);
      icon(overlay, 46);
      if (st) {
        button(gfx, favorite, '', overFav ? Btn.HOVER : Btn.NORMAL);
        icon(favorite, st.favorite ? 19 : 10);
      }
      button(gfx, extra, '', !bm ? Btn.DISABLED : overBm ? Btn.HOVER : Btn.NORMAL);
      drawString(gfx, 'B', extra.x + Math.trunc(extra.w / 2) - Math.trunc(stringWidth('B') / 2), extra.y + Math.trunc((extra.h - 8) / 2), bColor, true);
    } else {
      skinButton(gfx, overlay, recipeTex.ICON_OVERLAY, share, overShare);
      if (st) skinButton(gfx, favorite, recipeTex.ICON_FAVORITE, true, overFav, false, st.favorite ? FAVORITE_ICON_COLORS : ICON_COLORS);
      skinButton(gfx, extra, null, !!bm, overBm, !!bm?.saved);
      drawString(gfx, 'B', extra.x + Math.trunc(extra.w / 2) - Math.trunc(stringWidth('B') / 2), extra.y + Math.trunc((extra.h - 8) / 2), bColor, true);
    }
    // GuiFavoriteButton.drawItemOverlay: the result it stands for, darkened, with a heart on it.
    if (st && overFav) {
      const h = this.handler()!;
      const x = p.x + st.result.ps.x, y = p.y + h.yShift + st.result.ps.y;
      gfx.fill(x, y, 16, 16, 0x66333333);
      if (this.modern) {
        const ic = recipeTex.ICON_FAVORITE;
        drawSprite(gfx, ic, x + Math.trunc((16 - ic.w) / 2), y + Math.trunc((18 - ic.h) / 2), ic.w, ic.h, st.favorite ? FAVORITE_ICON_COLORS[0] : ICON_COLORS[0]);
      } else {
        const sprites = texture('nei:textures/nei_sprites.png');
        const k = sprites ? sprites.width / 256 : 1;
        if (sprites) gfx.image(sprites, (st.favorite ? 19 : 10) * k, 76 * k, 9 * k, 10 * k, x + Math.trunc((16 - 9) / 2), y + Math.trunc((18 - 10) / 2), 9, 10);
      }
    }
  }

  private drawCatalysts(gfx: Gfx, mx: number, my: number) {
    const cat = this.catalysts();
    if (!cat) return;
    const { rect } = cat;
    if (this.phone) {
      if (this.modern) drawSprite(gfx, recipeTex.CATALYST_SLOT, rect.x, rect.y, rect.w, rect.h);
      else {
        const fg = texture('nei:textures/slot.png');
        if (fg) nineSlice(gfx, fg, 0, 0, fg.width, fg.height, fg.width / 18, rect.x, rect.y, rect.w, rect.h, 1);
      }
      if (cat.more) {
        if (this.modern) skinButton(gfx, cat.more, recipeTex.ICON_NEXT, true, inside(cat.more, mx, my));
        else neiButton(gfx, cat.more, Btn.NORMAL, '>');
      }
    } else if (this.modern) {
      drawSprite(gfx, rect.h < this.ySize ? recipeTex.CATALYST_TAB_JOINED : recipeTex.CATALYST_TAB, rect.x, rect.y, rect.w, rect.h);
      drawSprite(gfx, recipeTex.CATALYST_SLOT, rect.x + 6 - 1, rect.y + 6 - 1, rect.w - 6 - 3 + 2, rect.h - 12 + 2);
    } else {
      const bg = texture('nei:textures/catalyst_tab.png');
      if (bg) nineSlice(gfx, bg, 0, 0, bg.width, bg.height, bg.width / 36, rect.x - TRANSPARENCY, rect.y - TRANSPARENCY, rect.w + 2 * TRANSPARENCY, rect.h + 2 * TRANSPARENCY, 6 + TRANSPARENCY);
      const fg = texture('nei:textures/slot.png');
      if (fg) nineSlice(gfx, fg, 0, 0, fg.width, fg.height, fg.width / 18, rect.x + 7 - 1, rect.y + 7 - 1, rect.w - 7 - 3 + 2, rect.h - 14 + 2, 1);
    }
    for (const s of cat.slots) {
      drawNeiItem(gfx, s.slot, s.x, s.y);
      if (s.n > 1) drawStackSize(gfx, s.n, s.x, s.y);
      if (inside({ x: s.x, y: s.y, w: 16, h: 16 }, mx, my)) gfx.fill(s.x, s.y, 16, 16, 0x80ffffff);
    }
  }

  // ---------------------------------------------------------------- input

  mouseDown(mx: number, my: number, b: number) {
    if (b === 0 && this.searchable() && inside(this.searchButton(), mx, my)) return this.toggleSearch(), true;
    if (this.searching() && this.searchField.mouseDown(mx, my, b)) return true;
    if (!this.phone && this.overlay.mouseDown(mx, my, b)) return true;
    if (this.structurePage()?.mouseDown(mx, my, b)) return true;
    if (b !== 0 && b !== 1) return true;
    // BetterQuesting's tab: clicking a quest's name opens the quest (QuestRecipeHandler.mouseClicked).
    const quest = this.questAt(mx, my);
    if (quest) {
      questTab.open(this, quest);
      return true;
    }
    const hit = this.hovered(mx, my);
    if (hit) {
      this.open(this, itemKeyAt(hit.item), b === 0 ? 'recipe' : 'usage');
      return true;
    }
    if (b === 0) {
      const more = this.catalysts()?.more;
      if (more && inside(more, mx, my)) return this.turnCatalysts(1), true;
      const fav = this.favoriteAt(mx, my);
      if (fav) return this.toggleFavorite(fav.recipe), true;
      const sh = this.shareAt(mx, my);
      if (sh) return void this.shareRecipe(sh.recipe), true;
      const bp = this.bookmarkAt(mx, my);
      if (bp) return this.bookmarkRecipe(bp.recipe), true;
      const opts = this.options();
      if (opts && inside(opts.button, mx, my)) {
        toggleFavoritesFirst();
        this.page = 0;
        this.target = null;
        this.scrollY = 0;
        this.paginate();
        this.host.notify(this);
        return true;
      }
      for (const { i, r } of this.tabs()) if (inside(r, mx, my)) return this.setType(i), true;
      const arrows = this.tabArrows();
      if (arrows) {
        if (inside(arrows[0], mx, my)) return this.turnTabs(-1), true;
        if (inside(arrows[1], mx, my)) return this.turnTabs(1), true;
      }
      const [p, n] = this.typeButtons();
      if (inside(p, mx, my)) return this.setType(this.type - 1), true;
      if (inside(n, mx, my)) return this.setType(this.type + 1), true;
      const [pp, np] = this.pageButtons();
      if (inside(pp, mx, my)) return this.changePage(-1), true;
      if (inside(np, mx, my)) return this.changePage(1), true;
    }
    // A right click outside the window goes back, like the rest of the site.
    if (b === 1 && !this.inWindow(mx, my)) {
      this.host.back();
      return true;
    }
    return true;
  }
  mouseUp(mx: number, my: number, b: number) {
    if (!this.phone) this.overlay.mouseUp(mx, my, b);
    this.structurePage()?.mouseUp(mx, my, b);
    return true;
  }

  private inWindow(mx: number, my: number) {
    const cat = this.catalysts();
    const opts = this.options();
    const tabs = this.modern ? TAB2_H - 4 : TAB;
    return (
      inside({ x: this.gl - TRANSPARENCY, y: this.gt - tabs, w: this.xSize + 2 * TRANSPARENCY, h: this.ySize + tabs + TRANSPARENCY }, mx, my) ||
      (!!cat && inside(cat.rect, mx, my)) ||
      (!!opts?.panel && inside(opts.panel, mx, my))
    );
  }

  private turnTabs(d: number) {
    const pages = Math.ceil(this.list.length / this.tabsPerPage());
    this.tabPage = (this.tabPage + pages + d) % pages;
  }
  private turnCatalysts(d: number) {
    this.catPage = Math.max(0, this.catPage + d);
  }

  private pager = new SwipePager((d) => this.changePage(d));
  private phonePagers = {
    page: new SwipePager((d) => this.changePage(d), PHONE_SWIPE),
    type: new SwipePager((d) => this.list.length > 1 && this.setType(this.type + d), PHONE_SWIPE),
    tabs: new SwipePager((d) => this.turnTabs(d), PHONE_SWIPE),
    catalysts: new SwipePager((d) => this.turnCatalysts(d), PHONE_SWIPE),
  };

  /** Touch: a swipe over the recipes turns their pages, one over NEI's item list that list's. */
  touchDrag(mx: number, my: number, pinch = false): TouchView | null | undefined {
    const st = this.structurePage()?.touchDrag(mx, my, pinch);
    if (st !== undefined) return st;
    if (pinch) return undefined;
    if (this.phone) {
      const { phonePagers: by, phone } = this, cat = this.catalysts();
      if (my < this.gt) return by.tabs;
      if (my < phone.recipes.y) return by.type;
      if (cat?.more && inside(cat.rect, mx, my)) return by.catalysts;
      return this.overflow() > 0 && inside(phone.recipes, mx, my) ? this.scroller : by.page;
    }
    const v = this.overlay.touchDrag(mx, my);
    if (v) return v;
    if (!inside(this.container(), mx, my)) return undefined;
    return this.overflow() > 0 ? this.scroller : this.pager;
  }

  scroll(mx: number, my: number, d: number) {
    if (!this.phone && this.overlay.scroll(mx, my, d)) return true;
    if (this.structurePage()?.scroll(mx, my, d)) return true;
    // GuiFavoriteButton.mouseScrolled: the wheel over the heart picks which result it stands for.
    const fav = this.favoriteAt(mx, my);
    if (fav) {
      const st = this.favoriteState(fav.recipe);
      if (st && st.results.length > 1) {
        const i = st.results.indexOf(st.result);
        this.favPick = { recipe: fav.recipe, key: st.results[(i + (d > 0 ? 1 : -1) + st.results.length) % st.results.length].key };
      }
      return true;
    }
    // Shift + scroll over a cycling stack shows its next or previous item (RecipeWidget.onMouseWheel).
    if (heldKeys.shift) {
      const hit = this.hovered(mx, my);
      if (hit?.ps && new Set(slotItems(hit.ps.slot)).size > 1) {
        shiftSlot(hit.ps.slot, d > 0 ? 1 : -1);
        return true;
      }
    }
    // Over the tabs: switch handler. Shift or over the handler name: switch handler. Elsewhere in
    // the recipes or over the page row: turn the page.
    if (inside(this.tabArea(), mx, my) || heldKeys.shift || inside(this.typeArea(), mx, my)) {
      this.setType(this.type + (d > 0 ? 1 : -1));
      return true;
    }
    if (inside(this.container(), mx, my) && this.scrollTo(this.scrollY + (d > 0 ? 18 : -18))) return true;
    if (inside(this.container(), mx, my) || inside(this.pageArea(), mx, my)) {
      this.changePage(d > 0 ? 1 : -1);
      return true;
    }
    return false;
  }

  key(e: KeyboardEvent) {
    const [lmx, lmy] = this.lastMouse ?? [-1, -1];
    // Escape empties the open search, then closes it.
    if (e.key === 'Escape' && this.searchOpen) {
      if (this.searchField.text) this.clearSearch();
      else this.toggleSearch();
      return true;
    }
    if (!this.phone && this.overlay.key(e, lmx, lmy)) return true;
    const sp = this.structurePage();
    if (sp?.key(e, lmx, lmy)) return true;
    const k = e.key.toLowerCase();
    if (e.key === 'Escape') {
      // Escape closes every recipe screen at once (NEI returns to the first GUI).
      let cur = this.host.screen;
      while (cur instanceof RecipeScreen && cur.parent) {
        this.host.back();
        cur = this.host.screen;
      }
      return true;
    }
    if (e.key === 'Backspace') {
      this.host.back();
      return true;
    }
    if (k === 'e' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // The inventory key: in game it closes NEI's recipe screens back to the inventory. With no
      // inventory to go back to here, it goes straight back to the questbook.
      let cur = this.host.screen;
      while (cur && (cur as { neiScreen?: boolean }).neiScreen && cur.parent) {
        this.host.back();
        cur = this.host.screen;
      }
      return true;
    }
    if ((k === 'r' || k === 'u') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const mode = k === 'r' ? 'recipe' : 'usage';
      const hit = this.lastMouse ? this.hovered(this.lastMouse[0], this.lastMouse[1]) : null;
      const item = hit?.item ?? sp?.hovered(lmx, lmy) ?? (this.phone ? null : this.overlay.hoveredItem(lmx, lmy));
      if (item !== null && item !== undefined) {
        this.open(this, itemKeyAt(item), mode);
        return true;
      }
      const bm = this.phone ? null : this.overlay.hoveredBookmark(lmx, lmy);
      if (bm) {
        this.open(this, bm.key, mode, bm.rid);
        return true;
      }
    }
    // A bookmarks the stack under the mouse with the recipe it is in; Shift + A the whole recipe.
    if (k === 'a' && !e.altKey && this.lastMouse) {
      const hit = this.hovered(lmx, lmy);
      if (hit) {
        const focus = this.focusedRecipe(lmx, lmy);
        const ctrl = e.ctrlKey || e.metaKey;
        if (focus) {
          const rid = recipeIdOf(focus.h, focus.recipe);
          if (e.shiftKey) {
            const hovered = focus.results.find((r) => r.ps === hit.ps) ?? focus.results[0];
            if (hovered) toggleRecipe(rid, hovered.stack, focus.ingredients.map((x) => x.stack));
          } else {
            toggleItem(itemKeyAt(hit.item), { recipe: { rid, ...recipeAmount(focus.results.map((x) => x.stack), hit.item) } });
          }
        } else {
          toggleItem(itemKeyAt(hit.item), { withCount: ctrl || e.shiftKey, amount: hit.ps ? slotAmount(hit.ps.slot) : 1 });
        }
        return true;
      }
    }
    if (e.key === 'PageUp') return this.changePage(-1), true;
    if (e.key === 'PageDown') return this.changePage(1), true;
    if (e.key === 'ArrowLeft' && e.shiftKey) return this.setType(this.type - 1), true;
    if (e.key === 'ArrowRight' && e.shiftKey) return this.setType(this.type + 1), true;
    return false;
  }

  private lastMouse: [number, number] | null = null;

  tooltip(mx: number, my: number): Tooltip {
    this.lastMouse = [mx, my];
    const panelTip = this.phone ? null : this.overlay.tooltip(mx, my);
    if (panelTip) return panelTip;
    const st = this.structurePage()?.tooltip(mx, my);
    if (st) return st;
    const hit = this.hovered(mx, my);
    // A fluid tank the handler draws (not a stack): only the lines the tank gives.
    if (hit?.ps?.hidden && hit.ps.name) return [hit.ps.name, ...(hit.ps.tip ?? [])];
    if (hit) {
      const lines: (string | TipLine)[] = itemTooltipLines(hit.item);
      if (hit.ps?.name) lines[0] = hit.ps.name;
      const o = hit.ps && typeof hit.ps.slot === 'object' ? slotObj(hit.ps.slot) : null;
      if (hit.ps && (hit.h?.badges ?? hit.h?.kind === 'gt')) {
        const n = slotAmount(hit.ps.slot);
        if (hit.ps.fluid || itemKeyAt(hit.item).startsWith('fluid:')) lines.splice(1, 0, `§7${n.toLocaleString('en-US')} L`);
        if (o?.nc) lines.push(`§7${word('nei.recipe.badge.nc.tooltip')}`);
        else if (o?.c !== undefined) lines.push(`§7${word(hit.ps.input ? 'nei.recipe.badge.chance.consume' : 'nei.recipe.badge.chance.output', formatChance(o.c))}`);
      }
      const alts = hit.ps ? slotItems(hit.ps.slot) : [];
      const cycling = new Set(alts).size > 1;
      if (hit.ps?.tip) lines.push(...hit.ps.tip);
      if (cycling) lines.push(acceptsFollowing(alts, hit.item));
      // GuiContainerManager.renderToolTips: the hotkeys (or how to show them) under the name, and a
      // gap after the name.
      const inRecipe = !!this.focusedRecipe(mx, my);
      lines.splice(1, 0, ...hotkeyLines(cycling, bookmarkHotkeys(inRecipe)));
      lines[0] += LINESPACE;
      const note = this.noteAt(mx, my, false);
      if (note) lines.push(note.text);
      return lines;
    }
    const areaTip = this.areaTooltip(mx, my);
    if (areaTip) return areaTip;
    const bar = this.noteAt(mx, my, true);
    if (bar) return [bar.text];
    for (const { i, r } of this.tabs()) {
      if (inside(r, mx, my)) {
        const h = handlerList()[this.list[i].handler];
        if (!h) return null;
        return [(h.tab ?? h.name) + LINESPACE, `§9${h.mod ?? handlerMod(h)}`];
      }
    }
    if (this.searchable() && inside(this.searchButton(), mx, my)) {
      return [word('nei.recipe.search.tooltip.name') + LINESPACE, ...(['input', 'output', 'auxiliary'] as const).map((k, i) => word(`nei.recipe.search.tooltip.${k}`, `§e${'<>^'[i]}`))];
    }
    const opts = this.options();
    if (opts && inside(opts.button, mx, my)) return [word(favoritesFirstOn() ? 'nei.recipe.sort.favorites.enabled' : 'nei.recipe.sort.favorites.disabled')];
    const sp = this.shareAt(mx, my);
    if (sp) {
      const done = this.copied?.recipe === sp.recipe && performance.now() < this.copied.until;
      return ['Share Recipe' + LINESPACE, done ? '§aLink copied' : '§7Copies a link that opens this recipe'];
    }
    const bp = this.bookmarkAt(mx, my);
    if (bp) return [(this.bookmarkState(bp.recipe)?.saved ? word('nei.bookmark.remove_recipe') : 'Bookmark Recipe') + LINESPACE, ...(isPhone() ? [] : ['§7CTRL + SHIFT + A'])];
    const fp = this.favoriteAt(mx, my);
    const fs = fp && this.favoriteState(fp.recipe);
    if (fs) {
      const lines = [word('nei.recipe.favorite')];
      if (fs.results.length > 1 && !isPhone()) lines.push(`§6${hotkey('Scroll')}§8 - §7${word('nei.recipe.favorite.change_result_index')}`);
      return lines;
    }
    return null;
  }

  drawTooltip(gfx: Gfx, lines: (string | TipLine)[], mx: number, my: number) {
    // At a phone's scale the longest lines are wider than the screen.
    const w = this.phone ? Math.max(...lines.map((l) => (typeof l === 'string' ? stringWidth(l) : l.width))) : 0;
    const k = Math.min(1, (this.width - 4) / (w + 16));
    gfx.push();
    gfx.scale(k);
    drawMultilineTip(gfx, lines, mx / k + 12, my / k - 12, this.width / k, this.height / k);
    gfx.pop();
  }
}

/**
 * NEI's "Accepts following" tooltip line (AcceptsFollowingTooltipLineHandler, an
 * ItemsTooltipLineHandler grid): every item a cycling slot takes, at most 11 across and 4 rows,
 * the one shown now highlighted, and "+n" for the ones that do not fit.
 */
export function acceptsFollowing(list: number[], active: number): TipLine {
  const SLOT = 18, MAX_COLUMNS = 11, MAX_ROWS = 4, LABEL_MARGIN = 15, MARGIN_TOP = 2;
  const label = word('nei.recipe.accepts');
  const items = [...new Set(list)];
  const len = items.length;
  const cols = Math.min(MAX_COLUMNS, len);
  const rows = Math.min(MAX_ROWS, Math.ceil(len / cols));
  let count = Math.min(len, cols * rows);
  if (count < len) count -= Math.ceil((stringWidth(`+${len - count}`) - 2) / SLOT);
  const width = Math.max(cols * SLOT, stringWidth(label) + LABEL_MARGIN);
  const activeIndex = items.indexOf(active);
  // gridIndexShift: scroll the grid so the shown item stays in view.
  const shift = activeIndex < 0 ? 0 : Math.max(0, Math.min(len - count, activeIndex - count + 2));
  return {
    width,
    height: rows * SLOT + 9 + 2 + MARGIN_TOP,
    draw(gfx, x, y) {
      y += MARGIN_TOP;
      drawString(gfx, `§7${label}:`, x, y, 0xffffffff, true);
      const gy = y + 9 + 2;
      for (let n = 0; n < count; n++) {
        const i = shift + n;
        const sx = x + (n % cols) * SLOT, sy = gy + Math.floor(n / cols) * SLOT;
        if (i === activeIndex) gfx.fill(sx, sy, SLOT, SLOT, 0x66555555);
        drawNeiItem(gfx, items[i], sx + 1, sy + 1);
      }
      const hidden = len - count;
      if (hidden > 0) {
        const t = `+${hidden}`;
        drawString(gfx, `§7${t}`, x + width - stringWidth(t) - 2, gy + (rows - 1) * SLOT + 1 + Math.round((16 - 9) / 2), 0xffffffff, true);
      }
    },
  };
}

const handlerMod = (h: NeiHandler) => (h.kind === 'gt' ? 'GregTech' : 'Minecraft');

export { formatChance } from './handlers.ts';

// ---------------------------------------------------------------- opening

/** Look up an item and open the recipe window for it; returns false when there is nothing to show. */
export async function openLookup(
  from: Screen, key: string, mode: RecipeMode, start?: { handler?: string; page?: number; recipe?: number } | string, push = true,
): Promise<boolean> {
  const list = mode === 'recipe' ? await recipesFor(key) : await usagesFor(key);
  if (!list.length) return false;
  const item = itemIndexOf(key);
  if (item !== undefined) addToHistory(item);
  // A bookmark's saved recipe ("<handler>:<recipe>"): open at it when the lookup lists it.
  if (typeof start === 'string') {
    const ref = mode === 'recipe' ? parseRecipeId(start) : null;
    start = ref ? { handler: ref.id, recipe: ref.recipe } : undefined;
  }
  const screen = new RecipeScreen(from, mode, key, list, (s, k, m, rid) => void openLookup(s, k, m, rid), start);
  from.host.show(screen, push);
  return true;
}
