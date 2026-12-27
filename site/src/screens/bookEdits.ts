// A book's edits: what changed, revert one, clear all, and one zip of patches for pull requests by hand. Dev only.

import { Screen } from '../gui/screen.ts';
import { CanvasEmpty, Transform, Align, Rect, contains, type Gfx } from '../gui/core.ts';
import { tex, col } from '../gui/theme.ts';
import { PanelButton, PanelTextBox, CanvasTextured, CanvasScrolling, PanelVScrollBar } from '../gui/widgets.ts';
import { tr } from '../gui/lang.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { isPhone, type MenuRow } from '../phoneMenu.ts';
import { Paint, Press, trim } from '../book/parts.ts';
import { bookZip } from '../edit/bookEdits.ts';
import { exportsOf } from '../edit/exports.ts';
import { commitOf } from '../edit/raw.ts';
import { loadEditData } from '../edit/editData.ts';
import { keepMine } from '../edit/drift.ts';
import type { BookEdit, EditBook } from '../edit/bookStore.ts';
import { describers, openers } from '../edit/mode.ts';
import { bookSession } from '../edit/sessions.ts';
import { diffRows } from '../edit/source.ts';
import { download } from './edits.ts';

const NAMES: Record<EditBook, string> = { guide: 'guide', thaumonomicon: 'thaum', lexica: 'lexica' };
type Describe = (e: BookEdit) => { group: string; part: string };

/** A whole file: its path and how many lines came and went. */
function fileSays(e: BookEdit) {
  if (e.base === null) return `new  ${e.path}`;
  const rows = diffRows(e.base, e.text), n = (k: string) => rows.filter((r) => r.kind === k).length;
  return `+${n('+')} -${n('-')}  ${e.path}`;
}

export class BookEditsScreen extends Screen {
  private confirm = false;
  private busy = false;
  private error = '';
  private describe: Describe | null = null;

  readonly book: EditBook;
  constructor(parent: Screen | null, book: EditBook) {
    super(parent);
    this.book = book;
    const session = bookSession(book);
    void Promise.all([session.load(), describers.get(book)?.().then((d) => (this.describe = d), () => null)]).then(() => this.host?.screen === this && this.host.refresh());
  }
  title() {
    return 'Edits';
  }
  route() {
    return `#/bookEdits/${this.book}`;
  }

