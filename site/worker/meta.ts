// Link previews for recipe, quest and book pages: which addresses get one, and the tags that name the
// picture. Kept free of Workers types so the tests can run it.

import { shardOf, type NeiHandlers } from '../src/nei/model.ts';
import { matchPath, pathOf, recipeOfPage, ROUTES, type BookId, type RouteTable } from '../src/routes.ts';
import { idOf } from '../src/guide/model.ts';
import type { QuestbookData } from '../src/lib/model.ts';

export type Mode = 'recipe' | 'usage' | 'quest';

const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return '';
  }
};

/** A 404 gets its folder's headers, a year's keeping for /app/: a file asked for during a deploy would stay missing. */
export function keepNoMiss(res: Response): Response {
  if (res.status !== 404) return res;
  const out = new Response(res.body, res);
  out.headers.set('cache-control', 'no-store');
  return out;
}

/**
 * A preview page's parameters from its path (/recipe/<item>/<handler>/<page>, /usage/...,
 * /quest/<id>, with ?v=<version>) or, for the picture, the query. Null when the address isn't one
 * (or looks wrong).
 */
export function previewParams(url: URL): URLSearchParams | null {
  const q = url.searchParams;
  const at = matchPath(url.pathname);
  let mode: Mode | null = null, item: string | null = null, handler: string | null = null, page: string | null = null;
  if (at && at.page && (ROUTES as RouteTable)[at.page].preview) {
    mode = at.page as Mode;
    [item = null, handler = null, page = null] = at.args.map(decode);
  } else if (url.pathname === '/preview.png') {
    mode = q.has('recipe') ? 'recipe' : q.has('usage') ? 'usage' : q.has('quest') ? 'quest' : null;
    if (mode) [item, handler, page] = [q.get(mode), q.get('handler'), q.get('page')];
  }
  if (!mode || !item || item.length > 300) return null;
  if (mode === 'quest') item = item.replace(/=+$/, '');
  if (mode === 'quest' && !/^[\w+/-]{1,64}$/.test(item)) return null;
  const out = new URLSearchParams({ [mode]: item });
  if (handler && mode !== 'quest') {
    if (handler.length > 200) return null;
    out.set('handler', handler);
    if (page && ((/^\d{1,4}$/.test(page) && Number(page) > 1) || recipeOfPage(page) !== undefined)) out.set('page', page);
  }
  const v = q.get('v');
  if (v && /^[\w.+-]{1,40}$/.test(v)) out.set('v', v);
  return out;
}

/** What scripts/build-guide.ts says of each guide page: title, start of its text, and its first picture with its size. */
export type GuidePreviews = Record<string, [title: string, text: string, picture?: string, width?: number, height?: number]>;

/** A page's link preview: its picture is the page's own (a file of the book's folder) or, by key, one of pictures.json's. */
export type BookTags = { title: string; description: string; key?: string; image?: string; width?: number };

const GUIDE_ABOUT = 'Guides to the mods and machines of GTNH.';

/** A guide page's tags; an unknown page gets the guide's own. */
export function guideTags(all: GuidePreviews | null, args: readonly string[]): BookTags | null {
  if (!all || typeof all !== 'object' || Array.isArray(all)) return null;
  const id = args.length ? idOf(args) : 'gregtech:index.md';
  const entry = Object.hasOwn(all, id) ? all[id] : null;
  if (!Array.isArray(entry)) return { title: 'GuideNH', description: GUIDE_ABOUT };
  const [title, text, picture, width] = entry;
  return {
    title: (typeof title === 'string' && title) || 'GuideNH', description: (typeof text === 'string' && text) || GUIDE_ABOUT, key: id,
    ...(typeof picture === 'string' && /^[\w./-]+$/.test(picture) && !picture.includes('..') ? { image: picture, width: typeof width === 'number' ? width : 0 } : {}),
  };
}

/** What scripts/build-thaum.ts says of the Thaumonomicon's tabs, entries and aspects: names, and our own words on an entry. */
export type ThaumPreviews = {
  tabs?: Record<string, string>;
  research?: Record<string, [name: string, words: string, tab: string]>;
  aspects?: Record<string, string>;
};

