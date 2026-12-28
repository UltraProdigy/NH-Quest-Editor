// Comparing two versions: what changed in the quests and in NEI's recipes, and a changelog page
// of both. Not part of BetterQuesting; styled like its option screens.

import { Screen } from '../gui/screen.ts';
import { CanvasEmpty, Transform, Align, Rect, type Panel } from '../gui/core.ts';
import { tex, col } from '../gui/theme.ts';
import { PanelButton, PanelTextBox, CanvasTextured, CanvasScrolling, PanelVScrollBar, PanelGeneric, itemTexture } from '../gui/widgets.ts';
import { PanelTextField } from '../gui/textfield.ts';
import { PopContextMenu } from '../gui/popup.ts';
import { stripFormatting, stringWidth } from '../gui/font.ts';
import { tr } from '../gui/lang.ts';
import { line as getLine, quest as getQuest, linesContaining } from '../store.ts';
import { UNLISTED_ICON } from '../lib/unlisted.ts';
import { reviewing, setShowBefore, stopReview } from '../review/session.ts';
import type { ReviewItem } from '../review/diff.ts';
import { itemTitle, itemDetails, lineName } from '../review/format.ts';
import { version, labelOf } from '../version.ts';
import { pathFor } from '../address.ts';
import { startVersionCompare } from '../compare/start.ts';
import { versionOrder, sides } from '../compare/recipes.ts';
import { recipeDiff, rowsMatching, asLookup, changeKind, type RecipeDiff, type ChangeKind, type DiffHandler } from '../compare/recipeView.ts';
import { RecipeScreen, openLookup } from '../nei/recipeScreen.ts';
import { handlerList, itemName, slotItems } from '../nei/data.ts';
import type { NeiRecipe } from '../nei/model.ts';
import { QuestScreen } from './quest.ts';
import { addSideSwitch } from './sideSwitch.ts';

const MAX_DETAILS = 6;
/** Half the width of the controls' rows. */
const HALF = 204;
const KIND_NAME: Record<ChangeKind, string> = { changed: 'Changed', added: 'New', removed: 'Removed' };

const ui = {
  tab: 'quests' as 'quests' | 'recipes' | 'changelog',
  search: '',
  kinds: new Set<ChangeKind>(['changed', 'added', 'removed']),
  scroll: 0,
  /** The tab was set by opening compare from NEI, not picked. */
  byNei: false,
};

/** The compare screen's tab (main.ts opens /compare/recipes and /compare/changelog on theirs). */
export const compareUi = ui;

const recipes = { from: '', data: null as RecipeDiff | null, loading: false, missing: false };

/** The version to compare with when none is picked: the one before the version shown, or after it. */
export function defaultFrom(): string {
  const order = versionOrder(version.list.map((v) => v.id));
  const i = order.indexOf(version.id);
  return order[i - 1] ?? order[i + 1] ?? '';
}

/** Compare `from` with `to`; a different `to` reopens the site at that version. */
function compare(from: string, to: string) {
  if (to !== version.id) {
    const url = new URL(location.href);
    url.searchParams.delete('pr');
    if (to === 'latest') url.searchParams.delete('v');
    else url.searchParams.set('v', to);
    url.searchParams.set('vs', from);
    url.pathname = pathFor(ui.tab === 'quests' ? '#/compare' : `#/compare/${ui.tab}`);
    url.hash = '';
    location.assign(url.href);
    return;
  }
  version.vs = from;
  void startVersionCompare(from);
}

const comparing = () => !!reviewing.compare && reviewing.compare.to === version.id;

export class CompareScreen extends Screen {
  private list: CanvasScrolling | null = null;
  private field: PanelTextField | null = null;

  title() {
    return 'Compare versions';
  }
  route() {
    return ui.tab === 'quests' ? '#/compare' : `#/compare/${ui.tab}`;
  }

  key(e: KeyboardEvent) {
    if (!this.popup && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'b' && comparing() && reviewing.data) {
      this.keepScroll();
      setShowBefore(!reviewing.showBefore);
      this.host.refresh();
      return true;
    }
    return super.key(e);
  }

  private keepScroll() {
    if (this.list) ui.scroll = this.list.getScrollY();
  }

