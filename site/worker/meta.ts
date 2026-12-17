// Link previews for recipe pages: which addresses get one, and the tags that name the picture.
// Kept free of Workers types so the tests can run it.

import { shardOf } from '../src/nei/model.ts';

export type Mode = 'recipe' | 'usage';

/**
 * A recipe page's parameters (recipe or usage, handler, page, v) from its path
 * (/recipe/<item>/<handler>/<page>?v=<version>) or, for the picture, the query. Null when the
 * address isn't one (or looks wrong).
 */
export function previewParams(url: URL): URLSearchParams | null {
  const q = url.searchParams;
  const parts = url.pathname.split('/').filter(Boolean).map((s) => {
    try {
      return decodeURIComponent(s);
    } catch {
      return '';
    }
  });
  let mode: Mode | null = null, item: string | null = null, handler: string | null = null, page: string | null = null;
  if (parts[0] === 'recipe' || parts[0] === 'usage') [mode, item, handler, page] = [parts[0], parts[1], parts[2], parts[3]];
  else if (url.pathname === '/preview.png') {
    mode = q.has('recipe') ? 'recipe' : q.has('usage') ? 'usage' : null;
    if (mode) [item, handler, page] = [q.get(mode), q.get('handler'), q.get('page')];
  }
  if (!mode || !item || item.length > 300) return null;
  const out = new URLSearchParams({ [mode]: item });
  if (handler) {
    if (handler.length > 200) return null;
    out.set('handler', handler);
    if (page && /^\d{1,4}$/.test(page) && Number(page) > 1) out.set('page', page);
  }
  const v = q.get('v');
  if (v && /^[\w.+-]{1,40}$/.test(v)) out.set('v', v);
  return out;
}

/** The recipe page's own path, as the site writes it (src/address.ts). */
export function pagePath(p: URLSearchParams): string {
  const enc = (s: string) => encodeURIComponent(s).replace(/%3A/g, ':').replace(/%40/g, '@');
  const mode = modeOf(p);
  let path = `/${mode}/${enc(p.get(mode)!)}`;
  if (p.has('handler')) path += `/${enc(p.get('handler')!)}`;
  if (p.has('page')) path += `/${p.get('page')}`;
  return p.has('v') ? `${path}?v=${encodeURIComponent(p.get('v')!)}` : path;
}

/** The site's own pages (src/main.ts openRoute), which are all index.html. */
export const SITE_PAGES = new Set(['recipe', 'usage', 'nei', 'quest', 'line', 'search', 'edits', 'review', 'compare', 'settings']);

export const modeOf = (p: URLSearchParams): Mode => (p.has('recipe') ? 'recipe' : 'usage');
export const dataDirOf = (p: URLSearchParams) => (p.get('v') ? `data/v/${p.get('v')}/` : 'data/latest/');
/** The item's index shard, which says whether it has recipes or uses. */
export const shardPath = (p: URLSearchParams) => `${dataDirOf(p)}nei/index/${shardOf(p.get(modeOf(p))!)}.json`;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** Minecraft formatting codes off a name. */
const plain = (s: string) => s.replace(/§./g, '').trim();

/** Open Graph and Twitter card tags, put in the page's head (and its title replaced). */
export function withPreviewTags(html: string, t: { title: string; description: string; image: string; url: string }): string {
  const title = esc(plain(t.title));
  const tags = [
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="GTNH Questbook" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${esc(plain(t.description))}" />`,
    `<meta property="og:url" content="${esc(t.url)}" />`,
    `<meta property="og:image" content="${esc(t.image)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
  ].join('\n    ');
  return html
    .replace(/<title>[^<]*<\/title>/, `<title>${title} · GTNH Questbook</title>`)
    .replace('</head>', `    ${tags}\n  </head>`);
}
