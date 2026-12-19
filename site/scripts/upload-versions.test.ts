import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { S3Bucket, S3Error, signV4, summary, uploadVersions, r2Config, parseArgs, checkIds, type Bucket, type ListPage, type Result } from './upload-versions.ts';
import { collect, IMMUTABLE } from './version-objects.ts';
import { objectsKey } from '../src/lib/versionData.ts';

const sha = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 20);
const EMPTY = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

test('signs requests as AWS documents Signature Version 4', () => {
  const base = { accessKey: 'AKIAIOSFODNN7EXAMPLE', secretKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', region: 'us-east-1', service: 's3', amzDate: '20130524T000000Z' };
  const get = signV4({
    ...base, method: 'GET', host: 'examplebucket.s3.amazonaws.com', path: '/test.txt', query: {}, payloadHash: EMPTY,
    headers: { range: 'bytes=0-9', 'x-amz-content-sha256': EMPTY, 'x-amz-date': base.amzDate },
  });
  assert.match(get, /SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41$/);
  const list = signV4({
    ...base, method: 'GET', host: 'examplebucket.s3.amazonaws.com', path: '/', query: { prefix: 'J', 'max-keys': '2' }, payloadHash: EMPTY,
    headers: { 'x-amz-content-sha256': EMPTY, 'x-amz-date': base.amzDate },
  });
  assert.match(list, /Signature=34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7$/);
});

test('account and bucket come from wrangler.jsonc', () => {
  const c = r2Config({});
  assert.match(c.endpoint, /^https:\/\/[0-9a-f]{32}\.r2\.cloudflarestorage\.com$/);
  assert.equal(c.bucket, 'nh-quest-editor-data');
  assert.deepEqual(r2Config({ R2_ENDPOINT: 'http://127.0.0.1:9', R2_BUCKET: 'b' }), { endpoint: 'http://127.0.0.1:9', bucket: 'b' });
});

test('only versions/ can be written', async () => {
  const b = new S3Bucket('http://127.0.0.1:9', 'b', 'k', 's');
  for (const key of ['previews/_renders/2026-12.json', 'blocks/a', 'x']) await assert.rejects(b.put(key, new Uint8Array(), 't', 'c'), /only versions\//);
});

interface Put { key: string; type: string; cache: string; body: string }

/** An in-memory bucket. fail(key) makes PUTs of a key throw: 'always' a 403, or a 500 the first n times. */
class FakeBucket implements Bucket {
  objects = new Map<string, Put>();
  puts: Put[] = [];
  calls = { put: 0, get: 0, list: 0 };
  failures = new Map<string, number | 'always'>();
  pageSize = 1000;

  async put(key: string, body: Uint8Array, type: string, cache: string) {
    this.calls.put++;
    const f = this.failures.get(key);
    if (f === 'always') throw new S3Error(`PUT ${key}: HTTP 403`, 403);
    if (typeof f === 'number' && f > 0) {
      this.failures.set(key, f - 1);
      throw new S3Error(`PUT ${key}: HTTP 500`, 500);
    }
    const p = { key, type, cache, body: Buffer.from(body).toString() };
    this.puts.push(p);
    this.objects.set(key, p);
  }
  async get(key: string) {
    this.calls.get++;
    const o = this.objects.get(key);
    return o ? Buffer.from(o.body) : null;
  }
  async list(prefix: string, delimiter?: string, token?: string): Promise<ListPage> {
    this.calls.list++;
    const keys: string[] = [], prefixes = new Set<string>();
    for (const k of [...this.objects.keys()].sort()) {
      if (!k.startsWith(prefix)) continue;
      const rest = k.slice(prefix.length);
      const i = delimiter ? rest.indexOf(delimiter) : -1;
      if (i >= 0) prefixes.add(prefix + rest.slice(0, i + 1));
      else keys.push(k);
    }
    const start = token ? Number(token) : 0;
    const page = keys.slice(start, start + this.pageSize);
    const next = start + this.pageSize < keys.length ? String(start + this.pageSize) : undefined;
    return { keys: page, prefixes: start ? [] : [...prefixes], next };
  }
}

function data() {
  // Like a site build's data/: 2.9.x pooled their packed quest icons into data/icons.
  const dir = join(mkdtempSync(join(tmpdir(), 'upv-')), 'data');
  const ia = sha('icon a') + '.png', ib = sha('icon b') + '.png';
  const items = (q: string) => ({ format: 1, iconDir: '/data/icons/', packed: 1, items: { 'x:a@0': { n: 'A', i: ia }, 'x:b@0': { n: q, i: ib } }, mods: {} });
  const files: Record<string, string> = {
    'v/2.9.0/questbook.json': '{"q":0}',
    'v/2.9.0/nei/icons/0.png': 'sheet',
    'v/2.9.0/nei/x.bin': 'binary',
    'v/2.9.0/items.json': JSON.stringify(items('B')),
    'v/2.9.1/questbook.json': '{"q":1}',
    'v/2.9.1/nei/icons/0.png': 'sheet',
    'v/2.9.1/nei/x.bin': 'binary',
    'v/2.9.1/items.json': JSON.stringify(items('B2')),
    ['icons/' + ia]: 'icon a',
    ['icons/' + ib]: 'icon b',
  };
  for (const [p, c] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), c);
  }
  return dir;
}

