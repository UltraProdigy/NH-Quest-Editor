// The index's lists: categories and entries to press.

import { BasePanel, contains, Rect, type Gfx, type Tooltip } from '../gui/core.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { CanvasScrolling } from '../gui/widgets.ts';
import { scrollBar } from '../book/leaf.ts';
import { trim } from '../book/parts.ts';
import { accentOf, drawCategory, drawEntry, drawMark, KIND_COLOR } from './art.ts';
import { kindOf, type Book, type Entry } from './model.ts';
import { pageText } from './pages.ts';
import { heightOf, rowAt, START, type Row } from './rows.ts';

/** A list that remembers how far it is scrolled. */
export class ListView extends CanvasScrolling {
  private moved: (y: number) => void;
  constructor(r: Rect, moved: (y: number) => void) {
    super(r);
    this.moved = moved;
    this.scrollSpeed = 40;
  }
  goTo(y: number) {
    this.setScrollY(Math.max(0, Math.min(this.scrollBounds.rh, y)));
  }
  draw(gfx: Gfx, mx: number, my: number) {
    super.draw(gfx, mx, my);
    scrollBar(gfx, this);
    this.moved(this.getScrollY());
  }
}

export interface Picks {
  /** The category shown, and the entry that is open. */
  cat: number | null;
  entry: Entry | null;
  category: (cat: number | null) => void;
  open: (e: Entry) => void;
}

export class RowsPanel extends BasePanel {
  private book: Book;
  private rows: Row[];
  private view: ListView;
  private picks: Picks;
  private pressed: { row: Row; top: number } | null = null;
  constructor(book: Book, rows: Row[], view: ListView, picks: Picks) {
    super(new Rect(0, 0, Math.floor(view.transform.w() / view.zoom.read()), heightOf(rows)));
    this.book = book;
    this.rows = rows;
    this.view = view;
    this.picks = picks;
  }
  private at(mx: number, my: number) {
    return contains(this.transform, mx, my) ? rowAt(this.rows, my) : null;
  }

  draw(gfx: Gfx, mx: number, my: number) {
    const w = this.transform.w(), over = this.at(mx, my);
    const { ry, rh } = this.view.window;
    for (const r of this.rows) {
      if (r.y + r.h < ry || r.y > ry + rh) continue;
      if (r.t === 'line') gfx.fill(6, r.y + 3, w - 14, 1, 0x40a7acb8);
      else if (r.t === 'heading') {
        drawString(gfx, r.text, 5, r.y + 5, accentOf(null));
        gfx.fill(5, r.y + 15, w - 12, 1, 0x40a7acb8);
      } else if (r.t === 'words') drawString(gfx, r.text, 5, r.y + 5, 0xffa7acb8);
      else {
        const here = r.t === 'entry' ? r.entry === this.picks.entry : r.cat === this.picks.cat;
        if (here || r === over) gfx.fill(0, r.y, w, r.h, here ? 0x38ffffff : 0x1cffffff);
        if (r.t === 'entry') this.entry(gfx, r, w, here || r === over);
        else {
          const key = r.cat === null ? null : this.book.categories[r.cat].key;
          if (here) gfx.fill(0, r.y, 2, r.h, accentOf(key));
          drawCategory(gfx, key, 6, r.y + 3, 12);
          drawString(gfx, trim(r.cat === null ? START : this.book.categories[r.cat].name, w - 28), 23, r.y + 6, here || r === over ? 0xffffffff : 0xffc9d2cb);
        }
      }
    }
  }
  private entry(gfx: Gfx, { entry: e, under, y }: Row & { t: 'entry' }, w: number, lit: boolean) {
    const { key } = this.book.categories[e.cat], kind = kindOf(e);
    if (e === this.picks.entry) gfx.fill(0, y, 2, 20, accentOf(key));
    drawEntry(gfx, e, key, 5, y + 2, 16);
    if (kind) drawMark(gfx, kind.id, w - 14, y + 6);
    const room = this.room(e, w);
    drawString(gfx, trim(e.plain, room), 25, y + (under ? 2 : 6), kind ? KIND_COLOR[kind.id] : lit ? 0xffffffff : 0xffdfe5e0);
    if (under) drawString(gfx, trim(under, room), 25, y + 11, 0xff8a968e);
  }
  private room(e: Entry, w: number) {
    return w - 25 - (kindOf(e) ? 18 : 7);
  }

  mouseDown(mx: number, my: number, b: number) {
    const row = b === 0 ? this.at(mx, my) : null;
    this.pressed = row && { row, top: this.view.window.ry };
    // The press can also drag the list.
    return false;
  }
  mouseUp(mx: number, my: number, b: number) {
    const p = this.pressed;
    this.pressed = null;
    if (!p || b !== 0 || this.at(mx, my) !== p.row || Math.abs(this.view.window.ry - p.top) > 3) return false;
    if (p.row.t === 'entry') this.picks.open(p.row.entry);
    else if (p.row.t === 'category') this.picks.category(p.row.cat);
    return true;
  }
  /** What the row has no room for. */
  tooltip(mx: number, my: number): Tooltip {
    const row = this.at(mx, my), w = this.transform.w();
    if (row?.t === 'category') {
      const name = row.cat === null ? START : this.book.categories[row.cat].name;
      return stringWidth(name) > w - 28 ? [name] : null;
    }
    if (row?.t !== 'entry') return null;
    const { entry: e, under } = row, kind = kindOf(e);
    const more = [
      ...(e.tagline ? [`§7§o${pageText(e.tagline)}`] : []), ...(kind ? [`${kind.id === 'relic' ? '§6' : '§a'}${kind.name}`] : []), ...(e.addon ? [`§7From ${e.addon}`] : []),
      ...(under && !e.addon && under !== e.says && stringWidth(under) > this.room(e, w) ? [`§7${under}`] : []),
    ];
    return more.length || stringWidth(e.plain) > this.room(e, w) ? [e.name, ...more] : null;
  }
}
