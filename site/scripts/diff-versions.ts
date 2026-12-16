// Compares the NEI recipes of every two versions in public/data (latest/ and v/<id>/) and writes
// what changed to data/changes/<older>..<newer>.json, for the site's version compare.
//
// Usage: node scripts/diff-versions.ts [data dir]
//
// Recipes are compared by content, with items as their keys rather than their index in a version's
// items.json, so the same recipe in two versions is equal however the item tables moved. A recipe
// only in one version is added or removed; an added and a removed recipe of the same handler that
// make the same things are paired up as one changed recipe.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { versionOrder, pairFile, diffVersions, type VersionData } from '../src/compare/recipes.ts';
import type { NeiHandlers, NeiItems, NeiRecipeChunk } from '../src/nei/model.ts';

const dir = resolve(process.argv[2] ?? 'public/data');
const out = join(dir, 'changes');

const subdirs = (d: string) => (existsSync(d) ? readdirSync(d).filter((n) => statSync(join(d, n)).isDirectory()) : []);
const json = <T>(p: string) => JSON.parse(readFileSync(p, 'utf8')) as T;

function load(id: string): VersionData | null {
  const vdir = id === 'latest' ? join(dir, 'latest') : join(dir, 'v', id);
  const nei = join(vdir, 'nei');
  if (!existsSync(join(nei, 'handlers.json')) || !existsSync(join(nei, 'items.json'))) return null;
  const items = json<NeiItems>(join(nei, 'items.json'));
  const hs = json<NeiHandlers>(join(nei, 'handlers.json'));
  const recipes = hs.handlers.map(() => [] as NeiRecipeChunk['r']);
  for (const f of readdirSync(join(nei, 'recipes')).sort((a, b) => parseInt(a) - parseInt(b))) {
    const c = json<NeiRecipeChunk>(join(nei, 'recipes', f));
    // Chunks hold one handler's recipes each, in order (build-recipes.ts).
    recipes[c.h].push(...c.r);
  }
  return { id, items, handlers: hs.handlers, pics: hs.pics ?? [], recipes };
}

const ids = versionOrder(['latest', ...subdirs(join(dir, 'v'))]);
const data = new Map<string, VersionData>();
for (const id of ids) {
  const d = load(id);
  if (d) data.set(id, d);
  else console.log(`${id}: no recipe data, skipped`);
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const have = ids.filter((id) => data.has(id));
for (let i = 0; i < have.length; i++) {
  for (let j = i + 1; j < have.length; j++) {
    const t = performance.now();
    const changes = diffVersions(data.get(have[i])!, data.get(have[j])!);
    const text = JSON.stringify(changes);
    writeFileSync(join(out, pairFile(have[i], have[j])), text);
    const n = changes.handlers.reduce((s, h) => [s[0] + h.add.length, s[1] + h.del.length, s[2] + h.chg.length], [0, 0, 0]);
    console.log(
      `${have[i]} -> ${have[j]}: +${n[0]} -${n[1]} ~${n[2]} recipes in ${changes.handlers.length} handlers, ` +
        `${(text.length / 1048576).toFixed(1)} MB, ${((performance.now() - t) / 1000).toFixed(1)} s`,
    );
  }
}
