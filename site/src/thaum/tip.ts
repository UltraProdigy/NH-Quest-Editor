// What the box over an entry says. No browser.

import { plainName } from '../book/words.ts';
import type { Aspect, Book, Entry } from './model.ts';

export interface Names {
  item: (key: string) => string;
  mob: (id: string) => string;
}
export type TipPart = string | { aspects: [Aspect, number][] };

/** Names listed at most; the rest is counted. */
const LISTED = 6;

const FLAGS: Record<string, string> = {
  special: 'Special research',
  secondary: 'Secondary: bought with aspects, no research notes',
  round: 'Passive research',
  autoUnlock: 'Known from the start',
  stub: 'Not researched itself: comes with other research',
  concealed: 'Concealed: the game shows it once its parents are known',
  hidden: 'Hidden: the game shows it once it is discovered',
  lost: 'Lost: the game shows it once its lost knowledge is found',
  virtual: 'Never shown in the game\'s book',
};

const listed = (names: string[]) => names.slice(0, LISTED).join(', ') + (names.length > LISTED ? ` and ${names.length - LISTED} more` : '');

/** The box's lines, for an entry seen from tab `here`. */
export function describe(book: Book, e: Entry, here: number, names: Names): TipPart[] {
  const out: TipPart[] = [e.name];
  if (e.about) out.push(`§7§o${plainName(e.about)}`);
  const tabName = (i: number) => book.tabs[i].name;
  if (e.tab !== here) out.push(`§7On the tab ${tabName(e.tab)}`);
  const others = (what: string, places: number[]) => {
    // Lines only show parents on the same tab, so the others' tabs are named here.
    const list = places.map((p) => book.entries[p]).filter((p): p is Entry => !!p).map((p) => p.plain + (p.tab === e.tab ? '' : ` (${tabName(p.tab)})`));
    if (list.length) out.push(`§7${what}: §f${listed(list)}`);
  };
  others('Needs', e.parents);
  others('Also needs, not shown in the game', e.hiddenParents);
  others('Comes with it', e.siblings);
  const aspects = aspectsOf(book, e);
  if (aspects.length) out.push({ aspects });
  if (aspects.length) out.push(`§7Complexity: §f${e.complexity ?? 1}`);
  if (e.warp) out.push(`§dWarp: ${e.warp}`);
  for (const f of e.flags) if (Object.hasOwn(FLAGS, f)) out.push(`§7${FLAGS[f]}`);
  const t = e.triggers ?? {};
  const trigger = (what: string, list: string[] | undefined, name: (s: string) => string) => {
    if (list?.length) out.push(`§b${what}: §f${listed([...new Set(list.map(name))])}`);
  };
  trigger('Discovered by scanning', [...(t.items ?? []).map(names.item), ...(t.entities ?? []).map(names.mob)], (s) => s);
  trigger('Discovered by scanning something with', t.aspects, (a) => aspectOf(book, a).name);
  trigger('Discovered by killing', t.kills, names.mob);
  if (e.from) {
    const of = book.byKey.get(e.from);
    out.push(`§7Copied from: §f${of ? `${of.plain} (${tabName(of.tab)})` : e.from}`);
  }
  out.push(e.pages ? `§8Opens in the book (${e.pages} page${e.pages === 1 ? '' : 's'})` : '§8No pages');
  return out;
}

export const aspectOf = (book: Book, tag: string): Aspect => book.aspects.get(tag) ?? { tag, name: tag, color: '#888888' };
/** The aspects of an entry, a recipe or a page, most first. */
export const aspectsOf = (book: Book, of: { aspects?: Record<string, number> }) =>
  Object.entries(of.aspects ?? {}).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).map(([tag, n]): [Aspect, number] => [aspectOf(book, tag), n]);
