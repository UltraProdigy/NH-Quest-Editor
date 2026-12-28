import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unlistedLine, isUnlisted, fitGrid, UNLISTED } from '../src/lib/unlisted.ts';
import type { Quest, QuestLine } from '../src/lib/model.ts';

const quest = (id: string, name: string): Quest => ({ id, name, desc: '', pre: [], tasks: [], rewards: [], props: {} });
const line = (id: string, ids: string[]): QuestLine => ({ id, name: id, desc: '', visibility: 'NORMAL', bgImage: '', bgSize: 256, quests: ids.map((q, i) => [q, i * 30, 0, 24, 24]) });

test('lists only quests no line holds, by name without formatting', () => {
  const quests = { a: quest('a', 'In a line'), b: quest('b', '§6Trigger: Zinc'), c: quest('c', 'Bees Template'), d: quest('d', 'trigger: air') };
  const l = unlistedLine({ lines: [line('L', ['a'])], quests })!;
  assert.equal(l.id, UNLISTED);
  assert.equal(l.name, 'Unlisted Quests');
  assert.equal(l.icon?.id, 'minecraft:nether_star');
  assert.deepEqual(l.quests.map((p) => p[0]), ['c', 'd', 'b']);
  assert.ok(l.quests.every(([, , , w, h]) => w === 24 && h === 24));
});

test('grid places quests apart, no two on one spot', () => {
  const quests = Object.fromEntries(Array.from({ length: 70 }, (_, i) => [`q${i}`, quest(`q${i}`, `Q ${String(i).padStart(2, '0')}`)]));
  const l = unlistedLine({ lines: [], quests })!;
  const spots = new Set(l.quests.map(([, x, y]) => `${x},${y}`));
  assert.equal(spots.size, 70);
  const cols = new Set(l.quests.map(([, x]) => x)).size, rows = new Set(l.quests.map(([, , y]) => y)).size;
  assert.ok(cols >= rows && cols <= rows * 2);
});

test('none when every quest has a line; ids with or without padding', () => {
  assert.equal(unlistedLine({ lines: [line('L', ['a'])], quests: { a: quest('a', 'A') } }), null);
  assert.ok(isUnlisted('unlisted') && isUnlisted('unlisted==') && isUnlisted('unassigned') && !isUnlisted('abc') && !isUnlisted(undefined));
});

test('an upright view gets fewer columns, same quests in the same order', () => {
  const quests = Object.fromEntries(Array.from({ length: 70 }, (_, i) => [`q${i}`, quest(`q${i}`, `Q ${String(i).padStart(2, '0')}`)]));
  const l = unlistedLine({ lines: [], quests })!;
  const tall = fitGrid(l, 300, 700, 24);
  const cols = (x: QuestLine) => new Set(x.quests.map(([, px]) => px)).size;
  assert.ok(cols(tall) < cols(l) && cols(tall) >= 4);
  assert.deepEqual(tall.quests.map((p) => p[0]), l.quests.map((p) => p[0]));
});
