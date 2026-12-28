// Turns the exporter's books/lexica/lexica.json into the site's Lexica Botania: index.json (categories, entries and the
// items that lead to them), pages in chunks named by content, recipes.json (NEI recipe -> entry), quests.json (quest ->
// entry, with the questbook given), research.json (research of the Thaumonomicon, when that is built beside it -> the entry
// about the same item) and previews.json.
// Pages keep the book's own recipes, as NEI has no mana. Texts, pictures (pictures/, named by content) and the notice of
// whose they are (NOTICE.txt) are only there when the export has them (its `pageText`); the texts' keys never are.
// With --edit (dev builds), edit.json says where each shown text and name is written upstream.
// Usage: node scripts/build-lexica.ts <books/lexica dir> <out dir> <nei dir> [--quests <questbook.json>] [--edit] [--summary]

import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chunkName, filled, firstLine, kb, keyOf, oresIn, plain, stackOf, stacks, type Ingredient, type Ores, type Out } from './book-data.ts';
import { readTabs } from './book-match.ts';
import { readQuests, show, type Shown, type ShownIn } from './book-quests.ts';
import { chunkPages } from './build-guide.ts';
import { checkWithheld, editName, editText, langFiles, type NameWhere, type Where } from './book-edit-data.ts';
import type { LangTexts, LexicaEdit } from '../src/edit/editData.ts';
import { LEXICA_TAB, LexicaRecipes, settleTags, wanted, type LexicaRecipe } from './lexica-match.ts';
import { questLexica } from './lexica-quests.ts';

export const FORMAT = 'nh-quest-editor.lexica.v1';

/** A structure's blocks by key, each with its places as x, y, z after one another. */
export function partsOf(list: Page['components']): Record<string, number[]> | undefined {
  if (!list?.length) return undefined;
  const out: Record<string, number[]> = {};
  for (const { at, block, meta = 0 } of list) {
    if (at?.length !== 3 || !block) continue;
    (out[`${block}@${meta}`] ??= []).push(...at);
  }
  return Object.keys(out).length ? Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : undefined;
}

/** `by`: the mod whose text it is, unless it is Botania's. */
interface Text extends Where { text?: string; by?: string }
interface Source { name: string; author: string; license: string; licenseUrl: string; url: string }
interface Recipe {
  out?: Ingredient;
  in?: Ingredient[];
  size?: number[];
  mana?: number;
  with?: string;
  blocks?: Ingredient[];
  name?: string;
  containers?: { in: Ingredient; out: Ingredient; mana: number }[];
  registered?: boolean;
}
interface Page extends Text {
  t: string;
  top?: Text;
  recipes?: Recipe[];
  entity?: string;
  item?: Ingredient;
  size?: number[];
  blocks?: Ingredient[];
  texture?: string;
  components?: { at: number[]; block: string; meta?: number }[];
}
interface Entry extends NameWhere {
  key: string;
  by?: string;
  cat: number;
  name: string;
  tagline?: Text;
  icon?: Ingredient;
  type: string;
  first?: boolean;
  hidden?: boolean;
  from?: string;
  items?: { item: string; nbt?: string; page: number }[];
  extra?: Ingredient[];
  pages: Page[];
}
interface LexicaJson {
  format: string;
  botaniaVersion?: string;
  language?: string;
  pageText?: boolean;
  sources?: Record<string, Source>;
  /** Texture name -> file. */
  pictures?: Record<string, string>;
  langFiles?: { mod: string; repo: string; path: string; ref: string }[];
  categories: { key: string; name: string; icon?: string }[];
  start?: string[];
  stations?: Record<string, Ingredient>;
  entries: Entry[];
  ores: Ores;
  warnings?: string[];
}

/** Pages that are only a text in the game. */
const TEXTS = ['text', 'lore', 'tutorial', 'guide'];
const RECIPES = ['petal', 'rune', 'mana', 'elven', 'brew', 'crafting', 'extreme', 'terrasteel'];

