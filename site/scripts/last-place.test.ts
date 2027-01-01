// The page and spot a phone opens the site at.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeOf, readPlace, type Spots } from '../src/lastPlace.ts';

interface Fake { route(): string; parent: Fake | null; spot(): Spots }
const screen = (route: string, parent: Fake | null = null, spots: Spots = {}): Fake => ({ route: () => route, parent, spot: () => spots });
const nei = { search: 'iron', page: 2 };
const map = { line: 'a', zoom: 1, center: [3, 4] as [number, number] };

test('a quest over the map is the place, with the spot of the map', () => {
  assert.deepEqual(placeOf(screen('#/quest/x', screen('#/line/a', null, { map })), nei), { route: '#/quest/x', spots: { nei, map } });
});

test('settings, search and the like give the page under them', () => {
  assert.equal(placeOf(screen('#/settings', screen('#/recipe/y', screen('#/nei'))), nei)?.route, '#/recipe/y');
  assert.equal(placeOf(screen('#/search/iron', screen('#/line/a')), nei)?.route, '#/line/a');
  assert.equal(placeOf(screen('#/settings'), nei), null);
  assert.equal(placeOf(null, nei), null);
});

test('what was stored is read back, and nonsense is left out', () => {
  const p = { route: '#/line/a', spots: { nei, map } };
  assert.deepEqual(readPlace(JSON.stringify(p)), p);
  for (const raw of [null, '', '{', '5', '{"route":"https://x"}', '{"route":3}']) assert.equal(readPlace(raw), null);
  assert.deepEqual(readPlace('{"route":"#/nei","spots":{"map":{"line":"a","zoom":null,"center":[1]},"nei":{"search":1}}}'), { route: '#/nei', spots: {} });
  assert.deepEqual(readPlace('{"route":"#/nei"}'), { route: '#/nei', spots: {} });
});
