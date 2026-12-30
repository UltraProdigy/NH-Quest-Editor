// The translations' files as scripts/build-lang.ts writes them (data/<version>/lang/), and how a part goes over the English
// data. Free of the browser, so the tests can run it.

import type { Credit } from '../book/words.ts';

export type LangPart = 'names' | 'tooltips' | 'nei' | 'words' | 'quests' | 'guide' | 'thaum' | 'lexica';

export interface LangCredit { name: string; url: string; by: string; byUrl: string; license: string; licenseUrl: string }
export interface Language {
  code: string;
  /** In English, and in the language itself. */
  name: string;
  native: string;
  parts: LangPart[];
  /** Per part: [translated, of all], or how many texts and names. */
  counts: Record<string, [number, number] | number>;
}
export interface LangIndex { format: string; build: string | null; credit: LangCredit; languages: Language[] }

/** names.json: item and fluid names by NEI's key. */
export interface LangNames { names: Record<string, string> }
/** tooltips.json: the lines under the name, by NEI's key. Animated lines come as one plain frame. */
export interface LangTooltips { lines: Record<string, string[]> }
/** nei.json: tab names and tab tooltips by handler id. */
export interface LangNei { handlers: Record<string, string>; tabs: Record<string, string> }
/** words.json: words of the game's screens by lang key (lib/gameWords.ts). */
export interface LangWords { words: Record<string, string> }
export interface LangNamed { name?: string; desc?: string }
/** quests.json: quests and questlines by id, and the names of the questbook's items (items.json's keys). */
export interface LangQuests { quests: Record<string, LangNamed>; lines: Record<string, LangNamed>; items: Record<string, string> }
/** guide/index.json: the translated pages, as the English index lists them; their chunks are in guide/. */
export interface LangGuide { format: string; language: string | null; pack: { sha256: string | null }; chunks: string[]; pages: { id: string; chunk: number; title?: string }[] }
/** Per entry, per page (from 0): what goes over the English page. */
export type PagePatches = Record<string, Record<number, Record<string, unknown>>>;
/** thaum/index.json, lexica/index.json and tinker/index.json: names by key, and the file with the page texts of each English chunk. */
export interface LangBook {
  chunks: Record<string, string>;
  tabs?: Record<string, string>;
  research?: Record<string, { name?: string; about?: string }>;
  enchantments?: Record<string, string>;
  categories?: Record<string, string>;
  entries?: Record<string, { name?: string; from?: string; tagline?: string }>;
  /** A patch over the whole index (tinker/index.json). */
  over?: Record<string, unknown>;
}

/** Puts a patch over a value: objects key by key, arrays by index (a patch's keys are the indexes). */
export function overlay<T>(value: T, patch: unknown): T {
  if (!patch || typeof patch !== 'object' || !value || typeof value !== 'object') return (patch ?? value) as T;
  const out = (Array.isArray(value) ? [...value] : { ...value }) as Record<string, unknown>;
  for (const [k, v] of Object.entries(patch)) out[k] = overlay(out[k], v);
  return out as T;
}

/** A book chunk's entries with a language's page texts over them. */
export function overlayPages<T extends Record<string, unknown>>(entries: T, patches: PagePatches | null): T {
  if (!patches) return entries;
  const out = { ...entries } as Record<string, unknown>;
  for (const [key, pages] of Object.entries(patches)) {
    const e = out[key];
    if (Array.isArray(e)) out[key] = overlay(e, pages);
    else if (e && typeof e === 'object' && Array.isArray((e as { pages?: unknown }).pages)) out[key] = { ...e, pages: overlay((e as { pages: unknown[] }).pages, pages) };
  }
  return out as T;
}

/** Whose the translated text is: for the credits wherever it is shown. */
export const langCredit = (c: LangCredit): Credit => ({
  title: 'Translation',
  lines: [[{ text: c.name, link: c.url }, { text: c.license, link: c.licenseUrl }]],
});
