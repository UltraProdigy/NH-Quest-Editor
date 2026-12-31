// Lays a game-data release out for the build, each stage from the newer of the full export and its own publish.
// On any branch but master, "dev-<release tag>" is read too, and is the only release published to.
// Usage: node scripts/game-data.ts <release tag> (<out dir> | --plan | --can-publish <build> [--stages a,b] | --publish-name) [--output] [--summary] [--repo owner/name]

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, cpSync, existsSync, mkdirSync, openSync, closeSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { isProduction } from './deploy-target.ts';

export const FULL_ASSETS = ['export.json.gz', 'icons-full.tar.gz'];
/** The stages a full export's own assets hold. Any other stage only ever has "<stage>.*" assets, so a newer full export doesn't replace it. */
const IN_FULL = ['data', 'items', 'quests'];
export const STAGE_ASSETS: Record<string, string[]> = {
  data: ['data.export.json.gz', 'data.nei-layouts.tar.gz', 'data.gui-textures.tar.gz'],
  items: ['items.icons.tar.gz'],
  quests: ['quests.icons.tar.gz'],
  books: ['books.guide.tar.gz'],
  // The books stage's other books, with a marker each: any can be missing, or from another run.
  'books.thaum': ['books.thaum.tar.gz'],
  'books.lexica': ['books.lexica.tar.gz'],
  'books.tinker': ['books.tinker.tar.gz'],
  'books.opencomputers': ['books.opencomputers.tar.gz'],
  'books.hee': ['books.hee.tar.gz'],
  'books.witchery': ['books.witchery.tar.gz'],
  'books.binnie': ['books.binnie.tar.gz'],
  // Read from the Draconic Evolution jar beside the books stage, not by the game.
  'books.draconic': ['books.draconic.tar.gz'],
  // StructureLib shapes, latest only.
  structures: ['structures.tar.gz'],
  // Names per language: the files are those its marker lists (LANG_FILE), each language on its own.
  lang: [],
};
/** lang.<locale>.json.gz and lang.<locale>.books.tar.gz. */
export const LANG_FILE = /^lang\.([a-z]{2}_[A-Z]{2})\.(json|books\.tar)\.gz$/;
/** Stages dev takes from dev-game-data even when production's are newer. */
const DEV_KEEPS: string[] = [];
/** The release with a saved version's export, or with the newest daily's. */
export const releaseName = (version = '') => (version ? `game-data-${version}` : 'game-data');
/** Where a run publishes: production's own release only from master. */
export const publishName = (tag: string, production = isProduction()) => (production ? tag : `dev-${tag}`);
export const markerName = (stage: string) => `${stage}.stages.json`;

export interface Asset {
  name: string;
  id: number;
  updated_at: string;
  digest?: string | null;
}

/** The parts of a run's stages.json read here. */
export interface Marker {
  stages?: string[];
  build?: string;
  kind?: string;
  packVersion?: string | null;
  /** The digests of the files published with it (added by export.yml). */
  files?: Record<string, string>;
}

export interface Source {
  from: 'full' | 'partial';
  build: string;
  published: string;
  assets: Asset[];
  /** The full export's optional gui-textures.tar.gz, when its data is used. */
  gui?: Asset;
  /** The dev release, when it came from there. */
  release?: string;
}

export interface Selection {
  stages: Record<string, Source>;
  /** The build the data stage came from (DAILY_TAG). */
  tag: string;
  /** Asset ids of everything used: the cache key of the data built from it. */
  key: string;
  /** The same for the recipe data, which doesn't read the quest icons. */
  recipesKey: string;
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
  if (!a || !b) return null;
  if (a === b) return 0;
  const x = dailyOrder(a), y = dailyOrder(b);
  if (!x || !y) return null;
  return Math.sign(x[0] - y[0] || x[1] - y[1]);
}

const time = (a: Asset) => Date.parse(a.updated_at);

/** The release is there, but not its whole full export: a full publish is under way, or it failed. */
export class NotWholeError extends Error {}

