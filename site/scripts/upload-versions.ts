// Uploads saved versions to R2 (layout in src/lib/versionData.ts); dry run unless --upload.
// Usage: node scripts/upload-versions.ts [--upload] [--max-class-a <n>] [--list-objects] [--have <path>]... [--versions "<id> ..."] <data dir> [<id>...]

import { createHash, createHmac } from 'node:crypto';
import { appendFileSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collect, contentType, IMMUTABLE, parseObjects, plan, readMoved, type Collected, type Plan } from './version-objects.ts';
import { OBJECTS, objectsKey } from '../src/lib/versionData.ts';

export class S3Error extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.status = status;
  }
}
/** Worth trying again: no answer, a server error, throttling or a timeout. */
export const retryable = (e: unknown) => !(e instanceof S3Error) || e.status === undefined || e.status >= 500 || e.status === 429 || e.status === 408;

export interface ListPage {
  keys: string[];
  prefixes: string[];
  next?: string;
}

/** The calls the upload makes. Each call is one request (PUT and list are Class A, GET Class B). */
export interface Bucket {
  put(key: string, body: Uint8Array, type: string, cache: string): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  list(prefix: string, delimiter?: string, token?: string): Promise<ListPage>;
}

const sha256 = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');
const hmac = (key: Uint8Array | string, s: string) => createHmac('sha256', key).update(s).digest();
const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

