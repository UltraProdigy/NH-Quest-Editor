import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { collect, plan, parseObjects, projectStatic, contentType, uploadRows, IMMUTABLE } from './version-objects.ts';
import { moveVersions } from './move-versions.ts';
import { extOf, objectOf, remoteUrl, savedPath, objectsKey, manifestKey, isManifest, type VersionManifest } from '../src/lib/versionData.ts';

const sha = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 20);

function tree(files: Record<string, string | object>) {
  const dir = mkdtempSync(join(tmpdir(), 'vobj-'));
  for (const [p, c] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), typeof c === 'string' ? c : JSON.stringify(c));
  }
  return dir;
}

test('paths resolve through the manifest, quest icons by their own name', () => {
  const m: VersionManifest = { format: 1, id: '2.9.3', files: { 'nei/icons/0.png': 'aaaaaaaaaaaaaaaaaaaa.png' }, named: ['icons/'] };
  assert.equal(extOf('nei/icons/0.PNG'), '.png');
  assert.equal(extOf('nei/.hidden'), '');
  assert.equal(extOf('a.b/c'), '');
  assert.equal(objectOf(m, 'nei/icons/0.png'), 'aaaaaaaaaaaaaaaaaaaa.png');
  assert.equal(objectOf(m, '/nei/icons/0.png'), 'aaaaaaaaaaaaaaaaaaaa.png');
  assert.equal(objectOf(m, 'nei/icons/1.png'), null);
  assert.equal(objectOf(m, 'icons/0123456789abcdef0123.png'), '0123456789abcdef0123.png');
  assert.equal(objectOf(m, 'icons/../questbook.json'), null);
  assert.equal(objectOf(m, 'icons/0123456789abcdef0123.png/x'), null);
  assert.equal(remoteUrl('https://data.gtnh.app', m, 'nei/icons/0.png'), 'https://data.gtnh.app/versions/o/aaaaaaaaaaaaaaaaaaaa.png');
  assert.equal(remoteUrl('https://data.gtnh.app/', m, 'nope.json'), null);
  assert.deepEqual(savedPath('data/v/2.9.3/nei/index/4.json'), { id: '2.9.3', path: 'nei/index/4.json' });
  assert.equal(savedPath('data/latest/nei/index/4.json'), null);
  assert.equal(manifestKey('2.9.3', 'ab'), 'versions/2.9.3/manifest.ab.json');
  assert.equal(objectsKey('versions/2.9.3/manifest.ab.json'), 'versions/2.9.3/objects.ab.txt');
  assert.ok(isManifest(m));
  assert.ok(!isManifest({ format: 2, id: 'x', files: {} }));
  assert.equal(contentType('x.json'), 'application/json');
});

const items = (iconDir: string, a: string, b: string) => ({
  format: 1,
  iconDir,
  items: { 'x:a@0': { n: 'A', i: a }, 'x:b@0': { n: 'B', i: b }, 'x:c@0': { n: 'C', i: a }, 'x:d@0': { n: 'D' } },
  mods: {},
});

