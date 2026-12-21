// What the site adds around NEI's screens: the tab switcher beside NEI's "Item Subsets" button, and the
// site settings behind NEI's options button (bottom left), which does nothing else here. Drawn over the
// screen by the host, so the screens in src/nei/ stay as NEI has them.

import type { Host, HostOverlay, Screen } from '../gui/screen.ts';
import type { Gfx, Tooltip } from '../gui/core.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { itemTexture } from '../gui/widgets.ts';
import { Btn, inside, neiButton, tooltipBox, type Rect } from '../nei/draw.ts';
import { BOOKS, bookIcon, bookOf, openBook, shownBooks } from '../books.ts';
import { SettingsScreen } from './settings.ts';

const ROW = 20;

export class NeiBar implements HostOverlay {
  /** The screen whose menu is open. */
  private menuOf: Screen | null = null;

  constructor(private host: Host) {}

  private get screen() {
    const s = this.host.screen;
    return s && (s as { neiScreen?: boolean }).neiScreen ? s : null;
  }
  private get menu() {
    return !!this.menuOf && this.menuOf === this.host.screen;
  }
  /** Left of the subsets button (ItemPanelOverlay.subsets), where nothing of NEI's reaches. */
  private switcher(s: Screen): Rect {
    return { x: Math.trunc((s.width - 150) / 2) - 16, y: 2, w: 16, h: 16 };
  }
  /** NEI's options button (ItemPanelOverlay.options). */
  private options(s: Screen): Rect {
    return { x: 2, y: s.height - 22, w: 20, h: 20 };
  }
  private rows(s: Screen) {
    const books = shownBooks();
    const w = Math.max(...books.map((id) => stringWidth(BOOKS[id].name))) + 30;
    const b = this.switcher(s);
    const x = Math.max(4, Math.min(b.x, s.width - w - 4));
    return books.map((id, i) => ({ id, r: { x, y: b.y + b.h + 5 + i * ROW, w, h: ROW } }));
  }

  covers(mx: number, my: number) {
    const s = this.screen;
    return !!s && (this.menu || inside(this.switcher(s), mx, my) || inside(this.options(s), mx, my));
  }

  draw(gfx: Gfx, mx: number, my: number) {
    const s = this.screen;
    if (!s) return;
    const b = this.switcher(s);
    neiButton(gfx, b, this.menu || inside(b, mx, my) ? Btn.HOVER : Btn.NORMAL);
    bookIcon.draw(gfx, b.x, b.y, b.w, b.h);
    if (!this.menu) return;
    const rows = this.rows(s);
    const top = rows[0].r;
    tooltipBox(gfx, top.x - 3, top.y - 3, top.w + 5, rows.length * ROW + 5);
    const now = bookOf(s);
    for (const { id, r } of rows) {
      const here = id === now, over = inside(r, mx, my);
      neiButton(gfx, r, here ? Btn.DISABLED : over ? Btn.HOVER : Btn.NORMAL);
      itemTexture(BOOKS[id].item).draw(gfx, r.x + 4, r.y + 2, 16, 16);
      drawString(gfx, BOOKS[id].name, r.x + 24, r.y + 6, here ? 0xffa0a0a0 : over ? 0xffffffa0 : 0xffe0e0e0, true);
    }
  }

  mouseDown(mx: number, my: number, b: number) {
    const s = this.screen;
    if (!s) return;
    const row = this.menu ? this.rows(s).find((x) => inside(x.r, mx, my)) : undefined;
    const wasOpen = this.close();
    // A click beside everything: NEI's search field lets go of the keyboard.
    s.mouseDown(-1, -1, 0);
    if (b !== 0) return;
    if (row) openBook(s, row.id);
    else if (inside(this.options(s), mx, my)) this.host.show(new SettingsScreen(s));
    else if (!wasOpen && inside(this.switcher(s), mx, my)) this.menuOf = s;
  }

  close() {
    const open = this.menu;
    this.menuOf = null;
    return open;
  }

  tooltip(mx: number, my: number): Tooltip {
    const s = this.screen;
    if (!s || this.menu) return null;
    if (inside(this.switcher(s), mx, my)) return ['Books', `§7${shownBooks().map((id) => BOOKS[id].name).join(', ')}`];
    if (inside(this.options(s), mx, my)) return ['Site settings', '§7Version, compare and GUI scale'];
    return null;
  }
}
