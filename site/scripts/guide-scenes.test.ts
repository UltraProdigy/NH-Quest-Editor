import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expandPage } from '../src/guide/expand.ts';
import { layoutPage, type Env } from '../src/guide/layout.ts';
import type { GuideNode } from '../src/guide/model.ts';
import { fit, knownBounds, planOf, rotation, spans, toView, type Bounds } from '../src/guide/scenes.ts';

const tag = (name: string, attrs: Record<string, unknown> = {}, children: GuideNode[] = [], more: Record<string, unknown> = {}): GuideNode =>
  ({ type: 'mdxJsxFlowElement', name, attributes: Object.entries(attrs).map(([n, value]) => ({ name: n, value })), children, ...more });
const expr = (value: string) => ({ type: 'mdxJsxAttributeValueExpression', value });

test('a scene\'s tags become what is placed, the camera, the buttons and the annotations', () => {
  const n = tag('GameScene', { zoom: '2', width: '400', interactive: expr('false'), rotateY: expr('-115'), allowLayerSlider: expr('false') }, [
    tag('ImportStructure', { src: 'a.snbt', x: '1' }, [], { scene: 'ab', sceneSize: [3, 2, 1] }),
    tag('Block', { id: 'Mod:Thing:3', x: '5' }),
    tag('RemoveBlocks', { id: 'Railcraft:residual.heat' }),
    tag('IsometricCamera', { yaw: '195', pitch: '30' }),
    tag('BoxAnnotation', { min: '1 0 2', max: '0 1 0', color: '#00ff1a', thickness: '2' }, [{ type: 'text', value: 'Hello' }]),
    tag('p', {}, [tag('DiamondAnnotation', { pos: '0.5 1 0.5' }, [{ type: 'text', value: 'D' }], { type: 'mdxJsxTextElement' })]),
    tag('LineAnnotation', { points: '0 0 0; 1 0 0;1 1 0' }),
  ]);
  const p = planOf(n);
  assert.deepEqual(p.imports, [{ scene: 'ab', size: [3, 2, 1], at: [1, 0, 0] }]);
  assert.deepEqual(p.blocks, [{ item: 'mod:thing@3', at: [5, 0, 0] }]);
  assert.deepEqual(p.remove, ['railcraft:residual.heat']);
  assert.deepEqual(p.camera, { zoom: 2, rotY: -115, rotX: 30, rotZ: 0, offX: 0, offY: 0 });
  assert.deepEqual([p.w, p.h, p.interactive, p.background, p.layers, p.grid], [400, undefined, false, true, false, true]);
  assert.deepEqual(p.notes.map((x) => [x.kind, x.pts, x.color.toString(16), x.thick, !!x.kids]), [
    ['box', [[0, 0, 0], [1, 1, 2]], 'ff00ff1a', 2, true],
    ['diamond', [[0.5, 1, 0.5]], 'ff00e000', 1, true],
    ['line', [[0, 0, 0], [1, 0, 0], [1, 1, 0]], 'ffffffff', 1, false],
  ]);
  assert.deepEqual(knownBounds(p), [[1, 0, 0], [5, 1, 0]]);
  assert.deepEqual(planOf(tag('GameScene', {}, [tag('ImportStructureLib', { controller: 'gregtech:gt.blockmachines:1000', tier: '2' })])).lib, { item: 'gregtech:gt.blockmachines@1000', tier: 2, locked: false });
  assert.deepEqual(planOf(tag('GameScene', {}, [tag('ImportStructureLib', { controller: 'gregtech:gt.blockmachines:1000', tier: '4', locked: 'true', facing: 'East' })])).lib, { item: 'gregtech:gt.blockmachines@1000', tier: 4, locked: true, facing: 'east' });
});

test('tags indented into a code block are read back with the files the export found for them', () => {
  const pre = { type: 'mdxJsxFlowElement', name: 'pre', children: [{ type: 'text', value: '<ImportStructure src="../s.snbt" />\n<BoxAnnotation min="0 0 0" max="1 1 1">\n  A note.\n</BoxAnnotation>' }], assets: { '../s.snbt': 'assets/1.snbt' } };
  const [scene] = expandPage([tag('GameScene', {}, [pre as GuideNode])], () => undefined);
  const kids = scene.children!.filter((c) => c.name);
  assert.deepEqual(kids.map((c) => [c.name, c.asset]), [['ImportStructure', 'assets/1.snbt'], ['BoxAnnotation', undefined]]);
});

test('the camera turns and sizes the scene as GuideNH does', () => {
  const r = rotation({ rotX: 0, rotY: 90, rotZ: 0, offX: 0, offY: 0 });
  const v = toView({ rotX: 0, rotY: 90, rotZ: 0, offX: 1, offY: 0 }, r, [0, 0, 0], [0, 0, 1]);
  assert.deepEqual(v.map((x) => Math.round(x * 1e6) / 1e6), [2, 0, 0]);
  const one: Bounds = [[0, 0, 0], [0, 0, 0]];
  const cam = { rotY: 225, rotX: 30, rotZ: 0, offX: 0, offY: 0 };
  const [sx, sy] = spans(cam, one);
  assert.ok(Math.abs(sx - 10 * Math.SQRT2) < 1e-6 && Math.abs(sy - 10 * (Math.cos(Math.PI / 6) + Math.SQRT2 / 2)) < 1e-6);
  const f = fit({ ...planOf(tag('GameScene')), camera: cam }, one);
  const zoom = Math.min(320 / sx, 180 / sy) * 0.85;
  assert.ok(Math.abs(f.camera.zoom - zoom) < 1e-6);
  assert.deepEqual([f.w, f.h], [Math.ceil(sx * zoom) + 16, Math.ceil(sy * zoom) + 16]);
  assert.deepEqual([fit(planOf(tag('GameScene', { width: '200', height: '100' })), null).w, fit(planOf(tag('GameScene')), null).h], [200, 180]);
});

test('the page lays a scene out at its size, scaled down when the page is narrower, with its buttons beside it', () => {
  const env: Env = {
    width: (s) => s.length * 6, convert: (s) => s, page: 'a:b.md', entry: () => undefined, children: () => [], category: () => [],
    itemName: () => undefined, itemPage: () => null, quest: () => null, recipes: () => null,
  };
  const n = tag('GameScene', { width: '400', height: '200' }, [tag('BoxAnnotation', { min: '0 0 0', max: '1 1 1' }, [{ type: 'text', value: '  two\n  words ' }])]);
  const wide = layoutPage([n], [], 500, env).ops.find((o) => o.kind === 'scene')!;
  assert.deepEqual([wide.w, wide.h], [400, 200]);
  const narrow = layoutPage([n], [], 219, env).ops.find((o) => o.kind === 'scene')!;
  assert.ok(narrow.kind === 'scene');
  assert.deepEqual([narrow.w, narrow.h, narrow.k, narrow.guessed, narrow.notes[0].tip], [200, 100, 0.5, false, ['two words']]);
  const guessed = layoutPage([tag('GameScene', {}, [tag('ImportStructureLib', { controller: 'a:b:1' })])], [], 500, { ...env, sceneBounds: () => undefined }).ops.find((o) => o.kind === 'scene')!;
  assert.ok(guessed.kind === 'scene' && guessed.guessed);
});
