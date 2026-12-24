// The books' credits: a small mark in the window's corner, or a row of the phone's menu, opens a box with them.

import { Align, BasePanel, CanvasEmpty, contains, Rect, Transform, type Gfx, type Tooltip } from '../gui/core.ts';
import type { Screen } from '../gui/screen.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { CanvasScrolling } from '../gui/widgets.ts';
import { isPhone, type MenuRow } from '../phoneMenu.ts';
import { scrollBar } from './leaf.ts';
import { Paint, Press, tipScale } from './parts.ts';
import { creditLines, type Credit } from './words.ts';

const NAME = 'Credits';
/** Units; the mark keeps to the margin that the books leave at the window's right. */
const MARK = 8, WIDTH = 300, PAD = 8, HEAD = 20;
const TITLE = 0xffffffff, TEXT = 0xffb4b4bc, LINK = 0xff8fc7ff;
const RING = ['.#####.', '#..#..#', '#.....#', '#..#..#', '#..#..#', '#..#..#', '.#####.'];

function drawMark(gfx: Gfx, x: number, y: number, color: number) {
  RING.forEach((row, j) => [...row].forEach((c, i) => c === '#' && gfx.fill(x + i, y + j, 1, 1, color)));
}

interface Word {
  x: number;
  y: number;
  w: number;
  text: string;
  color: number;
  link?: string;
}

class Words extends BasePanel {
  private words: Word[] = [];
  private view: CanvasScrolling;
  private pressed: { word: Word; x: number; y: number; top: number } | null = null;
  constructor(width: number, credits: Credit[], view: CanvasScrolling) {
    super(new Rect(0, 0, width, 0));
    this.view = view;
    let y = 0;
    const add = (line: { text: string; link?: string }[], color: number) => {
      let x = 0;
      for (const { text, link } of line) {
        const w = stringWidth(text);
        this.words.push({ x, y, w, text, color: link ? LINK : color, link });
        x += w;
      }
      y += 10;
    };
    for (const { title, lines } of credits) {
      add([{ text: title }], TITLE);
      y += 2;
      for (const l of lines) {
        for (const row of creditLines(l, width, stringWidth)) add(row, TEXT);
        y += 3;
      }
      y += 7;
    }
    (this.transform as Rect).rh = Math.max(0, y - 10);
  }
  private at(mx: number, my: number): Word | null {
    return this.words.find((w) => w.link && mx >= w.x && mx < w.x + w.w && my >= w.y - 1 && my < w.y + 10) ?? null;
  }
  draw(gfx: Gfx, mx: number, my: number) {
    const over = this.at(mx, my), { ry, rh } = this.view.window;
    for (const w of this.words) {
      if (w.y + 10 < ry || w.y > ry + rh) continue;
      drawString(gfx, w.text, w.x, w.y, w.color);
      if (w === over) gfx.fill(w.x, w.y + 8, w.w, 1, w.color);
    }
  }
  mouseDown(mx: number, my: number, b: number) {
    const word = b === 0 ? this.at(mx, my) : null;
    this.pressed = word && { word, x: mx, y: my, top: this.view.window.ry };
    // The press can also drag the text.
    return false;
  }
  mouseUp(mx: number, my: number, b: number) {
    const p = this.pressed;
    this.pressed = null;
    if (!p || b !== 0 || Math.abs(this.view.window.ry - p.top) > 3 || Math.hypot(mx - p.x, my - p.y) > 4) return false;
    window.open(p.word.link, '_blank', 'noopener');
    return true;
  }
  tooltip(mx: number, my: number): Tooltip {
    const word = this.at(mx, my);
    return word && [word.link!];
  }
}

class View extends CanvasScrolling {
  draw(gfx: Gfx, mx: number, my: number) {
    super.draw(gfx, mx, my);
    scrollBar(gfx, this);
  }
}

