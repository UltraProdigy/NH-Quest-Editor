// The workflows' choices by branch, read from the files themselves: expressions are evaluated and steps run against a stand-in for gh.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, matchesGlob } from 'node:path';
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

test('master and dev each deploy their own site on every run', () => {
  const when = (file: string, name: string, ref: string, event_name: string, run_attempt = 1, deploy?: boolean) =>
    !!evaluate(key(job(file, name), 'if'), at(ref, { github: { ref, event_name, run_attempt }, inputs: { deploy } }));
  for (const event of ['push', 'schedule', 'workflow_dispatch']) {
    for (const ref of [MASTER, DEV, OTHER, TAG]) {
      for (const attempt of [1, 2]) {
        for (const deploy of [undefined, false, true]) {
          const all = [ref, event, attempt, deploy] as const;
          assert.equal(when('site.yml', 'cloudflare', ...all), ref === MASTER, all.join());
          assert.equal(when('deploy-cloudflare.yml', 'deploy', ...all), ref === MASTER, all.join());
          assert.equal(when('site.yml', 'cloudflare-dev', ...all), ref === DEV, all.join());
          assert.equal(when('deploy-dev.yml', 'deploy', ...all), ref === DEV, all.join());
        }
      }
    }
  }
  assert.doesNotMatch(yml('site.yml'), /^      deploy:/m);
  assert.match(yml('site.yml'), /^concurrency:\n  group: site-\$\{\{ github\.ref == 'refs\/heads\/dev' && 'dev' \|\| github\.run_id \}\}\n  cancel-in-progress: \$\{\{ github\.ref == 'refs\/heads\/dev' \}\}$/m);
  assert.doesNotMatch(yml('dev-daily.yml'), /deploy=/);
});

