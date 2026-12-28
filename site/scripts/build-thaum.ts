// Turns the exporter's books/thaum/thaum.json into the site's Thaumonomicon: index.json (tabs and all the map, search
// and hover box need), pages in chunks named by content, recipes.json (NEI recipe -> research), quests.json (quest ->
// research, with the questbook given) and previews.json.
// The addons' texts are there when the export has them, with the notice of whose they are (NOTICE.txt); a text that is
// Thaumcraft's or can't be shown is only marked with whose it is, and the texts' keys never are there. Nor is the book's
// art: an icon that is a book picture becomes a mark the reader draws. Our own descriptions go in thaum-words.json
// (research key -> text), our own summaries of the pages that can't be shown in thaum-summaries.json (thaum-summaries.ts).
// With --edit (dev builds), edit.json says where each shown text and name is written upstream.
// Usage: node scripts/build-thaum.ts <books/thaum dir> <out dir> <nei dir> [--words <file>] [--summaries <file>] [--quests <questbook.json>] [--edit] [--summary]

import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chunkName, filled, firstLine, kb, keyOf, oresIn, plain, sha, stackOf, stacks, type Ingredient, type Ores, type Out } from './book-data.ts';
import { readTabs } from './book-match.ts';
import { readQuests, show, type ShownIn } from './book-quests.ts';
import { chunkPages } from './build-guide.ts';
import { checkWithheld, editName, editText, langFiles, type NameWhere, type Where } from './book-edit-data.ts';
import type { LangTexts, ThaumEdit } from '../src/edit/editData.ts';
import { KEPT_OUT, stepsOf } from '../src/thaum/editing.ts';
import { NeiRecipes, wanted, type BookRecipe } from './thaum-match.ts';
import { questResearch } from './thaum-quests.ts';
import { readSummaries, type Summaries } from './thaum-summaries.ts';

export const FORMAT = 'nh-quest-editor.thaumonomicon.v1';

/** `withheld`: whose text it is, or "unknown", when it can't be published. */
interface Text extends Where { text?: string; by?: string; withheld?: string }
interface Page extends Text {
  t: string;
  needs?: string;
  recipes?: (BookRecipe & { enchantment?: number })[];
  in?: Ingredient;
  out?: Ingredient;
  size?: number[];
  blocks?: Ingredient[];
  aspects?: Record<string, number>;
}
interface Research extends NameWhere {
  key: string;
  tab: number;
  at: [number, number];
  name: string;
  about?: Text;
  icon?: { item: string; nbt?: string };
  iconTexture?: string;
  parents?: string[];
  hiddenParents?: string[];
  siblings?: string[];
  flags?: string[];
  complexity?: number;
  aspects?: Record<string, number>;
  warp?: number;
  triggers?: { items?: Ingredient[]; entities?: string[]; aspects?: string[]; kills?: string[] };
  sameAs?: string;
  pages?: Page[];
}
interface ThaumJson {
  format: string;
  thaumcraftVersion?: string;
  language?: string;
  pageText?: boolean;
  sources?: Record<string, Partial<Record<'name' | 'author' | 'license' | 'licenseUrl' | 'url', string>>>;
  /** The names of the mods whose texts were withheld, by id. */
  leftOut?: Record<string, string>;
  langFiles?: { mod: string; repo: string; path: string; ref: string }[];
  tabs: { key: string; name: string; bounds: number[] }[];
  research: Research[];
  enchantments: { id: number; name: string; maxLevel?: number; xp?: number; instability?: number; aspects?: Record<string, number>; components?: Ingredient[]; research?: string }[];
  aspects: { tag: string; name: string; color: string; parts?: string[] }[];
  ores: Ores;
}

