// The guide reader: GuideNH's screen, with its list of pages at the left and the page beside it. On narrow
// screens the list is a strip (on phones a bar above the page) that opens over the page. Loaded when the guide is first opened (main.ts).

import { Screen } from '../gui/screen.ts';
import { withTranslation } from '../language.ts';
import { BasePanel, CanvasEmpty, Rect, contains, keys, mouseButtons, type Gfx, type TipLine, type Tooltip } from '../gui/core.ts';
import { CanvasScrolling, PanelVScrollBar, itemLookup, textLinks } from '../gui/widgets.ts';
import { ColorTexture } from '../gui/theme.ts';
import { staticColor } from '../gui/color.ts';
import { convertAmpersands, drawString, stringWidth, stripFormatting } from '../gui/font.ts';
import { drawItemKey } from '../gui/items.ts';
import { image } from '../gui/assets.ts';
import { invalidate } from '../gui/frame.ts';
import { handlerList, itemIndexOf, itemTooltipLines, questTab, shiftSlot } from '../nei/data.ts';
import { drawMultilineTip, hotkeyLines, LINESPACE } from '../nei/draw.ts';
import { bookmarkHotkeys } from '../nei/itemPanel.ts';
import { openLookup } from '../nei/recipeScreen.ts';
import { offerCredits, creditsRow } from '../book/credits.ts';
import { drawAsNei } from '../book/draw.ts';
import { Press } from '../book/parts.ts';
import { canEditBook, describers, kit, locators, openers } from '../edit/mode.ts';
import { loadEditData, type GuideEdit } from '../edit/editData.ts';
import { idOfPath, isNewPage, navOf, newEntries, newPage, pageFile } from './editing.ts';
import type { SourceEditor, Place } from './sourceEdit.ts';
import type { NewPageForm } from './newPageForm.ts';
import type { BookEdit } from '../edit/bookStore.ts';
import type { PagePreview } from './previewKit.ts';
import { isPhone } from '../phoneMenu.ts';
import { creditsOf } from './credits.ts';
import { keepButton, keepPlace, layoutPage, reveal, type Box, type Env, type Op, type PageLayout } from './layout.ts';
import { ancestors, argsOf, categoryPages, guideRoute, idOf, navTree, titleOf, type GuideLink, type GuideNode, type GuidePage, type PageEntry } from './model.ts';
import { clickOf, listOf } from './lookup.ts';
import { lookUp, recipesOf } from './recipeData.ts';
import { cycles, drawRecipeBox, inRecipe, stackTip, type Over } from './recipeBox.ts';
import { drawScene, onScene, sceneBounds, sceneMouseDown, sceneNoteAt, sceneScroll, sceneTouch, whenScenesChange } from './sceneHost.ts';
import { guide, guideUrl, itemPage, itemsReady, loadGuide, loadGuideItems, loadPage, neiKey, neiName, questPage, type Guide } from './data.ts';
import { notHere } from '../version.ts';

describers.set('guide', async () => {
  const [data, g] = await Promise.all([loadEditData('guide'), loadGuide()]);
  const ids = new Map(Object.entries(data?.pages ?? {}).map(([id, path]) => [path, id]));
  return (e) => {
    const p = g.byId.get(ids.get(e.path) ?? '');
    return { group: p ? titleOf(p) : (e.base === null && navOf(e.text)?.title) || e.path, part: '' };
  };
});
locators.set('guide', async () => ((d) => d && kit().guideLocate(d))(await loadEditData('guide')));
openers.set('guide', async (from, e) => {
  const data = await loadEditData('guide'), page = data && (Object.keys(data.pages).find((id) => data.pages[id] === e.path) ?? (isNewPage(data, e) ? idOfPath(e.path) : null));
  if (page) openPage(from, { page });
});

/** The guide's own pages, before new ones (dev only) were put among them. */
const builtPages = new WeakMap<Guide, PageEntry[]>();
/** The new pages among the edits go into the list. */
function placeNewPages(g: Guide, data: GuideEdit | null, edits: BookEdit[]) {
  const own = builtPages.get(g) ?? g.index.pages;
  builtPages.set(g, own);
  const added = data ? newEntries(data, edits, own) : [];
  if (!added.length && g.index.pages === own) return;
  g.index = { ...g.index, pages: [...own, ...added] };
  Object.assign(g, navTree(g.index));
}
const EMPTY: GuidePage = { frontmatter: {}, tree: { type: 'root', children: [] } };

/** Narrower than this (GUI pixels), the list of pages opens over the page. */
const WIDE = 420;
const NAV_W = 150;
const STRIP = 10;
const HEAD = 16;
/** The bar that opens the list on phones. */
const PAGES_H = 18;
const ROW = 12;
const MAX_DOC = 640;
const PAD = 8;
/** The edit strip above the page (dev only), and how wide the page must be to have the source beside it. */
const EDIT_H = 12;
const SPLIT = 440;

/** The list as it was left: which pages show their children, how far it is scrolled, and whether it is open beside the page. */
const nav = { expanded: new Set<string>(), scroll: 0, open: true };

/** The live preview's code, loaded when a page's source is first opened (dev only). */
let previewKit: Promise<typeof import('./previewKit.ts')> | null = null;

/** The tabs picked, and the details opened (1) or closed (0), for as long as their page is loaded. */
const picked = new WeakMap<GuideNode, number>();

const widths = new Map<string, number>();
/** An escaped & measures nothing in the font's own rule but is drawn, so it counts as another 6-pixel character. */
function textWidth(s: string): number {
  let w = widths.get(s);
  if (w === undefined) {
    if (widths.size > 30000) widths.clear();
    widths.set(s, (w = stringWidth(s.replace(/\ue000/g, '+'))));
  }
  return w;
}

function trim(s: string, w: number) {
  if (textWidth(s) <= w) return s;
  while (s && textWidth(s + '...') > w) s = s.slice(0, -1);
  return s + '...';
}

/** GuideNH's stepped arrows: right, down or left. */
function arrow(gfx: Gfx, x: number, y: number, dir: 'right' | 'down' | 'left', color: number) {
  for (let i = 0; i < 4; i++) {
    if (dir === 'down') gfx.fill(x + i, y + i + 1, 7 - i * 2, 1, color);
    else gfx.fill(x + (dir === 'right' ? i : 3 - i), y + i, 1, 7 - i * 2, color);
  }
}

