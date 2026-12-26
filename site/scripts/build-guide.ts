// Turns the exporter's books/guide/ (GuideNH pages, phase 5b) into the site's guide data: index.json, pages in
// chunks named by content, pictures re-encoded and scaled down, LaTeX as it is. A scene's structure file (.snbt) is
// named by its sha1 (the 3D data has it) with its size; a ponder's first keyframe goes into its tag. Templates are put into the
// pages that use them, previews.json has what the Worker says about a page in link previews, and quests.json
// the pages bound to each quest.
// With --edit (dev builds), edit.json has each page's file in the guide pack's repo at the pack's tag.
// Usage: node scripts/build-guide.ts <books/guide dir> <out dir> [--edit] [--summary]

import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { expandPage, isMadeUp, pictureOf, summaryOf, templateOf, type Drawn } from '../src/guide/expand.ts';
import { ponderStart, snbtSize } from '../src/guide/scenes.ts';
import { questPages } from '../src/guide/lookup.ts';
import { titleOf, type GuideNode, type PageEntry } from '../src/guide/model.ts';
import type { QuestPages } from '../src/guideEntry.ts';
import type { GuideEdit } from '../src/edit/editData.ts';

export const FORMAT = 'nh-quest-editor.guide.v1';
/** Pictures wider than this are scaled down: about twice the reader's page width. */
export const MAX_WIDTH = 1024;
/** Pages are grouped into chunks of about this many bytes of JSON. */
export const CHUNK_BYTES = 100_000;
/** Pictures this small (and not scaled) stay lossless: pixel art and GUI shots. */
const LOSSLESS_PIXELS = 256 * 256;
/** Pictures by name; of an animated one only the first frame is kept. */
const PICTURE = /\.(png|jpe?g|gif|webp)$/i;
const SCENE = /\.(snbt|json)$/i;
const LICENSE_URL = 'https://creativecommons.org/licenses/by-nc-sa/4.0/';
export const PACK_REPO = 'GTNewHorizons/GTNH-Guide-Pack';

/** "ns:path.md" -> its English file in the pack's repo. */
export const packPath = (id: string) => {
  const m = /^([a-z0-9_.-]+):([\w./-]+\.md)$/.exec(id);
  return m && !m[2].split('/').includes('..') ? `assets/${m[1]}/guidenh/_en_us/${m[2]}` : null;
};

interface Nav {
  title?: string;
  parent?: string;
  position?: number;
  icon?: { item?: string; name?: string };
}
interface Entry {
  id: string;
  guide: string;
  file: string;
  title?: string;
  navigation?: Nav;
  itemKeys?: { item?: string; fluid?: string; name?: string }[];
  bindings?: unknown[];
  categories?: string | string[];
}
interface GuideJson {
  format: string;
  guideNhVersion?: string;
  pack?: { version?: string; gameVersion?: string; sha256?: string };
  language?: string;
  license?: string;
  guides: { id: string; namespace: string; pages: number }[];
  pages: Entry[];
}
type Node = Record<string, unknown>;

export interface Picture {
  data: Buffer;
  ext: string;
  width: number;
  height: number;
}

/** Scales a picture to at most MAX_WIDTH wide and re-encodes it; the smaller of that and the original when not scaled. */
export async function encodePicture(input: Buffer): Promise<Picture> {
  const meta = await sharp(input).metadata();
  const width = meta.width ?? 0, height = meta.height ?? 0;
  const scale = width > MAX_WIDTH;
  let img = sharp(input);
  if (scale) img = img.resize({ width: MAX_WIDTH });
  const lossless = !scale && width * height <= LOSSLESS_PIXELS;
  const data = await img.webp(lossless ? { lossless: true, exact: true, effort: 6 } : { quality: 90, effort: 6, alphaQuality: 100 }).toBuffer();
  if (!scale && data.length >= input.length && meta.format === 'png') return { data: input, ext: 'png', width, height };
  return { data, ext: 'webp', width, height };
}

