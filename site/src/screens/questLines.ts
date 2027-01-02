// The questbook's main screen: quest line list, quest map and quest line description
// (betterquesting.client.gui2.GuiQuestLines).

import { Screen, touchInput } from '../gui/screen.ts';
import { Transform, Align, Rect, contains, type GuiRect, type Panel } from '../gui/core.ts';
import { staticColor, pulseColor } from '../gui/color.ts';
import { tex, col, icon, setShowDependencyArrows, showDependencyArrows } from '../gui/theme.ts';
import {
  PanelButton, PanelTextBox, PanelGeneric, CanvasTextured, CanvasHoverTray, CanvasScrolling, PanelVScrollBar,
  itemTexture,
} from '../gui/widgets.ts';
import { tr } from '../gui/lang.ts';
import { forceMonochrome, setForceMonochrome } from '../gui/text.ts';
import { book, prop, quest as getQuest, line as getLine, shortId, dependantsOf, shownLines } from '../store.ts';
import { isUnlisted } from '../lib/unlisted.ts';
import { PopContextMenu } from '../gui/popup.ts';
import { stringWidth, stripFormatting } from '../gui/font.ts';
import type { Quest, QuestLine } from '../lib/model.ts';
import { CanvasQuestLine, mapSettings, highlightColor } from './questCanvas.ts';
import { QuestScreen } from './quest.ts';
import { QuestSheet, sheetRect } from './questSheet.ts';
import type { Spots } from '../lastPlace.ts';
import { canChange } from '../version.ts';
import { SettingsScreen } from './settings.ts';
import { SearchScreen } from './search.ts';
import { loadPrefs, savePrefs } from '../prefs.ts';
import { editing } from '../edit/session.ts';
import { canEdit } from './editor/common.ts';
import { QuestLinesEditorScreen } from './editor/lineEditor.ts';
import { DesignerScreen } from './editor/designer.ts';
import { EditsScreen } from './edits.ts';
import { reviewHooks } from '../review/hooks.ts';
import { versionQuery, version } from '../version.ts';
import { pathFor } from '../address.ts';
import { CompareScreen, compareUi } from './compare.ts';
import { compareStart } from '../tabs.ts';
import { addSideSwitch } from './sideSwitch.ts';
import { isPhone, phoneGui, PHONE_MARGIN } from '../phoneMenu.ts';

const GRAY = staticColor(0xff444444);
const WHITE = staticColor(0xffffffff);
const mono = (s: string) => (forceMonochrome ? stripFormatting(s) : s);

// Settings kept for the session, like BQ's static fields and config.
const ui = {
  trayLock: loadPrefs().trayLock,
  chapterScroll: 0,
};

export class QuestLinesScreen extends Screen {
  selectedLine: QuestLine | null = null;
  private firstView = true;
  private cvQuest!: CanvasQuestLine;
  private cvFrame!: CanvasHoverTray;
  private cvChapterTray!: CanvasHoverTray;
  private cvDescTray!: CanvasHoverTray;
  private cvLines!: CanvasScrolling;
  private scLines!: PanelVScrollBar;
  private cvDesc!: CanvasScrolling;
  private scDesc!: PanelVScrollBar;
  private txTitle!: PanelTextBox;
  private txCompletion!: PanelTextBox;
  private txGlobal!: PanelTextBox;
  private icoChapter!: PanelGeneric;
  private lineButtons: { btn: PanelButton; line: QuestLine }[] = [];
  private view: { zoom: number; center: [number, number] } | null = null;
  private pendingFocus: string | null = null;
  /** The view to show once laid out, from the last visit. */
  private spotView: Spots['map'] | null = null;

  constructor(parent: Screen | null, lineId?: string, focusQuest?: string) {
    super(parent);
    if (lineId) {
      this.selectedLine = getLine(lineId) ?? null;
      this.firstView = !this.selectedLine;
    }
    if (focusQuest) this.pendingFocus = focusQuest;
  }

