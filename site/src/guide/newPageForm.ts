// A new guide page (dev only): its name and the page it goes under, in a small form over the page. Loaded in edit mode only.

import type { Host } from '../gui/screen.ts';
import type { Place } from './sourceEdit.ts';

const CSS = `
#newpage{position:fixed;z-index:1;box-sizing:border-box;background:#101010;border:1px solid #5a5a5a;padding:10px;display:flex;flex-direction:column;gap:8px;
  font:13px/18px system-ui,sans-serif;color:#d8d8d8;overflow:auto}
#newpage[hidden]{display:none}
#newpage label{display:flex;flex-direction:column;gap:2px;color:#8a8a92}
#newpage input,#newpage select{font:inherit;color:#e8e8e8;background:#1c1c20;border:1px solid #3a3a42;padding:3px 5px;outline:0;min-width:0}
#newpage .path{font:12px/16px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:#8a8a92;overflow-wrap:anywhere}
#newpage .row{display:flex;gap:8px;align-items:center}
#newpage button{font:inherit;color:#e8e8e8;background:#2a2a30;border:1px solid #4a4a52;padding:3px 12px;cursor:pointer}
#newpage .bad{color:#f08080}
@media (pointer:coarse){#newpage,#newpage input,#newpage select,#newpage button{font-size:16px}}`;

let styled = false;

export interface Choice { id: string; title: string; depth: number }

export class NewPageForm {
  private box = document.createElement('div');
  private name = document.createElement('input');
  private under = document.createElement('select');
  private path = document.createElement('div');
  private bad = document.createElement('span');

  /** `check` gives the new page's file or why it can't be made; `create` makes it. */
  constructor(choices: Choice[], start: string, check: (parent: string, title: string) => { path: string } | string, create: (parent: string, title: string) => void, cancel: () => void) {
    if (!styled) {
      const s = document.createElement('style');
      s.textContent = CSS;
      document.head.append(s);
      styled = true;
    }
    this.box.id = 'newpage';
    this.name.spellcheck = false;
    this.name.setAttribute('autocomplete', 'off');
    for (const c of choices) {
      const o = document.createElement('option');
      o.value = c.id;
      o.textContent = '\u00a0\u00a0'.repeat(c.depth) + c.title;
      this.under.append(o);
    }
    this.under.value = start;
    const label = (text: string, field: HTMLElement) => {
      const l = document.createElement('label');
      l.append(text, field);
      return l;
    };
    this.path.className = 'path';
    this.bad.className = 'bad';
    const row = document.createElement('div');
    row.className = 'row';
    const button = (text: string, press: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      b.addEventListener('click', press);
      return b;
    };
    const go = () => {
      const got = check(this.under.value, this.name.value);
      if (typeof got === 'string') this.bad.textContent = got === 'Taken' ? got : 'No name';
      else create(this.under.value, this.name.value);
    };
    row.append(button('Create', go), button('Cancel', cancel), this.bad);
    this.box.append(label('Name', this.name), label('Under', this.under), this.path, row);
    const show = () => {
      const got = this.name.value.trim() ? check(this.under.value, this.name.value) : '';
      this.path.textContent = typeof got === 'string' ? '' : got.path;
      this.bad.textContent = got === 'Taken' ? got : '';
    };
    this.name.addEventListener('input', show);
    this.under.addEventListener('change', show);
    this.name.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') go();
      else if (e.key === 'Escape') cancel();
    });
  }

  /** Over the GUI at `p` (GUI pixels). */
  place(host: Host, p: Place) {
    const parent = host.canvas.parentElement ?? document.body;
    const c = host.canvas.getBoundingClientRect(), o = parent.getBoundingClientRect(), k = host.scale / (window.devicePixelRatio || 1);
    Object.assign(this.box.style, { left: `${c.left - o.left + p.x * k}px`, top: `${c.top - o.top + p.y * k}px`, width: `${p.w * k}px`, maxHeight: `${p.h * k}px` });
    if (!this.box.isConnected) {
      parent.append(this.box);
      this.name.focus({ preventScroll: true });
    }
  }
  close() {
    this.box.remove();
  }
}
