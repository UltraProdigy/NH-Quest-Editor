// The guide's Markdown reader (src/guide/markdown.ts) and preview (src/guide/preview.ts). With GUIDE_PACK (a checkout
// of GTNH-Guide-Pack at the export's tag), GUIDE_EXPORT (books/guide of the export) and GUIDE_BUILT (the built guide),
// every page is read and held to the exporter's tree and the built page; CI sets them.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parsePage } from '../src/guide/markdown.ts';
import { knownOf, previewPage, say } from '../src/guide/preview.ts';
import { templateOf } from '../src/guide/expand.ts';
import { attr, plain, type GuideNode, type GuidePage } from '../src/guide/model.ts';

const kids = (src: string) => parsePage(src).tree.children ?? [];
const names = (ns: GuideNode[]): string[] => ns.flatMap((n) => (n.name ? [n.name, ...names(n.children ?? [])] : []));

test('Markdown becomes MDX tags, as GuideNH has it', () => {
  const [h, p] = kids('# Title\n\nSome **bold** and [a link](x.md) with `code`.\n');
  assert.equal(h.name, 'h1');
  assert.deepEqual(h.attributes, [{ type: 'mdxJsxAttribute', name: 'depth', value: { type: 'mdxJsxAttributeValueExpression', value: '1' } }]);
  assert.deepEqual(names(p.children!), ['strong', 'a', 'code']);
  assert.equal(attr(p.children!.find((n) => n.name === 'a')!, 'href'), 'x.md');
});

test('front matter: navigation apart, YAML 1.1 dates as the exporter writes them', () => {
  const page = parsePage('---\nnavigation:\n  title: Cable\n  parent: power_index.md\n  position: -3\ndate: 2026-05-27\nitem_ids:\n  - a:b\n---\n\nText\n');
  assert.deepEqual(page.navigation, { title: 'Cable', parent: 'power_index.md', position: -3 });
  assert.deepEqual(page.frontmatter, { date: 'Wed May 27 00:00:00 UTC 2026', item_ids: ['a:b'] });
  assert.deepEqual(names(page.tree.children!), ['p']);
});

test('tags, void elements and tags that go wrong', () => {
  assert.deepEqual(names(kids('<Row>\n  <ItemImage id="minecraft:stone" />\n</Row>\n')), ['Row', 'ItemImage']);
  assert.deepEqual(names(kids('a<br>b<br/>c\n')), ['p', 'br', 'br']);
  // An unquoted value ends the tag where it went wrong, as in GuideNH, instead of failing the page.
  assert.deepEqual(names(kids('<ItemLink id=stone /> after\n')), ['p', 'ItemLink']);
  assert.equal(plain({ children: kids('a <3 b\n') }), 'a <3 b');
  assert.throws(() => parsePage('</Row>\n\ntext\n'));
  assert.throws(() => parsePage('---\nnavigation: [\n---\n'));
});

test('comments, formulas and marks', () => {
  assert.equal(plain({ children: kids('a {/* gone */} b\n') }).replace(/\s+/g, ' '), 'a b');
  assert.equal(plain({ children: kids('Rate $$\\rho_{x}$$ here\n') }), 'Rate $$\\rho_{x}$$ here');
  assert.deepEqual(names(kids('==m== ++u++ ^^w^^ ::d:: ~~s~~\n')), ['p', 'mark', 'u', 'wavy', 'dotted', 'del']);
});

test('tables: spans, headerless, attributes', () => {
  const [t] = kids('| a | b |\n|---|:-:|\n| c || \n| ^^d | e |\n{: widths="1,2"}\n');
  assert.equal(attr(t, 'align'), 'none,center');
  assert.equal(attr(t, 'widths'), '1,2');
  const rows = t.children!;
  assert.equal(attr(rows[1].children![0], 'colspan'), '2');
  assert.equal(attr(rows[1].children![0], 'rowspan'), '2');
  const [h] = kids('|---|---|\n| x | y |\n');
  assert.equal(attr(h, 'header'), 'false');
  assert.equal(h.children!.length, 1);
});

