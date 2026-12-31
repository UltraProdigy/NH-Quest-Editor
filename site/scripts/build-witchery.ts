// Turns the export's books/witchery (what Witchery's books list, without their texts) and our own witchery-summaries.json into
// the site's tab: index.json, previews.json, icons.json and NOTICE.txt.
// Usage: node scripts/build-witchery.ts <books/witchery dir> <out dir> [--summary]
//        node scripts/build-witchery.ts --check <books/witchery dir> <the mod's en_US.lang>
// --check says which summaries are too close to the mod's texts. Those are only ever read locally: it prints names and numbers.

import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { firstLine, kb, stackOf, type Ingredient, type Stack } from './book-data.ts';
import { overlap, RUN, SHARE, wordsOf } from './thaum-summaries.ts';
import { FORMAT, readShelf, type Craft, type Page, type Ring, type Shelved, type Way } from '../src/witchery/model.ts';

export const EXPORT = 'nh-quest-editor.witchery-export.v1';
interface Need { items?: Ingredient[]; optional?: boolean; mob?: string; power?: number; ticks?: number }
interface RawPage { book: string; key: string; name?: string; next?: string; parts: [tag: string, value: string][] }
interface Raw {
  format?: string; witcheryVersion?: string; warnings?: string[];
  distilling: { of: Ingredient[]; jars: number; made: Ingredient[] }[];
  rites: { key: string; name: string; circles: { glyphs: number; ritual: number; otherwhere: number; infernal: number }[]; needs: Need[]; traits: string[] }[];
  infusions: { of: Ingredient[]; made: Ingredient; power: number; hatBonus: number; familiarType: number; dimension: number }[];
  burning: { key: string; of: Ingredient[]; ticks: number; power?: boolean }[];
  fetishes: { key: string; name: string; spirits: number; spectres: number; banshees: number; poltergeists: number }[];
  symbols: { key: string; name: string; charge: number; cooldown: number; curse: boolean; visible: boolean; strokes?: number[]; levels: Record<string, number[]> }[];
  plants: { key: string; name: string; item?: Ingredient }[];
  biomes: { key: string; biomes: string[] }[];
  brewRecipes: { made: Ingredient; of: Ingredient[]; power?: number }[];
  pages: RawPage[];
}
type Pairs = Record<string, [string, string]>;
export interface Summaries {
  books: Record<string, string>; rites: Pairs; burning: Pairs; vampires: Pairs; biomes: Pairs;
  plants: Record<string, string>; fetishes: Record<string, string>; symbols: Record<string, string>; brews: Record<string, string>; labels: Record<string, string[]>;
}
export interface Stats { books: number; pages: number; recipes: number; rites: number; without: string[]; unused: string[]; warnings: string[]; bytes: number }

export const SUMMARIES = join(fileURLToPath(import.meta.url), '..', '..', 'witchery-summaries.json');
export function readSummaries(raw: unknown): Summaries {
  const r = (raw ?? {}) as Summaries & { v?: number };
  if (r.v !== 1 || !r.books || !r.rites || !r.brews) throw new Error('witchery-summaries.json is not of a known form.');
  return r;
}
const ours = () => readSummaries(JSON.parse(readFileSync(SUMMARIES, 'utf8')));
const readRaw = (src: string): Raw => {
  const raw = JSON.parse(readFileSync(join(src, 'witchery.json'), 'utf8')) as Raw;
  if (raw.format !== EXPORT) throw new Error(`witchery.json has an unknown format (${raw.format}).`);
  return raw;
};

