// Deploys a build to the dev Worker through Cloudflare's Direct Upload API, one timed request after another.
// https://developers.cloudflare.com/workers/static-assets/direct-upload/
// Anything unexpected stops it; nothing is ever tried again. Until the last request the Worker stays as it was.
// Usage: node scripts/deploy-dev.ts <dist dir> <wrangler --dry-run --outdir dir>   (only in deploy-dev.yml)

import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { request as httpsRequest } from 'node:https';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { targetOf } from './deploy-target.ts';

export const LIMITS = {
  /** Between the end of a request and the start of the next; none needed, the quota checks guard it. */
  gapMs: 0,
  /** Every request of a run, whatever it is for: well under the 1,200 per 5 minutes Cloudflare allows. */
  calls: 200,
  /** Stop when less than this share of any reported quota is left (900 of 1,200). */
  quotaLeft: 0.75,
  timeoutMs: 120_000,
  /** An upload session lasts an hour. */
  sessionMs: 55 * 60_000,
};
const WORKER = 'nh-quest-editor-dev';
const PROBE_EVERY = 10;

export class Stop extends Error {}

export interface Req { method: string; path: string; headers: Record<string, string>; body?: Buffer }
export interface Res { status: number; headers: Record<string, string | string[] | undefined>; body: string }
export type Transport = (r: Req) => Promise<Res>;

/** One connection per request, so nothing below this can repeat one or follow a redirect. */
export function transport(base: string, timeoutMs: number, request = httpsRequest): Transport {
  return (r) => new Promise((done, fail) => {
    const req = request(base + r.path, { method: r.method, headers: { ...r.headers, 'Content-Length': r.body?.length ?? 0 }, agent: false }, (res) => {
      const parts: Buffer[] = [];
      res.on('data', (c) => parts.push(c));
      res.on('error', fail);
      res.on('end', () => { clearTimeout(timer); done({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(parts).toString('utf8') }); });
    });
    const timer = setTimeout(() => req.destroy(new Error(`no reply in ${timeoutMs / 1000} s`)), timeoutMs);
    req.on('error', (e) => { clearTimeout(timer); fail(e); });
    req.end(r.body);
  });
}

// ---------------------------------------------------------------- quota

const items = (h: string | string[] | undefined) => {
  const out = new Map<string, Map<string, number>>();
  for (const item of [h ?? []].flat().join(',').split(',').map((s) => s.trim()).filter(Boolean)) {
    const [name, ...params] = item.split(';').map((s) => s.trim());
    const values = new Map<string, number>();
    for (const p of params) {
      const m = /^([a-z]+)=(\d+)$/.exec(p);
      if (m) values.set(m[1], Number(m[2]));
    }
    if (out.has(name)) throw new Stop(`the reply names the quota ${name} twice`);
    out.set(name, values);
  }
  return out;
};

/** Reads Ratelimit ("default";r=1100;t=200) with Ratelimit-Policy ("default";q=1200;w=300); throws unless there is clearly room. */
export function checkQuota(headers: Res['headers'], share = LIMITS.quotaLeft): string {
  const left = items(headers.ratelimit), policy = items(headers['ratelimit-policy']);
  if (!left.size || !policy.size) throw new Stop("the reply doesn't say how much of the API quota is left");
  const said: string[] = [];
  let fiveMinutes = false;
  for (const name of new Set([...left.keys(), ...policy.keys()])) {
    const r = left.get(name)?.get('r'), q = policy.get(name)?.get('q'), w = policy.get(name)?.get('w');
    if (r === undefined || !q || !w) throw new Stop(`the reply's quota ${name} is incomplete`);
    if (r > q || (w === 300 && q < 1200)) throw new Stop(`the reply's quota ${name} is not as documented: ${r} of ${q} per ${w} s`);
    said.push(`${r} of ${q} per ${w} s`);
    if (r < q * share) throw new Stop(`only ${r} of ${q} API requests left (${name}); the floor is ${Math.ceil(q * share)}`);
    if (w === 300) fiveMinutes = true;
  }
  if (!fiveMinutes) throw new Stop("the reply doesn't report the 5-minute API quota");
  return said.join(', ');
}

