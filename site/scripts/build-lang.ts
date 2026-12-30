// Builds the site's translations (data/latest/lang/) from the game data's lang stage, over the English data built before it:
// per language only what differs from English, in parts so that each tab loads only its own, and index.json listing them.
// A book text goes out only where the English site shows one. A language whose books are of another guide pack keeps no book.
// Usage: node scripts/build-lang.ts <game-data dir> <data dir> [--summary]

import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { buildGuide } from './build-guide.ts';
import { shortKey } from './build-lexica.ts';
import { lineBreaks } from './build-tinker.ts';
import { HANDLER_WORDS, usesWord } from '../src/lib/gameWords.ts';

export const FORMAT = 'nh-quest-editor.lang.v1';
/** English name and the language's own, in the order a menu lists them. */
export const LANGUAGES: Record<string, [string, string]> = {
  zh_CN: ['Chinese (Simplified)', '简体中文'],
  pt_BR: ['Portuguese (Brazil)', 'Português (Brasil)'],
  ko_KR: ['Korean', '한국어'],
  tr_TR: ['Turkish', 'Türkçe'],
  ru_RU: ['Russian', 'Русский'],
  ja_JP: ['Japanese', '日本語'],
};
export const CREDIT = {
  name: 'GTNH-Translations',
  url: 'https://github.com/GTNewHorizons/GTNH-Translations',
  by: 'its translators on ParaTranz',
  byUrl: 'https://paratranz.cn',
  license: 'GPL-3.0',
  licenseUrl: 'https://www.gnu.org/licenses/gpl-3.0.html',
};

type Texts = Record<string, string>;
type Named = { name?: string; desc?: string };
export interface LangFile {
  format: string;
  locale: string;
  build?: string;
  items: Texts;
  tooltips: Texts;
  fluids: Texts;
  handlers: Texts;
  tabs: Texts;
  /** Words of the game's screens by lang key; older files have none. */
  words?: Texts;
  quests: Record<string, Named>;
  questLines: Record<string, Named>;
}

const sha1 = (s: string) => createHash('sha1').update(s).digest('hex');

/** A site key as the lang file writes it: registry name in lower case, no "@0", NBT by build-recipes.ts's hash. */
export function plainKey(key: string): string {
  if (key.startsWith('fluid:')) return key;
  const [base, hash] = key.split('#');
  const at = base.lastIndexOf('@');
  const reg = base.slice(0, at).toLowerCase(), meta = base.slice(at + 1);
  return (meta === '0' ? reg : `${reg}@${meta}`) + (hash ? `#${hash}` : '');
}

/** The lang file's item key (export id + "#" + NBT) as plainKey writes it. */
export function langKey(key: string): string {
  const at = key.indexOf('#');
  return at < 0 ? key : `${key.slice(0, at)}#${sha1(key.slice(at + 1)).slice(0, 8)}`;
}

/**
 * The language's text for each of the site's keys, where it differs from English (en). A stack with NBT the lang file
 * doesn't name takes its item's text when English names both alike.
 */
