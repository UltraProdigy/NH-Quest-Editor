// A guide page's source in a text field over the GUI (dev only): the raw .md at the pack's tag, line numbers,
// find, and the changes as a diff. The browser's own field keeps long pages quick. Loaded in edit mode only (edit/bookKit.ts).

import type { Host } from '../gui/screen.ts';
import type { BookEdit } from '../edit/bookStore.ts';
import { bookSession } from '../edit/sessions.ts';
import { loadRaw } from '../edit/raw.ts';
import { fieldStart } from '../edit/drift.ts';
import { diffRows, findIn, forField, fromField, lineOf } from '../edit/source.ts';

type At = Pick<BookEdit, 'repo' | 'ref' | 'path'>;
export interface Place { x: number; y: number; w: number; h: number }

const CSS = `
#source{position:fixed;z-index:1;display:flex;flex-direction:column;box-sizing:border-box;background:#101010;border:1px solid #5a5a5a;
  font:12px/16px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:#d8d8d8}
#source[hidden]{display:none}
#source .find{display:flex;gap:6px;align-items:center;padding:3px 6px;border-bottom:1px solid #2a2a2a;color:#8a8a92}
#source .find[hidden]{display:none}
#source .find input{flex:1;min-width:0;font:inherit;color:inherit;background:#1c1c20;border:1px solid #3a3a42;padding:1px 4px;outline:0}
#source .body{flex:1;display:flex;min-height:0;position:relative;overflow:hidden}
#source .hit{position:absolute;background:rgba(255,200,60,.4);pointer-events:none}
#source .gutter{overflow:hidden;white-space:pre;text-align:right;color:#5c5c66;padding:4px 6px 4px 4px;user-select:none;-webkit-user-select:none;border-right:1px solid #222}
#source textarea{flex:1;min-width:0;resize:none;border:0;outline:0;margin:0;background:transparent;color:inherit;font:inherit;white-space:pre;overflow:auto;padding:4px 6px;tab-size:4}
#source textarea::selection{background:#3a4a6a}
#source .diff{flex:1;overflow:auto;padding:4px 0}
#source .diff div{display:flex;padding:0 6px}
#source .diff b{flex:none;font-weight:normal;color:#5c5c66;text-align:right;user-select:none;-webkit-user-select:none}
#source .diff span{flex:1;min-width:0;white-space:pre-wrap;overflow-wrap:anywhere}
#source .diff .a mark{background:#2f6e38;color:inherit}
#source .diff .d mark{background:#7c3232;color:inherit}
#source .diff .a{background:#16301a;color:#b8ecb8}
#source .diff .d{background:#341a1a;color:#f0b8b8}
#source .diff .h{color:#7fa7d8}
#source .say{padding:6px;color:#8a8a92}
@media (pointer:coarse){#source{font-size:16px;line-height:20px}}`;

let styled = false;

const widths = new Map<string, number>();
function charWidth(font: string) {
  let w = widths.get(font);
  if (w === undefined) {
    const g = document.createElement('canvas').getContext('2d')!;
    g.font = font;
    widths.set(font, (w = g.measureText('0'.repeat(20)).width / 20 || 7));
  }
  return w;
}

export class SourceEditor {
  readonly page: string;
  readonly at: At;
  /** A new page: no file upstream, so its changes are the whole page. */
  readonly fresh: boolean;
  /** The file at its tag; null until loaded. */
  base: string | null = null;
  error = '';
  view: 'source' | 'changes' = 'source';
  private box = document.createElement('div');
  private bar = document.createElement('div');
  private query = document.createElement('input');
  private count = document.createElement('span');
  private gutter = document.createElement('div');
  private area = document.createElement('textarea');
  private diff = document.createElement('div');
  private hit = document.createElement('div');
  /** The found text: start and length. */
  private found: [number, number] | null = null;
  private say = document.createElement('div');
  private lines = 0;
  private timer = 0;
  private top = 0;
  private wasChanged = false;
  /** Something shown around the field changed (loaded, failed, changed or back to the base). */
  private update: () => void;
  /** The text changed: loaded, typed (a moment after), reverted or put back. */
  private edited: () => void;

