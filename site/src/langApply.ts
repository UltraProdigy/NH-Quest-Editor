// Puts the shown language's texts over the English data as each part loads (see language.ts and lang.ts).

import {
  languages, langCredit, loadBook, loadBookPages, loadGuideIndex, loadNames, loadNeiNames, loadQuestTexts, loadTooltips, loadWords, overlay, overlayPages,
  type LangNamed, type PagePatches,
} from './lang.ts';
import { language } from './language.ts';
import { book, showTranslated } from './store.ts';
import { renameItems } from './gui/items.ts';
import { setGameWords } from './lib/gameWords.ts';
import type { GuideIndex, PageEntry } from './guide/model.ts';
import type { NeiHandler, NeiItems, NeiTooltips } from './nei/model.ts';

const code = () => language.code!;

/** Shows `wanted` from here on; false when the version has no such language. */
export async function start(wanted: string): Promise<boolean> {
  const index = await languages();
  const lang = index?.languages.find((l) => l.code === wanted);
  if (!index || !lang) return false;
  Object.assign(language, { code: wanted, parts: lang.parts, credit: langCredit(index.credit) });
  if (lang.parts.includes('quests')) void loadQuestTexts(wanted).catch(() => null);
  if (lang.parts.includes('words')) setGameWords((await loadWords(wanted).catch(() => null))?.words ?? {});
  return true;
}

/** The languages' own names, by code. */
export async function languageNames(): Promise<Record<string, string>> {
  const index = await languages();
  return Object.fromEntries((index?.languages ?? []).map((l) => [l.code, l.native]));
}

const named = <T extends { name: string; desc: string }>(v: T, t: LangNamed | undefined): T => (t ? { ...v, name: t.name ?? v.name, desc: t.desc ?? v.desc } : v);

/** Quest and questline texts, and the names of the questbook's items. */
export async function questbook() {
  if (!language.parts.includes('quests')) return;
  const t = await loadQuestTexts(code());
  showTranslated({
    ...book,
    quests: Object.fromEntries(Object.entries(book.quests).map(([id, q]) => [id, named(q, t.quests[id])])),
    lines: book.lines.map((l) => named(l, t.lines[l.id])),
  });
  renameItems(t.items);
}

/** NEI's item and tab names: loads them, then puts them over the table; the English names of those renamed come back. */
export async function neiNames(): Promise<(items: NeiItems, handlers: NeiHandler[]) => Map<number, string>> {
  const [names, nei] = await Promise.all([
    language.parts.includes('names') ? loadNames(code()) : null,
    language.parts.includes('nei') ? loadNeiNames(code()) : null,
  ]);
  return (items, handlers) => {
    const english = new Map<number, string>();
    if (names) {
      items.keys.forEach((k, i) => {
        const n = names.names[k];
        if (n && n !== items.names[i]) {
          english.set(i, items.names[i]);
          items.names[i] = n;
        }
      });
    }
    for (const h of handlers) {
      h.name = nei?.handlers[h.id] ?? h.name;
      if (nei?.tabs[h.id]) h.tab = nei.tabs[h.id];
    }
    return english;
  };
}

/** The lines under item names; a translated item's lines don't change over time. */
export async function neiTooltips(tips: NeiTooltips, indexOf: (key: string) => number | undefined) {
  if (!language.parts.includes('tooltips')) return;
  const t = await loadTooltips(code());
  for (const [key, lines] of Object.entries(t.lines)) {
    const i = indexOf(key);
    if (i === undefined) continue;
    tips.lines[i] = lines;
    if (tips.anim) delete tips.anim[i];
  }
}

/**
 * The guide's index with the language's pages in the English ones' places: their titles, and their chunks after the
 * English ones. Pages only the language has (most under names the English guide has since left) stay out.
 */
export async function guideIndex(index: GuideIndex): Promise<GuideIndex> {
  if (!language.parts.includes('guide')) return index;
  const t = await loadGuideIndex(code());
  const at = index.chunks.length;
  const own = new Map(t.pages.map((p) => [p.id, p]));
  const pages = index.pages.map((p): PageEntry => {
    const o = own.get(p.id);
    return o ? { ...p, chunk: o.chunk + at, title: o.title ?? p.title } : p;
  });
  return { ...index, chunks: [...index.chunks, ...t.chunks.map((c) => `../../lang/${code()}/guide/${c}`)], pages };
}

type Raw = Record<string, unknown>;
const list = (v: unknown) => (Array.isArray(v) ? (v as Raw[]) : []);

/** A book's index with the language's names. */
export async function bookIndex(part: 'thaum' | 'lexica' | 'tinker', raw: unknown): Promise<unknown> {
  if (!language.parts.includes(part) || !raw || typeof raw !== 'object') return raw;
  const t = await loadBook(code(), part);
  const r = raw as Raw;
  if (part === 'tinker') return overlay(r, t.over);
  const over = <V extends object>(items: unknown, by: Record<string, V | string> | undefined) =>
    list(items).map((e) => {
      const o = by?.[String(e?.key)];
      return !o ? e : typeof o === 'string' ? { ...e, name: o } : { ...e, ...Object.fromEntries(Object.entries(o).filter(([k]) => k in e || k === 'name')) };
    });
  return part === 'thaum'
    ? { ...r, tabs: over(r.tabs, t.tabs), research: over(r.research, t.research) }
    : { ...r, categories: over(r.categories, t.categories), entries: over(r.entries, t.entries) };
}

/** A chunk of a book's pages with the language's texts. */
export async function bookChunk(part: 'thaum' | 'lexica' | 'tinker', file: string, raw: unknown): Promise<unknown> {
  if (!language.parts.includes(part) || !raw || typeof raw !== 'object') return raw;
  if (part === 'tinker') return raw;
  const r = raw as Raw;
  const [patches, t] = await Promise.all([loadBookPages(code(), part, file), loadBook(code(), part)]);
  if (part === 'lexica') return { ...r, entries: overlayPages((r.entries ?? {}) as Raw, patches) };
  const research = overlayPages((r.research ?? {}) as Raw, patches as PagePatches | null);
  const names = t.enchantments;
  if (names) {
    for (const e of Object.values(research) as { pages?: Raw[] }[]) {
      for (const p of e?.pages ?? []) {
        if (!list(p.recipes).some((x) => typeof x?.id === 'number' && names[String(x.id)])) continue;
        p.recipes = list(p.recipes).map((x) => (typeof x?.id === 'number' && names[String(x.id)] ? { ...x, name: names[String(x.id)] } : x));
      }
    }
  }
  return { ...r, research };
}
