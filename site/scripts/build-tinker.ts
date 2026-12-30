// Turns the export's books/tinker (the Tinkers' Construct manuals as the game opens them) into the site's tab: index.json,
// the game's pictures and those of tools under the names the export gave them, and NOTICE.txt. The books and their pages
// stay in the export's order, which the translations go by (build-lang.ts).
// With an NEI dir, the items on the pages are checked against NEI's.
// Usage: node scripts/build-tinker.ts <books/tinker dir> <out dir> [--nei <nei dir>] [--summary]

import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { firstLine, kb, keyOf } from './book-data.ts';
import { FORMAT, itemOf, nameOf, readShelf, subjectOf, type Page, type Stack } from '../src/tinkers/model.ts';

export const EXPORT = 'nh-quest-editor.tinker-export.v1';
const LGPL3 = { license: 'LGPL-3.0', licenseUrl: 'https://www.gnu.org/licenses/lgpl-3.0.html' };
const SOURCES = [
  { name: 'Tinkers\' Construct', author: 'mDiyo and the Slime Knights', ...LGPL3, url: 'https://github.com/GTNewHorizons/TinkersConstruct' },
  { name: 'New Horizons Core Mod', author: 'the GTNH team (the texts of five manuals)', license: 'GPL-3.0', licenseUrl: 'https://www.gnu.org/licenses/gpl-3.0.html', url: 'https://github.com/GTNewHorizons/NewHorizonsCoreMod' },
  { name: 'Twilight Forest', author: 'Benimatic and its contributors (Twilight Materials)', license: 'LGPL-2.1', licenseUrl: 'https://www.gnu.org/licenses/old-licenses/lgpl-2.1.html', url: 'https://github.com/GTNewHorizons/twilightforest' },
  { name: 'Mantle', author: 'mDiyo, Sunstrike and progWML6 (the open book)', license: 'MIT', licenseUrl: 'https://github.com/GTNewHorizons/Mantle#licenses', url: 'https://github.com/GTNewHorizons/Mantle' },
];

export interface Stats {
  books: Record<string, number>; pages: number; types: Record<string, number>; blank: number; missingItems: string[]; missingFiles: string[]; warnings: string[]; bytes: number;
}

/** The game's books write a line break as "\n" in full. */
export const lineBreaks = (s: string) => s.replace(/\r\n?/g, '\n').replace(/\\n/g, '\n');

type Raw = Record<string, unknown>;
/** The export's tree as the site has it: a text for each {lang, text}, a stack as the other books' for each item. */
export function plainTree(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(plainTree);
  if (!v || typeof v !== 'object') return v;
  const o = v as Raw;
  if (typeof o.item === 'string') {
    const key = keyOf(o as { item: string; nbt?: string }), n = typeof o.n === 'number' && o.n !== 1 ? { n: o.n } : {};
    const own = { ...(typeof o.name === 'string' ? { name: o.name } : {}), ...(typeof o.icon === 'string' ? { icon: o.icon } : {}) };
    return Object.keys(own).length || 'n' in n ? { item: key, ...n, ...own } : key;
  }
  if (typeof o.text === 'string' && Object.keys(o).every((k) => k === 'text' || k === 'lang')) return lineBreaks(o.text);
  // BookStacks' mark of what it couldn't name.
  if ('unresolved' in o) return null;
  return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, plainTree(x)]));
}

const FILE = /^(icons|pictures)\/[0-9a-f]{20}\.png$/;
const stacksOf = (p: Page): NonNullable<Stack>[] => [p.icon, p.main, p.shard, p.rod, p.fuel, ...(p.recipe ?? []), ...(p.rows ?? []).map((r) => r.icon), ...(p.steps ?? []).flatMap((s) => [s.tool, ...s.recipe])].filter((s): s is NonNullable<Stack> => !!s);

