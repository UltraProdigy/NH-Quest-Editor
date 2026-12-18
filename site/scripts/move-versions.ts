// Takes the saved versions served from R2 (r2-versions.json) out of the site build: removes their
// data/v/<id>/ and gives their versions.json entry the manifest's address. Run after the steps that
// still read their data (pool-icons, build-versions, diff-versions). An empty list changes nothing.
//
// Usage: node scripts/move-versions.ts [data dir]

import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collect, readMoved } from './version-objects.ts';
import type { MovedVersions } from '../src/lib/versionData.ts';
import type { VersionInfo } from '../src/version.ts';

export function moveVersions(dir: string, moved: MovedVersions, log = console.log): string[] {
  const listFile = join(dir, 'versions.json');
  const list = JSON.parse(readFileSync(listFile, 'utf8')) as { format: number; versions: VersionInfo[] };
  const done: string[] = [];
  for (const [id, key] of Object.entries(moved.moved)) {
    const entry = list.versions.find((v) => v.id === id);
    const local = join(dir, 'v', id);
    if (!entry || !existsSync(local)) {
      log(`${id}: not in this build, skipped`);
      continue;
    }
    // The site reads what was uploaded; data built differently since needs its changes uploaded.
    const built = collect(dir, id).manifestKey;
    if (built !== key) {
      log(`::warning title=Saved version differs from R2::${id} was built as ${built}, the site serves ${key}. ` +
        `Plan the upload with scripts/version-objects.ts --remote public/data ${id}.`);
    }
    rmSync(local, { recursive: true, force: true });
    entry.manifest = new URL(key, moved.origin).href;
    done.push(id);
  }
  writeFileSync(listFile, JSON.stringify(list));
  if (done.length) log(`from R2: ${done.join(', ')}`);
  return done;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  moveVersions(resolve(process.argv[2] ?? 'public/data'), readMoved());
}