  title() {
    return this.selectedLine ? stripFormatting(this.selectedLine.name) : '';
  }

  key(e: KeyboardEvent) {
    // Review mode: B switches between the questbook before and after the pull request.
    if (!this.popup && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'b' && reviewHooks.active()) {
      reviewHooks.toggleBefore();
      return true;
    }
    return super.key(e);
  }

  route() {
    return this.selectedLine ? `#/line/${shortId(this.selectedLine.id)}` : '#/';
  }

  ownScale(W: number, H: number, dpr: number) {
    return W < H ? phoneGui(dpr) : null;
  }

  margin() {
    return isPhone() ? PHONE_MARGIN : super.margin();
  }

  private edge() {
    return isPhone() ? 5 : 8;
  }
  private top() {
    return isPhone() ? 22 : 24;
  }

  /** How tall a button of the side bar is: on phones, as tall as they all fit. */
  private sideHeight() {
    const edits = (canEdit() ? 1 : 0) + (editing.on ? 1 : 0);
    const n = 6 + (reviewHooks.active() ? 1 : 0) + 2 + (canChange() ? 1 : 0) + (version.list.length > 1 ? 1 : 0) + edits;
    return isPhone() ? Math.max(16, Math.min(26, Math.floor((this.height - PHONE_MARGIN * 2 - this.top() - this.edge()) / n))) : 16;
  }