const opts = (dataDir: string, bucket: Bucket, extra = {}) => ({
  dataDir, bucket, ids: ['2.9.0', '2.9.1'], upload: true, maxClassA: 1000, delayMs: 0, concurrency: 3, log: () => {}, ...extra,
});

test('uploads objects first, then the objects list and the manifest, with the headers of each file', async () => {
  const dir = data();
  try {
    const b = new FakeBucket();
    const r = await uploadVersions(opts(dir, b));
    const a = collect(dir, '2.9.0'), c = collect(dir, '2.9.1');
    const keys = b.puts.map((p) => p.key);
    const end0 = keys.indexOf(a.manifestKey), end1 = keys.indexOf(c.manifestKey);
    // 2.9.0: questbook, sheet, bin, items.json, two icons; then its records.
    assert.equal(end0, 7);
    assert.equal(keys[6], objectsKey(a.manifestKey));
    assert.ok(keys.slice(0, 6).every((k) => k.startsWith('versions/o/')));
    // 2.9.1 adds only its questbook and items.json.
    assert.deepEqual(keys.slice(8, 10).sort(), ['versions/o/' + c.manifest.files['questbook.json'], 'versions/o/' + c.manifest.files['items.json']].sort());
    assert.deepEqual(keys.slice(10), [objectsKey(c.manifestKey), c.manifestKey]);
    assert.equal(end1, keys.length - 1);
    assert.ok(b.puts.every((p) => p.cache === IMMUTABLE));
    const type = (k: string) => b.objects.get(k)!.type;
    assert.equal(type(a.manifestKey), 'application/json');
    assert.equal(type(objectsKey(a.manifestKey)), 'text/plain; charset=utf-8');
    assert.equal(type('versions/o/' + a.manifest.files['nei/icons/0.png']), 'image/png');
    assert.equal(type('versions/o/' + a.manifest.files['nei/x.bin']), 'application/octet-stream');
    assert.equal(type('versions/o/' + a.manifest.files['questbook.json']), 'application/json');
    assert.equal(b.objects.get(a.manifestKey)!.body, a.manifestText);
    assert.equal(JSON.parse(b.objects.get('versions/o/' + a.manifest.files['items.json'])!.body).iconDir, 'icons/');
    // One list of an empty bucket, 12 PUTs.
    assert.deepEqual([r.classA, r.classB], [13, 0]);
    assert.deepEqual(r.versions.map((v) => [v.status, v.uploaded]), [['uploaded', 6], ['uploaded', 2]]);
    const s = summary(r, true, 1000, join(dir, 'none.json'));
    assert.ok(s.includes(`"2.9.0": "${a.manifestKey}"`) && s.includes(`"2.9.1": "${c.manifestKey}"`), s);
    assert.ok(s.includes('"origin": "https://data.gtnh.app/"'));
    assert.ok(s.includes('13 Class A (cap 1,000)'), s);
  } finally {
    rmSync(dirname(dir), { recursive: true, force: true });
  }
});

test('objects already in the bucket are skipped, from the objects lists, without a request per object', async () => {
  const dir = data();
  try {
    const b = new FakeBucket();
    await uploadVersions(opts(dir, b, { ids: ['2.9.0'] }));
    b.puts = [];
    b.calls = { put: 0, get: 0, list: 0 };
    b.pageSize = 2;
    const r = await uploadVersions(opts(dir, b));
    const c = collect(dir, '2.9.1');
    assert.deepEqual(r.versions.map((v) => v.status), ['present', 'uploaded']);
    assert.equal(r.inBucket, 6);
    assert.deepEqual(b.puts.map((p) => p.key).slice(-2), [objectsKey(c.manifestKey), c.manifestKey]);
    assert.equal(b.puts.length, 4);
    // versions/ (1 page), versions/2.9.0/ (2 keys, 1 page); one GET of 2.9.0's objects list.
    assert.deepEqual(b.calls, { put: 4, get: 1, list: 2 });
    assert.deepEqual([r.classA, r.classB], [6, 1]);
    // A third run has nothing to do.
    b.puts = [];
    const again = await uploadVersions(opts(dir, b));
    assert.deepEqual(again.versions.map((v) => v.status), ['present', 'present']);
    assert.equal(b.puts.length, 0);
  } finally {
    rmSync(dirname(dir), { recursive: true, force: true });
  }
});

