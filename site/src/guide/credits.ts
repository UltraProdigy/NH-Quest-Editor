// Whose the guide's pages are, for the box that says so. No browser.

import { closing, type Credit } from '../book/words.ts';
import type { GuideIndex, GuidePage } from './model.ts';

const PACK_URL = 'https://github.com/GTNewHorizons/GTNH-Guide-Pack';

export function creditsOf(index: GuideIndex | null, page: GuidePage | null): Credit[] {
  const by = page?.frontmatter.author ?? page?.frontmatter.authors;
  const authors = (Array.isArray(by) ? by : [by]).filter((a) => typeof a === 'string').join(', ');
  return [
    ...(authors ? [{ title: 'This page', lines: [[{ text: `Written by ${authors}` }]] }] : []),
    ...(index ? [{
      title: 'The guide',
      lines: [
        [
          { text: `GTNH Guide Pack${index.pack.version ? ` ${index.pack.version}` : ''}`, link: PACK_URL }, { text: 'by the GT New Horizons team and its contributors:' },
          { text: index.license.replace(/^[^:]*:\s*/, ''), link: index.licenseUrl },
        ],
        [{ text: 'Changed: laid out for the web, with recipes and items from this site\'s data.' }],
      ],
    }] : []),
    closing(''),
  ];
}
