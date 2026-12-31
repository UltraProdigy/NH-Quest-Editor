// The route table: addresses people have keep opening the same pages, the site and the Worker agree on
// them, and moving a page is a change to the table only.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchPath, pathOf, hostRedirect, booksWithData, ROUTES, type RouteTable } from '../src/routes.ts';
import { previewParams, pagePath, withPreviewTags } from '../worker/meta.ts';

// address.ts reads the browser's location; pages it names are checked against what the Worker serves.
const at = (path: string) => void Object.assign(globalThis, { location: new URL(path, 'https://questbook.gtnh.app') });
at('/');
const { currentRoute, addressFor, showsRoute, routeParts, pathFor } = await import('../src/address.ts');
const workerPath = '../worker/index.ts';
const worker = (await import(workerPath)).default as { fetch(r: Request, env: unknown, ctx: unknown): Promise<Response> };

const ITEM = 'gregtech:gt.metaitem.01@32702';
/** Addresses in use before the table, and the route each named. */
const ADDRESSES: [string, string][] = [
  ['/', '#/'],
  ['/nei', '#/nei'],
  ['/line/AAAAAAAAAAAAAAAAAAAACQ', '#/line/AAAAAAAAAAAAAAAAAAAACQ'],
  ['/quest/ztV-j35XSXaQ0OQ1TSyKew', '#/quest/ztV-j35XSXaQ0OQ1TSyKew'],
  ['/quest/abc/properties', '#/quest/abc/properties'],
  [`/recipe/${ITEM}`, `#/recipe/${encodeURIComponent(ITEM)}`],
  [`/recipe/${ITEM}/gt.recipe.assembler/3`, `#/recipe/${encodeURIComponent(ITEM)}/gt.recipe.assembler/3`],
  ['/usage/fluid:water', '#/usage/fluid%3Awater'],
  ['/usage/a%23b%2Fc', '#/usage/a%23b%2Fc'],
  ['/search/steam%20age', '#/search/steam%20age'],
  ['/search', '#/search'],
  ['/edits', '#/edits'],
  ['/review/123', '#/review/123'],
  ['/compare', '#/compare'],
  ['/compare/changelog', '#/compare/changelog'],
  ['/settings', '#/settings'],
  ['/guide', '#/guide'],
  ['/guide/gregtech/multiblocks/vacuum_freezer', '#/guide/gregtech/multiblocks/vacuum_freezer'],
  ['/thaumonomicon', '#/thaumonomicon'],
  ['/thaumonomicon/ALCHEMY', '#/thaumonomicon/ALCHEMY'],
  ['/thaumonomicon/TB/The%20One%20Ring/2', '#/thaumonomicon/TB/The%20One%20Ring/2'],
  ['/thaumonomicon/M/@VIS', '#/thaumonomicon/M/%40VIS'],
  ['/lexica', '#/lexica'],
  ['/lexica/mana', '#/lexica/mana'],
  ['/lexica/generationFlowers/tile.botania:flower.beegonia.name/2', '#/lexica/generationFlowers/tile.botania%3Aflower.beegonia.name/2'],
  ['/tinkers/diary/12', '#/tinkers/diary/12'],
  ['/opencomputers/computronics/item/tape', '#/opencomputers/computronics/item/tape'],
  ['/hee/ender-goo', '#/hee/ender-goo'],
  ['/witchery/rites/storm', '#/witchery/rites/storm'],
  ['/binnie/bees/forest', '#/binnie/bees/forest'],
  ['/draconic', '#/draconic'],
  ['/draconic/energy-storage-multiblock', '#/draconic/energy-storage-multiblock'],
];
const QUERIES = ['', '?v=2.9.3', '?v=2.9.3&vs=2.9.0', '?preview=1', '?pr=12'];
const UNKNOWN = ['/nope', '/neii', '/Nei', '/guides', '/data/latest/nope.json', '/home', '/constructor', '/toString/x', '/%72ecipe/x', '/n%65i', '/quest%2Fx'];

