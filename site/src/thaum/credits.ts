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
      lines: [[{ text: 'The book of Thaumcraft by Azanor, with research of its addons by their authors. Thaumcraft\'s texts aren\'t here, and the book, the map and the signs are this site\'s own artwork.' }]],
    },
    ...(all.length ? [{
      title: 'Texts of addons',
      lines: [...all.map(sourceLine), [{ text: 'Changed: reformatted for the web, without the pictures inside them. The words are as GT New Horizons ships them.' }]],
    }] : []),
    closing('Azanor, the addons\' authors, ', book?.texts ? notice : undefined),
  ];
}
