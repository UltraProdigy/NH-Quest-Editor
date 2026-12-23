// What the map and the open book share: things to press and the box over an entry.

import { BasePanel, Rect, contains, type Gfx, type TipLine, type Tooltip } from '../gui/core.ts';
import { drawHoveringText } from '../gui/screen.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { splitString } from '../gui/text.ts';
import { entityName } from '../screens/taskPanels.ts';
import { itemsReady, neiName } from '../itemKeys.ts';
import { isPhone } from '../phoneMenu.ts';
import { drawAspect } from './art.ts';
import type { Aspect, Book, Entry } from './model.ts';
import { describe } from './tip.ts';

const TIP_W = 200;

export function trim(s: string, w: number) {
  if (stringWidth(s) <= w) return s;
  while (s && stringWidth(s + '...') > w) s = s.slice(0, -1);
  return s + '...';
}

/** Two aspects side by side. */
export const aspectLine = (book: Book, list: [Aspect, number][], cell: number): TipLine => ({
  width: cell * list.length, height: 10,
  draw(gfx, x, y) {
    list.forEach(([a, n], i) => {
      drawAspect(gfx, book, a, x + i * cell, y, 8);
      drawString(gfx, `${a.name} §7${n}`, x + i * cell + 11, y, 0xffffffff, true);
    });
  },
});
export const aspectCell = (list: [Aspect, number][]) => Math.max(...list.map(([a, n]) => stringWidth(`${a.name} ${n}`))) + 18;

const names = {
  item: (key: string) => (itemsReady ? neiName(key) : undefined) ?? key.replace(/@.*$/, ''),
  mob: entityName,
};

export function tipOf(book: Book, e: Entry, here: number): (string | TipLine)[] {
  return describe(book, e, here, names).flatMap((p): (string | TipLine)[] => {
    if (typeof p === 'string') return splitString(p, TIP_W, true);
    const cell = aspectCell(p.aspects);
    const rows: TipLine[] = [];
    for (let i = 0; i < p.aspects.length; i += 2) rows.push(aspectLine(book, p.aspects.slice(i, i + 2), cell));
    return rows;
  });
}

/** Text for reading is larger on phones. */
export const tipScale = () => (isPhone() ? 1.4 : 1);
export function drawTip(gfx: Gfx, lines: (string | TipLine)[], mx: number, my: number, w: number, h: number) {
  const k = tipScale();
  gfx.push();
  gfx.scale(k);
  drawHoveringText(gfx, lines, mx / k, my / k, w / k, h / k);
  gfx.pop();
}

export class Paint extends BasePanel {
  private paint: (gfx: Gfx, mx: number, my: number) => void;
  constructor(r: Rect, paint: (gfx: Gfx, mx: number, my: number) => void) {
    super(r);
    this.paint = paint;
  }
  draw(gfx: Gfx, mx: number, my: number) {
    this.paint(gfx, mx, my);
  }
}

/** Something to press. */
export class Press extends Paint {
  private press: () => void;
  private tip: string | null;
  constructor(r: Rect, paint: (gfx: Gfx, mx: number, my: number) => void, press: () => void, tip: string | null = null) {
    super(r, paint);
    this.press = press;
    this.tip = tip;
  }
  mouseDown(mx: number, my: number, b: number) {
    if (b !== 0 || !contains(this.transform, mx, my)) return false;
    this.press();
    return true;
  }
  scroll(mx: number, my: number) {
    return contains(this.transform, mx, my);
  }
  touchDrag(mx: number, my: number) {
    return contains(this.transform, mx, my) ? null : undefined;
  }
  tooltip(mx: number, my: number): Tooltip {
    return this.tip && contains(this.transform, mx, my) ? [this.tip] : null;
  }
}
