// Turns a saved version's site data (public/data/v/<id>/) into the objects and manifest it is
// stored as in R2 (layout in src/lib/versionData.ts), and works out which objects the bucket lacks.
// Uploads nothing: it prints what an upload would write, and with --out writes the manifests and
// an upload list for the upload step: upload-<id>.tsv, one PUT per row, in order, with columns
// key, source file, bytes, Content-Type, Cache-Control. scripts/upload-versions.ts does the upload.
//
// Usage: node scripts/version-objects.ts [--have <objects list or folder>]... [--remote] [--out <dir>]
//          [--dist <site build>] <data dir> <id>...
// Versions are planned in the order given, each counting the ones before it as uploaded.
// --have: objects lists (objects.<hash>.txt) already in the bucket; --remote: read them from
// data.gtnh.app for the versions in r2-versions.json. --dist: also project the static file count.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  OBJECTS, manifestKey, objectName, objectsKey, extOf, type MovedVersions, type VersionManifest,
} from '../src/lib/versionData.ts';

export const sha20 = (b: Uint8Array) => createHash('sha1').update(b).digest('hex').slice(0, 20);
const NAMED = /^[0-9a-f]{20}\.[a-z0-9]+$/;

/** An object's bytes come from a file of the version, or were made here (the rewritten items.json). */
export interface Source {
  file?: string;
  data?: Buffer;
  bytes: number;
}

export interface Collected {
  id: string;
  files: number;
  manifest: VersionManifest;
  manifestText: string;
  manifestKey: string;
  objectsText: string;
  objects: Map<string, Source>;
}

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

type ItemsJson = { iconDir?: string; packed?: 1; items: Record<string, { i?: string }> };

/**
 * The quest icons go in by content too, and items.json names them so (iconDir "icons/", which the
 * manifest marks as named). Icons pooled or packed already (pack-icons.ts) are named by content.
 */
function itemsObject(root: string, dataDir: string, objects: Map<string, Source>): Buffer {
  const index = JSON.parse(readFileSync(join(root, 'items.json'), 'utf8')) as ItemsJson;
  const from = index.iconDir?.startsWith('/') ? join(dirname(dataDir), index.iconDir) : join(root, index.iconDir ?? 'icons/');
  const byName = !!index.iconDir?.startsWith('/') || index.packed === 1;
  const names = new Map<string, string>();
  const items: ItemsJson['items'] = {};
  for (const [key, info] of Object.entries(index.items)) {
    if (!info.i) {
      items[key] = info;
      continue;
    }
    let name = names.get(info.i);
    if (!name) {
      const file = join(from, info.i);
      if (byName && NAMED.test(info.i)) name = info.i;
      else name = objectName(sha20(readFileSync(file)), info.i);
      if (!objects.has(name)) objects.set(name, { file, bytes: statSync(file).size });
      names.set(info.i, name);
    }
    items[key] = { ...info, i: name };
  }
  return Buffer.from(JSON.stringify({ ...index, iconDir: 'icons/', items }));
}

/** The objects and manifest of one version's data (dataDir/v/<id>/). */
export function collect(dataDir: string, id: string): Collected {
  const root = join(dataDir, 'v', id);
  const objects = new Map<string, Source>();
  const files: Record<string, string> = {};
  const paths = walk(root)
    .map((f) => relative(root, f).split(sep).join('/'))
    .filter((p) => !p.startsWith('icons/') && p !== 'items.json')
    .sort();
  for (const p of paths) {
    const file = join(root, p);
    const name = objectName(sha20(readFileSync(file)), p);
    files[p] = name;
    if (!objects.has(name)) objects.set(name, { file, bytes: statSync(file).size });
  }
  let named: string[] | undefined;
  if (existsSync(join(root, 'items.json'))) {
    const data = itemsObject(root, dataDir, objects);
    const name = objectName(sha20(data), 'items.json');
    files['items.json'] = name;
    objects.set(name, { data, bytes: data.length });
    named = ['icons/'];
  }
  const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  const manifest: VersionManifest = { format: 1, id, files: sorted, ...(named ? { named } : {}) };
  const manifestText = JSON.stringify(manifest);
  return {
    id,
    files: paths.length + (named ? 1 : 0),
    manifest,
    manifestText,
    manifestKey: manifestKey(id, sha20(Buffer.from(manifestText))),
    objectsText: [...objects.keys()].sort().join('\n') + '\n',
    objects,
  };
}