  constructor(page: string, at: At, update: () => void, edited: () => void = () => {}, fresh = false) {
    this.page = page;
    this.at = at;
    this.fresh = fresh;
    this.update = update;
    this.edited = edited;
    if (!styled) {
      const s = document.createElement('style');
      s.textContent = CSS;
      document.head.append(s);
      styled = true;
    }
    this.box.id = 'source';
    this.bar.className = 'find';
    this.bar.hidden = true;
    this.query.placeholder = 'Find';
    this.query.spellcheck = false;
    this.query.setAttribute('aria-label', 'Find');
    this.bar.append(this.query, this.count);
    const body = document.createElement('div');
    body.className = 'body';
    this.gutter.className = 'gutter';
    this.area.spellcheck = false;
    this.area.wrap = 'off';
    this.area.setAttribute('aria-label', 'Source');
    this.area.setAttribute('autocapitalize', 'off');
    this.area.setAttribute('autocomplete', 'off');
    this.diff.className = 'diff';
    this.say.className = 'say';
    this.hit.className = 'hit';
    this.hit.hidden = true;
    body.append(this.gutter, this.area, this.diff, this.hit);
    this.box.append(this.bar, this.say, body);
    this.area.addEventListener('input', () => this.typed());
    this.area.addEventListener('scroll', () => {
      this.gutter.scrollTop = this.area.scrollTop;
      this.mark();
    });
    this.area.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        this.openFind();
      }
    });
    this.query.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.findNext(e.shiftKey);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.bar.hidden = true;
        this.unmark();
        this.area.focus({ preventScroll: true });
      }
    });
    this.query.addEventListener('input', () => {
      this.count.textContent = '';
      this.unmark();
    });
    this.show();
    void this.load();
  }

  private async load() {
    this.error = '';
    this.show();
    try {
      const base = this.fresh ? '' : await loadRaw(this.at.repo, this.at.ref, this.at.path);
      this.base = base;
      this.area.value = this.start(base);
      this.wasChanged = this.changed;
    } catch (e) {
      this.error = (e as Error).message;
    }
    this.show();
    this.update();
    this.edited();
  }
  /** Back from the Edits list, where this page's edit may have been reverted. */
  sync() {
    if (this.base === null || this.timer) return;
    const want = this.start(this.base);
    if (want === this.area.value) return;
    this.area.value = want;
    this.wasChanged = this.changed;
    this.numbers();
    this.show();
    this.edited();
  }
  retry() {
    if (this.base === null) void this.load();
  }

  private edit() {
    return bookSession('guide').find({ ...this.at, key: undefined });
  }
  private start(base: string) {
    const e = this.edit(), s = fieldStart(e, e && bookSession('guide').drift.get(e) || null, base);
    this.area.readOnly = s.locked;
    return forField(s.text);
  }
  get text() {
    return this.base === null ? null : fromField(this.area.value, this.base);
  }
  get changed() {
    return this.base !== null && this.text !== this.base;
  }

  private typed() {
    this.unmark();
    this.numbers();
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.save(), 300);
    if (this.changed !== this.wasChanged) {
      this.wasChanged = this.changed;
      this.update();
    }
  }
  /** Saves what was typed now rather than in a moment. */
  save() {
    clearTimeout(this.timer);
    this.timer = 0;
    const text = this.text;
    if (text === null) return;
    this.edited();
    const session = bookSession('guide'), n = session.edits.length, flagged = !!session.flag({ ...this.at, key: undefined }), failed = session.saveFailed;
    void session.set({ ...this.at, base: this.fresh ? null : this.base, text }).then(() => session.saveFailed !== failed && this.update());
    if (session.edits.length !== n || flagged) this.update();
  }

  revert() {
    if (this.base === null || this.fresh) return;
    clearTimeout(this.timer);
    this.area.value = forField(this.base);
    this.area.readOnly = false;
    void bookSession('guide').revert({ ...this.at, key: undefined });
    this.wasChanged = false;
    this.numbers();
    this.show();
    this.edited();
  }

  setView(v: SourceEditor['view']) {
    this.view = v;
    this.show();
  }

  private numbers() {
    const v = this.area.value;
    let n = 1;
    for (let i = v.indexOf('\n'); i >= 0; i = v.indexOf('\n', i + 1)) n++;
    if (n === this.lines) return;
    this.lines = n;
    this.gutter.textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n') + '\n';
    this.gutter.scrollTop = this.area.scrollTop;
  }

  /** The field, the changes, or a message, as the state is. */
  private show() {
    const ready = this.base !== null, source = ready && this.view === 'source';
    this.say.hidden = ready && !(this.view === 'changes' && !this.changed);
    this.say.textContent = !ready ? this.error || 'Loading...' : 'No changes';
    this.gutter.hidden = this.area.hidden = !source;
    this.diff.hidden = !ready || this.view !== 'changes' || !this.changed;
    if (source) this.numbers();
    if (!this.diff.hidden) this.drawDiff();
    this.mark();
  }

  private drawDiff() {
    const rows = diffRows(this.base!, this.text!);
    const width = String(Math.max(1, ...rows.map((r) => r.old ?? r.now ?? 0))).length;
    const num = (n?: number) => (n === undefined ? '' : String(n));
    this.diff.replaceChildren(...rows.map((r) => {
      const d = document.createElement('div');
      if (r.kind === '@') {
        d.className = 'h';
        d.textContent = r.text;
        return d;
      }
      d.className = r.kind === '+' ? 'a' : r.kind === '-' ? 'd' : '';
      for (const n of [r.old, r.now]) {
        const b = document.createElement('b');
        b.style.width = `${width + 1}ch`;
        b.textContent = num(n);
        d.append(b);
      }
      const b = document.createElement('b');
      b.style.width = '3ch';
      b.textContent = r.kind;
      const t = document.createElement('span');
      for (const [piece, changed] of r.parts ?? [[r.text, false]]) {
        if (!changed) t.append(piece);
        else t.append(Object.assign(document.createElement('mark'), { textContent: piece }));
      }
      d.append(b, t);
      return d;
    }));
  }

  openFind() {
    if (this.base === null) return;
    if (this.view !== 'source') this.setView('source');
    this.box.hidden = this.bar.hidden = false;
    const sel = this.area.value.slice(this.area.selectionStart, this.area.selectionEnd);
    if (sel && !sel.includes('\n')) this.query.value = sel;
    this.query.focus();
    this.query.select();
  }
  private findNext(back: boolean) {
    const v = this.area.value, q = this.query.value;
    const i = findIn(v, q, back ? this.area.selectionStart : this.area.selectionEnd, back);
    this.query.style.color = q && i < 0 ? '#f08080' : '';
    if (i < 0) return void (this.count.textContent = '');
    let n = 0, at = 0;
    const low = v.toLowerCase(), s = q.toLowerCase();
    for (let j = low.indexOf(s); j >= 0; j = low.indexOf(s, j + s.length)) {
      n++;
      if (j <= i) at = n;
    }
    this.count.textContent = `${at}/${n}`;
    this.area.setSelectionRange(i, i + q.length);
    this.found = [i, q.length];
    const st = getComputedStyle(this.area), lh = parseFloat(st.lineHeight) || 16, line = lineOf(v, i);
    const col = i - (v.lastIndexOf('\n', i - 1) + 1), cw = charWidth(st.font);
    this.area.scrollTop = Math.max(0, line * lh - this.area.clientHeight / 3);
    const x = col * cw;
    if (x < this.area.scrollLeft || x + q.length * cw > this.area.scrollLeft + this.area.clientWidth - 12) this.area.scrollLeft = Math.max(0, x - this.area.clientWidth / 3);
    this.mark();
  }

  /** The found text marked in the field, which shows no selection while the find box has the focus. */
  private mark() {
    const f = this.found;
    if (!f || this.area.hidden) return void (this.hit.hidden = true);
    const v = this.area.value, st = getComputedStyle(this.area), lh = parseFloat(st.lineHeight) || 16, cw = charWidth(st.font);
    const col = f[0] - (v.lastIndexOf('\n', f[0] - 1) + 1), pad = parseFloat(st.paddingLeft) || 0, top = parseFloat(st.paddingTop) || 0;
    Object.assign(this.hit.style, {
      left: `${this.area.offsetLeft + pad + col * cw - this.area.scrollLeft}px`, top: `${top + lineOf(v, f[0]) * lh - this.area.scrollTop}px`,
      width: `${f[1] * cw}px`, height: `${lh}px`,
    });
    this.hit.hidden = false;
  }
  private unmark() {
    this.found = null;
    this.hit.hidden = true;
  }

  /** Over the GUI at `p` (GUI pixels), or out of sight with null. */
  place(host: Host, p: Place | null) {
    const parent = host.canvas.parentElement ?? document.body;
    this.box.hidden = !p;
    if (!p) return;
    const c = host.canvas.getBoundingClientRect(), o = parent.getBoundingClientRect(), k = host.scale / (window.devicePixelRatio || 1);
    Object.assign(this.box.style, {
      left: `${c.left - o.left + p.x * k}px`, top: `${c.top - o.top + p.y * k}px`, width: `${p.w * k}px`, height: `${p.h * k}px`,
    });
    if (!this.box.isConnected) {
      parent.append(this.box);
      this.area.scrollTop = this.top;
      this.gutter.scrollTop = this.top;
    }
  }

  /** Out of the page, kept to be placed again. */
  close() {
    if (this.timer) this.save();
    if (!this.box.isConnected) return;
    this.top = this.area.scrollTop;
    this.box.remove();
  }
}
