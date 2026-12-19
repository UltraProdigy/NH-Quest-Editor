// The workflows' choices by branch, read from the files themselves: expressions are evaluated and steps run against a stand-in for gh.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const workflows = new URL('../../.github/workflows/', import.meta.url);
const yml = (name: string) => readFileSync(new URL(name, workflows), 'utf8');
const MASTER = 'refs/heads/master', DEV = 'refs/heads/dev', OTHER = 'refs/heads/recipe-previews', TAG = 'refs/tags/master';

/** The lines of a job, or of a step found by its name. */
function block(text: string, head: RegExp): string {
  const lines = text.split('\n');
  const i = lines.findIndex((l) => head.test(l));
  assert.ok(i >= 0, String(head));
  const indent = lines[i].search(/\S/);
  const end = lines.findIndex((l, j) => j > i && l.trim() !== '' && l.search(/\S/) <= indent);
  return lines.slice(i, end < 0 ? undefined : end).join('\n');
}
const job = (file: string, name: string) => block(yml(file), new RegExp(`^  ${name}:$`));
const step = (file: string, name: string) => block(yml(file), new RegExp(`^ +- name: ${name}$`));
const key = (text: string, name: string) => new RegExp(`^ +${name}: (.*)$`, 'm').exec(text)![1];
function script(text: string) {
  const lines = text.split('\n');
  const i = lines.findIndex((l) => /^ +run: \|$/.test(l));
  const indent = lines[i + 1].search(/\S/);
  return lines.slice(i + 1).map((l) => l.slice(indent)).join('\n');
}

/** Evaluates an expression; for the operators used here GitHub's syntax means the same in JavaScript. */
function evaluate(expr: string, ctx: Record<string, unknown>): unknown {
  const code = expr.replace(/^\$\{\{|\}\}$/g, '').trim().replace(/\.([\w-]+)/g, "?.['$1']");
  const format = (s: string, ...a: unknown[]) => s.replace(/\{(\d)\}/g, (_, n) => String(a[n]));
  const names = Object.keys(ctx);
  return new Function(...names, 'format', 'always', `return (${code});`)(...names.map((n) => ctx[n]), format, () => true);
}
const at = (ref: string, more: Record<string, unknown> = {}) => ({ github: { ref, ref_name: ref.split('/').pop(), run_id: 7 }, inputs: {}, needs: {}, ...more });

test('the deploy and upload environments, and who waits for whom, go by branch', () => {
  const deploy = job('deploy-cloudflare.yml', 'deploy');
  const of = (ref: string) => [key(deploy, 'if'), key(deploy, 'environment'), key(deploy, 'group')].map((e) => evaluate(e, at(ref)));
  assert.deepEqual(of(MASTER), [true, 'cloudflare', 'cloudflare-deploy']);
  assert.deepEqual(of(DEV), [true, 'cloudflare-dev', 'cloudflare-deploy-dev']);
  for (const ref of [OTHER, TAG]) assert.equal(of(ref)[0], false, ref);
  const upload = key(job('upload-versions.yml', 'upload'), 'environment');
  assert.deepEqual([MASTER, DEV, OTHER].map((r) => evaluate(upload, at(r))), ['cloudflare', 'cloudflare-dev', 'cloudflare-dev']);
});

test('exports run only from master, each release with its own queue', () => {
  const needs = { check: { outputs: { export: 'true', saved: '2.9.4' } } };
  for (const name of ['export', 'export-saved']) {
    const when = key(job('site.yml', name), 'if');
    assert.deepEqual([MASTER, DEV, OTHER].map((r) => evaluate(when, at(r, { needs }))), [true, false, false], name);
  }
  const group = key(job('export.yml', 'export'), 'group');
  const of = (ref: string, version = '', publish = true) => evaluate(group, at(ref, { inputs: { publish, version } }));
  assert.equal(of(MASTER), 'publish-game-data-daily');
  assert.equal(of(MASTER, '2.9.3'), 'publish-game-data-2.9.3');
  assert.equal(of(DEV), 'publish-dev-game-data-daily');
  assert.equal(of(OTHER, '2.9.3'), 'publish-dev-game-data-2.9.3');
  assert.equal(of(DEV, '', false), 'export-only-7');
});

