// The timed dev deploy against made-up replies; nothing here leaves the machine.

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkQuota, checkRun, deploy, Gate, LIMITS, masterIdle, readAssets, readScript, settings, transport, type Req, type Res } from './deploy-dev.ts';

const config = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, ''));
const root = mkdtempSync(join(tmpdir(), 'deploy-dev-'));
after(() => rmSync(root, { recursive: true }));

const dist = join(root, 'dist'), bundle = join(root, 'bundle');
const write = (file: string, data: string) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, data); };
const HEADERS = '/app/*\n  Cache-Control: public\n\n/*\n  X-Robots-Tag: noindex\n';
for (const [f, data] of Object.entries({ 'index.html': '<p>', '_headers': HEADERS, 'app/a.js': '1', 'data/a.json': '{}', 'data/b.json': '{}', 'icon.png': 'png', 'assets/LICENSE': 'x' })) write(join(dist, f), data);
write(join(bundle, 'index.js'), 'export default {}');
write(join(bundle, 'index.js.map'), '{}');

const quota = (r: number | string = 1150) => ({ ratelimit: `"default";r=${r};t=200`, 'ratelimit-policy': '"default";q=1200;w=300' });
const ok = (result: unknown, status = 200, headers: Res['headers'] = quota()): Res => ({ status, headers, body: JSON.stringify({ success: true, errors: [], messages: [], result }) });

interface Seen extends Req { at: number; end: number }
/** A stand-in for Cloudflare on a clock of its own; change gets each request's reply before it is sent. */
function cloud(o: { batch?: number; tookMs?: number; change?: (kind: string, res: Res, n: number) => Res | Promise<Res> } = {}) {
  const seen: Seen[] = [];
  let ms = 0, left = 0;
  const clock = { now: () => ms, sleep: async (n: number) => { ms += n; } };
  const kind = (r: Req) => r.path.endsWith('/subdomain') ? 'read' : r.path.endsWith('/assets-upload-session') ? 'session' : r.path.includes('/assets/upload?') ? 'batch' : 'publish';
  const send = async (r: Req) => {
    const s: Seen = { ...r, at: ms, end: 0 };
    seen.push(s);
    ms += o.tookMs ?? 0;
    s.end = ms;
    const k = kind(r);
    let res: Res;
    if (k === 'read') res = ok({ enabled: true, previews_enabled: false });
    else if (k === 'session') {
      const hashes = [...new Set(Object.values(JSON.parse(String(r.body)).manifest).map((a: any) => a.hash))];
      const size = o.batch ?? 2, buckets = [];
      for (let i = 0; i < hashes.length; i += size) buckets.push(hashes.slice(i, i + size));
      left = buckets.length;
      res = ok({ jwt: 'upload-jwt', buckets });
    } else if (k === 'batch') res = --left ? ok({}, 202, {}) : ok({ jwt: 'done-jwt' }, 201, {});
    else res = ok({ id: 'nh-quest-editor-dev' });
    return (await o.change?.(k, res, seen.length)) ?? res;
  };
  const run = (more: object = {}, dir = dist) => deploy(dir, bundle, config, { send, clock, token: 'api-token', log: () => {}, alone: async () => {}, ...more });
  return { seen, kinds: () => seen.map(kind), run, clock, send };
}

test('a whole deploy: every request is the documented one, in order, to the dev Worker only', async () => {
  const c = cloud();
  assert.deepEqual(await c.run(), { calls: 7, files: 6, uploaded: 5 });
  assert.deepEqual(c.kinds(), ['read', 'session', 'batch', 'batch', 'batch', 'read', 'publish']);
  const api = `/client/v4/accounts/${config.account_id}/workers`;
  assert.deepEqual([...new Set(c.seen.map((r) => `${r.method} ${r.path}`))], [
    `GET ${api}/scripts/nh-quest-editor-dev/subdomain`, `POST ${api}/scripts/nh-quest-editor-dev/assets-upload-session`,
    `POST ${api}/assets/upload?base64=true`, `PUT ${api}/scripts/nh-quest-editor-dev`,
  ]);
  assert.deepEqual(c.seen.map((r) => r.headers.Authorization.slice(7)), ['api-token', 'api-token', 'upload-jwt', 'upload-jwt', 'upload-jwt', 'api-token', 'api-token']);

  const { manifest } = JSON.parse(String(c.seen[1].body));
  assert.deepEqual(Object.keys(manifest).sort(), ['/app/a.js', '/assets/LICENSE', '/data/a.json', '/data/b.json', '/icon.png', '/index.html']);
  assert.ok(Object.values(manifest).every((a: any) => /^[0-9a-f]{32}$/.test(a.hash)));
  assert.equal(manifest['/index.html'].size, 3);

  // Each file once, in base64, with its type.
  const parts = c.seen.slice(2, 5).flatMap((r) => [...String(r.body).matchAll(/name="(\w+)"; filename="\1"\r\nContent-Type: (.*)\r\n\r\n(.*)\r\n/g)]);
  assert.deepEqual(parts.map((m) => [m[1], m[2], Buffer.from(m[3], 'base64').toString()]).sort(), [
    [manifest['/app/a.js'].hash, 'text/javascript; charset=utf-8', '1'], [manifest['/assets/LICENSE'].hash, 'application/null', 'x'],
    [manifest['/data/a.json'].hash, 'application/json', '{}'], [manifest['/icon.png'].hash, 'image/png', 'png'], [manifest['/index.html'].hash, 'text/html; charset=utf-8', '<p>'],
  ].sort());
});

