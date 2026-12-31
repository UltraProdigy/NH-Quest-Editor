import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  keepNoMiss, bookPageOf, draconicTags, guideTags, lexicaTags, pictureOf, previewParams, pagePath, withPreviewTags, shardPath, questIndex, siteName, thaumTags, tinkersTags, openComputersTags, heeTags, witcheryTags, BOOK_PREVIEWS,
  type DraconicPreviews, type GuidePreviews, type LexicaPreviews, type ThaumPreviews, type TinkersPreviews,
} from '../worker/meta.ts';
import { BOOK_IDS, hostRedirect } from '../src/routes.ts';
import type { QuestbookData } from '../src/lib/model.ts';
import { shardOf } from '../src/nei/model.ts';

const params = (u: string) => previewParams(new URL(u, 'https://questbook.gtnh.app'))?.toString() ?? null;

test('a missing file is never kept, a found one as its headers say', async () => {
  const kept = { 'cache-control': 'public, max-age=31536000, immutable' };
  const miss = keepNoMiss(new Response('gone', { status: 404, headers: kept }));
  assert.equal(miss.status, 404);
  assert.equal(miss.headers.get('cache-control'), 'no-store');
  assert.equal(await miss.text(), 'gone');
  assert.equal(keepNoMiss(new Response('', { headers: kept })).headers.get('cache-control'), kept['cache-control']);
});

test('recipe pages get preview parameters, other addresses none', () => {
  assert.equal(params('/recipe/gregtech:gt.metaitem.01@32702/gt.recipe.assembler/3?v=2.9.2&pr=5'),
    'recipe=gregtech%3Agt.metaitem.01%4032702&handler=gt.recipe.assembler&page=3&v=2.9.2');
  assert.equal(params('/usage/fluid%3Awater'), 'usage=fluid%3Awater');
  assert.equal(params('/preview.png?usage=fluid%3Awater&page=2'), 'usage=fluid%3Awater');
  assert.equal(params('/quest/abc=='), 'quest=abc');
  assert.equal(params('/quest/a%2Bb%2Fc/properties?v=2.9.3'), 'quest=a%2Bb%2Fc&v=2.9.3');
  assert.equal(params('/preview.png?quest=abc'), 'quest=abc');
  assert.equal(params('/quest/a%3Cb'), null);
  assert.equal(params('/line/abc'), null);
  assert.equal(params('/recipe/'), null);
  assert.equal(params('/?recipe=x'), null);
  assert.equal(params('/recipe/x?v=../../etc'), 'recipe=x');
});

test('the page path is the one the site writes', () => {
  const p = previewParams(new URL('https://x/recipe/gregtech%3Agt.metaitem.01%4032702/gt.recipe.assembler/3?v=2.9.2'))!;
  assert.equal(pagePath(p), '/recipe/gregtech:gt.metaitem.01@32702/gt.recipe.assembler/3?v=2.9.2');
  assert.equal(pagePath(previewParams(new URL('https://x/usage/a%23b%2Fc'))!), '/usage/a%23b%2Fc');
  assert.equal(pagePath(previewParams(new URL('https://x/quest/a%2Bb%2Fc?v=2.9.3'))!), '/quest/a%2Bb%2Fc?v=2.9.3');
});

test('the item index shard is the one the site reads', () => {
  const key = 'gregtech:gt.metaitem.01@32702';
  assert.equal(shardPath(new URLSearchParams({ recipe: key })), `data/latest/nei/index/${shardOf(key)}.json`);
  assert.equal(shardPath(new URLSearchParams({ usage: key, v: '2.9.2' })), `data/v/2.9.2/nei/index/${shardOf(key)}.json`);
});