export function textsFor(keys: string[], en: (key: string) => string | undefined, items: Texts, fluids: Texts): Texts {
  const byKey = new Map(Object.entries(items).map(([k, v]) => [langKey(k), v]));
  const out: Texts = {};
  const enOf = new Map(keys.map((k) => [k, en(k)]));
  for (const k of keys) {
    let text: string | undefined;
    if (k.startsWith('fluid:')) text = fluids[k.slice(6)];
    else {
      text = byKey.get(plainKey(k));
      const base = k.replace(/#.*$/, '');
      if (text === undefined && base !== k && byKey.has(plainKey(base)) && (enOf.get(base) ?? en(base)) === enOf.get(k)) text = byKey.get(plainKey(base));
    }
    if (text !== undefined && text !== enOf.get(k)) out[k] = text;
  }
  return out;
}

/** Quest and questline ids: the lang file's have no padding. */
const padded = (id: string) => id + '='.repeat((4 - (id.length % 4)) % 4);

export function questTexts(lang: Record<string, Named>, en: Map<string, Named>): Record<string, Named> {
  const out: Record<string, Named> = {};
  for (const [id, t] of Object.entries(lang)) {
    const e = en.get(padded(id)) ?? en.get(id);
    if (!e) continue;
    const o: Named = {};
    if (t.name !== undefined && t.name !== e.name) o.name = t.name;
    if (t.desc !== undefined && t.desc !== e.desc) o.desc = t.desc;
    if (o.name !== undefined || o.desc !== undefined) out[e === en.get(id) ? id : padded(id)] = o;
  }
  return out;
}

// ---------------------------------------------------------------- books

type Node = Record<string, unknown>;
/** Per entry, per page (from 0): what goes over the English page. */
export type PagePatches = Record<string, Record<number, Node>>;
export interface BookLang { texts: Texts; names: Texts }
export interface BookOverlay {
  index: Node;
  /** English chunk name -> patches of its pages. */
  chunks: Map<string, PagePatches>;
  texts: number;
  names: number;
  /** Paths the English site shows nothing at. */
  skipped: number;
}

interface BuiltBook {
  index: Node & { chunks: string[] };
  chunk: (name: string) => Node;
}

function patchPage(chunks: Map<string, PagePatches>, chunk: string, entry: string, page: number, patch: Node) {
  let c = chunks.get(chunk);
  if (!c) chunks.set(chunk, (c = {}));
  const p = ((c[entry] ??= {})[page] ??= {});
  for (const [k, v] of Object.entries(patch)) {
    if (v && typeof v === 'object' && p[k] && typeof p[k] === 'object') Object.assign(p[k] as Node, v);
    else p[k] = v;
  }
}

/** The Thaumonomicon's texts over the built English book; enchantment ids by their place in the export's list. */
export function thaumOverlay(lang: BookLang, en: BuiltBook, enchantments: number[]): BookOverlay {
  const tabs = new Map((en.index.tabs as { key: string; name: string }[]).map((t) => [t.key, t]));
  const research = en.index.research as { key: string; name: string; about?: string; from?: string; chunk?: number }[];
  const byKey = new Map(research.map((r) => [r.key, r]));
  const shownEnchant = new Map<number, string>();
  const chunks = new Map<string, PagePatches>();
  const o = { tabs: {} as Texts, research: {} as Record<string, Node>, enchantments: {} as Texts };
  const loaded = new Map<string, Node>();
  const chunkOf = (name: string) => {
    if (!loaded.has(name)) loaded.set(name, en.chunk(name));
    return loaded.get(name)!;
  };
  for (const name of en.index.chunks) {
    for (const r of Object.values((chunkOf(name).research ?? {}) as Record<string, { pages?: Node[] }>)) {
      for (const p of r.pages ?? []) for (const e of (p.recipes ?? []) as Node[]) if (typeof e?.id === 'number' && typeof e.name === 'string') shownEnchant.set(e.id, e.name);
    }
  }
  let texts = 0, names = 0, skipped = 0;
  for (const [path, name] of Object.entries(lang.names)) {
    const s = path.split('/');
    if (s[0] === 'tabs' && s[2] === 'name' && tabs.has(s[1])) {
      if (tabs.get(s[1])!.name !== name) o.tabs[s[1]] = name;
    } else if (s[0] === 'research' && s[2] === 'name' && byKey.has(s[1])) {
      if (byKey.get(s[1])!.name !== name) (o.research[s[1]] ??= {}).name = name;
    } else if (s[0] === 'enchantments' && s[2] === 'name' && shownEnchant.has(enchantments[Number(s[1])])) {
      const id = enchantments[Number(s[1])];
      if (shownEnchant.get(id) !== name) o.enchantments[id] = name;
    } else {
      skipped++;
      continue;
    }
    names++;
  }
  for (const [path, text] of Object.entries(lang.texts)) {
    const s = path.split('/');
    const r = byKey.get(s[1]);
    if (s[0] === 'research' && r && s[2] === 'about' && s.length === 3) {
      // A copy on another tab shows its origin's subtitle.
      const all = research.filter((x) => (x.from ?? x.key) === s[1] && x.about !== undefined);
      if (!all.length) {
        skipped++;
        continue;
      }
      for (const x of all) (o.research[x.key] ??= {}).about = text;
    } else if (s[0] === 'research' && r && s[2] === 'pages' && s.length === 4 && r.chunk !== undefined) {
      const chunk = en.index.chunks[r.chunk];
      const page = ((chunkOf(chunk).research as Record<string, { pages?: Node[] }>)?.[s[1]]?.pages ?? [])[Number(s[3])];
      if (typeof page?.text !== 'string') {
        skipped++;
        continue;
      }
      patchPage(chunks, chunk, s[1], Number(s[3]), { text });
    } else {
      skipped++;
      continue;
    }
    texts++;
  }
  return { index: o, chunks, texts, names, skipped };
}

/** The Tinkers' Construct manuals' texts, as a patch over the built English index (its lists by place). */
export function tinkerOverlay(lang: BookLang, en: Node): BookOverlay {
  const over: Node = {};
  let texts = 0, names = 0, skipped = 0;
  const put = (path: string, said: string): boolean => {
    const at: string[] = [];
    let v: unknown = en;
    for (const seg of path.split('/')) {
      const i = Array.isArray(v) && v.some((x) => (x as Node | null)?.key !== undefined) ? String(v.findIndex((x) => (x as Node | null)?.key === seg)) : seg;
      v = v && typeof v === 'object' && Object.hasOwn(v, i) ? (v as Node)[i] : undefined;
      at.push(i);
    }
    if (typeof v !== 'string') return false;
    let o = over;
    for (const k of at.slice(0, -1)) o = (o[k] ??= {}) as Node;
    o[at[at.length - 1]] = said;
    return true;
  };
  for (const [path, name] of Object.entries(lang.names)) if (put(path, name)) names++; else skipped++;
  for (const [path, text] of Object.entries(lang.texts)) if (put(path, lineBreaks(text))) texts++; else skipped++;
  return { index: { over }, chunks: new Map(), texts, names, skipped };
}

/** The Lexica Botania's texts over the built English book. */
export function lexicaOverlay(lang: BookLang, en: BuiltBook): BookOverlay {
  const cats = new Map((en.index.categories as { key: string; name: string }[]).map((c) => [c.key, c]));
  const entries = new Map((en.index.entries as { key: string; name: string; tagline?: string; from?: string; chunk?: number }[]).map((e) => [e.key, e]));
  const chunks = new Map<string, PagePatches>();
  const o = { categories: {} as Texts, entries: {} as Record<string, Node> };
  const loaded = new Map<string, Node>();
  const pageOf = (key: string, i: number): Node | undefined => {
    const e = entries.get(key);
    if (e?.chunk === undefined) return undefined;
    const name = en.index.chunks[e.chunk];
    if (!loaded.has(name)) loaded.set(name, en.chunk(name));
    return ((loaded.get(name)!.entries as Record<string, Node[]>)?.[key] ?? [])[i];
  };
  let texts = 0, names = 0, skipped = 0;
  for (const [path, name] of Object.entries(lang.names)) {
    const s = path.split('/');
    const key = shortKey(s[1] ?? '');
    const e = entries.get(key);
    if (s[0] === 'categories' && s[2] === 'name' && cats.has(key)) {
      if (cats.get(key)!.name !== name) o.categories[key] = name;
    } else if (s[0] === 'entries' && e && s.length === 3 && (s[2] === 'name' || (s[2] === 'from' && e.from !== undefined))) {
      if (e[s[2] as 'name' | 'from'] !== name) (o.entries[key] ??= {})[s[2]] = name;
    } else if (s[0] === 'entries' && s[2] === 'pages' && s[4] === 'recipes' && s[6] === 'name' && s.length === 7) {
      const r = ((pageOf(key, Number(s[3]))?.recipes ?? []) as Node[])[Number(s[5])];
      if (typeof r?.name !== 'string') {
        skipped++;
        continue;
      }
      if (r.name !== name) patchPage(chunks, en.index.chunks[e!.chunk!], key, Number(s[3]), { recipes: { [s[5]]: { name } } });
    } else {
      skipped++;
      continue;
    }
    names++;
  }
  for (const [path, text] of Object.entries(lang.texts)) {
    const s = path.split('/');
    const key = shortKey(s[1] ?? '');
    const e = entries.get(key);
    if (s[0] === 'entries' && e && s[2] === 'tagline' && s.length === 3 && e.tagline !== undefined) {
      (o.entries[key] ??= {}).tagline = text;
    } else if (s[0] === 'entries' && e && s[2] === 'pages' && (s.length === 4 || (s.length === 5 && s[4] === 'top'))) {
      const field = s.length === 4 ? 'text' : 'top';
      if (typeof pageOf(key, Number(s[3]))?.[field] !== 'string') {
        skipped++;
        continue;
      }
      patchPage(chunks, en.index.chunks[e.chunk!], key, Number(s[3]), { [field]: text });
    } else {
      skipped++;
      continue;
    }
    texts++;
  }
  return { index: o, chunks, texts, names, skipped };
}

// ---------------------------------------------------------------- one language

export interface Counts { [part: string]: [number, number] | number }
export interface LangEntry {
  code: string;
  name: string;
  native: string;
  parts: string[];
  counts: Counts;
}

export interface Inputs {
  /** NEI's items.json, tooltips.json and handlers.json; null without recipe views. */
  nei: { keys: string[]; names: string[]; lines: Record<string, string[]>; handlers: { id: string; name: string; tab?: string }[] } | null;
  /** The questbook and its items.json. */
  quests: { quests: Map<string, Named>; lines: Map<string, Named>; items: Record<string, { n: string }> } | null;
  thaum: { book: BuiltBook; enchantments: number[] } | null;
  lexica: BuiltBook | null;
  /** The Tinkers' Construct manuals' index, which has their pages. */
  tinker: Node | null;
  /** The English books' source: the guide's dir, its pack's sha256 and, when the guide was built, where its files went. */
  guide: { src: string; pack: string | null; files: Record<string, Node | null> | null };
}

const json = (v: unknown) => JSON.stringify(v);
const sorted = <T>(o: Record<string, T>) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));