/** The books' own items, and what stands for the two that aren't among the older ones. */
const BOOKS: [id: string, name: string, item: string][] = [
  ['brews', 'Witches\' Brews', 'witchery:cauldronbook@0'], ['oven', 'Collecting Fumes', 'witchery:ingredient@46'], ['distilling', 'Distilling', 'witchery:ingredient@47'],
  ['herbology', 'Herbology', 'witchery:ingredient@81'], ['rites', 'Circle Magic', 'witchery:ingredient@48'], ['infusions', 'Brews & Infusions', 'witchery:ingredient@49'],
  ['burning', 'Conjuration & Fetishes', 'witchery:ingredient@127'], ['symbols', 'Symbology', 'witchery:ingredient@107'], ['biomes', 'Book of Biomes', 'witchery:ingredient@106'],
  ['vampires', 'Observations of an Immortal', 'witchery:vampirebook@0'],
];
/** The oven's fumes, by the sapling: oak, birch, spruce, rowan, hawthorn, alder. The game has them only in code. */
const FUMES = [
  ['minecraft:sapling@0', 'witchery:ingredient@31'], ['minecraft:sapling@2', 'witchery:ingredient@32'], ['minecraft:sapling@1', 'witchery:ingredient@33'],
  ['witchery:witchsapling@0', 'witchery:ingredient@34'], ['witchery:witchsapling@2', 'witchery:ingredient@36'], ['witchery:witchsapling@1', 'witchery:ingredient@35'],
] as const;
const RING: Record<number, number> = { 16: 0, 28: 1, 40: 2 };
const FAMILIAR = ['', 'cat', 'toad', 'owl'];
const TRAITS: Record<string, string> = { ONLY_AT_DAY: 'By day', ONLY_AT_NIGHT: 'By night', ONLY_IN_STROM: 'During a thunderstorm', ONLY_OVERWORLD: 'In the Overworld' };
const MOBS: Record<string, string> = { 'witchery.demon': 'demon', 'witchery.owl': 'owl' };
/** What stands for what NEI doesn't list: planted crops by what they give, a filled Taglock Kit by an empty one. */
const LISTED: Record<string, string> = {
  'witchery:belladonna@0': 'witchery:ingredient@21', 'witchery:mandrake@0': 'witchery:ingredient@22', 'witchery:snowbell@0': 'witchery:seedssnowbell@0', 'witchery:artichoke@0': 'witchery:ingredient@69',
  'witchery:wolfsbane@0': 'witchery:ingredient@156', 'witchery:garlicplant@0': 'witchery:garlic@0', 'witchery:taglockkit@1': 'witchery:taglockkit@0', 'minecraft:nether_star@29': 'minecraft:nether_star@0',
};
const listed = (s: Stack | null): Stack | null => (typeof s === 'string' ? LISTED[s] ?? s : s && 'item' in s ? { ...s, item: LISTED[s.item] ?? s.item } : s);
const num = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 1 });
const last = (key: string) => key.split('.').at(-1)!;
/** "witchery:ingredient|22" as the two newer books write items. */
export function markupItem(s: string): string {
  const [name, damage] = s.split('|');
  const key = `${name.includes(':') ? name : `minecraft:${name}`}@${/^\d+$/.test(damage ?? '') ? damage : 0}`;
  return LISTED[key] ?? key;
}
/** A page's own name among those it goes on as: "level2_3" is "level2", "brewing4" is "brewing". */
const headOf = (key: string) => (/^level\d/.test(key) ? key.replace(/_\d+$/, '') : /^toc|^level/.test(key) ? key : key.replace(/\d+$/, ''));