test('each site has its own environment and queue, and only known files reach Cloudflare', () => {
  const of = (file: string) => [key(job(file, 'deploy'), 'environment'), key(job(file, 'deploy'), 'group'), key(job(file, 'deploy'), 'cancel-in-progress')];
  assert.deepEqual(of('deploy-cloudflare.yml'), ['cloudflare', 'cloudflare-deploy', 'false']);
  assert.deepEqual(of('deploy-dev.yml'), ['cloudflare-dev', 'cloudflare-deploy-dev', 'false']);
  const upload = key(job('upload-versions.yml', 'upload'), 'environment');
  assert.deepEqual([MASTER, DEV, OTHER].map((r) => evaluate(upload, at(r))), ['cloudflare', 'cloudflare-dev', 'cloudflare-dev']);

  const callers = (what: RegExp) => readdirSync(workflows).filter((f) => what.test(yml(f).replace(/^ *#.*$/gm, ''))).sort();
  assert.deepEqual(callers(/wrangler@/), ['deploy-cloudflare.yml', 'deploy-dev.yml']);
  assert.deepEqual(callers(/deploy-dev\.ts dist/), ['deploy-dev.yml']);
  assert.deepEqual(callers(/uses: \.\/\.github\/workflows\/deploy-dev\.yml/), ['site.yml']);
  const dev = yml('deploy-dev.yml');
  // Dev's one Wrangler command sends nothing, is pinned and has no token.
  assert.deepEqual(dev.match(/wrangler@.*/g), ['wrangler@4.176.0 deploy --env dev --dry-run --outdir "$RUNNER_TEMP/worker"']);
  assert.doesNotMatch(step('deploy-dev.yml', 'Bundle the Worker'), /secrets\./);
  assert.equal(dev.match(/\$\{\{ secrets\./g)?.length, 1);
  assert.equal(key(step('deploy-dev.yml', 'Pick the Worker'), 'run'), 'node scripts/deploy-target.ts dist');
  for (const text of [job('deploy-dev.yml', 'deploy'), job('site.yml', 'cloudflare-dev')]) assert.doesNotMatch(text, /^ +actions: read\b/m);
  assert.equal(key(step('deploy-cloudflare.yml', 'Deploy'), 'run'), 'npx --yes wrangler@4 deploy --env "$WORKER_ENV"');
  assert.doesNotMatch(yml('site.yml').slice(0, yml('site.yml').indexOf('schedule:')), /- ".*deploy-dev/);
});

test('an export on master is followed by a rebuild and a second deploy', () => {
  const run = (name: string, results: Record<string, string>) =>
    evaluate(key(job('site.yml', name), 'if'), { needs: Object.fromEntries(Object.entries(results).map(([k, result]) => [k, { result }])) });
  for (const name of ['rebuild', 'cloudflare-redeploy']) assert.match(key(job('site.yml', name), 'if'), /^always\(\) && /);
  assert.equal(run('rebuild', { export: 'success', 'export-saved': 'skipped', cloudflare: 'success' }), true);
  assert.equal(run('rebuild', { export: 'failure', 'export-saved': 'success', cloudflare: 'failure' }), true);
  assert.equal(run('rebuild', { export: 'skipped', 'export-saved': 'skipped', cloudflare: 'success' }), false);
  assert.equal(run('cloudflare-redeploy', { rebuild: 'success', cloudflare: 'failure' }), true);
  assert.equal(run('cloudflare-redeploy', { rebuild: 'skipped', cloudflare: 'success' }), false);
  // A red export that still published some stages is rebuilt too.
  const after = (result: string, published: string) => evaluate(key(job('site.yml', 'rebuild'), 'if'), {
    needs: { export: { result, outputs: { published } }, 'export-saved': { result: 'skipped', outputs: {} }, cloudflare: { result: 'success' } },
  });
  assert.equal(after('failure', 'true'), true);
  assert.equal(after('failure', 'false'), false);
  assert.equal(after('cancelled', ''), false);
  const published = key(job('export.yml', 'export'), 'published');
  const out = (full?: string, stages?: string) => evaluate(published, { steps: { 'publish-full': { outputs: { published: full } }, 'publish-stages': { outputs: { published: stages } } } });
  assert.equal(out(), 'false');
  assert.equal(out('true'), 'true');
  assert.equal(out(undefined, 'true'), 'true');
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

test('the books\' edit data is built on dev only, and not for saved versions', () => {
  for (const name of ['Build guide data', 'Build Thaumonomicon data', 'Build Lexica Botania data']) {
    const s = step('build-site.yml', name), edit = key(s, 'EDIT').replace(/^\$\{\{ | \}\}$/g, '');
    assert.deepEqual([evaluate(edit, { github: { ref: DEV } }), evaluate(edit, { github: { ref: MASTER } })], ['--edit', ''], name);
    assert.match(s, / \$EDIT --summary$/m, name);
  }
  assert.doesNotMatch(readFileSync(new URL('build-saved.sh', import.meta.url), 'utf8'), /--edit|EDIT/);
});

test('saved versions get a fixed time before anything of theirs is built, latest its own', () => {
  const saved = readFileSync(new URL('build-saved.sh', import.meta.url), 'utf8');
  const set = saved.search(/GENERATED_AT=\$\(git .* --format=%cI\)\n +export GENERATED_AT\n/);
  assert.ok(set > 0 && set < saved.indexOf('npm run data:'));
  assert.doesNotMatch(yml('build-site.yml'), /GENERATED_AT/);
});

// ---------------------------------------------------------------- the saved versions' cache key

const site = fileURLToPath(new URL('..', import.meta.url));

test('the saved versions\' cache key covers every file that builds them', () => {
  const restore = key(step('build-site.yml', 'Restore saved versions'), 'key');
  assert.match(restore, /^saved-\$\{\{ steps\.saved\.outputs\.key \}\}-/);
  const patterns = [...restore.matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const matches = (file: string, p: string) => matchesGlob('site/' + file, p.replace(/^!/, ''));
  const covered = (file: string) => patterns.some((p) => !p.startsWith('!') && matches(file, p)) && !patterns.some((p) => p.startsWith('!') && matches(file, p));
  for (const p of patterns.filter((p) => !p.startsWith('!') && !p.includes('*'))) assert.ok(existsSync(join(site, '..', p)), p);

  const sh = readFileSync(join(site, 'scripts/build-saved.sh'), 'utf8');
  const npm = JSON.parse(readFileSync(join(site, 'package.json'), 'utf8')).scripts as Record<string, string>;
  const commands = sh + [...sh.matchAll(/npm run ([\w:-]+)/g)].map((m) => '\n' + npm[m[1]]).join('');
  const todo = ['scripts/build-saved.sh', 'package.json', 'package-lock.json', ...[...commands.matchAll(/\bnode (scripts\/[\w-]+\.ts)/g)].map((m) => m[1])];
  assert.equal(todo.length, 7);
  const seen = new Set<string>();
  for (let f = todo.pop(); f; f = todo.pop()) {
    if (seen.has(f)) continue;
    seen.add(f);
    assert.ok(covered(f), `${f} isn't in the key`);
    if (!f.endsWith('.ts')) continue;
    // Types are erased, so only what is imported for its value can change a file.
    for (const m of readFileSync(join(site, f), 'utf8').matchAll(/^(?:import|export)\s(?!type\b)[^;]*?from '(\.[^']+)'/gm)) todo.push(join(dirname(f), m[1]));
  }
  assert.ok(seen.has('scripts/build-time.ts') && seen.has('src/lib/questbook.ts'));
  // The books and the structures are built apart: their scripts must not rebuild every saved version.
  const books = ['build-guide.ts', 'build-thaum.ts', 'thaum-match.ts', 'thaum-quests.ts', 'build-lexica.ts', 'build-tinker.ts', 'build-opencomputers.ts', 'build-hee.ts', 'build-witchery.ts', 'build-binnie.ts', 'build-draconic.ts', 'lexica-match.ts', 'lexica-quests.ts', 'book-data.ts', 'book-match.ts', 'book-quests.ts', 'build-structures.ts', 'build-lang.ts'];
  for (const f of books) assert.ok(!covered(`scripts/${f}`) && existsSync(join(site, 'scripts', f)), f);
  assert.match(step('build-site.yml', 'Build saved versions'), /^ +run: bash scripts\/build-saved\.sh$/m);
});

test('both deploys check out every file the Worker and their scripts import', () => {
  for (const file of ['deploy-cloudflare.yml', 'deploy-dev.yml']) {
    const list = /sparse-checkout: \|\n((?: {12}\S.*\n)+)/.exec(yml(file))![1].trim().split(/\s+/).map((p) => p.replace(/^site\//, ''));
    const covered = (f: string) => list.some((p) => (p.endsWith('/') ? f.startsWith(p) : f === p));
    const todo = ['worker/index.ts', ...list.filter((p) => p.startsWith('scripts/') && p.endsWith('.ts'))];
    const seen = new Set<string>();
    for (let f = todo.pop(); f; f = todo.pop()) {
      if (seen.has(f)) continue;
      seen.add(f);
      assert.ok(covered(f), `${file}: ${f} isn't checked out`);
      for (const m of readFileSync(join(site, f), 'utf8').matchAll(/^(?:import|export)\s[^;]*?from '(\.[^']+)'/gm)) todo.push(join(dirname(f), m[1]));
    }
    assert.ok(seen.has('src/routes.ts'), file);
  }
});

/** Runs "Find saved versions" for 2.9.3 against the given tags and release. */
function findSaved(tags: string, assets: { name: string; id: number }[]) {
  const root = mkdtempSync(join(tmpdir(), 'saved-'));
  const bin = join(root, 'bin');
  mkdirSync(bin);
  writeFileSync(join(root, 'tags'), tags);
  writeFileSync(join(root, 'release'), JSON.stringify({ assets: assets.map((a) => ({ ...a, state: 'uploaded', updated_at: '2026-12-11T00:00:00Z' })) }));
  writeFileSync(join(bin, 'git'), `#!/bin/sh\n[ "$1" = ls-remote ] && cat '${root}/tags'\n`, { mode: 0o755 });
  writeFileSync(join(bin, 'gh'), `#!/bin/sh\ncat '${root}/release'\n`, { mode: 0o755 });
  writeFileSync(join(bin, 'jq'), '#!/bin/sh\necho 2.9.3\n', { mode: 0o755 });
  writeFileSync(join(bin, 'sha256sum'), `#!${process.execPath}\nconsole.log(require('crypto').createHash('sha256').update(require('fs').readFileSync(0)).digest('hex') + '  -');\n`, { mode: 0o755 });
  const r = spawnSync('bash', ['-e', '-c', script(step('build-site.yml', 'Find saved versions'))], {
    cwd: site, encoding: 'utf8',
    env: {
      ...process.env, PATH: bin + delimiter + dirname(process.execPath) + delimiter + process.env.PATH, RUNNER_TEMP: root, GITHUB_REF: MASTER,
      GITHUB_REPOSITORY: 'o/r', GITHUB_OUTPUT: join(root, 'output'), GITHUB_STEP_SUMMARY: join(root, 'summary'),
    },
  });
  const out = existsSync(join(root, 'output')) ? readFileSync(join(root, 'output'), 'utf8') : '';
  rmSync(root, { recursive: true });
  const value = (name: string) => new RegExp(`^${name}=(.*)$`, 'm').exec(out)?.[1];
  return { status: r.status, log: r.stdout + r.stderr, key: value('key'), inputs: value('inputs'), versions: value('versions') };
}

test('the key follows the tag\'s commit and every release asset used, and nothing else', () => {
  const A = 'a'.repeat(40), B = 'b'.repeat(40), C = 'c'.repeat(40);
  const tags = `${C}\trefs/tags/2.9.2\n${A}\trefs/tags/2.9.3\n${C}\trefs/tags/2.9.3-beta\n`;
  const release = [{ name: 'export.json.gz', id: 1 }, { name: 'icons-full.tar.gz', id: 2 }, { name: 'gui-textures.tar.gz', id: 3 }, { name: 'stages.json', id: 4 }];
  const swap = (name: string) => release.map((a) => (a.name === name ? { ...a, id: 9 } : a));
  const base = findSaved(tags, release);
  assert.equal(base.status, 0, base.log);
  assert.equal(base.versions, '2.9.3');
  assert.match(base.key!, /^[0-9a-f]{16}$/);
  assert.match(base.inputs!, new RegExp(`^2\\.9\\.3=${A}=[0-9a-f]{16}$`));
  for (const same of [findSaved(tags, release), findSaved(tags.replaceAll(C, B), [...release].reverse()), findSaved(tags, swap('stages.json'))]) assert.equal(same.key, base.key);
  // An annotated tag counts by the commit it points to.
  assert.equal(findSaved(`${B}\trefs/tags/2.9.3\n${A}\trefs/tags/2.9.3^{}\n`, release).key, base.key);
  const other = [findSaved(tags.replace(A, B), release), ...['export.json.gz', 'icons-full.tar.gz', 'gui-textures.tar.gz'].map((n) => findSaved(tags, swap(n)))];
  assert.equal(new Set([base, ...other].map((r) => r.key)).size, 5);
  const gone = findSaved(`${C}\trefs/tags/2.9.2\n`, release);
  assert.equal(gone.status, 1);
  assert.match(gone.log, /no tag 2\.9\.3/);
});

test('saved versions are cached only when built from what the key says', () => {
  const root = mkdtempSync(join(tmpdir(), 'saved-'));
  try {
    const bin = join(root, 'bin'), cwd = join(root, 'site');
    for (const d of [bin, cwd]) mkdirSync(d);
    writeFileSync(join(bin, 'git'), '#!/bin/sh\ncase "$*" in *rev-parse*) echo abc;; *log*) echo 2026-12-11T00:00:00Z;; esac\n', { mode: 0o755 });
    writeFileSync(join(bin, 'node'), '#!/bin/sh\nprintf "inputs=k1\\nstages=\\n"\n', { mode: 0o755 });
    writeFileSync(join(bin, 'npm'), '#!/bin/sh\necho "$2 $GENERATED_AT"\ncase "$2" in data:quests) touch "$(dirname "$5")/quests-raw.json";; esac\n', { mode: 0o755 });
    const build = (INPUTS: string) => {
      const output = join(root, 'output');
      writeFileSync(output, '');
      const r = spawnSync('bash', [join(site, 'scripts/build-saved.sh')], {
        cwd, encoding: 'utf8', env: { ...process.env, PATH: bin + delimiter + process.env.PATH, VERSIONS: '2.9.3 2.9.2', INPUTS, GITHUB_OUTPUT: output },
      });
      assert.equal(r.status, 0, r.stderr);
      return { out: r.stdout, current: readFileSync(output, 'utf8') };
    };
    const good = build('2.9.3=abc=k1 2.9.2=abc=k1');
    assert.equal(good.current, 'current=true\n');
    assert.equal(good.out.match(/^data:(quests|items|recipes) 2026-12-11T00:00:00Z$/gm)?.length, 6);
    for (const was of ['2.9.3=old=k1 2.9.2=abc=k1', '2.9.3=abc=k1 2.9.2=abc=k0']) {
      const r = build(was);
      assert.equal(r.current, '');
      assert.match(r.out, /::warning title=Saved versions not cached::/);
    }
  } finally {
    rmSync(root, { recursive: true });
  }
  assert.match(key(step('build-site.yml', 'Save saved versions'), 'if'), /steps\.saved-build\.outputs\.current == 'true'/);
});

// ---------------------------------------------------------------- publishing, with a stand-in for gh

interface Release { id: number; tag_name: string; draft: boolean; assets: Record<string, string> }
const PROD: Release = { id: 1, tag_name: 'game-data', draft: false, assets: { 'export.json.gz': 'e', 'icons-full.tar.gz': 'i', 'daily-tag.txt': 'daily-2026-12-18+897\n' } };

/** Runs a publish step of export.yml on a branch; returns the releases it wrote to. */
function publish(stepName: string, ref: string, releases: Release[], env: Record<string, string> = {}, setup?: (work: string) => void) {
  const root = mkdtempSync(join(tmpdir(), 'publish-'));
  const bin = join(root, 'bin'), work = join(root, 'work');
  for (const d of [bin, join(work, 'out'), join(work, 'oracle/records'), join(work, 'oracle/icons'), join(work, 'oracle/nei-layouts')]) mkdirSync(d, { recursive: true });
  writeFileSync(join(work, 'out/daily-tag.txt'), 'daily-2026-12-19+901\n');
  writeFileSync(join(work, 'out/stages.json'), JSON.stringify({ stages: ['data'], build: 'daily-2026-12-19+901' }));
  writeFileSync(join(work, 'oracle/records/a.json'), '{}');
  for (const f of ['gui-textures.tar.gz', 'icons-full.tar.gz']) writeFileSync(join(work, f), 'x');
  writeFileSync(join(root, 'releases.json'), JSON.stringify(releases));
  writeFileSync(join(root, 'writes'), '');
  setup?.(work);
  writeFileSync(join(bin, 'gh'), `#!${process.execPath}
const fs = require('fs');
const releases = JSON.parse(fs.readFileSync(${JSON.stringify(join(root, 'releases.json'))}, 'utf8'));
const args = process.argv.slice(2);
const line = args.join(' ');
const say = (s) => { process.stdout.write(s + '\\n'); process.exit(0); };
if (args[0] === 'release' && process.env.FAIL_UPLOAD && args[1] === 'upload' && args.some((a) => a.includes(process.env.FAIL_UPLOAD))) { console.error('gh: upload failed'); process.exit(1); }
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
  const read = (f: string) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
  const output = read(join(root, 'output')), failures = read(join(work, 'out/publish-failures.txt'));
  const tablet = read(join(work, 'stage-assets/books.draconic.stages.json'));
  rmSync(root, { recursive: true });
  return { named: name.status, release, status: r.status, writes, output, failures, tablet: tablet && JSON.parse(tablet), out: name.stdout + r.stdout + r.stderr };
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

test('a full export also publishes its guide, and a failed guide upload leaves the rest published', () => {
  const books = (work: string) => writeFileSync(join(work, 'books.guide.tar.gz'), 'b');
  const ok = publish(FULL, MASTER, [PROD], {}, books);
  assert.equal(ok.status, 0, ok.out);
  assert.deepEqual(ok.writes, ['upload game-data', 'edit game-data', 'upload game-data', 'upload game-data']);
  assert.match(ok.output, /^published=true$/m);
  const failed = publish(FULL, MASTER, [PROD], { FAIL_UPLOAD: 'books.guide' }, books);
  assert.equal(failed.status, 0, failed.out);
  assert.deepEqual(failed.writes, ['upload game-data', 'edit game-data']);
  assert.match(failed.output, /^published=true$/m);
  assert.equal(failed.failures, 'books: could not upload to game-data\n');
  assert.match(failed.out, /::error title=Books publish failed::/);
  // Without a packed guide (books not done) nothing more goes up.
  assert.deepEqual(publish(FULL, MASTER, [PROD]).writes, ['upload game-data', 'edit game-data']);
});

test('a stage that can\'t be published is skipped and the others still go', () => {
  const books = (work: string) => writeFileSync(join(work, 'books.guide.tar.gz'), 'b');
  // Items wrote no icons: data goes alone.
  const noIcons = publish(STAGES, MASTER, [PROD], { ITEMS: 'true' });
  assert.equal(noIcons.status, 0, noIcons.out);
  assert.deepEqual(noIcons.writes, ['upload game-data', 'upload game-data']);
  assert.equal(noIcons.failures, 'items: the items stage wrote no icons.\n');
  assert.match(noIcons.out, /::error title=Stage items not published::/);
  assert.match(noIcons.output, /^published=true$/m);
  // Data's upload fails: books still goes.
  const upload = publish(STAGES, MASTER, [PROD], { BOOKS: 'true', FAIL_UPLOAD: 'data.export' }, books);
  assert.equal(upload.status, 0, upload.out);
  assert.deepEqual(upload.writes, ['upload game-data', 'upload game-data']);
  assert.equal(upload.failures, 'data: could not upload to game-data.\n');
  assert.match(upload.output, /^published=true$/m);
  // Every upload fails: the step fails and nothing counts as published.
  const none = publish(STAGES, MASTER, [PROD], { BOOKS: 'true', FAIL_UPLOAD: '.' }, books);
  assert.equal(none.status, 1);
  assert.deepEqual(none.writes, []);
  assert.doesNotMatch(none.output, /published=/);
  // Books asked for without a guide, and nothing else done.
  const empty = publish(STAGES, MASTER, [PROD], { DATA: 'false', BOOKS: 'true' });
  assert.equal(empty.status, 1);
  assert.equal(empty.failures, 'books: the books stage wrote no guide.\n');
  assert.match(empty.out, /::error title=Nothing to publish::/);
});

test('the guide and the Thaumonomicon are published apart', () => {
  const pack = (...names: string[]) => (work: string) => { for (const n of names) writeFileSync(join(work, `books.${n}.tar.gz`), n); };
  const two = ['upload game-data', 'upload game-data'];
  const full = publish(FULL, MASTER, [PROD], {}, pack('guide', 'thaum'));
  assert.equal(full.status, 0, full.out);
  assert.deepEqual(full.writes, ['upload game-data', 'edit game-data', ...two, ...two]);
  assert.deepEqual(publish(FULL, MASTER, [PROD], {}, pack('thaum')).writes, ['upload game-data', 'edit game-data', ...two]);
  const noGuide = publish(FULL, MASTER, [PROD], { FAIL_UPLOAD: 'books.guide' }, pack('guide', 'thaum'));
  assert.deepEqual([noGuide.writes.length, noGuide.failures], [4, 'books: could not upload to game-data\n']);

  const books = (env: Record<string, string>, ...names: string[]) => publish(STAGES, MASTER, [PROD], { DATA: 'false', ...env }, pack(...names));
  assert.deepEqual(books({ BOOKS: 'true', THAUM: 'true' }, 'guide', 'thaum').writes, [...two, ...two]);
  assert.deepEqual(books({ BOOKS: 'false', THAUM: 'true' }, 'thaum').writes, two);
  assert.deepEqual(books({ BOOKS: 'true', THAUM: 'false' }, 'guide').writes, two);
  const failed = books({ BOOKS: 'true', THAUM: 'true', FAIL_UPLOAD: 'books.thaum' }, 'guide', 'thaum');
  assert.deepEqual([failed.status, failed.writes, failed.failures], [0, two, 'books.thaum: could not upload to game-data.\n']);
  const missing = books({ BOOKS: 'true', THAUM: 'true' }, 'guide');
  assert.deepEqual([missing.writes, missing.failures], [two, 'books.thaum: the books stage wrote no Thaumonomicon.\n']);
});

test('the Lexica Botania is published apart from the other two books', () => {
  const pack = (...names: string[]) => (work: string) => { for (const n of names) writeFileSync(join(work, `books.${n}.tar.gz`), n); };
  const two = ['upload game-data', 'upload game-data'];
  const full = publish(FULL, MASTER, [PROD], {}, pack('guide', 'thaum', 'lexica'));
  assert.deepEqual([full.status, full.writes], [0, ['upload game-data', 'edit game-data', ...two, ...two, ...two]], full.out);
  assert.deepEqual(publish(FULL, MASTER, [PROD], {}, pack('lexica')).writes, ['upload game-data', 'edit game-data', ...two]);
  const books = (env: Record<string, string>, ...names: string[]) => publish(STAGES, MASTER, [PROD], { DATA: 'false', BOOKS: 'false', ...env }, pack(...names));
  assert.deepEqual(books({ LEXICA: 'true' }, 'lexica').writes, two);
  assert.deepEqual(books({ TINKER: 'true' }, 'tinker').writes, two);
  assert.equal(books({ TINKER: 'true' }).failures, 'books.tinker: the books stage wrote no Tinkers\' manuals.\n');
  assert.deepEqual(books({ OPENCOMPUTERS: 'true' }, 'opencomputers').writes, two);
  assert.deepEqual(books({ HEE: 'true' }, 'hee').writes, two);
  assert.deepEqual(books({ WITCHERY: 'true' }, 'witchery').writes, two);
  assert.deepEqual(books({ BINNIE: 'true' }, 'binnie').writes, two);
  assert.deepEqual(books({ BOOKS: 'true', THAUM: 'true', LEXICA: 'true' }, 'guide', 'thaum', 'lexica').writes, [...two, ...two, ...two]);
  assert.deepEqual(books({ BOOKS: 'true', THAUM: 'true', LEXICA: 'false' }, 'guide', 'thaum').writes, [...two, ...two]);
  const failed = books({ THAUM: 'true', LEXICA: 'true', FAIL_UPLOAD: 'books.lexica' }, 'thaum', 'lexica');
  assert.deepEqual([failed.status, failed.writes, failed.failures], [0, two, 'books.lexica: could not upload to game-data.\n']);
  const missing = books({ THAUM: 'true', LEXICA: 'true' }, 'thaum');
  assert.deepEqual([missing.writes, missing.failures], [two, 'books.lexica: the books stage wrote no Lexica Botania.\n']);
});

test('the Draconic Evolution tablet is published apart, its marker listing the books stage', () => {
  const pack = (work: string) => writeFileSync(join(work, 'books.draconic.tar.gz'), 'd');
  const two = ['upload game-data', 'upload game-data'];
  const full = publish(FULL, MASTER, [PROD], {}, pack);
  assert.deepEqual([full.status, full.writes], [0, ['upload game-data', 'edit game-data', ...two]], full.out);
  assert.deepEqual([full.tablet.stages, full.tablet.build, Object.keys(full.tablet.files)], [['books', 'data'], 'daily-2026-12-19+901', ['books.draconic.tar.gz']]);
  const alone = publish(STAGES, MASTER, [PROD], { DATA: 'false', DRACONIC: 'true' }, pack);
  assert.deepEqual([alone.status, alone.writes, alone.tablet.stages], [0, two, ['books', 'data']], alone.out);
  const missing = publish(STAGES, MASTER, [PROD], { DRACONIC: 'true' });
  assert.deepEqual([missing.writes, missing.failures], [two, 'books.draconic: the books stage wrote no Draconic Evolution tablet.\n']);
});

test('the Draconic Evolution tablet is read from its jar, with the pictures of Random-Bits alone', () => {
  const root = mkdtempSync(join(tmpdir(), 'tablet-'));
  try {
    const bin = join(root, 'bin'), work = join(root, 'work'), jar = join(root, 'jar'), mods = join(work, 'client/.minecraft/mods');
    const a = join(jar, 'assets/draconicevolution');
    for (const d of [bin, mods, join(a, 'manual'), join(a, 'lang'), join(a, 'textures/gui/images')]) mkdirSync(d, { recursive: true });
    const PNG = Buffer.from('89504e470d0a1a0a0000', 'hex');
    const pics = 'https://raw.githubusercontent.com/brandon3055/Random-Bits/master/DE%20Tablet%20Images/';
    writeFileSync(join(a, 'manual/manual-en_US.json'), JSON.stringify([{ name: 'info.X', images: [`${pics}a.png`], content: [`${pics}a.png[>]${pics}bad.png`, 'https://example.com/c.png'] }]));
    writeFileSync(join(a, 'manual/manual-ru_RU.json'), '[{"name": "info.X", "images": [], "content": ["x",],},]');
    writeFileSync(join(a, 'lang/en_US.lang'), 'a=b');
    for (const f of ['manualTop', 'manualBottom', 'Widgets', 'images/debanner']) writeFileSync(join(a, `textures/gui/${f}.png`), PNG);
    const zipped = spawnSync('zip', ['-qr', join(mods, 'Draconic-Evolution-1.0.jar'), 'assets'], { cwd: jar });
    assert.equal(zipped.status, 0, zipped.stderr?.toString());
    writeFileSync(join(mods, 'other.jar'), 'not a zip');
    // curl writes a png for a.png and fails for anything else; it logs what it was asked for.
    writeFileSync(join(bin, 'curl'), `#!/bin/sh
for x in "$@"; do last=$prev; prev=$x; done
echo "$prev" >> ${JSON.stringify(join(root, 'asked'))}
case "$prev" in *a.png) printf '\\211PNG\\r\\n\\032\\n' > "$last";; *) exit 22;; esac
`, { mode: 0o755 });
    const run = () => spawnSync('bash', ['-eo', 'pipefail', '-c', script(step('export.yml', 'Read the Draconic Evolution tablet'))], {
      encoding: 'utf8', env: { ...process.env, PATH: bin + delimiter + process.env.PATH, WORK: work, GITHUB_OUTPUT: join(root, 'output'), GITHUB_STEP_SUMMARY: join(root, 'summary') },
    });
    const r = run();
    assert.equal(r.status, 0, r.stderr + r.stdout);
    assert.match(readFileSync(join(root, 'output'), 'utf8'), /^done=true$/m);
    const list = spawnSync('tar', ['-tzf', join(work, 'books.draconic.tar.gz')], { encoding: 'utf8' }).stdout.split('\n').filter((l) => l && !l.endsWith('/')).sort();
    assert.deepEqual(list, [
      'books/draconic/draconic.json', 'books/draconic/gui/Widgets.png', 'books/draconic/gui/debanner.png', 'books/draconic/gui/manualBottom.png', 'books/draconic/gui/manualTop.png',
      'books/draconic/lang/en_US.lang', 'books/draconic/manual/manual-en_US.json', 'books/draconic/manual/manual-ru_RU.json', 'books/draconic/pictures/a.png',
    ]);
    assert.deepEqual(readFileSync(join(root, 'asked'), 'utf8').trim().split('\n'), [`${pics}a.png`, `${pics}bad.png`]);
    assert.deepEqual(JSON.parse(readFileSync(join(work, 'draconic/books/draconic/draconic.json'), 'utf8')).missingPictures, [`${pics}bad.png`]);
    assert.match(r.stdout, /::warning title=Draconic Evolution picture left out::.*bad\.png/);
    // Without the jar: an error and a failure to report, no pack, and the step itself goes on.
    rmSync(join(mods, 'Draconic-Evolution-1.0.jar'));
    rmSync(join(work, 'books.draconic.tar.gz'));
    writeFileSync(join(root, 'output'), '');
    const none = run();
    assert.equal(none.status, 0, none.stderr);
    assert.match(none.stdout, /::error title=Export of a book failed \(books: draconic\)::no jar/);
    assert.match(readFileSync(join(work, 'out/publish-failures.txt'), 'utf8'), /^books\.draconic: no jar/);
    assert.deepEqual([readFileSync(join(root, 'output'), 'utf8'), existsSync(join(work, 'books.draconic.tar.gz'))], ['', false]);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test('the structures are published apart, and a failed upload leaves the rest published', () => {
  const pack = (work: string) => writeFileSync(join(work, 'structures.tar.gz'), 's');
  const two = ['upload game-data', 'upload game-data'];
  const full = publish(FULL, MASTER, [PROD], {}, pack);
  assert.deepEqual([full.status, full.writes], [0, ['upload game-data', 'edit game-data', ...two]], full.out);
  const fullFailed = publish(FULL, MASTER, [PROD], { FAIL_UPLOAD: 'structures' }, pack);
  assert.deepEqual([fullFailed.status, fullFailed.writes, fullFailed.failures], [0, ['upload game-data', 'edit game-data'], 'structures: could not upload to game-data\n']);
  assert.match(fullFailed.out, /::error title=Structures publish failed::/);
  const alone = publish(STAGES, MASTER, [PROD], { DATA: 'false', STRUCTURES: 'true' }, pack);
  assert.deepEqual([alone.status, alone.writes], [0, two], alone.out);
  const failed = publish(STAGES, MASTER, [PROD], { STRUCTURES: 'true', FAIL_UPLOAD: 'structures' }, pack);
  assert.deepEqual([failed.status, failed.writes, failed.failures], [0, two, 'structures: could not upload to game-data.\n']);
  const missing = publish(STAGES, MASTER, [PROD], { STRUCTURES: 'true' });
  assert.deepEqual([missing.writes, missing.failures], [two, 'structures: the structures stage wrote nothing.\n']);
});

test('only the checked files of the Thaumonomicon and the Lexica Botania are packed, and only when they are done', () => {
  const root = mkdtempSync(join(tmpdir(), 'pack-'));
  try {
    const files = ['books/guide/guide.json', 'books/guide/assets/a.png', 'books/thaum/thaum.json', 'books/thaum/NOTICE.txt', 'books/thaum/assets/b.png', 'books/lexica/lexica.json', 'books/lexica/assets/c.png', 'books/lexica/NOTICE.txt', 'books/lexica/pictures/botania/d.png', 'books/tinker/tinker.json', 'books/tinker/icons/e.png'];
    for (const f of files) {
      mkdirSync(join(root, 'oracle', dirname(f)), { recursive: true });
      writeFileSync(join(root, 'oracle', f), 'x');
    }
    const packed = (GUIDE_DONE: string, THAUM_DONE: string, LEXICA_DONE: string) => {
      for (const n of ['guide', 'thaum', 'lexica']) rmSync(join(root, `books.${n}.tar.gz`), { force: true });
      const r = spawnSync('bash', ['-e', '-c', script(step('export.yml', 'Package results'))], { encoding: 'utf8', env: { ...process.env, WORK: root, ICONS: 'false', GUIDE_DONE, THAUM_DONE, LEXICA_DONE } });
      assert.equal(r.status, 0, r.stderr);
      return ['guide', 'thaum', 'lexica'].map((n) => {
        const list = spawnSync('tar', ['-tzf', join(root, `books.${n}.tar.gz`)], { encoding: 'utf8' });
        return list.status === 0 ? list.stdout.split('\n').filter((l) => l && !l.endsWith('/')).sort() : null;
      });
    };
    const g = ['books/guide/assets/a.png', 'books/guide/guide.json'], t = ['books/thaum/NOTICE.txt', 'books/thaum/thaum.json'], l = ['books/lexica/NOTICE.txt', 'books/lexica/lexica.json', 'books/lexica/pictures/botania/d.png'];
    assert.deepEqual(packed('true', 'true', 'true'), [g, t, l]);
    assert.deepEqual(packed('true', 'false', 'true'), [g, null, l]);
    assert.deepEqual(packed('false', 'true', 'false'), [null, t, null]);
    const tinker = (TINKER_DONE: string) => {
      rmSync(join(root, 'books.tinker.tar.gz'), { force: true });
      const r = spawnSync('bash', ['-e', '-c', script(step('export.yml', 'Package results'))], { encoding: 'utf8', env: { ...process.env, WORK: root, ICONS: 'false', TINKER_DONE } });
      assert.equal(r.status, 0, r.stderr);
      const list = spawnSync('tar', ['-tzf', join(root, 'books.tinker.tar.gz')], { encoding: 'utf8' });
      return list.status === 0 ? list.stdout.split('\n').filter((l) => l && !l.endsWith('/')).sort() : null;
    };
    assert.deepEqual([tinker('true'), tinker('false')], [['books/tinker/icons/e.png', 'books/tinker/tinker.json'], null]);
    for (const f of ['NOTICE.txt', 'pictures']) rmSync(join(root, 'oracle/books/lexica', f), { recursive: true });
    rmSync(join(root, 'oracle/books/thaum/NOTICE.txt'));
    assert.deepEqual(packed('false', 'true', 'true'), [null, ['books/thaum/thaum.json'], ['books/lexica/lexica.json']]);
  } finally {
    rmSync(root, { recursive: true });
  }
});

/** Runs "Check which stages finished" against a stages.json (or none); returns its outputs. */
function outcome(run: string, manifest: object | null, complete = 'true'): Record<string, string> {
  const root = mkdtempSync(join(tmpdir(), 'outcome-'));
  try {
    mkdirSync(join(root, 'out'));
    if (manifest) writeFileSync(join(root, 'out/stages.json'), JSON.stringify(manifest));
    const r = spawnSync('bash', ['-e', '-c', script(step('export.yml', 'Check which stages finished'))], {
      encoding: 'utf8',
      env: { ...process.env, WORK: root, RUN: run, COMPLETE: complete, EXIT_CODE: '134', GITHUB_OUTPUT: join(root, 'output'), GITHUB_STEP_SUMMARY: join(root, 'summary') },
    });
    assert.equal(r.status, 0, r.stderr);
    const output = readFileSync(join(root, 'output'), 'utf8');
    const values: Record<string, string> = Object.fromEntries(output.split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
    return { ...values, log: r.stdout, summary: readFileSync(join(root, 'summary'), 'utf8') };
  } finally {
    rmSync(root, { recursive: true });
  }
}

test('the outcome step reads which stages finished from stages.json', () => {
  const all = 'data,items,quests,books';
  const done = outcome(all, { stages: ['data', 'items', 'quests', 'books'], failed: { 'items/item-icons': '2 failures, first: x' } });
  assert.deepEqual([done.full, done.any, done.done, done.failures, done.parts], ['true', 'true', all, '0', '1']);
  assert.deepEqual([done.data, done.items, done.quests, done.books], ['true', 'true', 'true', 'true']);
  assert.match(done.log, /::warning title=Export part failed \(items: item-icons\)::2 failures, first: x/);
  assert.match(done.summary, /\| items\/item-icons \| part failed, stage still published \|/);

  // Books failing still leaves a full publish of the other three.
  const books = outcome(all, { stages: ['data', 'items', 'quests'], failed: { books: 'no guide pack' } });
  assert.deepEqual([books.full, books.books, books.failures, books.done], ['true', 'false', '1', 'data,items,quests']);
  assert.match(books.log, /::error title=Export stage books failed::no guide pack/);

  // One book failing is a failure of the run, but the other one and the stage are done.
  const one = outcome('books', { stages: ['books'], outputs: { books: ['books/thaum/'] }, failed: { 'books/guide': 'no guide pack' } }, 'false');
  assert.deepEqual([one.books, one.guide, one.thaum, one.failures, one.parts, one.any], ['true', 'false', 'true', '1', '0', 'true']);
  assert.match(one.log, /::error title=Export of a book failed \(books: guide\)::no guide pack/);
  assert.match(one.summary, /\| books\/guide \| \*\*failed\*\*, not published \| no guide pack \|/);
  const both = outcome('books', { stages: ['books'], outputs: { books: ['books/guide/', 'books/thaum/'] } }, 'false');
  assert.deepEqual([both.guide, both.thaum, both.failures], ['true', 'true', '0']);
  assert.deepEqual([books.guide, books.thaum, books.lexica], ['false', 'false', 'false']);
  const lexica = outcome('books', { stages: ['books'], outputs: { books: ['books/guide/', 'books/thaum/'] }, failed: { 'books/lexica': 'a page', 'books/lexica-pages': '2 failures' } }, 'false');
  assert.deepEqual([lexica.guide, lexica.thaum, lexica.lexica, lexica.failures, lexica.parts], ['true', 'true', 'false', '1', '1']);
  assert.match(lexica.log, /::error title=Export of a book failed \(books: lexica\)::a page/);
  assert.equal(outcome('books', { stages: ['books'], outputs: { books: ['books/lexica/'] } }, 'false').lexica, 'true');
  assert.equal(outcome('books', { stages: ['books'], outputs: { books: ['books/tinker/'] } }, 'false').tinker, 'true');
  assert.equal(outcome('books', { stages: ['books'], outputs: { books: ['books/opencomputers/'] } }, 'false').opencomputers, 'true');
  assert.equal(outcome('books', { stages: ['books'], outputs: { books: ['books/hee/'] } }, 'false').hee, 'true');
  assert.equal(outcome('books', { stages: ['books'], outputs: { books: ['books/witchery/'] } }, 'false').witchery, 'true');
  assert.equal(outcome('books', { stages: ['books'], outputs: { books: ['books/binnie/'] } }, 'false').binnie, 'true');

  // The game stopped during items: data alone, as a partial publish.
  const stopped = outcome(all, { stages: ['data'] });
  assert.deepEqual([stopped.full, stopped.any, stopped.done, stopped.failures], ['false', 'true', 'data', '3']);
  assert.match(stopped.log, /the game stopped before the items stage finished \(exit code 134\)/);
  assert.match(stopped.summary, /Not a full publish: data go out as partial stages\./);

  const nothing = outcome(all, null);
  assert.deepEqual([nothing.any, nothing.full, nothing.failures, nothing.done], ['false', 'false', '4', '']);
  assert.match(nothing.log, /without writing stages\.json/);

  // A partial run is never full, even with all three done.
  assert.equal(outcome('data,items,quests', { stages: ['data', 'items', 'quests'] }, 'false').full, 'false');
  // A saved version (books dropped) is complete without it.
  assert.equal(outcome('data,items,quests', { stages: ['data', 'items', 'quests'] }).full, 'true');
});

test('the Thaumonomicon\'s counts are in the job summary', () => {
  const root = mkdtempSync(join(tmpdir(), 'counts-'));
  try {
    mkdirSync(join(root, 'out'));
    const thaum = { tabs: 2, pageText: false, entriesPerTab: { A: 3, B: 4 }, pagesPerType: { TEXT: 9 }, recipesPerType: { arcane: 5 }, textCodes: { BR: 7 }, entryClasses: { 'x.Y': 1 }, pageClasses: {}, unknownRecipes: { 'x.Z': 2 },
      textsPerMod: { EMT: 12 }, withheldPerMod: { Thaumcraft: 13 }, withheldReasons: { 'its key': 14 }, likeUnlistedMods: { witchery: 15 } };
    writeFileSync(join(root, 'out/stages.json'), JSON.stringify({ books: { thaum } }));
    const summary = join(root, 'summary');
    const r = spawnSync('bash', ['-e', '-c', script(step('export.yml', 'Summarize the Thaumonomicon'))], { encoding: 'utf8', env: { ...process.env, WORK: root, GITHUB_STEP_SUMMARY: summary } });
    assert.equal(r.status, 0, r.stderr);
    const text = readFileSync(summary, 'utf8');
    for (const line of ['| tabs | 2 |', '| pageText | false |', '| A | 3 |', '| TEXT | 9 |', '| arcane | 5 |', '| BR | 7 |', '| x.Y | 1 |', '| x.Z | 2 |', '| EMT | 12 |', '| Thaumcraft | 13 |', '| its key | 14 |', '| witchery | 15 |']) assert.ok(text.includes(line + '\n'), line);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test('the Lexica Botania\'s counts are in the job summary', () => {
  const root = mkdtempSync(join(tmpdir(), 'counts-'));
  try {
    mkdirSync(join(root, 'out'));
    const lexica = {
      categories: 2, pageText: false, entriesPerCategory: { A: 3 }, entriesPerType: { relic: 4 }, addonEntries: { M: 6 }, pagesPerType: { text: 9 }, recipesPerType: { petal: 5 },
      deadPerType: { rune: 8 }, textCodes: { '&4': 7 }, entryClasses: { 'x.Y': 1 }, pageClasses: { 'x.P': 11 }, unknownPages: 11, unknownRecipes: { 'x.Z': 2 },
      textsPerMod: { Botania: 12 }, picturesLeftOut: { 'b:x.png': 1 },
    };
    writeFileSync(join(root, 'out/stages.json'), JSON.stringify({ books: { lexica } }));
    const summary = join(root, 'summary');
    const r = spawnSync('bash', ['-e', '-c', script(step('export.yml', 'Summarize the Lexica Botania'))], { encoding: 'utf8', env: { ...process.env, WORK: root, GITHUB_STEP_SUMMARY: summary } });
    assert.equal(r.status, 0, r.stderr);
    const text = readFileSync(summary, 'utf8');
    for (const line of ['| categories | 2 |', '| A | 3 |', '| relic | 4 |', '| M | 6 |', '| text | 9 |', '| petal | 5 |', '| rune | 8 |', '| &4 | 7 |', '| x.Y | 1 |', '| x.P | 11 |', '| x.Z | 2 |', '| Botania | 12 |', '| b:x.png | 1 |']) assert.ok(text.includes(line + '\n'), line);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test('a saved version\'s export drops the books and structures stages with a notice', () => {
  const resolve = (STAGES: string, VERSION: string) => {
    const root = mkdtempSync(join(tmpdir(), 'stages-'));
    try {
      const r = spawnSync('bash', ['-e', '-c', script(step('export.yml', 'Resolve stages'))], {
        cwd: fileURLToPath(new URL('../..', import.meta.url)), encoding: 'utf8',
        env: { ...process.env, STAGES, VERSION, GITHUB_OUTPUT: join(root, 'output') },
      });
      return { status: r.status, log: r.stdout + r.stderr, output: existsSync(join(root, 'output')) ? readFileSync(join(root, 'output'), 'utf8') : '' };
    } finally {
      rmSync(root, { recursive: true });
    }
  };
  assert.equal(key(step('export.yml', 'Resolve stages'), 'VERSION'), '${{ inputs.version }}');
  const daily = resolve('all', '');
  assert.equal(daily.status, 0, daily.log);
  assert.match(daily.output, /^run=data,items,quests,books,structures$/m);
  assert.doesNotMatch(daily.log, /Stages skipped/);
  const saved = resolve('all', '2.9.1');
  assert.equal(saved.status, 0, saved.log);
  assert.match(saved.output, /^run=data,items,quests$/m);
  assert.match(saved.output, /^requested=data,items,quests$/m);
  assert.match(saved.output, /^complete=true$/m);
  assert.match(saved.log, /::notice title=Stages skipped::Saved version 2\.9\.1 runs no books or structures stage/);
  assert.notEqual(resolve('books', '2.9.1').status, 0);
  assert.notEqual(resolve('structures', '2.9.1').status, 0);
});

test('the weekly translations: started when due, on the data stage\'s build, then the site is built again only after a publish', () => {
  const start = key(job('site.yml', 'lang'), 'if');
  for (const r of [MASTER, DEV]) {
    assert.equal(evaluate(start, at(r, { needs: { check: { outputs: { lang: 'true' } }, 'cloudflare-dev': { result: 'failure' } } })), true);
    assert.equal(evaluate(start, at(r, { needs: { check: { outputs: { lang: 'false' } } } })), false);
  }
  const exp = job('lang.yml', 'export');
  assert.equal(key(exp, 'stages'), 'lang');
  assert.equal(key(exp, 'daily_tag'), '${{ needs.check.outputs.tag }}');
  assert.equal(evaluate(key(exp, 'if'), at(DEV, { needs: { check: { outputs: { due: 'false' } } } })), false);
  const site = key(job('lang.yml', 'site'), 'if');
  assert.equal(evaluate(site, at(DEV, { needs: { export: { result: 'failure', outputs: { published: 'false' } } } })), false);
  assert.equal(evaluate(site, at(DEV, { needs: { export: { result: 'failure', outputs: { published: 'true' } } } })), true);
  assert.match(yml('lang.yml'), /cancel-in-progress: false/);
});
