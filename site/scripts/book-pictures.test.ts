import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { bookPictures, itemFinder, SIZE } from './book-pictures.ts';
import { ICON_CELLS } from '../src/nei/model.ts';

test('items are found as written, in any case, without NBT or with meta 0', () => {
  const find = itemFinder(['Thaumcraft:ItemThaumonomicon@0', 'mod:a@0', 'mod:b@2']);
  assert.deepEqual(
    ['thaumcraft:itemthaumonomicon@0', 'mod:a', 'mod:a@0#1234abcd', 'MOD:B@2', 'mod:b', 'mod:c@0'].map(find),
    [0, 1, 1, 2, undefined, undefined],
  );
});

test('each book\'s icons become pictures cut from the sheets, one file per icon, and the book\'s own', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'book-pictures-'));
  try {
    mkdirSync(join(dir, 'nei/icons'), { recursive: true });
    // A sheet of 32 px icons, two across: red, green, blue, empty.
    const px = Buffer.alloc(64 * 64 * 4);
    const colours = [[255, 0, 0], [0, 255, 0], [0, 0, 255]];
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      const c = colours[Math.floor(y / 32) * 2 + Math.floor(x / 32)];
      if (c) px.set([...c, 255], (y * 64 + x) * 4);
    }
    await sharp(px, { raw: { width: 64, height: 64, channels: 4 } }).png().toFile(join(dir, 'nei/icons/0.png'));
    const keys = ['Thaumcraft:ItemThaumonomicon@0', 'mod:red@0', 'mod:green@0', 'mod:none@0', 'mod:blue@0'];
    writeFileSync(join(dir, 'nei/items.json'), JSON.stringify({ keys, icons: [2, 0, 1, -1, ICON_CELLS + 5], sheets: [32] }));
    const book = join(dir, 'books/thaumonomicon');
    mkdirSync(book, { recursive: true });
    writeFileSync(join(book, 'icons.json'), JSON.stringify({ A: 'mod:red@0', B: 'mod:red@0#abcdef12', C: 'mod:green', D: 'mod:none@0', E: 'mod:blue@0', F: 'mod:gone@0' }));
    const s = await bookPictures(dir);
    assert.deepEqual(s, { books: ['thaumonomicon'], pictures: 3, missing: 3 });
    const files = JSON.parse(readFileSync(join(book, 'pictures.json'), 'utf8')) as Record<string, string>;
    assert.deepEqual(Object.keys(files), ['A', 'B', 'C', '']);
    assert.equal(files.A, files.B);
    assert.ok(!existsSync(join(book, 'icons.json')));
    const colourOf = async (f: string) => {
      const { data, info } = await sharp(join(dir, 'books/pictures', f)).raw().toBuffer({ resolveWithObject: true });
      assert.deepEqual([info.width, info.height], [SIZE, SIZE]);
      return [...data.subarray(0, 3)];
    };
    assert.deepEqual([await colourOf(files.A), await colourOf(files.C), await colourOf(files[''])], colours);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