  build() {
    const B = this.sideHeight();
    // The edge around everything, and where the map starts.
    const E = this.edge(), L = E + 32, T = this.top();
    // The questbook may have changed (edit mode): use the line as it is now.
    if (this.selectedLine) this.selectedLine = getLine(this.selectedLine.id) ?? null;
    // Keep the map position across rebuilds (window resizes).
    // Keep the viewer's map position across rebuilds (window resizes). A view nobody has moved
    // is fitted again instead, since it was only fitted to the old size.
    this.view =
      this.cvQuest?.questLine && this.cvQuest.userMoved
        ? { zoom: this.cvQuest.zoom.read(), center: this.cvQuest.center() }
        : this.spotView && this.spotView.line === this.selectedLine?.id ? this.spotView : null;
    this.spotView = null;
    const firstQuestView = this.firstView && !this.selectedLine && this.selectFirstLine();
    const preOpen = (ui.trayLock && !this.narrow()) || firstQuestView;

    const bg = this.root.add(new CanvasTextured(new Transform(Align.FULL_BOX, [0, 0, 0, 0]), tex('panel_main')));

    // Bottom-left: site settings (where the editor's buttons would be) and search.
    bg.add(
      new PanelButton(Transform.at(Align.BOTTOM_LEFT, E, -E - B, 32, B), {
        icon: icon('gear'),
        tooltip: ['Site settings'],
        onClick: () => this.host.show(new SettingsScreen(this)),
      }),
    );
    bg.add(
      new PanelButton(Transform.at(Align.BOTTOM_LEFT, E, -E - B * 2, 32, B), {
        icon: icon('zoom'),
        tooltip: [tr('betterquesting.gui.search')],
        onClick: () => this.host.show(new SearchScreen(this)),
      }),
    );
    // Reviewing a modpack pull request.
    if (canChange()) bg.add(
      new PanelButton(Transform.at(Align.BOTTOM_LEFT, E, -E - B * 3, 32, B), {
        icon: icon('notice'),
        iconColor: reviewHooks.active() ? pulseColor(staticColor(0xff2f7cf6), WHITE, 2, 0) : null,
        tooltip: reviewHooks.active()
          ? [`Reviewing ${reviewHooks.label()}`, '§7The changes, with a checkbox each']
          : ['Review a pull request', '§7See a modpack pull request\'s quest changes'],
        onClick: () => reviewHooks.open(this),
      }),
    );
    // Comparing two versions: what changed in the quests and NEI recipes. The editor's buttons take
    // its place in edit mode, so there it shares a row with the edits.
    const compares = version.list.length > 1, shared = compares && canEdit();
    if (compares) bg.add(
      new PanelButton(shared ? Transform.at(Align.BOTTOM_LEFT, E + 16, -E - B * 5, 16, B) : Transform.at(Align.BOTTOM_LEFT, E, -E - B * (canChange() ? 4 : 3), 32, B), {
        icon: icon('books'),
        iconColor: version.vs && reviewHooks.active() ? pulseColor(staticColor(0xff2f7cf6), WHITE, 2, 0) : null,
        tooltip: version.vs && reviewHooks.active()
          ? [`Comparing ${reviewHooks.label()}`, '§7Every change in the quests and NEI recipes']
          : ['Compare versions', '§7What changed in the quests and NEI recipes', '§7between two versions'],
        onClick: () => {
          compareStart(compareUi, 'questbook');
          this.host.show(new CompareScreen(this));
        },
      }),
    );
    // In edit mode: BetterQuesting's editor buttons (quest lines and the designer), and the
    // site's edits (undo, redo, downloads).
    if (editing.on) {
      if (canEdit()) {
        bg.add(
          new PanelButton(Transform.at(Align.BOTTOM_LEFT, E, -E - B * 4, 16, B), {
            icon: icon('gear'),
            tooltip: [tr('betterquesting.btn.edit')],
            onClick: () => this.host.show(new QuestLinesEditorScreen(this, isUnlisted(this.selectedLine?.id) ? undefined : this.selectedLine?.id)),
          }),
        );
        bg.add(
          new PanelButton(Transform.at(Align.BOTTOM_LEFT, E + 16, -E - B * 4, 16, B), {
            icon: icon('sort'),
            tooltip: isUnlisted(this.selectedLine?.id) ? [tr('betterquesting.btn.designer'), '§7Not for quests in no line: add them to one in the quest line editor'] : [tr('betterquesting.btn.designer')],
            active: !isUnlisted(this.selectedLine?.id),
            onClick: () => this.selectedLine && this.host.show(new DesignerScreen(this, this.selectedLine.id)),
          }),
        );
      }
      bg.add(
        new PanelButton(Transform.at(Align.BOTTOM_LEFT, E, -E - B * 5, shared ? 16 : 32, B), {
          icon: icon('paint'),
          tooltip: ['Edits', '§7Undo, redo and download your changes'],
          onClick: () => this.host.show(new EditsScreen(this)),
        }),
      );
    }

    // Upright, the count sits at the right edge and the title takes the room left, both cut to fit.
    const up = this.upright();
    const row = new Transform([0, 0, 1, 0], [L + 20, T - 12, 10, -T]);
    const left: GuiRect = {
      get parent() { return row.parent; },
      set parent(p) { row.parent = p; },
      x: () => row.x(), y: () => row.y(), h: () => row.h(), depth: () => row.depth(),
      w: () => Math.max(0, row.w() - stringWidth(this.txCompletion.text) - 8),
    };
    this.txTitle = bg.add(new PanelTextBox(up ? left : new Transform([0, 0, 0.5, 0], [L + 20, T - 12, 0, -T]), ''));
    this.txTitle.setColor(col('text_header'));
    this.txCompletion = bg.add(new PanelTextBox(up ? row : new Transform([0, 0, 0.5, 0], [L + 174, T - 12, -154, -T]), ''));
    this.txCompletion.setColor(col('text_header'));
    if (up) {
      this.txTitle.crop = this.txCompletion.crop = true;
      this.txCompletion.setAlignment(2);
    }
    this.icoChapter = bg.add(new PanelGeneric(Transform.at(Align.TOP_LEFT, L, T - 16, 16, 16), null));

    // Upright, an open tray takes the whole width (the map is closed under it).
    const trayOpen = () => (up ? new Transform(Align.FULL_BOX, [L, T, E, E], -1) : new Transform(Align.LEFT_EDGE, [L, T, -L - 150 - 24, E], -1));
    this.cvFrame = bg.add(
      new CanvasHoverTray(
        new Transform(Align.FULL_BOX, [up ? L : L + 150 + 24, T, E, E]),
        new Transform(Align.FULL_BOX, [L, T, E, E]),
        tex('aux_frame_0'),
      ),
    );
    this.cvFrame.setTrayState(!preOpen, 1);

    const descOpen = false;
    const chapterOpen = firstQuestView || (preOpen && !descOpen);

    // Quest line list.
    this.cvChapterTray = bg.add(
      new CanvasHoverTray(
        new Transform(Align.LEFT_EDGE, [L, T, 16 - L, E], -1),
        trayOpen(),
        tex('panel_inner'),
      ),
    );
    this.cvChapterTray.onOpen = () => {
      this.cvDescTray.setTrayState(false, 200);
      this.cvFrame.setTrayState(false, 200);
      this.buildChapterList();
    };
    this.cvLines = this.cvChapterTray.open.add(new CanvasScrolling(new Transform(Align.FULL_BOX, [8, 20, 16, 8])));
    this.txGlobal = this.cvChapterTray.open.add(new PanelTextBox(new Transform([0, 0, 1, 0], [8, 8, 16, -20]), ''));
    this.txGlobal.setColor(col('text_header'));
    this.scLines = this.cvChapterTray.open.add(new PanelVScrollBar(new Transform(Align.RIGHT_EDGE, [-16, 8, 8, 8])));
    this.cvLines.scrollY = this.scLines;
    const lockBtn: PanelButton = this.cvChapterTray.open.add(
      new PanelButton(Transform.at(Align.TOP_RIGHT, -36, 3, 16, 16, -2), {
        textures: [null, null, null],
        onClick: () => {
          ui.trayLock = !ui.trayLock;
          savePrefs({ ...loadPrefs(), trayLock: ui.trayLock });
          updateLock();
        },
      }),
    );
    const updateLock = () => {
      lockBtn.setIcon(icon(ui.trayLock ? 'locked' : 'unlocked'));
      lockBtn.tooltipLines = [tr('betterquesting.btn.lock_tray'), tr(`betterquesting.tooltip.lock_tray.${ui.trayLock}`)];
    };
    updateLock();

    // Quest line description.
    this.cvDescTray = bg.add(
      new CanvasHoverTray(
        new Transform(Align.LEFT_EDGE, [L, T, 16 - L, E], -1),
        trayOpen(),
        tex('panel_inner'),
      ),
    );
    this.cvDesc = this.cvDescTray.open.add(new CanvasScrolling(new Transform(Align.FULL_BOX, [8, 8, 20, 8])));
    this.scDesc = this.cvDescTray.open.add(new PanelVScrollBar(new Transform(Align.RIGHT_EDGE, [-16, 8, 8, 8])));
    this.cvDesc.scrollY = this.scDesc;
    this.cvDescTray.onOpen = () => {
      this.cvChapterTray.setTrayState(false, 200);
      this.cvFrame.setTrayState(false, 200);
      this.cvDesc.reset();
      if (this.selectedLine) {
        // Lay out at the open width: the tray is still animating (cvDesc has 8+20 padding).
        const t = new PanelTextBox(new Rect(0, 0, this.cvDescTray.openWidth - 28, 0), mono(this.selectedLine.desc), true);
        t.setColor(col('text_aux_0'));
        this.cvDesc.add(t);
        this.scDesc.enabled = this.cvDesc.scrollBounds.rh > 0;
      } else this.scDesc.enabled = false;
    };

    // Left side bar.
    let yOff = T;
    const side = (o: ConstructorParameters<typeof PanelButton>[1]) => {
      const b = bg.add(new PanelButton(Transform.at(Align.TOP_LEFT, E, yOff, 32, B, -2), o));
      yOff += B;
      return b;
    };
    const btnTray = side({
      onClick: () => {
        this.cvFrame.setTrayState(this.cvChapterTray.isOpen, 200);
        this.cvChapterTray.setTrayState(!this.cvChapterTray.isOpen, 200);
        btnTray.setIcon(icon('quest'));
      },
      tooltip: [tr('betterquesting.title.quest_lines')],
    });
    btnTray.setIcon(
      icon('quest'),
      !this.selectedLine && !chapterOpen ? pulseColor(staticColor(0xffffffff), GRAY, 2, 0) : WHITE,
    );
    side({
      icon: icon('desc'),
      tooltip: [tr('betterquesting.gui.description')],
      onClick: () => {
        this.cvFrame.setTrayState(this.cvDescTray.isOpen, 200);
        this.cvDescTray.setTrayState(!this.cvDescTray.isOpen, 200);
      },
    });
    side({
      icon: icon('box_fit'),
      tooltip: [tr('betterquesting.btn.zoom_fit')],
      onClick: () => {
        if (!this.cvQuest.questLine) return;
        // A list over the whole map gives way to it.
        if (this.narrow()) {
          this.cvChapterTray.setTrayState(false, 200);
          this.cvDescTray.setTrayState(false, 200);
          this.cvFrame.setTrayState(true, 200);
        }
        this.cvQuest.fitToWindow();
      },
    });
    const toggle = (
      iconKey: string,
      label: string,
      get: () => boolean,
      set: (v: boolean) => void,
      tipKey: (v: boolean) => string,
      grayWhen: boolean,
      after?: () => void,
    ) => {
      const b = side({});
      const update = () => {
        b.setIcon(icon(iconKey), get() === grayWhen ? GRAY : WHITE);
        b.tooltipLines = [tr(label), tr(tipKey(get()))];
      };
      b.onClick = () => {
        set(!get());
        update();
        after?.();
        const p = loadPrefs();
        p.arrows = showDependencyArrows;
        p.implicit = mapSettings.alwaysDrawImplicit;
        p.mono = forceMonochrome;
        savePrefs(p);
      };
      update();
      return b;
    };
    toggle(
      'visibility_normal', 'betterquesting.btn.always_draw_implicit',
      () => mapSettings.alwaysDrawImplicit, (v) => (mapSettings.alwaysDrawImplicit = v),
      (v) => `betterquesting.tooltip.cycle.${v}`, false, () => this.refreshContent(),
    );
    toggle(
      'two_way', 'betterquesting.btn.show_dependency_arrows',
      () => showDependencyArrows, (v) => setShowDependencyArrows(v),
      (v) => `betterquesting.tooltip.cycle.${v}`, false,
    );
    if (reviewHooks.active()) {
      const b = side({
        icon: icon('refresh'),
        tooltip: [
          `Showing: the questbook ${reviewHooks.sideLong(reviewHooks.showingBefore())}`,
          isPhone() ? '§7Tap to switch' : '§7Click or press B to switch',
        ],
        onClick: () => reviewHooks.toggleBefore(),
      });
      b.iconColor = reviewHooks.showingBefore() ? staticColor(0xffff5555) : staticColor(0xff55ff55);
    }
    toggle(
      'paint', 'betterquesting.btn.force_monochrome',
      () => forceMonochrome, (v) => setForceMonochrome(v),
      (v) => `betterquesting.tooltip.cycle.${!v}`, true, () => this.host.refresh(),
    );

    // The quest map.
    this.cvQuest = new CanvasQuestLine(new Transform(Align.FULL_BOX, [0, 0, 0, 0]));
    this.cvQuest.onOpen = (q) => (isPhone() && !reviewHooks.active() && !editing.on ? this.openSheet(q) : this.openQuest(q));
    this.cvQuest.onContextMenu = (q, mx, my) => this.questMenu(q, mx, my);
    this.cvFrame.add(this.cvQuest);

    if (this.selectedLine) {
      this.cvQuest.setQuestLine(this.selectedLine);
      if (this.view) {
        this.cvQuest.setZoom(this.view.zoom);
        this.cvQuest.centerAt(...this.view.center);
        this.cvQuest.refreshScrollBounds();
        this.cvQuest.updatePanelScroll();
        this.cvQuest.userMoved = true;
      }
      this.refreshCompletion();
      this.txTitle.setText(mono(this.selectedLine.name));
      this.icoChapter.texture = this.selectedLine.icon ? itemTexture(this.selectedLine.icon) : null;
    }

    this.cvChapterTray.setTrayState(chapterOpen, 1);
    this.cvDescTray.setTrayState(descOpen, 1);
    this.computeGlobalCompletion();
    if (this.cvChapterTray.isOpen) this.buildChapterList();
    this.cvLines.setScrollY(ui.chapterScroll);
    this.cvLines.updatePanelScroll();

    // Reviewing or comparing: which questbook the map shows, over its top-right corner.
    if (reviewHooks.active()) addSideSwitch(bg, Align.TOP_RIGHT, -14, 30);

    if (this.pendingFocus) {
      const id = this.pendingFocus;
      this.pendingFocus = null;
      this.focusQuest(id);
    }
    this.firstView = false;
  }

