// Turns the exporter's books/thaum/thaum.json into the site's Thaumonomicon: index.json (tabs and all the map, search
// and hover box need), pages in chunks named by content, recipes.json (NEI recipe -> research), quests.json (quest ->
// research, with the questbook given) and previews.json.
// The game's page text and book art are in none of them: a text page is only marked, and an icon that is a book picture
// becomes a mark the reader draws. Our own descriptions go in thaum-words.json (research key -> text).
// Usage: node scripts/build-thaum.ts <books/thaum dir> <out dir> <nei dir> [--words <file>] [--quests <questbook.json>] [--summary]

import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chunkPages } from './build-guide.ts';
import { keyOf, NeiRecipes, wanted, type BookRecipe, type Ingredient, type Ores } from './thaum-match.ts';
import { questResearch, type ShownIn } from './thaum-quests.ts';
import type { NeiHandlers, NeiIndexShard, NeiItems, NeiRecipeChunk } from '../src/nei/model.ts';
import type { Quest } from '../src/lib/model.ts';

export const FORMAT = 'nh-quest-editor.thaumonomicon.v1';

interface Page {
  t: string;
  needs?: string;
  recipes?: (BookRecipe & { enchantment?: number })[];
  in?: Ingredient;
  out?: Ingredient;
  size?: number[];
  blocks?: Ingredient[];
  aspects?: Record<string, number>;
}
interface Research {
  key: string;
  tab: number;
  at: [number, number];
  name: string;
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
  tabs: { key: string; name: string; bounds: number[] }[];
  research: Research[];
  enchantments: { id: number; name: string; maxLevel?: number; xp?: number; instability?: number; aspects?: Record<string, number>; components?: Ingredient[]; research?: string }[];
  aspects: { tag: string; name: string; color: string; parts?: string[] }[];
  ores: Ores;
}
type Out = Record<string, unknown>;

/** A stack as the reader gets it: NEI's key in lower case, or an object when there is more to say. */
type Stack = string | { item: string; n: number } | { ore: string; n?: number } | { any: (Stack | null)[]; n?: number };
export function stackOf(i: Ingredient): Stack | null {
  if (!i) return null;
  const n = i.n !== undefined && i.n !== 1 ? { n: i.n } : {};
  if ('ore' in i) return { ore: i.ore, ...n };
  if ('any' in i) return { any: i.any.map(stackOf), ...n };
  return 'n' in n ? { item: keyOf(i), n: n.n! } : keyOf(i);
}
const stacks = (list: Ingredient[] | undefined) => (list ?? []).map(stackOf);

/** Only the fields that are filled. */
const filled = (o: Out): Out => Object.fromEntries(Object.entries(o).filter(([, v]) =>
  v !== undefined && v !== null && !(typeof v === 'object' && Object.keys(v).length === 0)));

const firstLine = (e: unknown) => String((e as Error)?.message ?? e).split('\n')[0];
const sha1 = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 20);
const plain = (s: string) => s.replace(/§./g, '').trim();

export interface Stats {
  tabs: number;
  research: number;
  pages: number;
  chunks: number;
  /** Per recipe type: how many there are, how many are NEI recipes, and why the others aren't. */
  recipes: Record<string, { all: number; matched: number; why: Record<string, string[]> }>;
  neiRecipes: number;
  /** Quests with a link to the book; null without a questbook. */
  quests: number | null;
  warnings: string[];
  files: Record<string, number>;
}

/** NEI's recipes from its built data, for the tabs the book's recipes can be in. */
function neiRecipes(dir: string, book: ThaumJson): NeiRecipes {
  const json = <T>(path: string) => JSON.parse(readFileSync(join(dir, path), 'utf8')) as T;
  const handlers = json<NeiHandlers>('handlers.json').handlers.filter(wanted)
    .map((handler) => ({ handler, recipes: handler.chunks.flatMap(([file]) => json<NeiRecipeChunk>(`recipes/${file}.json`).r) }));
  return new NeiRecipes(json<NeiItems>('items.json'), handlers, book.ores, book.aspects.map((a) => a.tag));
}

