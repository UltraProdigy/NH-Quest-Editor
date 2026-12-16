import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareItems } from '../src/compare/quests.ts';
import { diffVersions, versionOrder, pairFile, type VersionData } from '../src/compare/recipes.ts';
import type { QuestbookData, Quest } from '../src/lib/model.ts';
import type { NeiHandler, NeiRecipe } from '../src/nei/model.ts';

const quest = (id: string, name: string, extra: Partial<Quest> = {}): Quest => ({
  id, name, desc: '', icon: null, pre: [], tasks: [], rewards: [], props: {}, ...extra,
} as unknown as Quest);

const questbook = (quests: Quest[], lines: QuestbookData['lines'], settings = {}): QuestbookData => ({
  quests: Object.fromEntries(quests.map((q) => [q.id, q])),
  lines,
  defaults: { visibility: 'NORMAL' },
  settings,
  source: { repo: 'x', commit: '', date: '' },
} as unknown as QuestbookData);

const line = (id: string, quests: [string, number, number, number, number][]) =>
  ({ id, name: id, desc: '', icon: null, quests } as unknown as QuestbookData['lines'][number]);

test('quest changes between two versions', () => {
  const a = questbook([quest('A', 'Start'), quest('B', 'Old'), quest('C', 'Same')], [line('L1', [['A', 0, 0, 24, 24], ['B', 30, 0, 24, 24]])]);
  const b = questbook(
    [quest('A', 'Start here'), quest('C', 'Same'), quest('D', 'New', { props: { visibility: 'HIDDEN' } })],
    [line('L1', [['A', 10, 0, 24, 24], ['D', 30, 0, 24, 24]]), line('L2', [])],
    { editMode: false },
  );
  const items = compareItems(a, b);
  const keyed = Object.fromEntries(items.map((it) => [it.key, it]));
  assert.equal(keyed['q:A'].status, 'changed');
  assert.deepEqual(keyed['q:A'].fields.map((f) => f.what), ['name']);
  assert.equal(keyed['q:B'].status, 'removed');
  assert.equal(keyed['q:D'].status, 'added');
  assert.equal(keyed['q:C'], undefined);
  assert.equal(keyed['e:L1:A'].status, 'moved');
  assert.equal(keyed['e:L1:B'].status, 'removed');
  assert.equal(keyed['e:L1:D'].status, 'added');
  assert.equal(keyed['l:L2'].status, 'added');
  assert.equal(keyed['o:'].status, 'changed');
  assert.equal(keyed['s:'].status, 'changed');
  // Same book: nothing to show.
  assert.deepEqual(compareItems(a, a), []);
});

test('versions sort oldest first, the daily last', () => {
  assert.deepEqual(versionOrder(['latest', '2.9.10', '2.9.2', '2.10.0']), ['2.9.2', '2.9.10', '2.10.0', 'latest']);
  assert.equal(pairFile('2.9.2', 'latest'), '2.9.2..latest.json');
});

const handler = (id: string, name: string, kind: NeiHandler['kind']): NeiHandler =>
  ({ id, name, kind, count: 0, chunks: [], catalysts: [], height: 65, yShift: 0 }) as NeiHandler;

function version(id: string, keys: string[], handlers: [NeiHandler, NeiRecipe[]][], ore: [string, number[]][] = []): VersionData {
  return {
    id,
    items: { format: 2, generatedAt: '', source: { dailyTag: '' }, keys, names: keys.map((k) => `name of ${k}`), mods: keys.map(() => -1), modNames: [], icons: keys.map(() => -1), sheets: [], ore },
    handlers: handlers.map((h) => h[0]),
    recipes: handlers.map((h) => h[1]),
    pics: [],
  };
}

test('recipe changes go by item, not by number or order', () => {
  // Item numbers differ between the versions; the recipes are the same but for the plate.
  const a = version('2.9.2', ['m:ingot@0', 'm:plate@0', 'm:stick@0', 'm:gear@0'], [
    [handler('crafting.3', 'Shaped Crafting', 'shaped'), [
      { w: 2, g: [0, 0, null, 0], o: { i: 1, n: 1 } },
      { w: 1, g: [{ i: [0, 2] }], o: 3 },
    ]],
    [handler('gt.recipe.bender', 'Bender', 'gt'), [
      { e: 24, d: 100, ii: [0], io: [{ i: 1, n: 1 }] },
      { e: 24, d: 100, ii: [2, 0], io: [3] },
    ]],
  ]);
  const b = version('latest', ['m:gear@0', 'm:stick@0', 'm:plate@0', 'm:ingot@0', 'm:new@0'], [
    [handler('gt.recipe.bender', 'Bender', 'gt'), [
      { e: 24, d: 100, ii: [3, 1], io: [0] },
      { e: 30, d: 100, ii: [3], io: [{ i: 2, n: 1 }] },
    ]],
    [handler('crafting.7', 'Shaped Crafting', 'shaped'), [
      { w: 2, g: [3, 3, null, 3], o: { i: 2, n: 2 } },
      { w: 1, g: [{ i: [1, 3] }], o: 0 },
      { w: 1, g: [4], o: 2 },
    ]],
  ]);
  const d = diffVersions(a, b);
  assert.deepEqual(d.items.add.map((i) => d.keys[i]), ['m:new@0']);
  const byName = Object.fromEntries(d.handlers.map((h) => [h.name, h]));
  // The handler was renumbered, and is matched by name.
  const craft = byName['Shaped Crafting'];
  assert.equal(craft.id, 'crafting.7');
  assert.equal(craft.was, 'crafting.3');
  assert.equal(craft.only, undefined);
  assert.equal(craft.chg.length, 1);
  assert.equal(craft.add.length, 1);
  assert.equal(craft.del.length, 0);
  // The changed recipe is paired up with what it became; items are keys in the file's table.
  const [before, after] = craft.chg[0];
  assert.equal(d.keys[(before.o as { i: number }).i], 'm:plate@0');
  assert.equal((after.o as { n: number }).n, 2);
  // GregTech's inputs in another order are the same recipe; the EU/t change is a change.
  const bender = byName['Bender'];
  assert.equal(bender.chg.length, 1);
  assert.equal(bender.chg[0][0].e, 24);
  assert.equal(bender.chg[0][1].e, 30);
  assert.equal(bender.add.length + bender.del.length, 0);
});

test('handlers in one version only, and example stacks every recipe shows', () => {
  const fuel = (n: number, example: number): NeiRecipe => ({ ps: [{ x: 0, y: 0, r: 0, s: example }, { x: 0, y: 20, r: 2, s: n }] });
  const fuels = (example: number) => Array.from({ length: 120 }, (_, i) => fuel(i + 2, example));
  const keys = ['m:example@0', 'm:other@0', ...Array.from({ length: 120 }, (_, i) => `m:fuel@${i}`)];
  const a = version('2.9.1', keys, [
    [handler('fuel', 'Fuel', 'generic'), fuels(0)],
    [handler('gt.recipe.cyclotron', 'Cyclotron', 'gt'), [{ e: 1, d: 1, ii: [0], io: [1] }]],
  ]);
  const b = version('2.9.2', keys, [[handler('fuel', 'Fuel', 'generic'), fuels(1)]]);
  const d = diffVersions(a, b);
  assert.deepEqual(d.handlers.map((h) => h.name), ['Cyclotron']);
  const gone = d.handlers[0];
  assert.equal(gone.only, 0);
  assert.equal(gone.del.length, 1);
  assert.equal(gone.def?.id, 'gt.recipe.cyclotron');
});
