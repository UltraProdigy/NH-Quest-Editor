// Turns the export's books/hee (how the Ender Compendium is laid out, without its texts) and our own hee-summaries.json into
// the site's tab: index.json, previews.json, icons.json and NOTICE.txt.
// Usage: node scripts/build-hee.ts <books/hee dir> <out dir> [--summary]
//        node scripts/build-hee.ts --check <books/hee dir> <the mod's compendium en_US.lang>
// --check says which summaries are too close to the mod's texts. Those are only ever read locally: it prints names and numbers.

import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { firstLine, kb, stackOf, type Ingredient, type Stack } from './book-data.ts';
import { overlap, RUN, SHARE, wordsOf } from './thaum-summaries.ts';
import { FORMAT, readBook, type Page, type Phase } from '../src/hee/model.ts';

export const EXPORT = 'nh-quest-editor.hee-export.v1';
interface RawFragment { id: number; made?: Ingredient; of?: Ingredient[]; gone?: boolean; from?: Ingredient; to?: Ingredient; enhancement?: string; with?: Ingredient; runes?: Ingredient[] }
interface RawObject { key: string; name: string; item: Ingredient; kind?: string; main?: boolean; x?: number; y?: number; same?: string; fragments?: RawFragment[] }
interface Raw { format?: string; heeVersion?: string; phases?: { name: string; item: Ingredient; objects: RawObject[] }[]; apart?: RawObject[]; warnings?: string[] }
export interface Stats { phases: number; pages: number; crafts: number; gone: number; without: string[]; unused: string[]; warnings: string[]; bytes: number }

export const SUMMARIES = join(fileURLToPath(import.meta.url), '..', '..', 'hee-summaries.json');
export function readSummaries(raw: unknown): Record<string, string> {
  const { v, objects } = (raw ?? {}) as { v?: number; objects?: Record<string, string> };
  if (v !== 1 || !objects || Object.values(objects).some((t) => typeof t !== 'string' || !t.trim())) throw new Error('hee-summaries.json is not of a known form.');
  return objects;
}
const readRaw = (src: string): Raw => {
  const raw = JSON.parse(readFileSync(join(src, 'hee.json'), 'utf8')) as Raw;
  if (raw.format !== EXPORT || !raw.phases?.length) throw new Error(`hee.json has an unknown format (${raw.format}).`);
  return raw;
};
const NAMES: Record<string, string> = { HELP: 'About the Compendium', ESSENCE: 'Essence', END_PORTAL: 'End Portal' };
/** Where NEI doesn't have the game's own sign. */
const ITEMS: Record<string, string> = { HELP: 'hardcoreenderexpansion:knowledge_note@0', BIOME_ISLANDS: 'hardcoreenderexpansion:biome_compass@0' };
export const idOf = (key: string) => key.toLowerCase().replace(/_/g, '-');
/** "Biome Island - Infested Forest" is long for a heading. */
const phaseName = (s: string) => s.replace(/^Biome Island - /, '');

export function buildHee(src: string, out: string, words = readSummaries(JSON.parse(readFileSync(SUMMARIES, 'utf8')))): Stats {
  const raw = readRaw(src), pages: Record<string, Page> = {}, left = new Set(Object.keys(words));
  const stats: Stats = { phases: raw.phases!.length, pages: 0, crafts: 0, gone: 0, without: [], unused: [], warnings: [...(raw.warnings ?? [])], bytes: 0 };
  const some = (i: Ingredient | undefined): Stack => stackOf(i ?? null) ?? 'minecraft:stone@0';
  const add = (o: RawObject) => {
    if (o.same) return;
    const text = words[o.key];
    left.delete(o.key);
    const all = o.fragments ?? [], page: Page = { id: idOf(o.key), name: NAMES[o.key] ?? o.name, item: ITEMS[o.key] ?? some(o.item), text: text ?? '', ...(o.kind === 'dummy' || ITEMS[o.key] || o.key === 'ENDER_DRAGON' ? { sign: true } : {}) };
    // A page of enhancements says enough by its list.
    if (!text && !all.some((f) => f.enhancement)) stats.without.push(o.key);
    const crafts = all.filter((f) => f.made && f.of), gone = all.filter((f) => f.gone), turns = all.filter((f) => f.from), enhancements = all.filter((f) => f.enhancement), charms = all.filter((f) => f.runes);
    stats.crafts += crafts.length;
    stats.gone += gone.length;
    if (crafts.length) page.crafts = crafts.map((f) => ({ made: some(f.made), of: f.of!.map(stackOf) }));
    if (gone.length) page.gone = [...new Map(gone.map((f) => [JSON.stringify(f.made), some(f.made)])).values()];
    if (turns.length) page.turns = turns.map((f) => [some(f.from), some(f.to)]);
    if (enhancements.length) page.enhancements = enhancements.map((f) => ({ name: f.enhancement!, with: some(f.with) }));
    if (charms.length) page.charms = charms.map((f) => ({ made: some(f.made), of: f.runes!.filter(Boolean).map(stackOf) }));
    pages[page.id] = page;
  };
  for (const p of raw.phases!) p.objects.forEach(add);
  (raw.apart ?? []).forEach(add);
  const phases = raw.phases!.map((p): Phase => {
    const main = p.objects.find((o) => o.main);
    return {
      name: phaseName(p.name), item: (main && ITEMS[main.key]) ?? some(p.item), ...(main ? { main: idOf(main.same ?? main.key) } : {}),
      spots: p.objects.filter((o) => !o.main && pages[idOf(o.same ?? o.key)]).map((o) => ({
        id: idOf(o.same ?? o.key), x: Math.round((o.x ?? 12) / 12) - 1, y: Math.round((o.y ?? 0) / 12), ...(o.same ? { item: some(o.item) } : {}),
      })),
    };
  });
  stats.pages = Object.keys(pages).length;
  stats.unused = [...left];
  const index = { format: FORMAT, version: raw.heeVersion ?? '', phases, pages, apart: (raw.apart ?? []).map((o) => idOf(o.key)) };
  readBook(index);

  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const save = (name: string, text: string) => {
    writeFileSync(join(out, name), text);
    stats.bytes += Buffer.byteLength(text);
  };
  save('index.json', JSON.stringify(index));
  // For link previews (worker/meta.ts).
  save('previews.json', JSON.stringify({ pages: Object.fromEntries(Object.values(pages).map((p) => [p.id, [p.name, p.text.length > 200 ? `${p.text.slice(0, 200).replace(/\s+\S*$/, '')}...` : p.text]])) }));
  save('icons.json', JSON.stringify(Object.fromEntries(Object.values(pages).flatMap((p) => (typeof p.item === 'string' ? [[p.id, p.item]] : [])))));
  save('NOTICE.txt', [
    `The Ender Compendium is a book of Hardcore Ender Expansion ${raw.heeVersion ?? ''} by chylex: https://github.com/GTNewHorizons/Hardcore-Ender-Expansion`,
    'The mod is all rights reserved. None of its texts or pictures are here: the pages are summaries in our own words, and the',
    'layout, names and recipes are as the game has them. Items look as they do in the site\'s NEI.',
    '',
  ].join('\n'));
  return stats;
}

