import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withFavorite, favoriteItemOf, favoritesFirst } from '../src/nei/favorites.ts';

test('an item has one favourite recipe and a recipe is the favourite of one item', () => {
  let f = withFavorite({}, 'a@0', 'crafting.shaped:3');
  assert.deepEqual(f, { 'a@0': 'crafting.shaped:3' });
  f = withFavorite(f, 'a@0', 'crafting.shaped:5');
  assert.deepEqual(f, { 'a@0': 'crafting.shaped:5' });
  f = withFavorite(f, 'b@0', 'crafting.shaped:5');
  assert.deepEqual(f, { 'b@0': 'crafting.shaped:5' });
  f = withFavorite(f, 'c@0', 'smelting:1');
  assert.equal(favoriteItemOf(f, 'smelting:1'), 'c@0');
  f = withFavorite(f, 'b@0', null);
  assert.deepEqual(f, { 'c@0': 'smelting:1' });
  assert.equal(favoriteItemOf(f, 'crafting.shaped:5'), undefined);
});

test('favourite recipes of the handler come first, the rest keep their order', () => {
  const f = { 'a@0': 'gt.recipe.mixer:7', 'b@0': 'gt.recipe.mixer:2', 'c@0': 'gt.recipe.mixer.x:1', 'd@0': 'crafting.shaped:0' };
  assert.deepEqual(favoritesFirst([0, 1, 2, 3, 4, 5, 6, 7, 8], 'gt.recipe.mixer', f), [2, 7, 0, 1, 3, 4, 5, 6, 8]);
  assert.deepEqual(favoritesFirst([9, 1, 0], 'crafting.shaped', f), [0, 9, 1]);
  assert.deepEqual(favoritesFirst([3, 4], 'smelting', f), [3, 4]);
});