export function buildWitchery(src: string, out: string, words = ours()): Stats {
  const raw = readRaw(src), pages: Record<string, Page> = {}, warnings = [...(raw.warnings ?? [])], without: string[] = [], used = new Set<string>();
  const some = (i: Ingredient | undefined): Stack => listed(stackOf(i ?? null)) ?? 'minecraft:stone@0';
  const all = (list: Ingredient[]) => list.map((i) => listed(stackOf(i))), real = (list: Ingredient[]) => all(list).filter((s): s is Stack => s !== null);
  const say = <T>(part: keyof Summaries, key: string, none: T): T => {
    used.add(`${part}.${key}`);
    const text = (words[part] as Record<string, unknown> | undefined)?.[key];
    if (text === undefined) without.push(`${part}.${key}`);
    return (text as T) ?? none;
  };
  const add = (book: string, key: string, page: Omit<Page, 'id'>): string => {
    let id = `${book}/${key.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    for (let n = 2; Object.hasOwn(pages, id); n++) id = id.replace(/(~\d+)?$/, `~${n}`);
    // A page's own item is one of it.
    const { item } = page;
    pages[id] = { id, ...page, ...(item && typeof item === 'object' && 'item' in item ? { item: item.item } : {}) };
    return id;
  };
  const groups: Record<string, { name?: string; pages: string[] }[]> = {};
  const put = (book: string, group: string | undefined, id: string) => {
    const list = (groups[book] ??= []);
    let g = list.find((x) => x.name === group);
    if (!g) list.push((g = { ...(group ? { name: group } : {}), pages: [] }));
    if (!g.pages.includes(id)) g.pages.push(id);
  };

  // Rites that share a key are ways to do the same one.
  const byRite = new Map<string, string>(), kinds = new Map<string, Set<string>>();
  for (const r of raw.rites) kinds.set(r.name, (kinds.get(r.name) ?? new Set()).add(r.key));
  const kindOf = (name: string) => (kinds.get(name)!.size > 1 ? name : name.startsWith('Curse') ? 'Curses' : 'Other rites');
  for (const r of raw.rites) {
    const key = r.key.replace('witchery.rite.', '');
    const rings = r.circles.map((c): Ring => ({ size: RING[c.glyphs] ?? 0, chalk: c.otherwhere ? 'otherwhere' : c.infernal ? 'infernal' : 'ritual' }));
    const notes: string[] = [], items: Stack[] = [], optional: Stack[] = [];
    for (const n of r.needs) {
      if (n.items) (n.optional ? optional : items).push(...real(n.items));
      if (n.mob) notes.push(`The life of a ${MOBS[n.mob] ?? n.mob.toLowerCase()}`);
      if (n.power) notes.push(`${num(n.power)} Altar power`);
    }
    if (!rings.length) notes.push('Any rings you have drawn');
    notes.push(...r.traits.map((t) => TRAITS[t] ?? t));
    const way: Way = { rings, items, ...(optional.length ? { optional } : {}), ...(notes.length ? { notes } : {}) };
    const known = byRite.get(key);
    if (known) {
      pages[known].rites!.push(way);
      continue;
    }
    const [name, text] = say('rites', key, [r.name, '']);
    const id = add('rites', key, { name, text, ...(items[0] ? { item: items[0] } : {}), rites: [way] });
    byRite.set(key, id);
    put('rites', kindOf(r.name), id);
  }

  const enter = (book: string, key: string, name: string, page: Omit<Page, 'id' | 'name'>, group?: string) => put(book, group, add(book, key, { name, ...page }));
  // A page without a name is named after what it makes: the site puts the item's own name there.
  for (const [i, r] of raw.distilling.entries()) {
    const made = all(r.made);
    enter('distilling', String(i), '', { item: some(r.made.find(Boolean)), text: '', crafts: [{ made, of: all(r.of), notes: [`${r.jars} Clay Jar${r.jars === 1 ? '' : 's'}`] }] });
  }
  for (const [tree, fume] of FUMES) enter('oven', fume.split('@')[1], '', { item: fume, text: '', crafts: [{ made: [fume], of: [tree], notes: ['With a Clay Jar in the oven, now and then'] }] }, 'From saplings');
  for (const [i, r] of raw.infusions.entries()) {
    const notes = [...(r.power ? [`${num(r.power)} Altar power`] : []), ...(FAMILIAR[r.familiarType] ? [`Needs a familiar: ${FAMILIAR[r.familiarType]}`] : []), ...(r.dimension === 55 ? ['In the Spirit World'] : [])];
    enter('infusions', String(i), '', { item: some(r.made), text: '', crafts: [{ made: [some(r.made)], of: all(r.of), ...(notes.length ? { notes } : {}) }] });
  }
  for (const b of raw.burning) {
    const [name, text] = say('burning', last(b.key), [last(b.key), '']);
    enter('burning', last(b.key), name, { item: some(b.of[0]), text, items: real(b.of).map((s) => [s, '']), facts: [`Burns for ${num(b.ticks / 20)} seconds`, ...(b.power ? ['Needs Altar power'] : [])] }, 'Burned in a Brazier');
  }
  for (const f of raw.fetishes) {
    const who = ([['spirits', 'Spirit'], ['spectres', 'Spectre'], ['banshees', 'Banshee'], ['poltergeists', 'Poltergeist']] as const).filter(([k]) => f[k]);
    enter('burning', f.key, f.name, { text: say('fetishes', f.key, ''), facts: who.map(([k, n]) => `${f[k]} ${n}${f[k] === 1 ? '' : 's'}`) }, 'Bound to a fetish');
  }
  for (const s of raw.symbols) {
    const key = last(s.key), levels = Object.entries(s.levels).sort((a, b) => Number(a[0]) - Number(b[0])).map((e) => e[1]);
    const strokes = levels.length ? levels : s.strokes ? [s.strokes] : [];
    enter('symbols', key, s.name, {
      text: say('symbols', key, ''), ...(strokes.length ? { strokes } : {}),
      // Leonard's cost is that of the brew.
      facts: [...(key.startsWith('leonard') ? [] : [`Infusion power: ${s.charge}`]), ...(s.cooldown ? [`Rests for ${num(s.cooldown / 1200)} minutes`] : [])],
    }, s.curse ? 'Forbidden' : key.startsWith('leonard') ? 'Leonard\'s Urn' : undefined);
  }
  for (const p of raw.plants) enter('herbology', p.key, p.name, { ...(p.item ? { item: some(p.item) } : {}), text: say('plants', p.key, '') });
  for (const b of raw.biomes) {
    const [name, item] = say('biomes', b.key, [b.key, 'minecraft:stone@0']);
    enter('biomes', b.key, name, { item, text: '', list: [...new Set(b.biomes)].sort((x, y) => x.localeCompare(y)) });
  }

  // The cauldron book: its pages, with those that go on from another as one.
  const heads = new Map<string, { name?: string; parts: RawPage['parts'] }>();
  for (const p of raw.pages.filter((x) => x.book === 'cauldronbook').sort((a, b) => a.key.localeCompare(b.key, 'en', { numeric: true }))) {
    const key = headOf(p.key), h = heads.get(key);
    if (h) h.parts.push(...p.parts);
    else heads.set(key, { name: p.name, parts: [...p.parts] });
  }
  const recipes = raw.brewRecipes.map((r): Craft & { key: string } => ({
    key: r.made && 'item' in r.made ? r.made.item.replace(/@0$/, '') : '', made: [some(r.made)], of: all(r.of), ...(r.power ? { notes: [`${num(r.power)} Altar power`] } : {}),
  }));
  const left = new Set(recipes), take = (want: (key: string) => boolean): Craft[] => recipes.filter((r) => left.has(r) && want(r.key)).map((r) => (left.delete(r), { made: r.made, of: r.of, ...(r.notes ? { notes: r.notes } : {}) }));
  const MADE: Record<string, (key: string) => boolean> = {
    boiledmeat: (k) => /^minecraft:cooked_|^witchery:ingredient@(51|159)$/.test(k), endlesswater: (k) => k.startsWith('witchery:brew.water'), combustion: (k) => k.startsWith('witchery:brew.fuel'),
  };
  const effects = new Map<string, { level: number; ways: Stack[][] }>();
  for (const [key, { parts }] of heads) {
    const level = /^level(\d+)$/.exec(key);
    if (!level) continue;
    let with_: Stack[] = [];
    for (const [tag, value] of parts) {
      if (tag === 'stack') with_.push(markupItem(value));
      if (tag !== 'url') continue;
      const to = headOf(value.split('|')[0]), known = effects.get(to);
      if (known) known.ways.push(with_);
      else effects.set(to, { level: Number(level[1]), ways: [with_] });
      with_ = [];
    }
  }
  const BASICS = ['introduction', 'cauldron', 'brewing', 'bottling', 'capacity', 'power', 'duration', 'modifiers', 'extent', 'linger', 'dispersal', 'dispersaltrigger'];
  const RITUALS = ['rituals', 'ritualcovens', 'ritualrisks', 'ritualfailed', 'otherrituals', 'ritualwaystone', 'ritualwaystoneblooded', 'ritualtranspose', 'ritualfind'];
  const NAMES: Record<string, string> = {
    introduction: 'Introduction', cauldron: 'The cauldron', brewing: 'Brewing', bottling: 'Bottling', capacity: 'Capacity', power: 'Power', duration: 'Duration', modifiers: 'Modifiers', extent: 'Area',
    linger: 'Lingering', dispersal: 'Dispersal', dispersaltrigger: 'Dispersal by a trap', rituals: 'Cauldron rituals', ritualcovens: 'Covens', ritualrisks: 'Power and risks', ritualfailed: 'When it fails',
    otherrituals: 'Chalk rituals', ritualwaystone: 'Bind Waystones', ritualwaystoneblooded: 'Blooded Waystone', ritualtranspose: 'Transpose', ritualfind: 'Find a structure', crafting: 'Crafting',
  };
  const brewPage = (key: string, group: string) => {
    const h = heads.get(key), stacks = (h?.parts ?? []).filter((p) => p[0] === 'stack').map((p) => markupItem(p[1])), labels = words.labels?.[key];
    const effect = effects.get(key);
    const made = (h?.parts ?? []).flatMap((p) => (p[0] === 'template' && / 1=(\S+)/.exec(p[1])?.[1]) || []).map((m) => markupItem(m).replace(/@0$/, ''));
    const crafts = take(MADE[key] ?? ((k) => made.includes(k)));
    if (labels && labels.length !== stacks.length) warnings.push(`${key}: ${stacks.length} items for ${labels.length} words`);
    enter('brews', key, NAMES[key] ?? (h?.name ?? key).replace(/^[^:]*: */, ''), {
      ...(effect ? { item: effect.ways[0].at(-1), brew: effect.ways, facts: [`Takes ${effect.level} capacity`] } : crafts.length ? { item: crafts[0].made[0] ?? undefined } : stacks.length ? { item: stacks[0] } : {}),
      text: say('brews', key, ''), ...(crafts.length ? { crafts } : {}), ...(labels ? { items: stacks.map((s, i) => [s, labels[i] ?? '']) } : {}),
    }, group);
  };
  if (heads.size) {
    for (const k of BASICS) brewPage(k, 'Brewing');
    for (const [k, e] of [...effects].sort((a, b) => a[1].level - b[1].level)) brewPage(k, `Effects of ${e.level} capacity`);
    for (const k of RITUALS) brewPage(k, 'Rituals');
    const rest = [...heads.keys()].filter((k) => !effects.has(k) && !BASICS.includes(k) && !RITUALS.includes(k) && !/^(level|toc|crafting$|t(craft|ritual|bench)$)/.test(k));
    brewPage('crafting', 'Crafting');
    for (const k of rest) brewPage(k, 'Crafting');
    // What no page of the book tells of.
    if (left.size) pages['brews/crafting'].crafts = [...left].map(({ made, of, notes }) => ({ made, of, ...(notes ? { notes } : {}) }));
  }
  for (const [key, [name, text]] of Object.entries(words.vampires ?? {})) {
    used.add(`vampires.${key}`);
    enter('vampires', key, name, { text });
  }
  // The lone ones after those that come in several.
  groups.rites?.sort((a, b) => ['Curses', 'Other rites'].indexOf(a.name!) - ['Curses', 'Other rites'].indexOf(b.name!));
  const books = BOOKS.map(([id, name, item]): Shelved => ({ id, name, item, text: say('books', id, ''), groups: groups[id] ?? [] }));
  const unused = Object.entries(words).flatMap(([part, list]) => (part === 'v' || part === 'labels' ? [] : Object.keys(list as object).map((k) => `${part}.${k}`))).filter((k) => !used.has(k) && !k.startsWith('books.fetishes'));
  const index = { format: FORMAT, version: raw.witcheryVersion ?? '', books, pages };
  readShelf(index);

  const stats: Stats = { books: books.length, pages: Object.keys(pages).length, recipes: raw.distilling.length + raw.infusions.length + raw.brewRecipes.length, rites: raw.rites.length, without, unused, warnings, bytes: 0 };
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const save = (name: string, text: string) => {
    writeFileSync(join(out, name), text);
    stats.bytes += Buffer.byteLength(text);
  };
  save('index.json', JSON.stringify(index));
  // For link previews (worker/meta.ts).
  const short = (t: string) => (t.length > 200 ? `${t.slice(0, 200).replace(/\s+\S*$/, '')}...` : t);
  save('previews.json', JSON.stringify({ books: Object.fromEntries(books.map((b) => [b.id, [b.name, short(b.text)]])), pages: Object.fromEntries(Object.values(pages).filter((p) => p.name).map((p) => [p.id, [p.name, short(p.text)]])) }));
  const icons = [...books.map((b) => [b.id, b.item] as const), ...Object.values(pages).map((p) => [p.id, p.item] as const)];
  save('icons.json', JSON.stringify(Object.fromEntries(icons.filter((i) => typeof i[1] === 'string'))));
  save('NOTICE.txt', [
    `Witchery ${raw.witcheryVersion ?? ''} is by Emoniph: https://www.curseforge.com/minecraft/mc-mods/witchery`,
    'The mod is all rights reserved. None of its texts or pictures are here: the pages are summaries in our own words, circles and',
    'symbols are drawn by the site, and names and recipes are as the game has them. Items look as they do in the site\'s NEI.',
    '',
  ].join('\n'));
  return stats;
}

