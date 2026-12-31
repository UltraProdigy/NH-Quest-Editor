// Binnie's databases as scripts/build-binnie.ts writes them: bees, trees, butterflies and flowers. No browser.
// The address is /binnie/<database>/<page>, for example /binnie/bees/forest.

import { fitOf } from '../book/words.ts';
import type { Stack } from '../book/stacks.ts';

export interface Page {
  id: string;
  kind: 'species' | 'branch' | 'fruit' | 'wood' | 'planks' | 'colour';
  name: string;
  /** A species as the game knows it. */
  uid?: string;
  item?: Stack;
  /** 0xrrggbb, of a colour. */
  rgb?: number;
  /** Its name in science, who found it, and what the database says of it. */
  latin?: string;
  by?: string;
  text?: string;
  signed?: string;
  secret?: boolean;
  /** From the widest group to its own, with the level of each. */
  levels?: [level: string, name: string][];
  facts?: [name: string, value: string][];
  /** What it gives, and how likely (0 to 1). */
  gives?: { name: string; items: [what: Stack, chance: number | null][] }[];
  /** Other pages, by id. */
  lists?: { name: string; pages: string[] }[];
}
/** Two that breed (page ids), what comes of it, how likely in percent, and what it takes. */
export type Mutation = [a: string, b: string, made: string, chance: number, needs?: string[]];
export interface Database { id: string; name: string; short: string; item: Stack; groups: { name: string; pages: string[] }[]; mutations: Mutation[] }
export interface Binnie { bases: Database[]; pages: Record<string, Page>; version: string }

export const FORMAT = 'nh-quest-editor.binnie.v1';

export function readBinnie(raw: unknown): Binnie {
  const r = raw as Binnie & { format?: string };
  if (r?.format !== FORMAT || !Array.isArray(r.bases) || !r.pages) throw new Error('The databases have an unknown format.');
  return { bases: r.bases, pages: r.pages, version: r.version ?? '' };
}

export interface Place { base: Database | null; page: Page | null }
export function placeAt(all: Binnie, [base, page]: readonly string[]): Place {
  const b = all.bases.find((x) => x.id === base) ?? null, id = `${base}/${page}`;
  return { base: b, page: b && page && Object.hasOwn(all.pages, id) ? all.pages[id] : null };
}
export const argsOf = ({ base, page }: Place): string[] => (page ? page.id.split('/') : base ? [base.id] : []);
export const placeOf = (all: Binnie, id: string): Place => placeAt(all, id.split('/'));

const itemOf = (s: Stack | undefined) => (typeof s === 'string' ? s : s && 'item' in s ? s.item : '').toLowerCase();
/** The place about an item: a database by its own, a species by its `uid` (a drone is as good as a queen), or a fruit, wood or plank. */
export function placeFor(all: Binnie, item: string, uid?: string): Place | null {
  const key = item.toLowerCase(), plain = key.replace(/#.*$/, '');
  const base = all.bases.find((b) => itemOf(b.item).replace(/@.*$/, '') === plain.replace(/@.*$/, ''));
  if (base) return { base, page: null };
  const pages = Object.values(all.pages);
  const page = (uid && pages.find((p) => p.uid === uid)) || pages.find((p) => itemOf(p.item) === key);
  return page ? placeOf(all, page.id) : null;
}

/** How a species comes to be, and what it breeds into. */
export const madeBy = (base: Database, id: string) => base.mutations.filter((m) => m[2] === id);
export const leadsTo = (base: Database, id: string) => base.mutations.filter((m) => m[0] === id || m[1] === id);

/** Pages by name, best first; those of `first`'s database before the others as good. */
export function searchBinnie(all: Binnie, query: string, first?: string): string[] {
  const fit = fitOf(query);
  if (!fit) return [];
  const found: [number, string][] = [];
  for (const p of Object.values(all.pages)) {
    const own = fit(p.name), other = own ?? (p.latin ? fit(p.latin) : null);
    if (other !== null) found.push([(own === null ? 10 : own) + (p.kind === 'species' ? 0 : 0.5) + (first && !p.id.startsWith(`${first}/`) ? 0.25 : 0), p.id]);
  }
  return found.sort((a, b) => a[0] - b[0]).map((f) => f[1]);
}
