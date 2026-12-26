// Patches and zips of changed files for any upstream repo, for pull requests by hand.

import { zipSync, strToU8 } from 'fflate';
import { createTwoFilesPatch } from 'diff';
import { sha1Hex } from '../lib/sha1.ts';

/** Git's id of a file's contents (a blob), so `git apply --3way` can merge with newer files. */
export const blobId = (text: string) => sha1Hex(`blob ${new TextEncoder().encode(text).length}\0${text}`);
export const NO_BLOB = '0'.repeat(40);

/** jsdiff's hunks of one file, 3 lines of context. */
export function hunks(oldText: string, newText: string): string[] {
  const lines = createTwoFilesPatch('a', 'b', oldText, newText, '', '', { context: 3 }).split('\n');
  const first = lines.findIndex((l) => l.startsWith('@@'));
  return first < 0 ? [] : lines.slice(first, lines[lines.length - 1] === '' ? -1 : undefined);
}

export interface RepoBase {
  repo: string;
  /** Tag or commit the base texts come from. */
  ref: string;
  commit?: string;
}

export interface FileChange {
  repo: string;
  path: string;
  /** null: a new file. */
  base: string | null;
  text: string;
}

const real = (c: FileChange[]) => c.filter((f) => f.base !== f.text).sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

/** A git-style patch of one repo's changes. */
export function repoPatch(changes: FileChange[]): string {
  const out: string[] = [];
  for (const f of real(changes)) {
    out.push(`diff --git a/${f.path} b/${f.path}`);
    if (f.base === null) out.push('new file mode 100644', `index ${NO_BLOB}..${blobId(f.text)}`, '--- /dev/null');
    else out.push(`index ${blobId(f.base)}..${blobId(f.text)} 100644`, `--- a/${f.path}`);
    out.push(`+++ b/${f.path}`, ...hunks(f.base ?? '', f.text));
  }
  return out.length ? out.join('\n') + '\n' : '';
}

/** Short name of a repo for file names in the zip (owner kept only when two repos share a name). */
function names(repos: string[]): Map<string, string> {
  const short = (r: string) => r.split('/').pop()!;
  const m = new Map<string, string>();
  for (const r of repos) m.set(r, repos.some((o) => o !== r && short(o) === short(r)) ? r.replace('/', '_') : short(r));
  return m;
}

const STAMP = new Date(1980, 0, 2);

/**
 * One zip for every repo with changes: `<repo>.patch`, the changed and new files at `<repo>/<path>`
 * (with `files`), and BASE.txt with one `repo ref [commit]` line per repo. Same input, same bytes.
 */
export function patchZip(bases: RepoBase[], changes: FileChange[], opts: { files?: boolean } = {}): Uint8Array {
  const byRepo = new Map<string, FileChange[]>();
  for (const c of real(changes)) byRepo.set(c.repo, [...(byRepo.get(c.repo) ?? []), c]);
  const repos = [...byRepo.keys()].sort();
  const missing = repos.filter((r) => !bases.some((b) => b.repo === r));
  if (missing.length) throw new Error(`No base for ${missing.join(', ')}`);
  const name = names(repos);
  const entries: Record<string, [Uint8Array, { mtime: Date }]> = {};
  const add = (p: string, text: string) => (entries[p] = [strToU8(text), { mtime: STAMP }]);
  add('BASE.txt', repos.map((r) => {
    const b = bases.find((x) => x.repo === r)!;
    return [b.repo, b.ref, b.commit].filter(Boolean).join(' ');
  }).join('\n') + (repos.length ? '\n' : ''));
  for (const r of repos) {
    add(`${name.get(r)}.patch`, repoPatch(byRepo.get(r)!));
    if (opts.files) for (const f of byRepo.get(r)!) add(`${name.get(r)}/${f.path}`, f.text);
  }
  const sorted: typeof entries = {};
  for (const k of Object.keys(entries).sort()) sorted[k] = entries[k];
  return zipSync(sorted, { level: 6 });
}
