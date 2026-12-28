// The licences of what the built chunks hold, as one text file: npm packages, the bundler's own helpers and notices kept in ported code.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

export interface Notice {
  name: string;
  version?: string;
  license?: string;
  text: string;
}

const LICENSE_FILE = /^(licen[cs]e|copying)(\.|$)/i;
const NOTICE_COMMENT = /\/\*!([\s\S]*?)\*\//g;

/** The package directory a module id is in, `\0vite/...` helpers included. */
export function packageDir(id: string, root: string): string | null {
  if (id.startsWith('\0')) {
    const name = id.slice(1).split(/[/?]/)[0];
    try {
      return dirname(createRequire(join(root, 'package.json')).resolve(`${name}/package.json`));
    } catch {
      return null;
    }
  }
  const at = id.lastIndexOf('/node_modules/');
  if (at < 0) return null;
  const rest = id.slice(at + 14).split('/');
  return id.slice(0, at + 14) + rest.slice(0, rest[0].startsWith('@') ? 2 : 1).join('/');
}

// SPDX texts, for packages that name their licence but ship no licence file.
const SPDX_TEXT: Record<string, string> = {
  MIT: `MIT License

<copyright>

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`,
};

type Named = string | { type?: string };

/** The licence package.json names: `license`, or the old `licenses` list. */
function licenceName(pkg: { license?: Named; licenses?: Named[] }): string | undefined {
  const name = (l?: Named) => (typeof l === 'string' ? l : l?.type);
  return name(pkg.license) ?? (pkg.licenses?.map(name).filter(Boolean).join(' OR ') || undefined);
}

function copyright(dir: string, files: string[], author?: string | { name?: string }): string {
  const readme = files.find((f) => /^readme(\.|$)/i.test(f));
  const lines = readme ? readFileSync(join(dir, readme), 'utf8').split('\n').filter((l) => /^\s*copyright\b/i.test(l)).map((l) => l.trim()) : [];
  if (lines.length) return lines.join('\n');
  const who = typeof author === 'string' ? author : author?.name;
  return who ? `Copyright (c) ${who}` : '';
}

function fromPackage(dir: string): Notice {
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const files = readdirSync(dir), license = licenceName(pkg);
  const file = files.find((f) => LICENSE_FILE.test(f));
  if (file) return { name: pkg.name, version: pkg.version, license, text: readFileSync(join(dir, file), 'utf8').trim() };
  if (!license) throw new Error(`${pkg.name}: no licence file and no licence named`);
  const spdx = SPDX_TEXT[license];
  if (!spdx) throw new Error(`${pkg.name}: no licence file and no text for ${license}`);
  return { name: pkg.name, version: pkg.version, license, text: spdx.replace('<copyright>', copyright(dir, files, pkg.author)).replace(/\n{3,}/g, '\n\n') };
}

function fromSource(id: string, root: string): Notice[] {
  if (!id.startsWith('/') || !existsSync(id)) return [];
  const name = id.startsWith(root) ? id.slice(root.length + 1) : id;
  return [...readFileSync(id, 'utf8').matchAll(NOTICE_COMMENT)].map((m) => ({ name, text: m[1].trim() }));
}

/** Every package and ported notice behind the given module ids, packages first, each once. */
export function notices(ids: Iterable<string>, root: string): Notice[] {
  const packages = new Map<string, Notice>(), ported: Notice[] = [];
  for (const id of ids) {
    const dir = packageDir(id, root);
    if (dir) {
      if (!packages.has(dir)) packages.set(dir, fromPackage(dir));
    } else ported.push(...fromSource(id.split('?')[0], root));
  }
  const byName = [...packages.values()].sort((a, b) => a.name.localeCompare(b.name) || (a.version ?? '').localeCompare(b.version ?? ''));
  return [...byName, ...ported];
}

export function noticeText(all: Notice[]): string {
  const rule = '-'.repeat(72);
  return all.map((n) => `${rule}\n${n.name}${n.version ? ` ${n.version}` : ''}${n.license ? ` (${n.license})` : ''}\n${rule}\n\n${n.text}\n`).join('\n');
}

interface Chunk {
  type: string;
  modules?: Record<string, { renderedLength: number }>;
}

/** The translations' notice, when the build has them (data/latest/lang/index.json, scripts/build-lang.ts). */
export function langNotices(indexFile: string): Notice[] {
  if (!existsSync(indexFile)) return [];
  const { credit: c } = JSON.parse(readFileSync(indexFile, 'utf8')) as { credit: { name: string; url: string; by: string; byUrl: string; license: string; licenseUrl: string } };
  return [{
    name: c.name,
    license: c.license,
    text: `The translated names and texts, as the game shows them: ${c.url}, by ${c.by} (${c.byUrl}).\n\n${
      c.license === 'GPL-3.0' ? readFileSync(new URL('gpl-3.0.txt', import.meta.url), 'utf8').trimEnd() : `Licence: ${c.licenseUrl}`
    }`,
  }];
}

/** Vite plugin: writes `fileName` next to the built site; `data` adds notices for the data it ships. */
export const thirdParty = (root: string, fileName = 'third-party.txt', data: () => Notice[] = () => []) => ({
  name: 'third-party',
  apply: 'build' as const,
  generateBundle(this: { emitFile(f: { type: 'asset'; fileName: string; source: string }): void }, _: unknown, bundle: Record<string, Chunk>) {
    const ids = Object.values(bundle).flatMap((c) => (c.type === 'chunk' && c.modules ? Object.entries(c.modules).filter(([, m]) => m.renderedLength > 0).map(([id]) => id) : []));
    this.emitFile({ type: 'asset', fileName, source: noticeText([...notices(ids, root), ...data()]) });
  },
});