  private pick(b: PanelButton, current: string, onPick: (id: string) => void) {
    const t = b.transform;
    const menu = new PopContextMenu(new Rect(t.x(), t.y() + t.h(), t.w(), version.list.length * 16), true, () => this.closePopup());
    for (const v of version.list) menu.addButton(v.id === current ? `§l${v.label}` : v.label, null, v.id === current ? null : () => onPick(v.id));
    this.openPopup(menu);
  }

  private loadRecipes(from: string) {
    if (recipes.from === from && (recipes.data || recipes.loading || recipes.missing)) return;
    Object.assign(recipes, { from, data: null, loading: true, missing: false });
    void recipeDiff(from).then((d) => {
      if (recipes.from !== from) return;
      Object.assign(recipes, { data: d, loading: false, missing: !d });
      if (this.host.screen === this) this.host.refresh();
    });
  }

  build() {
    if (!reviewing.compare && !reviewing.loading && !reviewing.number) {
      // Opened without a comparison: start one with the version before this one.
      const from = version.vs || defaultFrom();
      if (from) queueMicrotask(() => compare(from, version.id));
    }
    const bg = this.root.add(new CanvasTextured(new Transform(Align.FULL_BOX, [0, 0, 0, 0]), tex('panel_main')));
    const inner = bg.add(new CanvasEmpty(new Transform(Align.FULL_BOX, [16, 16, 16, 16])));
    inner.add(new PanelTextBox(new Transform(Align.TOP_EDGE, [0, 0, 0, -12]), '§lCompare versions').setAlignment(1).setColor(col('text_header')));
    const from = reviewing.compare?.from ?? (version.vs || defaultFrom());
    // Upright phones: the rows shrink to the width there is, and Stop goes beside Done.
    const half = Math.min(HALF, Math.floor(inner.transform.w() / 2));
    const narrow = half < HALF;
    const pickW = narrow ? half - 12 : 150;
    const stop = (t: Transform) =>
      inner.add(new PanelButton(t, {
        text: 'Stop',
        tooltip: ['Stop comparing and show this version alone'],
        onClick: () => {
          stopReview();
          version.vs = '';
          this.host.back();
        },
      }));
    const done = () => {
      const w = narrow ? half - 1 : 200;
      inner.add(new PanelButton(Transform.at(Align.BOTTOM_CENTER, narrow ? -half : -100, -16, w, 16), {
        text: tr('gui.done'),
        onClick: () => {
          this.keepScroll();
          this.host.back();
        },
      }));
      if (narrow) stop(Transform.at(Align.BOTTOM_CENTER, 1, -16, w, 16));
    };
    let y = 16;
    const fromBtn: PanelButton = inner.add(new PanelButton(Transform.at(Align.TOP_CENTER, -half, y, pickW, 16), {
      text: `From: ${labelOf(from)}`,
      tooltip: ['The version before: what changed since it'],
      onClick: () => this.pick(fromBtn, from, (id) => compare(id, version.id)),
    }));
    inner.add(new PanelButton(Transform.at(Align.TOP_CENTER, -half + pickW + 2, y, 20, 16), {
      text: '<>',
      tooltip: ['Swap the two versions'],
      onClick: () => compare(version.id, from),
    }));
    const toBtn: PanelButton = inner.add(new PanelButton(Transform.at(Align.TOP_CENTER, -half + pickW + 24, y, pickW, 16), {
      text: `To: ${labelOf(version.id)}`,
      tooltip: ['The version after (the one the site shows)'],
      onClick: () => this.pick(toBtn, version.id, (id) => compare(id === from ? version.id : from, id)),
    }));
    if (!narrow) stop(Transform.at(Align.TOP_CENTER, 122, y, 82, 16));
    y += 20;

    if (!comparing() || !reviewing.data) {
      const msg = reviewing.error ? `§4${reviewing.error}` : reviewing.progress || 'Loading...';
      inner.add(new PanelTextBox(new Transform(Align.TOP_EDGE, [0, y + 8, 0, -y - 48]), msg, true).setAlignment(1).setColor(col('text_main')));
      done();
      return;
    }
    const data = reviewing.data;
    if (ui.tab !== 'quests') this.loadRecipes(from);

    const tab = (x: number, w: number, id: typeof ui.tab, text: string) =>
      inner.add(new PanelButton(Transform.at(Align.TOP_CENTER, x, y, w, 16), {
        text: ui.tab === id ? `§l${text}` : text,
        active: ui.tab !== id,
        onClick: () => {
          ui.tab = id;
          ui.byNei = false;
          ui.scroll = 0;
          this.host.refresh();
        },
      }));
    const recipeCount = recipes.from === from && recipes.data ? ` (${recipes.data.handlers.reduce((n, h) => n + h.added + h.removed + h.changed, 0)})` : '';
    const tabs: [typeof ui.tab, string][] = [['quests', `Quests (${data.items.length})`], ['recipes', `NEI recipes${recipeCount}`], ['changelog', 'Changelog']];
    // Narrow: each tab as wide as its name, the room left shared out.
    const need = tabs.map(([, t]) => stringWidth(`§l${t}`) + 8);
    const spare = Math.floor((2 * half - 4 - need.reduce((a, b) => a + b, 0)) / 3);
    const widths = !narrow ? [134, 134, 136] : spare >= 0 ? need.map((n) => n + spare) : need.map(() => Math.floor((2 * half - 4) / 3));
    let tx = -half;
    tabs.forEach(([id, t], i) => {
      tab(tx, i === 2 ? half - tx : widths[i], id, t);
      tx += widths[i] + 2;
    });
    y += 22;

    if (ui.tab === 'quests') {
      // Which questbook the editor's screens show; quests open in it.
      const sw = addSideSwitch(inner, Align.TOP_CENTER, half, y, () => {
        this.keepScroll();
        this.host.refresh();
      });
      const room = Math.min(200, 2 * half - sw - 4), label = 'Showing in the questbook:';
      inner.add(new PanelTextBox(Transform.at(Align.TOP_CENTER, -half, y + 4, room, 10), stringWidth(label) > room ? 'Showing:' : label).setColor(col('text_main')));
      y += 22;
      this.buildQuests(inner, y, data.items, data.result.before.lines, data.result.after.lines);
    } else if (ui.tab === 'recipes') this.buildRecipes(inner, y, half);
    else this.buildChangelog(inner, y, from, data.items);
    done();
  }

