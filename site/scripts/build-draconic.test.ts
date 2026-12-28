// All of the data here is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildDraconic, itemOf, lenientJson, partOf, report, slug, type Index } from './build-draconic.ts';
import { argsOf, entryAt, entryOf, readBook, searchBook } from '../src/draconic/model.ts';

const png = (w: number, h: number, more = '') => {
  const b = Buffer.alloc(33 + more.length);
  b.writeUInt32BE(0x89504e47, 0);
  b.writeUInt32BE(0x0d0a1a0a, 4);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'ascii');
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  b.write(more, 33);
  return b;
};
const PICS = 'https://raw.githubusercontent.com/brandon3055/Random-Bits/master/DE%20Tablet%20Images/';

function exportDir(): string {
  const src = mkdtempSync(join(tmpdir(), 'draconic-'));
  for (const d of ['manual', 'lang', 'gui', 'pictures']) mkdirSync(join(src, d));
  writeFileSync(join(src, 'draconic.json'), JSON.stringify({ format: 'nh-quest-editor.draconic-export.v1', jar: 'Draconic-Evolution-9.9.jar', missingPictures: [] }));
  writeFileSync(join(src, 'manual', 'manual-en_US.json'), JSON.stringify([
    { name: 'tile.draconicevolution:widgetOre', images: [], content: ['A rare ore.', '[c]tile.draconicevolution:widgetOre:0'] },
    { name: 'tile.draconicevolution:widget', nameL: 'Charged Widget', meta: 2, images: [], content: ['§4Careful!§r It hums.\\nTwice.'] },
    { name: 'item.draconicevolution:gizmo', images: [], content: ['[c]item.draconicevolution:gizmo:0', 'See [c]: no.'] },
    { name: 'item.enchanted_book', nameL: 'Reaping', images: [], content: ['A book.'] },
    { name: 'info.Big Build', images: [`${PICS}a.png`, `${PICS}b.png`], content: ['Build it.', `${PICS}a.png[>]${PICS}b.png`, `${PICS}gone.png`, 'https://example.com/x.png'] },
  ]));
  // Trailing commas, as some of the jar's translations have them; the game reads them anyway.
  writeFileSync(join(src, 'manual', 'manual-ru_RU.json'), `[
    { "name": "tile.draconicevolution:widgetOre", "images": [], "content": ["\\u0420\\u0443\\u0434\\u0430.",], },
    { "name": "tile.draconicevolution:widget", "nameL": "Заряженный", "meta": 2, "images": [], "content": ["Гудит."] },
    { "name": "item.draconicevolution:gizmo", "images": [], "content": ["Штука."] },
    { "name": "item.enchanted_book", "images": [], "content": ["Книга."] },
    { "name": "info.Большая", "images": [], "content": ["https://example.com/elsewhere.png", "Строй."] },
  ]`);
  writeFileSync(join(src, 'manual', 'manual-xx_XX.json'), '{ broken');
  writeFileSync(join(src, 'lang', 'en_US.lang'), [
    'tile.draconicevolution:widgetOre.name=Widget Ore', 'item.draconicevolution:gizmo.name=Gizmo', 'item.draconicevolution:infoTablet.name=Draconic Tablet',
    'info.de.manual.introTxt.txt=All in one place.', '# a comment=no',
  ].join('\n'));
  writeFileSync(join(src, 'lang', 'ru_RU.lang'), 'tile.draconicevolution:widgetOre.name=Руда виджета\n');
  for (const f of ['manualTop', 'manualBottom', 'Widgets', 'debanner']) writeFileSync(join(src, 'gui', `${f}.png`), png(256, 256, f));
  writeFileSync(join(src, 'pictures', 'a.png'), png(1024, 512, 'a'));
  writeFileSync(join(src, 'pictures', 'b.png'), png(1024, 627, 'b'));
  return src;
}

test('the manual\'s lines are text, pictures or recipes, as the game reads them', () => {
  assert.equal(itemOf('item.draconicevolution:draconiumIngot'), 'DraconicEvolution:draconiumIngot@0');
  assert.equal(itemOf('tile.draconicevolution:draconium', 2), 'DraconicEvolution:draconium@2');
  assert.equal(itemOf('item.enchanted_book'), 'minecraft:enchanted_book@0');
  assert.equal(itemOf('info.Comets'), null);
  assert.equal(itemOf('item.draconicevolution:enderArrow.name'), 'DraconicEvolution:enderArrow@0');
  const pic = (u: string) => (u.endsWith('a.png') ? 'a.png' : null);
  assert.deepEqual(partOf('x/a.png[>]y/gone.png', pic), { pic: ['a.png'] });
  assert.deepEqual(partOf('[c]item.draconicevolution:wyvernCore:0', pic), { recipe: 'DraconicEvolution:wyvernCore@0' });
  assert.equal(partOf('One\\nTwo', pic), 'One\nTwo');
  assert.equal(slug('Draconium Blend (Depreciated)'), 'draconium-blend-depreciated');
  assert.deepEqual(lenientJson('[{"a": "x, ]",}, 1,]'), [{ a: 'x, ]' }, 1]);
});