test('a failed object leaves no manifest, and later versions are not started', async () => {
  const dir = data();
  try {
    const b = new FakeBucket();
    const a = collect(dir, '2.9.0'), c = collect(dir, '2.9.1');
    // One object fails for good; another fails twice and then goes in.
    b.failures.set('versions/o/' + a.manifest.files['questbook.json'], 'always');
    b.failures.set('versions/o/' + a.manifest.files['nei/icons/0.png'], 2);
    await assert.rejects(uploadVersions(opts(dir, b, { concurrency: 1 })), (e: Error & { result: Result }) => {
      assert.match(e.message, /2\.9\.0: 1 object\(s\) failed, manifest not written: PUT .* HTTP 403/);
      assert.deepEqual(e.result.versions.map((v) => v.status), ['failed', 'not run']);
      return true;
    });
    assert.ok(!b.objects.has(a.manifestKey) && !b.objects.has(objectsKey(a.manifestKey)));
    assert.ok(![...b.objects.keys()].some((k) => k.startsWith('versions/2.9.1/') || k === 'versions/o/' + c.manifest.files['questbook.json']));
    assert.ok(b.objects.has('versions/o/' + a.manifest.files['nei/icons/0.png']), 'retried after two 500s');
    // A failing manifest PUT leaves the version unfinished too.
    const b2 = new FakeBucket();
    b2.failures.set(a.manifestKey, 'always');
    await assert.rejects(uploadVersions(opts(dir, b2)), /2\.9\.0: PUT versions\/2\.9\.0\/manifest/);
    assert.ok(![...b2.objects.keys()].some((k) => k.startsWith('versions/2.9.1/')));
    // The next run writes only what is missing: 2.9.0's manifest, then 2.9.1.
    b2.failures.clear();
    b2.puts = [];
    await uploadVersions(opts(dir, b2));
    assert.deepEqual(b2.puts.map((p) => p.key).slice(0, 1), [a.manifestKey]);
    assert.equal(b2.puts.length, 5);
  } finally {
    rmSync(dirname(dir), { recursive: true, force: true });
  }
});

test('a run over the Class A cap is refused before anything is written; retries count towards it', async () => {
  const dir = data();
  try {
    const b = new FakeBucket();
    // 1 list + 12 PUTs.
    await assert.rejects(uploadVersions(opts(dir, b, { maxClassA: 12 })), (e: Error & { result: Result }) => {
      assert.match(e.message, /refused: this run needs 13 Class A requests, over the cap of 12/);
      return true;
    });
    assert.equal(b.calls.put, 0);
    await uploadVersions(opts(dir, new FakeBucket(), { maxClassA: 13 }));
    // Retries can still push a run to the cap mid-way: it stops without a manifest.
    const b2 = new FakeBucket();
    b2.failures.set('versions/o/' + collect(dir, '2.9.0').manifest.files['questbook.json'], 3);
    await assert.rejects(uploadVersions(opts(dir, b2, { ids: ['2.9.0'], maxClassA: 10, concurrency: 1 })), /2\.9\.0: stopped at the Class A cap \(10\)/);
    assert.ok(![...b2.objects.keys()].some((k) => !k.startsWith('versions/o/')));
  } finally {
    rmSync(dirname(dir), { recursive: true, force: true });
  }
});