  // ---------------------------------------------------------------- quests

  /** Open what a change is about: the quest, or the quest line with the quest marked. */
  private goTo(it: ReviewItem) {
    this.keepScroll();
    const removed = it.status === 'removed';
    if (removed !== reviewing.showBefore) setShowBefore(removed);
    if (it.kind === 'q' && it.questId && getQuest(it.questId)) {
      this.host.show(new QuestScreen(this, it.questId));
      return;
    }
    if (it.questId) {
      this.host.navigateToQuestOnMap(this, it.questId, it.lineId);
      return;
    }
    if (it.lineId && getLine(it.lineId)) this.host.navigateToLine(this, it.lineId);
  }

  private buildQuests(inner: CanvasEmpty, y: number, items: ReviewItem[], beforeLines: { id: string; quests: [string, ...number[]][] }[], afterLines: { id: string }[]) {
    const list = (this.list = inner.add(new CanvasScrolling(new Transform(Align.FULL_BOX, [0, y, 16, 24]))));
    const sb = inner.add(new PanelVScrollBar(new Transform(Align.RIGHT_EDGE, [-8, y, 0, 24])));
    list.scrollY = sb;
    const w = list.transform.w();
    const panels: Panel[] = [];
    const groups = groupByLine(items, beforeLines);
    const order = [...new Set(['book', ...afterLines.map((l) => l.id), ...beforeLines.map((l) => l.id), 'none'])];
    let cy = 0;
    for (const g of order) {
      const all = groups.get(g);
      if (!all) continue;
      const lineRef = g === 'none' ? { icon: UNLISTED_ICON } : getLine(g) ?? reviewing.data?.result.before.lines.find((l) => l.id === g);
      if (lineRef?.icon) panels.push(new PanelGeneric(new Rect(0, cy, 16, 16), itemTexture(lineRef.icon)));
      panels.push(new PanelTextBox(new Rect(18, cy + 4, w - 18, 12), `§l${groupTitle(g)}§r §7(${all.length})`).setColor(col('text_header')));
      cy += 18;
      for (const it of all) {
        const title = new PanelButton(new Rect(8, cy, w - 8, 14), {
          text: itemTitle(it),
          align: 0,
          textures: [null, null, null],
          tooltip: [it.kind === 'q' ? 'Open the quest' : 'Show it on the quest line'],
          onClick: () => this.goTo(it),
        });
        title.colors = [col('text_main'), col('text_header'), col('text_highlight')];
        title.shadow = false;
        panels.push(title);
        cy += 14;
        let details = itemDetails(it);
        if (details.length > MAX_DETAILS) details = [...details.slice(0, MAX_DETAILS - 1), `§7... and ${details.length - MAX_DETAILS + 1} more (open the quest to see all)`];
        if (details.length) {
          const t = new PanelTextBox(new Rect(12, cy, w - 12, 0), details.join('\n'), true);
          t.setColor(col('text_main'));
          t.init();
          panels.push(t);
          cy += t.transform.h();
        }
        cy += 4;
      }
      cy += 6;
    }
    if (!items.length) panels.push(new PanelTextBox(new Rect(0, 0, w, 0), 'No quest changed between these versions.', true).setColor(col('text_main')));
    list.addAll(panels);
    sb.enabled = list.scrollBounds.rh > 0;
    list.setScrollY(ui.scroll);
    list.updatePanelScroll();
  }