// ---------------------------------------------------------------- every request goes through here

export interface Clock { now(): number; sleep(ms: number): Promise<void> }
const realClock: Clock = { now: () => performance.now(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };

export interface Options {
  send: Transport;
  token: string;
  clock?: Clock;
  limits?: typeof LIMITS;
  log?: (s: string) => void;
  /** Throws when something else is deploying; asked before every request. */
  alone: () => Promise<void>;
}

/** The only way to Cloudflare: one at a time, spaced, counted. After a failure it stays shut. */
export class Gate {
  calls = 0;
  #last: number;
  #busy = false;
  #shut = '';
  #o: Options;
  #clock: Clock;
  #limits: typeof LIMITS;
  constructor(o: Options) {
    this.#o = o;
    this.#clock = o.clock ?? realClock;
    this.#limits = o.limits ?? LIMITS;
    // The first request waits too: a run just before this one may have ended with one.
    this.#last = this.#clock.now();
  }

  /** quotaIfGiven: for replies to the upload token, which Cloudflare sends without quota headers. */
  async call(what: string, r: Req, want: number[], last = false, quotaIfGiven = false): Promise<any> {
    if (this.#shut) throw new Stop(`already stopped: ${this.#shut}`);
    if (this.#busy) throw new Stop('two requests at once');
    this.#busy = true;
    try {
      if (this.calls >= this.#limits.calls) throw new Stop(`the limit of ${this.#limits.calls} requests is used up`);
      for (let wait; (wait = this.#last + this.#limits.gapMs - this.#clock.now()) > 0;) await this.#clock.sleep(wait);
      await this.#o.alone();
      this.calls++;
      let res: Res;
      try {
        res = await this.#o.send(r);
      } finally {
        this.#last = this.#clock.now();
      }
      let body: any;
      try { body = JSON.parse(res.body); } catch { /* handled below */ }
      if (!want.includes(res.status) || body?.success !== true) {
        const errors = (Array.isArray(body?.errors) ? body.errors : []).map((e: any) => `${e?.code} ${e?.message}`).join('; ');
        throw new Stop(`HTTP ${res.status}${errors && `: ${errors}`}`);
      }
      let quota = '';
      try {
        quota = quotaIfGiven && res.headers.ratelimit === undefined && res.headers['ratelimit-policy'] === undefined
          ? 'no quota in the reply to the upload token'
          : checkQuota(res.headers, this.#limits.quotaLeft);
      } catch (e) {
        // After the last request there is nothing left to stop.
        if (!last) throw e;
        quota = (e as Error).message;
      }
      (this.#o.log ?? console.log)(`${this.calls}. ${what}: ${res.status} (${quota})`);
      return { status: res.status, result: body.result };
    } catch (e) {
      this.#shut = `${what}: ${(e as Error).message}`;
      throw new Stop(this.#shut);
    } finally {
      this.#busy = false;
    }
  }
}

// ---------------------------------------------------------------- what is deployed

const TYPES: Record<string, string> = {
  '.bin': 'application/octet-stream', '.css': 'text/css; charset=utf-8', '.html': 'text/html; charset=utf-8', '.ico': 'image/vnd.microsoft.icon',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  // No registered type: sent without one.
  '.lang': 'application/null', '.mcmeta': 'application/null', '': 'application/null',
};

export interface Asset { hash: string; size: number; file: string; type: string }

/** The files to serve by address, and the _headers and _redirects rules, which are sent as settings instead. */
export function readAssets(dist: string) {
  const files = new Map<string, Asset>();
  const rules: Record<string, string> = {};
  for (const e of readdirSync(dist, { recursive: true, withFileTypes: true })) {
    if (e.isDirectory()) continue;
    const file = join(e.parentPath, e.name);
    const path = file.slice(dist.length).replaceAll('\\', '/');
    if (!e.isFile()) throw new Stop(`${path} is not a plain file`);
    if (path === '/_headers' || path === '/_redirects') { rules[path.slice(1)] = readFileSync(file, 'utf8'); continue; }
    if (path === '/.assetsignore' || path === '/_worker.js') throw new Stop(`${path} has a meaning to Wrangler that this script doesn't know`);
    if (!/^[\w./-]+$/.test(path)) throw new Stop(`${path}: only letters, digits and . _ - are known to be safe in an address`);
    const type = TYPES[extname(path)];
    if (!type) throw new Stop(`${path}: no content type listed for ${extname(path)}`);
    const data = readFileSync(file);
    const hash = createHash('sha256').update(data.toString('base64') + extname(path).slice(1)).digest('hex').slice(0, 32);
    files.set(path, { hash, size: data.length, file, type });
  }
  if (!files.has('/index.html')) throw new Stop(`no site in ${dist}`);
  return { files, rules };
}

const only = (o: object, keys: string[], where: string) => {
  for (const k of Object.keys(o)) if (!keys.includes(k)) throw new Stop(`wrangler.jsonc: ${where}${k} isn't known to this script`);
};

/** The dev Worker's settings from wrangler.jsonc, as the API wants them. Any setting it doesn't know is an error, not left out. */
export function settings(config: any, rules: Record<string, string>) {
  const env = config.env?.dev;
  if (env?.name !== WORKER || config.name === WORKER) throw new Stop(`wrangler.jsonc: env.dev isn't ${WORKER}`);
  only(config, ['name', 'account_id', 'compatibility_date', 'compatibility_flags', 'main', 'workers_dev', 'preview_urls', 'assets', 'browser', 'r2_buckets', 'vars', 'env'], '');
  only(env, ['name', 'workers_dev', 'preview_urls', 'browser', 'r2_buckets', 'vars'], 'env.dev.');
  only(config.assets, ['directory', 'binding', 'run_worker_first'], 'assets.');
  only(env.browser, ['binding'], 'env.dev.browser.');
  if (!/^[0-9a-f]{32}$/.test(config.account_id)) throw new Stop('wrangler.jsonc: no account_id');
  if (typeof env.workers_dev !== 'boolean' || typeof env.preview_urls !== 'boolean') throw new Stop('wrangler.jsonc: env.dev needs workers_dev and preview_urls');
  return {
    account: config.account_id as string,
    subdomain: { enabled: env.workers_dev as boolean, previews_enabled: env.preview_urls as boolean },
    metadata: {
      compatibility_date: config.compatibility_date as string,
      compatibility_flags: config.compatibility_flags as string[],
      bindings: [
        { type: 'assets', name: config.assets.binding },
        { type: 'browser', name: env.browser.binding },
        ...env.r2_buckets.map((b: any) => {
          only(b, ['binding', 'bucket_name'], 'env.dev.r2_buckets.');
          return { type: 'r2_bucket', name: b.binding, bucket_name: b.bucket_name };
        }),
        ...Object.entries(env.vars).map(([name, text]) => {
          if (typeof text !== 'string') throw new Stop(`wrangler.jsonc: env.dev.vars.${name} isn't text`);
          return { type: 'plain_text', name, text };
        }),
      ] as Record<string, string>[],
      // Secrets set in the dashboard stay, as with Wrangler.
      keep_bindings: ['secret_text', 'secret_key'],
    },
    assets: { run_worker_first: config.assets.run_worker_first, ...rules },
  };
}

/** The script Wrangler bundled; more than one module is more than this knows to send. */
export function readScript(dir: string): Buffer {
  const extra = readdirSync(dir).filter((f) => !['index.js', 'index.js.map', 'README.md'].includes(f));
  if (extra.length || !existsSync(join(dir, 'index.js'))) throw new Stop(`expected only index.js in ${dir}, found ${extra.join(', ') || 'none'}`);
  return readFileSync(join(dir, 'index.js'));
}

interface Part { name: string; filename?: string; type: string; data: Buffer | string }
export function multipart(parts: Part[]) {
  const boundary = `----dev-${createHash('sha256').update(parts.map((p) => p.name).join()).digest('hex').slice(0, 40)}`;
  const body = Buffer.concat([
    ...parts.flatMap((p) => [
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${p.name}"${p.filename ? `; filename="${p.filename}"` : ''}\r\nContent-Type: ${p.type}\r\n\r\n`),
      Buffer.from(p.data as string), Buffer.from('\r\n'),
    ]),
    Buffer.from(`--${boundary}--\r\n`),
  ]);
  return { body, type: `multipart/form-data; boundary=${boundary}` };
}

// ---------------------------------------------------------------- the deploy

export async function deploy(dist: string, bundle: string, config: any, o: Options) {
  const limits = o.limits ?? LIMITS, clock = o.clock ?? realClock, log = o.log ?? console.log;
  const { files, rules } = readAssets(resolve(dist));
  const { account, subdomain, metadata, assets } = settings(config, rules);
  const script = readScript(bundle);
  const byHash = new Map([...files.values()].map((a) => [a.hash, a]));
  const gate = new Gate(o);
  const api = `/client/v4/accounts/${account}/workers`;
  const auth = { Authorization: `Bearer ${o.token}` };

  // Wrangler would set these; here they are only compared, so the dashboard has the last word.
  const now = (await gate.call('read the address settings', { method: 'GET', path: `${api}/scripts/${WORKER}/subdomain`, headers: auth }, [200])).result;
  for (const [k, v] of Object.entries(subdomain)) {
    if (now?.[k] !== v) throw new Stop(`${WORKER}: ${k} is ${now?.[k]} on Cloudflare, ${v} in wrangler.jsonc`);
  }

  const manifest = Object.fromEntries([...files].map(([path, a]) => [path, { hash: a.hash, size: a.size }]));
  const session = (await gate.call('start the upload', {
    method: 'POST', path: `${api}/scripts/${WORKER}/assets-upload-session`,
    headers: { ...auth, 'Content-Type': 'application/json' }, body: Buffer.from(JSON.stringify({ manifest })),
  }, [200, 201])).result;
  const started = clock.now();
  const buckets: string[][] = session?.buckets;
  let jwt: string = session?.jwt;
  if (typeof jwt !== 'string' || !jwt || !Array.isArray(buckets) || !buckets.every((b) => Array.isArray(b) && b.length)) throw new Stop('the upload session is not as documented');
  const hashes = buckets.flat();
  if (new Set(hashes).size !== hashes.length || !hashes.every((h) => byHash.has(h))) throw new Stop('the upload session asks for files this build has not');
  // The API quota is read again every PROBE_EVERY batches and before publishing, so batches that used it up would stop the run.
  const probes = Math.ceil(buckets.length / PROBE_EVERY);
  const total = gate.calls + buckets.length + probes + 1;
  if (total > limits.calls) throw new Stop(`this deploy needs ${total} requests, over the limit of ${limits.calls}; nothing was uploaded`);
  log(`${files.size} files, ${hashes.length} to upload in ${buckets.length} batches: ${total} requests`);

  const inTime = () => { if (clock.now() - started > limits.sessionMs) throw new Stop('the upload session is about to run out'); };
  for (const [i, bucket] of buckets.entries()) {
    inTime();
    const form = multipart(bucket.map((h) => {
      const a = byHash.get(h)!;
      return { name: h, filename: h, type: a.type, data: readFileSync(a.file).toString('base64') };
    }));
    const end = i === buckets.length - 1;
    const r = await gate.call(`batch ${i + 1} of ${buckets.length}, ${bucket.length} files`, {
      method: 'POST', path: `${api}/assets/upload?base64=true`, headers: { Authorization: `Bearer ${session.jwt}`, 'Content-Type': form.type }, body: form.body,
    }, [end ? 201 : 202], false, true);
    if (end) jwt = r.result?.jwt;
    if (end || (i + 1) % PROBE_EVERY === 0) await gate.call(`check the API quota after ${i + 1} batches`, { method: 'GET', path: `${api}/scripts/${WORKER}/subdomain`, headers: auth }, [200]);
  }
  if (typeof jwt !== 'string' || !jwt) throw new Stop('the upload ended without a completion token');
  inTime();

  const form = multipart([
    { name: 'metadata', type: 'application/json', data: JSON.stringify({ main_module: 'index.js', ...metadata, assets: { jwt, config: assets } }) },
    { name: 'index.js', filename: 'index.js', type: 'application/javascript+module', data: script },
  ]);
  try {
    await gate.call('publish', { method: 'PUT', path: `${api}/scripts/${WORKER}`, headers: { ...auth, 'Content-Type': form.type }, body: form.body }, [200], true);
  } catch (e) {
    throw new Stop(`${(e as Error).message}. The publish request may or may not have gone through: look at ${WORKER} before another run`);
  }
  return { calls: gate.calls, files: files.size, uploaded: hashes.length };
}

// ---------------------------------------------------------------- when it may run

/** Only a first attempt of a run started by hand on dev, with "deploy" ticked; never a push, a schedule or a re-run. */
export function checkRun(env: Record<string, string | undefined>) {
  if (targetOf(env.GITHUB_REF).worker !== WORKER) throw new Stop('only the branch dev deploys this way');
  if (env.GITHUB_EVENT_NAME !== 'workflow_dispatch' || env.DEPLOY !== 'true') throw new Stop('only a run started by hand with "deploy" ticked deploys');
  if (env.GITHUB_RUN_ATTEMPT !== '1') throw new Stop("a re-run doesn't deploy; start a new run");
  if (!env.CLOUDFLARE_API_TOKEN) throw new Stop('no CLOUDFLARE_API_TOKEN');
}

/** Production's deploys aren't timed, so this one gives way to any site run on master. Asks GitHub, not Cloudflare. */
export function masterIdle(env: Record<string, string | undefined>, get: typeof fetch = fetch) {
  return async () => {
    const r = await get(`${env.GITHUB_API_URL}/repos/${env.GITHUB_REPOSITORY}/actions/workflows/site.yml/runs?branch=master&per_page=100`, {
      headers: { Authorization: `Bearer ${env.GH_TOKEN}`, Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(30_000),
    });
    const runs = r.ok ? ((await r.json()) as any).workflow_runs : undefined;
    if (!Array.isArray(runs)) throw new Stop(`can't tell whether production is deploying (GitHub: HTTP ${r.status})`);
    const busy = runs.find((x) => x.status !== 'completed');
    if (busy) throw new Stop(`production's run ${busy.id} is ${busy.status}; start again when it is done`);
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const say = (s: string) => process.env.GITHUB_STEP_SUMMARY && appendFileSync(process.env.GITHUB_STEP_SUMMARY, s + '\n\n');
  try {
    checkRun(process.env);
    const [dist, bundle] = process.argv.slice(2);
    if (!dist || !bundle) throw new Stop('usage: deploy-dev.ts <dist dir> <bundle dir>');
    const config = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, ''));
    const r = await deploy(dist, bundle, config, {
      send: transport('https://api.cloudflare.com', LIMITS.timeoutMs), token: process.env.CLOUDFLARE_API_TOKEN!, alone: masterIdle(process.env),
    });
    const done = `Deployed ${r.files} files (${r.uploaded} new) to ${WORKER} with ${r.calls} Cloudflare requests`;
    console.log(done);
    say(done);
  } catch (e) {
    console.log(`::error title=Dev deploy stopped::${(e as Error).message}`);
    say(`Dev deploy stopped: ${(e as Error).message}`);
    process.exit(1);
  }
}