/** Botania's own keys without what they all start with, for the addresses; an addon's whole. */
export const shortKey = (key: string) => key.replace(/^botania\.(entry|category)\./, '');
/** "botania:textures/gui/categories/x.png" -> "categories/x"; no two of the pictures share that. */
const pictureName = (texture: string) => texture.replace(/^[^:]*:textures\/(gui\/)?|\.png$/g, '');
const bare = (text: string) => text.replace(/\s*<br\s*\/?>\s*/gi, ' ').replace(/[&§][0-9a-fk-or]/gi, '').trim();
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** Botania's order: its welcome, then the entries put first, then by name. */
const rank = (e: Entry) => (e.key === 'botania.entry.welcome' ? 0 : e.first ? 1 : 2);
const inOrder = (a: Entry, b: Entry) => a.cat - b.cat || rank(a) - rank(b) || compare(a.name, b.name) || compare(a.key, b.key);

export interface Stats {
  categories: number;
  entries: number;
  pages: number;
  /** Pages that are only text, and those of them whose text isn't in the data. */
  texts: number;
  untold: number;
  /** Image pages whose picture isn't in the data. */
  unseen: number;
  chunks: number;
  /** Pages whose recipes the pack removed. */
  empty: number;
  /** Per recipe type: how many there are, how many are NEI recipes, and why the others aren't. */
  recipes: Record<string, { all: number; matched: number; why: Record<string, string[]> }>;
  neiRecipes: number;
  /** NEI recipes with a link to an entry, and the items of NEI's own tab of the book among them. */
  linked: number;
  explained: [found: number, all: number];
  /** Research of the Thaumonomicon about the same item as an entry. */
  research: number;
  /** Quests with a link to the book; null without a questbook. */
  quests: number | null;
  warnings: string[];
  files: Record<string, number>;
  /** Per mod: shown texts and names that can be changed. */
  edit: { texts: Record<string, number>; names: Record<string, number> };
}

interface OtherBook { research?: { key?: string; name?: string; icon?: string }[] }
/** Entry -> the research that has its name and shows its item: anything less may be about something else. */
function sameResearch(entries: Entry[], itemsOf: (e: Entry) => Record<string, number>, other: OtherBook): Map<string, string> {
  const name = (s: string) => plain(s).trim().toLowerCase();
  const named = <T extends { name?: string }>(list: T[], s: string) => list.filter((x) => x.name && name(x.name) === name(s));
  const out = new Map<string, string>();
  for (const e of entries) {
    const found = named(other.research ?? [], e.name);
    if (found.length !== 1 || named(entries, e.name).length !== 1) continue;
    const [{ key, icon }] = found;
    if (key && icon && (icon === (e.icon && 'item' in e.icon ? keyOf(e.icon) : undefined) || Object.hasOwn(itemsOf(e), icon))) out.set(e.key, key);
  }
  return out;
}

