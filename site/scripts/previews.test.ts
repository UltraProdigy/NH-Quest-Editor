import { test } from 'node:test';
import assert from 'node:assert/strict';
import { previewParams, withPreviewTags, tabIndex, tabAllows } from '../worker/meta.ts';
import { shardOf, type NeiHandlers } from '../src/nei/model.ts';
import {
  isLinkPreviewer, previewKey, isFresh, cacheSeconds, storedPicture, storedPictureBody, storePicture,
  capOf, overCap, countKey, readCount, addRender, DEFAULT_CAP,
  type Bucket, type StoredBody, type PutOptions,
} from '../worker/previews.ts';

/** An in-memory R2 bucket with etags and conditional puts. */
class FakeBucket implements Bucket {
  objects = new Map<string, { data: Uint8Array; etag: string; uploaded: Date; customMetadata?: Record<string, string> }>();
  now = new Date('2026-12-17T12:00:00Z');
  puts = 0;
  reads = 0;
  failNextConditional = 0;
  private n = 0;

  async get(key: string): Promise<StoredBody | null> {
    this.reads++;
    const o = this.objects.get(key);
    if (!o) return null;
    return {
      ...o,
      arrayBuffer: async () => o.data.slice().buffer as ArrayBuffer,
      text: async () => new TextDecoder().decode(o.data),
    };
  }
  async head(key: string) {
    this.reads++;
    const o = this.objects.get(key);
    return o ? { etag: o.etag, uploaded: o.uploaded, customMetadata: o.customMetadata } : null;
  }
  async put(key: string, value: ArrayBuffer | Uint8Array | string, options?: PutOptions) {
    this.puts++;
    const cur = this.objects.get(key);
    if (options?.onlyIf?.etagMatches !== undefined) {
      if (this.failNextConditional > 0) {
        this.failNextConditional--;
        return null;
      }
      if (cur?.etag !== options.onlyIf.etagMatches) return null;
    }
    const data = typeof value === 'string' ? new TextEncoder().encode(value) : new Uint8Array(value);
    const o = { data, etag: `e${++this.n}`, uploaded: new Date(this.now), customMetadata: options?.customMetadata };
    this.objects.set(key, o);
    return o;
  }
}

const params = (u: string) => previewParams(new URL(u, 'https://questbook.gtnh.app'))!;

test('only link-preview apps count as crawlers', () => {
  for (const ua of [
    'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)',
    'Twitterbot/1.0',
    'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
    'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)',
    'Slack-ImgProxy (+https://api.slack.com/robots)',
    'TelegramBot (like TwitterBot)',
    'WhatsApp/2.23.20.0 A',
    'Mozilla/5.0 (Windows NT 6.1; WOW64) SkypeUriPreview Preview/0.5',
    'Bluesky Cardyb/1.1',
    'http.rb/5.1.1 (Mastodon/4.2.0; +https://mastodon.social/)',
    'Mozilla/5.0 (compatible; redditbot/1.0; +http://www.reddit.com/feedback)',
  ]) assert.ok(isLinkPreviewer(ua), ua);
  for (const ua of [
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
    'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
    'Googlebot-Image/1.0',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Line/14.0',
    '',
  ]) assert.ok(!isLinkPreviewer(ua), ua);
  assert.ok(!isLinkPreviewer(null));
});

test('pictures are keyed by version and page', () => {
  assert.equal(previewKey(params('/recipe/gregtech:gt.metaitem.01@32702/gt.recipe.assembler/3?v=2.9.3')),
    'previews/2.9.3/recipe/gregtech%3Agt.metaitem.01%4032702/gt.recipe.assembler/3.png');
  assert.equal(previewKey(params('/recipe/minecraft:stone/smelting')), 'previews/latest/recipe/minecraft%3Astone/smelting/1.png');
  assert.equal(previewKey(params('/usage/fluid%3Awater')), 'previews/latest/usage/fluid%3Awater.png');
  assert.equal(previewKey(params('/quest/a%2Bb%2Fc?v=2.9.2')), 'previews/2.9.2/quest/a%2Bb%2Fc.png');
});

test('latest pictures expire after a day, saved-version ones never', () => {
  const now = new Date('2026-12-17T12:00:00Z');
  const hoursAgo = (h: number) => new Date(now.getTime() - h * 3600_000);
  const latest = params('/usage/fluid%3Awater');
  const saved = params('/usage/fluid%3Awater?v=2.9.3');
  assert.ok(isFresh(latest, hoursAgo(23), now));
  assert.ok(!isFresh(latest, hoursAgo(24), now));
  assert.ok(isFresh(saved, hoursAgo(24 * 400), now));
  assert.equal(cacheSeconds(latest, hoursAgo(20), now), 4 * 3600);
  assert.equal(cacheSeconds(latest, hoursAgo(30), now), 60);
  assert.equal(cacheSeconds(saved, hoursAgo(1), now), 2592000);
});