test('preview error notes: plain words and the source line', () => {
  const note = (src: string) => {
    try {
      parsePage(src);
    } catch (e) {
      return say(e);
    }
    assert.fail('no error');
  };
  const notes = [
    note('---\nnavigation:\n  title: A\n  parent: b.md\nitem_ids:\n  - x\n---\n\nText\n</Stray>\n'),
    note('a </Stray> b\n'),
    note('Note[^1] and[^2] here\n\n[^1]: The note\n[^2]: Another\n\n|---|---|\n| x | y |\n\n</Stray>\n'),
    note('---\na: [b\n---\n'),
    note('---\n- a\n- b\n---\n'),
  ];
  assert.equal(notes[0], "Line 10: </Stray> closes a tag that isn't open");
  assert.equal(notes[1], "Line 1: </Stray> closes a tag that isn't open");
  assert.equal(notes[2], "Line 9: </Stray> closes a tag that isn't open");
  assert.match(notes[3], /^Line 2: front matter: /);
  assert.equal(notes[4], 'Line 2: front matter has to be names with values');
  for (const n of notes) assert.doesNotMatch(n, /mdxJsx|\(\d+:\d+/, n);
});

test('details with its summary, raw HTML tables', () => {
  const [d] = kids('<details>\n<summary>More</summary>\n\nInside\n\n</details>\n');
  assert.deepEqual(names([d]), ['details', 'summary', 'p', 'p']);
  const [t] = kids('<table><tr><td>a</td></tr></table>\n');
  assert.deepEqual(names([t]), ['table', 'tr', 'td']);
});

test('the preview takes items, pictures and formulas from the page as built', () => {
  const built: GuidePage = {
    frontmatter: {},
    tree: {
      type: 'root',
      children: [
        { type: 'mdxJsxFlowElement', name: 'p', children: [
          { type: 'mdxJsxTextElement', name: 'ItemLink', attributes: [{ name: 'id', value: 'gregtech:x:1' }], ref: { item: 'gregtech:x@1', name: 'X' }, children: [] },
          { type: 'mdxJsxTextElement', name: 'Latex', attributes: [{ name: 'formula', value: 'a+b' }], latex: { src: 'latex/f.png', width: 9, height: 9 }, children: [] },
        ] },
        { type: 'mdxJsxFlowElement', name: 'FloatingImage', attributes: [{ name: 'src', value: 'p.png' }], asset: 'img/p.webp', assetSize: [64, 32], children: [] },
      ],
    },
  };
  const src = 'Now <ItemLink id="gregtech:x:1" /> and <ItemLink id="new:item" /> $$a+b$$ $$c$$\n\n<FloatingImage src="p.png" />\n\n<Template name="nope" />\n';
  const { page } = previewPage(src, knownOf(built), () => undefined);
  const flat: GuideNode[] = [];
  const walk = (ns: GuideNode[]) => ns.forEach((n) => (flat.push(n), walk(n.children ?? [])));
  walk(page.tree.children!);
  const links = flat.filter((n) => n.name === 'ItemLink');
  assert.deepEqual(links.map((n) => n.ref?.item), ['gregtech:x@1', undefined]);
  const formulas = flat.filter((n) => n.name === 'Latex');
  assert.deepEqual(formulas.map((n) => n.latex?.src), ['latex/f.png', undefined]);
  assert.equal(flat.find((n) => n.name === 'FloatingImage')?.asset, 'img/p.webp');
  assert.ok(plain(page.tree).includes('Unknown template: nope'));
  // The built page is left as it was.
  assert.equal(built.tree.children!.length, 2);
});

const { GUIDE_PACK: pack, GUIDE_EXPORT: exported, GUIDE_BUILT: built } = process.env;
const skip = !pack || !exported || !existsSync(join(exported, 'guide.json')) ? 'GUIDE_PACK and GUIDE_EXPORT not set' : false;

/** As JSON: positions, empty values and what the exporter adds to tags left out. */
const ADDED = new Set(['ref', 'asset', 'latex', 'fluids', 'assets', 'mermaid']);
function norm(n: unknown, drop: Set<string>): unknown {
  if (Array.isArray(n)) return n.map((x) => norm(x, drop));
  if (!n || typeof n !== 'object') return n;
  const o: Record<string, unknown> = {};
  for (const k of Object.keys(n).sort()) {
    const v = (n as Record<string, unknown>)[k];
    if (!drop.has(k) && v !== null && v !== undefined) o[k] = norm(v, drop);
  }
  return o;
}
/** A ref the preview found where the build has none (tags read out of code blocks, template parameters) is fine. */
function withoutExtraRefs(got: GuideNode, want: GuideNode): GuideNode {
  const out = { ...got };
  if (out.ref && !want.ref) delete out.ref;
  if (got.children && want.children && got.children.length === want.children.length) out.children = got.children.map((c, i) => withoutExtraRefs(c, want.children![i]));
  return out;
}

test('every page of the pack reads as the exporter read it, and previews as built', { skip }, () => {
  const guide = JSON.parse(readFileSync(join(exported!, 'guide.json'), 'utf8')) as { pages: { id: string; file: string }[] };
  const file = (id: string) => {
    const m = /^([a-z0-9_.-]+):(.+)$/.exec(id)!;
    return join(pack!, 'assets', m[1], 'guidenh', '_en_us', m[2]);
  };
  const bad: string[] = [];
  let n = 0;
  for (const e of guide.pages) {
    if (!existsSync(file(e.id))) continue;
    const want = JSON.parse(readFileSync(join(exported!, e.file), 'utf8'));
    if (!want.tree) continue;
    n++;
    try {
      const got = parsePage(readFileSync(file(e.id), 'utf8'));
      if (JSON.stringify(norm(got.tree, ADDED)) !== JSON.stringify(norm(want.tree, ADDED))) bad.push(`${e.id}: tree`);
      if (JSON.stringify(norm(got.frontmatter, ADDED)) !== JSON.stringify(norm(want.frontmatter, ADDED))) bad.push(`${e.id}: front matter`);
    } catch (err) {
      bad.push(`${e.id}: ${(err as Error).message}`);
    }
  }
  assert.ok(n > 300, `only ${n} pages found`);
  assert.deepEqual(bad, []);

  if (!built || !existsSync(join(built, 'index.json'))) return;
  const index = JSON.parse(readFileSync(join(built, 'index.json'), 'utf8')) as { chunks: string[]; pages: { id: string; chunk: number }[] };
  const templates = new Map<string, GuideNode[]>();
  for (const e of guide.pages) {
    const name = templateOf(e.id);
    if (name && existsSync(file(e.id))) templates.set(name, parsePage(readFileSync(file(e.id), 'utf8')).tree.children ?? []);
  }
  const chunks = new Map<number, Record<string, GuidePage>>();
  const none = new Set<string>(), off: string[] = [];
  for (const p of index.pages) {
    if (!existsSync(file(p.id))) continue;
    if (!chunks.has(p.chunk)) chunks.set(p.chunk, JSON.parse(readFileSync(join(built, index.chunks[p.chunk]), 'utf8')).pages);
    const page = chunks.get(p.chunk)![p.id];
    if (page.error !== undefined) continue;
    const got = previewPage(readFileSync(file(p.id), 'utf8'), knownOf(page), (name) => templates.get(name)).page;
    const tree = withoutExtraRefs(got.tree, page.tree);
    if (JSON.stringify(norm(tree, none)) !== JSON.stringify(norm(page.tree, none))) off.push(`${p.id}: preview`);
  }
  assert.deepEqual(off, []);
});
