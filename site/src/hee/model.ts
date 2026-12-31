// Hardcore Ender Expansion's Ender Compendium as scripts/build-hee.ts writes it: its layout with our own words. No browser.
// The address is /hee/<object>, for example /hee/ender-goo.

import { fitOf, plainName } from '../book/words.ts';
import type { Stack } from '../book/stacks.ts';

export interface Craft { made: Stack; of: (Stack | null)[] }
export interface Page {
  id: string;
  name: string;
  item: Stack;
  /** The item only stands for it, and is another page's or none's. */
  sign?: boolean;
  /** Our own words. */
  text: string;
  crafts?: Craft[];
  /** What the pack makes in another way than the book says: NEI has it. */
  gone?: Stack[];
  /** One thing turned into another. */
  turns?: [from: Stack, to: Stack][];
  enhancements?: { name: string; with: Stack }[];
  charms?: Craft[];
}
/** An object where the game has it in its phase, in units of 12; one can stand in several phases. */
export interface Spot { id: string; x: number; y: number; name?: string; item?: Stack }
export interface Phase { name: string; item: Stack; main?: string; spots: Spot[] }
export interface Book { phases: Phase[]; pages: Record<string, Page>; /** Pages apart from the phases. */ apart: string[]; version: string }

export const FORMAT = 'nh-quest-editor.hee.v1';

export function readBook(raw: unknown): Book {
  const r = raw as Book & { format?: string };
  if (r?.format !== FORMAT || !Array.isArray(r.phases) || !r.pages) throw new Error('The Ender Compendium has an unknown format.');
  return { phases: r.phases, pages: r.pages, apart: r.apart ?? [], version: r.version ?? '' };
}

export const pageAt = (book: Book, [id]: readonly string[]): string | null => (id && Object.hasOwn(book.pages, id) ? id : null);
export const argsOf = (id: string | null): string[] => (id ? [id] : []);

const plainKey = (s: string) => s.toLowerCase().replace(/#.*$/, '').replace(/@0$/, '');
const keyOf = (s: Stack) => (typeof s === 'string' ? s : 'item' in s ? s.item : '');
/** The page about an item. */
export function pageOf(book: Book, item: string): string | null {
  const key = plainKey(item);
  for (const p of Object.values(book.pages)) if (!p.sign && plainKey(keyOf(p.item)) === key) return p.id;
  // A part of a phase stands for some of them by another item.
  for (const f of book.phases) for (const s of f.spots) if (s.item && plainKey(keyOf(s.item)) === key) return s.id;
  return null;
}

/** The phases an object is in. */
export const phasesOf = (book: Book, id: string): Phase[] => book.phases.filter((p) => p.main === id || p.spots.some((s) => s.id === id));

export interface Found { id: string; why?: string }
export function searchBook(book: Book, query: string): Found[] {
  const fit = fitOf(query);
  if (!fit) return [];
  const words = plainName(query).toLowerCase().split(/\s+/).filter(Boolean), found: [number, Found][] = [];
  for (const { id, name, text, enhancements } of Object.values(book.pages)) {
    const own = fit(name);
    if (own !== null) {
      found.push([own, { id }]);
      continue;
    }
    const says = [text, ...(enhancements ?? []).map((e) => e.name)].join(' '), low = says.toLowerCase();
    if (!words.every((w) => low.includes(w))) continue;
    const at = Math.max(0, low.indexOf(words[0]) - 20);
    found.push([20, { id, why: `${at ? '...' : ''}${says.slice(at, at + 60).trim()}...` }]);
  }
  return found.sort((a, b) => a[0] - b[0]).map((f) => f[1]);
}