test('every address in use names the page it did, and is written back the same', () => {
  for (const [path, route] of ADDRESSES) {
    for (const q of QUERIES) {
      at(path + q);
      assert.equal(currentRoute(), route, path);
      assert.equal(addressFor(route), path + q);
      assert.ok(showsRoute(route), path + q);
    }
  }
});

test('old and untidy forms of an address still open the page', () => {
  for (const [path, route] of [
    ['/#/quest/abc', '#/quest/abc'], ['/?v=2.9.3#/recipe/minecraft%3Astick%400', '#/recipe/minecraft%3Astick%400'],
    ['/nei/', '#/nei'], ['/recipe//a', '#/recipe/a'], [`/recipe/${encodeURIComponent(ITEM)}`, `#/recipe/${encodeURIComponent(ITEM)}`],
    ['/search/100%', '#/search/100%25'],
  ]) {
    at(path);
    assert.equal(currentRoute(), route, path);
    assert.ok(Object.hasOwn(ROUTES, routeParts(currentRoute()).page), path);
  }
  at('/?v=2.9.3#/quest/abc');
  assert.equal(showsRoute('#/quest/abc'), false);
  assert.equal(addressFor('#/quest/abc'), '/quest/abc?v=2.9.3');
});

test('every page in the table has an address of its own that opens it', () => {
  for (const page in ROUTES) assert.deepEqual(matchPath(pathOf(page, ['a b', 'c/d'])), { page, args: ['a%20b', 'c%2Fd'] });
  const paths = Object.values(ROUTES as RouteTable).flatMap((r) => [r.path, ...(r.old ?? [])]);
  assert.equal(new Set(paths).size, paths.length);
});

test('the Worker serves the site at the addresses the site knows, and at no others', async () => {
  const asked: string[] = [];
  const env = {
    ASSETS: {
      fetch: async (r: Request | URL) => {
        const path = new URL(r instanceof Request ? r.url : r).pathname;
        asked.push(path);
        return path === '/' ? new Response('<html><head></head></html>', { headers: { 'content-type': 'text/html' } }) : new Response('', { status: 404 });
      },
    },
    DATA: {},
    BROWSER: {},
  };
  const status = async (path: string) =>
    (await worker.fetch(new Request(`https://questbook.gtnh.app${path}`), env, { waitUntil() {}, passThroughOnException() {} })).status;
  for (const [path] of [...ADDRESSES, ['/settings/nei'], ['/nei/'], ['/line//a']]) for (const q of QUERIES) assert.equal(await status(path + q), 200, path + q);
  for (const path of UNKNOWN) {
    asked.length = 0;
    assert.equal(matchPath(path), null, path);
    assert.equal(await status(path), 404, path);
    assert.deepEqual(asked, [path]);
  }
});

test('link previews are offered for the pages the table says, at the address the site writes', () => {
  for (const [path] of ADDRESSES) {
    const { page, args } = matchPath(path)!;
    const p = previewParams(new URL(`https://x${path}?v=2.9.3`));
    assert.equal(!!p, !!(ROUTES as RouteTable)[page]?.preview && args.length > 0, path);
    if (p) assert.equal(pagePath(p), path.replace('/properties', '') + '?v=2.9.3');
  }
});