  // ---------------------------------------------------------------- recipes

  private openRecipes(d: RecipeDiff, start?: DiffHandler) {
    this.keepScroll();
    const matching = rowsMatching(d, ui.search, ui.kinds);
    if (!matching.length) return;
    const list = asLookup(matching);
    const startId = start ? handlerList()[start.h]?.id : undefined;
    this.host.show(new CompareRecipeScreen(this, d, list, startId));
  }

  private buildRecipes(inner: CanvasEmpty, y: number, half: number) {
    const d = recipes.data;
    if (!d) {
      const msg = recipes.missing ? 'There are no NEI recipe changes for these versions on the site yet.' : 'Loading the NEI recipe changes...';
      inner.add(new PanelTextBox(new Transform(Align.TOP_EDGE, [0, y + 8, 0, -y - 48]), msg, true).setAlignment(1).setColor(col('text_main')));
      return;
    }
    const find = () => {
      ui.search = this.field?.text ?? ui.search;
      ui.scroll = 0;
      this.host.refresh();
    };
    const narrow = half < HALF;
    this.field = inner.add(new PanelTextField(Transform.at(Align.TOP_CENTER, -half, y, narrow ? 2 * half : 150, 16), ui.search));
    this.field.watermark = 'Item name (Enter)';
    this.field.onEnter = find;
    if (narrow) y += 20;
    const openW = stringWidth('Open in NEI') + 12;
    const kw = narrow ? Math.floor((2 * half - openW - 6) / 3) : 60;
    let x = narrow ? -half : -52;
    for (const k of ['changed', 'added', 'removed'] as ChangeKind[]) {
      const on = ui.kinds.has(k);
      inner.add(new PanelButton(Transform.at(Align.TOP_CENTER, x, y, kw, 16), {
        text: `${on ? '§l' : '§8'}${KIND_NAME[k]}`,
        tooltip: [on ? `Hide ${KIND_NAME[k].toLowerCase()} recipes` : `Show ${KIND_NAME[k].toLowerCase()} recipes`],
        onClick: () => {
          if (on) ui.kinds.delete(k);
          else ui.kinds.add(k);
          this.keepScroll();
          this.host.refresh();
        },
      }));
      x += kw + 2;
    }
    inner.add(new PanelButton(Transform.at(Align.TOP_CENTER, x, y, half - x, 16), {
      text: 'Open in NEI',
      tooltip: ['Open these recipes in NEI\'s recipe window,', 'each changed one before and after.'],
      onClick: () => this.openRecipes(d),
    }));
    y += 22;

    const list = (this.list = inner.add(new CanvasScrolling(new Transform(Align.FULL_BOX, [0, y, 16, 24]))));
    const sb = inner.add(new PanelVScrollBar(new Transform(Align.RIGHT_EDGE, [-8, y, 0, 24])));
    list.scrollY = sb;
    const w = list.transform.w();
    const panels: Panel[] = [];
    let cy = 0;
    const matching = rowsMatching(d, ui.search, ui.kinds);
    for (const { handler: h, recipes: rs } of matching) {
      const n = { changed: 0, added: 0, removed: 0 };
      for (const r of rs) if (h.rows[r].kind !== 'before') n[changeKind(h.rows[r].kind)]++;
      const only = h.only === 1 ? ` §2(new in ${labelOf(d.to)})` : h.only === 0 ? ` §c(not in ${labelOf(d.to)})` : '';
      const counts = [n.added ? `§2+${n.added}` : '', n.removed ? `§c-${n.removed}` : '', n.changed ? `§9~${n.changed}` : ''].filter(Boolean).join(' ');
      const b = new PanelButton(new Rect(0, cy, w, 14), {
        text: `${h.name}${only}  ${counts}`,
        align: 0,
        textures: [null, null, null],
        tooltip: [
          h.name,
          `§7${h.n[0]} recipes in ${labelOf(d.from)}, ${h.n[1]} in ${labelOf(d.to)}`,
          `§2${n.added} new§7, §c${n.removed} removed§7, §9${n.changed} changed`,
          '§7Click to see them in NEI\'s recipe window',
        ],
        onClick: () => this.openRecipes(d, h),
      });
      b.colors = [col('text_main'), col('text_header'), col('text_highlight')];
      b.shadow = false;
      panels.push(b);
      cy += 14;
    }
    if (!matching.length) {
      panels.push(new PanelTextBox(new Rect(0, 0, w, 0), ui.search ? `No recipe with "${ui.search}" changed.` : 'No NEI recipe changed between these versions.', true).setColor(col('text_main')));
      cy += 14;
    }
    if (!ui.search) {
      const names = (l: string[]) => l.slice(0, 12).map((s) => `§7${s}`).concat(l.length > 12 ? [`§7... and ${l.length - 12} more`] : []);
      for (const [l, what] of [[d.items.added, `new in ${labelOf(d.to)}`], [d.items.removed, `not in ${labelOf(d.to)}`]] as const) {
        if (!l.length) continue;
        const t = new PanelButton(new Rect(0, cy + 6, w, 12), {
          text: `§l${l.length}§r item${l.length === 1 ? '' : 's'} in NEI's list ${what}`,
          align: 0,
          textures: [null, null, null],
          tooltip: names(l),
        });
        t.colors = [col('text_header'), col('text_header'), col('text_header')];
        t.shadow = false;
        panels.push(t);
        cy += 14;
      }
    }
    list.addAll(panels);
    sb.enabled = list.scrollBounds.rh > 0;
    list.setScrollY(ui.scroll);
    list.updatePanelScroll();
  }

