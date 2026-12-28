// The guide's data as scripts/build-guide.ts writes it (data/latest/books/guide/), and what its ids and
// links mean. Free of the browser, so the tests can run it.

export interface GuideNode {
  type?: string;
  name?: string;
  value?: string;
  children?: GuideNode[];
  attributes?: { name?: string; value?: unknown }[];
  ref?: { item?: string; fluid?: string; name?: string; unresolved?: string };
  /** A picture's file, and the size it is laid out at. */
  asset?: string;
  assetSize?: [number, number];
  latex?: Formula;
  /** The formulas in a chart's labels. */
  formulas?: Record<string, { latex: Formula }>;
}
export interface Formula { src?: string; width: number; height: number; depth?: number; referenceHeight?: number }

export interface GuidePage {
  frontmatter: Record<string, unknown>;
  tree: GuideNode;
  error?: string;
  source?: string;
}

export interface PageEntry {
  id: string;
  guide: string;
  chunk: number;
  title?: string;
  parent?: string;
  position?: number;
  icon?: string;
  nav?: boolean;
  /** The items the page is about: as it names them, and as keys. */
  ids?: string[];
  item_ids?: string[];
  bindings?: { type?: string; id?: string }[];
  /** The lists it is in: "name" or "name|what to sort it by". */
  categories?: string[];
}

export interface GuideIndex {
  pack: { version: string | null };
  license: string;
  licenseUrl: string;
  guides: { id: string; namespace: string; pages: number }[];
  chunks: string[];
  pages: PageEntry[];
}

/** An attribute's text: "x", {x} and a bare name (true) alike. */
export function attr(n: GuideNode, name: string): string | undefined {
  const a = n.attributes?.find((e) => e.name === name);
  if (!a) return undefined;
  const v = a.value;
  if (v === undefined || v === null) return 'true';
  return String(typeof v === 'object' ? ((v as { value?: unknown }).value ?? '') : v);
}

export function num(n: GuideNode, name: string): number | undefined {
  const v = parseFloat(attr(n, name) ?? '');
  return Number.isFinite(v) ? v : undefined;
}

/** #rgb, #rrggbb or #aarrggbb, with or without the #, as ARGB. */
export function hexColor(s: string | undefined, was: number): number {
  const t = (s ?? '').trim();
  if (/^transparent$/i.test(t)) return 0;
  const m = /^(?:#|0x)?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(t);
  if (!m) return was;
  const h = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1];
  return parseInt(h.length === 6 ? `ff${h}` : h, 16);
}

/** All the text under a node. */
export const plain = (n: GuideNode): string => n.value ?? (n.children ?? []).map(plain).join('');

// ---------------------------------------------------------------- page ids and addresses

/** What follows /guide/ in the address of a page: "gregtech:multiblocks/ebf.md" is gregtech/multiblocks/ebf. */
export function argsOf(id: string): string[] {
  const i = id.indexOf(':');
  const path = id.slice(i + 1).replace(/\.md$/, '');
  return [id.slice(0, i), ...(path === 'index' ? [] : path.split('/'))];
}

export function idOf(args: readonly string[]): string {
  const [ns, ...path] = args;
  return `${ns}:${(path.join('/') || 'index').replace(/\.md$/, '')}.md`;
}

export const guideRoute = (args: readonly string[]) => ['#/guide', ...args.map(encodeURIComponent)].join('/');

export interface GuideLink {
  page?: string;
  anchor?: string;
  url?: string;
  quest?: string;
}

/** Where a link of `page` leads; null when it's nowhere the site can go. */
export function resolveLink(href: string, page: string, exists: (id: string) => boolean): GuideLink | null {
  if (/^https?:\/\//i.test(href)) return { url: href };
  const hash = href.indexOf('#');
  const anchor = hash < 0 ? undefined : slug(href.slice(hash + 1));
  const path = hash < 0 ? href : href.slice(0, hash);
  if (!path) return anchor ? { page, anchor } : null;
  const m = /^([\w.-]+):(.*)$/.exec(path);
  const ns = m ? m[1] : page.slice(0, page.indexOf(':'));
  const target = m ? m[2] : path;
  const parts = m || target.startsWith('/') ? [] : page.slice(page.indexOf(':') + 1).split('/').slice(0, -1);
  for (const p of target.split('/')) {
    if (p === '..') parts.pop();
    else if (p && p !== '.') parts.push(p);
  }
  const id = `${ns}:${parts.join('/')}`;
  // The pack still names some pages by a folder they have since left (steam/steam_hearth.md).
  const moved = id.replace(/[^/:]+\/([^/]+)$/, '$1');
  const found = [id, `${id}.md`, moved].find(exists);
  return found ? { page: found, anchor } : null;
}

/** A heading's name in links (#crafting-storage). */
export const slug = (s: string) => {
  let t = s;
  try {
    t = decodeURIComponent(s);
  } catch {
    // as it is
  }
  return t.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s+/g, '-');
};

// ---------------------------------------------------------------- navigation

export interface NavTree {
  roots: PageEntry[];
  children: Map<string, PageEntry[]>;
  byId: Map<string, PageEntry>;
}

export function navTree(index: GuideIndex): NavTree {
  const byId = new Map(index.pages.map((p) => [p.id, p]));
  const roots: PageEntry[] = [];
  const children = new Map<string, PageEntry[]>();
  for (const p of index.pages) {
    if (!p.nav) continue;
    if (!p.parent || p.parent === p.id || !byId.has(p.parent)) roots.push(p);
    else if (children.has(p.parent)) children.get(p.parent)!.push(p);
    else children.set(p.parent, [p]);
  }
  const order = (a: PageEntry, b: PageEntry) => (a.position ?? 0) - (b.position ?? 0) || titleOf(a).localeCompare(titleOf(b));
  roots.sort(order);
  for (const c of children.values()) c.sort(order);
  return { roots, children, byId };
}

