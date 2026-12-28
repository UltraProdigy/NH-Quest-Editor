// The site's Worker. Files (dist/) are served by Cloudflare without running this; it gets the rest:
// - nei.gtnh.app and the books' hosts (src/routes.ts HOSTS), which send people to the same page under the questbook's;
// - the site's pages (/quest/<id>, /compare, ...; src/routes.ts), which are all index.html;
// - recipe and quest pages (/recipe/<item>/<handler>/<page>, /usage/..., /quest/<id>) get it with
//   Open Graph tags: the name, the NEI tab or quest line, and a picture of the window;
// - guide pages (/guide/...) get tags too, but only for link-preview apps, with a picture of the page's own;
//   the Thaumonomicon's (/thaumonomicon/...) and the Lexica Botania's (/lexica/...) likewise, without a picture;
// - /preview.png?<same query> opens that page in a headless browser (Browser Rendering), takes a
//   screenshot of the window once it has drawn (src/preview.ts) and keeps it in R2 (previews.ts).
//   Only link-preview apps start a render, and only while the month's render budget lasts.
// Saved versions with a manifest in data/versions.json are read from data.gtnh.app, not the site's files.

import puppeteer from '@cloudflare/puppeteer';
import {
  keepNoMiss, previewParams, pagePath, modeOf, dataDirOf, shardPath, withPreviewTags, questIndex, siteName, tabIndex, tabAllows, guidePageOf, GUIDE_DIR,
  thaumPageOf, thaumTags, THAUM_DIR, lexicaPageOf, lexicaTags, LEXICA_DIR, lexicaBlocks, STRUCTURE_TABS, structurePages, structurePreview,
  type QuestIndex, type TabIndex, type GuidePreviews, type ThaumPreviews, type LexicaPreviews, type StructureList,
} from './meta.ts';
import {
  isLinkPreviewer, previewsIn, storedPicture, storedPictureBody, storePicture, cacheSeconds, previewKey, capOf, overCap, readCount, addRender,
  type Bucket, type Picture,
} from './previews.ts';
import { hostRedirect, matchPath, recipeOfPage, ROUTES, type RouteTable } from '../src/routes.ts';
import { isDevHost } from '../src/devHost.ts';
import { isManifest, remoteUrl, savedPath, type VersionManifest } from '../src/lib/versionData.ts';
import type { NeiIndexShard, NeiHandlers } from '../src/nei/model.ts';
import type { QuestbookData } from '../src/lib/model.ts';

interface Env {
  ASSETS: Fetcher;
  BROWSER: Fetcher;
  DATA: R2Bucket;
  PREVIEW_CAP_RENDERS?: string;
  PREVIEW_CAP_HOURS?: string;
  /** The bucket folder for the pictures and render count; the dev site has its own. */
  PREVIEW_ROOT?: string;
  /** Set on the dev site, to keep search engines off it. */
  NOINDEX?: string;
}

const bucket = (env: Env) => previewsIn(env.DATA as unknown as Bucket, env.PREVIEW_ROOT);

/**
 * The size the site is opened at, at GUI scale 2: 480x440 GUI pixels for recipes, room for the
 * tallest recipe window (the picture is cut to the window, sized to its page: src/previewSize.ts);
 * a 16:9 screen for quests, whose window fills it.
 */
const VIEWPORT = { recipe: { width: 960, height: 880 }, quest: { width: 1280, height: 720 } };
/** How long a link-preview app's page request waits for a new picture. */
const CRAWLER_WAIT_MS = 8000;

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const res = keepNoMiss(await respond(request, env, ctx));
    if (!env.NOINDEX) return res;
    const out = new Response(res.body, res);
    out.headers.set('x-robots-tag', 'noindex');
    return out;
  },
} satisfies ExportedHandler<Env>;

