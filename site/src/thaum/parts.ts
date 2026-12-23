// What the map and the open book share: the box over an entry.

import type { TipLine } from '../gui/core.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { splitString } from '../gui/text.ts';
import { entityName } from '../screens/taskPanels.ts';
import { itemsReady, neiName } from '../itemKeys.ts';
import { drawAspect } from './art.ts';
import type { Aspect, Book, Entry } from './model.ts';
import { describe } from './tip.ts';

const TIP_W = 200;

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