  /**
   * A screen taller than wide (a phone held upright): too narrow for the quest line list beside
   * the map, so the list closes once a line is picked even when the tray is locked open.
   */
  private upright() {
    return this.width < this.height;
  }

  /** Too narrow to keep the list open: upright, or a phone either way. */
  private narrow() {
    return this.upright() || isPhone();
  }

  private selectFirstLine() {
    const first = book.lines[0];
    if (!first) return false;
    this.selectedLine = first;
    return true;
  }

  private visibleLines() {
    // The site shows every quest line, as an editor would see them, then the quests in none.
    return shownLines();
  }

  private buildChapterList() {
    this.cvLines.reset();
    this.lineButtons = [];
    // Lay out at the open width: when the tray was just opened it is still animating from closed
    // (cvLines has 8+16 padding).
    const listW = this.cvChapterTray.openWidth - 24;
    const panels: Panel[] = [];
    const h = isPhone() ? 26 : 16;
    let row = 0;
    for (const l of this.visibleLines()) {
      if (l.icon) panels.push(new PanelGeneric(new Rect(0, row * h + (h - 16) / 2, 16, 16, 0), itemTexture(l.icon)));
      const btn = new PanelButton(new Rect(16, row * h, listW - 16, h, 0), {
        text: mono(l.name),
        align: 0,
        active: l !== this.selectedLine,
        onClick: () => this.openQuestLine(l),
      });
      panels.push(btn);
      this.lineButtons.push({ btn, line: l });
      const changes = reviewHooks.active() ? reviewHooks.lineCount(l.id) : 0;
      if (changes) {
        const t = new PanelTextBox(new Rect(16, row * h + h / 2 - 4, listW - 20, 12, -1), `§b${changes}`);
        t.setAlignment(2);
        t.shadow = true;
        panels.push(t);
        btn.tooltipLines = [mono(l.name), `§b${changes} change${changes === 1 ? '' : 's'} in ${reviewHooks.label()}`];
      }
      row++;
    }
    this.cvLines.addAll(panels);
    this.cvLines.refreshScrollBounds();
    const viewH = this.cvLines.transform.h();
    const contentH = row * h;
    const scrollable = contentH > viewH;
    this.scLines.enabled = scrollable;
    if (scrollable) this.scLines.handleSize = Math.max(16, Math.floor((viewH * viewH) / contentH));
  }

