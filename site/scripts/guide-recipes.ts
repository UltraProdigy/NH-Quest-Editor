// Looks up the recipe tags of every guide page with the site's own code, lays the pages out with them, and
// counts the tags that find recipes. Not part of the data: it only reports.
// Usage: node scripts/guide-recipes.ts <data/latest dir> [--summary]

import { appendFileSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'rolldown/utils';

const args = process.argv.slice(2);
const dir = resolve(args.find((a) => !a.startsWith('--')) ?? 'public/data/latest');

// The site's modules expect a bundler and a browser; the data comes from disk.
registerHooks({
  load(url, ctx, next) {
    if (!url.includes('/src/')) return next(url, ctx);
    const src = readFileSync(fileURLToPath(url), 'utf8');
    if (url.endsWith('.json')) return { format: 'module', source: `export default ${src}`, shortCircuit: true };
    const code = src.replaceAll('import.meta.env', '({ BASE_URL: "/", DEV: false })');
    return { format: 'module', source: transformSync('x.ts', code, { typescript: { onlyRemoveTypeImports: true } }).code, shortCircuit: true };
  },
});
const read = new Map<string, number>();
Object.assign(globalThis, {
  location: new URL('http://localhost/'), window: globalThis, addEventListener() {},
  document: { createElement: () => ({ getContext: () => null, style: {} }), addEventListener() {}, documentElement: { style: {} } },
  localStorage: { getItem: () => null, setItem() {} }, Image: class {},
  fetch: async (url: string) => {
    const path = url.replace(/^.*\/data\/latest\//, '');
    try {
      const body = readFileSync(join(dir, path));
      read.set(path, body.length);
      return new Response(body);
    } catch {
      return new Response('', { status: 404 });
    }
  },
});
const src = <T>(file: string) => import(new URL(`../src/${file}`, import.meta.url).href) as Promise<T>;
const { attr, categoryPages, navTree } = await src<typeof import('../src/guide/model.ts')>('guide/model.ts');
const { layoutPage } = await src<typeof import('../src/guide/layout.ts')>('guide/layout.ts');
const { lookUp, recipesOf } = await src<typeof import('../src/guide/recipeData.ts')>('guide/recipeData.ts');
const { loadGuideItems, neiName } = await src<typeof import('../src/guide/data.ts')>('guide/data.ts');
type GuideNode = import('../src/guide/model.ts').GuideNode;
type Env = import('../src/guide/layout.ts').Env;

const json = (path: string) => JSON.parse(readFileSync(join(dir, 'books/guide', path), 'utf8'));
const index = json('index.json') as import('../src/guide/model.ts').GuideIndex;
const pages = Object.assign({}, ...index.chunks.map((c) => json(c).pages)) as Record<string, import('../src/guide/model.ts').GuidePage>;
const nav = navTree(index);
await loadGuideItems();

const idle = () => new Promise((r) => setTimeout(r));
const count = { tags: 0, pages: 0, found: 0, none: 0, open: 0, recipes: 0, more: 0, unloaded: 0 };
const none: string[] = [], broken: string[] = [];
/** The tags that show as a note, by the note's first words. */
const notes = new Map<string, Set<string>>();
let first = '';
/** The recipe tags of a page as the layout meets them. */
const asked = new Set<GuideNode>();
const laid = (id: string, w: number) => {
  asked.clear();
  const env: Env = {
    width: (s) => s.replace(/§./g, '').length * 6, convert: (s) => s, page: id, entry: (p) => nav.byId.get(p), children: (p) => (p === undefined ? nav.roots : nav.children.get(p)) ?? [],
    category: (name) => categoryPages(index.pages, name), all: true,
    itemName: neiName, itemPage: () => null, quest: () => null,
    recipes: (tag) => {
      asked.add(tag);
      return recipesOf(tag);
    },
  };
  return layoutPage(pages[id].tree?.children ?? [], [], w, env).ops;
};
const tagsOf = (id: string) => {
  try {
    laid(id, 420);
  } catch {
    // counted as broken below
  }
  return [...asked];
};
const order = Object.keys(pages).map((id) => ({ id, tags: tagsOf(id) })).sort((a, b) => b.tags.length - a.tags.length);
// The page with the most tags goes first, so what it reads is what a visitor's browser would.
read.clear();
for (const { id, tags } of order) {
  try {
    for (let left = tags, n = 0; left.length; n++) {
      left = left.filter((tag) => !lookUp(tag));
      if (n > 2000) {
        count.unloaded += left.length;
        break;
      }
      await idle();
    }
    first ||= `${id} (${tags.length} tags) reads ${read.size} files, ${([...read.values()].reduce((a, b) => a + b, 0) / 1048576).toFixed(1)} MiB unpacked`;
    if (tags.length) count.pages++;
    for (const tag of tags) {
      const got = recipesOf(tag);
      count.tags++;
      if (got?.boxes.length) count.found++;
      else {
        count.none++;
        none.push(`${id}: <${tag.name} ${(tag.attributes ?? []).map((a) => `${a.name}="${attr(tag, a.name!)}"`).join(' ')}>`);
      }
      count.recipes += got?.boxes.length ?? 0;
      if (got?.more) count.more++;
    }
    for (const w of [200, 420, 640]) {
      for (const o of laid(id, w)) {
        const note = o.kind === 'text' ? /not on the site|only in the game|can't draw|Unknown template/.exec(o.text) : null;
        if (note && w === 640) notes.set(note[0], (notes.get(note[0]) ?? new Set()).add(id));
        if (![o.x, o.y, o.w, o.h].every(Number.isFinite)) throw new Error(`${o.kind} without a place`);
        if (o.kind === 'wait') throw new Error('a tag still waits');
        if (o.kind === 'recipe' && (o.x < 0 || o.x + o.w > w + 1)) throw new Error(`a recipe past the edge at ${w}`);
      }
    }
  } catch (e) {
    broken.push(`${id}: ${(e as Error).message}`);
  }
}
const text = [
  `**Guide recipes**: ${count.tags} tags on ${count.pages} pages, ${count.found} with recipes (${count.recipes} shown, ${count.more} cut short), ${count.none} without${count.unloaded ? `, ${count.unloaded} never loaded` : ''}. ` +
    `${first}.`,
  ...none.map((s) => `- No recipe: \`${s}\``),
  ...[...notes].map(([s, ids]) => `- Pages with "${s}": ${ids.size} (${[...ids].slice(0, 5).join(', ')}${ids.size > 5 ? ', ...' : ''})`),
  ...broken.map((s) => `- Broken: ${s}`),
].join('\n');
console.log(text);
if (broken.length) console.log(`::warning title=Guide recipes::${broken.length} pages have trouble with their recipes`);
if (args.includes('--summary') && process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n\n');
process.exit(0);
