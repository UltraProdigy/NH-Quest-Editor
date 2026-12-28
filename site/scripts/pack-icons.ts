// Packs each version's quest icons (data/latest/ and data/v/<id>/) into sheets: a few dozen small
// icons per file instead of one file each, in the order the questbook shows them (line icons, then
// per line its map's quest icons and each quest's items), so a page reads few sheets. Icons over
// SHEET_BYTES stay a file of their own. items.json then names each icon's file and, for a sheet,
// where in it the icon's strip starts (x, y) and its layer size (s).
//
// Icon files with the same bytes count as one icon, whatever their names and whichever items use them.
//
// Files are named by content (first 20 hex of a SHA-1: of the bytes for a lone icon, of the pixels
// for a sheet, so a different PNG encoder gives the same name). Static versions share data/icons/,
// so a file the same in several versions is stored once. Versions served from R2 (r2-versions.json)
// keep theirs in their own icons/ folder, which leaves the build with the rest of their data.
//
// Usage: node scripts/pack-icons.ts [data dir]

import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readSync, closeSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { readMoved } from './version-objects.ts';

/** Most bytes of icons in one sheet (and the size past which an icon stays alone). */
export const SHEET_BYTES = 32 * 1024;
/** Most pixels in one sheet, padding included (4 bytes each once decoded). */
export const SHEET_PIXELS = 4 * 1024 * 1024;

type Ref = { id: string; dmg: number; k?: string; ore?: string };
type Info = { i?: string; x?: number; y?: number; s?: number; f?: number; l?: number };
type Items = { iconDir?: string; packed?: 1; items: Record<string, Info>; ore?: Record<string, string[]> };
type Questbook = { lines: { icon?: Ref; quests: [string, ...number[]][] }[]; quests: Record<string, { icon?: Ref }> };

const isRef = (o: unknown): o is Ref => !!o && typeof (o as Ref).id === 'string' && typeof (o as Ref).dmg === 'number';
function refsIn(o: unknown, out: Ref[] = []): Ref[] {
  if (Array.isArray(o)) for (const v of o) refsIn(v, out);
  else if (o && typeof o === 'object') {
    if (isRef(o)) out.push(o);
    for (const v of Object.values(o)) refsIn(v, out);
  }
  return out;
}

/**
 * Icon files in the order pages show them, each once, as runs that start a new sheet: the line
 * icons, then per line its map's quest icons and its quests' items; then every other icon by key.
 * The same item lookup as gui/items.ts (exact stack, ore names, wildcard metas).
 */
