// What the books' screens are put together from: things drawn, things to press and the box at the mouse.

import { BasePanel, Rect, contains, type CanvasEmpty, type Gfx, type TipLine, type Tooltip } from '../gui/core.ts';
import { drawHoveringText } from '../gui/screen.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { PanelButton } from '../gui/widgets.ts';
import { isPhone } from '../phoneMenu.ts';
import { DARK, type Ink } from './ink.ts';
import type { Run } from './words.ts';

export function trim(s: string, w: number) {
  if (stringWidth(s) <= w) return s;
  while (s && stringWidth(s + '...') > w) s = s.slice(0, -1);
  return s + '...';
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

/** A credit's lines (words.ts creditLines) in the middle of a width, from `y` down. */
export function addCredit(root: CanvasEmpty, left: number, top: number, width: number, lines: Run[][], color: number, link = 0xff8fc7ff) {
  lines.forEach((line, i) => {
    let x = left + Math.floor((width - line.reduce((n, r) => n + stringWidth(r.text), 0)) / 2);
    const y = top + i * 10;
    for (const { text, link: to } of line) {
      const at = x, w = stringWidth(text);
      x += w;
      if (!to) root.add(new Paint(new Rect(at, y, w, 10), (gfx) => drawString(gfx, text, at, y, color)));
      else {
        const r = new Rect(at, y - 1, w, 11);
        root.add(new Press(r, (gfx, mx, my) => {
          drawString(gfx, text, at, y, link);
          if (contains(r, mx, my)) gfx.fill(at, y + 8, w, 1, link);
        }, () => void window.open(to, '_blank', 'noopener'), to));
      }
    }
  });
}

/** What a book says in its frame while it has nothing to show, with a button when it can be asked for again. */
export function addMessage(root: CanvasEmpty, box: Rect, text: string, again?: () => void, ink?: Ink) {
  const y = box.ry + Math.floor(box.rh / 2) - 14;
  root.add(new Paint(box, (gfx) => drawString(gfx, text, box.rx + Math.floor((box.rw - stringWidth(text)) / 2), y, (ink ?? DARK).text, !ink)));
  if (again) root.add(new PanelButton(new Rect(box.rx + Math.floor(box.rw / 2) - 40, y + 14, 80, 16), { text: 'Try again', onClick: again }));
}