/** An address's title and description; null when the file isn't what it should be. An unknown entry or tab gets the book's own. */
export function thaumTags(all: ThaumPreviews | null, [tab = '', key = '']: readonly string[]): BookTags | null {
  const { tabs, research, aspects } = all && typeof all === 'object' ? all : {};
  if (!tabs || !research || typeof tabs !== 'object' || typeof research !== 'object') return null;
  const nameOf = (k: string) => (Object.hasOwn(tabs, k) && typeof tabs[k] === 'string' ? tabs[k] : '');
  if (tab === 'essentia') {
    const aspect = aspects && typeof aspects === 'object' && Object.hasOwn(aspects, key) && typeof aspects[key] === 'string' ? aspects[key] : '';
    return aspect
      ? { title: `${aspect} · Essentia Sources`, description: `The items that give ${aspect} essentia, and how much.`, key: `essentia/${key}` }
      : { title: 'Essentia Sources · Thaumonomicon', description: 'The items that give each aspect of essentia, and how much.' };
  }
  const entry = Object.hasOwn(research, key) ? research[key] : null;
  if (Array.isArray(entry) && entry[0] && typeof entry[0] === 'string') {
    const [title, words, at] = entry, on = nameOf(String(at));
    return { title, description: (typeof words === 'string' && words) || `Research in the Thaumonomicon${on && `, ${on} tab`}: its recipes, aspects and what it needs.`, key };
  }
  const name = nameOf(tab);
  if (name) return { title: `${name} · Thaumonomicon`, description: `The map of the ${name} research.` };
  return { title: 'Thaumonomicon', description: 'The research of Thaumcraft and its addons in GTNH: maps, recipes and aspects.' };
}

/** What scripts/build-lexica.ts says of the Lexica Botania's categories and entries: names, an entry's tagline with its author, and its multiblock pages' blocks. */
export type LexicaPreviews = {
  categories?: Record<string, string>;
  entries?: Record<string, [name: string, tagline: string, category: string, author?: string]>;
  structures?: Record<string, Record<string, string[]>>;
};

/** The blocks of the multiblock page at a Lexica address, which one of may be a structure's controller; null for other pages. */
export function lexicaBlocks(all: LexicaPreviews | null, [, key = '', page = '']: readonly string[]): string[] | null {
  const of = all?.structures && Object.hasOwn(all.structures, key) ? all.structures[key] : null;
  const list = of && typeof of === 'object' && Object.hasOwn(of, page) ? of[page] : null;
  return Array.isArray(list) && list.every((k) => typeof k === 'string') ? list : null;
}