/** The full export's assets. Throws when one is missing. */
export function fullExport(assets: Asset[]): Asset[] {
  const missing = FULL_ASSETS.filter((n) => !assets.some((a) => a.name === n));
  if (missing.length) throw new NotWholeError(`the full export lacks ${missing.join(', ')} (an upload in progress, or one that failed)`);
  return FULL_ASSETS.map((n) => assets.find((a) => a.name === n)!);
}

/** Why a stage's publish from this build can't be used beside the full export, or null when it can. */
export function buildProblem(build: string, fullTag: string, inFull = true): string | null {
  const order = compareBuilds(build, fullTag);
  if (order === null) return `${build || 'an unknown build'} can't be ordered against the full export's ${fullTag || 'unknown build'}`;
  return inFull && order < 0 ? `${build} is older than the full export's ${fullTag}` : null;
}

/**
 * Picks where each stage comes from; throws without a whole full export. fullTag is the full
 * export's daily-tag.txt; markers are the partial publishes' stages.json files.
 */
export function selectStages(
  assets: Asset[],
  fullTag: string,
  markers: Record<string, Marker | null>,
  stageAssets: Record<string, string[]> = STAGE_ASSETS,
): Selection {
  const notes: string[] = [];
  const full = fullExport(assets);
  const fullAt = Math.max(...full.map(time));
  const published = new Date(fullAt).toISOString().replace('.000Z', 'Z');
  const stages: Record<string, Source> = {};
  for (const stage of Object.keys(stageAssets)) if (IN_FULL.includes(stage)) stages[stage] = { from: 'full', build: fullTag, published, assets: full };
  const gui = assets.find((a) => a.name === 'gui-textures.tar.gz');
  if (gui && stages.data) stages.data.gui = gui;
  Object.assign(stages, partialStages(assets, fullTag, fullAt, markers, stageAssets, notes));
  return selection(stages, notes);
}

/** The partial publishes that can be used beside the full export of fullTag, published at fullAt. */
function partialStages(
  assets: Asset[], fullTag: string, fullAt: number, markers: Record<string, Marker | null>, stageAssets: Record<string, string[]>, notes: string[],
  keep: string[] = [],
): Record<string, Source> {
  const byName = new Map(assets.map((a) => [a.name, a]));
  const stages: Record<string, Source> = {};
  for (let [stage, names] of Object.entries(stageAssets)) {
    const inFull = IN_FULL.includes(stage);
    const marker = byName.get(markerName(stage));
    if (!marker || (inFull && time(marker) <= fullAt)) continue;
    const m = markers[stage];
    const build = m?.build ?? '';
    const problem = buildProblem(build, fullTag, inFull && !keep.includes(stage));
    if (stage === 'lang' && m && Array.isArray(m.stages) && m.stages.includes('lang')) names = langFiles(m, byName, notes);
    const files = names.map((n) => byName.get(n));
    if (!m || !Array.isArray(m.stages) || !m.stages.includes(stage.split('.')[0])) {
      notes.push(`${stage}: ${marker.name} is unreadable or doesn't list ${stage}; skipped.`);
    } else if (!files.length) {
      notes.push(`${stage}: no file of ${marker.name} is whole; skipped.`);
    } else if (!files.every(Boolean)) {
      notes.push(`${stage}: partial publish lacks ${names.filter((n) => !byName.has(n)).join(', ')}; skipped.`);
    } else if (files.some((f) => !f!.digest || f!.digest !== m.files?.[f!.name])) {
      notes.push(`${stage}: partial publish is incomplete (files don't match ${marker.name}); skipped.`);
    } else if (problem) {
      notes.push(`${stage}: partial publish skipped: ${problem}.`);
    } else {
      stages[stage] = { from: 'partial', build, published: marker.updated_at, assets: [...(files as Asset[]), marker] };
    }
  }
  return stages;
}

/**
 * The languages' files a lang marker lists that are there as it says. Only these are of its run: a language
 * that failed keeps an older file in the release. A language with a file missing or changed is left out.
 */
