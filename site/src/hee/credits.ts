// Whose the Compendium is, for the box that says so. No browser.

import { closing, type Credit } from '../book/words.ts';

/** `notice`: where the full one is. */
export const creditsOf = (loaded: boolean, notice: string): Credit[] => [
  {
    title: 'Ender Compendium',
    lines: [
      [{ text: 'The book and its layout are from' }, { text: 'Hardcore Ender Expansion', link: 'https://github.com/GTNewHorizons/Hardcore-Ender-Expansion' }, { text: 'by chylex, all rights reserved.' }],
      [{ text: 'Its texts and pictures are not here: what the pages say is a summary in our own words.' }],
    ],
  },
  closing('chylex, ', loaded ? notice : undefined),
];
