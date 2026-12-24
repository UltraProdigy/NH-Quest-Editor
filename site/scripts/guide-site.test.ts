// What the site does around the guide with its own modules: a deploy while a page is open, a quest's pages, a
// reader that can't load, and the NEI fields G reads.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { siteModules } from './site-modules.ts';

const DIR = '/data/latest/books/guide/';
/** The files there are, and what was asked for. */
let files: Record<string, unknown> = {};
let asked: string[] = [];
const src = siteModules(async (url, init) => {
  const path = url.replace(DIR, '');
  asked.push(init?.cache ? `${path} (${init.cache})` : path);
  return path in files ? Response.json(files[path]) : new Response('', { status: 404 });
});
const page = (id: string, chunk = 0) => ({ id, guide: 'g', chunk });
const index = (...chunks: string[]) => ({ chunks, guides: [], pages: [page('g:a.md'), page('g:b.md'), page('g:last.md', chunks.length - 1)] });
const chunk = (...ids: string[]) => ({ pages: Object.fromEntries(ids.map((id) => [id, { frontmatter: {}, tree: { children: [] } }])) });

test('a page whose file a deploy replaced is read from the new index, asked for once', async () => {
  const data = await src<typeof import('../src/guide/data.ts')>('guide/data.ts');
  files = { 'index.json': index('old.json'), 'old.json': chunk('g:a.md') };
  const old = await data.loadGuide();
  files = { 'index.json': index('new.json', 'lost.json'), 'new.json': chunk('g:a.md', 'g:b.md') };
  asked = [];
  // Two at once share the new index.
  const got = await Promise.all([data.loadPage(old, 'g:a.md'), data.loadPage(old, 'g:b.md')]);
  assert.ok(got[0] && got[1]);
  assert.deepEqual(asked, ['old.json', 'index.json (reload)', 'new.json']);

  // A file that is missing for good: one look at the index, then the error.
  asked = [];
  await assert.rejects(data.loadPage(data.guide!, 'g:last.md'), /HTTP 404/);
  assert.deepEqual(asked, ['lost.json', 'index.json (reload)']);
});

test('a quest knows its guide pages from their own small file, never the index', async () => {
  const { boundPages } = await src<typeof import('../src/guideEntry.ts')>('guideEntry.ts');
  files = { 'quests.json': { 'q==': [['g:a.md', 'A'], ['g:b.md', 'B']] }, 'index.json': index('x.json') };
  asked = [];
  const has = await new Promise<(id: string) => boolean>((loaded) => assert.deepEqual(boundPages('q==', loaded), []));
  assert.deepEqual([has('q=='), has('other'), has('constructor')], [true, false, false]);
  assert.deepEqual(boundPages('q==', () => assert.fail('loaded twice')), [['g:a.md', 'A'], ['g:b.md', 'B']]);
  assert.deepEqual(asked, ['quests.json']);
  // The Thaumonomicon's are a list of their own; one that failed is asked for again.
  const { boundResearch } = await src<typeof import('../src/guideEntry.ts')>('guideEntry.ts');
  const file = '/data/latest/books/thaumonomicon/quests.json';
  const { warn } = console;
  console.warn = () => {};
  assert.deepEqual(boundResearch('q==', () => assert.fail('it is missing')), []);
  await new Promise((r) => setTimeout(r, 20));
  console.warn = warn;
  files[file] = { 'q==': [['KEY', 'Entry', 2]] };
  await new Promise<unknown>((loaded) => boundResearch('q==', loaded));
  assert.deepEqual(boundResearch('q==', () => {}), [['KEY', 'Entry', 2]]);
  // So are the Lexica Botania's, and its entries by research.
  const { boundLexica, sameInLexica } = await src<typeof import('../src/guideEntry.ts')>('guideEntry.ts');
  for (const [of, name] of [[boundLexica, 'quests'], [sameInLexica, 'research']] as const) {
    files[`/data/latest/books/lexica/${name}.json`] = { 'q==': [[name, 'Entry', 1]] };
    await new Promise<unknown>((loaded) => of('q==', loaded));
    assert.deepEqual(of('q==', () => {}), [[name, 'Entry', 1]]);
  }
});

test('a reader that can\'t load is told of, not thrown', async () => {
  const { withReader } = await src<typeof import('../src/guideEntry.ts')>('guideEntry.ts');
  const did: string[] = [];
  const run = (load: () => Promise<string>) => withReader(load, (r) => did.push(r), () => did.push('failed'));
  assert.equal(await run(async () => 'opened'), true);
  assert.equal(await run(async () => Promise.reject(new Error('Failed to fetch dynamically imported module'))), false);
  assert.deepEqual(did, ['opened', 'failed']);
});

test('NEI\'s screens still have what the G key reads (neiHover.ts)', async () => {
  const { NeiInventoryScreen } = await src<typeof import('../src/nei/inventoryScreen.ts')>('nei/inventoryScreen.ts');
  const { RecipeScreen } = await src<typeof import('../src/nei/recipeScreen.ts')>('nei/recipeScreen.ts');
  const { neiItemUnder } = await src<typeof import('../src/neiHover.ts')>('neiHover.ts');
  const inventory = new NeiInventoryScreen(null), recipes = new RecipeScreen(null, 'recipe', 'x:y@0', [], () => {});
  for (const s of [inventory, recipes]) {
    const name = s.constructor.name;
    s.tooltip(3, 4);
    const nei = s as unknown as { neiScreen: unknown; lastMouse: unknown; overlay: Record<string, (x: number, y: number) => unknown> };
    assert.deepEqual([nei.neiScreen, nei.lastMouse], [true, [3, 4]], name);
    assert.deepEqual([nei.overlay.hoveredItem(3, 4), nei.overlay.hoveredBookmark(3, 4)], [null, null], name);
    assert.equal(neiItemUnder(s), null, name);
    // A bookmark under the mouse is what G gets.
    nei.overlay.hoveredBookmark = (x, y) => ({ key: `${x},${y}` });
    assert.equal(neiItemUnder(s), '3,4', name);
  }
  assert.equal((recipes as unknown as { hovered(x: number, y: number): unknown }).hovered(3, 4), null);
});
