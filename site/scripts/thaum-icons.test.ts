// Which icon an entry gets and which icons get a light tile, on made-up items and pixels; and NEI's button to a recipe's
// research, on NEI's own recipe window.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Screen } from '../src/gui/screen.ts';
import { siteModules } from './site-modules.ts';

const keys = ['Mod:Rod@0', 'Mod:Rod@237#aaaa1111', 'Mod:Table@2', 'Mod:Table@3', 'Mod:Glyph@1', 'Thaumcraft:Thing@0', 'Mod:Plain@0'];
const names = ['Rod', 'Long Rod', 'Study Table', 'Desk', 'Other', 'Thing', 'Plain'];
const tab = (id: string, kind: string, file: number, width = 166) => ({ id, name: id, kind, count: 2, chunks: [[file, 2]], catalysts: [], height: 130, yShift: 0, width });
const files: Record<string, unknown> = {
  'nei/items.json': { format: 2, keys, names, mods: keys.map(() => -1), modNames: [], icons: keys.map(() => -1), sheets: [], ore: [] },
  'nei/handlers.json': { format: 1, handlers: [tab('thaumcraft.infusion', 'generic', 0), tab('crafting.shaped', 'shaped', 1), tab('gt.mixer', 'generic', 0)] },
  'nei/recipes/0.json': { h: 0, r: [{ ps: [{ x: 75, y: 5, r: 1, s: 5 }] }, { ps: [{ x: 75, y: 5, r: 1, s: 6 }] }] },
  'nei/recipes/1.json': { h: 1, r: [{ w: 1, g: [0], o: 6 }, { w: 1, g: [0], o: 5 }] },
  'thaumonomicon/recipes.json': { 'thaumcraft.infusion': { 1: [['KEY', 3, 'Entry'], ['TWO', 1, 'Second']] }, 'crafting.shaped': { 1: [['KEY', 4, 'Entry']] } },
  'items.json': { items: { 'Mod:QuestOnly@0': { n: 'Quest Only' } } },
};
let asked: string[] = [];
const src = siteModules(async (url) => {
  asked.push(url);
  const name = Object.keys(files).filter((f) => url.endsWith(`/${f}`)).sort((a, b) => b.length - a.length)[0];
  return name ? Response.json(files[name]) : new Response('', { status: 404 });
});
Object.assign(document, { body: { classList: { contains: () => false } } });
const quiet = () => new Promise((r) => setTimeout(r, 20));

test('an entry\'s icon is its own item, the same one under another number, or none', async () => {
  const { iconKey } = await src<typeof import('../src/thaum/icons.ts')>('thaum/icons.ts');
  const { loadItems } = await src<typeof import('../src/gui/items.ts')>('gui/items.ts');
  const { loadItemKeys } = await src<typeof import('../src/itemKeys.ts')>('itemKeys.ts');
  await loadItems();
  // Nothing is settled before NEI's items are there.
  assert.equal(iconKey('mod:table@1', 'Study Table'), null);
  await loadItemKeys();
  assert.equal(iconKey('mod:table@3', 'Whatever'), 'Mod:Table@3');
  assert.equal(iconKey('mod:table@1', 'study table'), 'Mod:Table@2');
  assert.equal(iconKey('mod:rod@81#aaaa1111', 'Something'), 'Mod:Rod@237#aaaa1111');
  assert.equal(iconKey('mod:questonly@0', 'Else'), 'Mod:QuestOnly@0');
  // Another item of the same id is not taken for it.
  assert.equal(iconKey('mod:glyph@20', 'Glyph of Something'), null);
  assert.equal(iconKey('gone:item@4', 'Rod'), null);
});

