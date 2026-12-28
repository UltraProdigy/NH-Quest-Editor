// Which guide pages tell about an item or a quest, by GuideNH's rules for item_ids and bindings, and what a
// click on something in a page does. Free of the browser.

import { slug, type GuideLink, type PageEntry } from './model.ts';

/** An item key of the guide or NEI in one form: lower case, without NBT or a meta of 0. */
export const itemId = (key: string) => key.toLowerCase().replace(/#.*$/, '').replace(/@0$/, '');

type Test = (name: string, meta: number) => boolean;
interface Rule {
  link: GuideLink;
  /** An entry that is one item's id: with this meta, or any. */
  name?: string;
  meta?: number | 'any';
  /** The entry as an expression. */
  test?: Test;
}

const DIRECT = /^([^\s:|,!<>]+:[^\s:|,!<>]+?)(?::(\*|\d+|[A-Z]+))?$/;

/** ItemIdExpression: | between alternatives, spaces for "and", commas for "or", ! for "not", numbers for the meta. */
function expression(src: string): Test {
  const one = (s: string): Test => {
    if (s.startsWith('!')) {
      const t = one(s.slice(1));
      return (name, meta) => !t(name, meta);
    }
    const range = /^(\d+)(?:-(\d+))?$/.exec(s);
    if (range) {
      const a = Number(range[1]), b = Number(range[2] ?? a);
      return (_, meta) => meta >= a && meta <= b;
    }
    const re = /^r\/(.*)\/$/.exec(s);
    if (re) {
      try {
        const r = new RegExp(re[1], 'i');
        return (name) => r.test(name);
      } catch {
        return () => false;
      }
    }
    const strict = /^<(.*)>$/.exec(s);
    const m = DIRECT.exec(strict ? strict[1] : s);
    if (m && (strict || m[2] !== undefined)) {
      const id = m[1].toLowerCase(), any = m[2] !== undefined && !/^\d+$/.test(m[2]);
      return (name, meta) => name === id && (any || meta === Number(m[2] ?? 0));
    }
    // A bare id is any item whose id has it in it.
    const part = s.toLowerCase();
    return (name) => !!part && name.includes(part);
  };
  const alts = src.split('|').map((alt) => alt.trim().split(/\s+/).filter(Boolean).map((and) => and.split(',').filter(Boolean).map(one)));
  return (name, meta) => alts.some((ands) => ands.length > 0 && ands.every((ors) => ors.some((t) => t(name, meta))));
}

function ruleOf(page: string, entry: string): Rule {
  const hash = entry.indexOf('#');
  const src = (hash < 0 ? entry : entry.slice(0, hash)).trim();
  const link: GuideLink = hash < 0 ? { page } : { page, anchor: slug(entry.slice(hash + 1)) };
  const m = src.startsWith('r/') ? null : DIRECT.exec(src);
  if (!m) return { link, test: expression(src) };
  const meta = m[2] === undefined ? 0 : /^\d+$/.test(m[2]) && m[2] !== '32767' ? Number(m[2]) : 'any';
  return { link, name: m[1].toLowerCase(), meta, test: m[2] === undefined ? expression(src) : undefined };
}

/** GuideNH's ItemMultiIndex: the pages naming the item itself, then those naming all its metas, then the expressions. */
export class ItemPages {
  private rules: Rule[];
  private found = new Map<string, GuideLink[]>();
  constructor(pages: readonly PageEntry[]) {
    this.rules = pages.flatMap((p) => (p.ids ?? p.item_ids?.map((k) => k.replace('@', ':')) ?? []).map((e) => ruleOf(p.id, e)));
  }
  find(key: string): GuideLink[] {
    const id = itemId(key);
    let out = this.found.get(id);
    if (out) return out;
    out = [];
    const at = id.lastIndexOf('@');
    const name = at < 0 ? id : id.slice(0, at), meta = at < 0 ? 0 : Number(id.slice(at + 1));
    const seen = new Set<string>();
    const passes: ((r: Rule) => boolean | undefined)[] = [
      (r) => r.name === name && r.meta === meta,
      (r) => r.name === name && r.meta === 'any',
      (r) => !name.startsWith('fluid:') && r.test?.(name, meta),
    ];
    for (const hit of passes) {
      for (const r of this.rules) {
        const to = `${r.link.page}#${r.link.anchor ?? ''}`;
        if (seen.has(to) || !hit(r)) continue;
        seen.add(to);
        out.push(r.link);
      }
    }
    this.found.set(id, out);
    return out;
  }
}

/** A quest's id as the questbook has it: url-safe base64 with its padding, from that, plain base64 or a UUID. */
export function questIdOf(id: string): string {
  let s = id.trim();
  if (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s)) {
    s = btoa(String.fromCharCode(...s.replace(/-/g, '').match(/../g)!.map((h) => parseInt(h, 16))));
  }
  s = s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return s + '='.repeat((4 - (s.length % 4)) % 4);
}

/** The pages bound to each quest. */
export function questPages(pages: readonly PageEntry[]): Map<string, GuideLink[]> {
  const out = new Map<string, GuideLink[]>();
  for (const p of pages) {
    for (const b of p.bindings ?? []) {
      if (b.type !== 'betterquesting' || typeof b.id !== 'string') continue;
      const id = questIdOf(b.id);
      const list = out.get(id) ?? [];
      if (!list.some((l) => l.page === p.id)) list.push({ page: p.id });
      out.set(id, list);
    }
  }
  return out;
}

// Several pages for one thing: GuideNH opens a page of its own that lists them.
const LISTS = 'guidenh';

/** The page to open of the ones found: the only one, or the list of them. */
export function targetOf(links: readonly GuideLink[], kind: 'item' | 'quest', key: string): GuideLink | null {
  if (links.length < 2) return links[0] ?? null;
  return { page: `${LISTS}:${kind}_links/${kind === 'item' ? itemId(key) : key.replace(/=+$/, '')}.md` };
}

/** What a page of links is about; null for the guide's own pages. */
export function listOf(id: string): { item?: string; quest?: string } | null {
  const m = new RegExp(`^${LISTS}:(item|quest)_links/(.+)\\.md$`).exec(id);
  return m && (m[1] === 'item' ? { item: m[2] } : { quest: questIdOf(m[2]) });
}

export type Click = { link: GuideLink } | { item: string; mode: 'recipe' | 'usage' } | null;

/** Left button: where it leads, else the item's recipes; right button: the item's usages. */
export function clickOf(o: { link?: GuideLink; item?: string } | null, button: number): Click {
  if (button === 0 && o?.link) return { link: o.link };
  return o?.item && (button === 0 || button === 1) ? { item: o.item, mode: button === 0 ? 'recipe' : 'usage' } : null;
}
