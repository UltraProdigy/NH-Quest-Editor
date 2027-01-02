// Quest search (betterquesting.client.gui2.GuiQuestSearch + CanvasQuestSearch).

import { Screen } from '../gui/screen.ts';
import { CanvasEmpty, Rect, Transform, Align, type Panel } from '../gui/core.ts';
import { tex, col } from '../gui/theme.ts';
import { PanelButton, PanelTextBox, PanelGeneric, CanvasTextured, CanvasScrolling, PanelVScrollBar, itemTexture } from '../gui/widgets.ts';
import { PanelTextField } from '../gui/textfield.ts';
import { tr } from '../gui/lang.ts';
import { stringWidth, stripFormatting } from '../gui/font.ts';
import { splitString } from '../gui/text.ts';
import { itemName } from '../gui/items.ts';
import { quest as getQuest, line as getLine, shownLines } from '../store.ts';
import type { ItemRef } from '../lib/model.ts';
import { PanelButtonQuest } from './questCanvas.ts';
import { QuestScreen } from './quest.ts';
import { isPhone, phoneGui, PHONE_MARGIN } from '../phoneMenu.ts';

let prevSearch = '';

interface Entry {
  questId: string;
  lineId: string;
  haystack: string;
  taskTexts: string[];
}

let entries: Entry[] | null = null;

function collect(): Entry[] {
  if (entries) return entries;
  entries = [];
  for (const l of shownLines()) {
    for (const [id] of l.quests) {
      const q = getQuest(id);
      if (!q) continue;
      const taskTexts: string[] = [];
      for (const t of q.tasks) {
        for (const key of ['requiredItems', 'requiredFluids']) {
          const v = t[key];
          if (Array.isArray(v)) for (const it of v as ItemRef[]) if (it && 'id' in it) taskTexts.push(stripFormatting(itemName(it)));
        }
      }
      entries.push({
        questId: id,
        lineId: l.id,
        haystack: [id.toLowerCase(), q.name.toLowerCase(), stripFormatting(q.name).toLowerCase(), q.desc.toLowerCase()].join('\n'),
        taskTexts,
      });
    }
  }
  return entries;
}

/** The width to wrap a name at so that it fits `w`: the game's wrapping leaves out what bold adds. */
function wrapAt(name: string, w: number) {
  let at = w;
  while (at > w / 2 && splitString(name, at).some((l) => stringWidth(l.trimEnd()) > w)) at -= 4;
  return at;
}

export class SearchScreen extends Screen {
  private results!: CanvasScrolling;
  private timer = 0;

  title() {
    return tr('betterquesting.gui.search');
  }
  route() {
    return prevSearch ? `#/search/${encodeURIComponent(prevSearch)}` : '#/search';
  }

  constructor(parent: Screen | null, query?: string) {
    super(parent);
    if (query !== undefined) prevSearch = query;
  }

  ownScale(W: number, H: number, dpr: number) {
    return W < H ? phoneGui(dpr) : null;
  }
  margin() {
    return isPhone() ? PHONE_MARGIN : super.margin();
  }
  /** The results stay above the keyboard. */
  fitsKeyboard() {
    return isPhone();
  }

  build() {
    const phone = isPhone(), fh = phone ? 26 : 16, bh = phone ? 24 : 16, bw = phone ? 160 : 200;
    // Above a keyboard on a phone's side there is room for the results only; the touch bar goes back.
    const short = phone && this.height < 170, head = short ? 0 : 16, top = head + fh, foot = short ? 0 : bh + 8;
    const bg = this.root.add(new CanvasTextured(new Transform(Align.FULL_BOX, [0, 0, 0, 0]), tex('panel_main')));
    const inner = bg.add(new CanvasEmpty(new Transform(Align.FULL_BOX, [8, 8, 8, 8])));
    if (!short) inner.add(new PanelButton(Transform.at(Align.BOTTOM_CENTER, -bw / 2, -bh, bw, bh), { text: tr('gui.back'), onClick: () => this.host.back() }));
    if (!short) inner.add(new PanelTextBox(new Transform(Align.TOP_EDGE, [0, 0, 0, -16]), tr('betterquesting.gui.search')).setAlignment(1).setColor(col('text_main')));

    const field = inner.add(new PanelTextField(new Transform(Align.TOP_EDGE, [0, head, phone ? 0 : 8, -top]), prevSearch));
    if (phone) field.forTouch(1);
    field.watermark = 'Search...';
    field.lockFocus = true;
    this.results = inner.add(new CanvasScrolling(new Transform(Align.FULL_BOX, [0, top, 8, foot])));
    const bar = inner.add(new PanelVScrollBar(new Transform(Align.RIGHT_EDGE, [-8, top, 0, foot])));
    this.results.scrollY = bar;
    field.onChange = (s) => {
      prevSearch = s;
      clearTimeout(this.timer);
      this.timer = window.setTimeout(() => {
        this.search(s);
        this.host.notify(this);
      }, 120);
    };
    this.search(prevSearch);
    queueMicrotask(() => field.focus());
  }

  private search(query: string) {
    const q = query.toLowerCase();
    const width = this.results.transform.w();
    const panels: Panel[] = [];
    const seen = new Set<string>();
    const phone = isPhone();
    let y = 0;
    for (const e of collect()) {
      const match = !q || e.haystack.includes(q) || e.taskTexts.some((t) => t.toLowerCase().includes(q));
      if (!match) continue;
      const key = `${e.questId}|${e.lineId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const quest = getQuest(e.questId)!;
      const line = getLine(e.lineId)!;
      // On phones a long name goes on as many lines as it needs.
      const name = phone ? new PanelTextBox(new Rect(36, y + 20, wrapAt(quest.name, width - 40), 0), quest.name, true) : new PanelTextBox(new Rect(36, y + 20, width - 36, 16), quest.name);
      const h = phone ? Math.max(32, 23 + name.transform.h()) : 32;
      panels.push(new PanelButton(new Rect(0, y, width, h), { onClick: () => this.host.navigateToQuestOnMap(this, e.questId, e.lineId) }));
      panels.push(new PanelButtonQuest(new Rect(2, y + Math.trunc(h / 2) - 14, 28, 28), quest, () => this.host.show(new QuestScreen(this, e.questId))));
      if (line.icon) panels.push(new PanelGeneric(new Rect(36, y + 2, 14, 14), itemTexture(line.icon)));
      const title = new PanelTextBox(new Rect(56, y + 6, width - 56, 16), line.name);
      title.crop = phone;
      panels.push(title, name);
      y += h;
    }
    this.results.reset();
    this.results.addAll(panels);
    this.results.setScrollY(this.results.scrollBounds.ry);
  }
}