/** BlockRenderer6343's two multiblock tabs, which list the structures (structures/index.json) and not NEI's tab list. */
export const STRUCTURE_TABS = ['blockrenderer6343.integration.gregtech.GTNEIMultiblockHandler', 'blockrenderer6343.integration.structurelib.StructureCompatNEIHandler'];
export type StructureList = { structures: { id: string; item: string }[]; uses?: string };
/** As the site's neiStructures: the exporter writes keys in lower case, meta 0 without "@0". */
export const structureKey = (key: string) => {
  const k = key.replace(/#.*$/, '');
  return (k.includes('@') ? k : `${k}@0`).toLowerCase();
};
const inTab = (tab: string, id: string) => (tab === STRUCTURE_TABS[0]) === id.startsWith('gt:');

/** How many pages an item has in a multiblock tab: the structures it is the controller of, or (with `uses`) is a block of. */
export function structurePages(p: URLSearchParams, list: StructureList | null, uses: Record<string, number[]> | null): number {
  const tab = p.get('handler') ?? '', key = structureKey(p.get(modeOf(p)) ?? '');
  if (!list?.structures || p.has('v')) return 0;
  if (modeOf(p) === 'recipe') return list.structures.filter((s) => structureKey(s.item) === key && inTab(tab, s.id)).length;
  const nums = uses && Object.entries(uses).find(([k]) => structureKey(k) === key)?.[1];
  return Array.isArray(nums) ? nums.filter((n) => list.structures[n] && inTab(tab, list.structures[n].id)).length : 0;
}

/** The structure whose controller is one of these blocks: its NEI multiblock tab's address parameters. */
export function structurePreview(list: StructureList | null, blocks: string[]): URLSearchParams | null {
  for (const b of blocks) {
    const s = list?.structures?.find((x) => structureKey(x.item) === structureKey(b));
    if (s) return new URLSearchParams({ recipe: s.item.includes('@') ? s.item : `${s.item}@0`, handler: STRUCTURE_TABS[s.id.startsWith('gt:') ? 0 : 1] });
  }
  return null;
}
/** As thaumTags; an entry's description is its tagline, whose that is, and its category. */
export function lexicaTags(all: LexicaPreviews | null, [category = '', key = '']: readonly string[]): BookTags | null {
  const { categories, entries } = all && typeof all === 'object' ? all : {};
  if (!categories || !entries || typeof categories !== 'object' || typeof entries !== 'object') return null;
  const nameOf = (k: string) => (Object.hasOwn(categories, k) && typeof categories[k] === 'string' ? categories[k] : '');
  const entry = Object.hasOwn(entries, key) ? entries[key] : null;
  if (Array.isArray(entry) && entry[0] && typeof entry[0] === 'string') {
    const [title, tagline, at, by] = entry;
    return { title, description: [typeof tagline === 'string' && tagline && (typeof by === 'string' ? `${tagline} (${by})` : tagline), nameOf(String(at)) || 'Lexica Botania'].filter(Boolean).join(' · '), key };
  }
  const name = nameOf(category);
  if (name) return { title: `${name} · Lexica Botania`, description: `The entries on ${name}.` };
  return { title: 'Lexica Botania', description: 'The book of Botania and its addons in GTNH: entries, recipes and mana costs.' };
}

/** What scripts/build-tinker.ts says of the Tinkers' Construct manuals: their names, and by "<book>/<page>" a page's name and the start of its text. */
export type TinkersPreviews = { books?: Record<string, string>; pages?: Record<string, [name: string, text: string]> };

export function tinkersTags(all: TinkersPreviews | null, [book = '', page = '1']: readonly string[]): BookTags | null {
  const { books, pages } = all && typeof all === 'object' ? all : {};
  if (!books || !pages || typeof books !== 'object' || typeof pages !== 'object') return null;
  const name = Object.hasOwn(books, book) && typeof books[book] === 'string' ? books[book] : '';
  if (!name) return { title: 'Tinkers\' Construct', description: 'The manuals of Tinkers\' Construct in GTNH: tools, materials, modifiers and the smeltery.' };
  const key = `${book}/${page}`, p = page !== '1' && Object.hasOwn(pages, key) ? pages[key] : null;
  if (Array.isArray(p) && p[0] && typeof p[0] === 'string') return { title: `${p[0]} · ${name}`, description: (typeof p[1] === 'string' && p[1]) || `A page of ${name}.`, key };
  return { title: name, description: 'A manual of Tinkers\' Construct in GTNH.', key: book };
}

/** What scripts/build-opencomputers.ts says of the OpenComputers manual's pages, by address: name and the start of its text. */
export type OpenComputersPreviews = { pages?: Record<string, [name: string, text: string]> };

export function openComputersTags(all: OpenComputersPreviews | null, args: readonly string[]): BookTags | null {
  const pages = all && typeof all === 'object' ? all.pages : null;
  if (!pages || typeof pages !== 'object') return null;
  const key = args.join('/'), p = key !== 'index' && Object.hasOwn(pages, key) ? pages[key] : null;
  const about = 'The manual of OpenComputers in GTNH, with Computronics: computers, robots, cards and upgrades.';
  if (Array.isArray(p) && p[0] && typeof p[0] === 'string') return { title: p[0], description: (typeof p[1] === 'string' && p[1]) || about, key };
  return { title: 'OpenComputers', description: about };
}

/** What scripts/build-hee.ts says of the Ender Compendium's pages: name and the start of our own text. */
export type HeePreviews = { pages?: Record<string, [name: string, text: string]> };

export function heeTags(all: HeePreviews | null, [id = '']: readonly string[]): BookTags | null {
  const pages = all && typeof all === 'object' ? all.pages : null;
  if (!pages || typeof pages !== 'object') return null;
  const p = Object.hasOwn(pages, id) ? pages[id] : null;
  const about = 'The End of Hardcore Ender Expansion in GTNH: its places, creatures, blocks and items.';
  if (Array.isArray(p) && p[0] && typeof p[0] === 'string') return { title: p[0], description: (typeof p[1] === 'string' && p[1]) || about, key: id };
  return { title: 'Ender Compendium', description: about };
}

/** What scripts/build-witchery.ts says of the Witchery books and their pages, and build-binnie.ts of the databases: name and the start of our own text. */
export type WitcheryPreviews = Record<'books' | 'pages', Record<string, [name: string, text: string]>>;

export function witcheryTags(
  all: WitcheryPreviews | null, [book = '', page = '']: readonly string[], name = 'Witchery', about = 'Rites, brews, plants, symbols and more from the books of Witchery in GTNH.',
): BookTags | null {
  if (!all || typeof all !== 'object' || !all.books || typeof all.books !== 'object') return null;
  const of = (list: unknown, id: string) => {
    const p = list && typeof list === 'object' && Object.hasOwn(list, id) ? (list as Record<string, unknown>)[id] : null;
    return Array.isArray(p) && p[0] && typeof p[0] === 'string' ? { title: p[0], description: typeof p[1] === 'string' ? p[1] : '', key: id } : null;
  };
  const b = of(all.books, book), p = b && page ? of(all.pages, `${book}/${page}`) : null;
  const found = p ?? b;
  return found ? { ...found, description: found.description || b?.description || about } : { title: name, description: about };
}

/** What scripts/build-draconic.ts says of the Draconic Evolution tablet's entries: name and the start of its text. */
export type DraconicPreviews = { entries?: Record<string, [name: string, text: string]> };

export function draconicTags(all: DraconicPreviews | null, [id = '']: readonly string[]): BookTags | null {
  const entries = all && typeof all === 'object' ? all.entries : null;
  if (!entries || typeof entries !== 'object') return null;
  const e = Object.hasOwn(entries, id) ? entries[id] : null;
  const about = 'The Information Tablet of Draconic Evolution: its items, machines and how to make them.';
  if (Array.isArray(e) && e[0] && typeof e[0] === 'string') return { title: e[0], description: (typeof e[1] === 'string' && e[1]) || about, key: id };
  return { title: 'Draconic Evolution', description: about };
}

/**
 * The books with link previews. A book's builder writes previews.json (read by `tags`) and icons.json (a page key -> the
 * item that pictures it) in data/latest/books/<id>/; scripts/book-pictures.ts turns icons.json into pictures.json.
 */
export interface BookPreview {
  /** Its page in src/routes.ts, and its folder. */
  id: BookId;
  name: string;
  /** The book's own item: the picture of a page without one (else the site's icon). */
  item?: string;
  tags(all: unknown, args: readonly string[]): BookTags | null;
  /** The blocks of a multiblock page, whose structure's NEI tab is its picture. */
  blocks?(all: unknown, args: readonly string[]): string[] | null;
}

export const BOOK_PREVIEWS: readonly BookPreview[] = [
  { id: 'guide', name: 'Guide', tags: (all, args) => guideTags(all as GuidePreviews, args) },
  { id: 'thaumonomicon', name: 'Thaumonomicon', item: 'Thaumcraft:ItemThaumonomicon@0', tags: (all, args) => thaumTags(all as ThaumPreviews, args) },
  {
    id: 'lexica', name: 'Lexica Botania', item: 'Botania:lexicon@0',
    tags: (all, args) => lexicaTags(all as LexicaPreviews, args), blocks: (all, args) => lexicaBlocks(all as LexicaPreviews, args),
  },
  { id: 'tinkers', name: 'Tinkers\' Construct', item: 'TConstruct:manualBook@0', tags: (all, args) => tinkersTags(all as TinkersPreviews, args) },
  { id: 'opencomputers', name: 'OpenComputers', item: 'OpenComputers:case1@0', tags: (all, args) => openComputersTags(all as OpenComputersPreviews, args) },
  { id: 'draconic', name: 'Draconic Evolution', item: 'DraconicEvolution:infoTablet@0', tags: (all, args) => draconicTags(all as DraconicPreviews, args) },
  { id: 'hee', name: 'Ender Compendium', item: 'HardcoreEnderExpansion:knowledge_note@0', tags: (all, args) => heeTags(all as HeePreviews, args) },
  { id: 'witchery', name: 'Witchery', item: 'witchery:cauldronbook@0', tags: (all, args) => witcheryTags(all as WitcheryPreviews, args) },
  { id: 'binnie', name: 'Genetics', item: 'extrabees:dictionary@0', tags: (all, args) => witcheryTags(all as WitcheryPreviews, args, 'Genetics', 'Every bee, tree, butterfly and flower of GTNH: how it is bred and what it gives.') },
];

/** The book and the parts of its address; null for other addresses. */
export function bookPageOf(url: URL): { book: BookPreview; args: string[] } | null {
  const at = matchPath(url.pathname);
  const book = BOOK_PREVIEWS.find((b) => b.id === at?.page);
  return book && at ? { book, args: at.args.map(decode) } : null;
}

/** A pictures.json's file for a page, else the book's own. */
export function pictureOf(all: unknown, key = ''): string | null {
  if (!all || typeof all !== 'object') return null;
  const files = all as Record<string, unknown>;
  for (const k of [key, '']) {
    const f = Object.hasOwn(files, k) ? files[k] : null;
    if (typeof f === 'string' && /^[\w-]+\.png$/.test(f)) return f;
  }
  return null;
}

/** The page's own path, as the site writes it. */
export function pagePath(p: URLSearchParams): string {
  const mode = modeOf(p);
  const path = pathOf(mode, [p.get(mode), p.get('handler'), p.get('page')].filter((s) => s !== null));
  return p.has('v') ? `${path}?v=${encodeURIComponent(p.get('v')!)}` : path;
}

export const modeOf = (p: URLSearchParams): Mode => (p.has('quest') ? 'quest' : p.has('recipe') ? 'recipe' : 'usage');
export const dataDirOf = (p: URLSearchParams) => (p.get('v') ? `data/v/${p.get('v')}/` : 'data/latest/');
/** The item's index shard, which says whether it has recipes or uses. */
export const shardPath = (p: URLSearchParams) => `${dataDirOf(p)}nei/index/${shardOf(p.get(modeOf(p))!)}.json`;

/** Each quest's name and the quest lines (tabs) it is in, by short id (no "=" padding). */
export type QuestIndex = Map<string, { name: string; lines: string[] }>;

export function questIndex(book: QuestbookData): QuestIndex {
  const out: QuestIndex = new Map();
  for (const q of Object.values(book.quests)) out.set(q.id.replace(/=+$/, ''), { name: q.name, lines: [] });
  for (const l of book.lines) {
    for (const [id] of l.quests) {
      const e = out.get(id.replace(/=+$/, ''));
      if (e && !e.lines.includes(l.name)) e.lines.push(l.name);
    }
  }
  return out;
}

/** Each NEI tab's name, and how many recipes it has in all (a page shows at least one), by id. */
export type TabIndex = Map<string, { name: string; recipes: number; quest: boolean }>;

export function tabIndex(h: NeiHandlers): TabIndex {
  return new Map(h.handlers.map((x) => [x.id, { name: x.name.trim(), recipes: x.count, quest: x.kind === 'quest' }]));
}

/**
 * Whether the address's tab is one of this version's and its page could exist: no further than the
 * tab's recipe count (the quest tab's recipes are the quests).
 */
export function tabAllows(p: URLSearchParams, tabs: TabIndex | null, quests: () => Promise<number>): Promise<boolean> | boolean {
  if (!p.has('handler')) return true;
  const tab = tabs?.get(p.get('handler')!);
  if (!tab) return false;
  // A recipe's own address (r<n>, n counted from 0) is within the tab like page n + 1.
  const r = recipeOfPage(p.get('page') ?? undefined);
  const page = r === undefined ? Number(p.get('page') ?? '1') : r + 1;
  if (page <= tab.recipes) return true;
  return tab.quest ? quests().then((n) => page <= n) : false;
}

/** The small line above the title: "GTNH <version> NEI Recipes", "GTNH <version> Questbook". */
export function siteName(mode: Mode | BookId, versionLabel: string): string {
  const what = ({ quest: 'Questbook', recipe: 'NEI Recipes', usage: 'NEI Uses' } as Record<string, string>)[mode] ?? BOOK_PREVIEWS.find((b) => b.id === mode)?.name ?? '';
  return ['GTNH', versionLabel, what].filter(Boolean).join(' ');
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** Minecraft formatting codes off a name. */
const plain = (s: string) => s.replace(/§./g, '').trim();

/** Open Graph and Twitter card tags, put in the page's head (and its title replaced). No image: a text-only card; small: one beside the text. */
export function withPreviewTags(
  html: string,
  t: { site: string; title: string; description: string; image?: string; small?: boolean; url: string },
): string {
  const title = esc(plain(t.title));
  const description = esc(plain(t.description));
  const tags = [
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${esc(t.site)}" />`,
    `<meta property="og:title" content="${title}" />`,
    ...(description ? [`<meta property="og:description" content="${description}" />`] : []),
    `<meta property="og:url" content="${esc(t.url)}" />`,
    ...(t.image ? [`<meta property="og:image" content="${esc(t.image)}" />`] : []),
    `<meta name="twitter:card" content="${t.image && !t.small ? 'summary_large_image' : 'summary'}" />`,
  ].join('\n    ');
  return html
    .replace(/<title>[^<]*<\/title>/, () => `<title>${title} · GTNH Questbook</title>`)
    .replace(/\s*<meta name="description"[^>]*>/, '')
    .replace('</head>', () => `    ${tags}\n  </head>`);
}