/** Which summaries are too close to the mod's own text (its lang file), by name. */
export function check(src: string, lang: string, words = readSummaries(JSON.parse(readFileSync(SUMMARIES, 'utf8')))): string[] {
  const said = new Map([...lang.matchAll(/^ec\.reg\.(\d+)=(.*)$/gm)].map((m) => [Number(m[1]), m[2].replace(/\$\w:~?[^:$ ]+:([^$]*)\$/g, '$1').replace(/\$\w:~?/g, '')]));
  const raw = readRaw(src), bad: string[] = [];
  for (const o of [...raw.phases!.flatMap((p) => p.objects), ...(raw.apart ?? [])]) {
    const source = (o.fragments ?? []).filter((f) => Object.keys(f).length === 1).map((f) => said.get(f.id) ?? '').join(' . '), text = words[o.key];
    if (!text || !source) continue;
    const { run, share } = overlap(text, source), n = wordsOf(text).length;
    if (run >= RUN || share > SHARE || (n > 25 && n > wordsOf(source).length)) bad.push(`${o.key}: ${run} words in a row, ${Math.round(share * 100)}% of its 4-word runs, ${n} words for ${wordsOf(source).length}`);
  }
  return bad;
}

export const report = (s: Stats): string => [
  `**Ender Compendium**: ${s.pages} pages in ${s.phases} phases, ${s.crafts} recipes, ${s.gone} the pack changed, ${kb(s.bytes)}`,
  ...(s.without.length ? [`- ${s.without.length} pages without a summary: ${s.without.join(', ')}`] : []),
  ...(s.unused.length ? [`- ${s.unused.length} summaries of pages the game doesn't have: ${s.unused.join(', ')}`] : []),
  ...s.warnings.map((w) => `- ${w}`),
].join('\n');

function main(argv: string[]) {
  const [src, out] = argv.filter((a) => !a.startsWith('--'));
  if (!src || !out) {
    console.error('Usage: node scripts/build-hee.ts <books/hee dir> <out dir> [--summary] | --check <books/hee dir> <en_US.lang>');
    process.exit(2);
  }
  if (argv.includes('--check')) {
    const bad = check(resolve(src), readFileSync(resolve(out), 'utf8'));
    console.log(bad.length ? bad.join('\n') : 'No summary is too close to its source.');
    process.exitCode = bad.length ? 1 : 0;
    return;
  }
  const say = (text: string) => {
    if (argv.includes('--summary') && process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n\n');
  };
  try {
    const s = buildHee(resolve(src), resolve(out)), text = report(s);
    console.log(text);
    for (const w of [...s.warnings, ...s.without.map((k) => `${k} has no summary`)]) console.log(`::warning title=Ender Compendium::${w}`);
    say(text);
  } catch (e) {
    rmSync(resolve(out), { recursive: true, force: true });
    console.error(e);
    console.log(`::error title=Ender Compendium not built::${firstLine(e)}`);
    say(`**Ender Compendium**: not built, so the site has none. ${firstLine(e)}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