  private countable(q: Quest) {
    const vis = prop<string>(q, 'visibility');
    return vis !== 'HIDDEN' && vis !== 'SECRET' && !!prop<number>(q, 'countAsQuest');
  }

  private refreshCompletion() {
    if (!this.selectedLine) return;
    let total = 0;
    for (const [id] of this.selectedLine.quests) {
      const q = getQuest(id);
      if (q && this.countable(q)) total++;
    }
    const review = reviewHooks.active() ? reviewHooks.lineCount(this.selectedLine.id) : 0;
    this.txCompletion.setText(
      reviewHooks.active()
        ? `§9${reviewHooks.label()}§r: ${review} change${review === 1 ? '' : 's'} here`
        // Nothing is completed here: upright on a phone the title has its room.
        : isPhone() && this.upright() ? '' : tr('betterquesting.title.completion', 0, total, '0.00'),
    );
  }

  private computeGlobalCompletion() {
    const seen = new Set<string>();
    let total = 0;
    for (const l of book.lines) {
      for (const [id] of l.quests) {
        if (seen.has(id)) continue;
        seen.add(id);
        const q = getQuest(id);
        if (q && this.countable(q)) total++;
      }
    }
    this.txGlobal.setText(tr('betterquesting.title.completion_total', 0, total, '0.00'));
  }

