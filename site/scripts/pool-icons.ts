// Moves the quest icons of every version in public/data (latest/ and v/<id>/) into one shared
// folder, data/icons/, named by their content, so an icon that is the same in several versions is
// stored once. Each version's items.json is pointed at the shared folder. Versions served from R2
// (r2-versions.json) keep their own icons, which leave the build with the rest of their data.
//
// Usage: node scripts/pool-icons.ts [data dir]

import { existsSync, readdirSync, readFileSync, writeFileSync, copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { extname, join, resolve } from 'node:path';
import { readMoved } from './version-objects.ts';

const dir = resolve(process.argv[2] ?? 'public/data');
const pool = join(dir, 'icons');
mkdirSync(pool, { recursive: true });

const moved = readMoved().moved;
const saved = existsSync(join(dir, 'v')) ? readdirSync(join(dir, 'v')).filter((id) => !moved[id]) : [];
const versions = ['latest', ...saved.map((id) => join('v', id))];
let icons = 0;
for (const v of versions) {
  const itemsFile = join(dir, v, 'items.json');
  if (!existsSync(itemsFile)) continue;
  const index = JSON.parse(readFileSync(itemsFile, 'utf8')) as { iconDir?: string; items: Record<string, { i?: string }> };
  if (index.iconDir?.startsWith('/')) continue; // done already
  const pooled = new Map<string, string>();
  for (const info of Object.values(index.items)) {
    if (!info.i) continue;
    let name = pooled.get(info.i);
    if (!name) {
      const file = join(dir, v, index.iconDir ?? 'icons/', info.i);
      name = createHash('sha1').update(readFileSync(file)).digest('hex').slice(0, 20) + extname(file);
      if (!existsSync(join(pool, name))) copyFileSync(file, join(pool, name));
      pooled.set(info.i, name);
      icons++;
    }
    info.i = name;
  }
  index.iconDir = '/data/icons/';
  writeFileSync(itemsFile, JSON.stringify(index));
  rmSync(join(dir, v, 'icons'), { recursive: true, force: true });
}
console.log(`icons: ${icons} in ${versions.length} versions, ${readdirSync(pool).length} files shared`);