/** An item with the inventory's light at any size; BetterQuesting's changes with the scale an item is drawn at. */
function drawItem(gfx: Gfx, key: string, x: number, y: number, size: number) {
  if (!itemsReady) return;
  const own = neiKey(key);
  // Told apart by NBT: the quest items' index, asked first, would give the plain item's icon.
  if (own.includes('#')) return drawAsNei(gfx, own, x, y, size);
  const base = gfx.base;
  gfx.base = (gfx.s * size) / 16;
  drawItemKey(gfx, own, x, y, size);
  gfx.base = base;
}

function drawPicture(gfx: Gfx, o: Op & { kind: 'pic' }) {
  const img = o.src ? image(guideUrl(o.src)) : null;
  if (!img) {
    gfx.fill(o.x, o.y, o.w, o.h, 0x20ffffff);
    return;
  }
  // Large pictures ship scaled down.
  const k = img.naturalWidth / o.natural;
  const [cx, cy, cw, ch] = o.crop;
  const g = gfx.g;
  const smooth = g.imageSmoothingEnabled;
  // Shrunk pictures would lose lines without it; enlarged pixel art stays sharp.
  g.imageSmoothingEnabled = o.w * gfx.s < cw * k;
  g.imageSmoothingQuality = 'high';
  gfx.image(img, cx * k, cy * k, cw * k, ch * k, o.x, o.y, o.w, o.h, o.tint);
  g.imageSmoothingEnabled = smooth;
}

const css = (c: number) => `rgba(${(c >>> 16) & 255},${(c >>> 8) & 255},${c & 255},${(c >>> 24) / 255})`;

/** Draws one of a page's things; mx, my are where the page's things are placed. */
function drawOp(gfx: Gfx, o: Op, mx: number, my: number, over?: GuideLink) {
  if (o.kind === 'text') {
    gfx.push();
    gfx.translate(o.x, o.y);
    gfx.scale(o.scale);
    drawString(gfx, o.text, 0, 1, o.color);
    gfx.pop();
    if (over && o.link === over) gfx.fill(o.x, o.y + o.h - 1, o.w, 1, o.color);
  } else if (o.kind === 'rect') gfx.fill(o.x, o.y, o.w, o.h, o.color);
  else if (o.kind === 'item') drawItem(gfx, o.key, o.x, o.y, o.w);
  else if (o.kind === 'pic') drawPicture(gfx, o);
  else if (o.kind === 'recipe') drawRecipeBox(gfx, o, mx, my);
  else if (o.kind === 'scene') drawScene(gfx, o, mx, my);
  else if (o.kind === 'button') {
    if (mx >= o.x && mx < o.x + o.w && my >= o.y && my < o.y + o.h) gfx.fill(o.x, o.y, o.w, o.h, 0x20ffffff);
  } else if (o.kind === 'line' || o.kind === 'dot') {
    const m = o.kind === 'line' ? o.thick : 1;
    if (gfx.hidden(gfx.dx(o.x - m) - 1, gfx.dy(o.y - m) - 1, gfx.dx(o.x + o.w + m) + 1, gfx.dy(o.y + o.h + m) + 1)) return;
    const g = gfx.g;
    const X = (x: number) => gfx.ox + (o.x + x) * gfx.s, Y = (y: number) => gfx.oy + (o.y + y) * gfx.s;
    g.beginPath();
    if (o.kind === 'dot') {
      g.arc(X(o.w / 2), Y(o.h / 2), (o.w / 2) * gfx.s, 0, Math.PI * 2);
      g.fillStyle = css(o.color);
      g.fill();
      return;
    }
    g.save();
    for (let i = 0; i < o.pts.length; i += 2) g.lineTo(X(o.pts[i]), Y(o.pts[i + 1]));
    g.lineWidth = o.thick * gfx.s;
    g.lineJoin = 'round';
    g.strokeStyle = css(o.color);
    g.stroke();
    g.restore();
  }
}

/** A tooltip made of tags. */
const cardLine = (card: Box): TipLine => ({
  width: card.w, height: card.h,
  draw(gfx, x, y) {
    gfx.push();
    gfx.translate(x, y);
    for (const o of card.ops) drawOp(gfx, o, -1, -1);
    gfx.pop();
  },
});

class Fill extends BasePanel {
  private color: number;
  private border: number;
  private press: (() => void) | null;
  /** With `press`, it takes the mouse: what is under it is out of reach. */
  constructor(r: Rect, color: number, border = 0, press: (() => void) | null = null) {
    super(r);
    this.color = color;
    this.border = border;
    this.press = press;
  }
  draw(gfx: Gfx) {
    const r = this.transform;
    const x = r.x(), y = r.y(), w = r.w(), h = r.h();
    gfx.fill(x, y, w, h, this.color);
    if (!this.border) return;
    gfx.fill(x, y, w, 1, this.border);
    gfx.fill(x, y + h - 1, w, 1, this.border);
    gfx.fill(x, y + 1, 1, h - 2, this.border);
    gfx.fill(x + w - 1, y + 1, 1, h - 2, this.border);
  }
  mouseDown(mx: number, my: number) {
    if (!this.press || !contains(this.transform, mx, my)) return false;
    this.press();
    return true;
  }
  scroll(mx: number, my: number) {
    return !!this.press && contains(this.transform, mx, my);
  }
  touchDrag(mx: number, my: number) {
    return this.press && contains(this.transform, mx, my) ? null : undefined;
  }
}

class Bar extends PanelVScrollBar {
  constructor(r: Rect, view: number, content: number) {
    super(r);
    const thumb = (c: number) => new ColorTexture(staticColor(c));
    this.bg = thumb(0x35101010);
    this.handle = [null, thumb(0xa0d8d8d8), thumb(0xffffffff)];
    this.fit(view, content);
  }
  fit(view: number, content: number) {
    this.handleSize = Math.max(16, Math.min(view, Math.round((view * view) / Math.max(1, content))));
    this.speed = 36 / Math.max(1, content - view);
    this.enabled = content > view;
  }
}