/** The box: a cross, Escape and a click beside it close it. */
export class CreditsBox extends CanvasEmpty {
  /** It outlasts what loads under it (Screen.layout). */
  stays = true;
  private credits: Credit[];
  private close: () => void;
  private box: CanvasEmpty | null = null;
  private view: View | null = null;
  constructor(credits: Credit[], close: () => void) {
    super(new Transform(Align.FULL_BOX, [0, 0, 0, 0]));
    this.credits = credits;
    this.close = close;
  }

  init() {
    const W = this.transform.w(), H = this.transform.h(), k = tipScale(), phone = isPhone(), top = this.view?.getScrollY() ?? 0;
    this.children = [];
    const w = Math.min(Math.round(WIDTH * k), W - 16), head = phone ? 28 : HEAD, inner = w - PAD * 2;
    const view = new View(new Rect(PAD, head, inner + 6, 0));
    const words = new Words(Math.floor((inner - 2) / k), this.credits, view);
    const h = Math.min(H - 16, Math.ceil(words.transform.h() * k) + head + PAD);
    (view.transform as Rect).rh = h - head - PAD;
    this.add(new Paint(new Rect(0, 0, W, H), (gfx) => gfx.fill(0, 0, W, H, 0x90000000)));
    const x = Math.floor((W - w) / 2), y = Math.floor((H - h) / 2);
    const box = (this.box = this.add(new CanvasEmpty(new Rect(x, y, w, h))));
    box.add(new Paint(new Rect(0, 0, w, h), (gfx) => {
      gfx.fill(x, y, w, h, 0xff5a5a5a);
      gfx.fill(x + 1, y + 1, w - 2, h - 2, 0xff17171b);
      drawString(gfx, NAME, x + PAD, y + Math.floor((head - 8) / 2), TITLE);
    }));
    const cross = new Rect(w - head, 0, head, head), cx = x + w - Math.floor(head / 2) - 4, cy = y + Math.floor(head / 2) - 4;
    box.add(new Press(cross, (gfx, mx, my) => {
      const color = contains(cross, mx, my) ? TITLE : TEXT;
      for (let i = 0; i < 7; i++) {
        gfx.fill(cx + i, cy + i, 1, 1, color);
        gfx.fill(cx + 6 - i, cy + i, 1, 1, color);
      }
    }, () => this.close(), 'Close'));
    box.add(view);
    view.scrollSpeed = 24;
    view.setZoom(k);
    view.add(words);
    view.refreshScrollBounds();
    view.setScrollY(top);
    this.view = view;
  }

  mouseDown(mx: number, my: number, b: number) {
    if (this.box && !contains(this.box.transform, mx, my)) this.close();
    else super.mouseDown(mx, my, b);
    return true;
  }
  touchDrag(mx: number, my: number, pinch = false) {
    return pinch ? null : super.touchDrag(mx, my);
  }
}

function open(screen: Screen, credits: () => Credit[]) {
  // A search field lets go of the keyboard, for Escape to reach the box.
  (document.activeElement as HTMLElement | null)?.blur?.();
  screen.openPopup(new CreditsBox(credits(), () => screen.closePopup()));
}

/** The mark, the last thing a book's screen is built of; phones have it in their menu instead. */
export function addMark(screen: Screen, credits: () => Credit[]) {
  if (isPhone()) return;
  const r = new Rect(screen.width - MARK - 1, screen.height - MARK - 1, MARK + 1, MARK + 1);
  screen.root.add(new Press(r, (gfx, mx, my) => drawMark(gfx, r.rx + 1, r.ry + 1, contains(r, mx, my) ? 0xffe6e6ea : 0xff7c7c86), () => open(screen, credits), NAME));
}
export const creditsRow = (screen: Screen, credits: () => Credit[]): MenuRow => ({
  name: NAME, here: false, icon: (gfx, x, y) => drawMark(gfx, x + 2, y + 2, 0xffa0a0a0), pick: () => open(screen, credits),
});
