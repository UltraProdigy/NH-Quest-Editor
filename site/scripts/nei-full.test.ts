// NEI's fullscreen item list: the choice is remembered, and its layout fits any screen without overlaps.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fullLayout, phoneFullLayout, loadFull, neiFull, saveFull, toggleNeiFull } from '../src/nei/fullscreen.ts';

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
};

test('fullscreen is on until turned off, and the choice is kept and read back', () => {
  const s = memory();
  assert.equal(loadFull(s), true);
  saveFull(false, s);
  assert.equal(loadFull(s), false);
  saveFull(true, s);
  assert.equal(loadFull(s), true);
  saveFull(false, s);
  assert.equal(loadFull(s), false);
  // No storage, or storage that throws: on, and saving does nothing.
  assert.equal(loadFull(null), true);
  const broken = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
  assert.equal(loadFull(broken), true);
  assert.doesNotThrow(() => saveFull(true, broken));
});

test('toggling flips the state and saves it', () => {
  const s = memory();
  const before = neiFull();
  assert.equal(toggleNeiFull(s), !before);
  assert.equal(neiFull(), !before);
  assert.equal(loadFull(s), !before);
  assert.equal(toggleNeiFull(s), before);
  assert.equal(loadFull(s), before);
});

const overlaps = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const within = (r: { x: number; y: number; w: number; h: number }, W: number, H: number) =>
  r.x >= 0 && r.y >= 0 && r.x + r.w <= W && r.y + r.h <= H;

test('the fullscreen layout fits every screen size without overlaps', () => {
  // 320x240 is the smallest GUI the scale allows; the tab bar takes a little of the height.
  for (let W = 320; W <= 1300; W += 7) {
    for (const H of [200, 228, 240, 357, 480, 720]) {
      const l = fullLayout(W, H);
      const parts = [l.panel, l.options, l.toggle, l.search, l.quantity, l.top];
      for (const r of parts) assert.ok(within(r, W, H), `${W}x${H} ${JSON.stringify(r)}`);
      for (let i = 0; i < parts.length; i++) {
        for (let j = i + 1; j < parts.length; j++) assert.ok(!overlaps(parts[i], parts[j]), `${W}x${H} ${i}/${j}`);
      }
      // The panel spans the width, above the bottom row; the search keeps a usable width.
      assert.equal(l.panel.x, 2);
      assert.equal(l.panel.w, W - 4);
      assert.equal(l.panel.y + l.panel.h + 2, l.search.y);
      assert.ok(l.search.w >= 100 && l.search.w <= 172, `${W}: search ${l.search.w}`);
      assert.ok(l.quantity.w >= 60, `${W}: quantity ${l.quantity.w}`);
      // The two buttons stay where NEI has them, so the host's options button still lines up.
      assert.deepEqual(l.options, { x: 2, y: H - 22, w: 20, h: 20 });
      assert.deepEqual(l.toggle, { x: 24, y: H - 22, w: 20, h: 20 });
    }
  }
});

test('the search is centred once the screen is wide enough', () => {
  const l = fullLayout(854, 480);
  assert.equal(l.search.w, 172);
  assert.equal(l.search.x, (854 - 172) / 2);
  assert.equal(l.quantity.x + l.quantity.w, 852);
  // 18 px slots: 47 columns in 850 px, 23 rows under the mode and page buttons (fewer once the history shows).
  assert.equal(Math.trunc(l.panel.w / 18), 47);
  assert.equal(Math.trunc((l.panel.h - 18) / 18), 23);
});

const PHONES: [string, number, number][] = [
  ['SE', 250, 340], ['14', 260, 407], ['15 Pro Max', 286, 458], ['SE on its side', 409, 220], ['15 on its side', 440, 205], ['above a keyboard', 260, 190],
];
for (const [name, W, H] of PHONES) {
  test(`phone layout, ${name}: everything on screen, nothing over anything else, room for a finger`, () => {
    const l = phoneFullLayout(W, H), p = l.pages!;
    const all = [l.panel, l.options, l.toggle, l.search, p.prev, p.next, p.groups];
    all.forEach((a, i) => {
      assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= W && a.y + a.h <= H, `${i} on screen`);
      assert.ok(a.w >= 26 && a.h >= 26, `${i} big enough`);
      all.slice(i + 1).forEach((b, j) => assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${i} and ${i + 1 + j} apart`));
    });
    assert.ok(l.search.w >= 100);
    assert.ok(p.label[0] > p.prev.x + p.prev.w && p.label[0] < p.groups.x);
  });
}
