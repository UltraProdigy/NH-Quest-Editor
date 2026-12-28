// Editing a book's lang texts in place (dev only): the field over the page. Loaded in edit mode only (edit/bookKit.ts).

import type { Screen } from '../gui/screen.ts';
import { Rect } from '../gui/core.ts';
import { PanelTextField } from '../gui/textfield.ts';
import { PanelButton } from '../gui/widgets.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { highlight } from '../screens/editor/textEditor.ts';
import type { BookEdit, EditBook } from '../edit/bookStore.ts';
import type { LangFile } from '../edit/editData.ts';
import { bookSession } from '../edit/sessions.ts';
import { loadRaw } from '../edit/raw.ts';
import { langValue } from '../edit/lang.ts';
import type { Ink } from './ink.ts';
import { LeafPanel, type LeafView } from './leaf.ts';
import { addMessage, Paint } from './parts.ts';

export interface Where { file: LangFile; key: string }
type Box = { x: number; y: number; w: number; h: number };

export const editAt = ({ file, key }: Where, base: string | null, text: string): BookEdit => ({ repo: file.repo, ref: file.ref, path: file.path, key, base, text });
const textAt = ({ file, key }: Where) => ({ repo: file.repo, path: file.path, key });

/** The text being changed on the open page. */
export interface Editing {
  slot: string;
  leaf: number;
  where: Where;
  /** The value in the lang file at its ref; null until loaded. */
  base: string | null;
  error: string;
  field: PanelTextField;
}

export class TextEditor {
  editing: Editing | null = null;
  private screen: Screen;
  private book: EditBook;
  private ink: Ink;
  /** What a typed line break is written as. */
  private br: string;
  private update: () => void;
  constructor(screen: Screen, book: EditBook, ink: Ink, br: string, update: () => void) {
    this.screen = screen;
    this.book = book;
    this.ink = ink;
    this.br = br;
    this.update = update;
  }

  find(where: Where | null): BookEdit | null {
    return where && bookSession(this.book).find(textAt(where));
  }

  flag(where: Where | null) {
    return where && bookSession(this.book).flag(textAt(where));
  }

  open(slot: string, leaf: number, where: Where) {
    const field = new PanelTextField(new Rect(0, 0, 0, 0));
    field.wrap = true;
    field.displayFormatter = highlight;
    field.background = false;
    field.colors = { text: this.ink.text, watermark: this.ink.dim };
    const e: Editing = (this.editing = { slot, leaf, where, base: null, error: '', field });
    this.screen.host.refresh();
    loadRaw(where.file.repo, where.file.ref, where.file.path).then((text) => {
      const base = langValue(text, where.key);
      if (base === null) throw new Error(`${where.key} is not in ${where.file.path} at ${where.file.ref}`);
      e.base = base;
      field.setText(this.toField(this.find(where)?.text ?? base));
      if (this.editing === e) queueMicrotask(() => {
        field.focus();
        field.setSelection(field.text.length, field.text.length);
      });
    }, (err: Error) => (e.error = err.message)).finally(() => this.editing === e && this.update());
  }

  /** A written line break shows as one in the field, as a typed one does. */
  private toField(value: string) {
    return value.split(this.br).join('\n');
  }

  close() {
    this.editing?.field.unfocus();
    this.editing = null;
  }

  /** Keeps the place being typed at in sight in the page under the field. */
  follow(view: LeafView<unknown>) {
    const e = this.editing, panel = view.children[0];
    const at = e && panel instanceof LeafPanel ? panel.placeOf(e.slot) : null;
    if (!e || !at) return;
    const y = at.y + (at.h * e.field.selectionEnd) / Math.max(1, e.field.text.length), { ry, rh } = view.window;
    if (y < ry + 12 || y > ry + rh - 12) view.setScrollY(Math.max(0, y - rh / 2));
  }

  /** The field over the page, and what is left of the page under it; `typed` redraws the page. */
  build(page: Box, typed: () => void): Box {
    const e = this.editing!, root = this.screen.root, session = bookSession(this.book);
    const h = Math.max(70, Math.floor(page.h * 0.4)), y = page.y + h - 18;
    if (e.base === null) {
      addMessage(root, new Rect(page.x, page.y, page.w, h - 20), e.error || 'Loading...', e.error ? () => this.open(e.slot, e.leaf, e.where) : undefined, this.ink);
    } else {
      const r = (e.field.transform = new Rect(page.x, page.y + 2, page.w - 4, h - 24));
      root.add(new Paint(r, (gfx) => {
        gfx.fill(r.rx, r.ry, r.rw, r.rh, this.ink.line);
        gfx.fill(r.rx + 1, r.ry + 1, r.rw - 2, r.rh - 2, e.field.focused ? 0xc0ffffff : 0x80ffffff);
      }));
      root.add(e.field);
      e.field.onChange = (s) => {
        if (e.base === null) return;
        const flagged = !!session.flag(textAt(e.where)), failed = session.saveFailed;
        void session.set(editAt(e.where, e.base, s.replace(/\r?\n/g, this.br))).then(() => session.saveFailed !== failed && this.screen.host.refresh());
        typed();
        if (flagged) this.screen.host.refresh();
      };
    }
    root.add(new PanelButton(new Rect(page.x, y, 60, 16), { text: 'Done', onClick: () => {
      this.close();
      this.screen.host.refresh();
    } }));
    root.add(new PanelButton(new Rect(page.x + 64, y, 60, 16), { text: 'Revert', active: e.base !== null, onClick: () => {
      e.field.setText(this.toField(e.base!));
      void session.revert(textAt(e.where));
      this.screen.host.refresh();
    } }));
    const mine = this.find(e.where);
    if (mine && session.flag(textAt(e.where))) root.add(new PanelButton(new Rect(page.x + 128, y, 70, 16), { text: 'Keep mine', onClick: () => {
      session.keep(mine);
      this.screen.host.refresh();
    } }));
    if (session.saveFailed) {
      const w = stringWidth('Saving failed'), r = new Rect(page.x + page.w - w - 4, y + 4, w, 9);
      root.add(new Paint(r, (gfx) => drawString(gfx, 'Saving failed', r.rx, r.ry, 0xffc03030)));
    }
    return { ...page, y: page.y + h, h: page.h - h };
  }
}
