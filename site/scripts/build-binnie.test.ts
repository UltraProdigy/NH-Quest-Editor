import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildBinnie, described, EXPORT, report, tolerance } from './build-binnie.ts';
import { argsOf, leadsTo, madeBy, placeAt, placeFor, readBinnie, searchBinnie } from '../src/binnie/model.ts';

const i = (item: string, more = {}) => ({ item, ...more });
const bee = (id: string, name: string, more = {}) => ({ id, name, complexity: 1, item: i('f:queen@0', { nbt: `{${id}}` }), ...more });
const RAW = {
  format: EXPORT, binnieVersion: '1', forestryVersion: '4', warnings: [],
  bees: {
    species: [
      bee('x.forest', 'Forest', { binomial: 'nigrocincta', by: 'Sengir', text: 'Lives|in woods.|Me', branch: 'honey', speed: 0.6, speedName: 'Slower', active: 'day', cave: false, territory: [9, 6, 9], temperature: 'Normal', temperatureTolerance: 'BOTH_1', products: [i('f:comb@0', { chance: 0.3 })] }),
      bee('x.meadow', 'Meadow', { branch: 'honey' }), bee('x.common', 'Common', { secret: true }), bee('y.common', 'Common'),
    ],
    branches: [{ id: 'rare', name: 'for.genus.rare', scientific: 'Rara', levels: [], species: ['y.common', 'y.common'] }, { id: 'honey', name: 'Honey', scientific: 'Apis', levels: [['FAMILY', 'Apidae'], ['GENUS', 'Apis']], species: ['x.meadow', 'x.forest', 'x.gone'] }],
    mutations: [{ a: 'x.forest', b: 'x.meadow', made: 'x.common', chance: 15, needs: ['At night'] }, { a: 'x.forest', b: 'x.gone', made: 'y.common', chance: 5 }],
  },
  trees: {
    species: [
      { id: 't.oak', name: 'Oak', complexity: 1, height: 1.25, girth: 2, fruits: [i('f:apple@0')], family: 'pome', bears: ['pome'], log: i('m:log@0'), plank: i('m:planks@0') },
      { id: 't.pine', name: 'Pine', complexity: 1, fruits: [], bears: ['pome'], log: i('m:log@0') },
    ],
    branches: [], mutations: [],
  },
  flowers: { species: [{ id: 'fl.rose', name: 'Rose', complexity: 1, ph: 'Acid', days: 1.5 }], branches: [], mutations: [] },
  colours: { colours: [{ id: 0, name: 'Red', rgb: 0xff0000 }, { id: 1, name: 'Blue', rgb: 255 }, { id: 2, name: 'Purple', rgb: 0xff00ff }], mixes: [[0, 1, 2, 80]] },
  planks: [{ item: i('m:planks@0'), text: 'Sturdy wood.' }],
};
function world(run: (src: string, out: string) => void) {
  const root = mkdtempSync(join(tmpdir(), 'binnie-'));
  try {
    mkdirSync(join(root, 'src'));
    writeFileSync(join(root, 'src', 'binnie.json'), JSON.stringify(RAW));
    run(join(root, 'src'), join(root, 'out'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('the build: species with their branch, mutations, fruit, wood and colours', () => world((src, out) => {
  const s = buildBinnie(src, out), read = (f: string) => JSON.parse(readFileSync(join(out, f), 'utf8')), all = readBinnie(read('index.json')), { pages } = all, [bees, trees, flowers] = all.bases;
  const forest = pages['bees/forest'];
  assert.deepEqual([forest.latin, forest.by, forest.text, forest.signed], ['Apis nigrocincta', 'Sengir', 'Lives in woods.', 'Me']);
  assert.deepEqual(forest.facts, [['Speed', 'Slower (0.6)'], ['Territory', '9 x 6 x 9'], ['Active', 'By day'], ['Under a roof', 'Needs open sky'], ['Temperature', 'Normal (±1)'], ['Complexity', '1']]);
  assert.deepEqual(forest.gives, [{ name: 'Products', items: [['f:comb@0', 0.3]] }]);
  // Two of a name have pages of their own; a mutation with a species that isn't shown is left out.
  assert.deepEqual(bees.groups, [{ name: 'Honey', pages: ['bees/branch-honey', 'bees/forest', 'bees/meadow'] }, { name: 'Rara', pages: ['bees/branch-rara', 'bees/common-2'] }, { name: 'Without a branch', pages: ['bees/common'] }]);
  assert.deepEqual(madeBy(bees, 'bees/common'), [['bees/forest', 'bees/meadow', 'bees/common', 15, ['At night']]]);
  assert.deepEqual([leadsTo(bees, 'bees/meadow').length, madeBy(bees, 'bees/common-2').length], [1, 0]);
  assert.deepEqual(trees.groups.map((g) => g.name), ['Without a branch', 'Fruit', 'Wood', 'Planks']);
  assert.deepEqual(pages['trees/fruit-apple-0'].lists, [{ name: 'Bear it', pages: ['trees/oak'] }, { name: 'Could bear it', pages: ['trees/pine'] }]);
  assert.deepEqual([pages['trees/wood-log-0'].lists![0].pages, pages['trees/planks-planks-0'].text], [['trees/oak', 'trees/pine'], 'Sturdy wood.']);
  assert.deepEqual([pages['flowers/colour-purple'].rgb, madeBy(flowers, 'flowers/colour-purple')], [0xff00ff, [['flowers/colour-red', 'flowers/colour-blue', 'flowers/colour-purple', 80]]]);
  assert.match(report(s), /7 species, 2 branches, 1 mutations/);
  assert.equal(read('previews.json').pages['bees/common'][1], 'Bred from Forest + Meadow (15%).');
  assert.match(readFileSync(join(out, 'NOTICE.txt'), 'utf8'), /Lesser General Public License/);

  writeFileSync(join(src, 'items.json'), JSON.stringify({ keys: ['Forestry:beeDroneGE@0#1', 'Forestry:beePrincessGE@0#2'], species: { 0: 'x.forest', 1: 'x.forest' } }));
  buildBinnie(src, join(out, 'nei'), src);
  const listed = JSON.parse(readFileSync(join(out, 'nei', 'index.json'), 'utf8')).pages;
  assert.deepEqual([listed['bees/forest'].item, listed['bees/meadow'].item], ['forestry:beeprincessge@0#2', forest.item && pages['bees/meadow'].item]);

  const at = (...args: string[]) => argsOf(placeAt(all, args));
  assert.deepEqual([at('bees', 'forest'), at('bees', 'nope'), at('nope'), at()], [['bees', 'forest'], ['bees'], [], []]);
  const about = (item: string, uid?: string) => { const p = placeFor(all, item, uid); return p && argsOf(p); };
  assert.deepEqual([about('ExtraBees:dictionary@1'), about('f:drone@0#1', 'x.meadow'), about('f:apple@0'), about('f:none@0')], [['bees'], ['bees', 'meadow'], ['trees', 'fruit-apple-0'], null]);
  assert.deepEqual([searchBinnie(all, 'fore'), searchBinnie(all, 'apis nig'), searchBinnie(all, ' ')], [['bees/forest'], ['bees/forest'], []]);
}));

test('a failed or unknown export is refused, and texts and tolerances are read', () => world((src, out) => {
  assert.deepEqual([tolerance('UP_2'), tolerance('NONE'), tolerance()], [' (+2)', '', '']);
  assert.deepEqual([described('One line.'), described('Text.|'), described()], [{ text: 'One line.' }, { text: 'Text.' }, {}]);
  for (const bad of [{ format: 'x' }, { format: EXPORT }]) {
    writeFileSync(join(src, 'binnie.json'), JSON.stringify(bad));
    assert.throws(() => buildBinnie(src, out), /unknown format|None of the databases/);
  }
  assert.ok(!existsSync(out));
}));