/** The page's things, drawn where the layout put them. */
class DocPanel extends BasePanel {
  layout: PageLayout;
  private view: () => { top: number; bottom: number };
  private open: (o: Over, b: number) => boolean;
  private hover: (o: Over | null) => Tooltip;
  private changed: () => void;
  /** Recipes have loaded that aren't laid out yet. */
  private stale = false;
  private pressed: { x: number; y: number; b: number; top: number } | null = null;
  constructor(
    r: Rect, layout: PageLayout, view: () => { top: number; bottom: number }, open: (o: Over, b: number) => boolean, hover: (o: Over | null) => Tooltip, changed: () => void,
  ) {
    super(r);
    this.layout = layout;
    this.view = view;
    this.open = open;
    this.hover = hover;
    this.changed = changed;
  }

  private at(mx: number, my: number): Over | null {
    const x = mx - PAD, y = my - PAD;
    let hit: Over | null = null;
    for (const o of this.layout.ops) if ((o.link || o.tip || o.card || o.item || o.kind === 'recipe' || o.kind === 'button' || o.kind === 'chart') && x >= o.x && x < o.x + o.w && y >= o.y && y < o.y + o.h) hit = o;
    return hit?.kind === 'recipe' ? inRecipe(hit, x, y) : hit;
  }

  /** Looks up the recipes near the view, and has them laid out unless something is being dragged. */
  private load(top: number, bottom: number) {
    if (!itemsReady) return;
    const near = bottom - top;
    for (const o of this.layout.ops) if (o.kind === 'wait' && o.y + o.h > top - near && o.y < bottom + near && lookUp(o.tag)) this.stale = true;
    if (!this.stale || mouseButtons[0] || mouseButtons[2]) return;
    this.stale = false;
    queueMicrotask(this.changed);
  }

  draw(gfx: Gfx, mx: number, my: number) {
    const { top, bottom } = this.view();
    this.load(top, bottom);
    const at = this.at(mx, my);
    const over = at?.link;
    gfx.push();
    gfx.translate(PAD, PAD);
    for (const o of this.layout.ops) {
      if (o.y + o.h < top - PAD - 16 || o.y > bottom) continue;
      drawOp(gfx, o, mx - PAD, my - PAD, over);
    }
    if (at?.kind === 'chart') {
      gfx.translate(at.x, at.y);
      for (const o of at.chart.at(mx - PAD - at.x, my - PAD - at.y)?.ops ?? []) drawOp(gfx, o, -1, -1);
    }
    gfx.pop();
  }

  /** The scene under a point of the page, with its buttons. */
  private sceneAt(x: number, y: number) {
    for (const o of this.layout.ops) if (o.kind === 'scene' && onScene(o, x, y)) return o;
    return null;
  }

  mouseDown(mx: number, my: number, b: number) {
    const scene = this.sceneAt(mx - PAD, my - PAD);
    if (scene && sceneMouseDown(scene, mx - PAD, my - PAD, b)) {
      this.pressed = null;
      return true;
    }
    const usage = b === 1 && !!this.at(mx, my)?.item;
    this.pressed = b === 0 || usage ? { x: mx, y: my, b, top: this.view().top } : null;
    // A right click on nothing goes back; a left press can drag the page.
    return usage;
  }
  mouseUp(mx: number, my: number, b: number) {
    const p = this.pressed;
    this.pressed = null;
    // A drag of the page moves it along with the mouse.
    if (!p || b !== p.b || Math.abs(this.view().top - p.top) > 3 || Math.hypot(mx - p.x, my - p.y) > 4) return false;
    const o = this.at(mx, my);
    return !!o && this.open(o, b);
  }
  /** NEI's Shift + scroll: the next item a stack can be. */
  scroll(mx: number, my: number, d: number) {
    const scene = this.sceneAt(mx - PAD, my - PAD);
    if (scene && sceneScroll(scene, mx - PAD, my - PAD, d)) return true;
    const ps = keys.shift ? this.at(mx, my)?.stack?.ps : undefined;
    if (!ps || !cycles(ps)) return false;
    shiftSlot(ps.slot, d > 0 ? 1 : -1);
    return true;
  }
  touchDrag(mx: number, my: number) {
    const scene = this.sceneAt(mx - PAD, my - PAD);
    return scene ? sceneTouch(scene, mx - PAD, my - PAD) : undefined;
  }
  tooltip(mx: number, my: number): Tooltip {
    const scene = this.sceneAt(mx - PAD, my - PAD);
    if (scene) {
      const note = scene.notes[sceneNoteAt(scene, mx - PAD, my - PAD)];
      return this.hover(note?.tip || note?.card ? { ...scene, tip: note.tip, card: note.card } : null);
    }
    const o = this.at(mx, my);
    const tip = o?.kind === 'chart' ? o.chart.at(mx - PAD - o.x, my - PAD - o.y)?.tip : undefined;
    return this.hover(o && tip ? { ...o, tip } : o);
  }
}

type Row = { page: PageEntry; depth: number; kids: boolean };

