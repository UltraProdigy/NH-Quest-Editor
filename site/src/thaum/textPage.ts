// The pages of text: as their mod wrote them, or a message where the text can't be shown.

import { DIM, gap, inkOf, text, type Block } from '../book/leaf.ts';
import { link, type PageEnv } from './leaf.ts';
import { piecesOf, withheldText, type Page } from './pages.ts';

const line = (env: PageEnv): Block => ({ h: 9, draw: (gfx) => gfx.fill(0, 2, env.width, 1, inkOf(env).line) });

export function textPage(page: Page, env: PageEnv): Block[] {
  const after = page.needs ? env.book.byKey.get(page.needs) : undefined;
  const before = after ? [link(after, env, 'after'), gap(4)] : [];
  if (!page.text) return [...before, text(withheldText(env.book, page.out), env, DIM)];
  return [...before, ...piecesOf(page.text).flatMap((p) => ('line' in p ? [line(env)] : [text(p.text, env), gap(5)]))];
}
