// Downloads a game-data release (game-data or game-data-<version>) and lays it out for the build:
// <out>/export.json.gz, icons/ (with icons/quest/manifest.json), nei-layouts/, gui-textures.tar.gz,
// daily-tag.txt and sources.json (which publish each stage came from).
//
// Usage: node scripts/game-data.ts <release tag> (<out dir> | --plan) [--output] [--summary] [--repo owner/name]
// Prints key=value lines (found, tag, version, mixed, stages); --output appends them to $GITHUB_OUTPUT,
// --summary the stage sources to $GITHUB_STEP_SUMMARY. --plan only reads the release (no big downloads).
//
// A full export publishes export.json.gz, icons-full.tar.gz, gui-textures.tar.gz and daily-tag.txt,
// as every release before stages had. A partial export (export.yml `stages`) adds or replaces only its
// stages' assets, each named "<stage>.<file>", and uploads "<stage>.stages.json" (its run's stages.json)
// last. Each stage comes from the newer of the full export and that stage's partial publish; a partial
// is skipped if any of its files is missing or newer than its stages.json (a publish in progress or
// stopped) or if it was exported from an older build than the full export.

import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, openSync, closeSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

export const STAGES = ['data', 'items', 'quests'] as const;
export type Stage = (typeof STAGES)[number];

export const FULL_ASSETS = ['export.json.gz', 'icons-full.tar.gz'];
export const STAGE_ASSETS: Record<Stage, string[]> = {
  data: ['data.export.json.gz', 'data.nei-layouts.tar.gz', 'data.gui-textures.tar.gz'],
  items: ['items.icons.tar.gz'],
  quests: ['quests.icons.tar.gz'],
};
export const markerName = (stage: Stage) => `${stage}.stages.json`;

export interface Asset {
  name: string;
  id: number;
  updated_at: string;
}

/** The parts of a run's stages.json read here. */
export interface Marker {
  stages?: string[];
  build?: string;
  kind?: string;
  packVersion?: string | null;
}

export interface Source {
  from: 'full' | 'partial';
  build: string;
  published: string;
  assets: Asset[];
}

export interface Selection {
  stages: Partial<Record<Stage, Source>>;
  /** The build the data stage came from (DAILY_TAG). */
  tag: string;
  /** Asset ids of everything used: the cache key of the data built from it. */
  key: string;
  mixed: boolean;
  notes: string[];
}

/** daily-2026-12-18+897 -> [20261218, 897]; null for anything else. */
function dailyOrder(tag: string): [number, number] | null {
  const m = /^daily-(\d{4})-(\d{2})-(\d{2})(?:\+(\d+))?$/.exec(tag);
  return m ? [Number(m[1] + m[2] + m[3]), Number(m[4] ?? 0)] : null;
}

/** Sign of a - b for two builds, or null when they can't be ordered. */
export function compareBuilds(a: string, b: string): number | null {
  if (a === b) return 0;
  const x = dailyOrder(a), y = dailyOrder(b);
  if (!x || !y) return null;
  return Math.sign(x[0] - y[0] || x[1] - y[1]);
}

const time = (a: Asset) => Date.parse(a.updated_at);

/**
 * Picks where each stage comes from. Null when there is no data stage to build from. fullTag is the
 * full export's daily-tag.txt; markers are the partial publishes' stages.json files.
 */
export function selectStages(assets: Asset[], fullTag: string, markers: Partial<Record<Stage, Marker | null>>): Selection | null {
  const byName = new Map(assets.map((a) => [a.name, a]));
  const notes: string[] = [];
  const fullAssets = FULL_ASSETS.map((n) => byName.get(n));
  const full = fullAssets.every(Boolean) ? (fullAssets as Asset[]) : null;
  const fullAt = full ? Math.max(...full.map(time)) : -Infinity;

  const stages: Partial<Record<Stage, Source>> = {};
  for (const stage of STAGES) {
    const marker = byName.get(markerName(stage));
    let partial: Source | null = null;
    // A partial publish older than the full export was replaced by it.
    if (marker && time(marker) > fullAt) {
      const m = markers[stage];
      const files = STAGE_ASSETS[stage].map((n) => byName.get(n));
      if (!m || !Array.isArray(m.stages) || !m.stages.includes(stage)) {
        notes.push(`${stage}: ${marker.name} is unreadable or doesn't list ${stage}; skipped.`);
      } else if (!files.every(Boolean)) {
        notes.push(`${stage}: partial publish lacks ${STAGE_ASSETS[stage].filter((n) => !byName.has(n)).join(', ')}; skipped.`);
      } else if (files.some((f) => time(f!) > time(marker))) {
        notes.push(`${stage}: partial publish is incomplete (files newer than ${marker.name}); skipped.`);
      } else {
        const build = m.build ?? '';
        const order = full ? compareBuilds(build, fullTag) : 1;
        if (order === null || order < 0) {
          notes.push(`${stage}: partial publish is from ${build || 'an unknown build'}, not newer than the full export's ${fullTag}; skipped.`);
        } else {
          partial = { from: 'partial', build, published: marker.updated_at, assets: [...(files as Asset[]), marker] };
        }
      }
    }
    if (partial) stages[stage] = partial;
    else if (full) stages[stage] = { from: 'full', build: fullTag, published: new Date(fullAt).toISOString().replace('.000Z', 'Z'), assets: full };
    else if (stage !== 'data') notes.push(`${stage}: no full export or partial publish; missing.`);
  }
  if (!stages.data) return null;

  const mixed = Object.values(stages).some((s) => s.from === 'partial');
  const builds = new Set(Object.values(stages).map((s) => s.build));
  if (builds.size > 1) notes.push(`Stages come from different builds: ${[...builds].join(', ')}.`);
  // Without a partial, the key is the one the build used before stages existed.
  const ids = new Set<number>();
  for (const s of Object.values(stages)) for (const a of s.assets) if (mixed ? !a.name.endsWith('.stages.json') : FULL_ASSETS.includes(a.name)) ids.add(a.id);
  const key = [...ids].sort((a, b) => a - b).map(String).join('-');
  return { stages, tag: stages.data.build, key, mixed, notes };
}

