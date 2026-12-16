// Comparing two versions: what changed in the quests and in NEI's recipes, and a changelog to
// download. Not part of BetterQuesting; styled like its option screens.

import { Screen } from '../gui/screen.ts';
import { CanvasEmpty, Transform, Align, Rect, type Panel } from '../gui/core.ts';
import { tex, col } from '../gui/theme.ts';
import { PanelButton, PanelTextBox, CanvasTextured, CanvasScrolling, PanelVScrollBar, PanelGeneric, itemTexture } from '../gui/widgets.ts';
import { PanelTextField } from '../gui/textfield.ts';
import { PopContextMenu } from '../gui/popup.ts';
import { stripFormatting } from '../gui/font.ts';
import { tr } from '../gui/lang.ts';
import { line as getLine, quest as getQuest, linesContaining } from '../store.ts';
import { reviewing, setShowBefore, stopReview, sideName } from '../review/session.ts';
import type { ReviewItem } from '../review/diff.ts';
import { itemTitle, itemDetails, lineName } from '../review/format.ts';
import { version, labelOf } from '../version.ts';
import { startVersionCompare } from '../compare/start.ts';
import { versionOrder, sides } from '../compare/recipes.ts';
import { recipeDiff, rowsMatching, asLookup, changeKind, type RecipeDiff, type ChangeKind, type DiffHandler } from '../compare/recipeView.ts';
import { RecipeScreen, openLookup } from '../nei/recipeScreen.ts';
import { handlerList, itemName, slotItems } from '../nei/data.ts';
import type { NeiRecipe } from '../nei/model.ts';
import { QuestScreen } from './quest.ts';

const MAX_DETAILS = 6;
const KIND_NAME: Record<ChangeKind, string> = { changed: 'Changed', added: 'New', removed: 'Removed' };

const ui = {
  tab: 'quests' as 'quests' | 'recipes',
  search: '',
  kinds: new Set<ChangeKind>(['changed', 'added', 'removed']),
  scroll: 0,
};

/** The compare screen's tab (main.ts opens #/compare/recipes on the recipes). */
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
    url.hash = '#/compare';
    location.assign(url.href);
    return;
  }
  version.vs = from;
  void startVersionCompare(from);
}

const comparing = () => !!reviewing.compare && reviewing.compare.to === version.id;

