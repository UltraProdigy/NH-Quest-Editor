// Picks the Worker a deploy goes to from the branch alone, so the same files are right on master and on dev.
// Usage: node scripts/deploy-target.ts <dist dir>   (reads GITHUB_REF; prints "env=<wrangler environment>")

import { appendFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const isProduction = (ref = process.env.GITHUB_REF) => ref === 'refs/heads/master';

/** Wrangler's --env: '' is the top level of wrangler.jsonc (production). Any other branch than these two throws. */
export function targetOf(ref: string | undefined): { env: string; worker: string } {
  if (ref === 'refs/heads/master') return { env: '', worker: 'nh-quest-editor' };
  if (ref === 'refs/heads/dev') return { env: 'dev', worker: 'nh-quest-editor-dev' };
  throw new Error(`${ref || 'no branch'} doesn't deploy anywhere; only master and dev do`);
}

/** Keeps search engines off the dev site's files; worker/index.ts does the same for the pages. */
const NOINDEX = '\n/*\n  X-Robots-Tag: noindex\n';

export function prepare(ref: string | undefined, dist: string) {
  const target = targetOf(ref);
  if (target.env) appendFileSync(join(dist, '_headers'), NOINDEX);
  return target;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { env, worker } = prepare(process.env.GITHUB_REF, resolve(process.argv[2] ?? 'dist'));
    console.log(`Deploying to ${worker}`);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `env=${env}\n`);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `Deploying to \`${worker}\`\n\n`);
  } catch (e) {
    console.log(`::error title=Deploy target::${(e as Error).message}`);
    process.exit(1);
  }
}