/** The record kept with the build: stage -> where it came from. */
export function describe(release: string, sel: Selection) {
  return Object.fromEntries(
    Object.entries(sel.stages).map(([stage, s]) => [stage, { release, from: s.from, build: s.build, published: s.published }]),
  );
}

/** Folds an icons/quest/manifest.json from a newer run over an older one; the newer run wins. */
export function mergeManifests(older: Record<string, unknown>, newer: Record<string, unknown>) {
  return { ...older, ...newer };
}

// ---------------------------------------------------------------- download and lay out

function run(cmd: string, args: string[], out?: string) {
  const fd = out ? openSync(out, 'w') : undefined;
  try {
    const r = spawnSync(cmd, args, { stdio: ['ignore', fd ?? 'pipe', 'pipe'], encoding: 'utf8', maxBuffer: 64 << 20 });
    if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')}: ${(r.stderr || '').trim() || `exit ${r.status}`}`);
    return r.stdout ?? '';
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** Downloads one asset by id, so the bytes are the ones the selection saw. */
function download(repo: string, a: Asset, file: string) {
  for (let i = 1; ; i++) {
    try {
      run('gh', ['api', '-H', 'Accept: application/octet-stream', `repos/${repo}/releases/assets/${a.id}`], file);
      return;
    } catch (e) {
      if (i >= 3) throw e;
      spawnSync('sleep', [String(10 * i)]);
    }
  }
}

function extract(tar: string, dir: string) {
  mkdirSync(dir, { recursive: true });
  run('tar', ['-xzf', tar, '-C', dir]);
}

function readJson(file: string): Record<string, unknown> {
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
}

/**
 * Lays the selected stages out in outDir. get(name) downloads a release asset into dl and returns
 * its path; the full export's gui-textures.tar.gz is optional, as it always was.
 */
export function layOut(release: string, sel: Selection, outDir: string, dl: string, get: (name: string) => string | null) {
  const s = sel.stages;
  mkdirSync(outDir, { recursive: true });
  if (Object.values(s).some((x) => x.from === 'full')) {
    const tar = get('icons-full.tar.gz')!;
    extract(tar, outDir);
    rmSync(tar);
  }
  const data = s.data!.from === 'full' ? '' : 'data.';
  if (data) {
    rmSync(join(outDir, 'nei-layouts'), { recursive: true, force: true });
    extract(get('data.nei-layouts.tar.gz')!, outDir);
  }
  renameSync(get(`${data}export.json.gz`)!, join(outDir, 'export.json.gz'));
  const gui = get(`${data}gui-textures.tar.gz`);
  if (gui) renameSync(gui, join(outDir, 'gui-textures.tar.gz'));
  // Icons from partial publishes go over the full export's, oldest first; same key, same file name.
  const layers = (['items', 'quests'] as const)
    .filter((st) => s[st]?.from === 'partial')
    .sort((a, b) => Date.parse(s[a]!.published) - Date.parse(s[b]!.published));
  const manifestFile = join(outDir, 'icons', 'quest', 'manifest.json');
  for (const st of layers) {
    const tmp = join(dl, st);
    const tar = get(`${st}.icons.tar.gz`)!;
    extract(tar, tmp);
    rmSync(tar);
    const merged = mergeManifests(readJson(manifestFile), readJson(join(tmp, 'icons', 'quest', 'manifest.json')));
    if (existsSync(join(tmp, 'icons'))) cpSync(join(tmp, 'icons'), join(outDir, 'icons'), { recursive: true, force: true });
    if (Object.keys(merged).length) writeFileSync(manifestFile, JSON.stringify(merged));
    rmSync(tmp, { recursive: true, force: true });
  }
  writeFileSync(join(outDir, 'daily-tag.txt'), sel.tag + '\n');
  writeFileSync(join(outDir, 'sources.json'), JSON.stringify({ release, stages: describe(release, sel), notes: sel.notes }, null, 2) + '\n');
}

interface Fetched {
  sel: Selection | null;
}

/** Reads the release and picks the stages; with outDir, also downloads and lays them out. Null: no release. */
function fetchRelease(repo: string, tag: string, outDir: string | null, dl: string): Fetched | null {
  let release: { assets: Asset[] };
  try {
    release = JSON.parse(run('gh', ['api', `repos/${repo}/releases/tags/${tag}`]));
  } catch {
    return null;
  }
  const assets = release.assets.map(({ name, id, updated_at }) => ({ name, id, updated_at }));
  const byName = new Map(assets.map((a) => [a.name, a]));
  mkdirSync(dl, { recursive: true });
  const small = (name: string) => {
    const a = byName.get(name);
    if (!a) return null;
    const f = join(dl, name);
    download(repo, a, f);
    return readFileSync(f, 'utf8');
  };
  const markers: Partial<Record<Stage, Marker | null>> = {};
  for (const stage of STAGES) {
    const text = small(markerName(stage));
    if (text === null) continue;
    try {
      markers[stage] = JSON.parse(text);
    } catch {
      markers[stage] = null;
    }
  }
  // Only needed to judge a partial publish, or to lay the data out.
  const fullTag = outDir || Object.keys(markers).length ? (small('daily-tag.txt') ?? '').trim() : '';
  const sel = selectStages(assets, fullTag, markers);
  if (!sel || !outDir) return { sel };

  layOut(tag, sel, outDir, dl, (name) => {
    const a = byName.get(name);
    if (!a) return null;
    const f = join(dl, name);
    download(repo, a, f);
    return f;
  });
  return { sel };
}

const LAID_OUT = ['icons', 'nei-layouts', 'export.json.gz', 'gui-textures.tar.gz', 'daily-tag.txt', 'sources.json'];

function main(argv: string[]) {
  const flag = (name: string) => {
    const i = argv.indexOf(name);
    return i >= 0 ? (argv.splice(i, 1), true) : false;
  };
  const repoAt = argv.indexOf('--repo');
  const repo = repoAt >= 0 ? argv.splice(repoAt, 2)[1] : process.env.GITHUB_REPOSITORY;
  const plan = flag('--plan'), toOutput = flag('--output'), toSummary = flag('--summary');
  const [tag, outArg] = argv;
  if (!tag || (!plan && !outArg) || !repo) {
    console.error('Usage: node scripts/game-data.ts <release tag> (<out dir> | --plan) [--output] [--summary] [--repo owner/name]');
    process.exit(2);
  }
  const outDir = plan ? null : resolve(outArg);
  const dl = outDir ? `${outDir}.download` : join(tmpdir(), `game-data-${process.pid}`);
  let result: Fetched | null = null;
  // An upload replacing an asset between reading the release and downloading it fails the download:
  // read the release again.
  for (let i = 1; ; i++) {
    rmSync(dl, { recursive: true, force: true });
    try {
      result = fetchRelease(repo, tag, outDir, dl);
      break;
    } catch (e) {
      if (i >= 3) throw e;
      console.error(`Retrying ${tag}: ${(e as Error).message}`);
      if (outDir) for (const n of LAID_OUT) rmSync(join(outDir, n), { recursive: true, force: true });
      spawnSync('sleep', ['30']);
    }
  }
  rmSync(dl, { recursive: true, force: true });
  const sel = result?.sel;
  const lines = sel
    ? ['found=true', `tag=${sel.tag}`, `version=${sel.key}`, `mixed=${sel.mixed}`, `stages=${sel.mixed ? JSON.stringify(describe(tag, sel)) : ''}`]
    : ['found=false'];
  if (result && !sel) console.error(`${tag}: no export to build from.`);
  if (sel) {
    const summary = [
      `**${tag}**: ` + STAGES.map((st) => `${st} ${sel.stages[st] ? `${sel.stages[st]!.from} ${sel.stages[st]!.build}`.trim() : 'missing'}`).join(', '),
      ...sel.notes.map((n) => `- ${n}`),
    ].join('\n');
    console.log(summary);
    if (toSummary && process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + '\n\n');
    for (const n of sel.notes) console.log(`::warning title=Game data ${tag}::${n}`);
  }
  for (const l of lines) console.log(l);
  if (toOutput && process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, lines.join('\n') + '\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