test('preview tags go in the head, escaped', () => {
  const html = '<html><head><title>GTNH Questbook</title></head><body></body></html>';
  const out = withPreviewTags(html, { site: 'GTNH 2.9.3 NEI Recipes', title: '§6Gold "Ingot" · Recipes', description: 'Smelting', image: 'https://x/preview.png?a=1&b=2', url: 'https://x/?a' });
  assert.match(out, /<meta property="og:site_name" content="GTNH 2.9.3 NEI Recipes" \/>/);
  assert.match(out, /<title>Gold &quot;Ingot&quot; · Recipes · GTNH Questbook<\/title>/);
  assert.match(out, /<meta property="og:image" content="https:\/\/x\/preview.png\?a=1&amp;b=2" \/>/);
  assert.match(out, /<meta name="twitter:card" content="summary_large_image" \/>\n  <\/head>/);
});

test('the line above the title names the version and what the page is', () => {
  assert.equal(siteName('recipe', '2.9.3'), 'GTNH 2.9.3 NEI Recipes');
  assert.equal(siteName('usage', 'Daily 412'), 'GTNH Daily 412 NEI Uses');
  assert.equal(siteName('quest', ''), 'GTNH Questbook');
});

test('the Thaumonomicon\'s tags: an entry, a tab, the book, and nothing from a file that makes no sense', () => {
  const all = { tabs: { ONE: 'First' }, research: { A: ['Entry A', 'Our words.', 'ONE'], B: ['Entry B', '', 'ONE'], C: ['Entry C', '', 'GONE'] }, aspects: { ignis: 'Ignis' } } as ThaumPreviews;
  assert.deepEqual(thaumTags(all, ['ONE', 'A', '2']), { title: 'Entry A', description: 'Our words.', key: 'A' });
  assert.deepEqual(thaumTags(all, ['essentia', 'ignis']), { title: 'Ignis · Essentia Sources', description: 'The items that give Ignis essentia, and how much.', key: 'essentia/ignis' });
  for (const args of [['essentia'], ['essentia', 'nope'], ['essentia', 'constructor']]) assert.equal(thaumTags(all, args)!.title, 'Essentia Sources · Thaumonomicon');
  // An entry that moved to another tab is still found.
  assert.match(thaumTags(all, ['OLD', 'B'])!.description, /^Research in the Thaumonomicon, First tab: /);
  assert.match(thaumTags(all, ['ONE', 'C'])!.description, /^Research in the Thaumonomicon: /);
  assert.equal(thaumTags(all, ['ONE', 'constructor'])!.title, 'First · Thaumonomicon');
  for (const args of [[], ['toString'], ['NOPE', 'NOPE']]) assert.equal(thaumTags(all, args)!.title, 'Thaumonomicon');
  for (const bad of [null, 'text', 5, [], {}, { tabs: {} }, { tabs: 'x', research: {} }]) assert.equal(thaumTags(bad as never, ['ONE', 'A']), null);
  assert.equal(thaumTags({ tabs: { ONE: 3 }, research: { A: 'x', B: [null] } } as never, ['ONE', 'A'])!.title, 'Thaumonomicon');
  assert.equal(siteName('thaumonomicon', '2.10'), 'GTNH 2.10 Thaumonomicon');
});

test('the Lexica Botania\'s tags: an entry with its tagline and whose that is, a category, the book', () => {
  const all = { categories: { wet: 'Wet' }, entries: { pond: ['The Pond', 'Made up', 'wet', 'Nobody'], reeds: ['Reeds', '', 'wet'], lost: ['Lost', 'Made up', 'gone'] } } as LexicaPreviews;
  assert.deepEqual(lexicaTags(all, ['wet', 'pond', '2']), { title: 'The Pond', description: 'Made up (Nobody) · Wet', key: 'pond' });
  assert.equal(lexicaTags(all, ['old', 'reeds'])!.description, 'Wet');
  assert.equal(lexicaTags(all, ['wet', 'lost'])!.description, 'Made up · Lexica Botania');
  assert.equal(lexicaTags(all, ['wet', 'constructor'])!.title, 'Wet · Lexica Botania');
  for (const args of [[], ['toString'], ['nope', 'nope']]) assert.equal(lexicaTags(all, args)!.title, 'Lexica Botania');
  for (const bad of [null, 'text', 5, [], {}, { categories: {} }, { categories: 'x', entries: {} }]) assert.equal(lexicaTags(bad as never, ['wet', 'pond']), null);
  assert.equal(siteName('lexica', '2.10'), 'GTNH 2.10 Lexica Botania');
});