  // ---------------------------------------------------------------- changelog

  /** Every change as a page of text: the quests, then the NEI recipes. */
  private buildChangelog(inner: CanvasEmpty, y: number, from: string, items: ReviewItem[]) {
    const list = (this.list = inner.add(new CanvasScrolling(new Transform(Align.FULL_BOX, [0, y, 16, 24]))));
    const sb = inner.add(new PanelVScrollBar(new Transform(Align.RIGHT_EDGE, [-8, y, 0, 24])));
    list.scrollY = sb;
    const w = list.transform.w();
    const panels: Panel[] = [];
    let cy = 0;
    const text = (s: string, x = 0, color = col('text_main')) => {
      const t = new PanelTextBox(new Rect(x, cy, w - x, 0), s, true).setColor(color);
      t.init();
      panels.push(t);
      cy += Math.max(10, t.transform.h());
    };
    const link = (s: string, tip: string, onClick: () => void) => {
      const b = new PanelButton(new Rect(0, cy, w, 12), { text: s, align: 0, textures: [null, null, null], tooltip: [tip], onClick });
      b.colors = [col('text_header'), col('text_header'), col('text_highlight')];
      b.shadow = false;
      panels.push(b);
      cy += 12;
    };
    const s = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

    text(`§lChanges from ${labelOf(from)} to ${labelOf(version.id)}`, 0, col('text_header'));
    cy += 6;
    text(`§lQuests§r §7(${s(items.length, 'change')})`, 0, col('text_header'));
    cy += 2;
    if (!items.length) text('No quest changed.', 8);
    for (const [g, group] of groupByLine(items, reviewing.data?.result.before.lines ?? [])) {
      text(`§n${groupTitle(g)}`, 4, col('text_header'));
      for (const it of group) {
        const b = new PanelButton(new Rect(8, cy, w - 8, 12), {
          text: itemTitle(it), align: 0, textures: [null, null, null],
          tooltip: [it.kind === 'q' ? 'Open the quest' : 'Show it on the quest line'],
          onClick: () => this.goTo(it),
        });
        b.colors = [col('text_main'), col('text_main'), col('text_highlight')];
        b.shadow = false;
        panels.push(b);
        cy += 12;
        for (const l of itemDetails(it)) text(`§7${l}`, 16);
      }
      cy += 4;
    }
    cy += 6;

    const d = recipes.from === from ? recipes.data : null;
    if (!d) text(recipes.missing ? '§lNEI recipes§r §7(no recipe changes on the site for these versions)' : 'Loading the NEI recipe changes...', 0, col('text_header'));
    else {
      const total = d.handlers.reduce((n, h) => n + h.added + h.removed + h.changed, 0);
      text(`§lNEI recipes§r §7(${s(total, 'change')})`, 0, col('text_header'));
      cy += 2;
      for (const h of d.handlers) {
        const def = handlerList()[h.h];
        const recipe = (i: number) => (def ? recipeText(def.kind, h.rows[i].recipe) : '');
        link(`§n${h.name}§r §2+${h.added} §c-${h.removed} §9~${h.changed}`, 'Open these in NEI\'s recipe window', () => this.openRecipes(d, h));
        h.rows.forEach((row, i) => {
          if (row.kind === 'added') text(`§2+§r ${recipe(i)}`, 8);
          else if (row.kind === 'removed') text(`§c-§r ${recipe(i)}`, 8);
          else if (row.kind === 'before') {
            const was = recipe(i), now = recipe(i + 1);
            text(`§9~§r ${was}`, 8);
            if (now !== was) text(`§7now:§r ${now}`, 16);
          }
        });
        cy += 4;
      }
      for (const [l, what] of [[d.items.added, `Items new in NEI's list`], [d.items.removed, `Items no longer in NEI's list`]] as const) {
        if (!l.length) continue;
        cy += 4;
        text(`§l${what}§r §7(${l.length})`, 0, col('text_header'));
        for (const n of l) text(n, 8);
      }
    }
    list.addAll(panels);
    sb.enabled = list.scrollBounds.rh > 0;
    list.setScrollY(ui.scroll);
    list.updatePanelScroll();
  }
}