/** AWS Signature Version 4 for one request; returns the Authorization header. */
export function signV4(r: {
  method: string; host: string; path: string; query: Record<string, string>; headers: Record<string, string>;
  payloadHash: string; accessKey: string; secretKey: string; region: string; service: string; amzDate: string;
}): string {
  const day = r.amzDate.slice(0, 8);
  const headers = Object.entries({ ...r.headers, host: r.host })
    .map(([k, v]) => [k.toLowerCase(), v.trim()] as const)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  const signed = headers.map(([k]) => k).join(';');
  const query = Object.entries(r.query).map(([k, v]) => [enc(k), enc(v)]).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('&');
  const canonical = [r.method, r.path, query, headers.map(([k, v]) => `${k}:${v}\n`).join(''), signed, r.payloadHash].join('\n');
  const scope = `${day}/${r.region}/${r.service}/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', r.amzDate, scope, sha256(canonical)].join('\n');
  let key: Uint8Array = hmac('AWS4' + r.secretKey, day);
  for (const part of [r.region, r.service, 'aws4_request']) key = hmac(key, part);
  const signature = createHmac('sha256', key).update(toSign).digest('hex');
  return `AWS4-HMAC-SHA256 Credential=${r.accessKey}/${scope}, SignedHeaders=${signed}, Signature=${signature}`;
}

const xmlAll = (xml: string, tag: string) =>
  [...xml.matchAll(new RegExp(`<${tag}>([^<]*)</${tag}>`, 'g'))].map((m) => m[1]
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&'));

/** The bucket over R2's S3 API (path style, region "auto"). */
export class S3Bucket implements Bucket {
  endpoint: string;
  bucket: string;
  #accessKey: string;
  #secretKey: string;
  constructor(endpoint: string, bucket: string, accessKey: string, secretKey: string) {
    this.endpoint = endpoint;
    this.bucket = bucket;
    this.#accessKey = accessKey;
    this.#secretKey = secretKey;
  }

  private async send(method: string, key: string, query: Record<string, string>, body?: Uint8Array, extra: Record<string, string> = {}) {
    const url = new URL(this.endpoint);
    const path = '/' + [this.bucket, ...(key ? key.split('/') : [])].map(enc).join('/');
    const payloadHash = sha256(body ?? '');
    const amzDate = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '');
    const headers: Record<string, string> = { ...extra, 'x-amz-content-sha256': payloadHash, 'x-amz-date': amzDate };
    headers.authorization = signV4({
      method, host: url.host, path, query, headers, payloadHash,
      accessKey: this.#accessKey, secretKey: this.#secretKey, region: 'auto', service: 's3', amzDate,
    });
    const qs = Object.entries(query).map(([k, v]) => `${enc(k)}=${enc(v)}`).join('&');
    let res: Response;
    try {
      res = await fetch(`${url.origin}${path}${qs ? '?' + qs : ''}`, { method, headers, body: body as Uint8Array<ArrayBuffer> | undefined, signal: AbortSignal.timeout(120_000) });
    } catch (e) {
      throw new S3Error(`${method} ${key || this.bucket}: ${e instanceof Error ? e.message : e}`);
    }
    return res;
  }

  private async fail(res: Response, what: string): Promise<never> {
    const code = xmlAll(await res.text().catch(() => ''), 'Code')[0];
    throw new S3Error(`${what}: HTTP ${res.status}${code ? ` ${code}` : ''}`, res.status);
  }

  async put(key: string, body: Uint8Array, type: string, cache: string) {
    // The key could write anywhere in the bucket, the previews and their render counts included.
    if (!key.startsWith('versions/')) throw new Error(`refusing to write ${key}: only versions/ is uploaded`);
    const res = await this.send('PUT', key, {}, body, { 'content-type': type, 'cache-control': cache });
    if (!res.ok) await this.fail(res, `PUT ${key}`);
    await res.arrayBuffer();
  }

  async get(key: string) {
    const res = await this.send('GET', key, {});
    if (res.status === 404) return (await res.arrayBuffer(), null);
    if (!res.ok) await this.fail(res, `GET ${key}`);
    return new Uint8Array(await res.arrayBuffer());
  }

  async list(prefix: string, delimiter?: string, token?: string) {
    const query: Record<string, string> = { 'list-type': '2', prefix, ...(delimiter ? { delimiter } : {}), ...(token ? { 'continuation-token': token } : {}) };
    const res = await this.send('GET', '', query);
    if (!res.ok) await this.fail(res, `list ${prefix}`);
    const xml = await res.text();
    const prefixes = xmlAll(xml.match(/<CommonPrefixes>[\s\S]*?<\/CommonPrefixes>/g)?.join('') ?? '', 'Prefix');
    const keys = xmlAll(xml.replace(/<CommonPrefixes>[\s\S]*?<\/CommonPrefixes>/g, ''), 'Key');
    const truncated = xmlAll(xml, 'IsTruncated')[0] === 'true';
    return { keys, prefixes, next: truncated ? xmlAll(xml, 'NextContinuationToken')[0] : undefined };
  }
}

/** Account, bucket and endpoint from wrangler.jsonc, unless R2_ENDPOINT / R2_BUCKET say otherwise. */
export function r2Config(env = process.env, file = fileURLToPath(new URL('../wrangler.jsonc', import.meta.url))) {
  const text = readFileSync(file, 'utf8');
  const account = /"account_id"\s*:\s*"([0-9a-f]+)"/.exec(text)?.[1];
  const bucket = env.R2_BUCKET || /"binding"\s*:\s*"DATA"\s*,\s*"bucket_name"\s*:\s*"([^"]+)"/.exec(text)?.[1];
  const endpoint = env.R2_ENDPOINT || (account ? `https://${account}.r2.cloudflarestorage.com` : '');
  if (!endpoint || !bucket) throw new Error(`no R2 account or bucket in ${file}`);
  return { endpoint, bucket };
}

export interface Options {
  dataDir: string;
  ids: string[];
  bucket?: Bucket;
  upload: boolean;
  /** Most Class A requests (PUTs and lists) a run may make. */
  maxClassA: number;
  /** Objects known to be in the bucket (from --have). */
  have?: Iterable<string>;
  /** Also list versions/o/ (1 Class A per 1,000 objects), e.g. after a run that stopped part way. */
  listObjects?: boolean;
  concurrency?: number;
  tries?: number;
  delayMs?: number;
  log?: (s: string) => void;
}

export interface VersionResult {
  id: string;
  manifestKey: string;
  plan: Plan;
  /** Its manifest was in the bucket already: nothing to do. */
  present: boolean;
  status: 'planned' | 'uploaded' | 'present' | 'failed' | 'not run';
  uploaded: number;
  uploadedBytes: number;
  failed: number;
}

