// Whose the Thaumonomicon and its texts are, for the box that says so. No browser.

import { closing, sourceLine, type Credit, type Source } from '../book/words.ts';
import type { Book, Entry } from './model.ts';

/** `notice`: where the full one is. */
export function creditsOf(book: Book | null, entry: Entry | null, notice: string): Credit[] {
  const own = (entry?.by ?? []).flatMap((id): Source[] => (book && Object.hasOwn(book.sources, id) ? [book.sources[id]] : []));
  const all = Object.values(book?.sources ?? {}).sort((a, b) => a.name.localeCompare(b.name));
  return [
    ...(own.length ? [{ title: 'This entry\'s text', lines: own.map(sourceLine) }] : []),
    {
      title: 'Thaumonomicon',
      lines: [[{ text: 'Thaumcraft by Azanor; addon research by their authors. Thaumcraft\'s own texts are left out; pages marked Summary are our own words. Aspect icons are Thaumcraft\'s, as in NEI; book, map and symbols are our own art.' }]],
    },
    ...(all.length ? [{
      title: 'Texts of addons',
      lines: [...all.map(sourceLine), [{ text: 'Changed: reformatted, pictures left out.' }]],
    }] : []),
    closing('Azanor, the addons\' authors, ', book?.texts ? notice : undefined),
  ];
}