test('identical files are stored once, and pooled or not the version comes out the same', () => {
  const ia = sha('icon a') + '.png', ib = sha('icon b') + '.png';
  const dir = tree({
    // 2.9.0 still has its own icons; 2.9.1's were pooled into data/icons by pool-icons.ts.
    'data/v/2.9.0/questbook.json': '{"q":1}',
    'data/v/2.9.0/nei/icons/0.png': 'sheet',
    'data/v/2.9.0/nei/icons/1.png': 'sheet',
    'data/v/2.9.0/icons/a.png': 'icon a',
    'data/v/2.9.0/icons/b.png': 'icon b',
    'data/v/2.9.0/items.json': items('icons/', 'a.png', 'b.png'),
    'data/v/2.9.1/questbook.json': '{"q":2}',
    'data/v/2.9.1/nei/icons/0.png': 'sheet',
    'data/v/2.9.1/nei/icons/1.png': 'sheet',
    'data/v/2.9.1/items.json': items('/data/icons/', ia, ib),
    ['data/icons/' + ia]: 'icon a',
    ['data/icons/' + ib]: 'icon b',
  });
  try {
    const data = join(dir, 'data');
    const a = collect(data, '2.9.0'), b = collect(data, '2.9.1');
    assert.equal(a.files, 4);
    assert.deepEqual(Object.keys(a.manifest.files), ['items.json', 'nei/icons/0.png', 'nei/icons/1.png', 'questbook.json']);
    assert.deepEqual(a.manifest.named, ['icons/']);
    assert.equal(a.manifest.files['nei/icons/0.png'], sha('sheet') + '.png');
    assert.equal(a.manifest.files['nei/icons/1.png'], a.manifest.files['nei/icons/0.png']);
    // sheet, both icons, questbook, items.json
    assert.equal(a.objects.size, 5);
    assert.equal(a.manifest.files['items.json'], b.manifest.files['items.json']);
    const rewritten = JSON.parse(a.objects.get(a.manifest.files['items.json'])!.data!.toString());
    assert.equal(rewritten.iconDir, 'icons/');
    assert.equal(rewritten.items['x:a@0'].i, ia);
    assert.equal(rewritten.items['x:c@0'].i, ia);
    assert.equal(rewritten.items['x:d@0'].i, undefined);
    assert.equal(objectOf(a.manifest, `icons/${rewritten.items['x:b@0'].i}`), ib);
    assert.equal(a.manifestKey, collect(data, '2.9.0').manifestKey);
    assert.match(a.manifestKey, /^versions\/2\.9\.0\/manifest\.[0-9a-f]{20}\.json$/);
    assert.deepEqual(parseObjects(a.objectsText), [...a.objects.keys()].sort());

    const have = new Set<string>();
    const pa = plan(a, have);
    assert.deepEqual([pa.objects, pa.added.length, pa.classA], [5, 5, 7]);
    const pb = plan(b, have);
    // Only 2.9.1's questbook is new.
    assert.deepEqual(pb.added, [b.manifest.files['questbook.json']]);
    assert.equal(pb.addedBytes, 7);
    assert.equal(pb.classA, 3);
    // A fix of 2.9.0 uploads only what changed.
    writeFileSync(join(data, 'v/2.9.0/nei/icons/1.png'), 'fixed sheet');
    const fixed = plan(collect(data, '2.9.0'), new Set(parseObjects(a.objectsText)));
    assert.deepEqual(fixed.added, [sha('fixed sheet') + '.png']);
    assert.equal(fixed.classA, 3);

    // Every PUT carries its type and Cache-Control; the objects list, then the manifest, go last.
    const rows = uploadRows(a, pa, (name) => `/made/${name}`, (key) => `/out/${key}`);
    assert.equal(rows.length, 7);
    assert.ok(rows.every((r) => r[4] === IMMUTABLE), JSON.stringify(rows));
    const typeOf = (key: string) => rows.find((r) => r[0] === key)![3];
    assert.equal(typeOf(a.manifestKey), 'application/json');
    assert.equal(typeOf(objectsKey(a.manifestKey)), 'text/plain; charset=utf-8');
    assert.equal(typeOf('versions/o/' + ia), 'image/png');
    assert.equal(typeOf('versions/o/' + a.manifest.files['items.json']), 'application/json');
    assert.deepEqual(rows.slice(-2).map((r) => r[0]), [objectsKey(a.manifestKey), a.manifestKey]);
    assert.equal(rows.find((r) => r[0].endsWith(a.manifest.files['items.json']))![1], `/made/${a.manifest.files['items.json']}`);
    assert.equal(rows.at(-1)![2], Buffer.byteLength(a.manifestText));
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('static files left once versions are in R2', () => {
  const dir = tree({
    'index.html': '',
    'data/versions.json': '{}',
    'data/latest/items.json': items('/data/icons/', 'k.png', 'shared.png'),
    'data/v/2.9.0/items.json': items('/data/icons/', 'old.png', 'shared.png'),
    'data/v/2.9.0/nei/a.json': '',
    'data/v/2.9.1/items.json': items('/data/icons/', 'mid.png', 'shared.png'),
    'data/icons/k.png': '',
    'data/icons/shared.png': '',
    'data/icons/old.png': '',
    'data/icons/mid.png': '',
  });
  try {
    assert.deepEqual(projectStatic(dir, []), { now: 10, after: 10 });
    // 2.9.0's two files and the icon only it uses go.
    assert.deepEqual(projectStatic(dir, ['2.9.0']), { now: 10, after: 7 });
    assert.deepEqual(projectStatic(dir, ['2.9.0', '2.9.1']), { now: 10, after: 5 });
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('the build leaves moved versions out and points at their manifest', async () => {
  const dir = tree({
    'data/versions.json': { format: 1, versions: [{ id: 'latest', label: 'L' }, { id: '2.9.1', label: '2.9.1' }, { id: '2.9.0', label: '2.9.0' }] },
    'data/v/2.9.0/questbook.json': '{}',
    'data/v/2.9.1/questbook.json': '{}',
  });
  try {
    const data = join(dir, 'data');
    const key = collect(data, '2.9.0').manifestKey;
    const logs: string[] = [];
    const checked: string[] = [];
    const up = async (u: string) => (checked.push(u), true);
    const none = await moveVersions(data, { origin: 'https://data.gtnh.app/', moved: {} }, (l) => logs.push(l), up);
    assert.deepEqual(none, []);
    assert.ok(existsSync(join(data, 'v/2.9.0')));

    assert.deepEqual(checked, []);
    // A manifest that isn't in the bucket yet fails the build and leaves everything in place.
    const before = readFileSync(join(data, 'versions.json'), 'utf8');
    await assert.rejects(
      moveVersions(data, { origin: 'https://data.gtnh.app/', moved: { '2.9.0': key } }, (l) => logs.push(l), async () => false),
      /2\.9\.0: https:\/\/data\.gtnh\.app\/versions\/2\.9\.0\/manifest\.[0-9a-f]+\.json isn't reachable/,
    );
    assert.ok(existsSync(join(data, 'v/2.9.0')));
    assert.equal(readFileSync(join(data, 'versions.json'), 'utf8'), before);

    const done = await moveVersions(
      data, { origin: 'https://data.gtnh.app/', moved: { '2.9.0': key, '2.9.1': 'versions/2.9.1/manifest.0000.json', '2.9.4': 'x' } },
      (l) => logs.push(l), up,
    );
    assert.deepEqual(checked, [`https://data.gtnh.app/${key}`, 'https://data.gtnh.app/versions/2.9.1/manifest.0000.json']);
    assert.deepEqual(done, ['2.9.0', '2.9.1']);
    assert.ok(!existsSync(join(data, 'v/2.9.0')) && !existsSync(join(data, 'v/2.9.1')));
    const list = JSON.parse(readFileSync(join(data, 'versions.json'), 'utf8'));
    assert.equal(list.versions[2].manifest, `https://data.gtnh.app/${key}`);
    assert.equal(list.versions[0].manifest, undefined);
    // 2.9.1's built data isn't what was uploaded; 2.9.0's is.
    assert.equal(logs.filter((l) => l.startsWith('::warning')).length, 1);
    assert.match(logs.join('\n'), /2\.9\.1 was built as/);
    assert.match(logs.join('\n'), /2\.9\.4: not in this build/);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

// Loaded by a path tsc doesn't follow: the Worker is typechecked against Workers types (worker/tsconfig.json).
const workerPath = '../worker/index.ts';
const worker = (await import(workerPath)).default as { fetch(r: Request, env: unknown, ctx: unknown): Promise<Response> };
(globalThis as { caches?: unknown }).caches ??= { default: { match: async () => undefined, put: async () => {} } };

test('the version list names the books and languages a version has data for', async () => {
  const dir = tree({
    'data/versions.json': { format: 1, versions: [{ id: 'latest', label: 'L' }, { id: '2.9.0', label: '2.9.0' }] },
    'data/latest/lang/index.json': { languages: [{ code: 'zh_CN' }, { code: 'ru_RU' }] },
    'data/latest/books/lexica/index.json': '{}',
    'data/latest/books/guide/index.json': '{}',
    'data/latest/books/thaumonomicon/pages.json': '{}',
    'data/v/2.9.0/questbook.json': '{}',
  });
  try {
    await moveVersions(join(dir, 'data'), { origin: 'https://data.gtnh.app/', moved: {} }, () => {}, async () => true);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'data/versions.json'), 'utf8')).versions, [
      { id: 'latest', label: 'L', books: ['guide', 'lexica'], lang: ['zh_CN', 'ru_RU'] }, { id: '2.9.0', label: '2.9.0' },
    ]);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('the Worker reads a moved version from R2 through its manifest', async () => {
  const m: VersionManifest = { format: 1, id: '2.9.0', files: { 'questbook.json': `${sha('qb')}.json` } };
  const remote: Record<string, unknown> = {
    'https://data.gtnh.app/versions/2.9.0/manifest.ab.json': m,
    [`https://data.gtnh.app/versions/o/${sha('qb')}.json`]: { quests: { a: { id: 'q1', name: 'Moved quest' } }, lines: [] },
  };
  const asked: string[] = [];
  const env = {
    ASSETS: {
      fetch: async (r: Request | URL | string) => {
        const path = new URL(r instanceof Request ? r.url : r).pathname;
        asked.push(path);
        if (path === '/') return new Response('<html><head><title>x</title></head><body></body></html>', { headers: { 'content-type': 'text/html' } });
        if (path === '/data/versions.json') {
          return Response.json({ versions: [{ id: 'latest', label: 'L' }, { id: '2.9.0', label: '2.9.0', manifest: 'https://data.gtnh.app/versions/2.9.0/manifest.ab.json' }] });
        }
        return new Response('', { status: 404 });
      },
    },
    DATA: {},
    BROWSER: {},
  };
  const realFetch = globalThis.fetch;
  const fetched: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    fetched.push(url);
    assert.equal(new Headers(init?.headers).get('origin'), null);
    const cf = (init as { cf?: { cacheTtlByStatus?: Record<string, number>; cacheTtl?: number } } | undefined)?.cf;
    assert.equal(cf?.cacheTtl, undefined);
    assert.deepEqual(cf?.cacheTtlByStatus, { '200-299': 31536000, '404': 60, '500-599': -1 });
    return url in remote ? Response.json(remote[url]) : new Response('', { status: 404 });
  }) as typeof fetch;
  try {
    const res = await worker.fetch(
      new Request('https://questbook.gtnh.app/quest/q1?v=2.9.0', { headers: { 'user-agent': 'Mozilla/5.0 Chrome/131.0' } }),
      env,
      { waitUntil() {}, passThroughOnException() {} },
    );
    assert.match(await res.text(), /og:title" content="Moved quest"/);
    assert.ok(!asked.some((p) => p.startsWith('/data/v/')), asked.join());
    // The manifest is read once per Worker instance.
    await worker.fetch(new Request('https://questbook.gtnh.app/quest/nope?v=2.9.0'), env, { waitUntil() {}, passThroughOnException() {} });
    assert.equal(fetched.filter((u) => u.includes('manifest')).length, 1);
    // So is versions.json.
    assert.equal(asked.filter((p) => p === '/data/versions.json').length, 1);
  } finally {
    globalThis.fetch = realFetch;
  }
});
