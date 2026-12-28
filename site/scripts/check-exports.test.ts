import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { MAX_TRIES, pickSaved, triesOf, type Job, type State } from './check-exports.ts';

const job = (version: string, conclusion: string | null = 'failure', status = 'completed'): Job => ({ name: `export-saved ${version} / export`, status, conclusion });
const never = () => assert.fail('the run history is only needed when something needs an export');

test('nothing to export when every release is whole, without reading the run history', () => {
  assert.deepEqual(pickSaved([['2.9.3', 'whole'], ['2.9.2', 'whole']], never), { version: '', warnings: [] });
});

test('one version at a time: broken releases first, then missing ones in order', () => {
  const states: [string, State][] = [['2.9.5', 'missing'], ['2.9.4', 'missing'], ['2.9.3', 'whole'], ['2.9.2', 'broken']];
  assert.equal(pickSaved(states, () => []).version, '2.9.2');
  assert.equal(pickSaved(states.slice(0, 3), () => []).version, '2.9.5');
});

test('a version that keeps failing is left alone with a warning, and the next one gets its turn', () => {
  const states: [string, State][] = [['2.9.5', 'missing'], ['2.9.2', 'broken']];
  const failed = Array.from({ length: MAX_TRIES }, () => job('2.9.2'));
  assert.equal(pickSaved(states, () => failed.slice(1)).version, '2.9.2');
  const held = pickSaved(states, () => failed);
  assert.equal(held.version, '2.9.5');
  assert.match(held.warnings.join(), /2\.9\.2 was exported 3 times.*fails every site build.*by hand/);
  // Runs that ended well but left no whole release count too.
  assert.equal(pickSaved([['2.9.2', 'broken']], () => failed.map((j) => ({ ...j, conclusion: 'success' }))).version, '');
});

test('a version being exported right now is not exported again', () => {
  assert.deepEqual(pickSaved([['2.9.4', 'missing']], () => [job('2.9.4', null, 'in_progress')]), { version: '', warnings: [] });
});

test('only jobs of that very version count', () => {
  const jobs = [job('2.9.1'), job('2.9.10'), job('2.9.1', 'skipped'), { ...job('x'), name: 'export-saved' }, { ...job('x'), name: 'export / export' }];
  assert.deepEqual(triesOf('2.9.1', jobs), { tries: 1, running: false });
  // The name site.yml gives the job is the one looked for here.
  const yml = readFileSync(new URL('../../.github/workflows/site.yml', import.meta.url), 'utf8');
  assert.match(yml, /^ {4}name: export-saved \$\{\{ needs\.check\.outputs\.saved \}\}$/m);
});

// ---------------------------------------------------------------- the script, against a stand-in for gh

const WHOLE = ['export.json.gz', 'icons-full.tar.gz', 'daily-tag.txt'];
const DAILY = 'daily-2026-12-18+897';

interface World {
  /** Assets per release; a release that isn't listed is whole, null is a 404. */
  releases?: Record<string, string[] | null>;
  latest?: string;
  jobs?: Job[];
  /** Calls whose arguments contain this fail: every one, or only the first `times`. */
  down?: string;
  times?: number;
}

