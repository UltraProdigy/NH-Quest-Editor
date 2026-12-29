// Saved versions were exported before the exporter's player knew every aspect, so Thaumcraft drew each
// aspect as its unknown "?" icon there. Aspects are the same in every version: this gives the saved
// versions (data/v/<id>/) latest's aspect icons, in NEI's item table and in the quest item index, and
// fails when latest's own aspects come out unknown.
//
// Usage: node scripts/aspect-icons.ts [data dir]   (before pack-icons)

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { ICON_CELLS } from '../src/nei/model.ts';

const ASPECT = 'aspectrecipeindex:aspect';
const SHEET = 768;

type NeiItems = { keys: string[]; icons: number[]; sheets: number[] };
type QuestItems = { items: Record<string, { n: string; i?: string; [k: string]: unknown }> };

const isAspect = (key: string) => key.startsWith(`${ASPECT}@`);

/**
 * Items of a table drawn with Thaumcraft's unknown aspect: aspects whose icon is also another aspect's
 * (the "?" is one picture for all of them).
 */
export function unknownAspects(items: NeiItems): number[] {
  const tags = new Map<number, Set<string>>();
  items.keys.forEach((k, i) => {
    const c = items.icons[i];
    if (isAspect(k) && c >= 0) tags.set(c, (tags.get(c) ?? new Set()).add(k.replace(/^[^#]*/, '')));
  });
  return items.keys.flatMap((k, i) => (isAspect(k) && (tags.get(items.icons[i])?.size ?? 0) > 1 ? [i] : []));
}

/** Where each icon goes in the new sheets: sheets by icon size, cells in order. */
export function planSheets(sizes: number[], firstSheet: number): { cell: number; sheet: number; at: number }[] {
  const sheetOf = new Map<number, { no: number; n: number }>();
  let next = firstSheet;
  return sizes.map((size) => {
    let s = sheetOf.get(size);
    if (!s || s.n >= Math.min(ICON_CELLS, (SHEET / size) ** 2)) sheetOf.set(size, (s = { no: next++, n: 0 }));
    const at = s.n++;
    return { cell: s.no * ICON_CELLS + at, sheet: s.no, at };
  });
}

async function cellPixels(dir: string, items: NeiItems, cell: number, cache: Map<number, { data: Buffer; width: number }>) {
  const sheet = Math.floor(cell / ICON_CELLS), n = cell % ICON_CELLS, size = items.sheets[sheet];
  let img = cache.get(sheet);
  if (!img) {
    const { data, info } = await sharp(join(dir, 'icons', `${sheet}.png`)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    cache.set(sheet, (img = { data, width: info.width }));
  }
  const cols = img.width / size, x0 = (n % cols) * size, y0 = Math.floor(n / cols) * size;
  const out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) img.data.copy(out, y * size * 4, ((y0 + y) * img.width + x0) * 4, ((y0 + y) * img.width + x0 + size) * 4);
  return { size, data: out };
}

/** Gives a version's unknown aspects latest's icons, in sheets added after its own. Returns how many. */
export async function lendNeiIcons(dir: string, latestDir: string): Promise<number> {
  const file = join(dir, 'items.json');
  const items = JSON.parse(readFileSync(file, 'utf8')) as NeiItems;
  const latest = JSON.parse(readFileSync(join(latestDir, 'items.json'), 'utf8')) as NeiItems;
  const bad = new Set(unknownAspects(latest));
  const from = new Map(latest.keys.map((k, i) => [k, latest.icons[i]] as const).filter(([k, c], i) => isAspect(k) && c >= 0 && !bad.has(i)));
  const todo = unknownAspects(items).flatMap((i) => (from.has(items.keys[i]) ? [{ i, cell: from.get(items.keys[i])! }] : []));
  if (!todo.length) return 0;
  const cache = new Map<number, { data: Buffer; width: number }>();
  const pixels: { size: number; data: Buffer }[] = [];
  for (const t of todo) pixels.push(await cellPixels(latestDir, latest, t.cell, cache));
  const plan = planSheets(pixels.map((p) => p.size), items.sheets.length);
  const bySheet = new Map<number, { size: number; cells: Buffer[] }>();
  plan.forEach((p, j) => {
    const s = bySheet.get(p.sheet) ?? { size: pixels[j].size, cells: [] };
    s.cells[p.at] = pixels[j].data;
    bySheet.set(p.sheet, s);
    items.icons[todo[j].i] = p.cell;
  });
  for (const [no, { size, cells }] of [...bySheet].sort((a, b) => a[0] - b[0])) {
    items.sheets[no] = size;
    const cols = SHEET / size, rows = Math.ceil(cells.length / cols), w = cells.length < cols ? cells.length * size : SHEET;
    const sheet = Buffer.alloc(w * rows * size * 4);
    cells.forEach((c, i) => {
      const cx = (i % cols) * size, cy = Math.floor(i / cols) * size;
      for (let y = 0; y < size; y++) c.copy(sheet, ((cy + y) * w + cx) * 4, y * size * 4, (y + 1) * size * 4);
    });
    await sharp(sheet, { raw: { width: w, height: rows * size, channels: 4 } }).png({ compressionLevel: 9 }).toFile(join(dir, 'icons', `${no}.png`));
  }
  writeFileSync(file, JSON.stringify(items));
  return todo.length;
}

/** Gives a version's quest item index latest's aspects, names and icons (unpacked: files in each icons/). Returns how many. */
export function lendQuestIcons(dir: string, latestDir: string): number {
  const file = join(dir, 'items.json');
  if (!existsSync(file) || !existsSync(join(latestDir, 'items.json'))) return 0;
  const index = JSON.parse(readFileSync(file, 'utf8')) as QuestItems;
  const latest = JSON.parse(readFileSync(join(latestDir, 'items.json'), 'utf8')) as QuestItems;
  let n = 0;
  for (const [key, info] of Object.entries(index.items)) {
    const l = latest.items[key];
    if (!isAspect(key) || !l?.i || !existsSync(join(latestDir, 'icons', l.i))) continue;
    mkdirSync(join(dir, 'icons'), { recursive: true });
    copyFileSync(join(latestDir, 'icons', l.i), join(dir, 'icons', l.i));
    if (l.i === info.i && l.n === info.n) continue;
    index.items[key] = l;
    n++;
  }
  if (n) writeFileSync(file, JSON.stringify(index));
  return n;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const data = resolve(process.argv[2] ?? 'public/data');
  const latestNei = join(data, 'latest', 'nei');
  if (!existsSync(join(latestNei, 'items.json'))) {
    console.log('aspect icons: no latest NEI data');
    process.exit(0);
  }
  const unknown = unknownAspects(JSON.parse(readFileSync(join(latestNei, 'items.json'), 'utf8'))).length;
  if (unknown) {
    console.log(`::error title=Aspect icons::${unknown} aspects in latest's NEI data share one icon: the export drew them as Thaumcraft's unknown aspect.`);
    process.exit(1);
  }
  const saved = existsSync(join(data, 'v')) ? readdirSync(join(data, 'v')) : [];
  for (const id of saved) {
    const dir = join(data, 'v', id);
    const nei = existsSync(join(dir, 'nei', 'items.json')) ? await lendNeiIcons(join(dir, 'nei'), latestNei) : 0;
    const quest = lendQuestIcons(dir, join(data, 'latest'));
    console.log(`aspect icons: ${id}: ${nei} NEI items, ${quest} quest items`);
  }
}