export function buildLexica(src: string, out: string, neiDir: string, questbook?: string, edit = false): Stats {
  const book = JSON.parse(readFileSync(join(src, 'lexica.json'), 'utf8')) as LexicaJson;
  if (book.format !== 'nh-quest-editor.books.lexica.v1') throw new Error(`unknown Lexica Botania format ${book.format}`);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, 'pages'), { recursive: true });
  const stats: Stats = {
    categories: book.categories.length, entries: book.entries.length, pages: 0, texts: 0, untold: 0, unseen: 0, chunks: 0, empty: 0,
    recipes: {}, neiRecipes: 0, linked: 0, explained: [0, 0], research: 0, quests: null, warnings: [], files: {}, edit: { texts: {}, names: {} },
  };
  const save = (name: string, data: Buffer) => {
    writeFileSync(join(out, name), data);
    stats.files[name] = data.length;
  };
  const write = (name: string, data: unknown) => save(name, Buffer.from(JSON.stringify(data)));
  /** Texture name -> the site's file. */
  const pictures = new Map<string, string>();
  if (book.pageText === true) {
    const notice = join(src, 'NOTICE.txt');
    if (!existsSync(notice)) throw new Error('the texts have no NOTICE.txt');
    save('NOTICE.txt', readFileSync(notice));
    mkdirSync(join(out, 'pictures'));
    for (const [texture, file] of Object.entries(book.pictures ?? {})) {
      if (!/^pictures\/(\w+\/)+\w+\.png$/.test(file) || !existsSync(join(src, file))) {
        stats.warnings.push(`${texture} isn't in the export`);
        continue;
      }
      const data = readFileSync(join(src, file)), name = `pictures/${createHash('sha1').update(data).digest('hex').slice(0, 20)}.png`;
      save(name, data);
      pictures.set(texture, name);
    }
  }
  /** A text only with a mod that the export lists as allowing it. */
  const textOf = (t: Text | undefined) => (book.pageText === true && t?.text?.trim() && Object.hasOwn(book.sources ?? {}, t.by ?? 'Botania') ? t.text : undefined);
  if (book.langFiles) checkWithheld(book);
  const files = edit && book.pageText === true ? langFiles(book.langFiles, (mod) => mod !== 'Thaumcraft' && Object.hasOwn(book.sources ?? {}, mod)) : [];

  let read: ReturnType<typeof readTabs> | null = null;
  try {
    read = readTabs(neiDir, wanted);
    settleTags(book, read.items);
  } catch (e) {
    stats.warnings.push(`no NEI recipes to match with: ${firstLine(e)}`);
  }
  // The game lists an ore name's items in another order each time it starts.
  const ores: Ores = Object.fromEntries(Object.entries(book.ores)
    .map(([ore, list]) => [ore, [...list].sort((a, b) => compare(JSON.stringify(stackOf(a)), JSON.stringify(stackOf(b))))]));
  const nei = read && new LexicaRecipes(read.items, read.tabs, ores);
  stats.neiRecipes = nei?.count ?? 0;

  const sorted = [...book.entries].sort(inOrder);
  const place = new Map(sorted.map((e, i) => [e.key, i]));
  if (new Set(sorted.map((e) => shortKey(e.key))).size !== sorted.length) throw new Error('two entries have the same key');

  const shownIn: ShownIn = {};
  const link = (type: string, recipe: LexicaRecipe, shown: Shown) => {
    const count = (stats.recipes[type] ??= { all: 0, matched: 0, why: {} });
    count.all++;
    const m = nei ? nei.find(recipe) : { why: 'no NEI data' };
    if ('why' in m) (count.why[m.why] ??= []).push(`${shown[0]}#${shown[1]}`);
    else {
      count.matched++;
      for (const { handler, recipe: n } of m) show(shownIn, handler, n, shown);
    }
  };
  const recipeOf = (t: string, r: Recipe, shown: Shown): Out => {
    const { registered } = r;
    // NEI shows a brew once for each thing it can be put in.
    if (t === 'brew') for (const c of r.containers ?? []) link(t, { type: t, out: c.out, in: r.in, container: c.in, registered }, shown);
    else link(t, { type: t, out: r.out, in: r.in, size: r.size, with: r.with ? book.stations?.[r.with] ?? { any: [] } : undefined, registered }, shown);
    return filled({
      name: r.name, out: stackOf(r.out ?? null), size: r.size, in: stacks(r.in), mana: r.mana, with: r.with, blocks: stacks(r.blocks),
      containers: r.containers?.map((c) => ({ in: stackOf(c.in), out: stackOf(c.out), mana: c.mana })), removed: registered === false ? 1 : undefined,
    });
  };
  const pageOf = (p: Page, e: Entry, page: number): Out => {
    const key = shortKey(e.key), text = textOf(p);
    // The reader names one author for an entry.
    for (const t of [p, p.top]) if (textOf(t) && t!.by !== e.by) stats.warnings.push(`${key}: page ${page} has a text of ${t!.by ?? 'Botania'}, the entry is of ${e.by ?? 'Botania'}`);
    if (TEXTS.includes(p.t)) {
      stats.texts++;
      if (!text) stats.untold++;
      return filled({ t: p.t, text });
    }
    if (RECIPES.includes(p.t)) {
      const recipes = (p.recipes ?? []).map((r) => recipeOf(p.t, r, [key, page, plain(e.name)]));
      // The exporter's own word for a recipe it couldn't read, which is still in the game.
      const unread = book.warnings?.some((w) => w.startsWith(`${e.key.replaceAll(' ', '_')} page ${page} recipe:`));
      if (unread) stats.warnings.push(`${key}: a recipe on page ${page} couldn't be read`);
      else if (!recipes.length) stats.empty++;
      return filled({ t: p.t, text, top: textOf(p.top), recipes, removed: recipes.length || unread ? undefined : 1 });
    }
    switch (p.t) {
      case 'image': {
        const pic = pictures.get(p.texture ?? '');
        if (!pic) stats.unseen++;
        return filled({ t: p.t, text, pic });
      }
      case 'entity': case 'shedding': return filled({ t: p.t, text, entity: p.entity, item: stackOf(p.item ?? null) });
      case 'multiblock': return filled({ t: p.t, text, size: p.size, blocks: stacks(p.blocks), parts: partsOf(p.components) });
    }
    stats.warnings.push(`${key}: page ${page} is of an unknown kind`);
    return filled({ t: 'unknown', text });
  };

  const bodies = sorted.map((e) => {
    const body = e.pages.map((p, i) => pageOf(p, e, i + 1));
    stats.pages += body.length;
    return { key: shortKey(e.key), guide: book.categories[e.cat].key, body, bytes: JSON.stringify(body).length };
  });
  const chunks: string[] = [];
  const chunkOf = new Map<string, number>();
  for (const chunk of chunkPages(bodies.filter((b) => b.body.length))) {
    const entries = Object.fromEntries(chunk.map((b) => [b.key, b.body]));
    const named = oresIn(entries, ores);
    const data = filled({ entries, ores: Object.fromEntries(Object.entries(named).sort(([a], [b]) => compare(a, b))) });
    const name = chunkName(data);
    write(name, data);
    for (const b of chunk) chunkOf.set(b.key, chunks.length);
    chunks.push(name);
  }
  stats.chunks = chunks.length;

  // The items an entry explains, with the page they lead to; the game counts pages from 0.
  const explained = new Map<string, Shown>();
  const twice = new Set<string>();
  const itemsOf = (e: Entry) => Object.fromEntries((e.items ?? []).map((i): [string, number] => [keyOf(i), Math.min(i.page + 1, Math.max(1, e.pages.length))])
    .sort(([a, m], [b, n]) => compare(a, b) || n - m));
  const items = new Map(sorted.map((e) => [e.key, itemsOf(e)]));
  for (const e of sorted) for (const [item, page] of Object.entries(items.get(e.key)!)) {
    if (explained.has(item)) twice.add(item);
    explained.set(item, [shortKey(e.key), page, plain(e.name)]);
  }
  for (const item of twice) explained.delete(item);
  // NEI's own tab of the book shows an item with an entry's name, not always the entry the game goes to from the item.
  const makes = (p: Page, item: string) => [p.item, ...(p.recipes ?? []).flatMap((r) => [r.out, ...(r.containers ?? []).map((c) => c.out)])]
    .some((i) => i && 'item' in i && keyOf(i) === item);
  for (const { recipe, item, title } of nei?.explained ?? []) {
    stats.explained[1]++;
    const named = sorted.filter((e) => plain(e.name) === plain(title));
    if (named.length !== 1) continue;
    stats.explained[0]++;
    const [e] = named;
    const page = items.get(e.key)![item] ?? Math.max(1, e.pages.findIndex((p) => makes(p, item)) + 1);
    show(shownIn, LEXICA_TAB, recipe, [shortKey(e.key), page, plain(e.name)]);
  }
  stats.linked = Object.values(shownIn).reduce((n, list) => n + Object.keys(list).length, 0);

  const thaum = join(out, '../thaumonomicon/index.json');
  let research = new Map<string, string>();
  try {
    if (existsSync(thaum)) research = sameResearch(sorted, (e) => items.get(e.key)!, JSON.parse(readFileSync(thaum, 'utf8')) as OtherBook);
  } catch (e) {
    stats.warnings.push(`no links to the Thaumonomicon: ${firstLine(e)}`);
  }
  stats.research = research.size;
  write('research.json', Object.fromEntries(sorted.flatMap((e) => (research.has(e.key) ? [[research.get(e.key)!, [[shortKey(e.key), plain(e.name), 0]]]] : []))));

  // Those of the categories and pages are named there; the rest is the book itself.
  const placed = new Set([...book.categories.map((c) => c.icon), ...sorted.flatMap((e) => e.pages.map((p) => p.texture))]);
  const index = filled({
    format: FORMAT,
    botaniaVersion: book.botaniaVersion,
    language: book.language ?? 'en_us',
    sources: book.pageText === true ? Object.fromEntries(Object.entries(book.sources ?? {})
      .map(([id, { name, author, license, licenseUrl, url }]) => [id, { name, author, license, licenseUrl, url }])) : undefined,
    pictures: Object.fromEntries([...pictures].filter(([texture]) => !placed.has(texture)).map(([texture, file]) => [pictureName(texture), file])),
    chunks,
    categories: book.categories.map(({ key, name, icon }) => filled({ key: shortKey(key), name, pic: pictures.get(icon ?? '') })),
    start: (book.start ?? []).flatMap((key) => {
      if (place.has(key)) return [place.get(key)!];
      stats.warnings.push(`the tutorial names ${shortKey(key)}, which isn't there`);
      return [];
    }),
    stations: Object.fromEntries(Object.entries(book.stations ?? {}).map(([k, i]) => [k, stackOf(i)])),
    entries: sorted.map((e) => filled({
      key: shortKey(e.key), cat: e.cat, name: e.name, tagline: textOf(e.tagline), icon: e.icon && 'item' in e.icon ? keyOf(e.icon) : undefined, type: e.type,
      first: e.first ? 1 : undefined, hidden: e.hidden ? 1 : undefined, from: e.from, by: book.pageText === true ? e.by : undefined, items: items.get(e.key), extra: stacks(e.extra), research: research.get(e.key),
      chunk: chunkOf.get(shortKey(e.key)), pages: e.pages.length || undefined,
    })),
  });
  // Only with --edit: a text that isn't shown has no file, and edit.json.
  if (edit && book.pageText === true) {
    const count = (to: Record<string, number>, file: number) => (to[files[file].mod] = (to[files[file].mod] ?? 0) + 1);
    const entries: Record<string, LangTexts> = {};
    for (const e of sorted) {
      const key = shortKey(e.key);
      const editOf = (t: Text | undefined, at: string) => {
        const x = editText(t, !!textOf(t), files, `${key} ${at}`);
        if (x?.[1] !== undefined) count(stats.edit.texts, x[1]);
        return x;
      };
      const name = editName(e, e.key, files, key);
      if (name) count(stats.edit.names, name[1]!);
      const pages = Object.fromEntries(e.pages.flatMap((p, i) => [[String(i + 1), editOf(p, `page ${i + 1}`)], [`${i + 1}.top`, editOf(p.top, `page ${i + 1} top`)]])
        .filter(([, x]) => x));
      const x = filled({ name, tagline: editOf(e.tagline, 'tagline'), pages: Object.keys(pages).length ? pages : undefined }) as LangTexts;
      if (Object.keys(x).length) entries[key] = x;
    }
    write('edit.json', { v: 1, files, entries } satisfies LexicaEdit);
  }
  write('recipes.json', shownIn);
  if (questbook) {
    try {
      const { quests: all, shard, tabs } = readQuests(questbook, neiDir);
      const quests = questLexica(all, shard, tabs, shownIn, explained);
      stats.quests = Object.keys(quests).length;
      write('quests.json', quests);
    } catch (e) {
      stats.warnings.push(`no links from quests: ${firstLine(e)}`);
    }
  }
  write('icons.json', Object.fromEntries(sorted.flatMap((e) => (e.icon && 'item' in e.icon ? [[shortKey(e.key), keyOf(e.icon)]] : []))));
  write('previews.json', {
    categories: Object.fromEntries(book.categories.map((c) => [shortKey(c.key), plain(c.name)])),
    entries: Object.fromEntries(sorted.map((e) => {
      const tagline = bare(textOf(e.tagline) ?? ''), by = tagline && book.sources?.[e.by ?? 'Botania']?.author;
      return [shortKey(e.key), [plain(e.name), tagline, shortKey(book.categories[e.cat].key), ...(by ? [by] : [])]];
    })),
    structures: Object.fromEntries(sorted.flatMap((e) => {
      const pages = e.pages.flatMap((p, i) => {
        const parts = p.t === 'multiblock' ? partsOf(p.components) : undefined;
        return parts ? [[String(i + 1), Object.keys(parts)]] : [];
      });
      return pages.length ? [[shortKey(e.key), Object.fromEntries(pages)]] : [];
    })),
  });
  stats.warnings = [...new Set(stats.warnings)];
  // Last: a version with this file is one with a Lexica Botania (move-versions.ts).
  write('index.json', index);
  return stats;
}