function download(name: string, text: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

export class CompareScreen extends Screen {
  private list: CanvasScrolling | null = null;
  private field: PanelTextField | null = null;

  title() {
    return 'Compare versions';
  }
  route() {
    return '#/compare';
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
    const done = () =>
      inner.add(new PanelButton(Transform.at(Align.BOTTOM_CENTER, -100, -16, 200, 16), {
        text: tr('gui.done'),
        onClick: () => {
          this.keepScroll();
          this.host.back();
        },
      }));

    const from = reviewing.compare?.from ?? (version.vs || defaultFrom());
    let y = 16;
    const fromBtn: PanelButton = inner.add(new PanelButton(Transform.at(Align.TOP_CENTER, -204, y, 150, 16), {
      text: `From: ${labelOf(from)}`,
      tooltip: ['The version before: what changed since it'],
      onClick: () => this.pick(fromBtn, from, (id) => compare(id, version.id)),
    }));
    inner.add(new PanelButton(Transform.at(Align.TOP_CENTER, -52, y, 20, 16), {
      text: '<>',
      tooltip: ['Swap the two versions'],
      onClick: () => compare(version.id, from),
    }));
    const toBtn: PanelButton = inner.add(new PanelButton(Transform.at(Align.TOP_CENTER, -30, y, 150, 16), {
      text: `To: ${labelOf(version.id)}`,
      tooltip: ['The version after (the one the site shows)'],
      onClick: () => this.pick(toBtn, version.id, (id) => compare(id === from ? version.id : from, id)),
    }));
    inner.add(new PanelButton(Transform.at(Align.TOP_CENTER, 122, y, 82, 16), {
      text: 'Stop',
      tooltip: ['Stop comparing and show this version alone'],
      onClick: () => {
        stopReview();
        version.vs = '';
        this.host.back();
      },
    }));
    y += 20;

    if (!comparing() || !reviewing.data) {
      const msg = reviewing.error ? `§4${reviewing.error}` : reviewing.progress || 'Loading...';
      inner.add(new PanelTextBox(new Transform(Align.TOP_EDGE, [0, y + 8, 0, -y - 48]), msg, true).setAlignment(1).setColor(col('text_main')));
      done();
      return;
    }
    const data = reviewing.data;
    if (ui.tab === 'recipes') this.loadRecipes(from);

    const tab = (x: number, w: number, id: typeof ui.tab, text: string) =>
      inner.add(new PanelButton(Transform.at(Align.TOP_CENTER, x, y, w, 16), {
        text: ui.tab === id ? `§l${text}` : text,
        active: ui.tab !== id,
        onClick: () => {
          ui.tab = id;
          ui.scroll = 0;
          this.host.refresh();
        },
      }));
    const recipeCount = recipes.from === from && recipes.data ? ` (${recipes.data.handlers.reduce((n, h) => n + h.added + h.removed + h.changed, 0)})` : '';
    tab(-204, 100, 'quests', `Quests (${data.items.length})`);
    tab(-102, 100, 'recipes', `NEI recipes${recipeCount}`);
    inner.add(new PanelButton(Transform.at(Align.TOP_CENTER, 0, y, 100, 16), {
      text: `Showing: ${sideName(reviewing.showBefore)}`,
      tooltip: ['Show the questbook of the version before or after.', 'B switches too.'],
      onClick: () => {
        setShowBefore(!reviewing.showBefore);
        this.keepScroll();
        this.host.refresh();
      },
    }));
    inner.add(new PanelButton(Transform.at(Align.TOP_CENTER, 102, y, 102, 16), {
      text: 'Changelog',
      tooltip: ['Download every change, quests and NEI recipes,', 'as a text file (Markdown).'],
      onClick: () => void this.changelog(from, data.items),
    }));
    y += 22;

    if (ui.tab === 'quests') this.buildQuests(inner, y, data.items, data.result.before.lines, data.result.after.lines);
    else this.buildRecipes(inner, y);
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
      const lineRef = getLine(g) ?? reviewing.data?.result.before.lines.find((l) => l.id === g);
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

  private buildRecipes(inner: CanvasEmpty, y: number) {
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
    this.field = inner.add(new PanelTextField(Transform.at(Align.TOP_CENTER, -204, y, 150, 16), ui.search));
    this.field.watermark = 'Item name (Enter)';
    this.field.onEnter = find;
    let x = -52;
    for (const k of ['changed', 'added', 'removed'] as ChangeKind[]) {
      const on = ui.kinds.has(k);
      inner.add(new PanelButton(Transform.at(Align.TOP_CENTER, x, y, 64, 16), {
        text: `${on ? '§l' : '§8'}${KIND_NAME[k]}`,
        tooltip: [on ? `Hide ${KIND_NAME[k].toLowerCase()} recipes` : `Show ${KIND_NAME[k].toLowerCase()} recipes`],
        onClick: () => {
          if (on) ui.kinds.delete(k);
          else ui.kinds.add(k);
          this.keepScroll();
          this.host.refresh();
        },
      }));
      x += 66;
    }
    inner.add(new PanelButton(Transform.at(Align.TOP_CENTER, x, y, 204 - x, 16), {
      text: 'Open all',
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

  private async changelog(from: string, items: ReviewItem[]) {
    const d = await recipeDiff(from);
    const out = [`# Changes from ${labelOf(from)} to ${labelOf(version.id)}`, '', `## Quests (${items.length} change${items.length === 1 ? '' : 's'})`, ''];
    const groups = groupByLine(items, reviewing.data?.result.before.lines ?? []);
    for (const [g, list] of groups) {
      out.push(`### ${groupTitle(g)}`, '');
      for (const it of list) {
        out.push(`- ${stripFormatting(itemTitle(it))}`);
        for (const l of itemDetails(it)) out.push(`  - ${stripFormatting(l)}`);
      }
      out.push('');
    }
    if (d) {
      const total = d.handlers.reduce((n, h) => n + h.added + h.removed + h.changed, 0);
      out.push(`## NEI recipes (${total} change${total === 1 ? '' : 's'})`, '');
      for (const h of d.handlers) {
        const def = handlerList()[h.h];
        out.push(`### ${h.name}: ${h.added} new, ${h.removed} removed, ${h.changed} changed`, '');
        h.rows.forEach((row, i) => {
          const text = def ? recipeText(def.kind, row.recipe) : '';
          if (row.kind === 'added') out.push(`- New: ${text}`);
          else if (row.kind === 'removed') out.push(`- Removed: ${text}`);
          else if (row.kind === 'before') {
            const after = def ? recipeText(def.kind, h.rows[i + 1].recipe) : '';
            out.push(text === after ? `- Changed: ${after}` : `- Changed: ${text}`, ...(text === after ? [] : [`  - now: ${after}`]));
          }
        });
        out.push('');
      }
      if (d.items.added.length) out.push(`## Items new in NEI (${d.items.added.length})`, '', ...d.items.added.map((n) => `- ${n}`), '');
      if (d.items.removed.length) out.push(`## Items no longer in NEI (${d.items.removed.length})`, '', ...d.items.removed.map((n) => `- ${n}`), '');
    } else out.push('## NEI recipes', '', 'No recipe changes on the site for these versions.', '');
    download(`changes-${from}-to-${version.id}.md`, out.join('\n'));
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

const groupTitle = (g: string) => (g === 'book' ? 'Questbook' : g === 'none' ? 'Not in a quest line' : lineName(g));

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
