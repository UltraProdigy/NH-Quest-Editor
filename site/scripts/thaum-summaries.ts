// Our own short summaries of the Thaumonomicon pages whose texts can't be shown (thaum-summaries.json), the pack's own
// texts that stand in for some of them, and the check that a summary doesn't repeat what it sums up.
// Usage: node scripts/thaum-summaries.ts <thaum-summaries.json> <originals.json>
// originals.json ("KEY#page" -> text) is only ever made and read locally: it prints keys and numbers, never the texts.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Research key -> page number -> text. */
export type ByPage = Record<string, Record<string, string>>;
export interface Summaries {
  /** Our own words. */
  pages: ByPage;
  /** Texts the pack's core mod writes for the game to show in place of the kept-out ones: shown as they are. */
  pack: ByPage;
}

function byPage(v: unknown, what: string): ByPage {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error(`${what} isn't research keys to pages`);
  for (const [key, pages] of Object.entries(v)) {
    if (!pages || typeof pages !== 'object' || Array.isArray(pages)) throw new Error(`${what}: ${key} isn't pages`);
    for (const [n, text] of Object.entries(pages)) {
      if (!/^[1-9]\d{0,3}$/.test(n)) throw new Error(`${what}: ${key} has a page "${n}"`);
      if (typeof text !== 'string' || !text.trim()) throw new Error(`${what}: ${key}#${n} has no text`);
    }
  }
  return v as ByPage;
}

export function readSummaries(raw: unknown): Summaries {
  const o = (raw ?? {}) as { v?: unknown; pages?: unknown; pack?: unknown };
  if (o.v !== 1) throw new Error('the summaries are not of a known version');
  return { pages: byPage(o.pages ?? {}, 'summaries'), pack: byPage(o.pack ?? {}, 'pack texts') };
}

/** The words of a text, without the game's codes. */
export const wordsOf = (s: string) => s.replace(/<IMG>.*?<\/IMG>/gis, ' ').replace(/<[^>]*>/g, ' ').replace(/§./g, '').toLowerCase().match(/[a-z0-9]+(?:'[a-z]+)?/g) ?? [];

const grams = (w: string[], n: number) => new Set(w.slice(0, Math.max(0, w.length - n + 1)).map((_, i) => w.slice(i, i + n).join(' ')));

/** How close a summary is to its source: the longest run of words both share, and the share of its 4-word runs found there. */
export function overlap(summary: string, source: string): { run: number; share: number } {
  const a = wordsOf(summary), b = wordsOf(source);
  let run = 0;
  const prev = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    let diag = 0;
    for (let j = 1; j <= b.length; j++) {
      const up = prev[j];
      prev[j] = a[i - 1] === b[j - 1] ? diag + 1 : 0;
      if (prev[j] > run) run = prev[j];
      diag = up;
    }
  }
  const mine = grams(a, 4), theirs = grams(b, 4);
  const shared = [...mine].filter((g) => theirs.has(g)).length;
  return { run, share: mine.size ? shared / mine.size : 0 };
}

/** Limits: no run of 6 words in common, at most a tenth of its 4-word runs, and clearly shorter. */
export const RUN = 6, SHARE = 0.1, LENGTH = 0.75;

/** Why a summary is too close to its source, or null when it isn't. */
export function tooClose(summary: string, source: string): string | null {
  const { run, share } = overlap(summary, source);
  if (run >= RUN) return `shares ${run} words in a row`;
  if (share > SHARE) return `shares ${Math.round(share * 100)}% of its 4-word runs`;
  if (wordsOf(summary).length > wordsOf(source).length * LENGTH) return 'isn\'t much shorter';
  return null;
}

function main(argv: string[]) {
  const [file, originals] = argv;
  if (!file || !originals) {
    console.error('Usage: node scripts/thaum-summaries.ts <thaum-summaries.json> <originals.json>');
    process.exit(2);
  }
  const { pages } = readSummaries(JSON.parse(readFileSync(resolve(file), 'utf8')));
  const src = JSON.parse(readFileSync(resolve(originals), 'utf8')) as Record<string, string>;
  let bad = 0, n = 0, worst = 0, most = 0;
  for (const [key, list] of Object.entries(pages)) {
    for (const [page, text] of Object.entries(list)) {
      // A summary may stand for the pages after it too: it is checked against them all together.
      const from = Object.keys(src).filter((k) => k.startsWith(`${key}#`)).map((k) => Number(k.slice(key.length + 1))).sort((a, b) => a - b);
      const next = Object.keys(list).map(Number).filter((p) => p > Number(page)).sort((a, b) => a - b)[0] ?? Infinity;
      const covered = from.filter((p) => p >= Number(page) && p < next).map((p) => src[`${key}#${p}`]);
      if (!covered.length) {
        console.log(`${key}#${page}: no original to check against`);
        bad++;
        continue;
      }
      n++;
      const whole = covered.join(' \n ');
      const { run, share } = overlap(text, whole);
      worst = Math.max(worst, run);
      most = Math.max(most, share);
      const why = tooClose(text, whole);
      if (why) {
        console.log(`${key}#${page}: ${why}`);
        bad++;
      }
    }
  }
  console.log(`${n} summaries checked, ${bad} failed; longest shared run ${worst} words, most 4-word runs shared ${Math.round(most * 100)}%`);
  if (bad) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
