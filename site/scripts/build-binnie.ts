// Turns the export's books/binnie (what Binnie's four databases show) into the site's tab: index.json, previews.json, icons.json
// and NOTICE.txt. Usage: node scripts/build-binnie.ts <books/binnie dir> <out dir> [--nei <nei dir>] [--summary]
// With --nei a species has the item NEI lists for it; the game's own has a mate and the like in its data, so NEI doesn't know it.

import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { firstLine, kb, keyOf, stackOf, type Stack } from './book-data.ts';
import { FORMAT, readBinnie, type Database, type Mutation, type Page } from '../src/binnie/model.ts';

export const EXPORT = 'nh-quest-editor.binnie-export.v1';
interface Item { item: string; n?: number; nbt?: string; chance?: number; unresolved?: string }
interface RawSpecies {
  id: string; name: string; binomial?: string; by?: string; text?: string; branch?: string; complexity: number; secret?: boolean; dominant?: boolean; temperature?: string; humidity?: string; item?: Item;
  speed?: number; speedName?: string; lifespan?: string; flowering?: string; fertility?: number; territory?: number[]; active?: string; cave?: boolean; rain?: boolean;
  temperatureTolerance?: string; humidityTolerance?: string; flowers?: string; effect?: string; products?: Item[]; specialties?: Item[];
  plant?: string; growth?: string; height?: number; saplings?: number; yield?: number; sappiness?: number; maturation?: number; girth?: number; fruits?: Item[]; family?: string; bears?: string[]; log?: Item; plank?: Item;
  moisture?: string; ph?: string; days?: number; varieties?: Item[];
}
interface RawBranch { id: string; name?: string; scientific?: string; text?: string; levels: [string, string][]; species: string[] }
interface RawBase { species: RawSpecies[]; branches: RawBranch[]; mutations: { a: string; b: string; made: string; chance: number; needs?: string[]; secret?: boolean }[] }
interface Raw {
  format?: string; binnieVersion?: string; forestryVersion?: string; warnings?: string[]; bees?: RawBase; trees?: RawBase; moths?: RawBase; flowers?: RawBase;
  colours?: { colours: { id: number; name: string; rgb: number }[]; mixes: [number, number, number, number][] }; planks?: { item: Item; text: string }[];
}
export interface Stats { species: number; branches: number; mutations: number; pages: number; warnings: string[]; bytes: number }

const BASES: [id: 'bees' | 'trees' | 'moths' | 'flowers', name: string, short: string, item: string][] = [
  ['bees', 'Apiarist Database', 'Bees', 'extrabees:dictionary@0'], ['trees', 'Arborist Database', 'Trees', 'extratrees:database@0'],
  ['moths', 'Lepidopterist Database', 'Butterflies & moths', 'extratrees:databasemoth@0'], ['flowers', 'Botanist Database', 'Flowers', 'botany:database@0'],
];
const slug = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'unnamed';
const num = (n: number) => Math.round(n * 100) / 100;
const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
/** "BOTH_1" as the game has a tolerance. */
export function tolerance(s = 'NONE'): string {
  const [, way, by] = /^(UP|DOWN|BOTH)_(\d)$/.exec(s) ?? [];
  return !way ? '' : ` (${way === 'BOTH' ? '±' : way === 'UP' ? '+' : '-'}${by})`;
}
/** A description as the databases show it: "|" breaks its lines, and the last of several is who says it. */
export function described(s?: string): Pick<Page, 'text' | 'signed'> {
  if (!s) return {};
  const lines = s.split('|').map((l) => l.trim());
  return lines.length > 1 ? { text: lines.slice(0, -1).join(' '), ...(lines.at(-1) ? { signed: lines.at(-1)! } : {}) } : { text: s };
}

/** NEI's item for each species: a princess, a sapling, a butterfly or a flower, the first of its kind. */
function neiSpecies(dir?: string): Map<string, string> {
  const found = new Map<string, string>();
  if (!dir) return found;
  const nei = JSON.parse(readFileSync(join(dir, 'items.json'), 'utf8')) as { keys: string[]; species?: Record<string, string> };
  for (const [i, uid] of Object.entries(nei.species ?? {})) {
    const key = nei.keys[Number(i)]?.toLowerCase() ?? '';
    if (!found.has(uid) && /^(forestry:(beeprincessge|sapling|butterflyge)|botany:itemflower)@/.test(key)) found.set(uid, key);
  }
  return found;
}
/** A branch's name; the game has only a key for many, and shows that. */
const branchName = (b: RawBranch) => (b.name && !/^\w+(\.\w+)+$/.test(b.name) ? b.name : b.scientific || title(b.id.split('.').at(-1)!));

