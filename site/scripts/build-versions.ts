// Lists the versions in public/data (latest/ and v/<id>/) in versions.json, with the texture
// domains each one ships (its assets/<domain>/ folders).
//
// Usage: node scripts/build-versions.ts [data dir]
// Optional env: DAILY_TAG (the daily build the latest data comes from, for its label).

import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { VersionInfo } from '../src/version.ts';

const dir = resolve(process.argv[2] ?? 'public/data');
const subdirs = (d: string) =>
  existsSync(d) ? readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name) : [];
const assets = (d: string) => subdirs(join(d, 'assets')).sort();

const tag = process.env.DAILY_TAG ?? '';
const versions: VersionInfo[] = [
  { id: 'latest', label: tag ? `Daily ${tag.replace(/^daily-/, '')}` : 'Latest daily', assets: assets(join(dir, 'latest')) },
];
for (const id of subdirs(join(dir, 'v')).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))) {
  versions.push({ id, label: id, assets: assets(join(dir, 'v', id)) });
}
writeFileSync(join(dir, 'versions.json'), JSON.stringify({ format: 1, versions }));
console.log(`versions: ${versions.map((v) => v.id).join(', ')}`);