export interface Stats {
  tabs: number;
  research: number;
  pages: number;
  /** Text pages and subtitles that are there, and those that are withheld. */
  told: number;
  untold: number;
  /** Pages shown as our summary, and as the pack's own text. */
  summed: number;
  packed: string[];
  chunks: number;
  /** Per recipe type: how many there are, how many are NEI recipes, and why the others aren't. */
  recipes: Record<string, { all: number; matched: number; why: Record<string, string[]> }>;
  neiRecipes: number;
  /** Recipes the game hasn't registered: shown as its own recipe for the same result, or not at all. */
  unregistered: { inNei: string[]; replaced: string[]; hidden: string[] };
  /** Quests with a link to the book; null without a questbook. */
  quests: number | null;
  warnings: string[];
  files: Record<string, number>;
  /** Per mod: shown texts that can be changed, made in code, and names that can be changed. */
  edit: { texts: Record<string, number>; code: Record<string, number>; names: Record<string, number> };
}

export { KEPT_OUT };

/** NEI's recipes from its built data, for the tabs the book's recipes can be in. */
function neiRecipes(dir: string, book: ThaumJson): NeiRecipes {
  const { items, tabs } = readTabs(dir, wanted);
  return new NeiRecipes(items, tabs, book.ores, book.aspects.map((a) => a.tag));
}

/** The core mod's id: the pack's own texts are credited to it. */
export const PACK = 'dreamcraft';