async function respond(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  // Pictures already posted keep loading where they were made.
  const moved = url.pathname === '/preview.png' ? null : hostRedirect(url);
  if (moved) {
    // Browsers keep a 301 for a day only, so it can still be changed; dev's are never kept.
    const dev = isDevHost(url.hostname);
    return new Response(null, { status: dev ? 302 : 301, headers: { location: moved, ...(dev ? {} : { 'cache-control': 'max-age=86400' }) } });
  }
  if (request.method === 'GET' || request.method === 'HEAD') {
    if (url.pathname === '/preview.png') return previewImage(request, url, env, ctx);
    const p = previewParams(url);
    if (p) return previewPage(request, url, p, env, ctx);
    const previewer = isLinkPreviewer(request.headers.get('user-agent'));
    const guide = previewer ? guidePageOf(url) : null;
    if (guide) return guidePreview(request, url, guide, env);
    const thaum = previewer ? thaumPageOf(url) : null;
    if (thaum) return bookPreview(request, url, env, 'thaumonomicon', thaums, THAUM_DIR, (all) => thaumTags(all, thaum));
    const lexica = previewer ? lexicaPageOf(url) : null;
    if (lexica) {
      return bookPreview(request, url, env, 'lexica', lexicas, LEXICA_DIR, (all) => lexicaTags(all, lexica), ctx, async (all) => {
        const blocks = lexicaBlocks(all, lexica);
        return blocks && structurePreview(await structuresOf(env, url, new URLSearchParams()), blocks);
      });
    }
    const at = matchPath(url.pathname);
    if (at?.page && (!(ROUTES as RouteTable)[at.page].dev || isDevHost(url.hostname))) return env.ASSETS.fetch(new URL('/', url.origin));
  }
  return env.ASSETS.fetch(request);
}

type VersionList = { versions: { id: string; label: string; manifest?: string }[] };

// Manifests and objects never change once uploaded; a miss or error is kept only briefly. Browsers
// get CORS headers from a zone rule on data.gtnh.app, so the cached copy doesn't need them.
const fromR2 = (href: string) =>
  fetch(href, { cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 31536000, '404': 60, '500-599': -1 } } });

const manifests = new Map<string, Promise<VersionManifest | null>>();
function manifestOf(href: string): Promise<VersionManifest | null> {
  let p = manifests.get(href);
  if (!p) {
    p = fromR2(href)
      .then(async (r) => (r.ok ? ((await r.json()) as unknown) : null))
      .then((m) => (isManifest(m) ? m : null))
      .catch(() => null);
    void p.then((m) => m || manifests.delete(href));
    manifests.set(href, p);
  }
  return p;
}

// versions.json is part of this Worker version's files, so it's read once per instance.
let versionList: Promise<VersionList | null> | undefined;
function versionsOf(env: Env, url: URL): Promise<VersionList | null> {
  if (!versionList) {
    versionList = env.ASSETS.fetch(new URL('/data/versions.json', url.origin))
      .then(async (r) => (r.ok ? ((await r.json()) as VersionList) : null))
      .catch(() => null);
    void versionList.then((l) => l || (versionList = undefined));
  }
  return versionList;
}

/** A file of the site, or of a saved version kept in R2 (by its data/v/<id>/ path). */
async function asset(env: Env, url: URL, path: string): Promise<Response> {
  const saved = savedPath(path);
  const href = saved && (await versionsOf(env, url))?.versions.find((v) => v.id === saved.id)?.manifest;
  if (href) {
    const m = await manifestOf(href);
    if (!m) return new Response(`File list of ${saved.id} unavailable`, { status: 502 });
    const to = remoteUrl(new URL(href).origin, m, saved.path);
    return to ? fromR2(to) : new Response('Not found', { status: 404 });
  }
  return env.ASSETS.fetch(new URL(`/${path}`, url.origin));
}

async function assetJson<T>(env: Env, url: URL, path: string): Promise<T | null> {
  const r = await asset(env, url, path);
  return r.ok ? ((await r.json()) as T) : null;
}

// The questbook is a few megabytes and the NEI tab list ~800 KB: each Worker instance reads
// them once per version (and the latest daily's again after a while) and keeps only what it needs.
const CACHE_TTL_MS = 10 * 60 * 1000;
type VersionCache<T> = Map<string, { at: number; value: Promise<T | null> }>;

