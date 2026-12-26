// The pages of text: as their mod wrote them, or a message where the text can't be shown.

import { column, gap, saying, text, type Block } from '../book/leaf.ts';
import { editable } from '../book/editFrame.ts';
import { INK } from './art.ts';
import { lay } from './lay.ts';
import { link, say, type PageEnv } from './leaf.ts';
import { piecesOf, withheldText, type Page } from './pages.ts';
import { divider, SEPIA } from './sketch.ts';

const line = ({ width }: PageEnv): Block => ({ h: 11, draw: (gfx) => lay(gfx, `divider ${width}`, 0, 1, () => divider(width, SEPIA)) });

export function textPage(page: Page, n: number, env: PageEnv): Block[] {
  const after = page.needs ? env.book.byKey.get(page.needs) : undefined;
  const before = after ? [link(after, env, 'after'), gap(4)] : [];
  if (!page.text) {
    const { says, why } = withheldText(env.book, page.out), note = text(says, env, INK.dim, true);
    return [...before, why ? saying(note, why) : note];
  }
  const blocks = piecesOf(say(env, String(n), page.text) ?? '').flatMap((p) => ('line' in p ? [line(env)] : [text(INK.words!(p.text), env), gap(5)]));
  return [...before, ...(env.edit?.can(String(n)) ? [editable(column(blocks), String(n), env)] : blocks)];
}
