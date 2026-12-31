// Whose the manual's texts and pictures are, for the box that says so. No browser.

import { closing, sourceLine, type Credit } from '../book/words.ts';
import type { Book } from './model.ts';

/** `notice`: where the full one is. */
export function creditsOf(book: Book | null, notice: string): Credit[] {
  const end = closing('the authors of these mods, ', book ? notice : undefined);
  if (!book) return [{ title: 'OpenComputers', lines: [[{ text: 'OpenComputers:' }, { text: 'GitHub', link: 'https://github.com/GTNewHorizons/OpenComputers' }]] }, end];
  return [
    { title: 'The manual, its translations and its pictures', lines: [...book.sources.map(sourceLine), [{ text: 'Changed: the window is stretched to fit, and items are links to NEI.' }]] },
    end,
  ];
}