export function buildBinnie(src: string, out: string, neiDir?: string): Stats {
  const raw = JSON.parse(readFileSync(join(src, 'binnie.json'), 'utf8')) as Raw;
  if (raw.format !== EXPORT) throw new Error(`binnie.json has an unknown format (${raw.format}).`);
  const pages: Record<string, Page> = {}, warnings = [...(raw.warnings ?? [])], stats: Stats = { species: 0, branches: 0, mutations: 0, pages: 0, warnings, bytes: 0 };
  const nei = neiSpecies(neiDir), own = (s: RawSpecies): Stack | undefined => nei.get(s.id) ?? stack(s.item);
  const add = (base: string, key: string, page: Omit<Page, 'id'>): string => {
    let id = `${base}/${slug(key)}`;
    for (let n = 2; Object.hasOwn(pages, id); n++) id = `${base}/${slug(key)}-${n}`;
    pages[id] = { id, ...page };
    return id;
  };
  const stack = (i?: Item): Stack | undefined => (i?.item ? (stackOf(i) ?? undefined) : undefined);
  const byName = (a: string, b: string) => pages[a].name.localeCompare(pages[b].name);

  const bases = BASES.flatMap(([id, name, short, item]): Database[] => {
    const r = raw[id];
    if (!r?.species.length) return [];
    const ids = new Map<string, string>(), branchIds = new Map<string, string>(), branches = new Map(r.branches.map((b) => [b.id, b]));
    for (const s of [...r.species].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))) {
      const facts: [string, string][] = [], fact = (n: string, v: string | number | undefined) => v !== undefined && v !== '' && facts.push([n, String(v)]);
      if (id === 'bees') {
        fact('Speed', s.speedName && s.speed !== undefined ? `${s.speedName} (${num(s.speed)})` : s.speedName);
        fact('Lifespan', s.lifespan);
        fact('Children', s.fertility);
        fact('Pollination', s.flowering);
        fact('Territory', s.territory?.join(' x '));
        fact('Active', { day: 'By day', night: 'By night', always: 'Day and night' }[s.active ?? '']);
        fact('Under a roof', s.cave === undefined ? undefined : s.cave ? 'Works' : 'Needs open sky');
        fact('In rain', s.rain === undefined ? undefined : s.rain ? 'Works' : 'Stays home');
        fact('Flowers', s.flowers);
        fact('Effect', s.effect);
      }
      if (id === 'trees') {
        fact('Plant type', s.plant && title(s.plant));
        fact('Growth', s.growth);
        fact('Height', s.height && `${num(s.height)}x`);
        fact('Saplings', s.saplings !== undefined ? `${num(s.saplings)}x` : undefined);
        fact('Yield', s.yield !== undefined ? `${num(s.yield)}x` : undefined);
        fact('Sappiness', s.sappiness !== undefined ? `${num(s.sappiness)}x` : undefined);
        fact('Maturation', s.maturation !== undefined ? `${num(s.maturation)}x` : undefined);
        fact('Girth', s.girth && `${s.girth} x ${s.girth}`);
      }
      if (s.temperature) fact('Temperature', s.temperature + (id === 'bees' ? tolerance(s.temperatureTolerance) : ''));
      if (id === 'flowers') {
        fact('Moisture', s.moisture);
        fact('pH', s.ph);
        fact('Fertility', s.fertility !== undefined ? `${s.fertility}x` : undefined);
        fact('Lifespan', s.days !== undefined ? `${num(s.days)} days` : undefined);
        fact('Nectar', s.sappiness !== undefined ? num(s.sappiness) : undefined);
      } else if (s.humidity) fact('Humidity', s.humidity + (id === 'bees' ? tolerance(s.humidityTolerance) : ''));
      fact('Complexity', s.complexity);
      const gives = ([['Products', s.products], ['Specialty', s.specialties], ['Fruit', s.fruits], ['Wood', [s.log, s.plank].filter((x): x is Item => !!x)], ['Varieties', s.varieties]] as const)
        .map(([n, list]) => ({ name: n, items: (list ?? []).flatMap((i): [Stack, number | null][] => { const what = stack(i); return what ? [[what, i.chance ?? null]] : []; }) })).filter((g) => g.items.length);
      const branch = s.branch ? branches.get(s.branch) : undefined, what = own(s);
      ids.set(s.id, add(id, s.name, {
        kind: 'species', name: s.name, uid: s.id, ...(what ? { item: what } : {}), ...(s.binomial ? { latin: [branch?.scientific, s.binomial].filter(Boolean).join(' ') } : {}), ...(s.by ? { by: s.by } : {}),
        // Gendustry isn't under a free licence.
        ...(s.id.startsWith('gendustry.') ? {} : described(s.text)), ...(s.secret ? { secret: true } : {}), ...(branch ? { levels: branch.levels } : {}), facts, ...(gives.length ? { gives } : {}),
      }));
    }
    const groups: Database['groups'] = [], grouped = new Set<string>();
    for (const b of [...r.branches].sort((x, y) => branchName(x).localeCompare(branchName(y)))) {
      const members = [...new Set(b.species)].flatMap((s) => ids.get(s) ?? []).sort(byName), first = r.species.find((s) => s.id === b.species[0]), bname = branchName(b);
      if (!members.length) continue;
      const page = add(id, `branch ${bname}`, { kind: 'branch', name: `${bname} branch`, ...(first && own(first) ? { item: own(first)! } : {}), ...(b.scientific ? { latin: b.scientific } : {}), ...(first?.by ? { by: first.by } : {}), ...described(b.text), levels: b.levels, lists: [{ name: 'Species', pages: members }] });
      branchIds.set(b.id, page);
      members.forEach((m) => grouped.add(m));
      groups.push({ name: bname, pages: [page, ...members] });
    }
    const lone = [...ids.values()].filter((p) => !grouped.has(p));
    if (lone.length) groups.push({ name: 'Without a branch', pages: lone });

    let mutations = r.mutations.flatMap((m): Mutation[] => {
      const [a, b, made] = [m.a, m.b, m.made].map((x) => ids.get(x));
      // The databases leave out what is blacklisted, and so its mutations.
      return a && b && made ? [m.needs?.length ? [a, b, made, num(m.chance), m.needs] : [a, b, made, num(m.chance)]] : [];
    });
    stats.mutations += mutations.length;
    if (id === 'trees') {
      const by = (kind: 'fruit' | 'wood' | 'planks', group: string, of: (s: RawSpecies) => Item[], more?: (item: string) => Partial<Page>) => {
        const found = new Map<string, { item: Item; trees: RawSpecies[] }>();
        for (const s of r.species) {
          for (const i of of(s)) {
            if (!i?.item) continue;
            const f = found.get(keyOf(i)) ?? { item: i, trees: [] };
            if (!f.trees.includes(s)) f.trees.push(s);
            found.set(keyOf(i), f);
          }
        }
        const list = [...found].map(([key, f]) => {
          const trees = f.trees.map((s) => ids.get(s.id)!).sort(byName), families = new Set(f.trees.map((s) => s.family));
          const could = kind === 'fruit' ? r.species.filter((s) => !f.trees.includes(s) && s.bears?.some((x) => families.has(x))).map((s) => ids.get(s.id)!).sort(byName) : [];
          return add(id, `${kind} ${key.replace(/^[^:]*:/, '')}`, { kind, name: '', item: key, lists: [{ name: kind === 'fruit' ? 'Bear it' : 'Have it', pages: trees }, ...(could.length ? [{ name: 'Could bear it', pages: could }] : [])], ...more?.(key) });
        });
        if (list.length) groups.push({ name: group, pages: list });
      };
      const planks = new Map((raw.planks ?? []).map((p) => [keyOf(p.item), p.text]));
      by('fruit', 'Fruit', (s) => s.fruits ?? []);
      by('wood', 'Wood', (s) => (s.log ? [s.log] : []));
      by('planks', 'Planks', (s) => (s.plank ? [s.plank] : []), (key) => described(planks.get(key)));
    }
    if (id === 'flowers' && raw.colours) {
      const colours = new Map(raw.colours.colours.map((c) => [c.id, add(id, `colour ${c.name}`, { kind: 'colour', name: c.name, rgb: c.rgb & 0xffffff })]));
      groups.push({ name: 'Colours', pages: [...colours.values()] });
      mutations = [...mutations, ...raw.colours.mixes.map(([a, b, made, chance]): Mutation => [colours.get(a)!, colours.get(b)!, colours.get(made)!, chance])];
    }
    stats.species += ids.size;
    stats.branches += branchIds.size;
    return [{ id, name, short, item, groups, mutations }];
  });
  if (!bases.length) throw new Error('None of the databases has a species.');
  const index = { format: FORMAT, version: raw.binnieVersion ?? '', bases, pages };
  readBinnie(index);
  stats.pages = Object.keys(pages).length;

  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const save = (name: string, text: string) => {
    writeFileSync(join(out, name), text);
    stats.bytes += Buffer.byteLength(text);
  };
  save('index.json', JSON.stringify(index));
  // For link previews (worker/meta.ts).
  const short = (t: string) => (t.length > 200 ? `${t.slice(0, 200).replace(/\s+\S*$/, '')}...` : t), nameOf = (id: string) => pages[id].name;
  const says = (p: Page, base: Database) => {
    const from = base.mutations.filter((m) => m[2] === p.id).slice(0, 2).map((m) => `${nameOf(m[0])} + ${nameOf(m[1])} (${m[3]}%)`);
    return short([p.text, from.length ? `Bred from ${from.join(' or ')}.` : ''].filter(Boolean).join(' ') || (p.latin ?? ''));
  };
  save('previews.json', JSON.stringify({
    books: Object.fromEntries(bases.map((b) => [b.id, [b.name, `${b.short} of GTNH: every species, how it is bred and what it gives.`]])),
    pages: Object.fromEntries(bases.flatMap((b) => Object.values(pages).filter((p) => p.name && p.id.startsWith(`${b.id}/`)).map((p) => [p.id, [p.name, says(p, b)]]))),
  }));
  const key = (s: Page['item']) => (typeof s === 'string' ? s : s && 'item' in s ? s.item : null);
  save('icons.json', JSON.stringify(Object.fromEntries([...bases.map((b) => [b.id, key(b.item)]), ...Object.values(pages).map((p) => [p.id, key(p.item)])].filter((i) => i[1]))));
  save('NOTICE.txt', [
    `The databases are from Binnie's Mods ${raw.binnieVersion ?? ''} as GTNH keeps them: https://github.com/GTNewHorizons/Binnie`,
    `on Forestry ${raw.forestryVersion ?? ''}: https://github.com/GTNewHorizons/ForestryMC`,
    'Both are under the GNU Lesser General Public License, version 3. Species, branches and mutations, with their texts, are as the',
    'game has them, those that other mods of the pack add included. The layout is this site\'s own.',
    '',
  ].join('\n'));
  return stats;
}

