// Counts the files and bytes of a site build against the Workers static asset limits (100,000 files
// per version, 25 MiB per file) and prints a report with a per-folder breakdown. In GitHub Actions
// the report also goes in the job summary. Exits 1 if the build must not be deployed.
//
// Usage: node scripts/asset-budget.ts [dist dir]

import { appendFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const limits = {
  warnFiles: 75_000,
  failFiles: 90_000,
  maxFiles: 100_000,
  flagBytes: 20 * 1024 * 1024,
  maxBytes: 25 * 1024 * 1024,
};

export interface Budget {
  files: number;
  bytes: number;
  folders: Map<string, { files: number; bytes: number }>;
  large: { path: string; bytes: number }[];
}

// Folders are grouped three levels deep, e.g. data/latest/nei or data/v/2.9.3.
export function folderOf(path: string, depth = 3): string {
  const parts = path.split('/').slice(0, -1);
  return parts.length ? parts.slice(0, depth).join('/') : '(root)';
}

export function measure(dir: string): Budget {
  const b: Budget = { files: 0, bytes: 0, folders: new Map(), large: [] };
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) {
        const size = statSync(p).size;
        const rel = relative(dir, p).split(sep).join('/');
        b.files++;
        b.bytes += size;
        const key = folderOf(rel);
        const f = b.folders.get(key) ?? { files: 0, bytes: 0 };
        f.files++;
        f.bytes += size;
        b.folders.set(key, f);
        if (size > limits.flagBytes) b.large.push({ path: rel, bytes: size });
      }
    }
  };
  walk(dir);
  b.large.sort((a, c) => c.bytes - a.bytes);
  return b;
}

const num = (n: number) => n.toLocaleString('en-US');
export function size(n: number): string {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2)} GiB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MiB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KiB`;
  return `${n} B`;
}

export interface Verdict {
  errors: string[];
  warnings: string[];
}

export function judge(b: Budget): Verdict {
  const v: Verdict = { errors: [], warnings: [] };
  if (b.files > limits.failFiles) {
    v.errors.push(`${num(b.files)} files, over the ${num(limits.failFiles)} guard (Cloudflare's limit is ${num(limits.maxFiles)}).`);
  } else if (b.files >= limits.warnFiles) {
    v.warnings.push(`${num(b.files)} files, past the ${num(limits.warnFiles)} alarm (deploys fail at ${num(limits.failFiles)}).`);
  }
  for (const f of b.large) {
    if (f.bytes > limits.maxBytes) v.errors.push(`${f.path} is ${size(f.bytes)}, over Cloudflare's 25 MiB per file.`);
    else v.warnings.push(`${f.path} is ${size(f.bytes)}, close to Cloudflare's 25 MiB per file.`);
  }
  return v;
}

export function report(b: Budget, v: Verdict): string {
  const status = v.errors.length ? 'FAIL' : v.warnings.length ? 'WARN' : 'OK';
  const lines = [
    `### Static asset budget: ${status}`,
    '',
    `**${num(b.files)}** files (warn ${num(limits.warnFiles)}, fail ${num(limits.failFiles)}, limit ${num(limits.maxFiles)}), **${size(b.bytes)}** in all, ${num(b.large.length)} over 20 MiB.`,
    '',
  ];
  for (const e of v.errors) lines.push(`- :x: ${e}`);
  for (const w of v.warnings) lines.push(`- :warning: ${w}`);
  if (v.errors.length || v.warnings.length) lines.push('');
  lines.push('| Folder | Files | Share | Size |', '|---|--:|--:|--:|');
  const rows = [...b.folders].sort((a, c) => c[1].files - a[1].files || a[0].localeCompare(c[0]));
  for (const [name, f] of rows) {
    const share = b.files ? ((100 * f.files) / b.files).toFixed(1) : '0.0';
    lines.push(`| ${name} | ${num(f.files)} | ${share}% | ${size(f.bytes)} |`);
  }
  return lines.join('\n') + '\n';
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = resolve(process.argv[2] ?? 'dist');
  const b = measure(dir);
  const v = judge(b);
  const text = report(b, v);
  process.stdout.write(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n');
  if (process.env.GITHUB_ACTIONS) {
    for (const e of v.errors) console.log(`::error title=Static asset budget::${e}`);
    for (const w of v.warnings) console.log(`::warning title=Static asset budget::${w}`);
  }
  if (v.errors.length) process.exit(1);
}
