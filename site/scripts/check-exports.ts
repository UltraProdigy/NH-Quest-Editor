// Decides what site.yml exports: the newest daily build, and at most one saved version whose release is missing or not whole.
// Usage: node scripts/check-exports.ts [if-new-daily|always|never] [--repo owner/name]

import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NotWholeError, fullExport, readRelease, releaseName, run, withRetries, type Asset } from './game-data.ts';

/** Tries per saved version in WINDOW_DAYS, so one that keeps failing doesn't cost an export every day. */
export const MAX_TRIES = 3;
export const WINDOW_DAYS = 30;

export interface Job {
  name: string;
  status: string;
  conclusion: string | null;
}

export type State = 'whole' | 'broken' | 'missing';

/** site.yml names the job "export-saved <version>"; a called workflow's jobs add " / <job>". */
export function triesOf(version: string, jobs: Job[]) {
  const mine = jobs.filter((j) => j.name.split(' / ')[0] === `export-saved ${version}` && j.conclusion !== 'skipped');
  return { tries: mine.length, running: mine.some((j) => j.status !== 'completed') };
}

/** The version to export: broken releases first, since they fail every site build. jobs is only read when one needs it. */
export function pickSaved(states: [string, State][], jobs: () => Job[]): { version: string; warnings: string[] } {
  const warnings: string[] = [];
  const todo = [...states.filter(([, s]) => s === 'broken'), ...states.filter(([, s]) => s === 'missing')];
  const history = todo.length ? jobs() : [];
  for (const [version, state] of todo) {
    const { tries, running } = triesOf(version, history);
    if (running) continue;
    if (tries < MAX_TRIES) return { version, warnings };
    warnings.push(
      `${version} was exported ${tries} times in ${WINDOW_DAYS} days and its release is still ${state === 'broken' ? 'not whole, which fails every site build' : 'missing'}. ` +
        `No more automatic tries for now: run "Export game data" by hand with version ${version}.`,
    );
  }
  return { version: '', warnings };
}

/** A release's state and assets. One that isn't whole is read again for a minute: it may be uploading. */
function stateOf(repo: string, tag: string): { state: State; assets: Asset[] } {
  try {
    return withRetries(tag, () => {
      const assets = readRelease(repo, tag);
      if (assets) fullExport(assets);
      return { state: assets ? ('whole' as const) : ('missing' as const), assets: assets ?? [] };
    });
  } catch (e) {
    if (e instanceof NotWholeError) return { state: 'broken', assets: [] };
    throw e;
  }
}

/** The jobs of site.yml's runs in the last WINDOW_DAYS, without pushes: those never export. */
function recentJobs(repo: string): Job[] {
  return withRetries('the run history', () => {
    const since = new Date(Date.now() - WINDOW_DAYS * 86400_000).toISOString().slice(0, 10);
    const lines = (path: string, jq: string) => run('gh', ['api', '--paginate', path, '--jq', jq]).split('\n').filter(Boolean);
    const runs = lines(
      `repos/${repo}/actions/workflows/site.yml/runs?created=%3E%3D${since}&per_page=100`,
      '.workflow_runs[] | select(.event != "push") | .id',
    );
    return runs.flatMap((id) =>
      lines(`repos/${repo}/actions/runs/${id}/jobs?per_page=100`, '.jobs[] | {name, status, conclusion} | tojson').map((l) => JSON.parse(l) as Job),
    );
  });
}

function checkDaily(repo: string) {
  const latest = withRetries('the daily builds', () =>
    run('gh', ['release', 'list', '-R', 'GTNewHorizons/GTNH-Daily-Builds', '--limit', '1', '--json', 'tagName', '--jq', '.[0].tagName']).trim(),
  );
  const { assets } = stateOf(repo, releaseName());
  const tag = assets.find((a) => a.name === 'daily-tag.txt');
  const current = tag
    ? withRetries('daily-tag.txt', () => run('gh', ['api', '-H', 'Accept: application/octet-stream', `repos/${repo}/releases/assets/${tag.id}`]).trim())
    : 'none';
  return { latest, current };
}

function main(argv: string[]) {
  const i = argv.indexOf('--repo');
  const repo = i >= 0 ? argv.splice(i, 2)[1] : process.env.GITHUB_REPOSITORY;
  const mode = argv[0] ?? 'if-new-daily';
  if (!repo || !['if-new-daily', 'always', 'never'].includes(mode)) {
    console.error('Usage: node scripts/check-exports.ts [if-new-daily|always|never] [--repo owner/name]');
    process.exit(2);
  }
  // The site is still built when GitHub can't be read: whatever needs an export waits for the next run.
  const warn = (text: string) => console.log(`::warning title=Export check::${text.replaceAll('\n', ' ')}`);
  let daily = { latest: '', current: 'unknown' };
  try {
    daily = checkDaily(repo);
  } catch (e) {
    warn(`Could not compare the daily builds: ${(e as Error).message}`);
  }
  // Without a tag, export.yml takes the newest daily itself.
  const exportDaily = mode === 'always' || (mode === 'if-new-daily' && daily.latest !== '' && daily.latest !== daily.current);

  let saved = '';
  try {
    const versions = JSON.parse(readFileSync(new URL('../saved-versions.json', import.meta.url), 'utf8')) as string[];
    const states = versions.map((v): [string, State] => [v, stateOf(repo, releaseName(v)).state]);
    console.log(`Saved versions: ${states.map(([v, s]) => `${v} ${s}`).join(', ')}`);
    const picked = pickSaved(states, () => recentJobs(repo));
    saved = picked.version;
    picked.warnings.forEach(warn);
  } catch (e) {
    warn(`Could not check the saved versions: ${(e as Error).message}`);
  }

  const output = [`export=${exportDaily}`, `tag=${daily.latest}`, `saved=${saved}`];
  const summary = [
    `Newest daily build: \`${daily.latest || 'unknown'}\`  `,
    `Published game data: \`${daily.current}\`  `,
    `Run export: \`${exportDaily}\`  `,
    `Saved version to export: \`${saved || 'none'}\``,
  ];
  console.log([...summary, ...output].join('\n'));
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, output.join('\n') + '\n');
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary.join('\n') + '\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