function groupByLine(items: ReviewItem[], beforeLines: { id: string; quests: [string, ...number[]][] }[]) {
  const groups = new Map<string, ReviewItem[]>();
  for (const it of items) {
    let g = 'book';
    if (it.lineId) g = it.lineId;
    else if (it.questId) g = (linesContaining(it.questId)[0] ?? beforeLines.find((x) => x.quests.some((q) => q[0] === it.questId)))?.id ?? 'none';
    const l = groups.get(g);
    if (l) l.push(it);
    else groups.set(g, [it]);
  }
  return groups;
}

const groupTitle = (g: string) => (g === 'book' ? 'Questbook' : g === 'none' ? 'Unlisted Quests' : lineName(g));

/** "Iron Plate x2 from Iron Ingot x3": a recipe in a line of text. */
function recipeText(kind: Parameters<typeof sides>[0]['kind'], r: NeiRecipe): string {
  const { out, in: ins } = sides({ kind } as Parameters<typeof sides>[0], r);
  const names = (l: typeof out) => {
    const counts = new Map<string, number>();
    for (const s of l) {
      const i = slotItems(s)[0];
      if (i === undefined || i < 0) continue;
      const n = stripFormatting(itemName(i));
      const amount = typeof s === 'object' && s ? (s.n ?? 1) : 1;
      counts.set(n, (counts.get(n) ?? 0) + amount);
    }
    return [...counts].map(([n, c]) => (c > 1 ? `${n} x${c}` : n)).join(', ');
  };
  const o = names(out), i = names(ins);
  return o && i ? `${o} from ${i}` : o || i || '(no items)';
}

/** NEI's recipe window showing recipe changes, each changed recipe before and after. */
export class CompareRecipeScreen extends RecipeScreen {
  constructor(parent: Screen, private diff: RecipeDiff, list: ReturnType<typeof asLookup>, start?: string) {
    super(parent, 'recipe', '', list, (s, k, m, rid) => void openLookup(s, k, m, rid), start ? { handler: start } : undefined);
  }
  route() {
    return '#/compare/recipes';
  }
  title() {
    return `Recipe changes · ${labelOf(this.diff.from)} to ${labelOf(this.diff.to)}`;
  }
}