/** Writes one language's parts under out/<code>/; notes get what was left out and why. */
export async function buildLanguage(code: string, file: LangFile, booksDir: string | null, en: Inputs, out: string, notes: string[]): Promise<LangEntry | null> {
  if (file.format !== 'nhqe-lang-1' || file.locale !== code) {
    notes.push(`${code}: not a lang file of this language (${file.format}, ${file.locale}); left out.`);
    return null;
  }
  const dir = join(out, code);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const [name, native] = LANGUAGES[code] ?? [code, code];
  const entry: LangEntry = { code, name, native, parts: [], counts: {} };
  const put = (part: string, file: string, data: unknown) => {
    writeFileSync(join(dir, file), json(data));
    entry.parts.push(part);
  };
  if (en.nei) {
    const { keys, names, lines, handlers } = en.nei;
    const enName = new Map(keys.map((k, i) => [k, names[i]]));
    const texts = textsFor(keys, (k) => enName.get(k), file.items, file.fluids);
    put('names', 'names.json', { names: sorted(texts) });
    entry.counts.names = [Object.keys(texts).length, keys.length];
    const tipKeys = Object.keys(lines).map((i) => keys[Number(i)]);
    const enTip = new Map(Object.entries(lines).map(([i, l]) => [keys[Number(i)], l.join('\n')]));
    const tips = textsFor(tipKeys, (k) => enTip.get(k), file.tooltips, {});
    put('tooltips', 'tooltips.json', { lines: sorted(Object.fromEntries(Object.entries(tips).map(([k, t]) => [k, t.split('\n')]))) });
    entry.counts.tooltips = [Object.keys(tips).length, tipKeys.length];
    const nei = { handlers: {} as Texts, tabs: {} as Texts };
    for (const h of handlers) {
      const n = file.handlers[h.id] ?? (HANDLER_WORDS[h.id] && file.words?.[HANDLER_WORDS[h.id]]), t = file.tabs[h.id];
      if (n !== undefined && n !== h.name) nei.handlers[h.id] = n;
      if (t !== undefined && t !== (h.tab ?? h.name) && t !== (n ?? h.name)) nei.tabs[h.id] = t;
    }
    put('nei', 'nei.json', nei);
    entry.counts.handlers = [Object.keys(nei.handlers).length, handlers.length];
  }
  const words = Object.fromEntries(Object.entries(file.words ?? {}).filter(([k]) => usesWord(k)));
  if (Object.keys(words).length) {
    put('words', 'words.json', { words: sorted(words) });
    entry.counts.words = Object.keys(words).length;
  }
  if (en.quests) {
    const quests = questTexts(file.quests, en.quests.quests), lines = questTexts(file.questLines, en.quests.lines);
    const keys = Object.keys(en.quests.items);
    const items = textsFor(keys, (k) => en.quests!.items[k]?.n, file.items, file.fluids);
    put('quests', 'quests.json', { quests: sorted(quests), lines: sorted(lines), items: sorted(items) });
    entry.counts.quests = [Object.keys(quests).length, en.quests.quests.size];
    entry.counts.questLines = [Object.keys(lines).length, en.quests.lines.size];
  }
  if (booksDir && existsSync(booksDir)) {
    const langPack = readPack(join(booksDir, 'guide', 'guide.json'));
    if (!en.guide.pack || langPack !== en.guide.pack) {
      notes.push(`${code}: books from guide pack ${langPack?.slice(0, 12) ?? 'unknown'}, the English books from ${en.guide.pack?.slice(0, 12) ?? 'none'}; its books are left out.`);
    } else {
      if (en.guide.files) {
        const s = await buildGuide(en.guide.src, join(dir, 'guide'), false, undefined, { dir: join(booksDir, 'guide'), known: en.guide.files, prefix: `../../lang/${code}/guide/` });
        entry.parts.push('guide');
        entry.counts.guide = s.pages;
        for (const m of s.missing) notes.push(`${code}: guide file missing: ${m}`);
      }
      const books: [string, BuildBookFn][] = [
        ['thaum', (l) => en.thaum && thaumOverlay(l, en.thaum.book, en.thaum.enchantments)],
        ['lexica', (l) => en.lexica && lexicaOverlay(l, en.lexica)],
        ['tinker', (l) => en.tinker && tinkerOverlay(l, en.tinker)],
      ];
      for (const [book, build] of books) {
        const f = join(booksDir, `${book}.json`);
        if (!existsSync(f)) continue;
        const l = JSON.parse(readFileSync(f, 'utf8')) as BookLang & { format?: string; book?: string; locale?: string };
        if (l.format !== 'nhqe-book-lang-1' || l.book !== book || l.locale !== code) {
          notes.push(`${code}: ${book}.json isn't this language's ${book}; left out.`);
          continue;
        }
        const o = build(l);
        if (!o) continue;
        writeBook(join(dir, book), o);
        entry.parts.push(book);
        entry.counts[book] = o.texts + o.names;
        if (o.skipped) notes.push(`${code}: ${o.skipped} ${book} texts and names where the English site shows none, left out.`);
      }
    }
  }
  return entry;
}
type BuildBookFn = (l: BookLang) => BookOverlay | null;

