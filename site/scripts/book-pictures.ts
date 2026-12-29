// Link-preview pictures of the books' pages (worker/meta.ts BOOK_PREVIEWS): each book's icons.json (page key -> item)
// becomes pictures.json (page key -> file in books/pictures/, '' for the book's own item), the items cut from NEI's
// icon sheets at 256 px. A book or item without an icon is left out; the Worker then uses the book's or the site's.
// Usage: node scripts/book-pictures.ts <data/latest dir> [--summary]

import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { BOOK_PREVIEWS } from '../worker/meta.ts';
import { ICON_CELLS, type NeiItems } from '../src/nei/model.ts';

export const SIZE = 256;

/** An item's index in NEI's list: as written, in any case, without its NBT, or with meta 0. */
export function itemFinder(keys: readonly string[]): (key: string) => number | undefined {
  const exact = new Map<string, number>(), lower = new Map<string, number>();
  keys.forEach((k, i) => {
    exact.set(k, i);
    if (!lower.has(k.toLowerCase())) lower.set(k.toLowerCase(), i);
  });
  return (key) => {
    const tries = [key, key.replace(/#.*$/, '')].flatMap((k) => (k.includes('@') ? [k] : [k, `${k}@0`]));
    for (const k of tries) {
      const i = exact.get(k) ?? lower.get(k.toLowerCase());
      if (i !== undefined) return i;
    }
    return undefined;
  };
}

export async function bookPictures(dataDir: string): Promise<{ books: string[]; pictures: number; missing: number }> {
  const books = BOOK_PREVIEWS.filter((b) => existsSync(join(dataDir, 'books', b.id, 'icons.json')) || (b.item && existsSync(join(dataDir, 'books', b.id, 'index.json'))));
  const stats = { books: books.map((b) => b.id), pictures: 0, missing: 0 };
  if (!books.length) return stats;
  const nei = join(dataDir, 'nei');
  const items = JSON.parse(readFileSync(join(nei, 'items.json'), 'utf8')) as NeiItems;
  const find = itemFinder(items.keys);
  const out = join(dataDir, 'books', 'pictures');
  mkdirSync(out, { recursive: true });
  const byCell = new Map<number, Promise<string | null>>();
  const picture = (cell: number) => {
    let p = byCell.get(cell);
    if (!p) {
      p = (async () => {
        const sheet = Math.floor(cell / ICON_CELLS), n = cell % ICON_CELLS, px = items.sheets[sheet];
        const file = join(nei, 'icons', `${sheet}.png`);
        if (!px || !existsSync(file)) return null;
        const img = sharp(file);
        const cols = Math.floor((await img.metadata()).width! / px);
        const png = await img
          // Icons are a 32-unit canvas with the 16-unit item in the middle: the item alone.
          .extract({ left: (n % cols) * px + px / 4, top: Math.floor(n / cols) * px + px / 4, width: px / 2, height: px / 2 })
          .resize(SIZE, SIZE, { kernel: 'nearest' })
          .png({ compressionLevel: 9 })
          .toBuffer();
        const name = `${createHash('sha1').update(png).digest('hex').slice(0, 16)}.png`;
        writeFileSync(join(out, name), png);
        stats.pictures++;
        return name;
      })().catch(() => null);
      byCell.set(cell, p);
    }
    return p;
  };
  for (const b of books) {
    const dir = join(dataDir, 'books', b.id), from = join(dir, 'icons.json');
    const icons: Record<string, unknown> = existsSync(from) ? JSON.parse(readFileSync(from, 'utf8')) : {};
    if (b.item) icons[''] = b.item;
    const files: Record<string, string> = {};
    for (const [key, item] of Object.entries(icons)) {
      const i = typeof item === 'string' ? find(item) : undefined;
      const cell = i === undefined ? -1 : items.icons[i];
      const name = cell >= 0 ? await picture(cell) : null;
      if (name) files[key] = name;
      else stats.missing++;
    }
    writeFileSync(join(dir, 'pictures.json'), JSON.stringify(files));
    rmSync(from, { force: true });
  }
  return stats;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [dir, ...flags] = process.argv.slice(2);
  if (!dir) throw new Error('usage: node scripts/book-pictures.ts <data/latest dir> [--summary]');
  const s = await bookPictures(dir);
  const line = `**Link-preview pictures**: ${s.pictures} for ${s.books.join(', ') || 'no books'}; ${s.missing} pages without an icon in NEI.`;
  console.log(line);
  if (flags.includes('--summary') && process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
}