export function langFiles(m: Marker, byName: Map<string, Asset>, notes: string[]): string[] {
  const listed = Object.keys(m.files ?? {}).filter((n) => LANG_FILE.test(n)).sort();
  const bad = new Set<string>();
  for (const n of listed) {
    const a = byName.get(n);
    if (!a || !a.digest || a.digest !== m.files![n]) bad.add(LANG_FILE.exec(n)![1]);
  }
  for (const l of bad) notes.push(`lang: ${l}'s files don't match lang.stages.json; that language is left out.`);
  return listed.filter((n) => !bad.has(LANG_FILE.exec(n)![1]));
}

function selection(stages: Record<string, Source>, notes: string[]): Selection {
  const mixed = Object.values(stages).some((s) => s.from === 'partial' || s.release);
  const builds = new Set(Object.values(stages).map((s) => s.build));
  if (builds.size > 1) notes.push(`Stages come from different builds: ${[...builds].join(', ')}.`);
  // Without a partial, both keys are the one the build used before stages existed.
  const keyOf = (sources: Source[]) => {
    const ids = new Set(sources.flatMap((s) => s.assets).filter((a) => !a.name.endsWith('.stages.json')).map((a) => a.id));
    return [...ids].sort((a, b) => a - b).join('-');
  };
  return {
    stages,
    tag: stages.data.build,
    key: keyOf(Object.values(stages)),
    recipesKey: keyOf([stages.data, stages.items]),
    mixed,
    notes,
  };
}

/** A release as it was read. */
export interface Published {
  release: string;
  assets: Asset[];
  fullTag: string;
  markers: Record<string, Marker | null>;
}

const hasFull = (assets: Asset[]) => assets.some((a) => FULL_ASSETS.includes(a.name));

/**
 * The stages for a dev build: the dev release's where they are newer than production's or production
 * has none, else production's; the newest daily's DEV_KEEPS however old. The dev release may hold only partial publishes.
 * Null without a full export in either.
 */
export function selectWithDev(prod: Published | null, dev: Published | null, stageAssets: Record<string, string[]> = STAGE_ASSETS): Selection | null {
  const base = prod && selectStages(prod.assets, prod.fullTag, prod.markers, stageAssets);
  if (!dev || (!prod && !hasFull(dev.assets))) return base;
  const notes: string[] = [];
  const keep = dev.release === publishName(releaseName(), false) ? DEV_KEEPS : [];
  let own: Record<string, Source>;
  if (hasFull(dev.assets)) {
    const sel = selectStages(dev.assets, dev.fullTag, dev.markers, stageAssets);
    own = sel.stages;
    notes.push(...sel.notes);
  } else {
    own = partialStages(dev.assets, prod!.fullTag, -Infinity, dev.markers, stageAssets, notes, keep);
  }
  const stages = { ...base?.stages };
  for (const [stage, s] of Object.entries(own)) {
    const p = stages[stage];
    const kept = keep.includes(stage);
    if (p && !kept && Date.parse(s.published) <= Date.parse(p.published)) continue;
    const problem = prod && buildProblem(s.build, p?.build ?? prod.fullTag, IN_FULL.includes(stage) && !kept);
    if (problem) notes.push(`${stage}: ${dev.release}'s is not used: ${problem}.`);
    else stages[stage] = { ...s, release: dev.release };
  }
  const all = [...(base?.notes ?? []), ...notes].filter((n) => !n.startsWith('Stages come from different builds'));
  return selection(stages, all);
}

/** The record kept with the build: stage -> where it came from. */
export function describe(release: string, sel: Selection) {
  return Object.fromEntries(
    Object.entries(sel.stages).map(([stage, s]) => [stage, { release: s.release ?? release, from: s.from, build: s.build, published: s.published }]),
  );
}

/** Translations this old or older are made again (lang.yml, started once a day): a week, less the daily run's drift. */
export const LANG_DAYS = 6.5;
/** Whether the weekly lang run is due: no usable lang stage, or one published LANG_DAYS ago. */
export function langDue(sel: Selection, now = Date.now()): boolean {
  const lang = sel.stages.lang;
  return !lang || now - Date.parse(lang.published) >= LANG_DAYS * 86400e3;
}

