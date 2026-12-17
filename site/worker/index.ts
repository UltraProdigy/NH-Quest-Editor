// The site's Worker. Files (dist/) are served by Cloudflare without running this; it gets the rest:
// - nei.gtnh.app, which sends people to the questbook's NEI item list (or the same page there);
// - the site's pages (/quest/<id>, /compare, ...), which are all index.html;
// - recipe and quest pages (/recipe/<item>/<handler>/<page>, /usage/..., /quest/<id>) get it with
//   Open Graph tags: the name, the NEI tab or quest line, and a picture of the window;
// - /preview.png?<same query> opens that page in a headless browser (Browser Rendering), takes a
//   screenshot of the window once it has drawn (src/preview.ts) and caches it.

import puppeteer from '@cloudflare/puppeteer';
import {
  previewParams, neiRedirect, pagePath, modeOf, dataDirOf, shardPath, withPreviewTags, questIndex, siteName, SITE_PAGES,
  type QuestIndex,
} from './meta.ts';
import type { NeiIndexShard, NeiHandlers } from '../src/nei/model.ts';
import type { QuestbookData } from '../src/lib/model.ts';

interface Env {
  ASSETS: Fetcher;
  BROWSER: Fetcher;
}

/**
 * The size the site is opened at, at GUI scale 2: 480x440 GUI pixels for recipes (the tallest
 * recipe window); a 16:9 screen for quests, whose window fills it.
 */