export function buildTinker(src: string, out: string, nei?: string): Stats {
  const raw = JSON.parse(readFileSync(join(src, 'tinker.json'), 'utf8')) as Raw & { format?: string; books?: unknown[]; warnings?: string[] };
  if (raw.format !== EXPORT || !Array.isArray(raw.books) || !raw.books.length) throw new Error(`tinker.json has an unknown format (${raw.format}).`);
  const twilight = raw.books.some((b) => (b as Raw).key === 'twilight'), sources = SOURCES.filter((s) => twilight || s.name !== 'Twilight Forest');
  const index = { format: FORMAT, books: plainTree(raw.books), words: plainTree(raw.words ?? {}), gui: { ...(raw.gui as Record<string, string>) }, sources };
  const shelf = readShelf(index);
  const stats: Stats = { books: {}, pages: 0, types: {}, blank: 0, missingItems: [], missingFiles: [], warnings: [...(raw.warnings ?? [])], bytes: 0 };

  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const taken = new Set<string>();
  /** Copies a file of the export's; false when it isn't there. */
  const take = (file: string) => {
    if (taken.has(file)) return true;
    const from = join(src, file);
    if (!FILE.test(file) || !existsSync(from)) {
      if (!stats.missingFiles.includes(file)) stats.missingFiles.push(file);
      return false;
    }
    const to = join(out, file);
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(from, to);
    taken.add(file);
    stats.bytes += statSync(to).size;
    return true;
  };
  const known = nei && existsSync(join(nei, 'items.json')) ? new Set((JSON.parse(readFileSync(join(nei, 'items.json'), 'utf8')) as { keys: string[] }).keys.map((k) => k.toLowerCase().replace(/#.*$/, '').replace(/@0$/, ''))) : null;
  for (const [name, file] of Object.entries(shelf.gui)) if (!take(file)) delete shelf.gui[name];
  for (const book of shelf.books) {
    stats.books[book.key] = book.pages.length;
    for (const p of book.pages) {
      stats.pages++;
      stats.types[p.type] = (stats.types[p.type] ?? 0) + 1;
      if (p.type === 'blank') stats.blank++;
      if (p.picture && !take(p.picture)) delete p.picture;
      for (const s of stacksOf(p)) {
        const key = itemOf(s)!.replace(/#.*$/, '').replace(/@0$/, '');
        if (typeof s === 'object' && s.icon && !take(s.icon)) delete s.icon;
        if (known && !key.endsWith('@32767') && !known.has(key) && !(typeof s === 'object' && s.icon) && !stats.missingItems.includes(key)) stats.missingItems.push(key);
      }
    }
  }
  const save = (name: string, text: string) => {
    writeFileSync(join(out, name), text);
    stats.bytes += Buffer.byteLength(text);
  };
  save('index.json', JSON.stringify(index));

  // For link previews (worker/meta.ts): the books' names, each page's name and the start of its text, and its item.
  const start = (p: Page) => {
    const text = [p.title ? p.text : '', p.use, p.title ? '' : p.text, ...(p.rows ?? []).map((r) => r.text)].filter(Boolean).join(' ').replace(/§./g, '').replace(/\s+/g, ' ').trim();
    return text.length > 200 ? `${text.slice(0, 200).replace(/\s+\S*$/, '')}...` : text;
  };
  const pages: Record<string, [string, string]> = {}, icons: Record<string, string> = {};
  for (const b of shelf.books) {
    const own = itemOf(b.item);
    if (own) icons[b.key] = own;
    b.pages.forEach((p, i) => {
      const at = `${b.key}/${i + 1}`, name = nameOf(p), item = itemOf(subjectOf(p)) ?? own;
      if (name) pages[at] = [name, start(p)];
      if (name && item) icons[at] = item;
    });
  }
  save('previews.json', JSON.stringify({ books: Object.fromEntries(shelf.books.map((b) => [b.key, b.name])), pages }));
  save('icons.json', JSON.stringify(icons));
  save('NOTICE.txt', [
    'The texts and pictures of these manuals are from',
    ...sources.map((s) => `- ${s.name} by ${s.author}, under the ${s.license} license: ${s.url}`),
    `The versions: Tinkers' Construct ${raw.tinkersVersion ?? '?'}${twilight ? `, Twilight Forest ${raw.twilightVersion ?? '?'}` : ''}.`,
    'Changed: the books stand on one shelf, texts that ran over others make room for themselves, and items are links to the site\'s NEI pages.',
    '',
  ].join('\n'));
  return stats;
}

const some = (list: string[]) => `${list.slice(0, 20).join(', ')}${list.length > 20 ? ` and ${list.length - 20} more` : ''}`;
export const report = (s: Stats): string => [
  `**Tinkers' Construct manuals**: ${s.pages} pages (${Object.entries(s.books).map(([k, n]) => `${k} ${n}`).join(', ')}), ${kb(s.bytes)}`,
  `- Pages by kind: ${Object.entries(s.types).map(([k, n]) => `${n} ${k}`).join(', ')}`,
  ...(s.missingItems.length ? [`- ${s.missingItems.length} items NEI doesn't have: ${some(s.missingItems)}`] : []),
  ...(s.missingFiles.length ? [`- ${s.missingFiles.length} pictures not in the export: ${some(s.missingFiles)}`] : []),
  ...s.warnings.map((w) => `- ${w}`),
].join('\n');

function main(argv: string[]) {
  const nei = argv.includes('--nei') ? argv[argv.indexOf('--nei') + 1] : undefined;
  const [src, out] = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--nei');
  if (!src || !out) {
    console.error('Usage: node scripts/build-tinker.ts <books/tinker dir> <out dir> [--nei <nei dir>] [--summary]');
    process.exit(2);
  }
  const say = (text: string) => {
    if (argv.includes('--summary') && process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n\n');
  };
  try {
    const s = buildTinker(resolve(src), resolve(out), nei && resolve(nei)), text = report(s);
    console.log(text);
    for (const w of s.warnings) console.log(`::warning title=Tinkers' Construct manuals::${w}`);
    say(text);
  } catch (e) {
    rmSync(resolve(out), { recursive: true, force: true });
    console.error(e);
    console.log(`::error title=Tinkers' Construct manuals not built::${firstLine(e)}`);
    say(`**Tinkers' Construct manuals**: not built, so the site has none. ${firstLine(e)}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