test('stored pictures are found until they expire', async () => {
  const b = new FakeBucket();
  const latest = params('/recipe/minecraft:stone/smelting');
  const saved = params('/recipe/minecraft:stone/smelting?v=2.9.3');
  assert.equal(await storedPicture(b, latest, b.now), null);
  await storePicture(b, latest, new Uint8Array([1, 2, 3]), 'Stone · Recipes', 'Furnace');
  await storePicture(b, saved, new Uint8Array([4]), 'Stone · Recipes', 'Furnace');
  assert.deepEqual(await storedPicture(b, latest, b.now), { title: 'Stone · Recipes', label: 'Furnace', uploaded: b.now });
  const body = await storedPictureBody(b, latest, b.now);
  assert.deepEqual([...new Uint8Array(body!.png)], [1, 2, 3]);
  const nextDay = new Date(b.now.getTime() + 25 * 3600_000);
  assert.equal(await storedPicture(b, latest, nextDay), null);
  assert.equal(await storedPictureBody(b, latest, nextDay), null);
  assert.ok(await storedPicture(b, saved, nextDay));
});

test('the cap comes from the vars, with defaults', () => {
  assert.deepEqual(capOf({}), DEFAULT_CAP);
  assert.deepEqual(DEFAULT_CAP, { renders: 5000, hours: 6 });
  assert.deepEqual(capOf({ PREVIEW_CAP_RENDERS: '100', PREVIEW_CAP_HOURS: '0.5' }), { renders: 100, hours: 0.5 });
  assert.deepEqual(capOf({ PREVIEW_CAP_RENDERS: 'lots', PREVIEW_CAP_HOURS: '' }), DEFAULT_CAP);
  assert.deepEqual(capOf({ PREVIEW_CAP_RENDERS: '0' }), { renders: 0, hours: 6 });
});

test('past either limit the month is over the cap', () => {
  const cap = { renders: 5000, hours: 6 };
  assert.ok(!overCap({ renders: 0, ms: 0 }, cap));
  assert.ok(!overCap({ renders: 4999, ms: 6 * 3600_000 - 1 }, cap));
  assert.ok(overCap({ renders: 5000, ms: 0 }, cap));
  assert.ok(overCap({ renders: 10, ms: 6 * 3600_000 }, cap));
  assert.ok(overCap({ renders: 0, ms: 0 }, { renders: 0, hours: 6 }));
});

test('renders are counted per month in one small object', async () => {
  const b = new FakeBucket();
  const dec = new Date('2026-12-31T23:59:00Z');
  const jan = new Date('2027-01-01T00:01:00Z');
  assert.equal(countKey(dec), 'previews/_renders/2026-12.json');
  assert.deepEqual(await readCount(b, dec), { renders: 0, ms: 0 });
  await addRender(b, dec, 4000.4);
  await addRender(b, dec, 3500);
  assert.deepEqual(await readCount(b, dec), { renders: 2, ms: 7500 });
  assert.deepEqual(await readCount(b, jan), { renders: 0, ms: 0 });
  // Another render wrote in between: read again and add on top.
  b.failNextConditional = 1;
  assert.deepEqual(await addRender(b, dec, 500), { renders: 3, ms: 8000 });
  // A broken count object starts over rather than blocking renders.
  await b.put(countKey(jan), 'not json');
  assert.deepEqual(await addRender(b, jan, 100), { renders: 1, ms: 100 });
});

test('the cap stops renders once the count reaches it', async () => {
  const b = new FakeBucket();
  const cap = capOf({ PREVIEW_CAP_RENDERS: '3' });
  let rendered = 0;
  for (let i = 0; i < 5; i++) {
    if (overCap(await readCount(b, b.now), cap)) continue;
    rendered++;
    await addRender(b, b.now, 4000);
  }
  assert.equal(rendered, 3);
});

test('without a picture the card is text-only', () => {
  const html = '<html><head><title>x</title></head><body></body></html>';
  const out = withPreviewTags(html, { site: 'GTNH Questbook', title: 'Stone', description: '', url: 'https://x/' });
  assert.doesNotMatch(out, /og:image/);
  assert.match(out, /<meta name="twitter:card" content="summary" \/>/);
});

const HANDLERS: NeiHandlers = {
  format: 1,
  handlers: [
    { id: 'smelting', name: 'Furnace ', kind: 'smelting', count: 3, chunks: [], catalysts: [], height: 65, yShift: 0 },
    { id: 'bq', name: 'Quests', kind: 'quest', count: 0, chunks: [], catalysts: [], height: 65, yShift: 0 },
  ],
};