/** Groups pages, in order, into chunks of about `target` bytes; a guide never shares a chunk with another. */
export function chunkPages<T extends { guide: string; bytes: number }>(pages: T[], target = CHUNK_BYTES): T[][] {
  const chunks: T[][] = [];
  let cur: T[] = [], size = 0;
  for (const p of pages) {
    if (cur.length && (cur[0].guide !== p.guide || size + p.bytes > target)) {
      chunks.push(cur);
      cur = [];
      size = 0;
    }
    cur.push(p);
    size += p.bytes;
  }
  if (cur.length) chunks.push(cur);
  return chunks;
}

/** Calls fn on every node of a page tree that names a file. */
export function eachFileNode(node: unknown, fn: (n: Node) => void) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const c of node) eachFileNode(c, fn);
    return;
  }
  const n = node as Node;
  if (typeof n.asset === 'string' || (n.latex && typeof (n.latex as Node).src === 'string')) fn(n);
  for (const v of Object.values(n)) if (v && typeof v === 'object') eachFileNode(v, fn);
}

/** The items and fluids a page says it is about, as it writes them: GuideNH reads them as patterns. */
function idsOf(frontmatter: unknown): string[] {
  const { item_ids, fluid_ids } = (frontmatter ?? {}) as Node;
  const list = (v: unknown) => (Array.isArray(v) ? v : [v]).filter((s): s is string => typeof s === 'string');
  return [...list(item_ids), ...list(fluid_ids).map((f) => `fluid:${f}`)];
}

const firstLine = (e: unknown) => String((e as Error)?.message ?? e).split('\n')[0];
const sha1 = (b: Buffer | string) => createHash('sha1').update(b).digest('hex');

export interface Stats {
  pages: number;
  /** edit.json, written with --edit. */
  editBytes?: number;
  chunks: number;
  pictures: number;
  pictureBytesIn: number;
  pictureBytesOut: number;
  latex: number;
  scenes: number;
  ponders: number;
  missing: string[];
  /** Other trouble, with the page it is on. */
  warnings: string[];
  files: number;
  bytes: number;
}

