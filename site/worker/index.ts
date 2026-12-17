// The site's Worker. Files (dist/) are served by Cloudflare without running this; it gets the rest:
// - the site's pages (/quest/<id>, /compare, ...), which are all index.html;
// - recipe pages (/recipe/<item>/<handler>/<page>, /usage/...) get it with Open Graph tags: the
//   window's title, the handler, and a picture of the recipe window;
// - /preview.png?<same query> opens that page in a headless browser (Browser Rendering), takes a
//   screenshot of the recipe window once it has drawn (src/preview.ts) and caches it.

import puppeteer from '@cloudflare/puppeteer';
import { previewParams, pagePath, modeOf, dataDirOf, shardPath, withPreviewTags, SITE_PAGES } from './meta.ts';
import type { NeiIndexShard, NeiHandlers } from '../src/nei/model.ts';

interface Env {
  ASSETS: Fetcher;
  BROWSER: Fetcher;
}

/** The size the site is opened at: GUI scale 2 on 480x440 GUI pixels, the tallest recipe window. */
const VIEWPORT = { width: 960, height: 880 };
/** Link preview crawlers, which get the page once the picture is ready (or after a while). */
const CRAWLER = /bot|crawler|spider|preview|embed|facebookexternalhit|slack|telegram|whatsapp/i;
const CRAWLER_WAIT_MS = 8000;

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === 'GET' || request.method === 'HEAD') {
      if (url.pathname === '/preview.png') return previewImage(url, env, ctx);
      const p = previewParams(url);
      if (p) return recipePage(request, url, p, env, ctx);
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

/** Whether the recipe data knows the item (so made-up addresses don't each start a browser). */
async function hasRecipes(env: Env, url: URL, p: URLSearchParams): Promise<boolean> {
  const shard = await assetJson<NeiIndexShard>(env, url, shardPath(p));
  return !!shard?.[p.get(modeOf(p))!];
}

async function recipePage(request: Request, url: URL, p: URLSearchParams, env: Env, ctx: ExecutionContext) {
  const page = await env.ASSETS.fetch(new URL('/', url.origin));
  if (!page.ok || !(await hasRecipes(env, url, p))) return page;
  const image = new URL(`${url.origin}/preview.png?${p}`);
  // A crawler asks for the picture right after the page, and taking it can be slow: start now, and
  // wait a little, so it's ready (or nearly) by then and the page can have the item's name.
  let shot: Response | null = await caches.default.match(image.href) ?? null;
  if (!shot && CRAWLER.test(request.headers.get('user-agent') ?? '')) {
    const rendering = cachedOrRender(image, p, env, ctx);
    ctx.waitUntil(rendering);
    shot = await Promise.race([rendering, new Promise<null>((r) => setTimeout(() => r(null), CRAWLER_WAIT_MS))]);
  }
  const mode = modeOf(p);
  const title = shot?.headers.get('x-preview-title');
  const handlers = await assetJson<NeiHandlers>(env, url, `${dataDirOf(p)}nei/handlers.json`);
  const handler = handlers?.handlers.find((h) => h.id === p.get('handler'));
  const html = withPreviewTags(await page.text(), {
    title: title ? decodeURIComponent(title) : `NEI ${mode === 'recipe' ? 'Recipes' : 'Uses'}`,
    description: [handler?.name.trim(), p.get('page') && `Page ${p.get('page')}`].filter(Boolean).join(', ') || 'NEI',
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
  if (!p) return new Response('Not a recipe page', { status: 404 });
  const res = await cachedOrRender(new URL(`${url.origin}/preview.png?${p}`), p, env, ctx);
  return res ?? new Response('No preview', { status: 404, headers: { 'cache-control': 'no-store' } });
}

/** The picture from the cache, or taken now (and cached), or null when it can't be. */
async function cachedOrRender(key: URL, p: URLSearchParams, env: Env, ctx: ExecutionContext): Promise<Response | null> {
  const cache = caches.default;
  const hit = await cache.match(key.href);
  if (hit) return hit;
  if (!(await hasRecipes(env, key, p))) return null;
  let shot: { png: Uint8Array; title: string };
  try {
    const path = pagePath(p);
    shot = await render(env, `${key.origin}${path}${path.includes('?') ? '&' : '?'}preview=1`);
  } catch (e) {
    console.error('Preview failed', key.search, e);
    return null;
  }
  // Saved versions never change; the latest daily's recipes can, once a day.
  const res = new Response(shot.png, {
    headers: {
      'content-type': 'image/png',
      'cache-control': `public, max-age=${p.has('v') ? 2592000 : 86400}`,
      // The window's title ("<item> · Recipes"), for the page's tags.
      'x-preview-title': encodeURIComponent(shot.title),
    },
  });
  ctx.waitUntil(cache.put(key.href, res.clone()));
  return res;
}

async function render(env: Env, pageUrl: string): Promise<{ png: Uint8Array; title: string }> {
  const browser = await puppeteer.launch(env.BROWSER);
  try {
    const page = await browser.newPage();
    await page.setViewport(VIEWPORT);
    await page.goto(pageUrl, { waitUntil: 'load', timeout: 20000 });
    const box = await page.waitForFunction(
      () => (globalThis as unknown as { recipePreview?: () => unknown }).recipePreview?.(),
      { timeout: 25000, polling: 100 },
    );
    const clip = (await box.jsonValue()) as { x: number; y: number; width: number; height: number };
    const png = (await page.screenshot({ type: 'png', clip })) as Uint8Array;
    const title = (await page.title()).replace(/ · GTNH Questbook.*$/, '');
    return { png, title };
  } finally {
    await browser.close();
  }
}