  lineById(id: string) {
    return getLine(id) ?? null;
  }

  openQuestLine(l: QuestLine) {
    this.selectedLine = l;
    for (const e of this.lineButtons) e.btn.active = e.line !== l;
    this.cvQuest.setQuestLine(l);
    this.icoChapter.texture = l.icon ? itemTexture(l.icon) : null;
    this.txTitle.setText(mono(l.name));
    this.refreshCompletion();
    if (!ui.trayLock || this.narrow()) {
      this.cvFrame.setTrayState(true, 200);
      this.cvChapterTray.setTrayState(false, 200);
      this.cvQuest.fitToWindow();
    }
    ui.chapterScroll = this.cvLines.getScrollY();
    this.host.notify(this);
  }

  private refreshContent() {
    const zoom = this.cvQuest.zoom.read();
    const sx = this.cvQuest.getScrollX(), sy = this.cvQuest.getScrollY();
    const moved = this.cvQuest.userMoved;
    this.cvQuest.setQuestLine(this.selectedLine);
    this.cvQuest.setZoom(zoom);
    this.cvQuest.setScrollX(sx);
    this.cvQuest.setScrollY(sy);
    this.cvQuest.refreshScrollBounds();
    this.cvQuest.updatePanelScroll();
    this.cvQuest.userMoved = moved;
  }