export const report = (s: Stats): string => [`**Binnie databases**: ${s.species} species, ${s.branches} branches, ${s.mutations} mutations, ${s.pages} pages, ${kb(s.bytes)}`, ...s.warnings.slice(0, 20).map((w) => `- ${w}`)].join('\n');

function main(argv: string[]) {
  const at = argv.indexOf('--nei'), nei = at < 0 ? undefined : argv[at + 1];
  const [src, out] = argv.filter((a, i) => !a.startsWith('--') && (at < 0 || i !== at + 1));
  if (!src || !out) {
    console.error('Usage: node scripts/build-binnie.ts <books/binnie dir> <out dir> [--nei <nei dir>] [--summary]');
    process.exit(2);
  }
  const say = (text: string) => {
    if (argv.includes('--summary') && process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n\n');
  };
  try {
    const s = buildBinnie(resolve(src), resolve(out), nei && resolve(nei)), text = report(s);
    console.log(text);
    for (const w of s.warnings.slice(0, 20)) console.log(`::warning title=Binnie databases::${w}`);
    say(text);
  } catch (e) {
    rmSync(resolve(out), { recursive: true, force: true });
    console.error(e);
    console.log(`::error title=Binnie databases not built::${firstLine(e)}`);
    say(`**Binnie databases**: not built, so the site has none. ${firstLine(e)}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
