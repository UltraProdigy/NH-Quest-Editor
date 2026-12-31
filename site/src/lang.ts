// Loads the translations of the version shown (data/<version>/lang/, see lib/langData.ts): its index, and each part when asked.
// A part goes over the English data by key; what it lacks stays English. A version without translations has no index.

import { dataUrl, fetchJson } from './gui/assets.ts';
import { version } from './version.ts';
import type { LangBook, LangGuide, LangIndex, LangNames, LangNei, LangQuests, LangTooltips, LangWords, PagePatches } from './lib/langData.ts';

export * from './lib/langData.ts';

const files = new Map<string, Promise<unknown>>();
function load<T>(path: string): Promise<T> {
  const key = `${version.id}/${path}`;
  let f = files.get(key);
  if (!f) {
    f = fetchJson<T>(dataUrl(`lang/${path}`));
    files.set(key, f);
    f.catch(() => files.delete(key));
  }
  return f as Promise<T>;
}

/** The languages of the version shown; null when it has none. */
export async function languages(): Promise<LangIndex | null> {
  if (!version.list.find((v) => v.id === version.id)?.lang?.length) return null;
  return load<LangIndex>('index.json');
}

export const loadNames = (code: string) => load<LangNames>(`${code}/names.json`);
export const loadTooltips = (code: string) => load<LangTooltips>(`${code}/tooltips.json`);
export const loadNeiNames = (code: string) => load<LangNei>(`${code}/nei.json`);
export const loadWords = (code: string) => load<LangWords>(`${code}/words.json`);
export const loadQuestTexts = (code: string) => load<LangQuests>(`${code}/quests.json`);
export const loadGuideIndex = (code: string) => load<LangGuide>(`${code}/guide/index.json`);
/** A chunk the language's guide index names: its pages, whose files are found from the English guide's dir. */
export const loadGuideChunk = (code: string, name: string) => load<{ pages: Record<string, unknown> }>(`${code}/guide/${name}`).then((c) => c.pages);
export const loadBook = (code: string, book: 'thaum' | 'lexica' | 'tinker') => load<LangBook>(`${code}/${book}/index.json`);
/** The page texts for an English chunk of the book; null when none of its pages is translated. */
export async function loadBookPages(code: string, book: 'thaum' | 'lexica', englishChunk: string): Promise<PagePatches | null> {
  const name = (await loadBook(code, book)).chunks[englishChunk];
  return name ? load<{ pages: PagePatches }>(`${code}/${book}/${name}`).then((c) => c.pages) : null;
}