  /** Right-click menu on a quest (GuiQuestLines' context menu, minus the in-game actions). */
  private questMenu(q: Quest, mx: number, my: number) {
    const close = () => this.closePopup();
    const link = () => `${location.origin}${pathFor(`#/quest/${shortId(q.id)}`)}${versionQuery()}`;
    const deps = q.pre.map(([id]) => getQuest(id)).filter((x): x is Quest => !!x);
    const dependants = dependantsOf(q.id).map((id) => getQuest(id)).filter((x): x is Quest => !!x);
    const labels = [
      'Copy link',
      tr('betterquesting.btn.copy_quest'),
      tr('betterquesting.btn.view_dependencies') + ' >',
      tr('betterquesting.btn.view_dependants') + ' >',
    ];
    const width = Math.max(...labels.map((l) => stringWidth(l))) + 20;
    const sub = (title: string, list: Quest[]) => {
      const w = Math.max(width, ...list.map((x) => stringWidth(x.name) + 12));
      const m = new PopContextMenu(new Rect(mx, my, w, Math.min((list.length + 1) * 16, 160)), true, close);
      m.addButton('<', null, () => this.openPopup(main()));
      for (const x of list) m.addButton(mono(x.name), null, () => {
        close();
        this.focusQuest(x.id);
      });
      if (!list.length) m.addButton(title, null, null);
      return m;
    };
    const main = () => {
      const m = new PopContextMenu(new Rect(mx, my, width, labels.length * 16), true, close);
      m.addButton(labels[0], null, () => {
        void navigator.clipboard?.writeText(link());
        close();
      });
      m.addButton(labels[1], null, () => {
        void navigator.clipboard?.writeText(q.id);
        close();
      });
      m.addButton(labels[2], null, deps.length ? () => this.openPopup(sub(labels[2], deps)) : null);
      m.addButton(labels[3], null, dependants.length ? () => this.openPopup(sub(labels[3], dependants)) : null);
      return m;
    };
    this.openPopup(main());
  }