function perVersion<T>(cache: VersionCache<T>, p: URLSearchParams, load: (dir: string) => Promise<T | null>): Promise<T | null> {
  const dir = dataDirOf(p);
  const hit = cache.get(dir);
  if (hit && (p.has('v') || Date.now() - hit.at < CACHE_TTL_MS)) return hit.value;
  const value = load(dir).catch(() => null);
  cache.set(dir, { at: Date.now(), value });
  void value.then((v) => {
    if (!v) cache.delete(dir);
  });
  return value;
}

const quests: VersionCache<QuestIndex> = new Map();
const questsOf = (env: Env, url: URL, p: URLSearchParams) =>
  perVersion(quests, p, async (dir) => {
    const b = await assetJson<QuestbookData>(env, url, `${dir}questbook.json`);
    return b ? questIndex(b) : null;
  });

const tabs: VersionCache<TabIndex> = new Map();
const tabsOf = (env: Env, url: URL, p: URLSearchParams) =>
  perVersion(tabs, p, async (dir) => {
    const h = await assetJson<NeiHandlers>(env, url, `${dir}nei/handlers.json`);
    return h ? tabIndex(h) : null;
  });

const guides: VersionCache<GuidePreviews> = new Map();

/** A guide page with tags, from the site's own files alone: no render, nothing from R2. */
async function guidePreview(request: Request, url: URL, id: string, env: Env): Promise<Response> {
  const page = await env.ASSETS.fetch(new URL('/', url.origin));
  const none = new URLSearchParams();
  const all = await perVersion(guides, none, () => assetJson<GuidePreviews>(env, url, `${GUIDE_DIR}previews.json`));
  if (!page.ok || !all || !Object.hasOwn(all, id)) return page;
  const [title, description, picture, width = 0] = all[id];
  return tagged(request, page, {
    site: siteName('guide', await versionLabel(env, url, none)),
    title: title || 'GuideNH',
    description,
    image: picture && new URL(`/${GUIDE_DIR}${picture}`, url.origin).href,
    small: width < 300,
    url: url.href,
  });
}

const thaums: VersionCache<ThaumPreviews> = new Map();
const lexicas: VersionCache<LexicaPreviews> = new Map();

/**
 * A Thaumonomicon or Lexica Botania page with tags; the page as it is when the book's file is missing or broken. A page
 * with a structure in NEI gets the picture of its multiblock tab.
 */
async function bookPreview<T>(
  request: Request, url: URL, env: Env, book: 'thaumonomicon' | 'lexica', cache: VersionCache<T>, dir: string, tagsOf: (all: T | null) => { title: string; description: string } | null,
  ctx?: ExecutionContext, pictureOf?: (all: T | null) => Promise<URLSearchParams | null>,
): Promise<Response> {
  const page = await env.ASSETS.fetch(new URL('/', url.origin));
  const none = new URLSearchParams();
  const all = page.ok ? await perVersion(cache, none, () => assetJson<T>(env, url, `${dir}previews.json`)) : null;
  const tags = page.ok ? tagsOf(all) : null;
  if (!tags) return page;
  const q = ctx && pictureOf ? await pictureOf(all).catch(() => null) : null;
  const image = q && (await pictureFor(q, env, url, ctx!)) ? `${url.origin}/preview.png?${q}` : undefined;
  return tagged(request, page, { site: siteName(book, await versionLabel(env, url, none)), ...tags, image, url: url.href });
}

/** Whether a link-preview app gets a picture for these parameters: stored, or taken now (waiting a little for it). */
async function pictureFor(p: URLSearchParams, env: Env, url: URL, ctx: ExecutionContext): Promise<boolean> {
  if (!(await exists(env, url, p))) return false;
  if (await storedPicture(bucket(env), p, new Date()).catch(() => null)) return true;
  const rendering = storedOrRender(p, env, url.origin);
  ctx.waitUntil(rendering);
  const result = await Promise.race([rendering, new Promise<'wait'>((r) => setTimeout(() => r('wait'), CRAWLER_WAIT_MS))]);
  return result !== null;
}