const VIEWPORT = { recipe: { width: 960, height: 880 }, quest: { width: 1280, height: 720 } };
/** Link preview crawlers, which get the page once the picture is ready (or after a while). */
const CRAWLER = /bot|crawler|spider|preview|embed|facebookexternalhit|slack|telegram|whatsapp/i;
const CRAWLER_WAIT_MS = 8000;

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const nei = neiRedirect(url);
    if (nei) return Response.redirect(nei, 302);
    if (request.method === 'GET' || request.method === 'HEAD') {
      if (url.pathname === '/preview.png') return previewImage(url, env, ctx);
      const p = previewParams(url);
      if (p) return previewPage(request, url, p, env, ctx);
      if (SITE_PAGES.has(url.pathname.split('/')[1])) return env.ASSETS.fetch(new URL('/', url.origin));
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;

const asset = (env: Env, url: URL, path: string) => env.ASSETS.fetch(new URL(`/${path}`, url.origin));

async function assetJson<T>(env: Env, url: URL, path: string): Promise<T | null> {
  const r = await asset(env, url, path);
  return r.ok ? ((await r.json()) as T) : null;
}

// The questbook is a few megabytes: each Worker instance reads it once per version (and the
// latest daily's again after a while) and keeps only names and quest lines.
const quests = new Map<string, { at: number; index: Promise<QuestIndex | null> }>();
const QUESTS_TTL_MS = 10 * 60 * 1000;

function questsOf(env: Env, url: URL, p: URLSearchParams): Promise<QuestIndex | null> {
  const dir = dataDirOf(p);
  const hit = quests.get(dir);
  if (hit && (p.has('v') || Date.now() - hit.at < QUESTS_TTL_MS)) return hit.index;
  const index = assetJson<QuestbookData>(env, url, `${dir}questbook.json`)
    .then((b) => (b ? questIndex(b) : null))
    .catch(() => null);
  quests.set(dir, { at: Date.now(), index });
  void index.then((i) => {
    if (!i) quests.delete(dir);
  });
  return index;
}

/** Whether the data knows the quest or item (so made-up addresses don't each start a browser). */
async function exists(env: Env, url: URL, p: URLSearchParams): Promise<boolean> {
  const mode = modeOf(p);
  if (mode === 'quest') return !!(await questsOf(env, url, p))?.has(p.get('quest')!);
  const shard = await assetJson<NeiIndexShard>(env, url, shardPath(p));
  return !!shard?.[p.get(mode)!];
}

async function versionLabel(env: Env, url: URL, p: URLSearchParams): Promise<string> {
  const id = p.get('v') ?? 'latest';
  const list = await assetJson<{ versions: { id: string; label: string }[] }>(env, url, 'data/versions.json');
  return list?.versions.find((v) => v.id === id)?.label ?? (p.get('v') || '');
}

async function previewPage(request: Request, url: URL, p: URLSearchParams, env: Env, ctx: ExecutionContext) {
  const page = await env.ASSETS.fetch(new URL('/', url.origin));
  if (!page.ok || !(await exists(env, url, p))) return page;
  const mode = modeOf(p);
  const image = new URL(`${url.origin}/preview.png?${p}`);
  // A crawler asks for the picture right after the page, and taking it can be slow: start now, and
  // wait a little, so it's ready (or nearly) by then and the page can name what it shows.
  let shot = await cached(image);
  if (!shot && CRAWLER.test(request.headers.get('user-agent') ?? '')) {
    const rendering = cachedOrRender(image, p, env, ctx);
    ctx.waitUntil(rendering);
    shot = await Promise.race([rendering, new Promise<null>((r) => setTimeout(() => r(null), CRAWLER_WAIT_MS))]);
  }
  const header = (name: string) => {
    const v = shot?.headers.get(name);
    return v ? decodeURIComponent(v) : '';
  };
  let title: string, description: string;
  if (mode === 'quest') {
    // The quest's name, and under it the quest lines it is in.
    const q = (await questsOf(env, url, p))?.get(p.get('quest')!);
    title = q?.name ?? 'Quest';
    description = q?.lines.join(', ') ?? '';
  } else {
    // The item's name, and under it the tab shown. The address names the tab only when it isn't
    // the first one, so the picture's page says which it drew.
    let tab = header('x-preview-label');
    if (!tab && p.has('handler')) {
      const handlers = await assetJson<NeiHandlers>(env, url, `${dataDirOf(p)}nei/handlers.json`);
      tab = handlers?.handlers.find((h) => h.id === p.get('handler'))?.name.trim() ?? '';
    }
    title = header('x-preview-title') || (mode === 'recipe' ? 'Recipes' : 'Uses');
    description = [tab, p.get('page') && `Page ${p.get('page')}`].filter(Boolean).join(', ');
  }
  const html = withPreviewTags(await page.text(), {
    site: siteName(mode, await versionLabel(env, url, p)),
    title,
    description,
    image: image.href,
    url: url.href,
  });
  const headers = new Headers(page.headers);
  headers.delete('content-length');
  headers.delete('etag');
  headers.set('cache-control', 'public, max-age=600');
  return new Response(request.method === 'HEAD' ? null : html, { status: 200, headers });
}

async function previewImage(url: URL, env: Env, ctx: ExecutionContext): Promise<Response> {
  const p = previewParams(url);
  if (!p) return new Response('Not a preview page', { status: 404 });
  const res = await cachedOrRender(new URL(`${url.origin}/preview.png?${p}`), p, env, ctx);
  return res ?? new Response('No preview', { status: 404, headers: { 'cache-control': 'no-store' } });
}

/** The cached picture. Ones taken before pictures said their NEI tab are taken again. */
async function cached(key: URL): Promise<Response | null> {
  const hit = await caches.default.match(key.href);
  return hit?.headers.has('x-preview-label') ? hit : null;
}

/** The picture from the cache, or taken now (and cached), or null when it can't be. */
async function cachedOrRender(key: URL, p: URLSearchParams, env: Env, ctx: ExecutionContext): Promise<Response | null> {
  const hit = await cached(key);
  if (hit) return hit;
  if (!(await exists(env, key, p))) return null;
  let shot: { png: Uint8Array; title: string; label: string };
  try {
    const path = pagePath(p);
    const viewport = modeOf(p) === 'quest' ? VIEWPORT.quest : VIEWPORT.recipe;
    shot = await render(env, `${key.origin}${path}${path.includes('?') ? '&' : '?'}preview=1`, viewport);
  } catch (e) {
    console.error('Preview failed', key.search, e);
    return null;
  }
  // Saved versions never change; the latest daily's data can, once a day.
  const res = new Response(shot.png, {
    headers: {
      'content-type': 'image/png',
      'cache-control': `public, max-age=${p.has('v') ? 2592000 : 86400}`,
      // The window's title ("<item> · Recipes") and the NEI tab it shows, for the page's tags.
      'x-preview-title': encodeURIComponent(shot.title),
      'x-preview-label': encodeURIComponent(shot.label),
    },
  });
  ctx.waitUntil(caches.default.put(key.href, res.clone()));
  return res;
}

async function render(
  env: Env, pageUrl: string, viewport: { width: number; height: number },
): Promise<{ png: Uint8Array; title: string; label: string }> {
  const browser = await puppeteer.launch(env.BROWSER);
  try {
    const page = await browser.newPage();
    await page.setViewport(viewport);
    await page.goto(pageUrl, { waitUntil: 'load', timeout: 20000 });
    const box = await page.waitForFunction(
      () => (globalThis as unknown as { linkPreview?: () => unknown }).linkPreview?.(),
      { timeout: 25000, polling: 100 },
    );
    const { label, ...clip } = (await box.jsonValue()) as { x: number; y: number; width: number; height: number; label: string };
    const png = (await page.screenshot({ type: 'png', clip })) as Uint8Array;
    const title = (await page.title()).replace(/ · GTNH Questbook.*$/, '');
    return { png, title, label };
  } finally {
    await browser.close();
  }
}