/** The Worker with a site of these files (ASSETS), and what it was asked for. */
function bookSite(json: Record<string, unknown>, site = worker) {
  const asked: string[] = [];
  const env = {
    ASSETS: {
      fetch: async (r: Request | URL) => {
        const path = new URL(r instanceof Request ? r.url : r).pathname;
        asked.push(path);
        return path === '/' ? new Response('<html><head><title>x</title></head></html>') : path in json ? Response.json(json[path]) : new Response('', { status: 404 });
      },
    },
  };
  const get = async (path: string, ua = 'Mozilla/5.0 (compatible; Discordbot/2.0)') => {
    asked.length = 0;
    const r = await site.fetch(new Request(`https://questbook.gtnh.app${path}`, { headers: { 'user-agent': ua } }), env, { waitUntil() {}, passThroughOnException() {} });
    assert.equal(r.status, 200, path);
    return r.text();
  };
  return { asked, get };
}
const LATEST = { versions: [{ id: 'latest', label: '2.10', books: ['guide', 'thaumonomicon', 'lexica'] }, { id: '2.9.3', label: '2.9.3' }] };
const image = (html: string) => /og:image" content="([^"]*)"/.exec(html)?.[1];

test('guide pages get tags for link-preview apps only, from the site\'s own files', async () => {
  const previews = { 'gregtech:multiblocks/ebf.md': ['Blast <Furnace>', 'It is hot.', 'img/a.webp', 1024, 500], 'gregtech:index.md': ['Guide', ''], 'gregtech:b.md': ['B', 'Bee.'] };
  const { asked, get } = bookSite({
    '/data/latest/books/guide/previews.json': previews, '/data/latest/books/guide/pictures.json': { 'gregtech:b.md': 'b1.png' }, '/data/versions.json': LATEST,
  });
  assert.ok(!(await get('/guide/gregtech/multiblocks/ebf', 'Mozilla/5.0')).includes('og:'));
  assert.deepEqual(asked, ['/']);
  const html = await get('/guide/gregtech/multiblocks/ebf');
  for (const s of ['og:title" content="Blast &lt;Furnace&gt;"', 'It is hot.', 'summary_large_image', '2.10 Guide']) assert.ok(html.includes(s), s);
  assert.equal(image(html), 'https://questbook.gtnh.app/data/latest/books/guide/img/a.webp');
  assert.equal(image(await get('/guide/gregtech/b')), 'https://questbook.gtnh.app/data/latest/books/pictures/b1.png');
  const first = await get('/guide');
  assert.ok(first.includes('og:title" content="Guide"') && first.includes('og:description" content="Guides to') && first.includes('content="summary"'));
  assert.equal(image(first), 'https://questbook.gtnh.app/icon-512.png');
  // Every version shows the latest's books.
  for (const path of ['/guide/gregtech/nope', '/guide/constructor', '/guide/gregtech/multiblocks/ebf?v=2.9.3']) assert.ok((await get(path)).includes('og:title'), path);
});

test('Thaumonomicon pages get tags and a picture for link-preview apps, and stay as they are without the book\'s file', async () => {
  const file = '/data/latest/books/thaumonomicon/previews.json';
  const json: Record<string, unknown> = { '/data/versions.json': LATEST };
  const { get } = bookSite(json);
  assert.equal(await get('/thaumonomicon/ONE'), '<html><head><title>x</title></head></html>');
  json[file] = { tabs: { ONE: 'First' }, research: { 'A B': ['Entry <A>', 'Our words.', 'ONE'], C: ['Entry C', '', 'ONE'] }, aspects: { ignis: 'Ignis' } };
  json['/data/latest/books/thaumonomicon/pictures.json'] = { 'A B': 'ab.png', 'essentia/ignis': 'fire.png', '': 'tome.png' };
  const html = await get('/thaumonomicon/ONE/A%20B/3');
  for (const s of ['og:title" content="Entry &lt;A&gt;"', 'Our words.', '2.10 Thaumonomicon', 'content="summary"']) assert.ok(html.includes(s), s);
  assert.equal(image(html), 'https://questbook.gtnh.app/data/latest/books/pictures/ab.png');
  assert.equal(image(await get('/thaumonomicon/ONE/C')), 'https://questbook.gtnh.app/data/latest/books/pictures/tome.png');
  const essentia = await get('/thaumonomicon/essentia/ignis');
  assert.ok(essentia.includes('og:title" content="Ignis · Essentia Sources"'));
  assert.equal(image(essentia), 'https://questbook.gtnh.app/data/latest/books/pictures/fire.png');
  assert.ok((await get('/thaumonomicon/ONE')).includes('og:title" content="First · Thaumonomicon"'));
  assert.ok((await get('/thaumonomicon')).includes('og:title" content="Thaumonomicon"'));
  assert.ok(!(await get('/thaumonomicon/ONE/C', 'Mozilla/5.0')).includes('og:'));
  assert.ok((await get('/thaumonomicon/ONE/C?v=2.9.3')).includes('og:title" content="Entry C"'));
});

test('a book the latest version doesn\'t list gets no tags', async () => {
  // A Worker of its own: versions.json is read once per instance.
  const fresh = (await import(`${workerPath}?unlisted`)).default as typeof worker;
  const { get } = bookSite({
    '/data/versions.json': { versions: [{ id: 'latest', label: '2.10', books: ['guide'] }] },
    '/data/latest/books/lexica/previews.json': { categories: { wet: 'Wet' }, entries: {} },
  }, fresh);
  assert.ok(!(await get('/lexica/wet')).includes('og:'));
});

test('a title or text with a $ in it stays as written', () => {
  const said = "Costs $& and $' and $$5 $1";
  const html = withPreviewTags('<html><head><title>x</title></head><body>B</body></html>', { site: 's', title: said, description: said, url: 'https://x/' });
  const safe = said.replaceAll('&', '&amp;');
  for (const s of [`<title>${safe} · GTNH Questbook</title>`, `og:title" content="${safe}"`, `og:description" content="${safe}"`]) assert.ok(html.includes(s), html);
  assert.equal(html.split('<body>').length, 2);
});

test('moving pages is a change to the table', () => {
  const moved: RouteTable = {
    ...ROUTES,
    nei: { book: 'nei', path: 'items', old: ['nei'] },
    recipe: { book: 'nei', path: 'items/recipe', old: ['recipe'], preview: true },
  };
  assert.equal(pathOf('recipe', [ITEM, 'x', '2'], moved), `/items/recipe/${ITEM}/x/2`);
  for (const path of [`/recipe/${ITEM}`, `/items/recipe/${ITEM}`]) assert.deepEqual(matchPath(path, moved), { page: 'recipe', args: [ITEM] });
  for (const path of ['/nei', '/items']) assert.deepEqual(matchPath(path, moved), { page: 'nei', args: [] });

  const to = (u: string) => hostRedirect(new URL(u), { nei: 'nei', items: 'nei' }, moved, 'www');
  assert.equal(to('https://nei.gtnh.app/?v=2.9.3'), 'https://www.gtnh.app/items?v=2.9.3');
  assert.equal(to('https://dev.items.gtnh.app/a%2Bb'), 'https://dev.www.gtnh.app/items/a%2Bb');
  assert.equal(to('https://items.gtnh.app/items/recipe/x'), 'https://www.gtnh.app/items/recipe/x');
  assert.equal(to('https://www.gtnh.app/'), null);
});

test('links the site makes use the table', () => {
  assert.equal(pathFor('#/quest/a%2Bb'), '/quest/a%2Bb');
  assert.equal(pathFor('#/'), '/');
  // Editor screens add a part of their own after the page's.
  assert.equal(pathFor('#/quest/abc/item'), '/quest/abc/item');
});

test('a tab shows only when its version has data for it', () => {
  assert.deepEqual(booksWithData(), ['questbook', 'nei']);
  assert.deepEqual(booksWithData([]), ['questbook', 'nei']);
  assert.deepEqual(booksWithData(['lexica', 'guide', 'nope']), ['questbook', 'nei', 'guide', 'lexica']);
  assert.deepEqual(booksWithData(['binnie', 'witchery', 'hee', 'draconic', 'opencomputers', 'tinkers', 'lexica']), ['questbook', 'nei', 'lexica', 'tinkers', 'opencomputers', 'draconic', 'hee', 'witchery', 'binnie']);
});

test('the Worker sends nei.gtnh.app and the books\' hosts on to their page on the questbook, files and pictures staying put', async () => {
  const env = {
    ASSETS: {
      fetch: async (r: Request | URL) => (new URL(r instanceof Request ? r.url : r).pathname === '/'
        ? new Response('<html><head></head></html>', { headers: { 'content-type': 'text/html' } }) : new Response('', { status: 404 })),
    },
    DATA: { get: async () => null, head: async () => null }, BROWSER: {},
  };
  const get = (url: string) => worker.fetch(new Request(url), env, { waitUntil() {}, passThroughOnException() {} });
  const cases: [string, string][] = [
    ['https://nei.gtnh.app/', 'https://questbook.gtnh.app/nei'],
    ['https://nei.gtnh.app/?v=2.9.3', 'https://questbook.gtnh.app/nei?v=2.9.3'],
    [`https://nei.gtnh.app/recipe/${ITEM}/x/2?v=2.9.3`, `https://questbook.gtnh.app/recipe/${ITEM}/x/2?v=2.9.3`],
    ['https://nei.gtnh.app/nei', 'https://questbook.gtnh.app/nei'],
    ['https://guide.gtnh.app/', 'https://questbook.gtnh.app/guide'],
    ['https://guide.gtnh.app/gregtech/multiblocks/vacuum_freezer?v=2.9.3', 'https://questbook.gtnh.app/guide/gregtech/multiblocks/vacuum_freezer?v=2.9.3'],
    ['https://guide.gtnh.app/guide/gregtech/x', 'https://questbook.gtnh.app/guide/gregtech/x'],
    ['https://thaumonomicon.gtnh.app/TB/The%20One%20Ring/2', 'https://questbook.gtnh.app/thaumonomicon/TB/The%20One%20Ring/2'],
    ['https://lexica.gtnh.app/basics/pureDaisy/1?q=a%26b', 'https://questbook.gtnh.app/lexica/basics/pureDaisy/1?q=a%26b'],
    ['https://tinkers.gtnh.app/smeltery/3', 'https://questbook.gtnh.app/tinkers/smeltery/3'],
    ['https://opencomputers.gtnh.app/block/adapter', 'https://questbook.gtnh.app/opencomputers/block/adapter'],
    ['https://hee.gtnh.app/ender-goo', 'https://questbook.gtnh.app/hee/ender-goo'],
    ['https://draconic.gtnh.app/comets', 'https://questbook.gtnh.app/draconic/comets'],
  ];
  for (const [from, to] of cases) {
    const r = await get(from);
    assert.equal(r.status, 301, from);
    assert.equal(r.headers.get('location'), to, from);
    assert.equal(r.headers.get('cache-control'), 'max-age=86400', from);
  }
  const dev = await get('https://dev.guide.gtnh.app/gregtech/x');
  assert.deepEqual([dev.status, dev.headers.get('location'), dev.headers.get('cache-control')], [302, 'https://dev.questbook.gtnh.app/guide/gregtech/x', null]);
  assert.equal((await get('https://dev.nei.gtnh.app/')).headers.get('location'), 'https://dev.questbook.gtnh.app/nei');
  for (const url of ['https://questbook.gtnh.app/nei', 'https://dev.questbook.gtnh.app/guide/gregtech/x', 'https://questbook.gtnh.app/']) {
    assert.equal((await get(url)).status, 200, url);
  }
  (globalThis as { caches?: unknown }).caches ??= { default: { match: async () => undefined, put: async () => {} } };
  const pic = await get('https://nei.gtnh.app/preview.png?recipe=x');
  assert.notEqual(pic.status, 301);
  assert.equal(pic.headers.get('location'), null);
});
