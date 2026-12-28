import { test } from 'node:test';
import assert from 'node:assert/strict';
import { previewHeight, previewGap, MIN_WINDOW } from '../src/previewSize.ts';

// The 2.9 window at the preview's 480x440 GUI screen: 370 tall, 38 of it outside the recipe area.
const FULL = 370, CHROME = 38;

test('a window as tall as its page, between NEI\'s usual height and the full one', () => {
  assert.equal(previewHeight(200, FULL, CHROME), 246);
  assert.equal(previewHeight(10, FULL, CHROME), MIN_WINDOW);
  assert.equal(previewHeight(0, FULL, CHROME), MIN_WINDOW);
  assert.equal(previewHeight(FULL - CHROME, FULL, CHROME), FULL);
  assert.equal(previewHeight(1000, FULL, CHROME), FULL);
});

test('never taller than the full window, so a page keeps its recipes', () => {
  for (let used = 0; used <= 400; used += 7) {
    const h = previewHeight(used, FULL, CHROME);
    assert.ok(h <= FULL && h >= MIN_WINDOW);
    if (used + CHROME <= FULL) assert.ok(h - CHROME >= Math.min(used, FULL - CHROME), `room for ${used}`);
  }
  assert.equal(previewHeight(50, 150, CHROME), 150);
});

test('recipes spread evenly over what is left', () => {
  assert.equal(previewGap(208, 200, 1), 4);
  assert.equal(previewGap(208, 200, 3), 2);
  assert.equal(previewGap(133, 60, 2), 24);
  assert.equal(previewGap(100, 120, 2), 0);
});