/** The rows of the list of pages. */
class NavList extends BasePanel {
  rows: Row[] = [];
  private g: Guide;
  private current: string | null;
  private view: () => { top: number; bottom: number };
  private pick: (id: string) => void;
  private changed: () => void;
  private pressed: { row: Row; arrow: boolean; top: number } | null = null;
  constructor(w: number, g: Guide, current: string | null, view: () => { top: number; bottom: number }, pick: (id: string) => void, changed: () => void) {
    super(new Rect(0, 0, w, 0));
    this.g = g;
    this.current = current;
    this.view = view;
    this.pick = pick;
    this.changed = changed;
    this.fill();
  }
  fill() {
    this.rows = [];
    const add = (pages: PageEntry[], depth: number) => {
      for (const page of pages) {
        const kids = this.g.children.get(page.id) ?? [];
        this.rows.push({ page, depth, kids: kids.length > 0 });
        if (kids.length && nav.expanded.has(page.id) && depth < 32) add(kids, depth + 1);
      }
    };
    add(this.g.roots, 0);
    (this.transform as Rect).rh = this.rows.length * ROW + 4;
  }
  private left(r: Row) {
    return 2 + r.depth * 5;
  }
  private at(mx: number, my: number): Row | null {
    return contains(this.transform, mx, my) ? (this.rows[Math.floor(my / ROW)] ?? null) : null;
  }
  draw(gfx: Gfx, mx: number, my: number) {
    const { top, bottom } = this.view();
    const w = this.transform.w();
    const over = this.at(mx, my);
    for (let i = Math.max(0, Math.floor(top / ROW)); i < this.rows.length && i * ROW < bottom; i++) {
      const r = this.rows[i];
      const y = i * ROW, x = this.left(r);
      const here = r.page.id === this.current;
      if (here) gfx.fill(0, y, w, ROW, 0x40ffffff);
      else if (r === over) gfx.fill(0, y, w, ROW, 0x20ffffff);
      if (r.kids) {
        const open = nav.expanded.has(r.page.id);
        arrow(gfx, x + (open ? 0 : 2), y + 3, open ? 'down' : 'right', 0xffeeeeee);
      }
      let tx = x + 10;
      if (r.page.icon) {
        drawItem(gfx, r.page.icon, tx, y + 1, 10);
        tx += 12;
      }
      drawString(gfx, trim(titleOf(r.page), w - tx - 2), tx, y + 2, here ? 0xffffffff : 0xffd2d2d2);
    }
  }
  mouseDown(mx: number, my: number, b: number) {
    const row = b === 0 ? this.at(mx, my) : null;
    this.pressed = row && { row, arrow: row.kids && mx < this.left(row) + 9, top: this.view().top };
    return false;
  }
  mouseUp(mx: number, my: number, b: number) {
    const p = this.pressed;
    this.pressed = null;
    if (!p || b !== 0 || this.at(mx, my) !== p.row || Math.abs(this.view().top - p.top) > 3) return false;
    const { id } = p.row.page;
    if (!p.arrow && id !== this.current) this.pick(id);
    else if (p.row.kids) {
      if (!nav.expanded.delete(id)) nav.expanded.add(id);
      this.fill();
      this.changed();
    } else this.pick(id);
    return true;
  }
  tooltip(mx: number, my: number): Tooltip {
    const r = this.at(mx, my);
    if (!r) return null;
    const title = titleOf(r.page);
    const tx = this.left(r) + (r.page.icon ? 22 : 10);
    return textWidth(title) > this.transform.w() - tx - 2 ? [title] : null;
  }
}

/** The strip the closed list leaves, and the open list's title: a click opens or closes it. */
class NavHead extends BasePanel {
  private isOpen: boolean;
  private toggle: () => void;
  constructor(r: Rect, isOpen: boolean, toggle: () => void) {
    super(r);
    this.isOpen = isOpen;
    this.toggle = toggle;
  }
  draw(gfx: Gfx, mx: number, my: number) {
    const r = this.transform;
    const x = r.x(), y = r.y(), w = r.w(), h = r.h();
    const over = contains(r, mx, my);
    const color = over ? 0xffffffff : 0xffc0c0c0;
    if (this.isOpen) {
      gfx.fill(x, y, w, h, 0xd0202020);
      gfx.fill(x, y + h - 1, w, 1, 0xff2a2a2a);
      drawString(gfx, 'GuideNH', x + 5, y + 4, 0xffffffff);
      arrow(gfx, x + w - 10, y + 4, 'left', color);
    } else {
      gfx.gradient(x, y, w, h, 0xff000000, over ? 0xb0303030 : 0x7f000000);
      arrow(gfx, x + (w >> 1) - 2, y + 5, 'right', color);
    }
  }
  mouseDown(mx: number, my: number, b: number) {
    if (b !== 0 || !contains(this.transform, mx, my)) return false;
    this.toggle();
    return true;
  }
  tooltip(mx: number, my: number): Tooltip {
    return contains(this.transform, mx, my) ? [this.isOpen ? 'Hide the list of pages' : 'Show the list of pages'] : null;
  }
}

/** On phones, in place of the strip: a bar above the page that opens the list, easy to see and to tap. */
class PagesBar extends BasePanel {
  private z: number;
  private open: () => void;
  constructor(r: Rect, z: number, open: () => void) {
    super(r);
    this.z = z;
    this.open = open;
  }
  draw(gfx: Gfx) {
    const r = this.transform, h = r.h() / this.z;
    gfx.push();
    gfx.translate(r.x(), r.y());
    gfx.scale(this.z);
    gfx.fill(0, 0, r.w() / this.z, h, 0xff202024);
    gfx.fill(0, h - 1, r.w() / this.z, 1, 0xff5a5a5a);
    const y = (h - 9) / 2;
    for (let i = 0; i < 3; i++) gfx.fill(6, y + i * 3, 9, 1, 0xffffffff);
    drawString(gfx, 'Guide pages', 20, y, 0xffffffff);
    gfx.pop();
  }
  mouseDown(mx: number, my: number, b: number) {
    if (b !== 0 || !contains(this.transform, mx, my)) return false;
    this.open();
    return true;
  }
}

const text = (value: string): GuideNode => ({ type: 'text', value });
const tag = (name: string, children: GuideNode[] = [], attrs: Record<string, string> = {}): GuideNode => ({
  type: /^(a|strong|Color)$/.test(name) ? 'mdxJsxTextElement' : 'mdxJsxFlowElement',
  name, children, attributes: Object.entries(attrs).map(([k, value]) => ({ name: k, value })),
});

/** Opens a page of the guide over another screen. */
export const openPage = (from: Screen, to: GuideLink) => from.host.show(new GuideScreen(from, argsOf(to.page!), to.anchor));

export class GuideScreen extends Screen {
  useMargins = false;
  /** What follows /guide/ in the address; empty until the index says which page is first. */
  private args: string[];
  private anchor: string | undefined;
  private page: GuidePage | null = null;
  private state: 'loading' | 'missing' | 'ready' | string = 'loading';
  private doc: CanvasScrolling | null = null;
  private panel: DocPanel | null = null;
  private bar: Bar | null = null;
  private docHeight = 0;
  private laid: { width: number; ready: boolean; page: GuidePage | null; note: string; state: string; out: PageLayout } | null = null;
  /** The list over the page, on narrow screens. */
  private overlay = false;
  /** Set on a page that lists the pages about an item or a quest. */
  private links: GuideLink[] | null = null;
  /** What the mouse is over in the page: NEI's keys act on it. */
  private over: Over | null = null;
  private neiTip = false;
  private editData: GuideEdit | null = null;
  private source: SourceEditor | null = null;
  /** On narrow screens: the page shown in place of its source. */
  private peek = false;
  /** With the source open, or on a new page: the page made from it. */
  private preview: PagePreview | null = null;
  private form: NewPageForm | null = null;
  private pageBox: Rect | null = null;
  /** Opens the page's source once it has loaded. */
  editOnLoad = false;