/** The quests' links to research (thaum-quests.ts). */
function questLinks(questbook: string, neiDir: string, shownIn: ShownIn) {
  const json = <T>(path: string) => JSON.parse(readFileSync(path, 'utf8')) as T;
  const shards = new Map<number, NeiIndexShard>();
  const shard = (n: number) => {
    if (!shards.has(n)) shards.set(n, json(join(neiDir, 'index', `${n}.json`)));
    return shards.get(n)!;
  };
  return questResearch(json<{ quests: Record<string, Quest> }>(questbook).quests, shard, json<NeiHandlers>(join(neiDir, 'handlers.json')).handlers.map((h) => h.id), shownIn);
}

export function buildThaum(src: string, out: string, neiDir: string, words: Record<string, string> = {}, questbook?: string): Stats {
  const book = JSON.parse(readFileSync(join(src, 'thaum.json'), 'utf8')) as ThaumJson;
  if (book.format !== 'nh-quest-editor.books.thaum.v1') throw new Error(`unknown Thaumonomicon format ${book.format}`);
  if (book.pageText !== false) throw new Error('the export has page text, which the site must not have');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, 'pages'), { recursive: true });
  const stats: Stats = { tabs: book.tabs.length, research: book.research.length, pages: 0, chunks: 0, recipes: {}, neiRecipes: 0, quests: null, warnings: [], files: {} };
  const write = (name: string, data: unknown) => {
    const json = JSON.stringify(data);
    writeFileSync(join(out, name), json);
    stats.files[name] = Buffer.byteLength(json);
  };

  let nei: NeiRecipes | null = null;
  try {
    nei = neiRecipes(neiDir, book);
    stats.neiRecipes = nei.count;
  } catch (e) {
    stats.warnings.push(`no NEI recipes to match with: ${firstLine(e)}`);
  }

  const byKey = new Map(book.research.map((r) => [r.key, r]));
  const shownIn: ShownIn = {};
  const recipeOf = (r: BookRecipe, key: string, page: number): unknown => {
    const count = (stats.recipes[r.type] ??= { all: 0, matched: 0, why: {} });
    count.all++;
    const m = nei ? nei.find(r) : { why: 'no NEI data' };
    if ('handler' in m) {
      count.matched++;
      const at = ((shownIn[m.handler] ??= {})[m.recipe] ??= []);
      if (!at.some(([k]) => k === key)) at.push([key, page, plain(byKey.get(key)!.name)]);
      return [m.handler, m.recipe, ...(r.registered === false ? [1] : [])];
    }
    (count.why[m.why] ??= []).push(`${key}#${page}`);
    return filled({
      out: stackOf(r.out ?? null), outTag: r.outTag, size: r.size, catalyst: stackOf(r.catalyst ?? null),
      in: Array.isArray(r.in) ? stacks(r.in) : stackOf(r.in ?? null), components: stacks(r.components), aspects: r.aspects, instability: r.instability,
      research: r.research !== key && byKey.has(r.research ?? '') ? r.research : undefined, unregistered: r.registered === false ? 1 : undefined,
    });
  };
  const pageOf = (p: Page, key: string, page: number): Out => {
    switch (p.t) {
      case 'text': return filled({ t: 'text', needs: p.needs });
      case 'arcane': case 'crucible': case 'infusion': case 'crafting':
        return { t: p.t, recipes: (p.recipes ?? []).map((r) => recipeOf(r, key, page)) };
      case 'smelting': return { t: p.t, recipes: [recipeOf({ type: 'smelting', in: p.in, out: p.out }, key, page)] };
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

  /** The ore names stacks use, with their items. */
  const oresIn = (v: unknown, found: Out = {}): Out => {
    if (!v || typeof v !== 'object') return found;
    const ore = (v as { ore?: unknown }).ore;
    if (typeof ore === 'string') found[ore] = stacks(book.ores[ore]);
    for (const x of Object.values(v)) oresIn(x, found);
    return found;
  };
  const chunks: string[] = [];
  const chunkOf = new Map<string, number>();
  for (const chunk of chunkPages(bodies)) {
    const research = Object.fromEntries(chunk.map((b) => [b.key, b.body]));
    const data = filled({ research, ores: oresIn(research) });
    const name = `pages/${sha1(JSON.stringify(data))}.json`;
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
    research: sorted.map((r) => {
      const origin = originOf(r);
      const { items, entities, aspects, kills } = r.triggers ?? {};
      return filled({
        key: r.key, tab: r.tab, at: r.at, name: r.name,
        icon: r.icon && keyOf(r.icon), mark: !r.icon && r.iconTexture ? 1 : undefined,
        parents: places(r, r.parents), hiddenParents: places(r, r.hiddenParents), siblings: places(r, r.siblings), flags: r.flags,
        complexity: r.complexity === 1 ? undefined : r.complexity, aspects: r.aspects, warp: r.warp, triggers: filled({ items: items && stacks(items), entities, aspects, kills }),
        from: origin === r ? undefined : origin.key, chunk: chunkOf.get(origin.key), pages: origin.pages?.length || undefined,
      });
    }),
  };
  write('recipes.json', shownIn);
  if (questbook) {
    try {
      const quests = questLinks(questbook, neiDir, shownIn);
      stats.quests = Object.keys(quests).length;
      write('quests.json', quests);
    } catch (e) {
      stats.warnings.push(`no links from quests: ${firstLine(e)}`);
    }
  }
  write('previews.json', {
    tabs: Object.fromEntries(book.tabs.map((t) => [t.key, plain(t.name)])),
    research: Object.fromEntries(sorted.map((r) => [r.key, [plain(r.name), words[originOf(r).key] ?? '', book.tabs[r.tab].key]])),
  });
  stats.warnings = [...new Set(stats.warnings)];
  // Last: a version with this file is one with a Thaumonomicon (move-versions.ts).
  write('index.json', index);
  return stats;
}

const kb = (n: number) => `${(n / 1024).toFixed(0)} KiB`;

export function report(s: Stats): string {
  const sizes = Object.entries(s.files);
  const total = sizes.reduce((a, [, n]) => a + n, 0);
  return [
    `**Thaumonomicon**: ${s.tabs} tabs, ${s.research} entries, ${s.pages} pages in ${s.chunks} chunks; ${sizes.length} files, ${kb(total)} ` +
      `(${sizes.filter(([n]) => !n.startsWith('pages/')).map(([n, b]) => `${n} ${kb(b)}`).join(', ')}, largest chunk ${kb(Math.max(0, ...sizes.filter(([n]) => n.startsWith('pages/')).map(([, b]) => b)))}).`,
    `Its recipes among NEI's ${s.neiRecipes}:`,
    ...Object.entries(s.recipes).map(([type, r]) => `- ${type}: ${r.matched} of ${r.all} matched` +
      Object.entries(r.why).map(([why, at]) => `; ${why}: ${at.length}`).join('')),
    ...(s.quests === null ? [] : [`- ${s.quests} quests link to it`]),
    ...s.warnings.map((w) => `- ${w}`),
  ].join('\n');
}

function main(argv: string[]) {
  const summary = argv.includes('--summary');
  const option = (name: string) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
  const wordsFile = option('--words') ?? fileURLToPath(new URL('../thaum-words.json', import.meta.url));
  const questbook = option('--quests');
  const [src, out, nei] = argv.filter((a, i) => !a.startsWith('--') && !/^--(words|quests)$/.test(argv[i - 1] ?? ''));
  if (!src || !out || !nei) {
    console.error('Usage: node scripts/build-thaum.ts <books/thaum dir> <out dir> <nei dir> [--words <file>] [--quests <questbook.json>] [--summary]');
    process.exit(2);
  }
  const say = (text: string) => {
    if (summary && process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n\n');
  };
  let s: Stats;
  try {
    s = buildThaum(resolve(src), resolve(out), resolve(nei), existsSync(wordsFile) ? JSON.parse(readFileSync(wordsFile, 'utf8')) : {}, questbook && resolve(questbook));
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
  for (const w of s.warnings) console.log(`::warning title=Thaumonomicon::${w}`);
  const counts = Object.values(s.recipes);
  const all = counts.reduce((a, r) => a + r.all, 0), matched = counts.reduce((a, r) => a + r.matched, 0);
  // Nine in ten match; far fewer means NEI's tabs changed and thaum-match.ts no longer reads them.
  if (all && matched < all * 0.8) console.log(`::warning title=Thaumonomicon recipes::only ${matched} of ${all} were found in NEI`);
  say(text);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