export interface Result {
  versions: VersionResult[];
  classA: number;
  classB: number;
  inBucket: number;
  /** No keys, so the bucket wasn't read: the plan knows only what --have gave. */
  keyless: boolean;
  error?: string;
}

const NO_KEYS = 'no credentials: set R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A saved version id as in saved-versions.json: 2.9.3, 2.8.0-beta-2. */
export const VERSION_ID = /^\d+(?:\.\d+)+(?:[-+][A-Za-z0-9]+(?:\.[A-Za-z0-9]+)*)*$/;
export function checkIds(ids: string[]) {
  for (const id of ids) if (!VERSION_ID.test(id)) throw new Error(`not a version id: ${JSON.stringify(id)}`);
}

/** Plans the versions against the bucket and, with upload, writes them. Throws on refusal or failure; result.error says why. */
export async function uploadVersions(o: Options): Promise<Result> {
  checkIds(o.ids);
  if (o.upload && !o.bucket) throw new Error(NO_KEYS);
  const log = o.log ?? console.log;
  const tries = o.tries ?? 5, delayMs = o.delayMs ?? 1000, concurrency = o.concurrency ?? 16;
  const r: Result = { versions: [], classA: 0, classB: 0, inBucket: 0, keyless: !o.bucket };
  const known = new Set(o.have ?? []);
  const manifests = new Set<string>(), listed = new Set<string>();
  const bucket = o.bucket;

  // Every call counts, retries too.
  const call = async <T>(classA: boolean, f: () => Promise<T>): Promise<T> => {
    for (let i = 1; ; i++) {
      if (classA && r.classA >= o.maxClassA) throw new Error(`stopped at the Class A cap (${o.maxClassA})`);
      if (classA) r.classA++;
      else r.classB++;
      try {
        return await f();
      } catch (e) {
        if (i >= tries || !retryable(e)) throw e;
        await sleep(Math.min(delayMs * 2 ** (i - 1), 30_000) * (0.5 + Math.random() / 2));
      }
    }
  };
  const listAll = async (prefix: string, delimiter?: string) => {
    const out: ListPage = { keys: [], prefixes: [] };
    let token: string | undefined;
    do {
      const page = await call(true, () => bucket!.list(prefix, delimiter, token));
      out.keys.push(...page.keys);
      out.prefixes.push(...page.prefixes);
      token = page.next;
    } while (token);
    return out;
  };

  try {
    if (bucket) {
      // versions/<id>/ folders hold the manifests and objects lists of finished uploads.
      for (const dir of (await listAll('versions/', '/')).prefixes) {
        if (dir === OBJECTS) continue;
        for (const key of (await listAll(dir)).keys) {
          listed.add(key);
          if (/\/manifest\.[0-9a-f]+\.json$/.test(key)) manifests.add(key);
          if (!/\/objects\.[0-9a-f]+\.txt$/.test(key)) continue;
          const body = await call(false, () => bucket.get(key));
          if (!body) throw new Error(`${key} was listed but can't be read`);
          for (const n of parseObjects(Buffer.from(body).toString('utf8'))) known.add(n);
        }
      }
      if (o.listObjects) for (const key of (await listAll(OBJECTS)).keys) known.add(key.slice(OBJECTS.length));
    }
    r.inBucket = known.size;

    const collected: Collected[] = [];
    for (const id of o.ids) {
      if (!statSync(join(o.dataDir, 'v', id), { throwIfNoEntry: false })?.isDirectory()) {
        throw new Error(`${id} isn't in this build (not a saved version, or listed in r2-versions.json already)`);
      }
      const c = collect(o.dataDir, id);
      const present = manifests.has(c.manifestKey);
      const p = plan(c, known);
      if (present) p.classA = 0;
      collected.push(c);
      r.versions.push({ id, manifestKey: c.manifestKey, plan: p, present, status: present ? 'present' : 'planned', uploaded: 0, uploadedBytes: 0, failed: 0 });
    }
    const planned = r.classA + r.versions.reduce((n, v) => n + v.plan.classA, 0);
    if (planned > o.maxClassA) {
      throw new Error(`refused: this run needs ${planned.toLocaleString('en-US')} Class A requests, over the cap of ${o.maxClassA.toLocaleString('en-US')}`);
    }
    if (!o.upload || !bucket) return r;

    for (let vi = 0; vi < r.versions.length; vi++) {
      const v = r.versions[vi], c = collected[vi];
      if (v.present) continue;
      let next = 0, stop = '';
      const worker = async () => {
        while (!stop && next < v.plan.added.length) {
          const name = v.plan.added[next++];
          const s = c.objects.get(name)!;
          try {
            await call(true, () => bucket.put(OBJECTS + name, s.data ?? readFileSync(s.file!), contentType(name), IMMUTABLE));
            v.uploaded++;
            v.uploadedBytes += s.bytes;
          } catch (e) {
            v.failed++;
            stop ||= e instanceof Error ? e.message : String(e);
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(concurrency, v.plan.added.length) }, worker));
      if (stop) {
        v.status = 'failed';
        throw new Error(`${v.id}: ${v.failed} object(s) failed, manifest not written: ${stop}`);
      }
      try {
        const ol = objectsKey(c.manifestKey);
        // A run that stopped before the manifest may have written the objects list already.
        if (!listed.has(ol)) await call(true, () => bucket.put(ol, Buffer.from(c.objectsText), contentType(ol), IMMUTABLE));
        await call(true, () => bucket.put(c.manifestKey, Buffer.from(c.manifestText), contentType(c.manifestKey), IMMUTABLE));
      } catch (e) {
        v.status = 'failed';
        throw new Error(`${v.id}: ${e instanceof Error ? e.message : e}`);
      }
      v.status = 'uploaded';
      log(`${v.id}: ${v.uploaded} objects uploaded, manifest ${c.manifestKey}`);
    }
    return r;
  } catch (e) {
    r.error = e instanceof Error ? e.message : String(e);
    for (const v of r.versions) if (v.status === 'planned' && o.upload) v.status = 'not run';
    throw Object.assign(new Error(r.error), { result: r });
  }
}

