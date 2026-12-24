// The pages of text: as their mod wrote them, or a message where the text can't be shown.

import { gap, text, type Block } from '../book/leaf.ts';
import { INK } from './art.ts';
import { lay } from './lay.ts';
import { link, type PageEnv } from './leaf.ts';
import { piecesOf, withheldText, type Page } from './pages.ts';
import { divider, SEPIA } from './sketch.ts';

const line = ({ width }: PageEnv): Block => ({ h: 11, draw: (gfx) => lay(gfx, `divider ${width}`, 0, 1, () => divider(width, SEPIA)) });

export function textPage(page: Page, env: PageEnv): Block[] {
  const after = page.needs ? env.book.byKey.get(page.needs) : undefined;
  const before = after ? [link(after, env, 'after'), gap(4)] : [];
  if (!page.text) return [...before, text(withheldText(env.book, page.out), env, INK.dim)];
  return [...before, ...piecesOf(page.text).flatMap((p) => ('line' in p ? [line(env)] : [text(INK.words!(p.text), env), gap(5)]))];
}
