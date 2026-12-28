import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prepare, targetOf } from './deploy-target.ts';
import { capOf, countKey, previewsIn, type Bucket } from '../worker/previews.ts';
import { isDevHost } from '../src/devHost.ts';

const MASTER = 'refs/heads/master', DEV = 'refs/heads/dev';
const config = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, ''));

test('master deploys to production, dev to its own Worker, anything else nowhere', () => {
  assert.deepEqual(targetOf(MASTER), { env: '', worker: config.name });
  assert.deepEqual(targetOf(DEV), { env: 'dev', worker: config.env.dev.name });
  assert.notEqual(config.name, config.env.dev.name);
  // Whatever branch runs the tests (GITHUB_REF), only the ref given counts.
  const ran = process.env.GITHUB_REF;
  try {
    for (const env of [undefined, MASTER, DEV, 'refs/heads/recipe-previews']) {
      if (env === undefined) delete process.env.GITHUB_REF;
      else process.env.GITHUB_REF = env;
      for (const ref of ['refs/heads/recipe-previews', 'refs/tags/master', 'refs/tags/dev', 'master', 'dev', '', undefined]) {
        assert.throws(() => targetOf(ref), /doesn't deploy anywhere/);
      }
    }
  } finally {
    if (ran === undefined) delete process.env.GITHUB_REF;
    else process.env.GITHUB_REF = ran;
  }
});

test('only the dev build is kept from search engines', () => {
  const dir = mkdtempSync(join(tmpdir(), 'target-'));
  const headers = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');
  writeFileSync(join(dir, '_headers'), headers);
  prepare(MASTER, dir);
  assert.equal(readFileSync(join(dir, '_headers'), 'utf8'), headers);
  prepare(DEV, dir);
  assert.equal(readFileSync(join(dir, '_headers'), 'utf8'), headers + '\n/*\n  X-Robots-Tag: noindex\n');
  rmSync(dir, { recursive: true });
  assert.equal(config.env.dev.vars.NOINDEX, '1');
  assert.equal(config.vars.NOINDEX, undefined);
});

test('dev shares the data bucket, with its own preview folder and a small render budget', async () => {
  assert.deepEqual(config.env.dev.r2_buckets, config.r2_buckets);
  assert.deepEqual(config.env.dev.browser, config.browser);
  const prod = capOf(config.vars), dev = capOf(config.env.dev.vars);
  assert.deepEqual([prod, dev], [{ renders: 5000, hours: 6 }, { renders: 500, hours: 0.75 }]);
  assert.ok(prod.hours + dev.hours < 10, "the account's browser hours");

  const keys: string[] = [];
  const bucket: Bucket = {
    get: async (k) => (keys.push(k), null),
    head: async (k) => (keys.push(k), null),
    put: async (k) => (keys.push(k), null),
  };
  const count = countKey(new Date('2026-12-19T00:00:00Z'));
  for (const root of [config.vars.PREVIEW_ROOT, config.env.dev.vars.PREVIEW_ROOT]) {
    const b = previewsIn(bucket, root);
    await b.get(count);
    await b.head('previews/latest/quest/previews/a.png');
    await b.put('previews/2.9.3/quest/a.png', '');
  }
  assert.deepEqual(keys, [
    'previews/_renders/2026-12.json', 'previews/latest/quest/previews/a.png', 'previews/2.9.3/quest/a.png',
    'previews-dev/_renders/2026-12.json', 'previews-dev/latest/quest/previews/a.png', 'previews-dev/2.9.3/quest/a.png',
  ]);
});

test('editing and review show on the dev addresses only', () => {
  for (const h of ['dev.questbook.gtnh.app', 'nh-quest-editor-dev.someone.workers.dev', 'localhost', '127.0.0.1']) assert.ok(isDevHost(h), h);
  for (const h of ['questbook.gtnh.app', 'nei.gtnh.app', 'nh-quest-editor.someone.workers.dev', 'questbook.dev.example']) assert.ok(!isDevHost(h), h);
});