export function buildThaum(src: string, out: string, neiDir: string, words: Record<string, string> = {}, questbook?: string, edit = false, summaries: Summaries = { pages: {}, pack: {} }): Stats {
  const book = JSON.parse(readFileSync(join(src, 'thaum.json'), 'utf8')) as ThaumJson;
  if (book.format !== 'nh-quest-editor.books.thaum.v1') throw new Error(`unknown Thaumonomicon format ${book.format}`);
  if (typeof book.pageText !== 'boolean') throw new Error('the export doesn\'t say whether it has page text');
  const hasText = book.pageText;
  const notice = join(src, 'NOTICE.txt');
  if (hasText && !existsSync(notice)) throw new Error('the texts have no NOTICE.txt');
  /** A text only with a mod that the export lists as allowing it. */
  const textOf = (t: Text | undefined) => (hasText && t?.text?.trim() && t.by && !t.withheld && !KEPT_OUT.includes(t.by) && Object.hasOwn(book.sources ?? {}, t.by) ? t.text : undefined);
  if (book.langFiles) checkWithheld(book);
  const files = edit && hasText ? langFiles(book.langFiles, (mod) => !KEPT_OUT.includes(mod) && !Object.hasOwn(book.leftOut ?? {}, mod)) : [];
  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, 'pages'), { recursive: true });
  const stats: Stats = {
    tabs: book.tabs.length, research: book.research.length, pages: 0, told: 0, untold: 0, summed: 0, packed: [], chunks: 0, recipes: {}, neiRecipes: 0, unregistered: { inNei: [], replaced: [], hidden: [] }, quests: null, warnings: [], files: {},
    edit: { texts: {}, code: {}, names: {} },
  };
  const write = (name: string, data: unknown) => {
    const json = JSON.stringify(data);
    writeFileSync(join(out, name), json);
    stats.files[name] = Buffer.byteLength(json);
  };
  if (hasText) {
    const data = readFileSync(notice);
    writeFileSync(join(out, 'NOTICE.txt'), data);
    stats.files['NOTICE.txt'] = data.length;
  }

  let nei: NeiRecipes | null = null;
  try {
    nei = neiRecipes(neiDir, book);
    stats.neiRecipes = nei.count;
  } catch (e) {
    stats.warnings.push(`no NEI recipes to match with: ${firstLine(e)}`);
  }

  const byKey = new Map(book.research.map((r) => [r.key, r]));
  const shownIn: ShownIn = {};
  const shownAt = (m: { handler: string; recipe: number; sum: string }, key: string, page: number) => {
    show(shownIn, m.handler, m.recipe, [key, page, plain(byKey.get(key)!.name)]);
    return [m.handler, m.recipe, 0, m.sum];
  };
  /** Null for a recipe the game hasn't registered and has no other of for the same result. */
  const recipeOf = (r: BookRecipe, key: string, page: number): unknown => {
    const count = (stats.recipes[r.type] ??= { all: 0, matched: 0, why: {} });
    count.all++;
    const m = nei ? nei.find(r) : { why: 'no NEI data' };
    // NEI only has the game's recipes, so one it has is registered after all.
    if ('handler' in m) {
      count.matched++;
      if (r.registered === false) stats.unregistered.inNei.push(`${key}#${page}`);
      return shownAt(m, key, page);
    }
    (count.why[m.why] ??= []).push(`${key}#${page}`);
    if (r.registered === false) {
      const real = nei?.only(r);
      if (real && 'handler' in real) {
        stats.unregistered.replaced.push(`${key}#${page}`);
        return shownAt(real, key, page);
      }
      stats.unregistered.hidden.push(`${key}#${page}`);
      return null;
    }
    return filled({
      out: stackOf(r.out ?? null), outTag: r.outTag, size: r.size, catalyst: stackOf(r.catalyst ?? null),
      in: Array.isArray(r.in) ? stacks(r.in) : stackOf(r.in ?? null), components: stacks(r.components), aspects: r.aspects, instability: r.instability,
      research: r.research !== key && byKey.has(r.research ?? '') ? r.research : undefined,
    });
  };
  /** A page's recipes without the hidden ones, each once. */
  const real = (list: unknown[]) => [...new Map(list.filter((r) => r !== null).map((r) => [JSON.stringify(r), r])).values()];
  const packOf = (key: string, page: number) => (Object.hasOwn(book.sources ?? {}, PACK) ? summaries.pack[key]?.[page] : undefined);
  const pageOf = (p: Page, key: string, page: number): Out => {
    switch (p.t) {
      case 'text': {
        const text = textOf(p);
        // An empty page in the game.
        if (hasText && !p.text && !p.withheld) return { t: 'blank' };
        const pack = p.withheld ? packOf(key, page) : undefined;
        if (pack) stats.packed.push(`${key}#${page}`);
        stats[text || pack ? 'told' : 'untold']++;
        const sum = p.withheld && !pack ? summaries.pages[key]?.[page] : undefined;
        if (sum) stats.summed++;
        return filled({ t: 'text', needs: p.needs, text: text ?? pack, out: text || pack ? undefined : p.withheld, sum });
      }
      case 'arcane': case 'crucible': case 'infusion': case 'crafting':
        return { t: p.t, recipes: real((p.recipes ?? []).map((r) => recipeOf(r, key, page))) };
      case 'smelting': return { t: p.t, recipes: real([recipeOf({ type: 'smelting', in: p.in, out: p.out }, key, page)]) };
      case 'compound': return filled({ t: p.t, size: p.size, blocks: stacks(p.blocks), aspects: p.aspects });
      case 'enchant': return { t: p.t, recipes: (p.recipes ?? []).flatMap((r) => {
        const e = book.enchantments[r.enchantment ?? -1];
        if (!e) return stats.warnings.push(`${key}: page ${page} names an unknown enchantment`), [];
        return [filled({ id: e.id, name: e.name, maxLevel: e.maxLevel, xp: e.xp, instability: e.instability, aspects: e.aspects, components: stacks(e.components) })];
      }) };
    }
    stats.warnings.push(`${key}: page ${page} is of an unknown kind`);
    return { t: 'unknown' };
  };

  const sorted = [...book.research].sort((a, b) => a.tab - b.tab);
  const bodies: { key: string; guide: string; body: Out; bytes: number }[] = [];
  for (const r of sorted) {
    const pages = (r.pages ?? []).map((p, i) => pageOf(p, r.key, i + 1));
    stats.pages += pages.length;
    const body = filled({ words: words[r.key], pages });
    if (Object.keys(body).length) bodies.push({ key: r.key, guide: book.tabs[r.tab].key, body, bytes: JSON.stringify(body).length });
  }
  for (const key of Object.keys(words)) if (!byKey.has(key)) stats.warnings.push(`our own words name an unknown research: ${key}`);
  // A summary is only for a page whose text is withheld: the game's pages may have moved.
  for (const [what, list] of [['summary', summaries.pages], ['pack text', summaries.pack]] as const) {
    for (const [key, pages] of Object.entries(list)) {
      for (const n of Object.keys(pages)) {
        const p = byKey.get(key)?.pages?.[Number(n) - 1];
        if (!p || p.t !== 'text' || !p.withheld) stats.warnings.push(`a ${what} for ${key}#${n}, which isn't a page left out`);
      }
    }
  }

  const chunks: string[] = [];
  const chunkOf = new Map<string, number>();
  for (const chunk of chunkPages(bodies)) {
    const research = Object.fromEntries(chunk.map((b) => [b.key, b.body]));
    const data = filled({ research, ores: oresIn(research, book.ores) });
    const name = chunkName(data);
    write(name, data);
    for (const b of chunk) chunkOf.set(b.key, chunks.length);
    chunks.push(name);
  }
  stats.chunks = chunks.length;

  /** The entry whose pages an entry shows: a copy on another tab has none of its own. */
  const originOf = (r: Research): Research => {
    const seen = new Set([r.key]);
    let at = r;
    while (at.sameAs !== undefined) {
      const next = byKey.get(at.sameAs);
      if (!next || seen.has(next.key)) {
        stats.warnings.push(`${r.key}: a copy of ${at.sameAs}, which isn't there`);
        return r;
      }
      seen.add(next.key);
      at = next;
    }
    return at;
  };
  /** The mods whose texts an entry shows. */
  const told = (r: Research) => [...new Set([
    ...[r.about, ...(r.pages ?? []).filter((p) => p.t === 'text')].flatMap((t) => (textOf(t) ? [t!.by!] : [])),
    ...(r.pages ?? []).flatMap((p, i) => (p.t === 'text' && p.withheld && packOf(r.key, i + 1) ? [PACK] : [])),
  ])].sort();
  const by = new Map(sorted.map((r) => [r.key, told(originOf(r))]));
  const sources = Object.fromEntries([...new Set([...by.values()].flat())].sort().map((id) => {
    const { name, author, license, licenseUrl, url } = book.sources![id];
    return [id, { name, author, license, licenseUrl, url }];
  }));
  // Links between entries go by their place in the index, a third of its size otherwise.
  const place = new Map(sorted.map((r, i) => [r.key, i]));
  const places = (r: Research, keys: string[] = []) => keys.flatMap((k) => {
    if (place.has(k)) return [place.get(k)!];
    stats.warnings.push(`${r.key}: a link to ${k}, which isn't there`);
    return [];
  });
  const index = {
    format: FORMAT,
    thaumcraftVersion: book.thaumcraftVersion ?? null,
    language: book.language ?? 'en_US',
    chunks,
    tabs: book.tabs.map(({ key, name, bounds }) => ({ key, name, bounds })),
    aspects: book.aspects.map(({ tag, name, color, parts }) => filled({ tag, name, color, parts })),
    ...(hasText ? { leftOut: book.leftOut ?? {}, sources } : {}),
    research: sorted.map((r) => {
      const origin = originOf(r), about = textOf(origin.about);
      if (origin === r && r.about && (about || r.about.withheld || !hasText)) stats[about ? 'told' : 'untold']++;
      const { items, entities, aspects, kills } = r.triggers ?? {};
      return filled({
        key: r.key, tab: r.tab, at: r.at, name: r.name, about,
        icon: r.icon && keyOf(r.icon), mark: !r.icon && r.iconTexture ? 1 : undefined,
        parents: places(r, r.parents), hiddenParents: places(r, r.hiddenParents), siblings: places(r, r.siblings), flags: r.flags,
        complexity: r.complexity === 1 ? undefined : r.complexity, aspects: r.aspects, warp: r.warp, triggers: filled({ items: items && stacks(items), entities, aspects, kills }),
        by: by.get(r.key), from: origin === r ? undefined : origin.key, chunk: chunkOf.get(origin.key), pages: origin.pages?.length || undefined,
      });
    }),
  };
  // Only with --edit: a text that isn't shown has no file, and edit.json.
  if (edit && hasText) {
    const count = (to: Record<string, number>, mod: string) => (to[mod] = (to[mod] ?? 0) + 1);
    const editOf = (t: Text | undefined, at: string) => {
      const e = editText(t, !!textOf(t), files, at);
      if (e) count(e.length === 1 ? stats.edit.code : stats.edit.texts, e.length === 1 ? t!.by! : files[e[1]!].mod);
      // The editor's preview makes the shown text from an edited value the same way.
      if (e?.[2] !== undefined && !stepsOf(e[2], t!.text!)) stats.warnings.push(`${at}: shown text isn't its lang value with a tag or blanks filled`);
      return e;
    };
    const research: Record<string, LangTexts> = {};
    for (const r of sorted) {
      const name = editName(r, undefined, files, r.key);
      if (name) count(stats.edit.names, files[name[1]!].mod);
      const pages = Object.fromEntries((r.pages ?? []).flatMap((p, i) => {
        const e = p.t === 'text' ? editOf(p, `${r.key}#${i + 1}`) : undefined;
        return e ? [[String(i + 1), e]] : [];
      }));
      const e = filled({ name, about: editOf(r.about, `${r.key} subtitle`), pages: Object.keys(pages).length ? pages : undefined }) as LangTexts;
      if (Object.keys(e).length) research[r.key] = e;
    }
    write('edit.json', { v: 1, files, research } satisfies ThaumEdit);
  }
  write('recipes.json', shownIn);
  if (questbook) {
    try {
      const { quests: all, shard, tabs } = readQuests(questbook, neiDir);
      const quests = questResearch(all, shard, tabs, shownIn);
      stats.quests = Object.keys(quests).length;
      write('quests.json', quests);
    } catch (e) {
      stats.warnings.push(`no links from quests: ${firstLine(e)}`);
    }
  }
  write('previews.json', {
    tabs: Object.fromEntries(book.tabs.map((t) => [t.key, plain(t.name)])),
    research: Object.fromEntries(sorted.map((r) => [r.key, [plain(r.name), words[originOf(r).key] ?? plain(textOf(originOf(r).about) ?? ''), book.tabs[r.tab].key]])),
    aspects: Object.fromEntries(book.aspects.map((a) => [a.tag, plain(a.name)])),
  });
  // The items that picture pages in link previews (book-pictures.ts); an aspect is NEI's aspect item.
  write('icons.json', {
    ...Object.fromEntries(sorted.flatMap((r) => (r.icon ? [[r.key, keyOf(r.icon)]] : []))),
    ...Object.fromEntries(book.aspects.map((a) => [`essentia/${a.tag}`, `aspectrecipeindex:aspect@0#${sha(`{Aspect:"${a.tag}"}`)}`])),
  });
  stats.warnings = [...new Set(stats.warnings)];
  // Last: a version with this file is one with a Thaumonomicon (move-versions.ts).
  write('index.json', index);
  return stats;
}