export interface Plan {
  id: string;
  files: number;
  objects: number;
  bytes: number;
  added: string[];
  addedBytes: number;
  /** PutObject calls: each new object, the manifest and the objects list. */
  classA: number;
}

/** What uploading the version would write, given the objects the bucket has (updated in place). */
export function plan(c: Collected, have: Set<string>): Plan {
  const added: string[] = [];
  let bytes = 0, addedBytes = 0;
  for (const [name, s] of c.objects) {
    bytes += s.bytes;
    if (have.has(name)) continue;
    added.push(name);
    addedBytes += s.bytes;
    have.add(name);
  }
  return { id: c.id, files: c.files, objects: c.objects.size, bytes, added, addedBytes, classA: added.length + 2 };
}

/** Object names listed in objects.<hash>.txt files. */
export const parseObjects = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean);

const TYPES: Record<string, string> = {
  '.json': 'application/json', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8', '.bin': 'application/octet-stream',
  '.lang': 'text/plain; charset=utf-8', '.mcmeta': 'application/json', '.gif': 'image/gif', '.jpg': 'image/jpeg', '.webp': 'image/webp',
};
export const contentType = (path: string) => TYPES[extOf(path)] ?? 'application/octet-stream';
export const IMMUTABLE = 'public, max-age=31536000, immutable';

export const movedFile = fileURLToPath(new URL('../r2-versions.json', import.meta.url));
export function readMoved(file = movedFile): MovedVersions {
  if (!existsSync(file)) return { origin: 'https://data.gtnh.app/', moved: {} };
  const m = JSON.parse(readFileSync(file, 'utf8')) as Partial<MovedVersions>;
  return { origin: m.origin ?? 'https://data.gtnh.app/', moved: m.moved ?? {} };
}

/**
 * Files a site build would keep once the given versions are in R2: everything but their data and
 * the shared quest icons only they use.
 */
export function projectStatic(dist: string, moved: string[]): { now: number; after: number } {
  const all = walk(dist).map((f) => relative(dist, f).split(sep).join('/'));
  const gone = new Set(moved.map((id) => `data/v/${id}/`));
  const used = new Set<string>();
  const kept = ['latest', ...(existsSync(join(dist, 'data/v')) ? readdirSync(join(dist, 'data/v')).map((v) => `v/${v}`) : [])].filter(
    (d) => !gone.has(`data/${d}/`),
  );
  for (const d of kept) {
    const f = join(dist, 'data', d, 'items.json');
    if (!existsSync(f)) continue;
    const index = JSON.parse(readFileSync(f, 'utf8')) as ItemsJson;
    if (index.iconDir !== '/data/icons/') continue;
    for (const info of Object.values(index.items)) if (info.i) used.add(info.i);
  }
  const after = all.filter((p) => {
    if ([...gone].some((g) => p.startsWith(g))) return false;
    if (p.startsWith('data/icons/')) return used.has(p.slice('data/icons/'.length));
    return true;
  }).length;
  return { now: all.length, after };
}

function writeOut(out: string, c: Collected, p: Plan) {
  const at = (key: string) => {
    const f = join(out, key);
    mkdirSync(dirname(f), { recursive: true });
    return f;
  };
  writeFileSync(at(c.manifestKey), c.manifestText);
  writeFileSync(at(objectsKey(c.manifestKey)), c.objectsText);
  const rows = uploadRows(c, p, (name, data) => {
    const f = at(OBJECTS + name);
    writeFileSync(f, data);
    return f;
  }, (key) => resolve(join(out, key)));
  writeFileSync(join(out, `upload-${c.id}.tsv`), rows.map((r) => r.join('\t')).join('\n') + '\n');
}