test('a tab must be one of the version\'s, and its page within its recipes', async () => {
  const tabs = tabIndex(HANDLERS);
  const quests = async () => 5;
  assert.equal(tabs.get('smelting')?.name, 'Furnace');
  assert.ok(tabAllows(params('/recipe/minecraft:stone'), null, quests));
  assert.ok(tabAllows(params('/recipe/minecraft:stone/smelting/3'), tabs, quests));
  assert.ok(!tabAllows(params('/recipe/minecraft:stone/smelting/4'), tabs, quests));
  assert.ok(tabAllows(params('/recipe/minecraft:stone/smelting/r2'), tabs, quests));
  assert.ok(!tabAllows(params('/recipe/minecraft:stone/smelting/r3'), tabs, quests));
  assert.ok(await tabAllows(params('/usage/minecraft:stone/bq/r4'), tabs, quests));
  assert.ok(!tabAllows(params('/recipe/minecraft:stone/nope'), tabs, quests));
  assert.ok(!tabAllows(params('/recipe/minecraft:stone/smelting'), null, quests));
  assert.ok(await tabAllows(params('/usage/minecraft:stone/bq/5'), tabs, quests));
  assert.ok(!(await tabAllows(params('/usage/minecraft:stone/bq/6'), tabs, quests)));
});

// Loaded by a path tsc doesn't follow: the Worker is typechecked against Workers types (worker/tsconfig.json).
const workerPath = '../worker/index.ts';
const worker = (await import(workerPath)).default as { fetch(r: Request, env: unknown, ctx: unknown): Promise<Response> };

/** The Worker with fake site files, bucket and browser, counting what it reads, writes and renders. */
function fakeWorker() {
  const dir = 'data/v/2.9.3/';
  const files: Record<string, unknown> = {
    [`${dir}nei/handlers.json`]: HANDLERS,
    [`${dir}nei/index/${shardOf('minecraft:stone')}.json`]: { 'minecraft:stone': { m: [[0, [0, 1, 2]]] } },
    [`${dir}questbook.json`]: { quests: {}, lines: [] },
    'data/versions.json': { versions: [{ id: '2.9.3', label: '2.9.3' }] },
  };
  const env = {
    ASSETS: {
      fetch: async (r: Request | URL | string) => {
        const path = new URL(r instanceof Request ? r.url : r).pathname.slice(1);
        if (path === '') return new Response('<html><head><title>x</title></head><body></body></html>', { headers: { 'content-type': 'text/html' } });
        return path in files ? Response.json(files[path]) : new Response('', { status: 404 });
      },
    },
    BROWSER: {
      fetch: async () => {
        t.renders++;
        throw new Error('no browser here');
      },
    },
    DATA: new FakeBucket(),
  };
  const pending: Promise<unknown>[] = [];
  const t = {
    renders: 0,
    bucket: env.DATA,
    async get(path: string, ua = 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)') {
      const res = await worker.fetch(
        new Request(`https://questbook.gtnh.app${path}`, { headers: { 'user-agent': ua } }),
        env,
        { waitUntil: (p: Promise<unknown>) => pending.push(p), passThroughOnException() {} },
      );
      await Promise.allSettled(pending);
      return res;
    },
  };
  return t;
}

(globalThis as { caches?: unknown }).caches ??= { default: { match: async () => undefined, put: async () => {} } };

test('made-up tabs, pages and items never read R2, write or render', async () => {
  const w = fakeWorker();
  for (const path of [
    '/recipe/minecraft:stone/nope?v=2.9.3',
    '/recipe/minecraft:stone/smelting/4?v=2.9.3',
    '/recipe/minecraft:dirt/smelting?v=2.9.3',
    '/recipe/minecraft:stone/smelting?v=2.9.4',
    '/preview.png?recipe=minecraft:stone&handler=nope&v=2.9.3',
    '/preview.png?recipe=minecraft:stone&handler=smelting&page=9999&v=2.9.3',
    '/preview.png?recipe=minecraft:dirt&v=2.9.3',
  ]) {
    for (const ua of [undefined, 'Mozilla/5.0 Chrome/131.0']) {
      const res = await w.get(path, ua);
      if (path.startsWith('/preview.png')) {
        assert.equal(res.status, 404, path);
        assert.equal(res.headers.get('cache-control'), 'no-store');
      } else assert.doesNotMatch(await res.text(), /og:/, path);
    }
  }
  assert.deepEqual({ reads: w.bucket.reads, puts: w.bucket.puts, renders: w.renders }, { reads: 0, puts: 0, renders: 0 });
});

test('a real tab and page still gets its picture', async () => {
  const w = fakeWorker();
  const p = params('/recipe/minecraft:stone/smelting/3?v=2.9.3');
  await storePicture(w.bucket, p, new Uint8Array([7]), 'Stone · Recipes', 'Furnace');
  const pic = await w.get('/preview.png?recipe=minecraft:stone&handler=smelting&page=3&v=2.9.3', 'Mozilla/5.0 Chrome/131.0');
  assert.equal(pic.status, 200);
  assert.deepEqual([...new Uint8Array(await pic.arrayBuffer())], [7]);
  const page = await w.get('/recipe/minecraft:stone/smelting/3?v=2.9.3');
  assert.match(await page.text(), /og:image/);
  // Not stored yet: a link-preview app starts a render (this fake browser fails it, and it's counted).
  await w.get('/recipe/minecraft:stone/smelting/2?v=2.9.3');
  assert.equal(w.renders, 1);
  assert.equal((await readCount(w.bucket, new Date())).renders, 1);
});