function readPack(file: string): string | null {
  if (!existsSync(file)) return null;
  return (JSON.parse(readFileSync(file, 'utf8')) as { pack?: { sha256?: string } }).pack?.sha256 ?? null;
}

/** index.json with the names, and one file per English chunk with its pages' texts. */
function writeBook(dir: string, o: BookOverlay) {
  mkdirSync(dir, { recursive: true });
  const chunks: Texts = {};
  for (const [enChunk, patches] of [...o.chunks].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const data = json({ pages: patches });
    const name = `${sha1(data).slice(0, 20)}.json`;
    writeFileSync(join(dir, name), data);
    chunks[enChunk] = name;
  }
  writeFileSync(join(dir, 'index.json'), json({ ...o.index, chunks }));
}

// ---------------------------------------------------------------- all of them

const readJson = <T>(file: string): T | null => (existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as T) : null);

function builtBook(dir: string): BuiltBook | null {
  const index = readJson<BuiltBook['index']>(join(dir, 'index.json'));
  return index && { index, chunk: (name) => JSON.parse(readFileSync(join(dir, name), 'utf8')) };
}

/** What the English site has, from the data dir and the game data's English books. */
export function readInputs(gameData: string, data: string): Inputs {
  const items = readJson<{ keys: string[]; names: string[] }>(join(data, 'nei', 'items.json'));
  const tooltips = readJson<{ lines: Record<string, string[]> }>(join(data, 'nei', 'tooltips.json'));
  const handlers = readJson<{ handlers: { id: string; name: string; tab?: string }[] }>(join(data, 'nei', 'handlers.json'));
  const book = readJson<{ quests: Record<string, Named>; lines: (Named & { id: string })[] }>(join(data, 'questbook.json'));
  const questItems = readJson<{ items: Record<string, { n: string }> }>(join(data, 'items.json'));
  const thaum = builtBook(join(data, 'books', 'thaumonomicon'));
  const thaumSrc = readJson<{ enchantments?: { id: number }[] }>(join(gameData, 'books', 'thaum', 'thaum.json'));
  const guideSrc = join(gameData, 'books', 'guide');
  const files = readJson<Record<string, Node | null>>(join(gameData, 'books', 'guide-files.json'));
  return {
    nei: items && { keys: items.keys, names: items.names, lines: tooltips?.lines ?? {}, handlers: handlers?.handlers ?? [] },
    quests: book && { quests: new Map(Object.entries(book.quests)), lines: new Map(book.lines.map((l) => [l.id, l])), items: questItems?.items ?? {} },
    thaum: thaum && { book: thaum, enchantments: (thaumSrc?.enchantments ?? []).map((e) => e.id) },
    lexica: builtBook(join(data, 'books', 'lexica')),
    tinker: readJson<Node>(join(data, 'books', 'tinkers', 'index.json')),
    guide: { src: guideSrc, pack: readPack(join(guideSrc, 'guide.json')), files: existsSync(join(data, 'books', 'guide', 'index.json')) ? files : null },
  };
}

