// Names in the books: without their codes, and searched. No browser.

export const plainName = (s: string) => s.replace(/§./g, '').trim();

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** How well a name fits what is searched for: 0 best, null when it lacks a word of it. */
export type Fit = (plain: string) => number | null;

/** For a search; null when nothing is asked for. Names that start with it come first. */
export function fitOf(query: string): Fit | null {
  const q = fold(plainName(query));
  const words = q.split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  return (plain) => {
    const name = fold(plain);
    if (!words.every((w) => name.includes(w))) return null;
    const at = name.indexOf(q);
    return name === q ? 0 : at === 0 ? 1 : at > 0 && !/[a-z0-9]/.test(name[at - 1]) ? 2 : at > 0 ? 3 : 4;
  };
}

/** What an entry's first page says of its pages of text that the site doesn't have. */
export const onlyInGame = (n: number) => (n ? `${n} page${n === 1 ? '' : 's'} of text ${n === 1 ? 'is' : 'are'} only in the game's book.` : '');