  constructor(parent: Screen | null, args: readonly string[] = [], anchor?: string) {
    super(parent);
    this.args = args.length ? argsOf(idOf(args)) : [];
    this.anchor = anchor;
    void this.load();
  }

  private get id(): string | null {
    return this.args.length ? idOf(this.args) : null;
  }

  private async load() {
    const editing = canEditBook('guide') ? Promise.all([loadEditData('guide'), kit().bookSession('guide').load()]).then(([d]) => {
      this.editData = d;
      if (guide) placeNewPages(guide, d, kit().bookSession('guide').edits);
      this.again();
    }) : null;
    try {
      const g = guide ?? (await loadGuide());
      if (editing && this.id && !g.byId.has(this.id)) await editing.catch(() => null);
      if (this.editData) placeNewPages(g, this.editData, kit().bookSession('guide').edits);
      if (!this.args.length) {
        const first = g.roots.find((p) => p.id === 'gregtech:index.md') ?? g.roots[0];
        if (first) this.args = argsOf(first.id);
      }
      void loadGuideItems().then(() => this.again());
      const id = this.id;
      if (id) for (const p of [id, ...ancestors(g, id)]) nav.expanded.add(p);
      const of = id ? listOf(id) : null;
      if (of) {
        this.links = of.item ? g.items.find(of.item) : (g.quests.get(of.quest!) ?? []);
        this.state = this.links.length ? 'ready' : 'missing';
      } else {
        this.again();
        this.page = id ? await loadPage(g, id) : null;
        if (!this.page && editing) await editing.catch(() => null);
        if (!this.page && this.newEdit) {
          this.page = EMPTY;
          this.previewNow();
        }
        this.state = this.page ? 'ready' : 'missing';
        if (this.page && this.editOnLoad) {
          this.editOnLoad = false;
          await editing?.catch(() => null);
          this.openSource();
        }
      }
    } catch (e) {
      console.warn('Guide:', e);
      this.state = (e as Error).message;
    }
    this.again();
  }

  /** Lay out again with what has loaded, and name the page in the address. */
  private again() {
    // Loading may be done before the screen is first shown.
    if (!this.host || this.host.screen !== this) return;
    this.host.refresh();
    this.host.notify(this);
  }

  route() {
    return guideRoute(this.args);
  }
  title() {
    const p = this.id ? guide?.byId.get(this.id) : undefined;
    return p ? titleOf(p) : this.links ? this.subject() : 'GuideNH';
  }
  /** What a list of pages is about. */
  private subject(): string {
    const of = listOf(this.id ?? '');
    return (of?.item ? neiName(of.item) : of?.quest ? stripFormatting(textLinks.questName(of.quest) ?? '') : '') || 'Guide pages';
  }

  /** On phones text gets larger than the GUI's scale, in whole pixels of the screen. */
  private zoom() {
    if (this.host.scaleSetting !== 0) return 1;
    const want = Math.ceil(1.4 * (window.devicePixelRatio || 1));
    return Math.min(2, Math.max(this.host.scale, want) / this.host.scale);
  }

  private content(g: Guide | null): GuideNode[] {
    const say = (s: string) => [tag('p', [text(s)])];
    if (this.state === 'loading') return say('Loading...');
    if (this.state === 'missing') return [tag('h1', [text('Page not found')]), ...say('The guide has no page at this address. Pick one from the list of pages.')];
    if (this.state === 'ready' && g && this.links) {
      return [
        tag('h1', [text(this.subject())]), ...say('The guide has several pages about this:'),
        tag('ul', this.links.map((l) => tag('li', [tag('a', [text(titleOf(g.byId.get(l.page!)!))], { href: l.page! + (l.anchor ? `#${l.anchor}` : '') })]))),
      ];
    }
    const page = this.shown;
    if (this.state !== 'ready' || !g || !page) return [tag('h1', [text('This page could not load')]), ...say(this.state.replace(/&/g, '\\&'))];
    const { error, source, tree } = page;
    const note = this.note ? [tag('p', [tag('Color', [text(this.note.replace(/&/g, '\\&'))], { id: 'RED' })])] : [];
    if (error === undefined) return [...note, ...(tree.children ?? [])];
    return [
      tag('p', [tag('Color', [text(`This page has a mistake in it, so here is its source. ${error}`)], { id: 'RED' })]),
      tag('pre', [text(source ?? '')], { lang: 'md' }),
    ];
  }

  /** The page as it is, or with its source open as it is in the source. */
  private get shown(): GuidePage | null {
    return ((this.source || this.page === EMPTY) && this.preview?.good) || this.page;
  }
  private get note() {
    return ((this.source || this.page === EMPTY) && this.preview?.note) || '';
  }

  private layoutAt(width: number): PageLayout {
    const old = this.laid;
    if (old && old.width === width && old.ready === itemsReady && old.page === this.shown && old.note === this.note && old.state === this.state) return old.out;
    const g = guide;
    const env: Env = {
      width: textWidth,
      convert: convertAmpersands,
      page: this.id ?? ':',
      entry: (id) => g?.byId.get(id),
      children: (id) => (id === undefined ? g?.roots : g?.children.get(id)) ?? [],
      category: (name) => categoryPages(g?.index.pages ?? [], name),
      itemName: neiName,
      itemPage: (key) => (g ? itemPage(g, key) : null),
      quest: (id) => {
        const name = textLinks.questName(id);
        return name === null ? null : { name: stripFormatting(name), tip: textLinks.tooltip({ start: 0, end: 0, quest: id }) ?? [] };
      },
      recipes: recipesOf,
      shown: (n) => picked.get(n),
      sceneBounds: (n) => sceneBounds.get(n),
    };
    let out: PageLayout;
    try {
      out = layoutPage(this.content(g), [], width, env);
    } catch (e) {
      const p = this.preview;
      if (p && this.shown !== this.page) {
        // An edit the reader can't lay out: the page before it stays, with what went wrong.
        p.failed(e, old && old.page !== this.shown ? old.page : null);
        return this.layoutAt(width);
      }
      console.error('Guide page:', this.id, e);
      out = layoutPage([tag('p', [text('This page can\'t be shown.')])], [], width, env);
    }
    this.laid = { width, ready: itemsReady, page: this.shown, note: this.note, state: this.state, out };
    return out;
  }