const structureLists: VersionCache<StructureList> = new Map();
const structuresOf = (env: Env, url: URL, p: URLSearchParams) =>
  p.has('v') ? Promise.resolve(null) : perVersion(structureLists, p, (dir) => assetJson<StructureList>(env, url, `${dir}structures/index.json`));
const structureUses: VersionCache<Record<string, number[]>> = new Map();
const structureUsesOf = (env: Env, url: URL, p: URLSearchParams) =>
  perVersion(structureUses, p, async (dir) => {
    const uses = (await structuresOf(env, url, p))?.uses;
    return uses ? assetJson<Record<string, number[]>>(env, url, `${dir}structures/${uses}`) : null;
  });

async function tagged(request: Request, page: Response, tags: Parameters<typeof withPreviewTags>[1]): Promise<Response> {
  const html = withPreviewTags(await page.text(), tags);
  const headers = new Headers(page.headers);
  headers.delete('content-length');
  headers.delete('etag');
  headers.set('cache-control', 'public, max-age=600');
  return new Response(request.method === 'HEAD' ? null : html, { status: 200, headers });
}

/**
 * Whether the data knows the quest, or the item and its tab and page, so made-up addresses never
 * start a browser or read R2. Reads only the site's own files (free).
 */
async function exists(env: Env, url: URL, p: URLSearchParams): Promise<boolean> {
  const mode = modeOf(p);
  if (mode === 'quest') return !!(await questsOf(env, url, p))?.has(p.get('quest')!);
  if (STRUCTURE_TABS.includes(p.get('handler') ?? '')) {
    const n = structurePages(p, await structuresOf(env, url, p), mode === 'usage' ? await structureUsesOf(env, url, p) : null);
    return Number(p.get('page') ?? '1') <= n;
  }
  const shard = await assetJson<NeiIndexShard>(env, url, shardPath(p));
  if (!shard?.[p.get(mode)!]) return false;
  return tabAllows(p, p.has('handler') ? await tabsOf(env, url, p) : null, async () => (await questsOf(env, url, p))?.size ?? 0);
}

async function versionLabel(env: Env, url: URL, p: URLSearchParams): Promise<string> {
  const id = p.get('v') ?? 'latest';
  const list = await versionsOf(env, url);
  return list?.versions.find((v) => v.id === id)?.label ?? (p.get('v') || '');
}

async function previewPage(request: Request, url: URL, p: URLSearchParams, env: Env, ctx: ExecutionContext) {
  const page = await env.ASSETS.fetch(new URL('/', url.origin));
  if (!page.ok || !(await exists(env, url, p))) return page;
  const mode = modeOf(p);
  const image = new URL(`${url.origin}/preview.png?${p}`);
  // A link-preview app asks for the picture right after the page, and taking it can be slow: start
  // now, and wait a little, so it's ready (or nearly) by then and the page can name what it shows.
  // Other visitors never start a render or read R2; their page names what the data alone can.
  let shot: Picture | null = null;
  let hasImage = true;
  if (isLinkPreviewer(request.headers.get('user-agent'))) {
    shot = await storedPicture(bucket(env), p, new Date()).catch(() => null);
    if (!shot) {
      const rendering = storedOrRender(p, env, url.origin);
      ctx.waitUntil(rendering);
      const result = await Promise.race([rendering, new Promise<'wait'>((r) => setTimeout(() => r('wait'), CRAWLER_WAIT_MS))]);
      // Past the month's budget (or a failed render) the card goes out without a picture.
      if (result === null) hasImage = false;
      else if (result !== 'wait') shot = result.picture;
    }
  }
  const header = (name: 'title' | 'label') => shot?.[name] ?? '';
  let title: string, description: string;
  if (mode === 'quest') {
    // The quest's name, and under it the quest lines it is in.
    const q = (await questsOf(env, url, p))?.get(p.get('quest')!);
    title = q?.name ?? 'Quest';
    description = q?.lines.join(', ') ?? '';
  } else {
    // The item's name, and under it the tab shown. The address names the tab only when it isn't
    // the first one, so the picture's page says which it drew.
    let tab = header('label');
    if (!tab && p.has('handler')) tab = STRUCTURE_TABS.includes(p.get('handler')!) ? 'Multiblock Structure' : (await tabsOf(env, url, p))?.get(p.get('handler')!)?.name ?? '';
    title = header('title') || (mode === 'recipe' ? 'Recipes' : 'Uses');
    const pg = p.get('page');
    description = [tab, pg && recipeOfPage(pg) === undefined && `Page ${pg}`].filter(Boolean).join(', ');
  }
  return tagged(request, page, {
    site: siteName(mode, await versionLabel(env, url, p)),
    title,
    description,
    image: hasImage ? image.href : undefined,
    url: url.href,
  });
}

