// Takes the saved versions served from R2 (r2-versions.json) out of the site build: removes their
// data/v/<id>/ and gives their versions.json entry the manifest's address. Also lists there the books each
// version has data for (<version>/books/<id>/index.json), which is what makes the site show them, and its languages
// (<version>/lang/index.json). Run after the steps that still read their data (pack-icons, build-versions, diff-versions).
// An empty list moves nothing.
// A version whose manifest data.gtnh.app doesn't serve fails the build (upload first, list it after).
//
// Usage: node scripts/move-versions.ts [--no-check] [data dir]

import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collect, readMoved } from './version-objects.ts';
import type { MovedVersions } from '../src/lib/versionData.ts';
import type { VersionInfo } from '../src/version.ts';
import { BOOK_IDS } from '../src/routes.ts';

/** Whether a URL answers HEAD with 2xx, tried a few times. */
export async function reachable(url: string, tries = 3): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    try {
      if ((await fetch(url, { method: 'HEAD' })).ok) return true;
    } catch {
      // network error: try again
    }
    if (i < tries - 1) await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
  }
  return false;
}

export async function moveVersions(
  dir: string, moved: MovedVersions, log = console.log, check: (url: string) => Promise<boolean> = reachable,
): Promise<string[]> {
  const listFile = join(dir, 'versions.json');
  const list = JSON.parse(readFileSync(listFile, 'utf8')) as { format: number; versions: VersionInfo[] };
  for (const v of list.versions) {
    const books = BOOK_IDS.filter((id) => existsSync(join(dir, v.id === 'latest' ? 'latest' : join('v', v.id), 'books', id, 'index.json')));
    if (books.length) v.books = books;
    const lang = join(dir, v.id === 'latest' ? 'latest' : join('v', v.id), 'lang', 'index.json');
    if (existsSync(lang)) v.lang = (JSON.parse(readFileSync(lang, 'utf8')) as { languages: { code: string }[] }).languages.map((l) => l.code);
  }
  const done: string[] = [];
  for (const [id, key] of Object.entries(moved.moved)) {
    const entry = list.versions.find((v) => v.id === id);
    const local = join(dir, 'v', id);
    if (!entry || !existsSync(local)) {
      log(`${id}: not in this build, skipped`);
      continue;
    }
    const href = new URL(key, moved.origin).href;
    if (!(await check(href))) throw new Error(`${id}: ${href} isn't reachable. Upload the version before listing it in r2-versions.json.`);
    // The site reads what was uploaded; data built differently since needs its changes uploaded.
    const built = collect(dir, id).manifestKey;
    if (built !== key) {
      log(`::warning title=Saved version differs from R2::${id} was built as ${built}, the site serves ${key}. ` +
        `Plan the upload with scripts/version-objects.ts --remote public/data ${id}.`);
    }
    rmSync(local, { recursive: true, force: true });
    entry.manifest = href;
    done.push(id);
  }
  writeFileSync(listFile, JSON.stringify(list));
  if (done.length) log(`from R2: ${done.join(', ')}`);
  return done;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const check = args.includes('--no-check') ? async () => true : reachable;
  moveVersions(resolve(args.find((a) => !a.startsWith('--')) ?? 'public/data'), readMoved(), console.log, check).catch((e) => {
    console.error(`::error title=Saved versions::${e instanceof Error ? e.message : e}`);
    process.exit(1);
  });
}
