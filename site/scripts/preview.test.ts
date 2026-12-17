import { test } from 'node:test';
import assert from 'node:assert/strict';
import { previewParams, pagePath, withPreviewTags, shardPath } from '../worker/meta.ts';
import { shardOf } from '../src/nei/model.ts';

const params = (u: string) => previewParams(new URL(u, 'https://questbook.gtnh.app'))?.toString() ?? null;

test('recipe pages get preview parameters, other addresses none', () => {
  assert.equal(params('/recipe/gregtech:gt.metaitem.01@32702/gt.recipe.assembler/3?v=2.9.2&pr=5'),
    'recipe=gregtech%3Agt.metaitem.01%4032702&handler=gt.recipe.assembler&page=3&v=2.9.2');
  assert.equal(params('/usage/fluid%3Awater'), 'usage=fluid%3Awater');
  assert.equal(params('/preview.png?usage=fluid%3Awater&page=2'), 'usage=fluid%3Awater');
  assert.equal(params('/quest/abc'), null);
  assert.equal(params('/recipe/'), null);
  assert.equal(params('/?recipe=x'), null);
  assert.equal(params('/recipe/x?v=../../etc'), 'recipe=x');
});

test('the page path is the one the site writes', () => {
  const p = previewParams(new URL('https://x/recipe/gregtech%3Agt.metaitem.01%4032702/gt.recipe.assembler/3?v=2.9.2'))!;
  assert.equal(pagePath(p), '/recipe/gregtech:gt.metaitem.01@32702/gt.recipe.assembler/3?v=2.9.2');
  assert.equal(pagePath(previewParams(new URL('https://x/usage/a%23b%2Fc'))!), '/usage/a%23b%2Fc');
});

test('the item index shard is the one the site reads', () => {
  const key = 'gregtech:gt.metaitem.01@32702';
  assert.equal(shardPath(new URLSearchParams({ recipe: key })), `data/latest/nei/index/${shardOf(key)}.json`);
  assert.equal(shardPath(new URLSearchParams({ usage: key, v: '2.9.2' })), `data/v/2.9.2/nei/index/${shardOf(key)}.json`);
});

test('preview tags go in the head, escaped', () => {
  const html = '<html><head><title>GTNH Questbook</title></head><body></body></html>';
  const out = withPreviewTags(html, { title: '§6Gold "Ingot" · Recipes', description: 'Smelting', image: 'https://x/preview.png?a=1&b=2', url: 'https://x/?a' });
  assert.match(out, /<title>Gold &quot;Ingot&quot; · Recipes · GTNH Questbook<\/title>/);
  assert.match(out, /<meta property="og:image" content="https:\/\/x\/preview.png\?a=1&amp;b=2" \/>/);
  assert.match(out, /<meta name="twitter:card" content="summary_large_image" \/>\n  <\/head>/);
});