test('every book with a route has a link preview, found by its address with or without a version', () => {
  const at = (path: string) => {
    const b = bookPageOf(new URL(path, 'https://questbook.gtnh.app'));
    return b && [b.book.id, ...b.args];
  };
  assert.deepEqual(
    [at('/lexica'), at('/lexica/wet/a%3Ab.name/2'), at('/lexica/wet?v=2.9.3'), at('/thaumonomicon/essentia/ignis'), at('/guide/gregtech/a.md'), at('/quest/x'), at('/')],
    [['lexica'], ['lexica', 'wet', 'a:b.name', '2'], ['lexica', 'wet'], ['thaumonomicon', 'essentia', 'ignis'], ['guide', 'gregtech', 'a.md'], null, null],
  );
  assert.deepEqual(BOOK_PREVIEWS.map((b) => b.id), BOOK_IDS.filter((id) => id !== 'questbook' && id !== 'nei'));
  assert.deepEqual(BOOK_PREVIEWS.map((b) => siteName(b.id, '2.10')), ['GTNH 2.10 Guide', 'GTNH 2.10 Thaumonomicon', 'GTNH 2.10 Lexica Botania', 'GTNH 2.10 Tinkers\' Construct', 'GTNH 2.10 OpenComputers', 'GTNH 2.10 Draconic Evolution', 'GTNH 2.10 Ender Compendium', 'GTNH 2.10 Witchery', 'GTNH 2.10 Genetics']);
});

test('the guide\'s tags: a page with its picture, a page without, an unknown page, the front page', () => {
  const all = { 'gregtech:a.md': ['A', 'Text.', 'img/a.png', 200, 100], 'gregtech:index.md': ['Front', ''], 'gregtech:b.md': ['B', 'Text.', '../x.png', 900] } as GuidePreviews;
  assert.deepEqual(guideTags(all, ['gregtech', 'a.md']), { title: 'A', description: 'Text.', key: 'gregtech:a.md', image: 'img/a.png', width: 200 });
  assert.deepEqual(guideTags(all, []), { title: 'Front', description: 'Guides to the mods and machines of GTNH.', key: 'gregtech:index.md' });
  assert.equal(guideTags(all, ['gregtech', 'b'])!.image, undefined);
  for (const args of [['gregtech', 'nope'], ['constructor']]) assert.deepEqual(guideTags(all, args), { title: 'GuideNH', description: 'Guides to the mods and machines of GTNH.' });
  for (const bad of [null, 'x', []]) assert.equal(guideTags(bad as never, []), null);
});

test('the Tinkers\' Construct manuals\' tags: a page, a book, the shelf', () => {
  const all = { books: { diary: 'Skyla\'s Diary' }, pages: { 'diary/1': ['Cover', ''], 'diary/3': ['Iron', 'Hard.'], 'diary/4': ['Bare', ''] } } as TinkersPreviews;
  assert.deepEqual(tinkersTags(all, ['diary', '3']), { title: 'Iron · Skyla\'s Diary', description: 'Hard.', key: 'diary/3' });
  assert.equal(tinkersTags(all, ['diary', '4'])!.description, 'A page of Skyla\'s Diary.');
  for (const args of [['diary'], ['diary', '1'], ['diary', '99']]) assert.deepEqual([tinkersTags(all, args)!.title, tinkersTags(all, args)!.key], ['Skyla\'s Diary', 'diary']);
  for (const args of [[], ['nope'], ['constructor', '3']]) assert.equal(tinkersTags(all, args)!.title, 'Tinkers\' Construct');
  for (const bad of [null, 'x', {}]) assert.equal(tinkersTags(bad as never, ['diary']), null);
});