  spot(): Spots {
    const l = this.cvQuest?.questLine;
    return l && this.cvQuest.userMoved ? { map: { line: l.id, zoom: this.cvQuest.zoom.read(), center: this.cvQuest.center() } } : {};
  }
  toSpot({ map }: Spots) {
    if (!map) return;
    if (!this.selectedLine) {
      this.selectedLine = getLine(map.line) ?? null;
      this.firstView = !this.selectedLine;
    }
    this.spotView = map;
    if (this.host.screen === this) this.host.refresh();
  }

  /** The quest in a panel over the map, and the map moved so that the quest shows beside it. */
  private openSheet(q: Quest) {
    this.closePopup();
    const map = this.cvQuest, b = map.buttonFor(q.id);
    this.openPopup(new QuestSheet(q, {
      open: (x) => this.openQuest(x),
      close: () => this.closePopup(),
      beside: (mx, my) => {
        const next = contains(map.transform, mx, my) ? map.buttonAt(mx, my)?.q : null;
        if (next) this.openSheet(next);
        else this.closePopup();
      },
      drag: (mx, my, pinch) => this.root.touchDrag(mx, my, pinch),
    }));
    touchInput.changed();
    if (!b) return;
    b.highlight = highlightColor();
    const s = sheetRect(this.width, this.height), r = map.transform, z = map.zoom.read();
    const x = (b.rect.rx + b.rect.rw / 2 - map.getScrollX()) * z, y = (b.rect.ry + b.rect.rh / 2 - map.getScrollY()) * z;
    // What the panel leaves of the map.
    const w = (this.upright() ? r.w() : s.x - r.x()), h = (this.upright() ? s.y - r.y() : r.h());
    const edge = Math.min(20, w / 2, h / 2);
    const dx = Math.min(0, x - edge) + Math.max(0, x - (w - edge)), dy = Math.min(0, y - edge) + Math.max(0, y - (h - edge));
    if (!dx && !dy) return;
    map.setScrollX(map.getScrollX() + dx / z);
    map.setScrollY(map.getScrollY() + dy / z);
    map.userMoved = true;
  }

  closePopup() {
    if (this.popup instanceof QuestSheet) {
      const b = this.cvQuest.buttonFor(this.popup.q.id);
      if (b) b.highlight = null;
    }
    super.closePopup();
    touchInput.changed();
  }

  private openQuest(q: Quest) {
    ui.chapterScroll = this.cvLines.getScrollY();
    this.host.show(new QuestScreen(this, q.id));
  }

  /** Open the line containing a quest and highlight it (GuiQuestLines.navigateToQuest). */
  focusQuest(id: string, lineId?: string) {
    const has = (x: QuestLine | null | undefined) => !!x && x.quests.some((p) => p[0] === id);
    const preferred = lineId ? getLine(lineId) : undefined;
    const l =
      (has(preferred) ? preferred : null) ??
      (has(this.selectedLine) ? this.selectedLine : null) ??
      shownLines().find((x) => has(x));
    if (!l) return;
    if (l !== this.selectedLine || !this.cvQuest.questLine) this.openQuestLine(l);
    else {
      this.cvFrame.setTrayState(true, 200);
      this.cvChapterTray.setTrayState(false, 200);
    }
    const b = this.cvQuest.buttonFor(id);
    if (b) {
      b.highlight = highlightColor();
      this.cvQuest.setZoom(2);
      this.cvQuest.centerOn(b);
      this.cvQuest.userMoved = true;
    }
  }

  resumed() {
    this.host.notify(this);
  }
}

