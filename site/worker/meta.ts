// Link previews for recipe and quest pages: which addresses get one, and the tags that name the
// picture. Kept free of Workers types so the tests can run it.

import { shardOf, type NeiHandlers } from '../src/nei/model.ts';
import type { QuestbookData } from '../src/lib/model.ts';

export type Mode = 'recipe' | 'usage' | 'quest';

const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return '';
  }
};

/**
 * A preview page's parameters from its path (/recipe/<item>/<handler>/<page>, /usage/...,
 * /quest/<id>, with ?v=<version>) or, for the picture, the query. Null when the address isn't one
 * (or looks wrong).
 */
export function previewParams(url: URL): URLSearchParams | null {
  const q = url.searchParams;
  const parts = url.pathname.split('/').filter(Boolean).map(decode);
  let mode: Mode | null = null, item: string | null = null, handler: string | null = null, page: string | null = null;
  if (parts[0] === 'recipe' || parts[0] === 'usage') [mode, item, handler, page] = [parts[0], parts[1], parts[2], parts[3]];
  else if (parts[0] === 'quest') [mode, item] = ['quest', parts[1]];
  else if (url.pathname === '/preview.png') {
    mode = q.has('recipe') ? 'recipe' : q.has('usage') ? 'usage' : q.has('quest') ? 'quest' : null;
    if (mode) [item, handler, page] = [q.get(mode), q.get('handler'), q.get('page')];
  }
  if (!mode || !item || item.length > 300) return null;
  if (mode === 'quest') item = item.replace(/=+$/, '');
  if (mode === 'quest' && !/^[\w+/-]{1,64}$/.test(item)) return null;
  const out = new URLSearchParams({ [mode]: item });
  if (handler && mode !== 'quest') {
    if (handler.length > 200) return null;
    out.set('handler', handler);
    if (page && /^\d{1,4}$/.test(page) && Number(page) > 1) out.set('page', page);
  }
  const v = q.get('v');
  if (v && /^[\w.+-]{1,40}$/.test(v)) out.set('v', v);
  return out;
}

/** The page's own path, as the site writes it (src/address.ts). */
export function pagePath(p: URLSearchParams): string {
  const enc = (s: string) => encodeURIComponent(s).replace(/%3A/g, ':').replace(/%40/g, '@');
  const mode = modeOf(p);
  let path = `/${mode}/${enc(p.get(mode)!)}`;
  if (p.has('handler')) path += `/${enc(p.get('handler')!)}`;
  if (p.has('page')) path += `/${p.get('page')}`;
  return p.has('v') ? `${path}?v=${encodeURIComponent(p.get('v')!)}` : path;
}

/**
 * nei.gtnh.app (and dev.nei.) is the questbook site opened at NEI's item list: its address on the
 * questbook host, or null for any other host.
 */
export function neiRedirect(url: URL): string | null {
  if (!/^(dev\.)?nei\./.test(url.hostname)) return null;
  const to = new URL(url.pathname === '/' ? '/nei' : url.pathname, `https://${url.hostname.replace(/^(dev\.)?nei\./, '$1questbook.')}`);
  to.search = url.search;
  return to.href;
}

/** The site's own pages (src/main.ts openRoute), which are all index.html. */
export const SITE_PAGES = new Set(['recipe', 'usage', 'nei', 'quest', 'line', 'search', 'edits', 'review', 'compare', 'settings']);

export const modeOf = (p: URLSearchParams): Mode => (p.has('quest') ? 'quest' : p.has('recipe') ? 'recipe' : 'usage');
export const dataDirOf = (p: URLSearchParams) => (p.get('v') ? `data/v/${p.get('v')}/` : 'data/latest/');
/** The item's index shard, which says whether it has recipes or uses. */
export const shardPath = (p: URLSearchParams) => `${dataDirOf(p)}nei/index/${shardOf(p.get(modeOf(p))!)}.json`;

/** Each quest's name and the quest lines (tabs) it is in, by short id (no "=" padding). */
export type QuestIndex = Map<string, { name: string; lines: string[] }>;

export function questIndex(book: QuestbookData): QuestIndex {
  const out: QuestIndex = new Map();
  for (const q of Object.values(book.quests)) out.set(q.id.replace(/=+$/, ''), { name: q.name, lines: [] });
  for (const l of book.lines) {
    for (const [id] of l.quests) {
      const e = out.get(id.replace(/=+$/, ''));
      if (e && !e.lines.includes(l.name)) e.lines.push(l.name);
    }
  }
  return out;
}

/** Each NEI tab's name, and how many recipes it has in all (a page shows at least one), by id. */
export type TabIndex = Map<string, { name: string; recipes: number; quest: boolean }>;

export function tabIndex(h: NeiHandlers): TabIndex {
  return new Map(h.handlers.map((x) => [x.id, { name: x.name.trim(), recipes: x.count, quest: x.kind === 'quest' }]));
}

/**
 * Whether the address's tab is one of this version's and its page could exist: no further than the
 * tab's recipe count (the quest tab's recipes are the quests).
 */
export function tabAllows(p: URLSearchParams, tabs: TabIndex | null, quests: () => Promise<number>): Promise<boolean> | boolean {
  if (!p.has('handler')) return true;
  const tab = tabs?.get(p.get('handler')!);
  if (!tab) return false;
  const page = Number(p.get('page') ?? '1');
  if (page <= tab.recipes) return true;
  return tab.quest ? quests().then((n) => page <= n) : false;
}

/** The small line above the title: "GTNH <version> NEI Recipes", "GTNH <version> Questbook". */
export function siteName(mode: Mode, versionLabel: string): string {
  const what = mode === 'quest' ? 'Questbook' : mode === 'recipe' ? 'NEI Recipes' : 'NEI Uses';
  return ['GTNH', versionLabel, what].filter(Boolean).join(' ');
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** Minecraft formatting codes off a name. */
const plain = (s: string) => s.replace(/§./g, '').trim();

/** Open Graph and Twitter card tags, put in the page's head (and its title replaced). No image: a text-only card. */
export function withPreviewTags(
  html: string,
  t: { site: string; title: string; description: string; image?: string; url: string },
): string {
  const title = esc(plain(t.title));
  const description = esc(plain(t.description));
  const tags = [
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${esc(t.site)}" />`,
    `<meta property="og:title" content="${title}" />`,
    ...(description ? [`<meta property="og:description" content="${description}" />`] : []),
    `<meta property="og:url" content="${esc(t.url)}" />`,
    ...(t.image ? [`<meta property="og:image" content="${esc(t.image)}" />`] : []),
    `<meta name="twitter:card" content="${t.image ? 'summary_large_image' : 'summary'}" />`,
  ].join('\n    ');
  return html
    .replace(/<title>[^<]*<\/title>/, `<title>${title} · GTNH Questbook</title>`)
    .replace(/\s*<meta name="description"[^>]*>/, '')
    .replace('</head>', `    ${tags}\n  </head>`);
}