const mib = (n: number) => `${(n / 1048576).toFixed(1)} MiB`;
const num = (n: number) => n.toLocaleString('en-US');

/** The job summary: per-version counts, requests, and the r2-versions.json to commit after an upload. */
export function summary(r: Result, upload: boolean, cap: number, movedFile?: string): string {
  const lines = [
    `### Saved versions to R2 (${upload ? 'upload' : 'dry run, nothing written'})`,
    '',
    ...(r.keyless ? [
      `**No R2 keys, so the bucket was not read.** The new objects and Class A below assume ${r.inBucket ? 'it holds only the objects given with --have' : 'an empty bucket'}; if it holds more, an upload needs fewer.`,
      '',
    ] : []),
    '| Version | Files | Objects | Size | New objects | New size | Uploaded | Failed | Status | Manifest |',
    '|---|--:|--:|--:|--:|--:|--:|--:|---|---|',
  ];
  let added = 0, bytes = 0, up = 0, upB = 0;
  for (const v of r.versions) {
    const p = v.plan;
    const newN = v.present ? 0 : p.added.length, newB = v.present ? 0 : p.addedBytes;
    added += newN, bytes += newB, up += v.uploaded, upB += v.uploadedBytes;
    lines.push(`| ${v.id} | ${num(p.files)} | ${num(p.objects)} | ${mib(p.bytes)} | ${num(newN)} | ${mib(newB)} | ${num(v.uploaded)} (${mib(v.uploadedBytes)}) | ${num(v.failed)} | ${v.status} | ${v.manifestKey.replace(/^.*\/manifest\.|\.json$/g, '')} |`);
  }
  lines.push(
    '',
    `Already in the bucket: ${r.keyless ? 'not known' : `${num(r.inBucket)} objects`}. To write: ${num(added)} objects, ${mib(bytes)}. Written: ${num(up)} objects, ${mib(upB)}.`,
    `Requests this run: ${num(r.classA)} Class A (cap ${num(cap)}), ${num(r.classB)} Class B.` +
      (upload ? '' : ` An upload would add ${num(r.versions.reduce((n, v) => n + v.plan.classA, 0))} Class A.`),
  );
  if (r.error) lines.push('', `**Failed:** ${r.error}`);
  const done = r.versions.filter((v) => v.status === 'uploaded' || v.status === 'present');
  if (upload && done.length) {
    const moved = readMoved(movedFile);
    for (const v of done) moved.moved[v.id] = v.manifestKey;
    lines.push(
      '',
      'Commit this as site/r2-versions.json to serve these versions from R2:',
      '',
      '```json',
      JSON.stringify(moved, null, 2),
      '```',
      '',
      ...done.map((v) => `\`"${v.id}": "${v.manifestKey}"\``),
    );
  }
  return lines.join('\n') + '\n';
}

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

