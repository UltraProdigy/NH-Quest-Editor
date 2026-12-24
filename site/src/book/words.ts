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

/** The game's dark colours are for its paper; in a dark box each has a lighter one, and black is just text. */
const LIGHTER: Record<string, string> = { 0: 'r', 1: 'b', 2: 'a', 3: 'b', 4: 'c', 5: 'd', 6: 'e', 8: '7' };
export const lighter = (code: string) => LIGHTER[code] ?? code;

export interface Run {
  text: string;
  /** Where it leads. */
  link?: string;
}
/** The credit's lines in a width: its words and the links' one after the other. */
export function creditLines(parts: readonly Run[], width: number, measure: (s: string) => number): Run[][] {
  const lines: Run[][] = [[]];
  let used = 0;
  for (const { text, link } of parts) {
    // A link stays in one piece.
    for (const word of link ? [text] : text.split(' ')) {
      const line = lines[lines.length - 1], last = line[line.length - 1];
      const space = line.length ? ' ' : '', w = measure(space + word);
      if (line.length && used + w > width) {
        lines.push([{ text: word, link }]);
        used = measure(word);
        continue;
      }
      used += w;
      if (last && last.link === link) last.text += space + word;
      else if (last && space) {
        // The space goes with the words, so that the link isn't wider than it reads.
        if (link) {
          last.text += space;
          line.push({ text: word, link });
        } else line.push({ text: space + word, link });
      } else line.push({ text: word, link });
    }
  }
  return lines;
}

/** A mod whose texts or pictures a book has. */
export interface Source {
  name: string;
  author: string;
  license: string;
  licenseUrl: string;
  url: string;
}
/** A part of the credits: its heading and its paragraphs. */
export interface Credit {
  title: string;
  lines: Run[][];
}
export const sourceLine = (s: Source): Run[] => [{ text: s.name, link: s.url }, { text: `by ${s.author}:` }, { text: s.license, link: s.licenseUrl }];
/** What every book's credits end with; `others`: whom the site isn't connected with besides the game's makers. */
export const closing = (others: string, notice?: string): Credit => ({
  title: 'This site',
  lines: [
    [{ text: `Unofficial fan site, not affiliated with ${others}Mojang or Microsoft.` }],
    [{ text: 'Something of yours here that should change or go?' }, { text: 'Open an issue', link: 'https://github.com/UltraProdigy/NH-Quest-Editor/issues' }],
    ...(notice ? [[{ text: 'Full notice, with the licenses', link: notice }]] : []),
  ],
});

/** What an entry's first page says of its pages of text that the site doesn't have. */
export const onlyInGame = (n: number) => (n ? `${n} page${n === 1 ? '' : 's'} of text ${n === 1 ? 'is' : 'are'} only in the game's book.` : '');
