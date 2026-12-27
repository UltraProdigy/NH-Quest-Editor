// The books' credits, on made-up sources: whose texts an entry has comes first, and every author, license and link is there.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Credit, Source } from '../src/book/words.ts';
import { creditsOf as ofGuide } from '../src/guide/credits.ts';
import type { GuideIndex, GuidePage } from '../src/guide/model.ts';
import { creditsOf as ofLexica } from '../src/lexica/credits.ts';
import { readBook as readLexica } from '../src/lexica/model.ts';
import { creditsOf as ofThaum } from '../src/thaum/credits.ts';
import { readBook as readThaum } from '../src/thaum/model.ts';

const made = (name: string): Source => ({ name, author: `${name}'s author`, license: `${name} license`, licenseUrl: `https://l/${name}`, url: `https://u/${name}` });
const words = (c: Credit) => c.lines.map((l) => l.map((r) => r.text).join(' '));
const links = (all: Credit[]) => all.flatMap((c) => c.lines.flat()).flatMap((r) => r.link ?? []);

/** Every source with its author, license and both links, and the site's own words at the end. */
function whole(all: Credit[], sources: Source[], notice?: string) {
  const text = all.flatMap(words).join('\n');
  for (const s of sources) {
    for (const part of [s.name, s.author, s.license]) assert.ok(text.includes(part), part);
    for (const link of [s.url, s.licenseUrl]) assert.ok(links(all).includes(link), link);
  }
  if (sources.length) assert.match(text, /Changed: /);
  assert.match(words(all.at(-1)!)[0], /^Not affiliated with .*Mojang or Microsoft\.$/);
  assert.ok(!links(all).some((l) => l.includes('/issues')));
  assert.equal(links(all).includes('notice'), notice !== undefined);
  assert.ok(links(all).includes('/third-party.txt'));
  assert.ok(links(all).includes('https://github.com/UltraProdigy/NH-Quest-Editor'));
  assert.ok(text.includes('Made by UltraProdigy'));
}

test('the Lexica: Botania, its icons and addons, an addon\'s entry first', () => {
  const raw = {
    categories: [{ key: 'one', name: 'One', pic: 'a.png' }], pictures: { lexicon: 'l.png' },
    entries: [{ key: 'own', cat: 0, name: 'Own' }, { key: 'theirs', cat: 0, name: 'Theirs', by: 'orchard' }],
  };
  const sources = { Botania: made('Botania'), orchard: made('Orchard') }, book = readLexica({ ...raw, sources });
  whole(ofLexica(book, null, 'notice'), Object.values(sources), 'notice');
  assert.deepEqual(words(ofLexica(book, book.byKey.get('theirs')!, 'notice')[0]), ['Orchard by Orchard\'s author: Orchard license']);
  assert.deepEqual(words(ofLexica(book, book.byKey.get('own')!, 'notice')[0]), ['Botania by Botania\'s author: Botania license']);
  assert.ok(links(ofLexica(book, null, 'notice')).includes('https://creativecommons.org/licenses/by/3.0/'));
  for (const none of [null, readLexica(raw)]) whole(ofLexica(none, null, 'notice'), []);
});

test('the Thaumonomicon: the mods whose texts are there, those of the entry first', () => {
  const raw = { tabs: [{ key: 'ONE' }], research: [{ key: 'A', tab: 0, at: [0, 0], name: 'A', by: ['b', 'gone', 'constructor'] }, { key: 'B', tab: 0, at: [2, 0], name: 'B' }] };
  const sources = { a: made('Attic'), b: made('Bakery') }, book = readThaum({ ...raw, leftOut: {}, sources });
  whole(ofThaum(book, null, 'notice'), Object.values(sources), 'notice');
  assert.deepEqual(words(ofThaum(book, book.byKey.get('A')!, 'notice')[0]), ['Bakery by Bakery\'s author: Bakery license']);
  assert.equal(ofThaum(book, book.byKey.get('B')!, 'notice')[0].title, 'Thaumonomicon');
  for (const none of [null, readThaum(raw)]) whole(ofThaum(none, null, 'notice'), []);
});

test('the guide: who wrote the page, and the pack with its license', () => {
  const index = { pack: { version: '1.2' }, license: 'Pack: CC X', licenseUrl: 'https://l' } as GuideIndex;
  const page = (frontmatter: object) => ({ frontmatter, tree: {} }) as GuidePage;
  const all = ofGuide(index, page({ authors: ['One', 'Two', 3] }));
  assert.deepEqual([words(all[0]), words(all[1])[0]], [['Written by One, Two'], 'GTNH Guide Pack 1.2 by the GT New Horizons team and its contributors: CC X']);
  assert.ok(links(all).includes('https://l') && /^Changed: /.test(words(all[1])[1]));
  assert.equal(ofGuide(index, page({}))[0].title, 'The guide');
  whole(ofGuide(null, null), []);
});
