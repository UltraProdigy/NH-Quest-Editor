// The pages of text, as their mod wrote them, or our summary of one that can't be shown.

import { drawString } from '../gui/font.ts';
import { column, gap, text, type Block } from '../book/leaf.ts';
import { editable } from '../book/editFrame.ts';
import { INK } from './art.ts';
import { lay } from './lay.ts';
import { link, say, type PageEnv } from './leaf.ts';
import { piecesOf, type Page } from './pages.ts';
import { divider, SEPIA } from './sketch.ts';

const line = ({ width }: PageEnv): Block => ({ h: 11, draw: (gfx) => lay(gfx, `divider ${width}`, 0, 1, () => divider(width, SEPIA)) });

export const SUMMARY = 'Summary';

/** Marks our own words so nobody takes them for the book's. */
const summary: Block = {
  h: 13,
  draw: (gfx) => drawString(gfx, SUMMARY, 0, 0, INK.dim),
  at: (_mx, my) => (my >= 0 && my < 10 ? { tip: [`§f${SUMMARY}`, '§7Our own words; the book\'s text can\'t be shown here.'] } : null),
};

export function textPage(page: Page, n: number, env: PageEnv): Block[] {
  const after = page.needs ? env.book.byKey.get(page.needs) : undefined;
  const before = after ? [link(after, env, 'after'), gap(4)] : [];
  if (!page.text && page.sum) return [...before, summary, text(page.sum, env, INK.text)];
  const blocks = piecesOf(say(env, String(n), page.text) ?? '').flatMap((p) => ('line' in p ? [line(env)] : [text(INK.words!(p.text), env), gap(5)]));
  return [...before, ...(env.edit?.can(String(n)) ? [editable(column(blocks), String(n), env)] : blocks)];
}