test('the dev Worker gets exactly the bindings and asset rules of wrangler.jsonc', async () => {
  const c = cloud();
  await c.run();
  const body = String(c.seen.at(-1)!.body);
  const metadata = JSON.parse(/name="metadata"\r\nContent-Type: application\/json\r\n\r\n(.*)\r\n/.exec(body)![1]);
  assert.deepEqual(metadata, {
    main_module: 'index.js', compatibility_date: '2026-11-01', compatibility_flags: ['nodejs_compat'], keep_bindings: ['secret_text', 'secret_key'],
    bindings: [
      { type: 'assets', name: 'ASSETS' }, { type: 'browser', name: 'BROWSER' }, { type: 'r2_bucket', name: 'DATA', bucket_name: 'nh-quest-editor-data' },
      { type: 'plain_text', name: 'PREVIEW_CAP_RENDERS', text: '500' }, { type: 'plain_text', name: 'PREVIEW_CAP_HOURS', text: '0.75' },
      { type: 'plain_text', name: 'PREVIEW_ROOT', text: 'previews-dev' }, { type: 'plain_text', name: 'NOINDEX', text: '1' },
    ],
    assets: { jwt: 'done-jwt', config: { run_worker_first: ['/'], _headers: HEADERS } },
  });
  assert.match(body, /name="index\.js"; filename="index\.js"\r\nContent-Type: application\/javascript\+module\r\n\r\nexport default \{\}\r\n/);

  // A setting added later must be taught to the script, not dropped.
  const change = (f: (c: any) => void) => { const x = structuredClone(config); f(x); return () => settings(x, {}); };
  assert.throws(change((x) => { x.env.dev.kv_namespaces = []; }), /env\.dev\.kv_namespaces isn't known/);
  assert.throws(change((x) => { x.assets.not_found_handling = '404-page'; }), /assets\.not_found_handling/);
  assert.throws(change((x) => { x.placement = {}; }), /placement/);
  assert.throws(change((x) => { x.env.dev.name = 'nh-quest-editor'; }), /isn't nh-quest-editor-dev/);
  assert.throws(change((x) => { x.env.dev.vars.N = 1; }), /isn't text/);
});

test('with a gap set, requests are apart from the first one on, and slow replies make them rarer', async () => {
  for (const tookMs of [0, 7000]) {
    const c = cloud({ batch: 1, tookMs });
    const many = join(root, `many-${tookMs}`);
    for (let i = 0; i < 99; i++) write(join(many, `data/${i}.json`), String(i));
    write(join(many, 'index.html'), '<p>');
    assert.equal((await c.run({ limits: { ...LIMITS, gapMs: 15_000 } }, many)).calls, 113);
    assert.equal(c.seen[0].at, 15_000);
    c.seen.slice(1).forEach((r, i) => assert.ok(r.at - c.seen[i].end >= 15_000));
    assert.ok(Math.max(...c.seen.map((r) => c.seen.filter((x) => x.at >= r.at && x.at <= r.at + 300_000).length)) <= 21);
  }
});

test('too many requests stop it: the plan before any upload, the count whatever happens', async () => {
  const c = cloud({ batch: 1 });
  await assert.rejects(c.run({ limits: { ...LIMITS, calls: 8 } }), /needs 9 requests, over the limit of 8; nothing was uploaded/);
  assert.deepEqual(c.kinds(), ['read', 'session']);
  assert.equal((await cloud({ batch: 1 }).run({ limits: { ...LIMITS, calls: 9 } })).calls, 9);

  const g = cloud();
  const gate = new Gate({ send: g.send, clock: g.clock, token: '', log: () => {}, alone: async () => {}, limits: { ...LIMITS, calls: 3 } });
  const read = { method: 'GET', path: '/subdomain', headers: {} };
  for (let i = 0; i < 3; i++) await gate.call('x', read, [200]);
  await assert.rejects(gate.call('x', read, [200]), /limit of 3 requests is used up/);
  assert.equal(g.seen.length, 3);
  assert.deepEqual(LIMITS, { gapMs: 0, calls: 200, quotaLeft: 0.75, timeoutMs: 120_000, sessionMs: 3_300_000 });
});

test('the command itself uses these limits, Cloudflare and the check on production', () => {
  const source = readFileSync(new URL('deploy-dev.ts', import.meta.url), 'utf8');
  const main = source.slice(source.indexOf('if (process.argv[1]'));
  assert.match(main, /send: transport\('https:\/\/api\.cloudflare\.com', LIMITS\.timeoutMs\), token: process\.env\.CLOUDFLARE_API_TOKEN!, alone: masterIdle\(process\.env\),\n/);
  assert.doesNotMatch(main, /limits/);
});

test('after a failure the gate stays shut', async () => {
  const c = cloud({ change: (_, r, n) => (n === 1 ? { ...r, status: 500 } : r) });
  const gate = new Gate({ send: c.send, clock: c.clock, token: '', log: () => {}, alone: async () => {} });
  const read = { method: 'GET', path: '/subdomain', headers: {} };
  await assert.rejects(gate.call('a', read, [200]), /HTTP 500/);
  await assert.rejects(gate.call('b', read, [200]), /already stopped/);
  assert.equal(c.seen.length, 1);
});

const STEPS = ['read', 'session', 'batch', 'publish'];

test('any error, 429 or lost connection stops it at once, with no second try', async () => {
  const bad: [string, (r: Res) => Res][] = [
    ['429', (r) => ({ ...r, status: 429, body: '{"success":false,"errors":[{"code":971,"message":"slow down"}]}', headers: { ...r.headers, 'retry-after': '1' } })],
    ['500', (r) => ({ ...r, status: 500, body: 'oops' })],
    ['403', (r) => ({ ...r, status: 403, body: '{"success":false,"errors":[]}' })],
    ['302', (r) => ({ ...r, status: 302 })],
    ['not a success', (r) => ({ ...r, body: r.body.replace('true', 'false') })],
    ['not JSON', (r) => ({ ...r, body: '<html>' })],
    ['lost', () => { throw new Error('socket hang up'); }],
  ];
  for (const at of STEPS) {
    for (const [name, f] of bad) {
      const c = cloud({ change: (k, r) => (k === at ? f(r) : r) });
      await assert.rejects(c.run(), at === 'publish' ? /may or may not have gone through/ : /./, `${at} ${name}`);
      assert.equal(c.kinds().filter((k) => k === at).length, 1, `${at} ${name}`);
      assert.equal(c.kinds().at(-1), at, `${at} ${name}`);
    }
  }
});

test('a low, missing or unreadable quota stops it before the next request', async () => {
  const bad: [Res['headers'], RegExp][] = [
    [quota(899), /only 899 of 1200/], [quota(0), /only 0/], [{}, /doesn't say/], [{ ratelimit: quota().ratelimit }, /doesn't say/],
    [{ 'ratelimit-policy': quota()['ratelimit-policy'] }, /doesn't say/], [quota('many'), /incomplete/],
    [{ ...quota(), 'ratelimit-policy': '"other";q=1200;w=300' }, /incomplete/],
    [quota(99999), /not as documented/], [{ ratelimit: '"default";r=1;t=1', 'ratelimit-policy': '"default";q=1;w=300' }, /not as documented/],
    [{ ratelimit: '"default";r=1150;t=1, "default";r=3;t=1', 'ratelimit-policy': quota()['ratelimit-policy'] }, /twice/],
    [{ ratelimit: '"burst";r=99;t=1', 'ratelimit-policy': '"burst";q=100;w=60' }, /5-minute/],
    [{ ratelimit: '"default";r=1150;t=9, "burst";r=10;t=1', 'ratelimit-policy': '"default";q=1200;w=300, "burst";q=100;w=60' }, /only 10 of 100/],
  ];
  for (const at of ['read', 'session', 'batch']) {
    for (const [headers, why] of bad) {
      if (at === 'batch' && !Object.keys(headers).length) continue;
      const c = cloud({ change: (k, r) => (k === at ? { ...r, headers } : r) });
      await assert.rejects(c.run(), why);
      assert.equal(c.kinds().at(-1), at);
      assert.equal(c.kinds().filter((k) => k === at).length, 1);
    }
  }
  assert.match(checkQuota(quota(900)), /900 of 1200/);
  // The last reply has nothing after it to hold back.
  assert.equal((await cloud({ change: (k, r) => (k === 'publish' ? { ...r, headers: {} } : r) }).run()).calls, 7);
});

test('batches may come back without a quota; the API quota is read every 10 batches and before publishing', async () => {
  const many = join(root, 'probes');
  for (let i = 0; i < 24; i++) write(join(many, `data/${i}.json`), String(i));
  write(join(many, 'index.html'), '<p>');
  const c = cloud({ batch: 1 });
  assert.equal((await c.run({}, many)).calls, 31);
  const b = (n: number) => Array(n).fill('batch');
  assert.deepEqual(c.kinds(), ['read', 'session', ...b(10), 'read', ...b(10), 'read', ...b(5), 'read', 'publish']);

  for (const [headers, why] of [[quota(899), /only 899 of 1200/], [{}, /doesn't say/]] as const) {
    const p = cloud({ batch: 1, change: (k, r, n) => (k === 'read' && n > 1 ? { ...r, headers } : r) });
    await assert.rejects(p.run({}, many), why);
    assert.equal(p.kinds().length, 13);
    assert.equal(p.kinds().at(-1), 'read');
  }
  // A quota the upload reply does give is held to the same rule.
  const q = cloud({ batch: 1, change: (k, r, n) => (k === 'batch' && n === 5 ? { ...r, headers: quota(899) } : r) });
  await assert.rejects(q.run({}, many), /only 899 of 1200/);
  assert.equal(q.kinds().length, 5);
});

test('replies that are not as documented stop it before publishing', async () => {
  const result = (at: string, f: (x: any) => unknown) => cloud({ change: (k, r) => (k === at ? { ...r, body: JSON.stringify({ success: true, result: f(JSON.parse(r.body).result) }) } : r) });
  for (const [c, why] of [
    [result('read', () => ({ enabled: true, previews_enabled: true })), /previews_enabled is true on Cloudflare, false/],
    [result('read', () => null), /enabled is undefined/],
    [result('session', () => ({ buckets: [] })), /not as documented/],
    [result('session', (x) => ({ ...x, buckets: undefined })), /not as documented/],
    [result('session', (x) => ({ ...x, buckets: [['f'.repeat(32)]] })), /files this build has not/],
    [result('session', (x) => ({ ...x, buckets: [x.buckets[0], x.buckets[0]] })), /files this build has not/],
    [result('batch', () => ({})), /without a completion token/],
    [cloud({ change: (k, r) => (k === 'batch' ? { ...r, status: 202 } : r) }), /HTTP 202/],
    [cloud({ batch: 1, tookMs: 20 * 60_000 }), /session is about to run out/],
  ] as const) {
    await assert.rejects(c.run(), why);
    assert.ok(!c.kinds().includes('publish'), String(why));
  }
  // Nothing new to upload: the session's token is the completion token.
  const c = result('session', () => ({ jwt: 'done-jwt', buckets: [] }));
  assert.equal((await c.run()).calls, 3);
  assert.match(String(c.seen.at(-1)!.body), /"jwt":"done-jwt"/);
});

test('it gives way to production, asked before every request', async () => {
  let asked = 0;
  const c = cloud();
  await assert.rejects(c.run({ alone: async () => { if (++asked === 4) throw new Error('production is deploying'); } }), /production is deploying/);
  assert.equal(c.seen.length, 3);

  const env = { GITHUB_API_URL: 'https://api.example', GITHUB_REPOSITORY: 'o/r', GH_TOKEN: 't' };
  const asks: string[] = [];
  const say = (body: unknown, status = 200) => masterIdle(env, (async (url: string) => (asks.push(url), new Response(JSON.stringify(body), { status }))) as unknown as typeof fetch)();
  await say({ workflow_runs: [{ id: 1, status: 'completed' }] });
  for (const status of ['queued', 'in_progress', 'waiting', 'pending', 'requested']) await assert.rejects(say({ workflow_runs: [{ id: 1, status: 'completed' }, { id: 2, status }] }), /run 2 is/);
  await assert.rejects(say({}, 403), /can't tell/);
  await assert.rejects(say({}), /can't tell/);
  assert.deepEqual([...new Set(asks)], ['https://api.example/repos/o/r/actions/workflows/site.yml/runs?branch=master&per_page=100']);
});

test('two requests at once are refused', async () => {
  const c = cloud();
  const gate = new Gate({ send: c.send, clock: c.clock, token: '', log: () => {}, alone: async () => {} });
  const read = { method: 'GET', path: '/subdomain', headers: {} };
  const [a, b] = await Promise.allSettled([gate.call('a', read, [200]), gate.call('b', read, [200])]);
  assert.deepEqual([a.status, b.status], ['fulfilled', 'rejected']);
  assert.equal(c.seen.length, 1);
});

test('only a first run started by hand on dev with deploy ticked may start', () => {
  const good = { GITHUB_REF: 'refs/heads/dev', GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_RUN_ATTEMPT: '1', DEPLOY: 'true', CLOUDFLARE_API_TOKEN: 't' };
  checkRun(good);
  for (const bad of [{ GITHUB_REF: 'refs/heads/master' }, { GITHUB_REF: 'refs/heads/x' }, { GITHUB_EVENT_NAME: 'push' }, { GITHUB_EVENT_NAME: 'schedule' }, { GITHUB_RUN_ATTEMPT: '2' }, { DEPLOY: '' }, { CLOUDFLARE_API_TOKEN: '' }]) {
    assert.throws(() => checkRun({ ...good, ...bad }), JSON.stringify(bad));
  }
  // The command itself refuses before it sends anything.
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('deploy-dev.ts', import.meta.url)), dist, bundle], { encoding: 'utf8', env: { PATH: process.env.PATH } });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /::error title=Dev deploy stopped::no branch/);
});

test('files it can\'t send as Wrangler would are refused', () => {
  const site = (more: Record<string, string>) => {
    const dir = mkdtempSync(join(root, 'site-'));
    for (const [f, d] of Object.entries({ 'index.html': '', ...more })) write(join(dir, f), d);
    return dir;
  };
  for (const f of ['.assetsignore', '_worker.js', 'a b.png', 'é.png', 'a.xyz']) assert.throws(() => readAssets(site({ [f]: '' })), new RegExp(f.replace('.', '\\.')), f);
  const link = site({});
  symlinkSync('index.html', join(link, 'a.html'));
  assert.throws(() => readAssets(link), /not a plain file/);
  assert.equal(readAssets(site({ _redirects: '/a /b' })).rules._redirects, '/a /b');
  // Same bytes, another type: another file to Cloudflare.
  const same = readAssets(site({ 'a.css': 'x', 'a.js': 'x', 'b.js': 'x' })).files;
  assert.equal(same.get('/a.css')!.type, 'text/css; charset=utf-8');
  assert.notEqual(same.get('/a.css')!.hash, same.get('/a.js')!.hash);
  assert.equal(same.get('/a.js')!.hash, same.get('/b.js')!.hash);
  const two = mkdtempSync(join(root, 'bundle-'));
  write(join(two, 'index.js'), '');
  write(join(two, 'b.wasm'), '');
  assert.throws(() => readScript(two), /found b\.wasm/);
});

test('over a real connection: one connection a request, redirects and timeouts are errors', async () => {
  const seen: string[] = [];
  let answer: (req: IncomingMessage, res: ServerResponse) => void = () => {};
  const server = createServer((req, res) => { seen.push(`${req.method} ${req.url} ${req.socket.remotePort}`); answer(req, res); });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const send = transport(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, 300, request as any);
  const post = { method: 'POST', path: '/a', headers: { A: 'b' }, body: Buffer.from('hello') };
  try {
    answer = (req, res) => { let s = ''; req.on('data', (d) => { s += d; }); req.on('end', () => res.writeHead(200, { Ratelimit: 'x' }).end(`${req.headers['content-length']} ${s}`)); };
    for (let i = 0; i < 2; i++) {
      const r = await send(post);
      assert.deepEqual([r.status, r.body, r.headers.ratelimit], [200, '5 hello', 'x']);
    }
    assert.equal(new Set(seen).size, 2);
    answer = (_req, res) => { res.writeHead(307, { Location: '/b' }).end(); };
    assert.equal((await send(post)).status, 307);
    answer = (req) => { req.socket.destroy(); };
    await assert.rejects(send(post));
    answer = () => {};
    await assert.rejects(send(post), /no reply in 0\.3 s/);
    assert.equal(seen.length, 5);
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
});