test('master checks, builds, rebuilds and caches as it always did', () => {
  const site = yml('site.yml');
  const check = key(step('site.yml', 'Find what needs an export'), 'if');
  const on = (ref: string, event_name: string) => evaluate(check, { github: { ref, event_name } });
  assert.deepEqual([on(MASTER, 'push'), on(MASTER, 'schedule'), on(MASTER, 'workflow_dispatch'), on(DEV, 'workflow_dispatch')], [false, true, true, false]);
  assert.equal(evaluate(key(job('site.yml', 'rebuild'), 'ref'), at(MASTER)), 'master');
  assert.equal(evaluate(key(step('site.yml', 'Note what a dev build is made of'), 'if'), at(MASTER)), false);
  // The site's own code is never pinned to a branch; the modpack's checkouts are.
  assert.doesNotMatch(site, /ref: (master|dev)\b/);
  const skip = /skip: (.*)/.exec(site)![1];
  for (const [if_changed, hit, want] of [[true, 'true', true], [true, '', false], [false, 'true', false]] as const) {
    assert.equal(evaluate(skip, { inputs: { if_changed }, steps: { built: { outputs: { 'cache-hit': hit } } } }) === true, want);
  }
  for (const name of ['Save recipe data', 'Save saved versions']) {
    const when = key(step('build-site.yml', name), 'if').replace(/^.*(?=\(github\.ref)/, '');
    const saves = (ref: string, event_name: string) => evaluate(when, { github: { ref, event_name } });
    assert.deepEqual([saves(MASTER, 'push'), saves(MASTER, 'schedule'), saves(DEV, 'push'), saves(DEV, 'workflow_dispatch')], [true, true, false, true], name);
  }
});

test('saved versions get a fixed time before anything of theirs is built, latest its own', () => {
  const saved = step('build-site.yml', 'Build saved versions');
  const set = saved.search(/GENERATED_AT=\$\(git .* --format=%cI\)\n +export GENERATED_AT\n/);
  assert.ok(set > 0 && set < saved.indexOf('npm run data:'));
  assert.equal(yml('build-site.yml').split('GENERATED_AT=').length, 2);
});

// ---------------------------------------------------------------- publishing, with a stand-in for gh

interface Release { id: number; tag_name: string; draft: boolean; assets: Record<string, string> }
const PROD: Release = { id: 1, tag_name: 'game-data', draft: false, assets: { 'export.json.gz': 'e', 'icons-full.tar.gz': 'i', 'daily-tag.txt': 'daily-2026-12-18+897\n' } };

/** Runs a publish step of export.yml on a branch; returns the releases it wrote to. */
function publish(stepName: string, ref: string, releases: Release[], env: Record<string, string> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'publish-'));
  const bin = join(root, 'bin'), work = join(root, 'work');
  for (const d of [bin, join(work, 'out'), join(work, 'oracle/records'), join(work, 'oracle/icons'), join(work, 'oracle/nei-layouts')]) mkdirSync(d, { recursive: true });
  writeFileSync(join(work, 'out/daily-tag.txt'), 'daily-2026-12-19+901\n');
  writeFileSync(join(work, 'out/stages.json'), JSON.stringify({ stages: ['data'], build: 'daily-2026-12-19+901' }));
  writeFileSync(join(work, 'oracle/records/a.json'), '{}');
  for (const f of ['gui-textures.tar.gz', 'icons-full.tar.gz']) writeFileSync(join(work, f), 'x');
  writeFileSync(join(root, 'releases.json'), JSON.stringify(releases));
  writeFileSync(join(root, 'writes'), '');
  writeFileSync(join(bin, 'gh'), `#!${process.execPath}
const fs = require('fs');
const releases = JSON.parse(fs.readFileSync(${JSON.stringify(join(root, 'releases.json'))}, 'utf8'));
const args = process.argv.slice(2);
const line = args.join(' ');
const say = (s) => { process.stdout.write(s + '\\n'); process.exit(0); };
if (args[0] === 'release') { fs.appendFileSync(${JSON.stringify(join(root, 'writes'))}, args[1] + ' ' + args[2] + '\\n'); process.exit(0); }
if (line.includes('/releases?per_page')) say(releases.map((r) => JSON.stringify(r)).join('\\n'));
const asset = /releases\\/assets\\/(\\d+)/.exec(line);
if (asset) { const n = +asset[1]; process.stdout.write(Object.values(releases.find((r) => r.id === Math.floor(n / 100)).assets)[n % 100]); process.exit(0); }
const tag = /releases\\/tags\\/(\\S+)/.exec(line)?.[1];
const r = releases.find((x) => x.tag_name === tag && !x.draft);
if (!r) { console.error('gh: Not Found (HTTP 404)'); process.exit(1); }
if (line.includes('--jq .id')) say(String(r.id));
say(JSON.stringify({ assets: Object.keys(r.assets).map((name, i) => ({ name, id: r.id * 100 + i, state: 'uploaded', updated_at: '2026-12-18T00:00:00Z' })) }));
`, { mode: 0o755 });
  writeFileSync(join(bin, 'sleep'), '#!/bin/sh\n', { mode: 0o755 });
  const base = {
    ...process.env, PATH: bin + delimiter + dirname(process.execPath) + delimiter + process.env.PATH, WORK: work, VERSION: '', GITHUB_REF: ref, GITHUB_REPOSITORY: 'o/r',
    GITHUB_STEP_SUMMARY: join(root, 'summary'), GITHUB_OUTPUT: join(root, 'output'), DATA: 'true', ITEMS: 'false', QUESTS: 'false', ...env,
  };
  const cwd = fileURLToPath(new URL('../..', import.meta.url));
  const name = spawnSync('bash', ['-c', key(step('export.yml', 'Name the release to publish to'), 'run')], { cwd, encoding: 'utf8', env: base });
  const release = existsSync(join(root, 'output')) ? /^name=(.*)$/m.exec(readFileSync(join(root, 'output'), 'utf8'))![1] : '';
  const r = spawnSync('bash', ['-e', '-c', script(step('export.yml', stepName))], { cwd, encoding: 'utf8', env: { ...base, RELEASE: release } });
  const writes = readFileSync(join(root, 'writes'), 'utf8').split('\n').filter(Boolean);
  rmSync(root, { recursive: true });
  return { named: name.status, release, status: r.status, writes, out: name.stdout + r.stdout + r.stderr };
}
const FULL = 'Publish to the game-data release', STAGES = 'Publish stages to the game-data release';