export async function buildGuide(src: string, out: string, edit = false): Promise<Stats> {
  const guide = JSON.parse(readFileSync(join(src, 'guide.json'), 'utf8')) as GuideJson;
  if (guide.format !== 'nh-quest-editor.books.guide.v1') throw new Error(`unknown guide format ${guide.format}`);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, 'pages'), { recursive: true });
  const stats: Stats = { pages: 0, chunks: 0, pictures: 0, pictureBytesIn: 0, pictureBytesOut: 0, latex: 0, scenes: 0, ponders: 0, missing: [], warnings: [], files: 0, bytes: 0 };
  const write = (rel: string, data: Buffer | string) => {
    mkdirSync(join(out, rel, '..'), { recursive: true });
    writeFileSync(join(out, rel), data);
    stats.files++;
    stats.bytes += Buffer.byteLength(data);
  };

  // Every file a page names, written once under its new name.
  const done = new Map<string, Node | null>();
  const fileFor = async (from: string, kind: 'picture' | 'latex', page: string): Promise<Node | null> => {
    if (done.has(from)) return done.get(from)!;
    const path = join(src, from);
    let result: Node | null = null;
    if (!existsSync(path)) {
      stats.missing.push(from);
    } else if (kind === 'latex') {
      const data = readFileSync(path);
      const name = `latex/${sha1(data).slice(0, 20)}.png`;
      write(name, data);
      stats.latex++;
      result = { src: name };
    } else {
      const input = readFileSync(path);
      const pic = await encodePicture(input).catch((e) => void stats.warnings.push(`${page}: picture ${from} can't be read: ${firstLine(e)}`));
      if (pic) {
        const name = `img/${sha1(pic.data).slice(0, 20)}.${pic.ext}`;
        write(name, pic.data);
        stats.pictures++;
        stats.pictureBytesIn += input.length;
        stats.pictureBytesOut += pic.data.length;
        result = { src: name, size: [pic.width, pic.height] };
      }
    }
    done.set(from, result);
    return result;
  };

  const sorted = [...guide.pages].sort((a, b) => (a.guide === b.guide ? (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) : a.guide < b.guide ? -1 : 1));
  const bodies: { entry: Entry; guide: string; body: Node; bytes: number }[] = [];
  const read = (entry: Entry) => JSON.parse(readFileSync(join(src, entry.file), 'utf8')) as Node & { tree?: { children?: GuideNode[] }; formulas?: Drawn };
  const templates = new Map<string, GuideNode[]>();
  /** The formulas in templates, which the pages that use them don't list. */
  const drawn: Drawn = {};
  for (const e of sorted) {
    const name = templateOf(e.id);
    if (!name) continue;
    const page = read(e);
    templates.set(name, page.tree?.children ?? []);
    Object.assign(drawn, page.formulas);
  }
  const shown = sorted.filter((e) => !isMadeUp(e.id) && !templateOf(e.id));
  const previews: Record<string, unknown[]> = {};
  for (const entry of shown) {
    const page = read(entry);
    const warn = (what: string) => stats.warnings.push(`${entry.id}: ${what}`);
    // A copy, so that the templates' own nodes stay as they are.
    if (page.tree?.children) page.tree = structuredClone({ ...page.tree, children: expandPage(page.tree.children, (name) => templates.get(name), { ...drawn, ...page.formulas }, warn) });
    // A set: what a template is given may be in the page more than once.
    const nodes = new Set<Node>();
    eachFileNode(page.tree, (n) => nodes.add(n));
    for (const n of nodes) {
      if (n.latex) {
        const latex = n.latex as Node;
        const f = await fileFor(latex.src as string, 'latex', entry.id);
        if (f) latex.src = f.src;
        else delete latex.src;
      } else if (PICTURE.test(n.asset as string)) {
        const f = await fileFor(n.asset as string, 'picture', entry.id);
        if (f) {
          n.asset = f.src;
          n.assetSize = f.size;
        } else delete n.asset;
      } else {
        const from = n.asset as string;
        const path = join(src, from);
        if (!SCENE.test(from)) warn(`unknown kind of file: ${from}`);
        else if (!existsSync(path)) stats.missing.push(from);
        else if (/\.snbt$/i.test(from)) {
          // The 3D data has the structure under the sha1 of these bytes.
          const data = readFileSync(path);
          n.scene = sha1(data);
          const size = snbtSize(data.toString('utf8'));
          if (size) n.sceneSize = size;
          stats.scenes++;
        } else {
          let start: unknown = null;
          try {
            start = ponderStart(JSON.parse(readFileSync(path, 'utf8')));
          } catch (e) {
            warn(`ponder ${from} can't be read: ${firstLine(e)}`);
          }
          if (start) n.ponder = start;
          stats.ponders++;
        }
        delete n.asset;
      }
    }
    const pic = pictureOf(page.tree?.children ?? []);
    const text = page.error ? '' : summaryOf(page.tree?.children ?? []);
    previews[entry.id] = [entry.title ?? '', text, ...(pic ? [pic.asset, ...pic.assetSize!] : [])];
    const body: Node = { frontmatter: page.frontmatter ?? {}, tree: page.tree };
    if (page.error) Object.assign(body, { error: page.error, source: page.source });
    bodies.push({ entry, guide: entry.guide, body, bytes: JSON.stringify(body).length });
  }

  const chunkOf = new Map<string, number>();
  const chunkNames: string[] = [];
  for (const chunk of chunkPages(bodies)) {
    const json = JSON.stringify({ pages: Object.fromEntries(chunk.map((p) => [p.entry.id, p.body])) });
    const name = `pages/${sha1(json).slice(0, 20)}.json`;
    write(name, json);
    for (const p of chunk) chunkOf.set(p.entry.id, chunkNames.length);
    chunkNames.push(name);
  }

  const index = {
    format: FORMAT,
    guideNhVersion: guide.guideNhVersion ?? null,
    pack: { version: guide.pack?.version ?? null, gameVersion: guide.pack?.gameVersion ?? null, sha256: guide.pack?.sha256 ?? null },
    language: guide.language ?? 'en_us',
    license: guide.license ?? 'GTNH-Guide-Pack: CC BY-NC-SA 4.0',
    licenseUrl: LICENSE_URL,
    guides: guide.guides.map((g) => ({ id: g.id, namespace: g.namespace, pages: shown.filter((e) => e.guide === g.id).length })),
    chunks: chunkNames,
    pages: bodies.map(({ entry: e, body }) => {
      const p: Node = { id: e.id, guide: e.guide, chunk: chunkOf.get(e.id) };
      if (e.title) p.title = e.title;
      const nav = e.navigation;
      if (nav) {
        if (nav.parent) p.parent = nav.parent;
        if (typeof nav.position === 'number') p.position = nav.position;
        if (nav.icon?.item) p.icon = nav.icon.item;
        p.nav = true;
      }
      const ids = (e.itemKeys ?? []).map((k) => k.item ?? k.fluid).filter(Boolean);
      if (ids.length) p.item_ids = ids;
      const raw = idsOf(body.frontmatter);
      if (raw.length) p.ids = raw;
      if (e.bindings?.length) p.bindings = e.bindings;
      if (e.categories?.length) p.categories = [e.categories].flat();
      return p;
    }),
  };
  const entries = new Map((index.pages as unknown as PageEntry[]).map((p) => [p.id, p]));
  const quests: QuestPages = {};
  for (const [id, links] of questPages([...entries.values()])) quests[id] = links.map((l) => [l.page!, titleOf(entries.get(l.page!)!)]);
  write('quests.json', JSON.stringify(quests));
  write('previews.json', JSON.stringify(previews));
  if (edit && guide.pack?.version) {
    const pages = Object.fromEntries(sorted.filter((e) => !isMadeUp(e.id)).flatMap((e) => {
      const path = packPath(e.id);
      if (!path) stats.warnings.push(`${e.id}: no file in the pack's repo`);
      return path ? [[e.id, path]] : [];
    }));
    const data = JSON.stringify({ v: 1, repo: PACK_REPO, ref: guide.pack.version, pages } satisfies GuideEdit);
    write('edit.json', data);
    stats.editBytes = Buffer.byteLength(data);
  }
  // Last: a version with this file is one with a guide (move-versions.ts).
  write('index.json', JSON.stringify(index));
  stats.pages = shown.length;
  stats.chunks = chunkNames.length;
  return stats;
}