export function iconOrder(index: Items, book: Questbook | null): string[][] {
  const { items, ore = {} } = index;
  const keysOf = (r: Ref): string[] => {
    if (r.k && items[r.k]) return [r.k];
    if (r.ore && ore[r.ore]?.length) return ore[r.ore];
    if (r.dmg === 32767) {
      const p = `${r.id}@`;
      const ks = Object.keys(items).filter((k) => k.startsWith(p));
      if (ks.length) return ks;
    }
    return [`${r.id}@${r.dmg}`];
  };
  const fileOf = (k: string) => items[k]?.i ?? (k.includes('#') ? items[k.replace(/#.*$/, '')]?.i : undefined);
  const seen = new Set<string>();
  const runs: string[][] = [];
  const run = (refs: Ref[]) => {
    const r: string[] = [];
    for (const ref of refs) for (const k of keysOf(ref)) {
      const f = fileOf(k);
      if (f && !seen.has(f)) seen.add(f), r.push(f);
    }
    if (r.length) runs.push(r);
  };
  if (book) {
    run(book.lines.flatMap((l) => (l.icon ? [l.icon] : [])));
    for (const line of book.lines) {
      const quests = line.quests.map((p) => book.quests[p[0]]).filter(Boolean);
      run(quests.flatMap((q) => (q.icon ? [q.icon] : [])));
      run(quests.flatMap(({ icon: _icon, ...rest }) => refsIn(rest)));
    }
  }
  run(Object.keys(items).sort().map((k) => ({ id: k, dmg: NaN, k })));
  return runs;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Width, height, bit depth and colour type from a PNG's header; null if it isn't a PNG. */
function pngHeader(file: string): { w: number; h: number; depth: number; colour: number } | null {
  const b = Buffer.alloc(26);
  const fd = openSync(file, 'r');
  const n = readSync(fd, b, 0, 26, 0);
  closeSync(fd);
  if (n < 26 || !b.subarray(0, 8).equals(PNG_SIGNATURE)) return null;
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), depth: b[24], colour: b[25] };
}

/** name: by content, as a lone icon's file is named; from: what the export called it. */
interface Icon { file: string; name: string; from: string; bytes: number; w: number; h: number }
export interface Sheet { w: number; h: number; at: Map<string, [x: number, y: number]> }

/** Strips in columns as tall as the tallest one: widest first, each in the first column of its width with room. */
export function layout(icons: { name: string; w: number; h: number }[]): Sheet {
  const h = Math.max(...icons.map((i) => i.h));
  const sorted = [...icons].sort((a, b) => b.w - a.w || b.h - a.h || (a.name < b.name ? -1 : 1));
  const cols: { x: number; w: number; used: number }[] = [];
  const at = new Map<string, [number, number]>();
  let w = 0;
  for (const i of sorted) {
    let c = cols.find((c) => c.w === i.w && c.used + i.h <= h);
    if (!c) cols.push((c = { x: w, w: i.w, used: 0 })), (w += i.w);
    at.set(i.name, [c.x, c.used]);
    c.used += i.h;
  }
  return { w, h, at };
}

const area = (icons: Icon[]) => {
  const s = layout(icons);
  return s.w * s.h;
};

const sha20 = (...parts: (string | Uint8Array)[]) => {
  const h = createHash('sha1');
  for (const p of parts) h.update(p);
  return h.digest('hex').slice(0, 20);
};

/** An icon's RGBA pixels, or why they can't go in a sheet. */
async function decode(i: Icon): Promise<Buffer | string> {
  try {
    const { data, info } = await sharp(i.file).raw().toBuffer({ resolveWithObject: true });
    if (info.channels !== 4 || info.width !== i.w || info.height !== i.h || data.length !== i.w * i.h * 4) {
      return `decodes to ${info.width}x${info.height}x${info.channels} (${data.length} bytes)`;
    }
    return data;
  } catch (e) {
    return `doesn't decode (${e instanceof Error ? e.message : e})`;
  }
}

async function writeSheet(icons: Icon[], data: Buffer[], sheet: Sheet, to: string): Promise<string> {
  const px = Buffer.alloc(sheet.w * sheet.h * 4);
  icons.forEach((i, n) => {
    const [x, y] = sheet.at.get(i.name)!;
    for (let r = 0; r < i.h; r++) data[n].copy(px, ((y + r) * sheet.w + x) * 4, r * i.w * 4, (r + 1) * i.w * 4);
  });
  const name = sha20(`${sheet.w}x${sheet.h}\n`, px) + '.png';
  const file = join(to, name);
  if (!existsSync(file)) {
    const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}`;
    await sharp(px, { raw: { width: sheet.w, height: sheet.h, channels: 4 } }).png({ compressionLevel: 9 }).toFile(tmp);
    renameSync(tmp, file);
  }
  return name;
}

export interface Packed { icons: number; sheets: number; alone: number; files: Set<string>; warnings: string[] }

/**
 * Packs one version's icons (named in index.items, files in `from`) into `to`, and rewrites
 * index.items to point at them. Pure function of the icons and the questbook, so it gives the same
 * files wherever they are written.
 */
export async function packIcons(index: Items, book: Questbook | null, from: string, to: string): Promise<Packed> {
  mkdirSync(to, { recursive: true });
  // From here on items name their icon by content, so order, layers and layout see identical files as one.
  const named = new Map<string, string | undefined>();
  const source = new Map<string, string>();
  for (const info of Object.values(index.items)) {
    if (!info.i) continue;
    if (!named.has(info.i)) {
      const file = join(from, info.i);
      const name = existsSync(file) ? sha20(readFileSync(file)) + extname(info.i).toLowerCase() : undefined;
      named.set(info.i, name);
      if (name && !source.has(name)) source.set(name, info.i);
    }
    const name = named.get(info.i);
    if (name) info.i = name;
    else delete info.i; // its file is missing; the site draws a placeholder as it would have
  }
  const groups: Icon[][] = [];
  const place = new Map<string, { i: string; x?: number; y?: number; s?: number }>();
  const out: Packed = { icons: 0, sheets: 0, alone: 0, files: new Set(), warnings: [] };
  // Layers each icon must hold (frames + light layers), for the most any item using it reads.
  const layers = new Map<string, number>();
  for (const info of Object.values(index.items)) {
    if (info.i) layers.set(info.i, Math.max(layers.get(info.i) ?? 1, (info.f ?? 1) + (info.l ?? 0)));
  }
  const odd = (i: Icon, why: string) => {
    out.warnings.push(`${i.from}: ${why}, kept on its own`);
    alone(i);
  };
  const alone = (i: Icon) => {
    if (!existsSync(join(to, i.name))) copyFileSync(i.file, join(to, i.name));
    place.set(i.name, { i: i.name });
    out.alone++;
    out.files.add(i.name);
  };
  for (const run of iconOrder(index, book)) {
    let cur: Icon[] = [], bytes = 0;
    for (const name of run) {
      const file = join(from, source.get(name)!);
      const png = name.endsWith('.png');
      const head = png ? pngHeader(file) : null;
      const i: Icon = { file, name, from: source.get(name)!, bytes: statSync(file).size, w: head?.w ?? 0, h: head?.h ?? 0 };
      out.icons++;
      if (!head) {
        if (png) odd(i, 'not a PNG');
        else alone(i);
        continue;
      }
      const { w, h } = i;
      // Only 8-bit RGBA goes in a sheet (every exported icon is): anything else is copied as it is.
      if (head.depth !== 8 || head.colour !== 6) {
        odd(i, `${head.depth}-bit PNG of colour type ${head.colour}`);
        continue;
      }
      // In a sheet the strip's height comes from its frame and light counts, so they must fit.
      const need = layers.get(name) ?? 1;
      if (!w || h % w || h / w < need) {
        odd(i, `${w}x${h} can't hold its ${need} layers`);
        continue;
      }
      if (i.bytes > SHEET_BYTES || w * h > SHEET_PIXELS) {
        alone(i);
        continue;
      }
      if (cur.length && (bytes + i.bytes > SHEET_BYTES || area([...cur, i]) > SHEET_PIXELS)) groups.push(cur), (cur = []), (bytes = 0);
      cur.push(i), (bytes += i.bytes);
    }
    if (cur.length) groups.push(cur);
  }
  const queue = [...groups];
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let g = queue.shift(); g; g = queue.shift()) {
      const decoded = await Promise.all(g.map(decode));
      const ok: Icon[] = [], data: Buffer[] = [];
      g.forEach((i, n) => {
        const d = decoded[n];
        if (typeof d === 'string') odd(i, d);
        else ok.push(i), data.push(d);
      });
      if (ok.length < 2) {
        if (ok.length) alone(ok[0]);
        continue;
      }
      const sheet = layout(ok);
      const name = await writeSheet(ok, data, sheet, to);
      for (const i of ok) {
        const [x, y] = sheet.at.get(i.name)!;
        place.set(i.name, { i: name, x, y, s: i.w });
      }
      out.sheets++;
      out.files.add(name);
    }
  }));
  for (const info of Object.values(index.items)) {
    if (!info.i) continue;
    delete info.x, delete info.y, delete info.s;
    Object.assign(info, place.get(info.i));
  }
  index.packed = 1;
  return out;
}