const sum = (counts: Record<string, number>) => Object.values(counts).reduce((a, n) => a + n, 0);

export function report(s: Stats): string {
  const sizes = Object.entries(s.files);
  const total = sizes.reduce((a, [, n]) => a + n, 0);
  return [
    `**Thaumonomicon**: ${s.tabs} tabs, ${s.research} entries, ${s.pages} pages in ${s.chunks} chunks; ${sizes.length} files, ${kb(total)} ` +
      `(${sizes.filter(([n]) => !n.startsWith('pages/')).map(([n, b]) => `${n} ${kb(b)}`).join(', ')}, largest chunk ${kb(Math.max(0, ...sizes.filter(([n]) => n.startsWith('pages/')).map(([, b]) => b)))}).`,
    `- ${s.told} text pages and subtitles, ${s.untold} more only marked: ${s.summed} of those with our own summary; ${s.packed.length} shown as the pack's own text`,
    ...(s.files['edit.json'] ? [`- edit.json ${kb(s.files['edit.json'])}: ${sum(s.edit.texts)} texts and ${sum(s.edit.names)} names in lang files, ${sum(s.edit.code)} texts made in code`] : []),
    `Its recipes among NEI's ${s.neiRecipes}:`,
    ...Object.entries(s.recipes).map(([type, r]) => `- ${type}: ${r.matched} of ${r.all} matched` +
      Object.entries(r.why).map(([why, at]) => `; ${why}: ${at.length}`).join('')),
    `- not registered in the game: ${s.unregistered.inNei.length} in NEI all the same, ${s.unregistered.replaced.length} shown as the game's recipe for the same result, ` +
      `${s.unregistered.hidden.length} left out`,
    ...(s.quests === null ? [] : [`- ${s.quests} quests link to it`]),
    ...s.warnings.map((w) => `- ${w}`),
  ].join('\n');
}

