// Turns the export's books/opencomputers (the Markdown pages of the OpenComputers manual, with Computronics') into the
// site's tab: index.json, index.<language>.json with the pages of another language, the pictures under the names the
// export gave them, previews.json, icons.json and NOTICE.txt.
// Usage: node scripts/build-opencomputers.ts <books/opencomputers dir> <out dir> [--nei <nei dir>] [--summary]

import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { firstLine, kb, keyOf } from './book-data.ts';
import { FORMAT, HOME, plainText, readBook, type Page, type Tab } from '../src/opencomputers/model.ts';

export const EXPORT = 'nh-quest-editor.opencomputers-export.v1';
const MIT = { license: 'MIT' };
const SOURCES = [
  { name: 'OpenComputers', author: 'Florian "Sangar" Nücke and its contributors', ...MIT, licenseUrl: 'https://github.com/GTNewHorizons/OpenComputers/blob/master/LICENSE', url: 'https://github.com/GTNewHorizons/OpenComputers' },
  { name: 'Computronics', author: 'Vexatos and asie (its own pages)', ...MIT, licenseUrl: 'https://github.com/GTNewHorizons/Computronics/blob/master/LICENSE.txt', url: 'https://github.com/GTNewHorizons/Computronics' },
];
/** The game's tabs: their words, their page, and what stands on them. */
const TABS = [
  { word: 'oc:gui.Manual.Home', name: 'Home', page: HOME, art: 'opencomputers:textures/gui/manual_home.png' },
  { word: 'oc:gui.Manual.Blocks', name: 'OpenComputers Blocks', page: 'block/index', ore: 'oc:case1' },
  { word: 'oc:gui.Manual.Items', name: 'OpenComputers Items', page: 'item/index', ore: 'oc:cpu1' },
  { word: 'tooltip.computronics.manual.oc.tab.blocks', name: 'Computronics: Blocks', page: 'computronics/block/index', item: 'computronics:computronics.tapereader' },
  { word: 'tooltip.computronics.manual.oc.tab.items', name: 'Computronics: Items', page: 'computronics/item/index', art: 'computronics:textures/items/tape_steel.png' },
];
/** The items of OpenComputers whose page the game doesn't open. */
const NO_PAGE = new Set(['debugger', 'chipDiamond', 'endstone', 'nuggetIron']);

interface Raw {
  format?: string; openComputersVersion?: string; computronicsVersion?: string;
  pages?: Record<string, Record<string, string>>; words?: Record<string, Record<string, string>>;
  items?: Record<string, { item: string; nbt?: string }>; pictures?: Record<string, string>; gui?: Record<string, string>; warnings?: string[];
}
export interface Stats { pages: number; goes: number; items: number; locales: Record<string, number>; deadLinks: string[]; missing: string[]; missingItems: string[]; warnings: string[]; bytes: number }

