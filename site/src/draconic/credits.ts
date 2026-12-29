// Whose the tablet's texts and pictures are, for the box that says so. No browser.

import { closing, sourceLine, type Credit } from '../book/words.ts';
import type { Book } from './model.ts';

/** `notice`: where the full one is. */
export function creditsOf(book: Book | null, notice: string): Credit[] {
  const end = closing('brandon3055, ', book ? notice : undefined);
  if (!book) return [{ title: 'Draconic Evolution', lines: [[{ text: 'Draconic Evolution by brandon3055:' }, { text: 'GitHub', link: 'https://github.com/GTNewHorizons/Draconic-Evolution' }]] }, end];
  const { picturesFrom: p } = book;
  return [
    {
      title: 'Text and the tablet',
      lines: [sourceLine(book.source), [{ text: 'Changed: the tablet is stretched to fit, and recipes are links to NEI.' }]],
    },
    ...(Object.keys(book.pictures).length && p ? [{ title: 'Pictures in entries', lines: [[{ text: `${p.author}'s` }, { text: p.name, link: p.url }]] }] : []),
    end,
  ];
}