function main(argv: string[]) {
  const summary = argv.includes('--summary');
  const option = (name: string) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
  const wordsFile = option('--words') ?? fileURLToPath(new URL('../thaum-words.json', import.meta.url));
  const sumsFile = option('--summaries') ?? fileURLToPath(new URL('../thaum-summaries.json', import.meta.url));
  const questbook = option('--quests');
  const edit = argv.includes('--edit');
  const [src, out, nei] = argv.filter((a, i) => !a.startsWith('--') && !/^--(words|summaries|quests)$/.test(argv[i - 1] ?? ''));
  if (!src || !out || !nei) {
    console.error('Usage: node scripts/build-thaum.ts <books/thaum dir> <out dir> <nei dir> [--words <file>] [--summaries <file>] [--quests <questbook.json>] [--edit] [--summary]');
    process.exit(2);
  }
  const say = (text: string) => {
    if (summary && process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n\n');
  };
  let s: Stats;
  try {
    const sums = existsSync(sumsFile) ? readSummaries(JSON.parse(readFileSync(sumsFile, 'utf8'))) : undefined;
    s = buildThaum(resolve(src), resolve(out), resolve(nei), existsSync(wordsFile) ? JSON.parse(readFileSync(wordsFile, 'utf8')) : {}, questbook && resolve(questbook), edit, sums);
  } catch (e) {
    // Nothing half-written stays, so the site has no Thaumonomicon rather than a broken one.
    rmSync(resolve(out), { recursive: true, force: true });
    console.error(e);
    console.log(`::error title=Thaumonomicon not built::${firstLine(e)}`);
    say(`**Thaumonomicon**: not built, so the site has none. ${firstLine(e)}`);
    process.exitCode = 1;
    return;
  }
  const text = report(s);
  console.log(text);
  for (const [type, r] of Object.entries(s.recipes)) for (const [why, list] of Object.entries(r.why)) console.log(`  ${type}, ${why}: ${[...new Set(list)].join(', ')}`);
  for (const [what, list] of Object.entries(s.unregistered)) if (list.length) console.log(`  not registered, ${what}: ${list.join(', ')}`);
  if (s.packed.length) console.log(`  the pack's own text: ${s.packed.join(', ')}`);
  for (const w of s.warnings) console.log(`::warning title=Thaumonomicon::${w}`);
  const counts = Object.values(s.recipes);
  const all = counts.reduce((a, r) => a + r.all, 0), matched = counts.reduce((a, r) => a + r.matched, 0);
  // Nine in ten match; far fewer means NEI's tabs changed and thaum-match.ts no longer reads them.
  if (all && matched < all * 0.8) console.log(`::warning title=Thaumonomicon recipes::only ${matched} of ${all} were found in NEI`);
  say(text);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