async function previewImage(request: Request, url: URL, env: Env, ctx: ExecutionContext): Promise<Response> {
  const p = previewParams(url);
  if (!p) return new Response('Not a preview page', { status: 404 });
  const key = new URL(`${url.origin}/preview.png?${p}`).href;
  const hit = await caches.default.match(key);
  if (hit) return hit;
  if (!(await exists(env, url, p))) return new Response('No preview', { status: 404, headers: { 'cache-control': 'no-store' } });
  const now = new Date();
  let stored = await storedPictureBody(bucket(env), p, now).catch(() => null);
  if (!stored && isLinkPreviewer(request.headers.get('user-agent'))) {
    const r = await storedOrRender(p, env, url.origin);
    if (r) stored = r;
  }
  if (!stored) return new Response('No preview', { status: 404, headers: { 'cache-control': 'no-store' } });
  const res = new Response(stored.png, {
    headers: { 'content-type': 'image/png', 'cache-control': `public, max-age=${cacheSeconds(p, stored.picture.uploaded, now)}` },
  });
  ctx.waitUntil(caches.default.put(key, res.clone()));
  return res;
}

// The page and its picture arrive together; one render serves both.
const inFlight = new Map<string, Promise<{ png: ArrayBuffer; picture: Picture } | null>>();

/** The stored picture, or one taken now (and stored), or null when it can't be or the month's budget is spent. */
function storedOrRender(p: URLSearchParams, env: Env, origin: string) {
  const id = previewKey(p);
  let job = inFlight.get(id);
  if (!job) {
    job = takeAndStore(p, env, origin)
      .catch((e) => {
        console.error('Preview store failed', p.toString(), e);
        return null;
      })
      .finally(() => inFlight.delete(id));
    inFlight.set(id, job);
  }
  return job;
}

async function takeAndStore(p: URLSearchParams, env: Env, origin: string): Promise<{ png: ArrayBuffer; picture: Picture } | null> {
  if (!(await exists(env, new URL(origin), p))) return null;
  const now = new Date();
  const stored = await storedPictureBody(bucket(env), p, now);
  if (stored) return stored;
  if (overCap(await readCount(bucket(env), now), capOf(env))) {
    console.warn('Preview budget spent this month', p.toString());
    return null;
  }
  const started = Date.now();
  let shot: { png: Uint8Array; title: string; label: string } | null = null;
  try {
    const path = pagePath(p);
    const viewport = modeOf(p) === 'quest' ? VIEWPORT.quest : VIEWPORT.recipe;
    shot = await render(env, `${origin}${path}${path.includes('?') ? '&' : '?'}preview=1`, viewport);
  } catch (e) {
    console.error('Preview failed', p.toString(), e);
  }
  // Failed renders spent browser time too.
  await addRender(bucket(env), now, Date.now() - started).catch((e) => console.error('Render count failed', e));
  if (!shot) return null;
  await storePicture(bucket(env), p, shot.png, shot.title, shot.label).catch((e) => console.error('Preview not stored', e));
  const png = shot.png.slice().buffer as ArrayBuffer;
  return { png, picture: { title: shot.title, label: shot.label, uploaded: now } };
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
