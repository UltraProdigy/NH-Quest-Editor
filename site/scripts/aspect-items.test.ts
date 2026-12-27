import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aspectItems, aspectSlot, aspectRecipeHeight } from './aspect-items.ts';

test('each aspect lists the objects holding it, most first, amounts capped at 64', () => {
  const out = aspectItems(
    [
      { key: 'a@0', aspects: [{ tag: 'terra', amount: 2 }, { tag: 'aer', amount: 100 }] },
      { key: 'b@0', aspects: [{ tag: 'terra', amount: 5 }] },
      { key: 'c@0', aspects: [{ tag: 'terra', amount: 2 }, { tag: 'ordo', amount: 0 }] },
      { key: 'd@0', aspects: [{ tag: 'Vitreus', amount: 1 }] },
    ],
    ['aer', 'ignis'],
  );
  assert.deepEqual(out, [
    { tag: 'aer', items: [{ key: 'a@0', n: 64 }] },
    { tag: 'terra', items: [{ key: 'b@0', n: 5 }, { key: 'a@0', n: 2 }, { key: 'c@0', n: 2 }] },
    { tag: 'vitreus', items: [{ key: 'd@0', n: 1 }] },
  ]);
});

test('nine stacks to a row under the result, as the handler lays them out', () => {
  assert.deepEqual(aspectSlot(0), { x: 3, y: 31 });
  assert.deepEqual(aspectSlot(10), { x: 21, y: 49 });
  assert.equal(aspectRecipeHeight(9), 50);
  assert.equal(aspectRecipeHeight(10), 68);
});
