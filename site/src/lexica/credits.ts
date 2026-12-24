// Whose the Lexica Botania's texts and pictures are, for the box that says so. No browser.

import { closing, sourceLine, type Credit } from '../book/words.ts';
import type { Book, Entry } from './model.ts';

/** `notice`: where the full one is. */
export function creditsOf(book: Book | null, entry: Entry | null, notice: string): Credit[] {
  const botania = book?.botania, addons = (book?.sources ?? []).filter((s) => s !== botania);
  const end = closing('Vazkii, the addons\' authors, ', book?.sources.length ? notice : undefined);
  if (!botania) return [{ title: 'Lexica Botania', lines: [[{ text: 'Botania by Vazkii:' }, { text: 'botaniamod.net', link: 'https://botaniamod.net' }], [{ text: 'Its addons by their authors.' }]] }, end];
  return [
    ...(entry?.source ? [{ title: 'This entry\'s text', lines: [sourceLine(entry.source)] }] : []),
    {
      title: book.pictures.lexicon ? 'Text and pictures' : 'Text',
      lines: [
        sourceLine(botania),
        [{ text: 'Changed: the text is reformatted for the web, with some colours darker; the book\'s pictures are cut, repeated and scaled to fit the window. A leaf and two small marks are this site\'s own.' }],
      ],
    },
    ...(book.categories.some((c) => c.pic) ? [{
      title: 'Category icons',
      lines: [[{ text: 'Lorc', link: 'https://game-icons.net' }, { text: 'of game-icons.net, coloured by Vazkii:' }, { text: 'CC BY 3.0', link: 'https://creativecommons.org/licenses/by/3.0/' }]],
    }] : []),
    ...(addons.length ? [{ title: 'Texts and pictures of addons', lines: [...addons.map(sourceLine), [{ text: 'Changed in the same way.' }]] }] : []),
    end,
  ];
}