test('a light tile is for icons that are dark or see-through, by their pixels', async () => {
  const { seenOn, SLOT_GROUND, TILE_GROUND } = await src<typeof import('../src/thaum/icons.ts')>('thaum/icons.ts');
  /** An icon of 32 x 32 with `n` pixels of a colour. */
  const icon = (n: number, r: number, g: number, b: number, a = 255) => Uint8ClampedArray.from({ length: 32 * 32 * 4 }, (_, i) => (i < n * 4 ? [r, g, b, a][i % 4] : 0));
  const on = (px: Uint8ClampedArray) => seenOn(px, TILE_GROUND);
  assert.equal(on(icon(100, 20, 20, 24)), 'light'); // a thin black pipe
  assert.equal(on(icon(400, 90, 90, 100, 60)), 'light'); // grey glass
  assert.equal(on(icon(40, 200, 10, 10)), 'fine'); // small but bright
  assert.equal(on(icon(500, 220, 200, 90)), 'fine');
  assert.equal(on(icon(600, 0, 0, 0)), 'fine'); // a large black block
  assert.equal(on(icon(0, 0, 0, 0)), 'empty');
  assert.equal(on(icon(12, 250, 250, 210, 120)), 'empty'); // a glimmer
  assert.equal(seenOn(icon(600, 20, 20, 24), SLOT_GROUND), 'light');
});

test('NEI\'s recipes have a button to their research, whose list loads with the first that can be in it', async () => {
  const { RecipeScreen } = await src<typeof import('../src/nei/recipeScreen.ts')>('nei/recipeScreen.ts');
  const { NeiResearch, overlays } = await src<typeof import('../src/neiResearch.ts')>('neiResearch.ts');
  const { loadNei } = await src<typeof import('../src/nei/data.ts')>('nei/data.ts');
  const { Screen: Base } = await src<typeof import('../src/gui/screen.ts')>('gui/screen.ts');
  await loadNei();
  const window = (handler: number, modern: boolean, recipes = [0, 1]) => {
    const s = new RecipeScreen(null, 'recipe', 'Thaumcraft:Thing@0', [{ handler, recipes }], () => {});
    Object.assign(s, { modern });
    s.layout(500, 400);
    return s;
  };
  let screen: Screen | null = null, on = true;
  const opened: unknown[] = [];
  const list = new NeiResearch(() => screen, () => on, (from, key, page) => opened.push([from, key, page]));
  /** Where the button is, from all the places it answers at. */
  const find = () => {
    const at: [number, number][] = [];
    for (let y = 0; y < 400; y++) for (let x = 0; x < 500; x++) if (list.covers(x, y)) at.push([x, y]);
    return at;
  };
  const wants = () => asked.filter((u) => u.endsWith('thaumonomicon/recipes.json')).length;
  screen = window(2, true);
  assert.deepEqual([find(), wants()], [[], 0]);
  // Plain crafting only counts for a mod of the family.
  screen = window(1, true, [0]);
  find();
  await quiet();
  assert.deepEqual([find(), wants()], [[], 0]);
  screen = window(1, true, [0, 1]);
  find();
  await quiet();
  assert.deepEqual([find().length, wants()], [12 * 12, 1]);
  for (const modern of [true, false]) {
    screen = window(0, modern, [1]);
    const at = find();
    assert.equal(at.length, 12 * 12);
    const w = screen as unknown as { placed(): { x: number; y: number; h: number }[]; container(): { x: number; y: number; w: number; h: number } };
    const [p] = w.placed(), c = w.container(), [x, y] = at[0];
    // Above NEI's own three buttons, beside the recipe, inside the window.
    const top = modern ? p.y + p.h - 6 - 3 * 14 : p.y + p.h - 18 - 2 * 13;
    assert.ok(x >= p.x + 154 && y + 12 <= top && y >= c.y, `${x},${y} ${top}`);
    assert.deepEqual(list.tooltip(x, y), ['Open in the Thaumonomicon', '§7Entry', '§8Also in Second']);
    const all = overlays([{ covers: () => false, draw() {}, mouseDown: () => assert.fail('not there'), tooltip: () => null }, list]);
    assert.ok(all.covers(x, y) && !all.covers(0, 0) && all.tooltip(0, 0) === null);
    opened.length = 0;
    all.mouseDown(x, y, 1);
    all.mouseDown(x, y, 0);
    assert.deepEqual(opened, [[screen, 'KEY', 3]]);
  }
  on = false;
  assert.deepEqual(find(), []);
  on = true;
  screen = new (class extends Base {
    build() {}
    route() {
      return '#/';
    }
  })(null);
  assert.deepEqual([find(), wants()], [[], 1]);
});