const sum = (counts: Record<string, number>) => Object.values(counts).reduce((a, n) => a + n, 0);

export function report(s: Stats): string {
  const sizes = Object.entries(s.files), pictures = sizes.filter(([n]) => n.startsWith('pictures/'));
  return [
    `**Lexica Botania**: ${s.categories} categories, ${s.entries} entries, ${s.pages} pages in ${s.chunks} chunks; ${sizes.length} files, ${kb(sizes.reduce((a, [, n]) => a + n, 0))} ` +
      `(${sizes.filter(([n]) => !/^(pages|pictures)\//.test(n)).map(([n, b]) => `${n} ${kb(b)}`).join(', ')}, largest chunk ${kb(Math.max(0, ...sizes.filter(([n]) => n.startsWith('pages/')).map(([, b]) => b)))}).`,
    `- ${s.texts} text pages, ${s.untold} of them only in the game; ${s.empty} recipe pages whose recipes the pack removed`,
    ...(s.files['edit.json'] ? [`- edit.json ${kb(s.files['edit.json'])}: ${sum(s.edit.texts)} texts and ${sum(s.edit.names)} names in lang files`] : []),
    ...(pictures.length ? [`- ${pictures.length} pictures, ${kb(pictures.reduce((a, [, n]) => a + n, 0))}; ${s.unseen} pages whose picture isn't there`] : []),
    `Its recipes among NEI's ${s.neiRecipes}:`,
    ...Object.entries(s.recipes).map(([type, r]) => `- ${type}: ${r.matched} of ${r.all} matched` +
      Object.entries(r.why).map(([why, at]) => `; ${why}: ${at.length}`).join('')),
    `- ${s.linked} NEI recipes lead to an entry, with ${s.explained[0]} of ${s.explained[1]} items of NEI's own tab of the book`,
    ...(s.research ? [`- ${s.research} research of the Thaumonomicon about the same item as an entry`] : []),
    ...(s.quests === null ? [] : [`- ${s.quests} quests link to it`]),
    ...s.warnings.map((w) => `- ${w}`),
  ].join('\n');
}