test('a full export goes to the release of its branch', () => {
  assert.deepEqual(publish(FULL, MASTER, [PROD]).writes, ['upload game-data', 'edit game-data']);
  assert.deepEqual(publish(FULL, MASTER, [PROD], { VERSION: '2.9.4' }).writes, ['create game-data-2.9.4']);
  for (const ref of [DEV, OTHER, TAG, '']) {
    assert.deepEqual(publish(FULL, ref, [PROD]).writes, ['create dev-game-data'], ref);
    assert.deepEqual(publish(FULL, ref, [PROD], { VERSION: '2.9.3' }).writes, ['create dev-game-data-2.9.3'], ref);
  }
  assert.deepEqual(publish(FULL, DEV, [PROD, { ...PROD, id: 2, tag_name: 'dev-game-data' }]).writes, ['upload dev-game-data', 'edit dev-game-data']);
});

test('stages go to the release of their branch, which dev makes when needed', () => {
  const master = publish(STAGES, MASTER, [PROD]);
  assert.equal(master.status, 0, master.out);
  assert.deepEqual(master.writes, ['upload game-data', 'upload game-data']);
  const dev = publish(STAGES, DEV, [PROD]);
  assert.equal(dev.status, 0, dev.out);
  assert.deepEqual(dev.writes, ['create dev-game-data', 'upload dev-game-data', 'upload dev-game-data']);
  // Nothing to put them beside.
  for (const ref of [MASTER, DEV]) {
    const r = publish(STAGES, ref, []);
    assert.equal(r.status, 1);
    assert.deepEqual(r.writes, []);
  }
});

test('a leftover draft beside the published release stops the publish', () => {
  const r = publish(FULL, MASTER, [PROD, { ...PROD, id: 9, draft: true }]);
  assert.equal(r.named, 1);
  assert.match(r.out, /::error title=Leftover draft release::game-data also has a draft.*id 9/);
  for (const s of [FULL, STAGES]) {
    // Left by this run itself: caught before the upload too.
    const late = publish(s, MASTER, [PROD, { ...PROD, id: 9, draft: true }], {});
    assert.deepEqual(late.writes, [], s);
  }
  // Another release's draft, or one with nothing published to mix it up with, doesn't.
  assert.deepEqual(publish(FULL, MASTER, [PROD, { ...PROD, id: 9, tag_name: 'game-data-2.9.4', draft: true }]).writes, ['upload game-data', 'edit game-data']);
  const only = publish(FULL, MASTER, [{ ...PROD, id: 9, draft: true }]);
  assert.deepEqual(only.writes, ['create game-data']);
  assert.match(only.out, /::warning title=Leftover draft/);
});