/** Which summaries are too close to the mod's own text (its lang file), by name. */
export function check(lang: string, words = ours()): string[] {
  const said = new Map([...lang.matchAll(/^([^#=\s][^=]*)=(.*)$/gm)].map((m) => [m[1], m[2].replace(/\{./g, '').replace(/\[(?:url|stack|img|template|next)=[^\] ]*/g, ' ').replace(/\[(?:h1|url|i|br|tab)\b/g, ' ').replace(/[|\]]/g, ' ')]));
  const near = (...keys: string[]) => keys.flatMap((k) => [...said].filter(([x]) => x === k || (k.endsWith('*') && x.startsWith(k.slice(0, -1)) && /^\d*$/.test(x.slice(k.length - 1)))).map((e) => e[1])).join(' . ');
  const bad: string[] = [], look = (name: string, text: string, source: string) => {
    if (!source.trim()) return;
    const { run, share } = overlap(text, source), n = wordsOf(text).length;
    // A share of a few words says nothing.
    if (run >= RUN || (n > 25 && share > SHARE)) bad.push(`${name}: ${run} words in a row, ${Math.round(share * 100)}% of its 4-word runs`);
  };
  for (const [k, t] of Object.entries(words.rites)) look(`rites.${k}`, t.join('. '), near(`witchery.rite.${k}`));
  for (const [k, t] of Object.entries(words.plants)) look(`plants.${k}`, t, near(`witchery.book.herbology.${k}`));
  for (const [k, t] of Object.entries(words.burning)) look(`burning.${k}`, t[1], near(`witchery.brazier.${k}.desc`));
  for (const [k, t] of Object.entries(words.fetishes)) look(`fetishes.${k}`, t, near(`witchery.fetish.${k}.desc`));
  for (const [k, t] of Object.entries(words.symbols)) look(`symbols.${k}`, t, near(`witchery.pott.${k}.info`));
  for (const [k, t] of Object.entries(words.brews)) look(`brews.${k}`, t, k.startsWith('ritual') ? near('witchery:cauldronbook.rituals*', `witchery:cauldronbook.${k}`) : near(`witchery:cauldronbook.${k}*`));
  for (const [k, t] of Object.entries(words.vampires)) look(`vampires.${k}`, t[1], near(`witchery:vampirebook.${k}*`));
  const BOOK: Record<string, string> = { oven: 'oven', distilling: 'distillery', infusions: 'brews', rites: 'rites', burning: 'burning', fetishes: 'burning', herbology: 'herbology', symbols: 'wands', biomes: 'biomes' };
  for (const [k, t] of Object.entries(words.books)) if (BOOK[k]) look(`books.${k}`, t, near(`witchery.book.${BOOK[k]}*`));
  return bad;
}

export const report = (s: Stats): string => [
  `**Witchery books**: ${s.books} books, ${s.pages} pages, ${s.rites} rites, ${s.recipes} recipes, ${kb(s.bytes)}`,
  ...(s.without.length ? [`- ${s.without.length} without a summary: ${s.without.join(', ')}`] : []),
  ...(s.unused.length ? [`- ${s.unused.length} summaries the game has nothing for: ${s.unused.join(', ')}`] : []),
  ...s.warnings.map((w) => `- ${w}`),
].join('\n');

function main(argv: string[]) {
  const [src, out] = argv.filter((a) => !a.startsWith('--'));
  if (!src || !out) {
    console.error('Usage: node scripts/build-witchery.ts <books/witchery dir> <out dir> [--summary] | --check <books/witchery dir> <en_US.lang>');
    process.exit(2);
  }
  if (argv.includes('--check')) {
    const bad = check(readFileSync(resolve(out), 'utf8'));
    console.log(bad.length ? bad.join('\n') : 'No summary is too close to its source.');
    process.exitCode = bad.length ? 1 : 0;
    return;
  }
  const say = (text: string) => {
    if (argv.includes('--summary') && process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n\n');
  };
  try {
    const s = buildWitchery(resolve(src), resolve(out)), text = report(s);
    console.log(text);
    for (const w of [...s.warnings, ...s.without.map((k) => `${k} has no summary`)]) console.log(`::warning title=Witchery books::${w}`);
    say(text);
  } catch (e) {
    rmSync(resolve(out), { recursive: true, force: true });
    console.error(e);
    console.log(`::error title=Witchery books not built::${firstLine(e)}`);
    say(`**Witchery books**: not built, so the site has none. ${firstLine(e)}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
