// On phones, a quest tapped on the map shows in a panel over it: from the bottom upright, at the right
// on its side. The map beside it still moves, and another quest tapped there takes its place.

import { CanvasEmpty, Rect, SwipePager, Transform, Align, contains, type GuiRect, type Panel, type TouchView } from '../gui/core.ts';
import { col, tex } from '../gui/theme.ts';
import { CanvasScrolling, CanvasTextured, PanelButton, PanelTextBox, PanelVScrollBar } from '../gui/widgets.ts';
import { forceMonochrome } from '../gui/text.ts';
import { stripFormatting } from '../gui/font.ts';
import { drawCross } from '../gui/textfield.ts';
import type { Quest } from '../lib/model.ts';
import { rewardPanel, taskPanel, typeName } from './taskPanels.ts';
import { IMG } from './quest.ts';

const mono = (s: string) => (forceMonochrome ? stripFormatting(s) : s);

/** The part of a W x H screen the panel takes. */
export const sheetRect = (W: number, H: number) =>
  W < H ? { x: 0, y: H - Math.floor(H * 0.55), w: W, h: Math.floor(H * 0.55) } : { x: W - Math.floor(W * 0.5), y: 0, w: Math.floor(W * 0.5), h: H };

export interface SheetUse {
  open: (q: Quest) => void;
  close: () => void;
  /** A tap beside the panel. */
  beside: (mx: number, my: number) => void;
  /** The view a finger beside the panel moves. */
  drag: (mx: number, my: number, pinch: boolean) => TouchView | null | undefined;
}

export class QuestSheet extends CanvasTextured {
  /** Open while the map is laid out again. */
  readonly stays = true;
  private list: CanvasScrolling | null = null;
  private top = 0;
  private pager = new SwipePager((d) => d < 0 && this.use.close());

  constructor(public q: Quest, private use: SheetUse) {
    const at = (): ReturnType<typeof sheetRect> => {
      const p = rect.parent;
      return sheetRect(p?.w() ?? 0, p?.h() ?? 0);
    };
    const rect: GuiRect = { parent: null, x: () => at().x, y: () => at().y, w: () => at().w, h: () => at().h, depth: () => 0 };
    super(rect, tex('panel_main'));
  }

  init() {
    this.top = this.list?.getScrollY() ?? 0;
    this.children = [];
    const q = this.q, W = this.transform.w();
    const name = this.add(new PanelTextBox(new Rect(12, 14, W - 50, 10), mono(q.name)));
    name.crop = true;
    name.setColor(col('text_header'));
    const close = this.add(new PanelButton(new Rect(W - 34, 6, 26, 24), { onClick: () => this.use.close() }));
    const draw = close.draw.bind(close);
    close.draw = (gfx, mx, my) => {
      draw(gfx, mx, my);
      const r = close.transform;
      drawCross(gfx, r.x() + r.w() / 2, r.y() + r.h() / 2, 0xffffffff);
    };
    this.add(new PanelButton(new Transform(Align.BOTTOM_EDGE, [12, -32, 12, 8]), { text: 'Open quest', onClick: () => this.use.open(q) }));
    const list = (this.list = this.add(new CanvasScrolling(new Transform(Align.FULL_BOX, [12, 34, 20, 36]))));
    const bar = this.add(new PanelVScrollBar(new Transform(Align.RIGHT_EDGE, [-16, 34, 8, 36])));
    list.scrollY = bar;
    list.addAll(this.contents(q, list.transform.w(), list.transform.h()));
    bar.enabled = list.scrollBounds.rh > 0;
    list.setScrollY(this.top);
  }

  private contents(q: Quest, w: number, h: number): Panel[] {
    const out: Panel[] = [];
    let y = 0;
    const title = (s: string) => {
      out.push(new PanelTextBox(new Rect(0, y, w, 12), s).setColor(col('text_header')).setAlignment(1));
      y += 12;
    };
    const framed = (gui: Panel | null, frame: boolean) => {
      if (!gui) return;
      gui.init();
      const r = new Rect(0, y, w, gui.transform.h() - gui.transform.y() + (frame ? 20 : 0), 1);
      const wrap = frame ? new CanvasTextured(r, tex('panel_main')) : new CanvasEmpty(r);
      wrap.add(gui);
      out.push(wrap);
      y += wrap.transform.h() + 6;
    };
    const desc = mono(q.desc.replace(IMG, '')).trim();
    if (desc) {
      const t = new PanelTextBox(new Rect(0, 0, w, 0), desc, true, true);
      t.setColor(col('text_main'));
      t.init();
      out.push(t);
      y += t.transform.h() + 8;
    }
    q.tasks.forEach((t, i) => {
      title(`${i + 1}. ${typeName(t.type, 'task')}`);
      framed(taskPanel(t, Transform.at(Align.FULL_BOX, 10, 10, w + 15, h, 0)), true);
    });
    for (const r of q.rewards) {
      title(typeName(r.type, 'reward'));
      framed(rewardPanel(r, Transform.at(Align.FULL_BOX, 0, 0, w, h, 111), this.use.open), false);
    }
    return out;
  }

  mouseDown(mx: number, my: number, b: number) {
    if (contains(this.transform, mx, my)) return super.mouseDown(mx, my, b) || true;
    this.use.beside(mx, my);
    return true;
  }

  touchDrag(mx: number, my: number, pinch = false): TouchView | null | undefined {
    if (!contains(this.transform, mx, my)) return this.use.drag(mx, my, pinch) ?? null;
    // Pulled down by its top, it closes.
    if (!pinch && my < this.transform.y() + 34) return this.pager;
    return super.touchDrag(mx, my, pinch) ?? null;
  }
}