  private credits = () => withTranslation(creditsOf(guide?.index ?? null, this.page), 'guide');
  menuRows() {
    return [...(this.canEdit ? [kit().editsRow(this, 'guide')] : []), creditsRow(this, this.credits)];
  }

  build() {
    const src = this.buildPage();
    if (!this.overlay) offerCredits(this, this.credits);
    this.source?.place(this.host, src);
    const b = this.pageBox;
    if (this.form && b) this.form.place(this.host, { x: b.rx + 8, y: b.ry + 8, w: Math.min(b.rw - 16, 260), h: b.rh - 16 });
  }
  left() {
    this.source?.close();
    this.form?.close();
    this.form = null;
  }
  resumed() {
    const g = guide;
    if (g && this.canEdit) placeNewPages(g, this.editData, kit().bookSession('guide').edits);
    if (this.page === EMPTY && !this.newEdit) {
      // Deleted in Edits.
      this.closeSource();
      this.page = null;
      this.state = 'missing';
      return;
    }
    this.source?.sync();
    if (this.page === EMPTY && !this.source) this.previewNow();
  }

  // ---------------------------------------------------------------- editing the source (dev only)

  private get canEdit() {
    return canEditBook('guide') && !!this.editData;
  }
  /** This page's edit when it is a new page. */
  private get newEdit(): BookEdit | null {
    const data = this.editData, id = this.id;
    if (!canEditBook('guide') || !data || !id) return null;
    return kit().bookSession('guide').edits.find((e) => isNewPage(data, e) && idOfPath(e.path) === id) ?? null;
  }
  private get file() {
    if (!this.canEdit || !this.page || !this.id) return null;
    const e = this.page === EMPTY ? this.newEdit : null;
    return e ? { repo: e.repo, ref: e.ref, path: e.path } : pageFile(this.editData, this.id);
  }
  private openSource() {
    const file = this.file;
    if (!file || !this.id) return;
    this.peek = false;
    this.closeForm();
    const fresh = this.page === EMPTY;
    if (!fresh) this.preview = null;
    this.source = new (kit().SourceEditor)(this.id, file, () => this.host?.screen === this && this.host.refresh(), () => this.previewNow(), fresh);
    this.host?.refresh();
  }
  private closeSource() {
    this.source?.close();
    this.source = null;
    if (this.page !== EMPTY) this.preview = null;
    this.host?.refresh();
  }
  /** The page made again from the source as it is now, or a new page from its edit. */
  private previewNow() {
    const s = this.source, text = () => (s ? s.text : (this.newEdit?.text ?? null));
    if (text() === null) return;
    void (previewKit ??= import('./previewKit.ts')).then((m) => {
      const t = text();
      if (this.source !== s || t === null) return;
      if (this.page === EMPTY && guide) placeNewPages(guide, this.editData, kit().bookSession('guide').edits);
      this.preview ??= new m.PagePreview(this.editData, this.page, () => this.previewNow());
      if (this.preview.update(t) && this.host?.screen === this) this.host.refresh();
    }, (e) => {
      previewKit = null;
      console.warn('Guide preview:', e);
    });
  }

  /** The form for a new page, under this page or the one above it. */
  private openForm() {
    const g = guide, data = this.editData, session = kit().bookSession('guide');
    if (this.form) return this.closeForm();
    if (!g || !data) return;
    const choices: { id: string; title: string; depth: number }[] = [];
    const add = (pages: PageEntry[], depth: number) => {
      for (const p of pages) {
        const kids = g.children.get(p.id) ?? [];
        if (!kids.length || depth > 32) continue;
        choices.push({ id: p.id, title: titleOf(p), depth });
        add(kids, depth + 1);
      }
    };
    add(g.roots, 0);
    if (!choices.length) return;
    const id = this.id ?? '', here = g.children.get(id)?.length ? id : g.byId.get(id)?.parent;
    const start = choices.some((c) => c.id === here) ? here! : choices[0].id;
    const make = (parent: string, title: string) => newPage(data, g.index.pages, parent, title);
    this.form = new (kit().NewPageForm)(choices, start, make, (parent, title) => {
      const p = make(parent, title);
      if (typeof p === 'string') return;
      void session.set({ repo: data.repo, ref: data.ref, path: p.path, base: null, text: p.text }).then(() => this.host?.refresh());
      placeNewPages(g, data, session.edits);
      for (const a of ancestors(g, p.id)) nav.expanded.add(a);
      this.closeForm();
      const next = new GuideScreen(this, argsOf(p.id));
      next.editOnLoad = true;
      this.host.show(next);
    }, () => this.closeForm());
    this.host.refresh();
  }
  private closeForm() {
    if (!this.form) return;
    this.form.close();
    this.form = null;
    this.host?.refresh();
  }

  /** The words above the page: Edit source and Edits, or what can be done with the source open. */
  /** On narrow screens with the source open, the words to its left go on a second line. */
  private buildStrip(r: Rect, narrow: boolean, z: number) {
    const s = this.source, h = narrow && s ? r.rh / 2 : r.rh;
    let left = r.rx, right = r.rx + r.rw;
    /** A word at the left, or with `end` at the right, of what is there. */
    const word = (text: string, press: () => void, end = false, here = false) => {
      const w = Math.round((stringWidth(text) + 6) * z), at = new Rect(end ? right - w : left, end ? r.ry : r.ry + r.rh - h, w, h);
      if (end) right -= w + 4;
      else left += w + 4;
      this.root.add(new Press(at, (gfx, mx, my) => {
        gfx.push();
        gfx.translate(at.rx, at.ry);
        gfx.scale(z);
        drawString(gfx, text, 3, 2, here || contains(at, mx, my) ? 0xffffffff : 0xff9a9aa2);
        gfx.pop();
      }, press));
    };
    const n = kit().bookSession('guide').edits.length;
    word(n ? `Edits (${n})` : 'Edits', () => {
      this.source?.save();
      this.host.show(new (kit().BookEditsScreen)(this, 'guide'));
    }, true);
    const session = kit().bookSession('guide'), mine = this.file && session.find({ ...this.file, key: undefined }), flag = mine && session.flag(mine);
    if (!s) {
      if (this.file) word('Edit source', () => this.openSource(), true);
      if (flag?.kind === 'changed') word('§cChanged upstream', () => this.openSource(), true);
      word('New page', () => this.openForm(), true, !!this.form);
      return;
    }
    if (flag?.kind === 'changed' && kit().keepMine(mine!, flag)) word('Keep mine', () => {
      session.keep(mine!);
      s.sync();
      this.host.refresh();
    }, true);
    word('Done', () => this.closeSource(), true);
    if (session.saveFailed) word('§cSaving failed', () => {}, true);
    if (s.changed && !s.fresh) word('Revert', () => {
      s.revert();
      this.host.refresh();
    }, true);
    if (s.base === null) {
      if (s.error) word('Try again', () => s.retry());
      return;
    }
    const show = (v: SourceEditor['view']) => () => {
      this.peek = false;
      s.setView(v);
      this.host.refresh();
    };
    word('Source', show('source'), false, !this.peek && s.view === 'source');
    word('Changes', show('changes'), false, !this.peek && s.view === 'changes');
    if (narrow) word('Page', () => {
      this.peek = true;
      this.host.refresh();
    }, false, this.peek);
    word('Find', () => {
      this.peek = false;
      s.openFind();
      this.host.refresh();
    });
  }