const mb = (n: number) => `${(n / 1048576).toFixed(1)} MiB`;

async function main(argv: string[]) {
  const summary = argv.includes('--summary');
  const [src, out] = argv.filter((a) => a !== '--summary' && a !== '--edit');
  if (!src || !out) {
    console.error('Usage: node scripts/build-guide.ts <books/guide dir> <out dir> [--edit] [--summary]');
    process.exit(2);
  }
  const say = (text: string) => {
    if (summary && process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n\n');
  };
  let s: Stats;
  try {
    s = await buildGuide(resolve(src), resolve(out), argv.includes('--edit'));
  } catch (e) {
    // Nothing half-written stays, so the site has no guide rather than a broken one.
    rmSync(resolve(out), { recursive: true, force: true });
    console.error(e);
    console.log(`::error title=Guide not built::${firstLine(e)}`);
    say(`**Guide**: not built, so the site has none. ${firstLine(e)}`);
    process.exitCode = 1;
    return;
  }
  const text = [
    `**Guide**: ${s.pages} pages in ${s.chunks} chunks, ${s.pictures} pictures (${mb(s.pictureBytesIn)} -> ${mb(s.pictureBytesOut)}), ` +
      `${s.latex} LaTeX, ${s.scenes} scene structures, ${s.ponders} ponders; ${s.files} files, ${mb(s.bytes)}.`,
    ...(s.editBytes ? [`- edit.json ${(s.editBytes / 1024).toFixed(1)} KB`] : []),
    ...(s.missing.length ? [`- Missing files: ${s.missing.join(', ')}`] : []),
    ...s.warnings.map((w) => `- ${w}`),
  ].join('\n');
  console.log(text);
  for (const m of s.missing) console.log(`::warning title=Guide file missing::${m}`);
  for (const w of s.warnings) console.log(`::warning title=Guide::${w}`);
  say(text);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