function main(argv: string[]) {
  const summary = argv.includes('--summary');
  const questbook = argv.includes('--quests') ? argv[argv.indexOf('--quests') + 1] : undefined;
  const edit = argv.includes('--edit');
  const [src, out, nei] = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--quests');
  if (!src || !out || !nei) {
    console.error('Usage: node scripts/build-lexica.ts <books/lexica dir> <out dir> <nei dir> [--quests <questbook.json>] [--edit] [--summary]');
    process.exit(2);
  }
  const say = (text: string) => {
    if (summary && process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n\n');
  };
  let s: Stats;
  try {
    s = buildLexica(resolve(src), resolve(out), resolve(nei), questbook && resolve(questbook), edit);
  } catch (e) {
    // Nothing half-written stays, so the site has no Lexica Botania rather than a broken one.
    rmSync(resolve(out), { recursive: true, force: true });
    console.error(e);
    console.log(`::error title=Lexica Botania not built::${firstLine(e)}`);
    say(`**Lexica Botania**: not built, so the site has none. ${firstLine(e)}`);
    process.exitCode = 1;
    return;
  }
  const text = report(s);
  console.log(text);
  for (const [type, r] of Object.entries(s.recipes)) for (const [why, list] of Object.entries(r.why)) console.log(`  ${type}, ${why}: ${[...new Set(list)].join(', ')}`);
  for (const w of s.warnings) console.log(`::warning title=Lexica Botania::${w}`);
  say(text);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