  private buildPage(): Place | null {
    const W = this.width, H = this.height;
    const z = this.zoom();
    const wide = W / z >= WIDE;
    if (wide) this.overlay = false;
    const open = wide ? nav.open : this.overlay;
    const top = isPhone() && !(wide && open) ? Math.round(PAGES_H * z) : 0;
    const strip = top ? 0 : Math.round(STRIP * z);
    const navW = Math.round(open ? Math.min(NAV_W * (wide ? 1 : 1.3) * z, W - 24) : strip);
    const x0 = wide ? navW : strip;

    // ---- the page
    // At the right the credits' mark has its place, but on phones.
    const margin = wide ? 10 : 2, right = isPhone() ? margin : 10;
    const w = Math.min(Math.round(MAX_DOC * z), W - x0 - margin - right);
    let box = new Rect(x0 + margin + Math.floor((W - x0 - margin - right - w) / 2), top + (wide ? 6 : 2), w, H - top - (wide ? 12 : 4));
    let src: Place | null = null;
    if (this.canEdit && (this.file || this.source)) {
      const narrow = box.rw < SPLIT, sh = Math.round(EDIT_H * z) * (narrow && this.source ? 2 : 1);
      this.buildStrip(new Rect(box.rx, box.ry, box.rw, sh), narrow, z);
      box = new Rect(box.rx, box.ry + sh + 1, box.rw, box.rh - sh - 1);
      if (this.source && !narrow) {
        const half = Math.floor(box.rw / 2);
        src = { x: box.rx, y: box.ry, w: half - 2, h: box.rh };
        box = new Rect(box.rx + half + 2, box.ry, box.rw - half - 2, box.rh);
      } else if (this.source && !this.peek) src = { x: box.rx, y: box.ry, w: box.rw, h: box.rh };
    }
    this.root.add(new Fill(box, 0xe0101010, 0xff5a5a5a));
    this.pageBox = box;
    const vw = box.rw - 2 - 6, vh = box.rh - 2;
    const cw = Math.floor(vw / z);
    const layout = this.layoutAt(Math.max(40, cw - PAD * 2));
    const height = layout.height + PAD * 2;
    const old = this.doc && { y: this.doc.getScrollY(), height: this.docHeight };

    const doc = new CanvasScrolling(new Rect(box.rx + 1, box.ry + 1, vw, vh));
    const bar = new Bar(new Rect(box.rx + box.rw - 7, box.ry + 1, 6, vh), vh, height * z);
    doc.scrollY = bar;
    doc.scrollSpeed = 36;
    this.root.add(doc);
    this.root.add(bar);
    doc.setZoom(z);
    const view = (c: CanvasScrolling) => () => ({ top: c.window.ry, bottom: c.window.ry + c.window.rh });
    whenScenesChange(() => this.layAgain());
    this.panel = doc.add(new DocPanel(new Rect(0, 0, cw, height), layout, view(doc), (o, b) => this.click(o, b), (o) => this.hovering(o), () => this.layAgain()));
    this.doc = doc;
    this.bar = bar;
    this.docHeight = height;
    // The same place in the page when the window's width changed its height.
    if (old && old.y > 0) this.scrollTo(old.height === height ? old.y : (old.y / old.height) * height);
    if (this.state === 'ready' && this.anchor) {
      const name = this.anchor;
      this.anchor = undefined;
      this.toAnchor(name);
    }

    // ---- the list of pages
    const toggle = () => {
      if (wide) nav.open = !nav.open;
      else this.overlay = !this.overlay;
      this.host.refresh();
    };
    if (top) this.root.add(new PagesBar(new Rect(0, 0, W, top), z, toggle));
    if (!open) {
      if (!top) this.root.add(new NavHead(new Rect(0, 0, strip, H), false, toggle));
      return src;
    }
    if (!wide) this.root.add(new Fill(new Rect(0, 0, W, H), 0x80000000, 0, toggle));
    const side = this.root.add(new CanvasEmpty(new Rect(0, 0, navW, H)));
    side.add(new Fill(new Rect(0, 0, navW, H), wide ? 0xb0000000 : 0xf8101010, 0, () => {}));
    side.add(new NavHead(new Rect(0, 0, navW, HEAD), true, toggle));
    const g = guide;
    if (!g) return src;
    const lh = H - HEAD - 1, lw = navW - 5;
    const list = new CanvasScrolling(new Rect(0, HEAD + 1, lw, lh));
    list.scrollSpeed = 36;
    side.add(list);
    list.setZoom(z);
    let lbar: Bar | null = null;
    const connect = (h: number) => {
      const top = list.getScrollY();
      if (lbar) side.remove(lbar);
      lbar = side.add(new Bar(new Rect(navW - 5, HEAD + 1, 5, lh), lh, h * z));
      list.scrollY = lbar;
      list.refreshScrollBounds();
      list.setScrollY(top);
    };
    const rows = new NavList(Math.floor(lw / z), g, this.id, () => {
      nav.scroll = list.window.ry;
      return view(list)();
    }, (id) => this.pick(id), () => connect(rows.transform.h()));
    const at = nav.scroll;
    list.add(rows);
    connect(rows.transform.h());
    list.setScrollY(at);
    // The page shown is in sight, unless the list was scrolled away from it since.
    const i = rows.rows.findIndex((r) => r.page.id === this.id);
    if (i >= 0 && this.shownIn !== this.id) {
      const y = i * ROW, vis = lh / z;
      if (y < at || y + ROW > at + vis) {
        list.setScrollY(Math.max(0, y - vis / 2));
        nav.scroll = list.getScrollY();
      }
      this.shownIn = this.id;
    }
    return !wide && open ? null : src;
  }
  private shownIn: string | null = null;

