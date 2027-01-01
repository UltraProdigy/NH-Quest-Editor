// The books' item keys as NEI's, on a made-up item table.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { siteModules } from './site-modules.ts';

const keys = ['Mod:Aspect@0#aaaa1111', 'Mod:Aspect@0#bbbb2222', 'Mod:Phial@0', 'Mod:Phial@1#aaaa1111', 'Mod:Jar@0'];
const files: Record<string, unknown> = {
  'nei/items.json': { format: 2, keys, names: keys, mods: keys.map(() => -1), modNames: [], icons: keys.map(() => -1), sheets: [], ore: [] },
  'nei/handlers.json': { format: 1, handlers: [] },
};
const src = siteModules(async (url) => {
  const name = Object.keys(files).find((f) => url.endsWith(`/${f}`));
  return name ? Response.json(files[name]) : new Response('', { status: 404 });
});

test('items told apart by NBT are found by it, whatever meta they are written with', async () => {
  const { loadItemKeys, neiKey } = await src<typeof import('../src/itemKeys.ts')>('itemKeys.ts');
  await loadItemKeys();
  assert.equal(neiKey('mod:aspect@1#bbbb2222'), 'Mod:Aspect@0#bbbb2222');
  assert.equal(neiKey('mod:aspect#bbbb2222'), 'Mod:Aspect@0#bbbb2222');
  assert.equal(neiKey('mod:phial@1#aaaa1111'), 'Mod:Phial@1#aaaa1111');
  // NBT that NEI doesn't list: the plain item.
  assert.equal(neiKey('mod:jar#cccc3333'), 'Mod:Jar@0');
});
