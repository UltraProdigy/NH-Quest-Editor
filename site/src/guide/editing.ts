// Which guide pages can be edited, from edit.json, new pages and their files, and which edits go into the patch. No browser.

import type { BookEdit } from '../edit/bookStore.ts';
import type { GuideEdit } from '../edit/editData.ts';
import { resolveLink, type PageEntry } from './model.ts';

/** "ns:path.md" -> its English file in the pack's repo. */
export const packPath = (id: string) => {
  const m = /^([a-z0-9_.-]+):([\w./-]+\.md)$/.exec(id);
  return m && !m[2].split('/').includes('..') ? `assets/${m[1]}/guidenh/_en_us/${m[2]}` : null;
};
/** The page a file of the pack is. */
export const idOfPath = (path: string) => {
  const m = /^assets\/([a-z0-9_.-]+)\/guidenh\/_en_us\/([\w./-]+\.md)$/.exec(path);
  return m && packPath(`${m[1]}:${m[2]}`) === path ? `${m[1]}:${m[2]}` : null;
};

/** A guide page's file at the pack's tag; null when the page has none. */
export function pageFile(data: GuideEdit | null, id: string): Pick<BookEdit, 'repo' | 'ref' | 'path'> | null {
  const path = data && Object.hasOwn(data.pages, id) ? data.pages[id] : undefined;
  return data && path ? { repo: data.repo, ref: data.ref, path } : null;
}

const namespaces = (data: GuideEdit) => new Set(Object.keys(data.pages).map((id) => id.slice(0, id.indexOf(':'))));

/** A file a new page may be: in a guide the pack has, where no page of it is. */
export function isNewFile(data: GuideEdit, path: string): boolean {
  const id = idOfPath(path);
  return !!id && namespaces(data).has(id.slice(0, id.indexOf(':'))) && !Object.values(data.pages).includes(path);
}
export const isNewPage = (data: GuideEdit | null, e: BookEdit) => !!data && e.key === undefined && e.base === null && e.repo === data.repo && isNewFile(data, e.path);

/** Only whole-file edits of pages the guide has, and new pages, at its tag, go into the patch. */
export function guideExportable(data: GuideEdit | null, edits: BookEdit[]): BookEdit[] {
  if (!data) return [];
  const paths = new Set(Object.values(data.pages));
  return edits.filter((e) => e.key === undefined && e.repo === data.repo && e.ref === data.ref && (e.base !== null ? paths.has(e.path) : isNewFile(data, e.path)));
}

/** A page's place in the list, as a new page's front matter says it. */
export interface NewNav { title: string; parent?: string; position: number }

/** title, parent and position under navigation in a page's front matter; null without a title. */
export function navOf(text: string): NewNav | null {
  const fm = /^(?:\ufeff)?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text)?.[1];
  const block = fm && /^navigation:[ \t]*\r?\n((?:[ \t]+.*(?:\r?\n|$))+)/m.exec(fm)?.[1];
  if (!block) return null;
  const value = (k: string) => {
    const v = new RegExp(`^[ \\t]+${k}:[ \\t]*(.*?)[ \\t]*$`, 'm').exec(block)?.[1];
    if (v === undefined || v === '') return undefined;
    if (/^".*"$/.test(v)) {
      try {
        return String(JSON.parse(v));
      } catch {
        return v.slice(1, -1);
      }
    }
    return /^'.*'$/.test(v) ? v.slice(1, -1).replace(/''/g, "'") : v.replace(/\s+#.*$/, '');
  };
  const title = value('title');
  return title ? { title, parent: value('parent'), position: Math.trunc(Number(value('position') ?? 0)) || 0 } : null;
}

/** A page in the list: its id, the page above it and its place among its siblings. */
export interface Placed { id: string; parent?: string; position?: number }

/** "My Page" -> my_page, as the pack names its files. */
export const fileName = (title: string) =>
  title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

const yamlString = (s: string) => (/^[\w(][\w\s(),.'&/+-]*$/.test(s) && !/\s$/.test(s) ? s : JSON.stringify(s));

/**
 * A new page under `parent`: in the folder its pages are in (the parent's own when they are spread out), after
 * them, with front matter as the pack writes it. A string says why it can't be made.
 */
export function newPage(data: GuideEdit, pages: readonly Placed[], parent: string, title: string): { id: string; path: string; text: string } | string {
  const t = title.trim(), name = fileName(t);
  if (!t || !name) return 'Name';
  const parentPath = parent.slice(parent.indexOf(':') + 1), ns = parent.slice(0, parent.indexOf(':'));
  const dirOf = (id: string) => id.slice(id.indexOf(':') + 1).split('/').slice(0, -1).join('/');
  const kids = pages.filter((p) => p.parent === parent && p.id !== parent);
  const count = new Map<string, number>();
  for (const k of kids) count.set(dirOf(k.id), (count.get(dirOf(k.id)) ?? 0) + 1);
  const ranked = [...count].sort((a, b) => b[1] - a[1]);
  const dir = ranked.length && (ranked.length === 1 || ranked[0][1] > ranked[1][1]) ? ranked[0][0] : dirOf(parent);
  const id = `${ns}:${dir ? `${dir}/` : ''}${name}.md`, path = packPath(id);
  if (!path || !namespaces(data).has(ns)) return 'Name';
  if (pages.some((p) => p.id === id) || Object.values(data.pages).includes(path)) return 'Taken';
  const up = dirOf(parent) === dir ? parentPath.split('/').pop()! : `/${parentPath}`;
  const position = kids.reduce((m, k) => Math.max(m, k.position ?? 0), kids.length ? -Infinity : -1) + 1;
  const text = `---\nnavigation:\n  title: ${yamlString(t)}\n  parent: ${up}\n  position: ${position}\n---\n\n# ${t}\n`;
  return { id, path, text };
}

/** Where a new page's parent line leads. */
export const parentOf = (id: string, nav: NewNav, exists: (id: string) => boolean) => (nav.parent ? (resolveLink(nav.parent, id, exists)?.page ?? undefined) : undefined);

/** The list's entries of the new pages among `edits`, beside the guide's `pages`. */
export function newEntries(data: GuideEdit, edits: BookEdit[], pages: readonly PageEntry[]): PageEntry[] {
  const fresh = edits.filter((e) => isNewPage(data, e)).map((e) => ({ id: idOfPath(e.path)!, nav: navOf(e.text) }));
  const ids = new Set([...pages.map((p) => p.id), ...fresh.map((f) => f.id)]), exists = (id: string) => ids.has(id);
  return fresh.map(({ id, nav }) => {
    const ns = id.slice(0, id.indexOf(':'));
    return { id, guide: `${ns}:guidenh`, chunk: -1, nav: true, ...(nav ? { title: nav.title, parent: parentOf(id, nav, exists), position: nav.position } : {}) };
  });
}