/** Everything of the release that ends up in a saved version's files: its cache key. */
export function inputsKey(release: string, sel: Selection): string {
  const ids = new Set(Object.values(sel.stages).flatMap((s) => [...s.assets, ...(s.gui ? [s.gui] : [])]).map((a) => a.id));
  const from = JSON.stringify([[...ids].sort((a, b) => a - b), sel.mixed ? describe(release, sel) : null]);
  return createHash('sha256').update(from).digest('hex').slice(0, 16);
}

/** Folds an icons/quest/manifest.json from a newer run over an older one; the newer run wins. */
export function mergeManifests(older: Record<string, unknown>, newer: Record<string, unknown>) {
  return { ...older, ...newer };
}

// ---------------------------------------------------------------- download and lay out

export function run(cmd: string, args: string[], out?: string) {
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
  const data = s.data.from === 'full' ? '' : 'data.';
  if (data) {
    rmSync(join(outDir, 'nei-layouts'), { recursive: true, force: true });
    extract(get('data.nei-layouts.tar.gz')!, outDir);
  }
  renameSync(get(`${data}export.json.gz`)!, join(outDir, 'export.json.gz'));
  const gui = get(`${data}gui-textures.tar.gz`);
  if (gui) renameSync(gui, join(outDir, 'gui-textures.tar.gz'));
  // Icons from partial publishes go over the full export's, oldest first; same key, same file name.
  const layers = (['items', 'quests'] as const)
    .filter((st) => s[st].from === 'partial')
    .sort((a, b) => Date.parse(s[a].published) - Date.parse(s[b].published));
  const manifestFile = join(outDir, 'icons', 'quest', 'manifest.json');
  // Together the two hold every quest strip, so the full export's entries would only be stale ones.
  if (layers.length === 2) rmSync(manifestFile, { force: true });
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
  const books = ['books', 'books.thaum', 'books.lexica', 'books.tinker', 'books.opencomputers', 'books.hee', 'books.witchery', 'books.binnie', 'books.draconic'].filter((st) => s[st]);
  if (books.length) rmSync(join(outDir, 'books'), { recursive: true, force: true });
  for (const st of books) {
    const tar = get(STAGE_ASSETS[st][0])!;
    extract(tar, outDir);
    rmSync(tar);
  }
  if (s.structures) {
    rmSync(join(outDir, 'structures'), { recursive: true, force: true });
    const tar = get(STAGE_ASSETS.structures[0])!;
    extract(tar, outDir);
    rmSync(tar);
  }
  if (s.lang) {
    const dir = join(outDir, 'lang');
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    for (const a of s.lang.assets) {
      const file = get(a.name)!;
      const books = /^lang\.(\w+)\.books\.tar\.gz$/.exec(a.name);
      if (books) {
        extract(file, join(dir, books[1]));
        rmSync(file);
      } else renameSync(file, join(dir, a.name));
    }
  }
  writeFileSync(join(outDir, 'daily-tag.txt'), sel.tag + '\n');
  writeFileSync(join(outDir, 'sources.json'), JSON.stringify({ release, stages: describe(release, sel), notes: sel.notes }, null, 2) + '\n');
}

/** The release's uploaded assets, or null when there is no such release. Any other failure throws. */
export function readRelease(repo: string, tag: string): Asset[] | null {
  let json: string;
  try {
    json = run('gh', ['api', `repos/${repo}/releases/tags/${tag}`]);
  } catch (e) {
    if (/HTTP 404/.test((e as Error).message)) return null;
    throw e;
  }
  const { assets } = JSON.parse(json) as { assets: (Asset & { state: string })[] };
  // A failed upload can leave an asset in another state.
  return assets.filter((a) => a.state === 'uploaded').map(({ name, id, updated_at, digest }) => ({ name, id, updated_at, digest }));
}

const WAITS = { notWhole: [30, 30], other: [30, 30, 60, 120, 240] };

/**
 * Runs read until it works. A release that isn't whole gets a minute (an upload takes about half of
 * that), any other failure, such as GitHub being down, eight; then the error is thrown.
 */