export interface Args {
  upload: boolean;
  listObjects: boolean;
  maxClassA: number;
  have: string[];
  dataDir: string;
  ids: string[];
}

/** Flags only before the first positional; --versions takes a whole space separated list as one value. */
export function parseArgs(args: string[]): Args {
  const a: Args = { upload: false, listObjects: false, maxClassA: 100_000, have: [], dataDir: '', ids: [] };
  const usage = 'usage: upload-versions.ts [--upload] [--max-class-a <n>] [--list-objects] [--have <path>]... [--versions "<id> ..."] <data dir> [<id>...]';
  const value = (i: number) => {
    if (i >= args.length) throw new Error(`${args[i - 1]} needs a value`);
    return args[i];
  };
  let i = 0;
  for (; i < args.length && args[i].startsWith('-'); i++) {
    const f = args[i];
    if (f === '--upload') a.upload = true;
    else if (f === '--list-objects') a.listObjects = true;
    else if (f === '--max-class-a') a.maxClassA = Number(value(++i));
    else if (f === '--have') a.have.push(value(++i));
    else if (f === '--versions') a.ids.push(...value(++i).split(/\s+/).filter(Boolean));
    else if (f === '--') {
      i++;
      break;
    } else throw new Error(`unknown flag ${f}\n${usage}`);
  }
  const [dataDir, ...ids] = args.slice(i);
  a.dataDir = dataDir ?? '';
  a.ids.push(...ids);
  if (!a.dataDir || !a.ids.length) throw new Error(usage);
  if (!Number.isInteger(a.maxClassA) || a.maxClassA < 1) throw new Error('--max-class-a needs a positive whole number');
  checkIds(a.ids);
  return a;
}

async function main(argv: string[]) {
  const { upload, listObjects, maxClassA, dataDir, ids, ...rest } = parseArgs(argv);
  const have: string[] = [];
  for (const p of rest.have) {
    const files = statSync(p).isDirectory() ? walk(p).filter((f) => /objects\.[0-9a-f]+\.txt$/.test(f)) : [p];
    for (const f of files) have.push(...parseObjects(readFileSync(f, 'utf8')));
  }
  const { R2_ACCESS_KEY_ID: key, R2_SECRET_ACCESS_KEY: secret } = process.env;
  let bucket: Bucket | undefined;
  if (key && secret) {
    const c = r2Config();
    bucket = new S3Bucket(c.endpoint, c.bucket, key, secret);
    console.log(`Bucket ${c.bucket}${upload ? '' : ' (dry run: lists and reads only)'}`);
  } else if (upload) throw new Error(NO_KEYS);
  else console.log(`::warning title=Bucket not read::No R2 keys: planning against ${have.length ? '--have' : 'an empty bucket'}`);

  let r: Result, failed = '';
  try {
    r = await uploadVersions({ dataDir: resolve(dataDir), ids, bucket, upload, maxClassA, have, listObjects });
  } catch (e) {
    const res = (e as { result?: Result }).result;
    if (!res) throw e;
    r = res;
    failed = r.error ?? String(e);
  }
  const text = summary(r, upload, maxClassA);
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  if (failed) throw new Error(failed);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(`::error title=Saved versions upload::${e instanceof Error ? e.message : e}`);
    process.exit(1);
  });
}
