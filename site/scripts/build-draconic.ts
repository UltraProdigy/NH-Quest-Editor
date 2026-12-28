// Turns the export's books/draconic (the Draconic Evolution jar's manual, lang files and tablet pictures, and the pictures
// its pages name) into the site's tab: index.json in English and index.<locale>.json for each other manual the jar has,
// pictures/ named by content, and NOTICE.txt.
// With an NEI dir, the items the pages name are checked against NEI's.
// Usage: node scripts/build-draconic.ts <books/draconic dir> <out dir> [--nei <nei dir>] [--summary]

import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { firstLine, kb } from './book-data.ts';

export const FORMAT = 'nh-quest-editor.draconic.v1';
const SOURCE = {
  name: 'Draconic Evolution', author: 'brandon3055 and its contributors', license: 'LGPL-3.0',
  licenseUrl: 'https://www.gnu.org/licenses/lgpl-3.0.html', url: 'https://github.com/GTNewHorizons/Draconic-Evolution',
};
const PICTURES_FROM = { name: 'Random-Bits', author: 'brandon3055', url: 'https://github.com/brandon3055/Random-Bits' };

/** A page of the manual as the jar has it. */
interface RawPage { name: string; nameL?: string; meta?: number; images?: string[]; content: string[] }
/** A piece of an entry: text, a picture (or pictures shown in turn), or the item whose recipes NEI shows. */
export type Part = string | { pic: string[] } | { recipe: string };
export interface Entry { id: string; name: string; item?: string; parts: Part[] }
export interface Picture { file: string; w: number; h: number }
export interface Index {
  format: string;
  locale: string;
  /** The other languages the tablet has (index.<locale>.json). */
  locales: string[];
  jar: string;
  title: string;
  intro: string;
  art: Record<string, string>;
  pictures: Record<string, Picture>;
  source: typeof SOURCE;
  picturesFrom: typeof PICTURES_FROM;
  entries: Entry[];
}
export interface Stats {
  entries: number; parts: Record<string, number>; locales: string[]; missingItems: string[]; missingPictures: string[];
  /** Pictures of other sites that a translation names, shown as the English entry's. */
  elsewhere: number;
  warnings: string[]; files: Record<string, number>;
}
const FROM = 'https://raw.githubusercontent.com/brandon3055/Random-Bits/';

/** JSON as the game's reader takes it: commas before a closing bracket are let through. */
export function lenientJson(text: string): unknown {
  let out = '', inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      out += c;
      if (c === '\\') out += text[++i] ?? '';
      else if (c === '"') inString = false;
    } else if (c === '"') {
      inString = true;
      out += c;
    } else if (c === ',' && /^\s*[\]}]/.test(text.slice(i + 1, i + 200))) {
      continue;
    } else out += c;
  }
  return JSON.parse(out);
}

export function readLang(text: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const at = line.indexOf('=');
    if (at > 0 && !line.startsWith('#')) m.set(line.slice(0, at).trim(), line.slice(at + 1));
  }
  return m;
}

/** NEI's key of a manual's item name ("item.draconicevolution:draconiumIngot", meta), as the game finds it; null for other pages. */
export function itemOf(name: string, meta = 0): string | null {
  const m = /^(item|tile)\.(.+)$/.exec(name);
  if (!m) return null;
  // One page names its item as its lang key does.
  const id = m[2].replace('draconicevolution', 'DraconicEvolution').replace(/\.name$/, '');
  return `${id.includes(':') ? id : `minecraft:${id}`}@${meta}`;
}

/** The name the game shows for a page. */
export function nameOf(p: RawPage, lang: Map<string, string>, en: Map<string, string>): string {
  if (p.nameL) return p.nameL;
  if (/^(item|tile)\./.test(p.name)) return lang.get(`${p.name}.name`) ?? en.get(`${p.name}.name`) ?? p.name;
  return p.name.includes('info.') ? p.name.slice(p.name.indexOf('info.') + 5) : p.name;
}

export const slug = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'entry';

/** One line of a page as the game reads it: a picture where it names a .png, the recipes of a [c] item, else text. */
export function partOf(line: string, pictureOf: (url: string) => string | null): Part | null {
  if (line.includes('.png')) {
    // Empty when none is there, for a translation to take the English entry's.
    return { pic: line.split('[>]').map((u) => pictureOf(u.trim())).filter((p): p is string => !!p) };
  }
  const ref = /\[c\]((?:item|tile)\.\S+):(\d+)\s*$/.exec(line);
  if (ref) return { recipe: itemOf(ref[1], Number(ref[2]))! };
  return line.replaceAll('\\n', '\n');
}

/** The png's width and height. */
export function pngSize(b: Buffer): [number, number] | null {
  return b.length > 24 && b.readUInt32BE(0) === 0x89504e47 && b.toString('ascii', 12, 16) === 'IHDR' ? [b.readUInt32BE(16), b.readUInt32BE(20)] : null;
}

const pageKey = (p: RawPage) => `${p.name}@${p.meta ?? 0}`;