  /** Lays the page out again in place, with recipes that loaded or tabs that changed: a flick goes on, and `keep` says where what is in view went. */
  private layAgain(keep = keepPlace) {
    const { doc, panel, bar, laid } = this;
    if (!doc || !panel || !bar || !laid || this.host?.screen !== this) return;
    this.laid = null;
    const out = this.layoutAt(laid.width);
    const top = doc.getScrollY();
    const y = keep !== keepPlace || top > 0 ? keep(laid.out, out, top - PAD) + PAD : 0;
    panel.layout = out;
    this.docHeight = (panel.transform as Rect).rh = out.height + PAD * 2;
    bar.fit(doc.transform.h(), this.docHeight * doc.zoom.read());
    doc.refreshScrollBounds();
    this.scrollTo(y);
    invalidate();
  }

  private scrollTo(y: number) {
    this.doc?.setScrollY(Math.max(0, y));
  }

  private toAnchor(name: string) {
    const find = () => this.laid?.out.ops.find((o) => o.kind === 'anchor' && o.name === name);
    let op = find();
    if (!op) {
      const closed = reveal(this.page?.tree.children ?? [], name);
      if (!closed?.length) return;
      for (const [n, to] of closed) picked.set(n, to);
      this.layAgain();
      op = find();
    }
    if (op) this.scrollTo(op.y + PAD - 4);
  }

  private pick(id: string) {
    this.overlay = false;
    if (id === this.id) this.host.refresh();
    else this.follow({ page: id });
  }

  private follow(l: GuideLink) {
    if (l.url) window.open(l.url, '_blank', 'noopener');
    else if (l.quest) questTab.open(this, l.quest);
    else if (l.page && l.page !== this.id) this.host.show(new GuideScreen(this, argsOf(l.page), l.anchor));
    else if (l.anchor) this.toAnchor(l.anchor);
    invalidate();
  }

  private click(o: Over, b: number): boolean {
    if (o.toNei && o.kind === 'recipe') {
      const { handler, recipe, usage } = o.of;
      if (b === 0) void openLookup(this, neiKey(o.about), usage ? 'usage' : 'recipe', { handler: handlerList()[handler].id, recipe });
      return b === 0;
    }
    if (o.kind === 'button' && b === 0) {
      picked.set(o.of, o.to);
      this.layAgain((was, now, top) => keepButton(was, now, o.of, top));
      return true;
    }
    const c = clickOf(o, b);
    if (c && 'link' in c) this.follow(c.link);
    else if (c) itemLookup.open(neiKey(c.item), c.mode);
    return !!c;
  }

  // ---------------------------------------------------------------- items

  tooltip(mx: number, my: number): Tooltip {
    this.over = null;
    this.neiTip = false;
    const tip = super.tooltip(mx, my);
    // The open list covers the page.
    if (this.overlay) this.over = null;
    return tip;
  }
  /** The page G opens for what the mouse is over; null when it has none but this one. */
  private guidePage(o: Over): GuideLink | null {
    const to = !guide ? null : o.item ? itemPage(guide, o.item) : o.link?.quest ? questPage(guide, o.link.quest) : null;
    return to && (to.page !== this.id || to.anchor) ? to : null;
  }
  private hovering(o: Over | null): Tooltip {
    this.over = o;
    if (o?.card) return [cardLine(o.card)];
    const tip = o?.tip?.filter(Boolean);
    if (!o || !tip?.length) return null;
    const hint = !isPhone() && !o.link?.page && this.guidePage(o) ? ['§8Press G to open its guide page'] : [];
    if (o.stack) {
      this.neiTip = true;
      return stackTip(o.stack, hint);
    }
    const i = o.item && itemsReady ? itemIndexOf(neiKey(o.item)) : undefined;
    if (i === undefined) return [...tip, ...(o.item && itemsReady ? notHere() : []), ...hint];
    this.neiTip = true;
    const lines = itemTooltipLines(i);
    lines.splice(1, 0, ...hint, ...hotkeyLines(false, bookmarkHotkeys()));
    lines[0] += LINESPACE;
    return lines;
  }
  drawTooltip(gfx: Gfx, lines: (string | TipLine)[], mx: number, my: number) {
    if (this.neiTip) drawMultilineTip(gfx, lines, mx + 12, my - 12, this.width, this.height);
    else super.drawTooltip(gfx, lines, mx, my);
  }

  /** NEI's R, U and A, and GuideNH's G, over something in the page. */
  private itemKey(e: KeyboardEvent): boolean {
    const o = this.over;
    if (!o || e.altKey) return false;
    const k = e.key.toLowerCase();
    const ctrl = e.ctrlKey || e.metaKey;
    if (k === 'a' && o.item) itemLookup.bookmark(neiKey(o.item), ctrl || e.shiftKey);
    else if (ctrl) return false;
    else if ((k === 'r' || k === 'u') && o.item) itemLookup.open(neiKey(o.item), k === 'r' ? 'recipe' : 'usage');
    else if (k === 'g') {
      const to = this.guidePage(o);
      if (!to) return false;
      this.follow(to);
    } else return false;
    return true;
  }

  key(e: KeyboardEvent) {
    if (this.popup) return super.key(e);
    if (this.itemKey(e)) return true;
    const doc = this.doc;
    if (doc && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const page = Math.max(20, doc.window.rh - 20);
      const by: Record<string, number> = {
        ArrowDown: 24, ArrowUp: -24, PageDown: page, PageUp: -page, ' ': e.shiftKey ? -page : page, Home: -Infinity, End: Infinity,
      };
      if (Object.hasOwn(by, e.key)) {
        const end = doc.scrollBounds.rh;
        this.scrollTo(Math.min(end, Math.max(0, doc.getScrollY() + by[e.key])));
        return true;
      }
    }
    if (e.key === 'Escape' && this.overlay) {
      this.overlay = false;
      this.host.refresh();
      return true;
    }
    return super.key(e);
  }
}