export type UploadRow = [key: string, file: string, bytes: number, contentType: string, cacheControl: string];

/** The PUTs of an upload, in order: new objects, then the objects list, then the manifest. */
export function uploadRows(
  c: Collected, p: Plan, write: (name: string, data: Buffer) => string, fileOf: (key: string) => string,
): UploadRow[] {
  const rows: UploadRow[] = [];
  for (const name of p.added) {
    const s = c.objects.get(name)!;
    const file = s.file ?? write(name, s.data!);
    rows.push([OBJECTS + name, resolve(file), s.bytes, contentType(name), IMMUTABLE]);
  }
  // The objects list records objects that are all in by then, so it can go before the manifest.
  const ol = objectsKey(c.manifestKey);
  rows.push([ol, fileOf(ol), Buffer.byteLength(c.objectsText), contentType(ol), IMMUTABLE]);
  rows.push([c.manifestKey, fileOf(c.manifestKey), Buffer.byteLength(c.manifestText), contentType(c.manifestKey), IMMUTABLE]);
  return rows;
}

const mib = (n: number) => `${(n / 1048576).toFixed(1)} MiB`;
const num = (n: number) => n.toLocaleString('en-US');

async function main(args: string[]) {
  const have = new Set<string>();
  let out = '', dist = '', remote = false;
  const pos: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--have') {
      const p = args[++i];
      const files = statSync(p).isDirectory() ? walk(p).filter((f) => /objects\.[0-9a-f]+\.txt$/.test(f)) : [p];
      for (const f of files) for (const n of parseObjects(readFileSync(f, 'utf8'))) have.add(n);
    } else if (a === '--out') out = args[++i];
    else if (a === '--dist') dist = args[++i];
    else if (a === '--remote') remote = true;
    else pos.push(a);
  }
  const [dataDir, ...ids] = pos;
  if (!dataDir || !ids.length) throw new Error('usage: version-objects.ts [options] <data dir> <id>...');
  if (remote) {
    const { origin, moved } = readMoved();
    for (const [id, key] of Object.entries(moved)) {
      const r = await fetch(new URL(objectsKey(key), origin));
      if (!r.ok) throw new Error(`${id}: ${r.url} HTTP ${r.status}`);
      for (const n of parseObjects(await r.text())) have.add(n);
    }
  }
  const inBucket = have.size;
  let files = 0, objects = 0, bytes = 0, addedN = 0, addedB = 0, classA = 0;
  console.log('| Version | Files | Objects | Size | New objects | New size | Class A |\n|---|--:|--:|--:|--:|--:|--:|');
  for (const id of ids) {
    const c = collect(resolve(dataDir), id);
    const p = plan(c, have);
    if (out) writeOut(out, c, p);
    console.log(`| ${id} | ${num(p.files)} | ${num(p.objects)} | ${mib(p.bytes)} | ${num(p.added.length)} | ${mib(p.addedBytes)} | ${num(p.classA)} |`);
    files += p.files, objects += p.objects, bytes += p.bytes, addedN += p.added.length, addedB += p.addedBytes, classA += p.classA;
  }
  console.log(`| all | ${num(files)} | ${num(objects)} | ${mib(bytes)} | ${num(addedN)} | ${mib(addedB)} | ${num(classA)} |`);
  console.log(
    `\nAlready in the bucket: ${num(inBucket)} objects. ` +
      `Stored once across these versions: ${num(addedN)} new objects for ${num(objects)} (${(objects / Math.max(addedN, 1)).toFixed(2)}x), ` +
      `${mib(addedB)} for ${mib(bytes)} (${(bytes / Math.max(addedB, 1)).toFixed(2)}x). Dry run: nothing uploaded.`,
  );
  if (dist) {
    const s = projectStatic(resolve(dist), ids);
    console.log(`Static files: ${num(s.now)} now, ${num(s.after)} with ${ids.join(', ')} in R2.`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