const REDIRECT = /^#redirect\s+(\S+)/i;
/** Where a link on a page leads, as an address without ".md"; null for one out of the manual. */
export function linkFrom(page: string, link: string): string | null {
  const own = page.startsWith('computronics/');
  const said = link.trim().replace(/#.*$/, '');
  if (!/\.md$/.test(said)) return null;
  // "/%LANGUAGE%/item/x.md" is OpenComputers' own page from anywhere.
  if (said.startsWith('/')) return said.replace(/^\//, '').replace(/^(computronics\/)?%LANGUAGE%\//, '$1').replace(/\.md$/, '');
  const to = posix.normalize(posix.join(posix.dirname(own ? page.slice('computronics/'.length) : page), said)).replace(/\.md$/, '');
  return to.startsWith('..') ? null : own ? `computronics/${to}` : to;
}

const PNG = /^pictures\/[0-9a-f]{20}\.png$/;

export function buildOpenComputers(src: string, out: string, nei?: string): Stats {
  const raw = JSON.parse(readFileSync(join(src, 'oc.json'), 'utf8')) as Raw;
  const english = raw.pages?.en_US;
  if (raw.format !== EXPORT || !english?.[HOME]) throw new Error(`oc.json has an unknown format (${raw.format}).`);
  const stats: Stats = { pages: 0, goes: 0, items: 0, locales: {}, deadLinks: [], missing: [], missingItems: [], warnings: [...(raw.warnings ?? [])], bytes: 0 };
  const known = nei && existsSync(join(nei, 'items.json')) ? new Set((JSON.parse(readFileSync(join(nei, 'items.json'), 'utf8')) as { keys: string[] }).keys.map((k) => k.toLowerCase().replace(/#.*$/, '').replace(/@0$/, ''))) : null;
  const plain = (key: string) => key.toLowerCase().replace(/#.*$/, '').replace(/@0$/, '');
  const add = (list: string[], what: string) => void (list.includes(what) || list.push(what));

  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const sizes = new Map<string, [number, number] | null>();
  /** Copies a picture of the export's; its size, or null when it isn't there. */
  const take = (file: string | undefined): [number, number] | null => {
    if (!file) return null;
    if (!sizes.has(file)) {
      const from = join(src, file), png = PNG.test(file) && existsSync(from) ? readFileSync(from) : null;
      if (png && png.length > 24 && png.readUInt32BE(12) === 0x49484452) {
        const to = join(out, file);
        mkdirSync(dirname(to), { recursive: true });
        copyFileSync(from, to);
        stats.bytes += statSync(to).size;
        sizes.set(file, [png.readUInt32BE(16), png.readUInt32BE(20)]);
      } else sizes.set(file, null);
    }
    return sizes.get(file)!;
  };
  const oreKey = (name: string) => {
    const at = raw.items && Object.hasOwn(raw.items, name) ? raw.items[name] : null;
    return at?.item ? keyOf(at) : null;
  };

  const goes: Record<string, string> = {};
  for (const [page, text] of Object.entries(english)) {
    const to = REDIRECT.exec(text)?.[1];
    if (to) goes[page] = linkFrom(page, to) ?? HOME;
  }
  for (const page of Object.keys(goes)) {
    const seen = new Set([page]);
    while (Object.hasOwn(goes, goes[page]) && !seen.has(goes[page])) {
      seen.add(goes[page]);
      goes[page] = goes[goes[page]];
    }
    // One that leads nowhere, or round in a ring.
    if (!Object.hasOwn(english, goes[page]) || Object.hasOwn(goes, goes[page])) delete goes[page];
  }
  const real = (page: string | null) => {
    const to = page && Object.hasOwn(goes, page) ? goes[page] : page;
    return to && Object.hasOwn(english, to) && !REDIRECT.test(english[to]) ? to : null;
  };

  // Computronics' pages may name its items as newer versions do: oc_parts for computronics.ocParts.
  const squash = (key: string) => key.replace(/^computronics:(computronics\.)?/, 'computronics:').replace(/_/g, '');
  const squashed = new Map([...(known ?? [])].filter((k) => k.startsWith('computronics:')).map((k) => [squash(k), k]));
  /** What a page's picture shows; "missing:" where the game shows that too. */
  const pictureOf = (said: string): string => {
    const [, kind, id] = /^(oredict|item|block):(.+)$/.exec(said) ?? [];
    if (kind) {
      const said = kind === 'oredict' ? oreKey(id) : id.toLowerCase(), key = said && kind !== 'oredict' ? (squashed.get(squash(plain(said))) ?? said) : said;
      return key && (kind === 'oredict' || !known || known.has(plain(key))) ? `item:${key.replace(/ /g, '')}` : 'missing:';
    }
    const file = raw.pictures?.[said.replace(/^(\w+):\//, '$1:')], size = take(file);
    return size ? `picture:${file}:${size[0]}:${size[1]}` : 'missing:';
  };
  const read = (page: string, text: string, like?: Page): Page => {
    const shown = like ? [...like.text.matchAll(/!\[[^[]*\]\(([^)]+)\)/g)].map((m) => m[1]) : [];
    let n = 0;
    // What stands in code stays as it is.
    const said = text.replace(/\r/g, '').trimEnd().split('\n').map((line) => line.split(/(`.*?`)/).map((part, i) => (i % 2 ? part : part.replace(/(!?)\[([^[]*)\]\(([^)]+)\)/g, (_, image: string, name: string, to: string) => {
      if (image) {
        const own = pictureOf(to), at = n++;
        // A translation may be older or newer than the mod and name an item otherwise.
        const of = own === 'missing:' && shown[at] ? shown[at] : own;
        if (of === 'missing:') add(stats.missing, `${page}: ${to}`);
        return `![${name}](${of})`;
      }
      if (/^https?:\/\//.test(to)) return `[${name}](${to})`;
      const at = real(linkFrom(page, to));
      if (!at) add(stats.deadLinks, `${page}: ${to}`);
      return `[${name}](${at ? `/${at}` : '!'})`;
    }))).join('')).join('\n');
    const title = /^#+\s+(.+)$/m.exec(said)?.[1].replace(/[*_`]/g, '').trim();
    return { title: title || like?.title || page.split('/').pop()!, text: said };
  };

  const pages: Record<string, Page> = {};
  for (const [page, text] of Object.entries(english)) if (!REDIRECT.test(text)) pages[page] = read(page, text);
  stats.pages = Object.keys(pages).length;
  stats.goes = Object.keys(goes).length;

  // The page of each item: OpenComputers names both alike, and Computronics' pages show theirs first.
  const items: Record<string, string> = {};
  for (const name of Object.keys(raw.items ?? {})) {
    const own = name.startsWith('oc:') ? name.slice(3) : '', key = oreKey(name);
    const page = own && !NO_PAGE.has(own) ? (real(`block/${own}`) ?? real(`item/${own}`)) : null;
    if (!page || !key) continue;
    items[plain(key)] ??= page;
    if (known && !known.has(plain(key))) add(stats.missingItems, plain(key));
  }
  const first: Record<string, string> = {};
  for (const [page, { text }] of Object.entries(pages)) {
    const item = /!\[[^[]*\]\(item:([^)]+)\)/.exec(text)?.[1];
    if (!item) continue;
    first[page] = item;
    if (page.startsWith('computronics/')) items[plain(item)] ??= page;
  }
  stats.items = Object.keys(items).length;

  const gui: Record<string, string> = {};
  for (const [name, file] of Object.entries(raw.gui ?? {})) if (take(file)) gui[name] = file;
  const tabsIn = (language: string): Tab[] => TABS.filter((t) => pages[t.page]).map((t) => {
    const item = t.ore ? oreKey(t.ore) : t.item;
    return { name: raw.words?.[language]?.[t.word] || raw.words?.en_US?.[t.word] || t.name, page: t.page, ...(item ? { item } : {}), ...(t.art ? { art: t.art } : {}) };
  });
  const save = (name: string, text: string) => {
    writeFileSync(join(out, name), text);
    stats.bytes += Buffer.byteLength(text);
  };
  for (const [language, all] of Object.entries(raw.pages!)) {
    if (language === 'en_US' || !/^[a-z]{2}_[A-Z]{2}$/.test(language)) continue;
    const own: Record<string, Page> = {};
    for (const [page, text] of Object.entries(all)) if (pages[page] && !REDIRECT.test(text)) own[page] = read(page, text, pages[page]);
    stats.locales[language] = Object.keys(own).length;
    save(`index.${language}.json`, JSON.stringify({ tabs: tabsIn(language), pages: own }));
  }
  const sources = SOURCES.filter((s) => s.name !== 'Computronics' || Object.keys(pages).some((p) => p.startsWith('computronics/')));
  const index = { format: FORMAT, locales: Object.keys(stats.locales), tabs: tabsIn('en_US'), gui, pages, goes, items, sources };
  readBook(index);
  save('index.json', JSON.stringify(index));

  // For link previews (worker/meta.ts): each page's name, the start of its text, and its item.
  const start = (text: string) => {
    const said = plainText(text);
    return said.length > 200 ? `${said.slice(0, 200).replace(/\s+\S*$/, '')}...` : said;
  };
  save('previews.json', JSON.stringify({ pages: Object.fromEntries(Object.entries(pages).map(([p, { title, text }]) => [p, [title, start(text)]])) }));
  save('icons.json', JSON.stringify(first));
  save('NOTICE.txt', [
    'The texts, translations and pictures of this manual are from',
    ...sources.map((s) => `- ${s.name} by ${s.author}, under the ${s.license} license: ${s.url}`),
    `The versions: OpenComputers ${raw.openComputersVersion ?? '?'}, Computronics ${raw.computronicsVersion ?? '?'}.`,
    'Changed: the window is stretched to fit, and items are links to the site\'s NEI pages.',
    '',
    'Copyright (c) 2013-2015 Florian "Sangar" Nücke',
    'Copyright (c) Vexatos',
    '',
    ...LICENSE,
    '',
  ].join('\n'));
  return stats;
}

const LICENSE = [
  'Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:',
  '',
  'The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.',
  '',
  'THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.',
];

const some = (list: string[]) => `${list.slice(0, 20).join(', ')}${list.length > 20 ? ` and ${list.length - 20} more` : ''}`;
export const report = (s: Stats): string => [
  `**OpenComputers manual**: ${s.pages} pages, ${s.goes} that lead to another, ${s.items} items with a page, ${kb(s.bytes)}`,
  ...(Object.keys(s.locales).length ? [`- Translated by the mods: ${Object.entries(s.locales).map(([k, n]) => `${k} ${n}`).join(', ')}`] : []),
  ...(s.deadLinks.length ? [`- ${s.deadLinks.length} links that lead nowhere: ${some(s.deadLinks)}`] : []),
  ...(s.missing.length ? [`- ${s.missing.length} pictures the game doesn't have either: ${some(s.missing)}`] : []),
  ...(s.missingItems.length ? [`- ${s.missingItems.length} items NEI doesn't have: ${some(s.missingItems)}`] : []),
  ...s.warnings.map((w) => `- ${w}`),
].join('\n');

function main(argv: string[]) {
  const nei = argv.includes('--nei') ? argv[argv.indexOf('--nei') + 1] : undefined;
  const [src, out] = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--nei');
  if (!src || !out) {
    console.error('Usage: node scripts/build-opencomputers.ts <books/opencomputers dir> <out dir> [--nei <nei dir>] [--summary]');
    process.exit(2);
  }
  const say = (text: string) => {
    if (argv.includes('--summary') && process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n\n');
  };
  try {
    const s = buildOpenComputers(resolve(src), resolve(out), nei && resolve(nei)), text = report(s);
    console.log(text);
    for (const w of s.warnings) console.log(`::warning title=OpenComputers manual::${w}`);
    say(text);
  } catch (e) {
    rmSync(resolve(out), { recursive: true, force: true });
    console.error(e);
    console.log(`::error title=OpenComputers manual not built::${firstLine(e)}`);
    say(`**OpenComputers manual**: not built, so the site has none. ${firstLine(e)}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
