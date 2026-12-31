// Whose the Witchery books are, for the box that says so. No browser.

import { closing, type Credit } from '../book/words.ts';

/** `notice`: where the full one is. */
export const creditsOf = (loaded: boolean, notice: string): Credit[] => [
  {
    title: 'Witchery books',
    lines: [
      [{ text: 'The books, rites and recipes are from' }, { text: 'Witchery', link: 'https://www.curseforge.com/minecraft/mc-mods/witchery' }, { text: 'by Emoniph, all rights reserved.' }],
      [{ text: 'Its texts and pictures are not here: the pages are summaries in our own words, and the circles and symbols are drawn by this site.' }],
    ],
  },
  closing('Emoniph, ', loaded ? notice : undefined),
];