export function withRetries<T>(what: string, read: () => T): T {
  const failed = { notWhole: 0, other: 0 };
  for (;;) {
    try {
      return read();
    } catch (e) {
      const kind = e instanceof NotWholeError ? 'notWhole' : 'other';
      const wait = WAITS[kind][failed[kind]++];
      if (wait === undefined) throw e;
      console.error(`Retrying ${what} in ${wait} s: ${(e as Error).message}`);
      spawnSync('sleep', [String(wait)]);
    }
  }
}

/** Downloads a release's assets by name into dl; null for one it doesn't have. */
function downloader(repo: string, assets: Asset[], dl: string) {
  mkdirSync(dl, { recursive: true });
  return (name: string) => {
    const a = assets.find((x) => x.name === name);
    if (!a) return null;
    const f = join(dl, name);
    download(repo, a, f);
    return f;
  };
}

function readText(file: string | null): string {
  return file ? readFileSync(file, 'utf8').trim() : '';
}

/** Reads a release with its markers. Only a dev release may lack the full export. Null: no release. */
function readPublished(repo: string, release: string, dl: string, dev: boolean, withTag: boolean) {
  const assets = readRelease(repo, release);
  if (!assets) return null;
  if (!dev || hasFull(assets)) fullExport(assets);
  const get = downloader(repo, assets, dl);
  const markers: Record<string, Marker | null> = {};
  for (const stage of Object.keys(STAGE_ASSETS)) {
    const file = get(markerName(stage));
    if (!file) continue;
    try {
      markers[stage] = JSON.parse(readText(file));
    } catch {
      markers[stage] = null;
    }
  }
  // Only needed to judge another publish against, or to lay the data out.
  const fullTag = withTag || Object.keys(markers).length ? readText(get('daily-tag.txt')) : '';
  return { release, assets, fullTag, markers, get };
}

/** Reads the release (on dev, the dev one too) and picks the stages; with outDir, also downloads and lays them out. Null: no release. */
function fetchRelease(repo: string, tag: string, outDir: string | null, dl: string, production: boolean): Selection | null {
  const prod = readPublished(repo, tag, dl, false, !!outDir || !production);
  const dev = production ? null : readPublished(repo, publishName(tag, false), join(dl, 'dev'), true, true);
  const sel = selectWithDev(prod, dev);
  if (sel && outDir) {
    const full = Object.values(sel.stages).find((s) => s.from === 'full');
    layOut(tag, sel, outDir, dl, (name) => {
      const partial = sel.stages[LANG_FILE.test(name) || name === markerName('lang') ? 'lang' : Object.keys(STAGE_ASSETS).find((st) => STAGE_ASSETS[st].includes(name)) ?? ''];
      return ((partial ?? full)!.release ? dev : prod)!.get(name);
    });
  }
  return sel;
}

/** Why a partial run of these stages of this build can't be published: what the build above would skip. Null when it can. */
function publishProblem(repo: string, tag: string, build: string, dl: string, production: boolean, stages: string[] | null): string | null {
  const releases = production ? [tag] : [tag, publishName(tag, false)];
  const whole = releases
    .map((r) => readRelease(repo, r))
    .filter((a, i): a is Asset[] => !!a && (i === 0 || hasFull(a)));
  if (!whole.length) return `there is no ${tag} release; publish a full export first`;
  for (const assets of whole) {
    fullExport(assets);
    const problem = buildProblem(build, readText(downloader(repo, assets, dl)('daily-tag.txt')), !stages || stages.some((st) => IN_FULL.includes(st)));
    if (problem) return problem;
  }
  return null;
}

/** A draft with the same tag: gh would upload to either of the two and report success. */
export function draftProblem(release: string, releases: { id: number; tag_name: string; draft: boolean }[]): { text: string; blocks: boolean } | null {
  const mine = releases.filter((r) => r.tag_name === release);
  const drafts = mine.filter((r) => r.draft).map((r) => r.id);
  if (!drafts.length) return null;
  return {
    blocks: mine.length > drafts.length,
    text: `${release} also has a draft release left by a failed publish (id ${drafts.join(', ')}). Delete the draft on the Releases page, not the published one, then run this again.`,
  };
}

