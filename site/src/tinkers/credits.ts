// Whose the manuals' texts and pictures are, for the box that says so. No browser.

import { closing, sourceLine, type Credit } from '../book/words.ts';
import type { Shelf } from './model.ts';

/** `notice`: where the full one is. */
export function creditsOf(shelf: Shelf | null, notice: string): Credit[] {
  const end = closing('the authors of these mods, ', shelf ? notice : undefined);
  if (!shelf) return [{ title: 'Tinkers\' Construct', lines: [[{ text: 'Tinkers\' Construct:' }, { text: 'GitHub', link: 'https://github.com/GTNewHorizons/TinkersConstruct' }]] }, end];
  return [
    {
      title: 'The manuals and their pictures',
      lines: [...shelf.sources.map(sourceLine), [{ text: 'Changed: the books stand on one shelf, texts that ran over others make room for themselves, and items are links to NEI.' }]],
    },
    end,
  ];
}
