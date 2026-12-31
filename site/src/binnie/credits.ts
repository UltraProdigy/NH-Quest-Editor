// Whose the databases are, for the box that says so. No browser.

import { closing, type Credit } from '../book/words.ts';

/** `notice`: where the full one is. */
export const creditsOf = (loaded: boolean, notice: string): Credit[] => [
  {
    title: 'Genetics databases',
    lines: [
      [{ text: 'The databases are from' }, { text: 'Binnie\'s Mods', link: 'https://github.com/GTNewHorizons/Binnie' }, { text: 'by Binnie, as GTNH keeps them, on' }, { text: 'Forestry', link: 'https://github.com/GTNewHorizons/ForestryMC' }, { text: 'by SirSengir and others.' }],
      [{ text: 'Both are LGPL-3.0. Species that other mods add are shown as the game has them.' }],
    ],
  },
  closing('Binnie, SirSengir, ', loaded ? notice : undefined),
];
