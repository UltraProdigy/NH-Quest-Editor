import test from 'node:test';
import assert from 'node:assert/strict';
import { actionRects, actionRow, actionShift, barHeight, phoneLayout, phoneScale } from '../src/nei/phoneRecipe.ts';

// The canvas in Safari, its bars and the touch bar taken off: CSS pixels, device pixel ratio.
const PHONES: [string, number, number, number][] = [
  ['SE', 375, 495, 2], ['14', 390, 611, 3], ['15', 393, 606, 3], ['Pro Max', 430, 686, 3],
  ['SE on its side', 614, 331, 2], ['14 on its side', 697, 340, 3], ['15 on its side', 681, 343, 3], ['Pro Max on its side', 761, 380, 3],
];
const at = (w: number, h: number, dpr: number, rw: number, rh: number, cats: number) => {
  const s = phoneScale(w * dpr, h * dpr, dpr, rw, rh, cats);
  const W = Math.ceil((w * dpr) / s), H = Math.ceil((h * dpr) / s);
  return { s, W, H, l: phoneLayout(W, H, barHeight(s, dpr), cats, true) };
};

for (const [name, w, h, dpr] of PHONES) {
  test(`${name}: a usual recipe shows whole, bigger than before`, () => {
    for (const cats of [0, 1, 14, 43]) for (const rh of [65, 143, 150]) {
      const { s, l } = at(w, h, dpr, 166, rh, cats);
      assert.ok(l.recipes.h >= rh && l.recipes.w >= 166, `${rh} tall, ${cats} blocks`);
      assert.ok(s / dpr >= 1.5);
    }
  });

  test(`${name}: the arrows are big enough to tap, on the screen and apart`, () => {
    const { s, W, H, l } = at(w, h, dpr, 166, 143, 14);
    const css = (n: number) => (n * s) / dpr;
    for (const r of [...l.types, ...l.pages]) assert.ok(css(r.w) >= 38 && css(r.h) >= 34, JSON.stringify(r));
    const all = [...l.types, ...l.pages, l.type, l.page, l.search, l.sort!, l.recipes, l.catalysts!.rect];
    for (const [i, a] of all.entries()) {
      assert.ok(a.w > 0 && a.h > 0 && a.x >= 0 && a.y >= 0 && a.x + a.w <= W && a.y + a.h <= H, JSON.stringify(a));
      for (const b of all.slice(i + 1)) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, JSON.stringify([a, b]));
    }
  });
}

test('recipes too tall for any phone keep the usual scale and scroll', () => {
  assert.equal(at(390, 611, 3, 166, 21326, 2).s, at(390, 611, 3, 166, 143, 2).s);
});

test('a wide recipe is shrunk to fit', () => {
  const { s, W } = at(390, 611, 3, 256, 208, 2);
  assert.ok(W >= 256 && s >= 4);
});

for (const [name, w, h, dpr] of PHONES) {
  test(`${name}: a recipe's buttons are big, apart, and clear of the recipe where there is room`, () => {
    for (const rh of [18, 43, 65, 105, 143, 160, 300]) {
      const { s, l } = at(w, h, dpr, 166, Math.max(143, rh), 14);
      const row = actionRow(l, rh);
      const x = l.recipes.x + Math.trunc((l.recipes.w - 166) / 2) - actionShift(l, 166, rh), y = l.recipes.y;
      const all = actionRects(l, x, y, 166, rh);
      for (const [i, a] of all.entries()) {
        assert.ok((a.w * s) / dpr >= 34 && (a.h * s) / dpr >= 34, JSON.stringify(a));
        assert.ok(a.x >= l.recipes.x && a.x + a.w <= l.recipes.x + l.recipes.w, JSON.stringify(a));
        if (rh >= 24) assert.ok(a.y >= y && a.y + a.h <= y + rh + row, JSON.stringify([rh, a]));
        for (const b of all.slice(i + 1)) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
        if (l.wide) assert.ok(a.x >= x + 166);
        if (row) assert.ok(a.y >= y + rh);
      }
      if (rh <= l.recipes.h) assert.ok(rh + row <= l.recipes.h);
    }
  });
}