  build() {
    const session = bookSession(this.book), edits = session.edits;
    const bg = this.root.add(new CanvasTextured(new Transform(Align.FULL_BOX, [0, 0, 0, 0]), tex('panel_main')));
    const inner = bg.add(new CanvasEmpty(new Transform(Align.FULL_BOX, [16, 16, 16, 16])));
    inner.add(new PanelTextBox(new Transform(Align.TOP_EDGE, [0, 0, 0, -16]), '§lEdits').setAlignment(1).setColor(col('text_header')));
    const y = 24;
    // Upright phones: the pair of buttons shrinks to the width there is.
    const half = Math.min(152, Math.floor(inner.transform.w() / 2));
    const button = (x: number, text: string, onClick: () => void, active = true) =>
      inner.add(new PanelButton(Transform.at(Align.TOP_CENTER, half < 152 ? (x < 0 ? -half : 2) : x, y, half < 152 ? half - 2 : 148, 20), { text, onClick, active }));
    button(-152, this.busy ? 'Downloading...' : 'Download patches', () => void this.export(), edits.length > 0 && !this.busy);
    if (!edits.length && session.canRestore) button(4, 'Restore', () => void session.restore().then(() => this.host.refresh()));
    else button(4, this.confirm ? '§4Click again to clear' : 'Clear all', () => {
      if (!this.confirm) {
        this.confirm = true;
        return this.host.refresh();
      }
      this.confirm = false;
      void session.clear().then(() => this.host.refresh());
    }, edits.length > 0);

    const top = y + 28;
    const say = [this.error && `§4${this.error}`, session.saveFailed && '§4Saving failed'].filter(Boolean).join('  ');
    const listTop = say ? top + 14 : top;
    if (say) inner.add(new PanelTextBox(new Transform(Align.TOP_EDGE, [0, top, 0, -top - 12]), say).setColor(col('text_main')));
    const list = inner.add(new CanvasScrolling(new Transform(Align.FULL_BOX, [0, listTop, 16, 24])));
    const w = list.transform.w(), describe = this.describe ?? ((e: BookEdit) => ({ group: e.key ?? e.path, part: '' }));
    const placed = (e: BookEdit) => {
      const d = session.drift.get(e);
      return describe(d?.kind === 'changed' ? { ...e, ...d.at } : e);
    };
    const rows = edits.map((e) => ({ e, ...placed(e) })).sort((a, b) => a.group.localeCompare(b.group) || a.part.localeCompare(b.part, undefined, { numeric: true }));
    const plain = (t: string) => t.replace(/[&§][0-9a-fk-or]/gi, '').replace(/<br\s*\/?>/gi, ' ');
    let ry = 0;
    for (const { e, group, part } of rows) {
      const d = session.drift.get(e), head = trim(part ? `${group}: ${part}` : group, w - 70);
      const lines: [string, string][] = !d ? [['', e.key === undefined ? fileSays(e) : plain(e.text)]]
        : d.kind !== 'changed' ? [['§4', d.kind === 'gone' ? `${d.why} upstream` : d.why], ['', e.key === undefined ? fileSays(e) : plain(e.text)]]
        : e.key === undefined ? [['§4', e.base === null ? 'Added upstream' : 'Changed upstream'], ['', `Upstream  ${fileSays({ ...e, base: e.base ?? '', text: d.theirs })}`], ['', `Mine  ${fileSays(e)}`]]
        : [['§4', 'Changed upstream'], ['', `Was  ${plain(e.base ?? '')}`], ['', `Now  ${plain(d.theirs)}`], ['', `Mine  ${plain(e.text)}`]];
      const top = ry, tw = d ? w - 8 : w - 70;
      list.add(new Paint(new Rect(0, top, tw, 13 + lines.length * 11), (gfx: Gfx) => {
        drawString(gfx, head, 0, top + 2, col('text_main').argb());
        lines.forEach(([c, t], i) => drawString(gfx, c + trim(t, tw), 0, top + 13 + i * 11, col('text_watermark').argb()));
      }));
      ry += 13 + lines.length * 11;
      const done = () => this.host.refresh(), undo = e.base === null ? 'Delete' : 'Revert';
      if (d?.kind === 'changed') {
        const fits = keepMine(e, d) !== null;
        list.add(new PanelButton(new Rect(0, ry + 1, 76, 18), { text: 'Keep mine', active: fits, onClick: () => (session.keep(e), done()) }));
        list.add(new PanelButton(new Rect(80, ry + 1, 76, 18), { text: 'Take theirs', onClick: () => void session.revert(e).then(done) }));
        const open = openers.get(this.book);
        if (open) list.add(new PanelButton(new Rect(160, ry + 1, 56, 18), { text: 'Edit', onClick: () => void open(this, { ...e, ...d.at }) }));
        ry += 22;
      } else if (d) {
        list.add(new PanelButton(new Rect(0, ry + 1, 56, 18), { text: undo, onClick: () => void session.revert(e).then(done) }));
        ry += 22;
      } else list.add(new PanelButton(new Rect(w - 60, top + 2, 56, 18), { text: undo, onClick: () => void session.revert(e).then(done) }));
      ry += 2;
    }
    const sb = inner.add(new PanelVScrollBar(new Transform(Align.RIGHT_EDGE, [-8, listTop, 0, 24])));
    list.scrollY = sb;
    inner.add(new PanelButton(Transform.at(Align.BOTTOM_CENTER, -100, -16, 200, 16), { text: tr('gui.done'), onClick: () => this.host.back() }));
  }

  private async export() {
    this.busy = true;
    this.error = '';
    this.host.refresh();
    try {
      const edits = exportsOf(this.book, await loadEditData(this.book), await bookSession(this.book).exportable());
      if (!edits.length) throw new Error('Nothing to export');
      download(`${NAMES[this.book]}-edits-${new Date().toISOString().slice(0, 10)}.zip`, await bookZip(edits, undefined, { files: this.book === 'guide', commit: commitOf }), 'application/zip');
    } catch (e) {
      this.error = (e as Error).message;
    }
    this.busy = false;
    if (this.host.screen === this) this.host.refresh();
  }
}

/** The way to a book's Edits from the book: a word by the credits mark, or a row of the phone's menu. */
export function addEditsLink(screen: Screen, book: EditBook) {
  if (isPhone()) return;
  const said = () => ((n) => (n ? `Edits (${n})` : 'Edits'))(bookSession(book).edits.length), w = stringWidth('Edits (999)') + 4;
  const r = new Rect(screen.width - 12 - w, screen.height - 10, w, 10);
  screen.root.add(new Press(r, (gfx, mx, my) => {
    const s = said();
    drawString(gfx, s, r.rx + w - 2 - stringWidth(s), r.ry + 1, contains(r, mx, my) ? 0xffe6e6ea : 0xff7c7c86);
  }, () => screen.host.show(new BookEditsScreen(screen, book))));
}
export const editsRow = (screen: Screen, book: EditBook): MenuRow => ({
  name: 'Edits', here: false, icon: () => {}, pick: () => screen.host.show(new BookEditsScreen(screen, book)),
});