interface Marker { build?: string; files?: Record<string, string> }

/** Builds every language the lang stage's marker lists into data/lang/; null when there is none. */
export async function buildLang(gameData: string, data: string, notes: string[]) {
  const src = join(gameData, 'lang');
  const out = join(data, 'lang');
  rmSync(out, { recursive: true, force: true });
  const marker = readJson<Marker>(join(src, 'lang.stages.json'));
  if (!marker) return null;
  const codes = Object.keys(marker.files ?? {}).flatMap((n) => /^lang\.(\w+)\.json\.gz$/.exec(n)?.[1] ?? []);
  const order = Object.keys(LANGUAGES);
  codes.sort((a, b) => ((order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99)) || (a < b ? -1 : 1));
  const en = readInputs(gameData, data);
  const languages: LangEntry[] = [];
  for (const code of codes) {
    const f = join(src, `lang.${code}.json.gz`);
    if (!existsSync(f)) {
      notes.push(`${code}: not in the game data; left out.`);
      continue;
    }
    try {
      const file = JSON.parse(gunzipSync(readFileSync(f)).toString('utf8')) as LangFile;
      const books = existsSync(join(src, code)) ? join(src, code) : null;
      const e = await buildLanguage(code, file, books, en, out, notes);
      if (e) languages.push(e);
    } catch (e) {
      rmSync(join(out, code), { recursive: true, force: true });
      notes.push(`${code}: couldn't be built, left out: ${String((e as Error)?.message ?? e).split('\n')[0]}`);
    }
  }
  if (!languages.length) {
    rmSync(out, { recursive: true, force: true });
    return null;
  }
  const index = { format: FORMAT, build: marker.build ?? null, credit: CREDIT, languages };
  writeFileSync(join(out, 'index.json'), json(index));
  return index;
}