/** Completes or undoes an own-folder swap a stopped run left behind. */
function finishSwap(root: string) {
  rmSync(join(root, 'items.json.packed'), { force: true });
  const old = join(root, 'icons.old');
  if (!existsSync(old)) return;
  if (readJson<Items>(join(root, 'items.json'))?.packed) rmSync(old, { recursive: true, force: true });
  else {
    rmSync(join(root, 'icons'), { recursive: true, force: true });
    renameSync(old, join(root, 'icons'));
  }
}

const readJson = <T>(f: string): T | null => (existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as T) : null);

/** Packs every version in a data dir (latest/, v/<id>/) not packed yet. */
export async function packAll(dir: string, moved = readMoved().moved, log = console.log) {
  const pool = join(dir, 'icons');
  const saved = existsSync(join(dir, 'v')) ? readdirSync(join(dir, 'v')) : [];
  let icons = 0, files = 0;
  for (const v of ['latest', ...saved.map((id) => join('v', id))]) {
    const root = join(dir, v);
    finishSwap(root);
    const index = readJson<Items>(join(root, 'items.json'));
    if (!index || index.packed) continue;
    const own = v !== 'latest' && !!moved[v.slice(2)];
    const from = index.iconDir?.startsWith('/') ? join(dir, '..', index.iconDir) : join(root, index.iconDir ?? 'icons/');
    const to = own ? join(root, 'icons.packed') : pool;
    rmSync(join(root, 'icons.packed'), { recursive: true, force: true });
    const p = await packIcons(index, readJson<Questbook>(join(root, 'questbook.json')), from, to);
    index.iconDir = own ? 'icons/' : '/data/icons/';
    if (own) {
      // Swapped so that a run stopped part way leaves either the old icons or the packed ones, each with its items.json.
      writeFileSync(join(root, 'items.json.packed'), JSON.stringify(index));
      if (resolve(from) !== resolve(pool)) renameSync(from, join(root, 'icons.old'));
      renameSync(to, join(root, 'icons'));
      renameSync(join(root, 'items.json.packed'), join(root, 'items.json'));
      finishSwap(root);
    } else {
      writeFileSync(join(root, 'items.json'), JSON.stringify(index));
      if (resolve(from) !== resolve(pool)) rmSync(from, { recursive: true, force: true });
    }
    for (const w of p.warnings.sort()) log(`${v}: warning: ${w}`);
    log(`${v}: ${p.icons} icons in ${p.sheets} sheets + ${p.alone} on their own${own ? ' (own folder, served from R2)' : ''}`);
    icons += p.icons, files += p.files.size;
  }
  // Icons pooled before packing (an older build's data) are left over once nothing names them.
  const used = new Set<string>();
  for (const v of ['latest', ...saved.map((id) => join('v', id))]) {
    const index = readJson<Items>(join(dir, v, 'items.json'));
    if (index?.iconDir?.startsWith('/')) for (const info of Object.values(index.items)) if (info.i) used.add(info.i);
  }
  let dropped = 0;
  if (existsSync(pool)) for (const f of readdirSync(pool)) if (!used.has(f)) rmSync(join(pool, f), { force: true }), dropped++;
  log(`icons: ${icons} packed into ${files} files; data/icons holds ${existsSync(pool) ? readdirSync(pool).length : 0}` +
    (dropped ? ` (${dropped} unused removed)` : ''));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  packAll(resolve(process.argv[2] ?? 'public/data')).catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