test('the tablet is built in English and in each language the jar has, with the English ids', () => {
  const src = exportDir(), out = join(src, 'out');
  try {
    const s = buildDraconic(src, out);
    const en = JSON.parse(readFileSync(join(out, 'index.json'), 'utf8')) as Index;
    assert.equal(en.title, 'Draconic Tablet');
    assert.equal(en.intro, 'All in one place.');
    assert.deepEqual(en.locales, ['ru_RU']);
    assert.deepEqual(en.entries.map((e) => [e.id, e.name, e.item]), [
      ['widget-ore', 'Widget Ore', 'DraconicEvolution:widgetOre@0'],
      ['charged-widget', 'Charged Widget', 'DraconicEvolution:widget@2'],
      ['gizmo', 'Gizmo', 'DraconicEvolution:gizmo@0'],
      ['reaping', 'Reaping', 'minecraft:enchanted_book@0'],
      ['big-build', 'Big Build', undefined],
    ]);
    assert.deepEqual(en.entries[1].parts, ['§4Careful!§r It hums.\nTwice.']);
    assert.deepEqual(en.entries[2].parts, [{ recipe: 'DraconicEvolution:gizmo@0' }, 'See [c]: no.']);
    // A picture that wasn't fetched and one of another site are left out; slides stay together.
    assert.deepEqual(en.entries[4].parts, ['Build it.', { pic: ['a.png', 'b.png'] }]);
    assert.deepEqual(en.pictures['b.png'].w + en.pictures['b.png'].h, 1024 + 627);
    assert.ok(existsSync(join(out, en.pictures['a.png'].file)) && /^pictures\/[0-9a-f]{20}\.png$/.test(en.art.top));
    const ru = JSON.parse(readFileSync(join(out, 'index.ru_RU.json'), 'utf8')) as Index;
    assert.deepEqual(ru.entries.map((e) => e.id), en.entries.map((e) => e.id));
    assert.deepEqual([ru.entries[0].name, ru.entries[0].parts, ru.entries[2].name], ['Руда виджета', ['Руда.'], 'Gizmo']);
    // A translation's picture of another site is the English entry's.
    assert.deepEqual(ru.entries[4].parts, [{ pic: ['a.png', 'b.png'] }, 'Строй.']);
    assert.equal(existsSync(join(out, 'index.xx_XX.json')), false);
    assert.match(readFileSync(join(out, 'NOTICE.txt'), 'utf8'), /Draconic-Evolution-9\.9\.jar[\s\S]*Lesser General Public License 3\.0/);
    assert.deepEqual([s.entries, s.parts, s.locales, s.elsewhere], [5, { text: 5, recipe: 2, picture: 1 }, ['ru_RU'], 2]);
    assert.deepEqual(s.missingPictures, [`${PICS}gone.png`]);
    assert.match(s.warnings.join(), /manual-xx_XX\.json could not be read/);
    assert.match(report(s), /5 entries .*also in ru_RU/);
  } finally {
    rmSync(src, { recursive: true });
  }
});

test('the NEI items are checked when NEI is there, and a broken English manual builds nothing', () => {
  const src = exportDir(), out = join(src, 'out'), nei = join(src, 'nei');
  try {
    mkdirSync(nei);
    writeFileSync(join(nei, 'items.json'), JSON.stringify({ keys: ['DraconicEvolution:widgetOre@0', 'DraconicEvolution:gizmo@0#abc', 'minecraft:enchanted_book@0'] }));
    assert.deepEqual(buildDraconic(src, out, nei).missingItems, ['DraconicEvolution:widget@2']);
    writeFileSync(join(src, 'manual', 'manual-en_US.json'), '[1');
    assert.throws(() => buildDraconic(src, out), /manual-en_US\.json/);
  } finally {
    rmSync(src, { recursive: true });
  }
});

test('the site reads the tablet, finds its entries by address, item and search', () => {
  const src = exportDir(), out = join(src, 'out');
  try {
    buildDraconic(src, out);
    const book = readBook(JSON.parse(readFileSync(join(out, 'index.json'), 'utf8')));
    assert.throws(() => readBook({ format: 'other', entries: [] }), /unknown format/);
    const gizmo = entryAt(book, ['gizmo'])!;
    assert.deepEqual([entryAt(book, []), entryAt(book, ['nope']), argsOf(gizmo), argsOf(null)], [null, null, ['gizmo'], []]);
    assert.equal(entryOf(book, 'draconicevolution:gizmo'), gizmo);
    assert.equal(entryOf(book, 'DraconicEvolution:widget@2')?.id, 'charged-widget');
    assert.equal(entryOf(book, 'DraconicEvolution:widget@0'), null);
    assert.equal(book.entries[1].plain, 'Charged Widget');
    const names: Record<string, string> = { 'DraconicEvolution:widgetOre@0': 'Shiny Rock' };
    const found = (q: string) => searchBook(book, q, (k) => names[k]).map((f) => [f.entry.id, f.why]);
    assert.deepEqual(found('widget'), [['widget-ore', undefined], ['charged-widget', undefined]]);
    assert.deepEqual(found('shiny'), [['widget-ore', 'Shiny Rock']]);
    assert.deepEqual(found('hums twice'), [['charged-widget', 'Careful! It hums.\nTwice....']]);
    assert.deepEqual(found('  '), []);
  } finally {
    rmSync(src, { recursive: true });
  }
});