async function main(argv: string[]) {
  const summary = argv.includes('--summary');
  const [gameData, data] = argv.filter((a) => a !== '--summary');
  if (!gameData || !data) {
    console.error('Usage: node scripts/build-lang.ts <game-data dir> <data dir> [--summary]');
    process.exit(2);
  }
  const notes: string[] = [];
  let index: Awaited<ReturnType<typeof buildLang>>;
  try {
    index = await buildLang(resolve(gameData), resolve(data), notes);
  } catch (e) {
    rmSync(join(resolve(data), 'lang'), { recursive: true, force: true });
    console.error(e);
    console.log(`::error title=Translations not built::${String((e as Error)?.message ?? e).split('\n')[0]}`);
    process.exitCode = 1;
    return;
  }
  const count = (c: [number, number] | number | undefined) => (c === undefined ? '-' : typeof c === 'number' ? String(c) : `${c[0]} of ${c[1]}`);
  const parts = ['names', 'tooltips', 'handlers', 'words', 'quests', 'questLines', 'guide', 'thaum', 'lexica', 'tinker'];
  const text = index
    ? [`**Translations**: ${index.languages.map((l) => l.code).join(', ')}`, '', `| Language | ${parts.join(' | ')} |`, `|---|${parts.map(() => '--:').join('|')}|`,
      ...index.languages.map((l) => `| ${l.code} | ${parts.map((p) => count(l.counts[p])).join(' | ')} |`), '', ...notes.map((n) => `- ${n}`)].join('\n')
    : ['**Translations**: none built.', ...notes.map((n) => `- ${n}`)].join('\n');
  console.log(text);
  for (const n of notes) console.log(`::warning title=Translations::${n}`);
  if (summary && process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
