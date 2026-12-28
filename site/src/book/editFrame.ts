// The frame on a book text that can be changed in edit mode; a press opens it in the field (textEdit.ts).

import { inkOf, type Block, type Room } from './leaf.ts';

export interface PageEdit {
  can(slot: string): boolean;
  changed(slot: string): boolean;
  /** Upstream changed the text since it was edited. */
  flagged?(slot: string): boolean;
  open(slot: string): void;
  /** The text as edited, as the book shows it. */
  say(slot: string, shown: string | undefined): string | undefined;
  /** The slot being typed in. */
  editing?: string;
}

const FLAG = 0xffc03030;

/** A text that can be changed: framed, and a press opens it. */
export function editable(b: Block, slot: string, env: Room & { edit?: PageEdit | null }): Block {
  const ed = env.edit;
  if (!ed?.can(slot)) return b;
  const ink = inkOf(env);
  return {
    h: b.h + 2,
    slot,
    draw(gfx, mx, my) {
      gfx.push();
      gfx.translate(0, 1);
      b.draw(gfx, mx, my - 1);
      gfx.pop();
      const on = ed.editing === slot || (my >= 0 && my < b.h + 2 && mx >= -3 && mx < env.width + 3);
      const c = ed.flagged?.(slot) ? FLAG : ed.changed(slot) ? env.accent : on ? ink.dim : ink.line, w = env.width + 6, h = b.h + 2;
      gfx.fill(-3, 0, w, 1, c);
      gfx.fill(-3, h - 1, w, 1, c);
      gfx.fill(-3, 0, 1, h, c);
      gfx.fill(w - 4, 0, 1, h, c);
    },
    at: (mx, my) => b.at?.(mx, my - 1) ?? { press: () => ed.open(slot), tip: ed.flagged?.(slot) ? ['Edit', '§cChanged upstream'] : ['Edit'] },
  };
}
