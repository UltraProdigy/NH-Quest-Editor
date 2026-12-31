// Every address of the site, for the site (address.ts, main.ts) and its Worker (worker/). Screens
// and links use the page names below; only this table says what they look like in the address bar.
// To move a page, change its path and keep the one it had in `old`: old links then open it and
// the site shows the new address. Kept free of browser and Workers types.

/** The tabs of the site, in the order the switcher lists them. */
export const BOOK_IDS = ['questbook', 'nei', 'guide', 'thaumonomicon', 'lexica', 'tinkers', 'opencomputers', 'draconic', 'hee', 'witchery', 'binnie'] as const;
export type BookId = (typeof BOOK_IDS)[number];

/** The tabs a version has data for: the questbook and NEI always, a book once versions.json lists it. */
export const booksWithData = (listed: readonly string[] = []) => BOOK_IDS.filter((id) => id === 'questbook' || id === 'nei' || listed.includes(id));

export interface RouteDef {
  /** The tab the page belongs to; null for pages that open over any of them. */
  book: BookId | null;
  /** Its address, after the "/"; may have several parts. */
  path: string;
  /** Addresses it had before, which still open it. */
  old?: readonly string[];
  /** What follows names a thing with a link preview (worker/meta.ts). */
  preview?: true;
  /** Only on the dev site and local builds. */
  dev?: true;
}
export type RouteTable = Record<string, RouteDef>;

export const ROUTES = {
  line: { book: 'questbook', path: 'line' },
  quest: { book: 'questbook', path: 'quest', preview: true },
  search: { book: 'questbook', path: 'search' },
  edits: { book: 'questbook', path: 'edits' },
  bookEdits: { book: null, path: 'book-edits' },
  review: { book: 'questbook', path: 'review' },
  nei: { book: 'nei', path: 'nei' },
  recipe: { book: 'nei', path: 'recipe', preview: true },
  usage: { book: 'nei', path: 'usage', preview: true },
  guide: { book: 'guide', path: 'guide' },
  // A tab, a research key and a page, as the game writes them.
  thaumonomicon: { book: 'thaumonomicon', path: 'thaumonomicon' },
  // A category, an entry and a page.
  lexica: { book: 'lexica', path: 'lexica' },
  // One of the Tinkers' Construct manuals and a page.
  tinkers: { book: 'tinkers', path: 'tinkers' },
  // A page of the OpenComputers manual, by its folders.
  opencomputers: { book: 'opencomputers', path: 'opencomputers' },
  // A page of the Ender Compendium.
  hee: { book: 'hee', path: 'hee' },
  // A book of Witchery, then a page of it.
  witchery: { book: 'witchery', path: 'witchery' },
  // One of Binnie's databases, then a page of it.
  binnie: { book: 'binnie', path: 'binnie' },
  // An entry of the Draconic Evolution tablet.
  draconic: { book: 'draconic', path: 'draconic' },
  compare: { book: null, path: 'compare' },
  settings: { book: null, path: 'settings' },
  structure: { book: null, path: 'dev/structure', dev: true },
} as const satisfies RouteTable;

/** A page's name, as in the site's routes ("#/quest/<id>"). "/" is the questbook's map, '' here. */
export type Page = keyof typeof ROUTES;

/** The site's own host name; the hosts below (dev.<name>. too) only send people to it. */
export const MAIN_HOST = 'questbook';
/** Each other host name and the page its addresses go under: <name>.gtnh.app/<path> -> questbook.gtnh.app/<page>/<path>. */
export const HOSTS: Readonly<Record<string, Page>> = { nei: 'nei', guide: 'guide', thaumonomicon: 'thaumonomicon', lexica: 'lexica', tinkers: 'tinkers', opencomputers: 'opencomputers', draconic: 'draconic', hee: 'hee', witchery: 'witchery', genetics: 'binnie' };

/** decodeURIComponent, leaving what isn't valid as it is. */
export function safeDecode(s: string) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** encodeURIComponent, but keeping what a path can carry as it is (item keys' ":" and "@"). */
export const pathPart = (s: string) => encodeURIComponent(s).replace(/%3A/g, ':').replace(/%40/g, '@');

/** A route with empty parts dropped ("#//item" -> "#/item"), as the address carries it. */
export const normRoute = (route: string) => '#/' + route.replace(/^#?\/?/, '').split('/').filter(Boolean).join('/');

/** A recipe page's last part naming one recipe ("r12") instead of a page number. */
export const recipePage = (recipe: number) => `r${recipe}`;
export const recipeOfPage = (part: string | undefined): number | undefined => (part && /^r\d{1,7}$/.test(part) ? Number(part.slice(1)) : undefined);

/** A route's page name and the (decoded) parts after it. */
export function routeParts(route: string): { page: string; args: string[] } {
  const [page = '', ...args] = normRoute(route).slice(2).split('/').map(safeDecode);
  return { page, args };
}

const split = (path: string) => path.split('/').filter(Boolean);

/**
 * The page an address's path opens and what follows its name (as in the address, still encoded); null when it isn't one.
 * Page names are matched as written, so an encoded name (/%72ecipe) is no page, as before the table.
 */
export function matchPath(pathname: string, table: RouteTable = ROUTES): { page: string; args: string[] } | null {
  const parts = split(pathname);
  if (!parts.length) return { page: '', args: [] };
  let best: { page: string; args: string[] } | null = null;
  for (const page in table) {
    for (const p of [table[page].path, ...(table[page].old ?? [])]) {
      const want = split(p);
      const args = parts.slice(want.length);
      if (want.every((w, i) => i < parts.length && parts[i] === w) && (!best || args.length < best.args.length)) best = { page, args };
    }
  }
  return best;
}

/** The path of a page with these (decoded) parts after its name. An unknown page gets its own name. */
export function pathOf(page: string, args: readonly string[] = [], table: RouteTable = ROUTES): string {
  const def = Object.hasOwn(table, page) ? table[page].path : pathPart(page);
  return '/' + [...split(def), ...args.map(pathPart)].join('/');
}

/**
 * Where a host that only sends people on sends this address, or null for any other host. A path that already is
 * a page of that host's tab (nei.gtnh.app/recipe/...) is kept as it is.
 */
export function hostRedirect(url: URL, hosts: Readonly<Record<string, string>> = HOSTS, table: RouteTable = ROUTES, main = MAIN_HOST): string | null {
  const m = /^(dev\.)?([^.]+)\.(.+)$/.exec(url.hostname);
  if (!m || !Object.hasOwn(hosts, m[2]) || m[2] === main) return null;
  const page = hosts[m[2]], tab = Object.hasOwn(table, page) ? table[page].book : null, at = matchPath(url.pathname, table);
  const own = !!at?.page && tab !== null && table[at.page].book === tab;
  const path = own ? url.pathname : pathOf(page, [], table) + (url.pathname === '/' ? '' : url.pathname);
  const to = new URL(`https://${m[1] ?? ''}${main}.${m[3]}`);
  to.pathname = path;
  to.search = url.search;
  return to.href;
}