/** The pages in a category, in the order GuideNH lists them; `by` is what each is filed under. */
export function categoryPages(pages: readonly PageEntry[], name: string): { page: PageEntry; by: string }[] {
  const want = name.trim().toLowerCase();
  const out: { page: PageEntry; by: string }[] = [];
  for (const page of pages) {
    const c = page.categories?.map((s) => s.split('|')).find(([n]) => n.trim().toLowerCase() === want);
    if (c) out.push({ page, by: (c[1]?.trim() || titleOf(page)).toLowerCase() });
  }
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return out.sort((a, b) => cmp(a.by, b.by) || cmp(titleOf(a.page).toLowerCase(), titleOf(b.page).toLowerCase()) || cmp(a.page.id, b.page.id));
}

/** Pages without a title go by their file's name. */
export const titleOf = (p: PageEntry) => p.title ?? p.id.replace(/^.*[:/]/, '').replace(/(--[0-9a-f]+)?\.md$/, '').replace(/[_-]+/g, ' ');

/** The pages above a page, nearest first. */
export function ancestors(t: NavTree, id: string): string[] {
  const out: string[] = [];
  for (let p = t.byId.get(id)?.parent; p && !out.includes(p); p = t.byId.get(p)?.parent) out.push(p);
  return out;
}

// ---------------------------------------------------------------- tags left as text

/**
 * Tags indented inside a row, column or tab reach the data as a code block of their source; this reads
 * them back into nodes. Null when it isn't made of tags.
 */
export const parseTags = (src: string): GuideNode[] | null => (src.trimStart().startsWith('<') ? parseMixed(src) : null);

/** The same for a table written with pipes, whose cells may hold tags. */
export function parseTable(src: string): GuideNode[] | null {
  const lines = src.trim().split('\n').map((l) => l.trim());
  if (lines.length < 2 || !lines.every((l) => /^\|.*\|$/.test(l)) || !/^\|(\s*:?-+:?\s*\|)+$/.test(lines[1])) return null;
  const row = (line: string): GuideNode => ({
    type: 'mdxJsxFlowElement', name: 'tr',
    children: line.slice(1, -1).split(/(?<!\\)\|/).map((s) => {
      const cell = s.trim().replace(/\\\|/g, '|');
      const got = parseMixed(cell) ?? [{ type: 'text', value: cell }];
      return { type: 'mdxJsxFlowElement', name: 'td', children: got.map((n) => (n.name ? { ...n, type: 'mdxJsxTextElement' } : n)) };
    }),
  });
  return [{ type: 'mdxJsxFlowElement', name: 'table', children: lines.filter((_, i) => i !== 1).map(row) }];
}

/** Text with tags in it. */
function parseMixed(src: string): GuideNode[] | null {
  let i = 0;
  const ws = () => {
    while (/\s/.test(src[i] ?? '')) i++;
  };
  const tag = (): GuideNode => {
    const name = /^<([A-Za-z][\w.]*)/.exec(src.slice(i, i + 80))?.[1];
    if (!name) throw new Error('tag');
    i += name.length + 1;
    const attributes: { name: string; value?: string }[] = [];
    for (;;) {
      ws();
      if (src.startsWith('/>', i)) {
        i += 2;
        return { type: 'mdxJsxFlowElement', name, attributes, children: [] };
      }
      if (src[i] === '>') {
        i++;
        const children = nodes(name);
        return { type: 'mdxJsxFlowElement', name, attributes, children };
      }
      const key = /^[\w:-]+/.exec(src.slice(i, i + 80))?.[0];
      if (!key) throw new Error('attribute');
      i += key.length;
      ws();
      if (src[i] !== '=') {
        attributes.push({ name: key });
        continue;
      }
      i++;
      ws();
      const q = src[i];
      let end = i + 1;
      if (q === '{') {
        for (let depth = 1; depth > 0; end++) {
          if (end >= src.length) throw new Error('brace');
          if (src[end] === '{') depth++;
          else if (src[end] === '}') depth--;
        }
      } else if (q === '"' || q === "'") {
        end = src.indexOf(q, i + 1) + 1;
        if (!end) throw new Error('quote');
      } else throw new Error('value');
      attributes.push({ name: key, value: src.slice(i + 1, end - 1) });
      i = end;
    }
  };
  const nodes = (within: string | null): GuideNode[] => {
    const out: GuideNode[] = [];
    while (i < src.length) {
      if (src.startsWith('</', i)) {
        const end = src.indexOf('>', i);
        if (within === null || end < 0 || src.slice(i + 2, end).trim() !== within) throw new Error('close');
        i = end + 1;
        return out;
      }
      if (src[i] === '<') out.push(tag());
      else {
        let end = src.indexOf('<', i);
        if (end < 0) end = src.length;
        const value = src.slice(i, end);
        if (value.trim()) out.push({ type: 'text', value });
        i = end;
      }
    }
    if (within !== null) throw new Error('unclosed');
    return out;
  };
  try {
    return nodes(null);
  } catch {
    return null;
  }
}

/** An item id as pages write it ("gregtech:gt.metaitem.01:32600") in the form of the data's keys. */
export function itemKeyOf(id: string): string {
  const [ns, name, meta] = id.trim().split(':');
  return `${ns}:${name ?? ''}`.toLowerCase() + (meta && /^\d+$/.test(meta) && meta !== '0' ? `@${meta}` : '');
}