test('a dry run only lists and reads', async () => {
  const dir = data();
  try {
    const b = new FakeBucket();
    const r = await uploadVersions(opts(dir, b, { upload: false }));
    assert.equal(b.calls.put, 0);
    assert.deepEqual(r.versions.map((v) => [v.status, v.plan.added.length, v.plan.classA]), [['planned', 6, 8], ['planned', 2, 4]]);
    const s = summary(r, false, 100_000);
    assert.ok(s.includes('dry run') && s.includes('An upload would add 12 Class A') && !s.includes('r2-versions.json'), s);
    // Without a bucket, against objects lists given by hand.
    const none = await uploadVersions({ ...opts(dir, b, { upload: false }), bucket: undefined, have: [...collect(dir, '2.9.0').objects.keys()] });
    assert.deepEqual(none.versions.map((v) => v.plan.added.length), [0, 2]);
    await assert.rejects(uploadVersions(opts(dir, b, { ids: ['2.9.9'] })), /2\.9\.9 isn't in this build/);
    await assert.rejects(uploadVersions(opts(dir, b, { ids: ['../x'] })), /not a version id/);
    const fresh = new FakeBucket();
    for (const id of ['.', '..', '--upload']) await assert.rejects(uploadVersions(opts(dir, fresh, { ids: ['2.9.0', id] })), /not a version id/);
    assert.deepEqual(fresh.calls, { put: 0, get: 0, list: 0 });
  } finally {
    rmSync(dirname(dir), { recursive: true, force: true });
  }
});

test('without keys a dry run says the bucket was not read, and an upload stops at once', async () => {
  const dir = data();
  try {
    const { R2_ACCESS_KEY_ID: _k, R2_SECRET_ACCESS_KEY: _s, ...env } = process.env;
    const file = join(dirname(dir), 'summary.md');
    const run = (args: string[], more = {}) => {
      rmSync(file, { force: true });
      const r = spawnSync(process.execPath, [fileURLToPath(new URL('upload-versions.ts', import.meta.url)), ...args], { encoding: 'utf8', env: { ...env, GITHUB_STEP_SUMMARY: file, ...more } });
      return { ...r, summary: existsSync(file) ? readFileSync(file, 'utf8') : '' };
    };
    const dry = run(['--versions', '2.9.0 2.9.1', dir]);
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.summary, /\*\*No R2 keys, so the bucket was not read\.\*\*.* an empty bucket; /);
    assert.match(dry.summary, /Already in the bucket: not known\./);
    assert.match(dry.stdout, /::warning title=Bucket not read::/);
    const b = new FakeBucket();
    assert.doesNotMatch(summary(await uploadVersions(opts(dir, b, { upload: false })), false, 100_000), /not read|not known/);
    const none = await uploadVersions({ ...opts(dir, b, { upload: false }), bucket: undefined, have: collect(dir, '2.9.0').objects.keys() });
    assert.match(summary(none, false, 100_000), /only the objects given with --have/);

    // The data folder isn't there: the keys are missed before it is looked at. One key is as good as none.
    for (const keys of [{}, { R2_ACCESS_KEY_ID: '', R2_SECRET_ACCESS_KEY: '' }, { R2_ACCESS_KEY_ID: 'x' }]) {
      const r = run(['--upload', '--versions', '2.9.0', join(dir, 'missing')], keys);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /::error title=Saved versions upload::no credentials/);
      assert.equal(r.stdout + r.summary, '');
    }
    await assert.rejects(uploadVersions({ ...opts(join(dir, 'missing'), b), bucket: undefined }), /no credentials/);
  } finally {
    rmSync(dirname(dir), { recursive: true, force: true });
  }
});

