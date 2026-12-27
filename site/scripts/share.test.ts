import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shareLink, recipeRoute, PUBLIC_ORIGIN } from '../src/share.ts';
import { matchPath, recipeOfPage, ROUTES } from '../src/routes.ts';
import { previewParams } from '../worker/meta.ts';

const ITEM = 'gregtech:gt.metaitem.01@32702';
const enc = encodeURIComponent;

test('every page worth a link gets the public address the site writes', () => {
  const cases: [string, string][] = [
    ['#/', '/'],
    ['#/line/AAAAAAAAAAAAAAAAAAAACQ', '/line/AAAAAAAAAAAAAAAAAAAACQ'],
    ['#/quest/ztV-j35XSXaQ0OQ1TSyKew', '/quest/ztV-j35XSXaQ0OQ1TSyKew'],
    ['#/quest/a%2Bb%2Fc', '/quest/a%2Bb%2Fc'],
    ['#/search/steam%20age', '/search/steam%20age'],
    ['#/search', '/search'],
    ['#/nei', '/nei'],
    [`#/recipe/${enc(ITEM)}`, `/recipe/${ITEM}`],
    [`#/recipe/${enc(ITEM)}/gt.recipe.assembler/3`, `/recipe/${ITEM}/gt.recipe.assembler/3`],
    [`#/usage/${enc('fluid:water')}`, '/usage/fluid:water'],
    [`#/usage/${enc('a#b/c')}/x/2`, '/usage/a%23b%2Fc/x/2'],
    ['#/compare', '/compare'],
    ['#/compare/recipes', '/compare/recipes'],
    ['#/guide/gregtech/multiblocks/vacuum_freezer', '/guide/gregtech/multiblocks/vacuum_freezer'],
    ['#/thaumonomicon/TB/The%20One%20Ring/2', '/thaumonomicon/TB/The%20One%20Ring/2'],
    ['#/lexica', '/lexica'],
    ['#/lexica/generationFlowers/tile.botania%3Aflower.beegonia.name/2', '/lexica/generationFlowers/tile.botania:flower.beegonia.name/2'],
  ];
  for (const [route, path] of cases) assert.equal(shareLink(route, ''), PUBLIC_ORIGIN + path, route);
});

test('pages not worth a link get none', () => {
  for (const route of ['#/edits', '#/review', '#/review/12', '#/settings', '#/settings/nei', '#/quest/abc/properties', '#/nope', '#/constructor', '#/toString/x', '#/line/a/b'])
    assert.equal(shareLink(route, ''), null, route);
});

test('every page of the route table is either shared or left out on purpose', () => {
  const shared = Object.keys(ROUTES).filter((p) => shareLink(`#/${p}/x`, '') || shareLink(`#/${p}`, ''));
  assert.deepEqual(shared.sort(), ['compare', 'guide', 'lexica', 'line', 'nei', 'quest', 'recipe', 'search', 'thaumonomicon', 'usage']);
});

test('the version and compared version stay, everything else goes', () => {
  assert.equal(shareLink('#/quest/abc', '?v=2.9.3'), `${PUBLIC_ORIGIN}/quest/abc?v=2.9.3`);
  assert.equal(shareLink('#/compare', '?v=2.9.3&vs=2.9.0'), `${PUBLIC_ORIGIN}/compare?v=2.9.3&vs=2.9.0`);
  assert.equal(shareLink('#/nei', '?preview=1&vs=2.9.0&x=1&v=2.9.2'), `${PUBLIC_ORIGIN}/nei?v=2.9.2&vs=2.9.0`);
  assert.equal(shareLink('#/', '?v='), `${PUBLIC_ORIGIN}/`);
});

test('a pull request review has no share link', () => {
  assert.equal(shareLink('#/quest/abc', '?pr=12'), null);
  assert.equal(shareLink('#/', '?v=2.9.3&pr=5'), null);
  assert.equal(shareLink('#/', '?pr=0'), `${PUBLIC_ORIGIN}/`);
});

test('the dev site shares production links, unless told otherwise', () => {
  assert.equal(PUBLIC_ORIGIN, 'https://questbook.gtnh.app');
  assert.equal(shareLink('#/nei', ''), 'https://questbook.gtnh.app/nei');
  assert.equal(shareLink('#/nei', '', 'https://dev.questbook.gtnh.app'), 'https://dev.questbook.gtnh.app/nei');
});

test('shared links open the same page, and recipe links get their preview', () => {
  const url = new URL(shareLink(`#/recipe/${enc(ITEM)}/gt.recipe.assembler/3`, '?v=2.9.2&pr=')!);
  assert.deepEqual(matchPath(url.pathname), { page: 'recipe', args: [ITEM, 'gt.recipe.assembler', '3'] });
  assert.equal(previewParams(url)?.toString(), `recipe=${enc(ITEM)}&handler=gt.recipe.assembler&page=3&v=2.9.2`);
  const q = new URL(shareLink('#/quest/a%2Bb%2Fc', '?v=2.9.3')!);
  assert.equal(previewParams(q)?.toString(), 'quest=a%2Bb%2Fc&v=2.9.3');
});

test('a recipe\'s share button links to that recipe on the public site, preview included', () => {
  const route = recipeRoute('usage', 'a#b/c', 'gt.recipe.assembler', 12);
  assert.equal(shareLink(route, '?v=2.9.2&x=1'), `${PUBLIC_ORIGIN}/usage/a%23b%2Fc/gt.recipe.assembler/r12?v=2.9.2`);
  assert.equal(shareLink(recipeRoute('recipe', ITEM, 'crafting.shaped', 0), '', 'https://example.test'), `https://example.test/recipe/${ITEM}/crafting.shaped/r0`);
  const at = matchPath(`/recipe/${ITEM}/crafting.shaped/r40`);
  assert.equal(recipeOfPage(at?.args[2]), 40);
  for (const page of ['3', 'r', 'r1x', 'x12', undefined]) assert.equal(recipeOfPage(page), undefined, String(page));
  assert.equal(previewParams(new URL(`https://questbook.gtnh.app/recipe/${ITEM}/crafting.shaped/r40`))?.get('page'), 'r40');
});