function listReleases(repo: string) {
  const out = run('gh', ['api', '--paginate', `repos/${repo}/releases?per_page=100`, '--jq', '.[] | {id, tag_name, draft} | tojson']);
  return out.split('\n').filter(Boolean).map((l) => JSON.parse(l) as { id: number; tag_name: string; draft: boolean });
}

const LAID_OUT = ['icons', 'nei-layouts', 'books', 'structures', 'lang', 'export.json.gz', 'gui-textures.tar.gz', 'daily-tag.txt', 'sources.json'];

function main(argv: string[]) {
  const flag = (name: string) => {
    const i = argv.indexOf(name);
    return i >= 0 ? (argv.splice(i, 1), true) : false;
  };
  const option = (name: string) => {
    const i = argv.indexOf(name);
    return i >= 0 ? (argv.splice(i, 2)[1] ?? '') : undefined;
  };
  const repo = option('--repo') ?? process.env.GITHUB_REPOSITORY;
  const build = option('--can-publish');
  const stageList = option('--stages');
  const plan = flag('--plan'), toOutput = flag('--output'), toSummary = flag('--summary'), naming = flag('--publish-name');
  const production = isProduction();
  const [tag, outArg] = argv;
  if (!tag || (!plan && !naming && build === undefined && !outArg) || !repo) {
    console.error('Usage: node scripts/game-data.ts <release tag> (<out dir> | --plan | --can-publish <build> [--stages a,b] | --publish-name) [--output] [--summary] [--repo owner/name]');
    process.exit(2);
  }
  const outDir = plan || naming || build !== undefined ? null : resolve(outArg);
  const dl = outDir ? `${outDir}.download` : join(tmpdir(), `game-data-${process.pid}`);
  // A publish in progress replaces assets while they are read: read the release again.
  const retry = <T>(read: () => T): T => {
    try {
      return withRetries(tag, () => {
        rmSync(dl, { recursive: true, force: true });
        if (outDir) for (const n of LAID_OUT) rmSync(join(outDir, n), { recursive: true, force: true });
        return read();
      });
    } catch (e) {
      rmSync(dl, { recursive: true, force: true });
      if (outDir) for (const n of LAID_OUT) rmSync(join(outDir, n), { recursive: true, force: true });
      console.log(`::error title=Game data ${tag}::${(e as Error).message}`);
      process.exit(1);
    } finally {
      rmSync(dl, { recursive: true, force: true });
    }
  };
  if (naming) {
    const release = publishName(tag, production);
    const problem = draftProblem(release, retry(() => listReleases(repo)));
    if (problem) console.log(`::${problem.blocks ? 'error' : 'warning'} title=Leftover draft release::${problem.text}`);
    if (problem?.blocks) process.exit(1);
    console.log(`name=${release}`);
    if (toOutput && process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `name=${release}\n`);
    return;
  }
  if (build !== undefined) {
    const stages = stageList ? stageList.split(/[ ,]+/).filter(Boolean) : null;
    const problem = retry(() => publishProblem(repo, tag, build, dl, production, stages));
    if (problem) {
      console.log(`::error title=Can't publish stages to ${publishName(tag, production)}::${problem}`);
      process.exit(1);
    }
    return;
  }
  const sel = retry(() => fetchRelease(repo, tag, outDir, dl, production));
  const lines = sel
    ? ['found=true', `tag=${sel.tag}`, `version=${sel.key}`, `recipes=${sel.recipesKey}`, `inputs=${inputsKey(tag, sel)}`, `mixed=${sel.mixed}`, `stages=${sel.mixed ? JSON.stringify(describe(tag, sel)) : ''}`, `lang_due=${langDue(sel)}`]
    : ['found=false'];
  if (sel) {
    const summary = [
      `**${tag}**: ` + Object.entries(sel.stages).map(([st, s]) => `${st} ${s.from} ${s.build}`.trim()).join(', '),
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