test('the OpenComputers manual\'s tags: a page in its folders, the manual', () => {
  const all = { pages: { index: ['OpenComputers Manual', 'x'], 'block/adapter': ['Adapter', 'It adapts.'], 'item/bare': ['Bare', ''] } } as Parameters<typeof openComputersTags>[0];
  assert.deepEqual(openComputersTags(all, ['block', 'adapter']), { title: 'Adapter', description: 'It adapts.', key: 'block/adapter' });
  assert.match(openComputersTags(all, ['item', 'bare'])!.description!, /^The manual of/);
  for (const args of [[], ['index'], ['nope', 'x'], ['constructor']]) assert.equal(openComputersTags(all, args)!.title, 'OpenComputers');
  for (const bad of [null, 'x', {}]) assert.equal(openComputersTags(bad as never, []), null);
});

test('the Ender Compendium\'s tags: a page, the book', () => {
  const all = { pages: { stardust: ['Stardust', 'Dust.'], bare: ['Bare', ''] } } as Parameters<typeof heeTags>[0];
  assert.deepEqual(heeTags(all, ['stardust']), { title: 'Stardust', description: 'Dust.', key: 'stardust' });
  assert.match(heeTags(all, ['bare'])!.description!, /^The End of/);
  for (const args of [[], ['nope'], ['constructor']]) assert.equal(heeTags(all, args)!.title, 'Ender Compendium');
  for (const bad of [null, 'x', {}]) assert.equal(heeTags(bad as never, []), null);
});

test('the Witchery books\' tags: a page, a book, the shelf', () => {
  const all = { books: { rites: ['Circle Magic', 'Circles.'] }, pages: { 'rites/storm': ['Lightning', 'It strikes.'], 'rites/bare': ['Bare', ''] } } as unknown as Parameters<typeof witcheryTags>[0];
  assert.deepEqual(witcheryTags(all, ['rites', 'storm']), { title: 'Lightning', description: 'It strikes.', key: 'rites/storm' });
  assert.equal(witcheryTags(all, ['rites', 'bare'])!.description, 'Circles.');
  assert.deepEqual(witcheryTags(all, ['rites', 'nope']), { title: 'Circle Magic', description: 'Circles.', key: 'rites' });
  for (const args of [[], ['nope', 'storm'], ['constructor']]) assert.equal(witcheryTags(all, args)!.title, 'Witchery');
  for (const bad of [null, 'x', {}]) assert.equal(witcheryTags(bad as never, []), null);
});

test('the Draconic Evolution tablet\'s tags: an entry, the tablet', () => {
  const all = { entries: { core: ['Draconic Core', 'A core.'], bare: ['Bare', ''] } } as DraconicPreviews;
  assert.deepEqual(draconicTags(all, ['core']), { title: 'Draconic Core', description: 'A core.', key: 'core' });
  assert.match(draconicTags(all, ['bare'])!.description, /^The Information Tablet/);
  for (const args of [[], ['constructor'], ['nope']]) assert.equal(draconicTags(all, args)!.title, 'Draconic Evolution');
  for (const bad of [null, 'x', {}]) assert.equal(draconicTags(bad as never, ['core']), null);
});

test('a page\'s picture is its own, else the book\'s, and only a plain file name', () => {
  const all = { A: 'a1.png', '': 'book.png', B: '../x.png', C: 5 };
  assert.deepEqual(['A', 'B', 'C', 'D', undefined].map((k) => pictureOf(all, k)), ['a1.png', 'book.png', 'book.png', 'book.png', 'book.png']);
  assert.equal(pictureOf({ A: 'a.png' }, 'B'), null);
  assert.equal(pictureOf(null, 'A'), null);
});