export function buildDraconic(src: string, out: string, neiDir?: string): Stats {
  const meta = JSON.parse(readFileSync(join(src, 'draconic.json'), 'utf8')) as { format: string; jar: string; missingPictures?: string[] };
  if (meta.format !== 'nh-quest-editor.draconic-export.v1') throw new Error(`unknown export format ${meta.format}`);
  const manuals = new Map<string, RawPage[]>();
  for (const f of readdirSync(join(src, 'manual')).sort()) {
    const code = /^manual-([a-z]{2}_[A-Z]{2})\.json$/.exec(f)?.[1];
    if (!code) continue;
    try {
      const pages = lenientJson(readFileSync(join(src, 'manual', f), 'utf8'));
      if (!Array.isArray(pages) || !pages.every((p) => typeof p?.name === 'string' && Array.isArray(p.content))) throw new Error('not a list of pages');
      manuals.set(code, pages as RawPage[]);
    } catch (e) {
      if (code === 'en_US') throw new Error(`${f}: ${firstLine(e)}`);
      manuals.set(code, []);
    }
  }
  const english = manuals.get('en_US');
  if (!english?.length) throw new Error('the export has no English manual');
  const langOf = (code: string) => {
    const f = join(src, 'lang', `${code}.lang`);
    return existsSync(f) ? readLang(readFileSync(f, 'utf8')) : new Map<string, string>();
  };
  const en = langOf('en_US');
  const neiKeys = neiDir && existsSync(join(neiDir, 'items.json'))
    ? new Set((JSON.parse(readFileSync(join(neiDir, 'items.json'), 'utf8')) as { keys: string[] }).keys.map((k) => k.toLowerCase().replace(/#.*$/, '')))
    : null;

  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, 'pictures'), { recursive: true });
  const stats: Stats = { entries: english.length, parts: {}, locales: [], missingItems: [], missingPictures: [...(meta.missingPictures ?? [])], elsewhere: 0, warnings: [], files: {} };
  const save = (name: string, data: Buffer) => {
    writeFileSync(join(out, name), data);
    stats.files[name] = data.length;
  };
  const named = new Map<string, string>();
  const picture = (file: string): string | null => {
    if (!existsSync(file)) return null;
    const data = readFileSync(file), size = pngSize(data);
    if (!size) return null;
    let name = named.get(file);
    if (!name) {
      name = `pictures/${createHash('sha1').update(data).digest('hex').slice(0, 20)}.png`;
      save(name, data);
      named.set(file, name);
    }
    return name;
  };
  const art: Record<string, string> = {};
  for (const [key, file] of [['top', 'manualTop'], ['bottom', 'manualBottom'], ['widgets', 'Widgets'], ['banner', 'debanner']]) {
    const at = picture(join(src, 'gui', `${file}.png`));
    if (at) art[key] = at;
    else stats.warnings.push(`the tablet's ${file}.png isn't in the export`);
  }
  const pictures: Record<string, Picture> = {};
  const pictureOf = (url: string): string | null => {
    if (!url.startsWith(FROM)) {
      stats.elsewhere++;
      return null;
    }
    const name = basename(decodeURIComponent(url.replace(/[?#].*$/, '')));
    if (pictures[name]) return name;
    const file = /^[\w. -]+\.png$/.test(name) ? join(src, 'pictures', name) : '';
    const at = file && picture(file);
    if (!at) {
      if (!stats.missingPictures.includes(url)) stats.missingPictures.push(url);
      return null;
    }
    const [w, h] = pngSize(readFileSync(file))!;
    pictures[name] = { file: at, w, h };
    return name;
  };

  // Entries keep the English ids in every language, matched by item and meta, in order.
  const ids: string[] = [], taken = new Set<string>(), idsByKey = new Map<string, string[]>();
  for (const p of english) {
    let id = slug(nameOf(p, en, en));
    for (let n = 2; taken.has(id); n++) id = `${slug(nameOf(p, en, en))}-${n}`;
    taken.add(id);
    ids.push(id);
    idsByKey.set(pageKey(p), [...(idsByKey.get(pageKey(p)) ?? []), id]);
  }
  const others = [...manuals.keys()].filter((c) => c !== 'en_US' && manuals.get(c)!.length);
  const indexOf = (code: string, pages: RawPage[], idFor: (p: RawPage, i: number) => string, base?: Index): Index => {
    const lang = code === 'en_US' ? en : langOf(code);
    const said = (k: string) => lang.get(k) ?? en.get(k) ?? '';
    return {
      format: FORMAT, locale: code, locales: others, jar: meta.jar, title: said('item.draconicevolution:infoTablet.name') || 'Information Tablet',
      intro: said('info.de.manual.introTxt.txt'), art, pictures, source: SOURCE, picturesFrom: PICTURES_FROM,
      entries: pages.map((p, i) => {
        const item = itemOf(p.name, p.meta ?? 0) ?? undefined;
        const id = idFor(p, i), own = base?.entries.find((e) => e.id === id)?.parts.filter((x) => typeof x === 'object' && 'pic' in x) ?? [];
        let pics = 0;
        const parts = p.content.flatMap((line) => {
          let part = typeof line === 'string' ? partOf(line, pictureOf) : null;
          if (part && typeof part === 'object' && 'pic' in part) {
            const theirs = own[pics++];
            if (!part.pic.length) part = theirs ?? null;
          }
          return part === null ? [] : [part];
        });
        return { id, name: nameOf(p, lang, en), ...(item ? { item } : {}), parts };
      }),
    };
  };
  const index = indexOf('en_US', english, (_, i) => ids[i]);
  for (const e of index.entries) {
    for (const part of e.parts) {
      const kind = typeof part === 'string' ? 'text' : 'pic' in part ? 'picture' : 'recipe';
      stats.parts[kind] = (stats.parts[kind] ?? 0) + 1;
    }
    if (!neiKeys) continue;
    for (const key of [e.item, ...e.parts.map((p) => (typeof p === 'object' && 'recipe' in p ? p.recipe : undefined))]) {
      if (key && !neiKeys.has(key.toLowerCase()) && !stats.missingItems.includes(key)) stats.missingItems.push(key);
    }
  }
  save('index.json', Buffer.from(JSON.stringify(index)));
  // For link previews (worker/meta.ts): each entry's name and the start of its text, and its item.
  const start = (e: Entry) => {
    const text = e.parts.filter((p) => typeof p === 'string').join(' ').replace(/§./g, '').replace(/\s+/g, ' ').trim();
    return text.length > 200 ? `${text.slice(0, 200).replace(/\s+\S*$/, '')}...` : text;
  };
  save('previews.json', Buffer.from(JSON.stringify({ entries: Object.fromEntries(index.entries.map((e) => [e.id, [e.name, start(e)]])) })));
  save('icons.json', Buffer.from(JSON.stringify(Object.fromEntries(index.entries.flatMap((e) => (e.item ? [[e.id, e.item]] : []))))));
  for (const code of others) {
    const seen = new Map<string, number>();
    // Pages in the English order keep its ids, also where an info page's name is translated.
    const own = indexOf(code, manuals.get(code)!, (p, i) => {
      const k = pageKey(p), n = seen.get(k) ?? 0, same = english[i];
      seen.set(k, n + 1);
      if (same && (pageKey(same) === k || (same.name.startsWith('info.') && p.name.startsWith('info.')))) return ids[i];
      return idsByKey.get(k)?.[n] ?? `${slug(p.name)}-${code.toLowerCase()}`;
    }, index);
    save(`index.${code}.json`, Buffer.from(JSON.stringify(own)));
    stats.locales.push(code);
  }
  for (const code of manuals.keys()) if (code !== 'en_US' && !manuals.get(code)!.length) stats.warnings.push(`manual-${code}.json could not be read; left out`);
  save('NOTICE.txt', Buffer.from([
    `The texts, the tablet's pictures and the names on these pages are from ${SOURCE.name} (${meta.jar}),`,
    `by ${SOURCE.author}, under the GNU Lesser General Public License 3.0: ${SOURCE.url}`,
    `The pictures in its entries are from ${PICTURES_FROM.author}'s ${PICTURES_FROM.name}: ${PICTURES_FROM.url}`,
    'Changed: the tablet is stretched to fit the window, and recipes are links to the site\'s NEI pages.',
    '',
  ].join('\n')));
  return stats;
}

export function report(s: Stats): string {
  const total = Object.values(s.files).reduce((a, b) => a + b, 0);
  return [
    `**Draconic Evolution tablet**: ${s.entries} entries (${Object.entries(s.parts).map(([k, n]) => `${n} ${k}`).join(', ')}), ${kb(total)}${s.locales.length ? `, also in ${s.locales.join(', ')}` : ''}`,
    ...(s.missingItems.length ? [`- ${s.missingItems.length} items NEI doesn't have: ${s.missingItems.join(', ')}`] : []),
    ...(s.missingPictures.length ? [`- ${s.missingPictures.length} pictures left out: ${s.missingPictures.join(', ')}`] : []),
    ...(s.elsewhere ? [`- ${s.elsewhere} pictures of other sites in translations, shown as the English entry's`] : []),
    ...s.warnings.map((w) => `- ${w}`),
  ].join('\n');
}

function main(argv: string[]) {
  const summary = argv.includes('--summary');
  const nei = argv.includes('--nei') ? argv[argv.indexOf('--nei') + 1] : undefined;
  const [src, out] = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--nei');
  if (!src || !out) {
    console.error('Usage: node scripts/build-draconic.ts <books/draconic dir> <out dir> [--nei <nei dir>] [--summary]');
    process.exit(2);
  }
  const say = (text: string) => {
    if (summary && process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n\n');
  };
  let s: Stats;
  try {
    s = buildDraconic(resolve(src), resolve(out), nei && resolve(nei));
  } catch (e) {
    rmSync(resolve(out), { recursive: true, force: true });
    console.error(e);
    console.log(`::error title=Draconic Evolution tablet not built::${firstLine(e)}`);
    say(`**Draconic Evolution tablet**: not built, so the site has none. ${firstLine(e)}`);
    process.exitCode = 1;
    return;
  }
  const text = report(s);
  console.log(text);
  for (const w of s.warnings) console.log(`::warning title=Draconic Evolution tablet::${w}`);
  say(text);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