function script(world: World, mode = 'if-new-daily') {
  const root = mkdtempSync(join(tmpdir(), 'check-exports-'));
  const bin = join(root, 'bin');
  mkdirSync(bin);
  writeFileSync(join(root, 'world.json'), JSON.stringify(world));
  writeFileSync(join(root, 'calls'), '');
  writeFileSync(join(bin, 'gh'), `#!${process.execPath}
const fs = require('fs');
const w = JSON.parse(fs.readFileSync(${JSON.stringify(join(root, 'world.json'))}, 'utf8'));
const calls = ${JSON.stringify(join(root, 'calls'))};
const args = process.argv.slice(2).join(' ');
fs.appendFileSync(calls, args + '\\n');
const say = (s) => { process.stdout.write(s); process.exit(0); };
if (w.down !== undefined && args.includes(w.down)) {
  const n = fs.readFileSync(calls, 'utf8').split('\\n').filter((l) => l.includes(w.down)).length;
  if (n <= (w.times ?? Infinity)) { console.error('gh: Bad Gateway (HTTP 502)'); process.exit(1); }
}
if (args.startsWith('release list')) say((w.latest ?? '${DAILY}') + '\\n');
if (args.includes('/releases/assets/')) say('${DAILY}\\n');
const tag = /releases\\/tags\\/(\\S+)/.exec(args)?.[1];
if (tag) {
  const names = w.releases?.[tag] === undefined ? ${JSON.stringify(WHOLE)} : w.releases[tag];
  if (!names) { console.error('gh: Not Found (HTTP 404)'); process.exit(1); }
  say(JSON.stringify({ assets: names.map((name, i) => ({ name, id: i + 1, state: 'uploaded', updated_at: '2026-12-18T00:00:00Z' })) }));
}
if (args.includes('site.yml/runs')) say('77\\n');
if (args.includes('/runs/77/jobs')) say((w.jobs ?? []).map((j) => JSON.stringify(j)).join('\\n') + '\\n');
console.error('unexpected: ' + args);
process.exit(1);
`, { mode: 0o755 });
  writeFileSync(join(bin, 'sleep'), '#!/bin/sh\n', { mode: 0o755 });
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('./check-exports.ts', import.meta.url)), mode, '--repo', 'o/r'], {
    encoding: 'utf8',
    env: { ...process.env, GITHUB_REF: 'refs/heads/master', PATH: bin + delimiter + process.env.PATH, GITHUB_OUTPUT: join(root, 'output'), GITHUB_STEP_SUMMARY: join(root, 'summary') },
  });
  assert.equal(r.status, 0, r.stderr);
  const out = Object.fromEntries(readFileSync(join(root, 'output'), 'utf8').trim().split('\n').map((l) => l.split('=')));
  const calls = readFileSync(join(root, 'calls'), 'utf8');
  rmSync(root, { recursive: true });
  return { ...out, log: r.stdout, calls } as { export: string; tag: string; saved: string; log: string; calls: string };
}
const some = (JSON.parse(readFileSync(new URL('../saved-versions.json', import.meta.url), 'utf8')) as string[]).at(-1)!;
const EMPTY = { [`game-data-${some}`]: [] };

test('script: everything published, nothing to do', () => {
  const r = script({});
  assert.deepEqual([r.export, r.tag, r.saved], ['false', DAILY, '']);
  assert.doesNotMatch(r.calls, /actions/);
  assert.doesNotMatch(r.log, /::warning/);
});

test('script: a new daily is exported, unless the mode says never; "always" exports an old one too', () => {
  const latest = 'daily-2026-12-19+901';
  assert.deepEqual([script({ latest }).export, script({ latest }).tag], ['true', latest]);
  assert.equal(script({ latest }, 'never').export, 'false');
  assert.equal(script({}, 'always').export, 'true');
});

test('script: a latest release that is missing or not whole is exported again', () => {
  assert.equal(script({ releases: { 'game-data': null } }).export, 'true');
  assert.equal(script({ releases: { 'game-data': ['export.json.gz', 'daily-tag.txt'] } }).export, 'true');
});

test('script: a missing, empty or half-uploaded saved version is exported', () => {
  for (const assets of [null, [], ['daily-tag.txt'], ['export.json.gz', 'daily-tag.txt'], ['icons-full.tar.gz']]) {
    assert.equal(script({ releases: { [`game-data-${some}`]: assets } }).saved, some, JSON.stringify(assets));
  }
});

test('script: a saved version that failed three times is not tried again', () => {
  const r = script({ releases: EMPTY, jobs: [job(some), job(some), job(some)] });
  assert.equal(r.saved, '');
  assert.match(r.log, /::warning .*by hand/);
});

test('script: a short outage changes nothing', () => {
  const r = script({ down: 'api', times: 3 });
  assert.deepEqual([r.export, r.saved], ['false', '']);
  assert.doesNotMatch(r.log, /::warning/);
});

test('script: GitHub being down exports nothing, with a warning, and the build still runs', () => {
  const r = script({ down: '' });
  assert.deepEqual([r.export, r.saved], ['false', '']);
  assert.equal(r.log.match(/::warning/g)?.length, 2);
  // Without the run history there is no telling how often it failed.
  assert.equal(script({ releases: EMPTY, down: 'actions' }).saved, '');
});