test('quests are found by short id, with the lines they are in', () => {
  const book = {
    quests: { 'AAA=': { id: 'AAA=', name: '§aFirst' }, BBB: { id: 'BBB', name: 'Second' } },
    lines: [
      { name: 'Tier 0', quests: [['AAA=', 0, 0, 24, 24]] },
      { name: 'Tips', quests: [['AAA=', 0, 0, 24, 24], ['BBB', 0, 0, 24, 24]] },
    ],
  } as unknown as QuestbookData;
  const index = questIndex(book);
  assert.deepEqual(index.get('AAA'), { name: '§aFirst', lines: ['Tier 0', 'Tips'] });
  assert.deepEqual(index.get('BBB'), { name: 'Second', lines: ['Tips'] });
});

test('nei.gtnh.app and the books\' hosts open the questbook at their page', () => {
  const to = (u: string) => hostRedirect(new URL(u));
  assert.equal(to('https://nei.gtnh.app/'), 'https://questbook.gtnh.app/nei');
  assert.equal(to('https://nei.gtnh.app/?v=2.9.3'), 'https://questbook.gtnh.app/nei?v=2.9.3');
  assert.equal(to('https://dev.nei.gtnh.app/recipe/minecraft:stick@0'), 'https://dev.questbook.gtnh.app/recipe/minecraft:stick@0');
  assert.equal(to('https://nei.gtnh.app/old/page'), 'https://questbook.gtnh.app/nei/old/page');
  assert.equal(to('https://lexica.gtnh.app/basics'), 'https://questbook.gtnh.app/lexica/basics');
  for (const u of ['https://questbook.gtnh.app/', 'https://dev.questbook.gtnh.app/nei', 'https://data.gtnh.app/x', 'https://nh-quest-editor-dev.x.workers.dev/', 'http://localhost:5173/']) {
    assert.equal(to(u), null, u);
  }
});

test('multiblock tabs: pages from the structures, book pages lead to their controller\'s tab', async () => {
  const { lexicaBlocks, structurePages, structurePreview, STRUCTURE_TABS } = await import('../worker/meta.ts');
  const list = { structures: [{ id: 'gt:1000', item: 'gregtech:gt.blockmachines@1000' }, { id: 'sl:Terra', item: 'botania:terraplate' }, { id: 'sl:Other', item: 'botania:terraplate' }] };
  const q = (s: string) => new URLSearchParams(s);
  assert.equal(structurePages(q(`recipe=botania:terraplate@0&handler=${STRUCTURE_TABS[1]}`), list, null), 2);
  assert.equal(structurePages(q(`recipe=botania:terraplate@0&handler=${STRUCTURE_TABS[0]}`), list, null), 0);
  assert.equal(structurePages(q(`recipe=botania:terraplate@0&handler=${STRUCTURE_TABS[1]}&v=2.8`), list, null), 0);
  assert.equal(structurePages(q(`usage=minecraft:lapis_block@0&handler=${STRUCTURE_TABS[1]}`), list, { 'minecraft:lapis_block': [1, 0] }), 1);
  assert.equal(structurePreview(list, ['botania:livingrock@0', 'botania:terraplate@0'])?.toString(), q(`recipe=botania:terraplate@0&handler=${STRUCTURE_TABS[1]}`).toString());
  assert.equal(structurePreview(list, ['minecraft:beacon@0']), null);
  const all = { structures: { terrasteel: { 4: ['botania:terraplate@0'] } } };
  assert.deepEqual(lexicaBlocks(all, ['basics', 'terrasteel', '4']), ['botania:terraplate@0']);
  for (const args of [['basics', 'terrasteel'], ['basics', 'terrasteel', '3'], ['x', 'constructor', '4'], []]) assert.equal(lexicaBlocks(all, args), null);
});
