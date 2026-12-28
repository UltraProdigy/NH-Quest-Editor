// Share links: the public address of the page shown, free of the browser so the tests can run it.

import { pathOf, recipePage, routeParts, type Page } from './routes.ts';

/** Shared links always open the public site, also when copied on the dev site. */
export const PUBLIC_ORIGIN = 'https://questbook.gtnh.app';

/** Pages worth a link, and how many parts after the name they may have (a quest's /properties is an editor page). */
const SHAREABLE: Partial<Record<Page | '', number>> = { '': 0, line: 1, quest: 1, search: 1, nei: 0, recipe: 3, usage: 3, guide: 12, thaumonomicon: 3, lexica: 3, compare: 1 };

/** Query parameters a shared link keeps: the version, and the one compared with. */
const KEPT = ['v', 'vs'];

/** The public address of a route with the page's query, or null when it isn't worth sharing (or is a pull request review). */
export function shareLink(route: string, search: string, origin = PUBLIC_ORIGIN): string | null {
  const q = new URLSearchParams(search);
  if (Number(q.get('pr')) > 0) return null;
  const { page, args } = routeParts(route);
  if (!Object.hasOwn(SHAREABLE, page) || args.length > SHAREABLE[page as Page | '']!) return null;
  const out = new URLSearchParams();
  for (const k of KEPT) {
    const v = q.get(k);
    if (v) out.set(k, v);
  }
  const query = out.toString();
  return origin + (page ? pathOf(page, args) : '/') + (query ? `?${query}` : '');
}

/** The route of one recipe of an item's recipes or uses: its handler and "r<recipe number>" in the page's place. */
export const recipeRoute = (mode: 'recipe' | 'usage', key: string, handler: string, recipe: number) =>
  `#/${mode}/${encodeURIComponent(key)}/${encodeURIComponent(handler)}/${recipePage(recipe)}`;
