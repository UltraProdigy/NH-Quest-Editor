import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Changes, changesAt, nextStep, redraw, Sorting, type Box } from '../src/gui/frame.ts';
import { frameAt, frameEnd } from '../src/gui/itemMath.ts';

test('only what is due is painted, with what it touches', () => {
  const c = new Changes();
  c.add([0, 0, 10, 10], 100);
  c.add([5, 5, 15, 15], 200);
  c.add([14, 14, 20, 20], 300);
  c.add([50, 50, 60, 60], 250);
  assert.equal(c.next(), 100);
  assert.deepEqual(c.take(99, 100, 100), []);
  assert.deepEqual(c.take(100, 100, 100), [[0, 0, 10, 10], [5, 5, 15, 15], [14, 14, 20, 20]]);
  assert.equal(c.next(), 250);
});

test('a place asked for twice keeps the earlier time', () => {
  const c = new Changes();
  c.add([0, 0, 1, 1], 50);
  c.add([0, 0, 1, 1], 40);
  c.add([0, 0, 1, 1], 60);
  assert.equal(c.next(), 40);
  assert.equal(c.take(45, 100, 100)!.length, 1);
  assert.equal(c.next(), Infinity);
});

test('everything is painted when that is due or most of the screen moves', () => {
  const c = new Changes();
  c.add([0, 0, 90, 90], 10);
  assert.deepEqual(c.take(10, 100, 100), [[0, 0, 100, 100]]);
  c.clear();
  c.add([0, 0, 1, 1], 10);
  c.all = 20;
  assert.equal(c.take(10, 100, 100)!.length, 1);
  assert.equal(c.next(), 20);
  assert.equal(c.take(20, 100, 100), null);
});

test('the earliest change of the whole screen counts', () => {
  redraw.changes.clear();
  changesAt(500);
  changesAt(900);
  assert.equal(redraw.changes.next(), 500);
  redraw.changes.clear();
});

test('steps end after now', () => {
  for (const now of [0, 33.3, 1000 / 30, 99.99, 123456.789]) {
    const t = nextStep(now, 1000 / 30);
    assert.ok(t > now && t <= now + 34, `${now} -> ${t}`);
  }
});

test('an icon frame ends when the picture changes', () => {
  for (const [ticks, bounce] of [[[2, 3, 1], false], [[2, 3, 1, 4], true], [[1, 1], false], [[7], false]] as [number[], boolean][]) {
    for (let ms = 0; ms < 2000; ms += 17) {
      const end = frameEnd(ticks, ms, bounce);
      if (ticks.length === 1) continue;
      assert.ok(end > ms);
      assert.equal(frameAt(ticks, end - 0.01, bounce), frameAt(ticks, ms, bounce));
      assert.notEqual(frameAt(ticks, end, bounce), frameAt(ticks, ms, bounce));
    }
  }
});

test('still things over a moving one go on the next layer', () => {
  const mover = (box: Box) => ({ box, draw() {}, ox: 0, oy: 0, s: 1, base: 1, alpha: 1 });
  const passes = [0, 1, 2].map((pass) => {
    const s = new Sorting(pass);
    const on = [s.still([0, 0, 100, 100])];
    s.move(mover([10, 10, 20, 20]));
    on.push(s.still([15, 15, 25, 25]), s.still([50, 50, 60, 60]), s.still([24, 24, 30, 30]));
    s.move(mover([28, 28, 40, 40]));
    on.push(s.still([39, 39, 41, 41]));
    assert.deepEqual(s.movers.map((m) => m.layer), [0, 1]);
    assert.equal(s.layers, 3);
    return on;
  });
  // ground, on the first mover, elsewhere, on what lies on the mover, on the second mover
  assert.deepEqual(passes, [[true, false, true, false, false], [false, true, false, true, false], [false, false, false, false, true]]);
});
