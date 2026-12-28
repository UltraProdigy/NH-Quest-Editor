// The tab bar: it lists exactly the tabs with data, E goes between NEI and the last book, and a tab
// comes back as it was left.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barTabs, bringToFront, fitTabs, TabMemory, compareStart, neiPageUnder } from '../src/tabs.ts';
import { booksWithData, BOOK_IDS, type BookId } from '../src/routes.ts';

test('the bar lists exactly the tabs with data', () => {
  const all = () => true;
  for (const listed of [undefined, [], ['guide'], ['lexica', 'thaumonomicon', 'nope'], [...BOOK_IDS]]) {
    assert.deepEqual(barTabs(listed, all), booksWithData(listed));
  }
  // A book with data but no reader yet is left out too; questbook and NEI always show.
  assert.deepEqual(barTabs(['guide', 'lexica'], (id) => id !== 'guide'), ['questbook', 'nei', 'lexica']);
  assert.deepEqual(barTabs(undefined, all), ['questbook', 'nei']);
});

test('E goes to NEI from a book and back to the last book from NEI', () => {
  const m = new TabMemory();
  const shown: BookId[] = ['questbook', 'nei', 'guide', 'lexica'];
  assert.equal(m.eTarget('nei', shown), 'questbook');
  assert.equal(m.eTarget('questbook', shown), 'nei');
  m.seen('guide');
  m.seen('nei');
  assert.equal(m.eTarget('nei', shown), 'guide');
  assert.equal(m.eTarget('lexica', shown), 'nei');
  m.seen('lexica');
  assert.equal(m.eTarget('nei', shown), 'lexica');
  m.seen('questbook');
  assert.equal(m.eTarget('nei', shown), 'questbook');
  // A last book the version shown has no data for: the questbook.
  m.seen('thaumonomicon');
  assert.equal(m.eTarget('nei', shown), 'questbook');
});

interface S {
  name: string;
  tab: BookId;
  parent: S | null;
}
const stack = (...xs: [string, BookId][]) => {
  let top: S | null = null;
  for (const [name, tab] of xs) top = { name, tab, parent: top };
  return top!;
};
const names = (s: S | null) => {
  const out: string[] = [];
  for (; s; s = s.parent) out.unshift(s.name);
  return out;
};
const tabOf = (s: S) => s.tab;

test('a tab comes back to the front as it was left', () => {
  // Questbook map, a quest, then NEI with a recipe open; then the guide over that.
  const top = stack(['map', 'questbook'], ['quest', 'questbook'], ['inv', 'nei'], ['recipe', 'nei'], ['page', 'guide']);
  const nei = bringToFront(top, tabOf, 'nei')!;
  assert.equal(nei.name, 'recipe');
  assert.deepEqual(names(nei), ['map', 'quest', 'page', 'inv', 'recipe']);
  const book = bringToFront(nei, tabOf, 'questbook')!;
  assert.equal(book.name, 'quest');
  assert.deepEqual(names(book), ['page', 'inv', 'recipe', 'map', 'quest']);
  // Already there, or not open at all.
  assert.equal(bringToFront(book, tabOf, 'questbook'), book);
  assert.equal(bringToFront(book, tabOf, 'lexica'), null);
});

test('tabs fit narrow windows with short names, then a smaller scale', () => {
  const w = (s: string) => s.length * 6;
  const labels = [{ name: 'Questbook', short: 'Quests' }, { name: 'NEI', short: 'NEI' }];
  const wide = fitTabs(labels, 2000, 2, w);
  assert.equal(wide.scale, 2);
  assert.deepEqual(wide.tabs.map((t) => t.label), ['Questbook', 'NEI']);
  assert.ok(wide.tabs[1].x >= wide.tabs[0].x + wide.tabs[0].w);
  const narrow = fitTabs(labels, 2 * 80, 2, w);
  assert.deepEqual([narrow.scale, narrow.tabs.map((t) => t.label)], [2, ['Quests', 'NEI']]);
  const tiny = fitTabs(labels, 60, 3, w);
  assert.equal(tiny.scale, 1);
});

test('compare starts on recipes only when opened from NEI', () => {
  const ui = { tab: 'quests', byNei: false };
  compareStart(ui, 'questbook');
  assert.equal(ui.tab, 'quests');
  compareStart(ui, 'nei');
  assert.equal(ui.tab, 'recipes');
  compareStart(ui, 'questbook');
  assert.equal(ui.tab, 'quests');
  // A tab picked in compare is kept when it is opened again from the questbook.
  ui.tab = 'changelog';
  compareStart(ui, 'questbook');
  assert.equal(ui.tab, 'changelog');
  compareStart(ui, 'nei');
  ui.tab = 'recipes';
  ui.byNei = false;
  compareStart(ui, 'questbook');
  assert.equal(ui.tab, 'recipes');
});

test('a reload of settings over a recipe knows that recipe', () => {
  const r = '#/recipe/minecraft:stick@0/crafting/2';
  assert.equal(neiPageUnder({ depth: 1, under: r }), r);
  assert.equal(neiPageUnder({ depth: 1, under: '#/usage/fluid:water' }), '#/usage/fluid:water');
  for (const state of [null, undefined, 'x', { depth: 1 }, { under: '#/nei' }, { under: '#/recipe' }, { under: '#/quest/abc' }, { under: '#/' }, { under: '#/constructor/x' }, { under: 5 }]) {
    assert.equal(neiPageUnder(state), null, JSON.stringify(state));
  }
});
