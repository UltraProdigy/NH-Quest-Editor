// The third-party licence file: every package in the chunks with its licence text, the notice of the ported mdx-jsx code and the translations'.
// With BUILD_LOG (the build's chunk report) and SITE_DIST, the real build's file is checked against what its chunks hold.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { langNotices, noticeText, notices, packageDir } from './third-party.ts';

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

test('the translations get a notice only when the build has them', () => {
  const dir = mkdtempSync(join(tmpdir(), 'third-party-'));
  assert.deepEqual(langNotices(join(dir, 'index.json')), []);
  writeFileSync(join(dir, 'index.json'), JSON.stringify({ credit: { name: 'GTNH-Translations', url: 'https://github.com/GTNewHorizons/GTNH-Translations', by: 'its translators on ParaTranz', byUrl: 'https://paratranz.cn', license: 'GPL-3.0', licenseUrl: 'https://www.gnu.org/licenses/gpl-3.0.html' } }));
  const text = noticeText(langNotices(join(dir, 'index.json')));
  assert.ok(headed(text, 'GTNH-Translations'));
  assert.match(text, /GTNH-Translations \(GPL-3\.0\)[\s\S]*paratranz\.cn[\s\S]*GNU GENERAL PUBLIC LICENSE\s+Version 3, 29 June 2007[\s\S]*END OF TERMS AND CONDITIONS/);
  rmSync(dir, { recursive: true });
});

function fixture(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'third-party-')), pkgDir = join(dir, 'node_modules', 'p');
  mkdirSync(pkgDir, { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(pkgDir, name), text);
  return dir;
}

test('licence files under other names, and the SPDX text when a package ships none', (t) => {
  const run = (files: Record<string, string>) => {
    const dir = fixture(files);
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    return () => notices([join(dir, 'node_modules/p/index.js')], root)[0];
  };
  const pj = (o: object) => JSON.stringify({ name: 'p', version: '1.0.0', ...o });
  assert.equal(run({ 'package.json': pj({ license: 'ISC' }), 'LICENCE.md': 'ISC text' })().text, 'ISC text');
  assert.equal(run({ 'package.json': pj({ license: 'MIT' }), 'COPYING': 'copying text' })().text, 'copying text');
  // like format 0.2.2: the old licenses list, the copyright only in the readme
  const format = run({ 'package.json': pj({ licenses: [{ type: 'MIT', url: 'http://sjs.mit-license.org' }] }), 'Readme.md': 'License\n=======\n\nCopyright 2010 - 2014 Sami Samhuri sami@samhuri.net\n\n[MIT license](http://sjs.mit-license.org)\n' })();
  assert.equal(format.license, 'MIT');
  assert.match(format.text, /^MIT License\n\nCopyright 2010 - 2014 Sami Samhuri sami@samhuri\.net\n\nPermission is hereby granted/);
  assert.match(run({ 'package.json': pj({ license: 'MIT', author: { name: 'A B' } }) })().text, /^MIT License\n\nCopyright \(c\) A B\n\nPermission/);
  assert.throws(run({ 'package.json': pj({}) }), /p: no licence file and no licence named/);
  assert.throws(run({ 'package.json': pj({ license: 'WTFPL' }) }), /p: no licence file and no text for WTFPL/);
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
  assert.equal(headed(text, 'GTNH-Translations'), existsSync(`${process.env.SITE_DIST}/data/latest/lang/index.json`));
  assert.equal(/GNU GENERAL PUBLIC LICENSE\s+Version 3/.test(text), headed(text, 'GTNH-Translations'));
  console.log(`${names.size} packages: ${[...names].sort().join(' ')}`);
});