test('the S3 client signs, pages through lists, and its PUTs carry the headers', async () => {
  const store = new Map<string, { body: Buffer; type?: string; cache?: string }>();
  const seen: string[] = [];
  let fail = 1;
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const url = new URL(req.url!, 'http://x');
      const auth = String(req.headers.authorization);
      const amzDate = String(req.headers['x-amz-date']);
      const signedNames = /SignedHeaders=([^,]+)/.exec(auth)![1].split(';').filter((h) => h !== 'host');
      const expect = signV4({
        method: req.method!, host: String(req.headers.host), path: url.pathname, query: Object.fromEntries(url.searchParams),
        headers: Object.fromEntries(signedNames.map((h) => [h, String(req.headers[h])])), payloadHash: String(req.headers['x-amz-content-sha256']),
        accessKey: 'id', secretKey: 'secret', region: 'auto', service: 's3', amzDate,
      });
      if (auth !== expect || !auth.includes('Credential=id/')) return res.writeHead(403).end('<Error><Code>SignatureDoesNotMatch</Code></Error>');
      seen.push(`${req.method} ${url.pathname}${url.search}`);
      const key = decodeURIComponent(url.pathname.replace(/^\/bkt\/?/, ''));
      if (req.method === 'PUT') {
        if (fail-- > 0) return res.writeHead(500).end();
        store.set(key, { body: Buffer.concat(chunks), type: req.headers['content-type'], cache: req.headers['cache-control'] as string });
        return res.writeHead(200).end();
      }
      if (key) {
        const o = store.get(key);
        return o ? res.writeHead(200).end(o.body) : res.writeHead(404).end('<Error><Code>NoSuchKey</Code></Error>');
      }
      const prefix = url.searchParams.get('prefix') ?? '';
      const keys = [...store.keys()].filter((k) => k.startsWith(prefix)).sort();
      const start = Number(url.searchParams.get('continuation-token') ?? 0);
      const page = keys.slice(start, start + 2);
      const more = start + 2 < keys.length;
      res.writeHead(200, { 'content-type': 'application/xml' }).end(
        `<ListBucketResult><IsTruncated>${more}</IsTruncated>${page.map((k) => `<Contents><Key>${k.replace(/&/g, '&amp;')}</Key></Contents>`).join('')}` +
          `${more ? `<NextContinuationToken>${start + 2}</NextContinuationToken>` : ''}<CommonPrefixes><Prefix>${prefix}o/</Prefix></CommonPrefixes></ListBucketResult>`,
      );
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  try {
    const { port } = server.address() as { port: number };
    const s3 = new S3Bucket(`http://127.0.0.1:${port}`, 'bkt', 'id', 'secret');
    await assert.rejects(s3.put('versions/o/a.png', Buffer.from('a'), 'image/png', IMMUTABLE), (e: S3Error) => e.status === 500);
    await s3.put('versions/o/a.png', Buffer.from('a'), 'image/png', IMMUTABLE);
    await s3.put('versions/o/b&c.json', Buffer.from('{}'), 'application/json', IMMUTABLE);
    await s3.put('versions/o/d.txt', Buffer.from('d'), 'text/plain; charset=utf-8', IMMUTABLE);
    assert.deepEqual(store.get('versions/o/a.png'), { body: Buffer.from('a'), type: 'image/png', cache: IMMUTABLE });
    assert.equal(store.get('versions/o/b&c.json')!.type, 'application/json');
    assert.equal(Buffer.from((await s3.get('versions/o/d.txt'))!).toString(), 'd');
    assert.equal(await s3.get('versions/o/none'), null);
    const p1 = await s3.list('versions/o/');
    assert.deepEqual([p1.keys, p1.next, p1.prefixes], [['versions/o/a.png', 'versions/o/b&c.json'], '2', ['versions/o/o/']]);
    const p2 = await s3.list('versions/o/', '/', p1.next);
    assert.deepEqual([p2.keys, p2.next], [['versions/o/d.txt'], undefined]);
    assert.ok(seen.includes('PUT /bkt/versions/o/b%26c.json'), seen.join('\n'));
    const bad = new S3Bucket(`http://127.0.0.1:${port}`, 'bkt', 'id', 'wrong');
    await assert.rejects(bad.get('versions/o/a.png'), (e: S3Error) => e.status === 403 && /SignatureDoesNotMatch/.test(e.message));
  } finally {
    server.close();
  }
});

test('version input never turns into flags, and only real version ids pass', () => {
  assert.deepEqual(parseArgs(['--versions', '2.9.0  2.9.1', 'd']), { upload: false, listObjects: false, maxClassA: 100_000, have: [], dataDir: 'd', ids: ['2.9.0', '2.9.1'] });
  // As the workflow passes them: a dry run with flag-like text in the versions input.
  assert.throws(() => parseArgs(['--max-class-a', '100000', '--versions', '2.9.3 --upload', 'd']), /not a version id: "--upload"/);
  assert.throws(() => parseArgs(['--versions', '2.9.3 --max-class-a 9999999', 'd']), /not a version id: "--max-class-a"/);
  assert.throws(() => parseArgs(['--versions', '2.9.3 --have /tmp', 'd']), /not a version id/);
  // No flags after the first positional.
  assert.throws(() => parseArgs(['d', '2.9.3', '--upload']), /not a version id: "--upload"/);
  assert.throws(() => parseArgs(['d', '--max-class-a', '5', '2.9.3']), /not a version id/);
  assert.equal(parseArgs(['--', 'd', '2.9.3']).upload, false);
  assert.throws(() => parseArgs(['--uplaod', 'd', '2.9.3']), /unknown flag --uplaod/);
  assert.throws(() => parseArgs(['--versions', '', 'd']), /usage/);
  assert.throws(() => parseArgs(['--max-class-a', '--upload', 'd', '2.9.3']), /positive whole number/);
  for (const bad of ['.', '..', '../x', '2.9.3/..', '-1', '2', 'latest', '2.9.3 ', 'v2.9.3', '2.9.3-..']) {
    assert.throws(() => checkIds([bad]), /not a version id/, bad);
  }
  checkIds(['2.9.0', '2.9.3', '2.8.0-beta-2', '2.7.0-RC1', '2.10.11']);
});
