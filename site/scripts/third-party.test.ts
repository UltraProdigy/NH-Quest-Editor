// The third-party licence file: every package in the chunks with its licence text, and the notice of the ported mdx-jsx code.
// With BUILD_LOG (the build's chunk report) and SITE_DIST, the real build's file is checked against what its chunks hold.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { noticeText, notices, packageDir } from './third-party.ts';

const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const pkg = JSON.parse(readFileSync(`${root}/package.json`, 'utf8'));
const headed = (text: string, name: string) => text.split('\n').some((l) => l === name || l.startsWith(`${name} `));

test('package directories, scoped, nested and the bundler\'s helpers', () => {
  assert.equal(packageDir('/r/node_modules/micromark/lib/index.js', root), '/r/node_modules/micromark');
  assert.equal(packageDir('/r/node_modules/@scope/pkg/dist/a.js', root), '/r/node_modules/@scope/pkg');
  assert.equal(packageDir('/r/node_modules/a/node_modules/b/x.js', root), '/r/node_modules/a/node_modules/b');
  assert.equal(packageDir(`${root}/src/guide/mdx.ts`, root), null);
  assert.match(packageDir('\0vite/preload-helper.js', root)!, /node_modules\/vite$/);
  assert.equal(packageDir('\0nothing-here/x.js', root), null);
});

test('every dependency and the ported code, each once with its licence', () => {
  const names = Object.keys(pkg.dependencies).filter((n) => n !== '@cloudflare/puppeteer');
  const ids = [...names.flatMap((n) => [`${root}/node_modules/${n}/index.js`, `${root}/node_modules/${n}/lib/other.js`]), '\0vite/preload-helper.js', `${root}/src/guide/mdx.ts`, `${root}/src/main.ts`];
  const all = notices(ids, root), text = noticeText(all);
  for (const n of [...names, 'vite']) {
    assert.equal(all.filter((x) => x.name === n).length, 1, n);
    assert.ok(headed(text, n), n);
    assert.ok(all.find((x) => x.name === n)!.text.length > 100, n);
  }
  const mdx = all.find((x) => x.name === 'src/guide/mdx.ts')!;
  assert.match(mdx.text, /Copyright \(c\) 2020 Titus Wormer <tituswormer@gmail\.com>/);
  assert.match(mdx.text, /Permission is hereby granted/);
  assert.equal(all.at(-1), mdx);
});

test('the built file names every package in the built chunks', { skip: !process.env.BUILD_LOG || !process.env.SITE_DIST }, () => {
  const log = readFileSync(process.env.BUILD_LOG!, 'utf8'), text = readFileSync(`${process.env.SITE_DIST}/third-party.txt`, 'utf8');
  const ids = log.split('\n').filter((l) => l.startsWith('chunk ')).flatMap((l) => l.slice(l.indexOf(']: ') + 3).split(' ')).map((m) => m.replace(/=\d+$/, ''));
  const names = new Set<string>();
  for (const id of ids) {
    const m = id.match(/.*node_modules\/((?:@[^/]+\/)?[^/]+)/) ?? id.match(/^\0(vite|rolldown)\//);
    if (m) names.add(m[1]);
  }
  assert.ok(names.size > 5, `${names.size} packages`);
  for (const n of names) assert.ok(headed(text, n), n);
  if (ids.includes('src/guide/mdx.ts')) assert.match(text, /Titus Wormer[\s\S]*Permission is hereby granted/);
  console.log(`${names.size} packages: ${[...names].sort().join(' ')}`);
});
