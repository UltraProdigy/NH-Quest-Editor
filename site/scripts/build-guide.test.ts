import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { buildGuide, chunkPages, encodePicture, FORMAT, MAX_WIDTH, packPath } from './build-guide.ts';

const png = (w: number, h: number) => {
  const px = Buffer.alloc(w * h * 4);
  for (let i = 0; i < px.length; i++) px[i] = (i * 37 + (i >> 7) * 11) & 255;
  return sharp(px, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
};

test('chunks: pages stay in order, a chunk ends at the target or a new guide', () => {
  const p = (guide: string, bytes: number) => ({ guide, bytes });
  const chunks = chunkPages([p('a', 40), p('a', 40), p('a', 40), p('b', 10), p('b', 500), p('b', 10)], 100);
  assert.deepEqual(chunks.map((c) => c.map((x) => `${x.guide}${x.bytes}`)), [['a40', 'a40'], ['a40'], ['b10'], ['b500'], ['b10']]);
});

test('pictures: wide ones are scaled to the cap, small ones stay lossless', async () => {
  const wide = await encodePicture(await png(MAX_WIDTH * 2, 100));
  assert.equal(wide.ext, 'webp');
  assert.equal((await sharp(wide.data).metadata()).width, MAX_WIDTH);
  assert.deepEqual([wide.width, wide.height], [MAX_WIDTH * 2, 100]);
  const small = await png(16, 16);
  const s = await encodePicture(small);
  const back = await sharp(s.data).ensureAlpha().raw().toBuffer();
  assert.deepEqual(back, await sharp(small).ensureAlpha().raw().toBuffer());
});

function fixture(root: string, big: Buffer, small: Buffer) {
  const src = join(root, 'guide');
  const page = (id: string, tree: unknown, extra: Record<string, unknown> = {}) => ({ id, guide: 'gregtech:guidenh', language: 'en_us', frontmatter: { item_ids: ['x:y:0', 'x:z 1-3'], fluid_ids: 'water' }, tree, ...extra });
  const files: Record<string, unknown> = {
    'pages/gregtech/b.md.json': page('gregtech:b.md', { type: 'root', children: [
      { type: 'mdxJsxFlowElement', name: 'FloatingImage', asset: 'assets/big.png', children: [] },
      { type: 'mdxJsxFlowElement', name: 'Latex', latex: { src: '_res/latex/f.png', width: 10, height: 5 }, children: [] },
      { type: 'mdxJsxFlowElement', name: 'ImportStructure', asset: 'assets/s.snbt', children: [] },
      { type: 'mdxJsxFlowElement', name: 'ImportPonder', asset: 'assets/p.json', children: [] },
      { type: 'mdxJsxFlowElement', name: 'p', children: [
        { type: 'mdxJsxTextElement', name: 'ItemImage', ref: { item: 'aspectrecipeindex:aspect@1', nbt: '{Aspect:"aer"}' }, children: [] },
        { type: 'mdxJsxTextElement', name: 'ItemImage', ref: { item: 'x:empty', nbt: '{}' }, children: [] },
        { type: 'mdxJsxTextElement', name: 'RecipeFor', ref: { item: 'x:y', nbt: '{a:1}' }, children: [] },
      ] },
    ] }),
    'pages/gregtech/a.md.json': page('gregtech:a.md', { type: 'root', children: [
      { type: 'mdxJsxFlowElement', name: 'img', asset: 'assets/big.png', children: [] },
      { type: 'mdxJsxFlowElement', name: 'img', asset: 'assets/gone.png', children: [] },
    ] }, { error: 'bad', source: '# A' }),
  };
  for (const [p, body] of Object.entries(files)) {
    mkdirSync(join(src, p, '..'), { recursive: true });
    writeFileSync(join(src, p), JSON.stringify(body));
  }
  mkdirSync(join(src, 'assets'), { recursive: true });
  mkdirSync(join(src, '_res', 'latex'), { recursive: true });
  writeFileSync(join(src, 'assets', 'big.png'), big);
  writeFileSync(join(src, 'assets', 'unused.png'), small);
  writeFileSync(join(src, 'assets', 's.snbt'), '{size:[2,3,4,],blocks:[]}');
  writeFileSync(join(src, 'assets', 'p.json'), JSON.stringify({ totalTime: 10, keyframes: [{ time: 0, label: 'Start', camera: { zoom: 2, rotX: 20, rotY: 100, rotZ: 0, offX: 40, offY: 0 },
    blockChanges: [{ x: 1, y: 0, z: 0, block: 'minecraft:air' }, { x: 2, y: 0, z: 0, block: 'm:b' }],
    annotations: [{ type: 'text', text: 'Hi', independent: true, yOffset: -80, maxWidth: 180, color: '0xFFCCCCFF' }, { type: 'block', pos: [0, 1, 0], color: '0xFF00FF00', lineWidth: 2 }] }, { time: 5 }] }));
  writeFileSync(join(src, '_res', 'latex', 'f.png'), small);
  writeFileSync(join(src, 'guide.json'), JSON.stringify({
    format: 'nh-quest-editor.books.guide.v1', guideNhVersion: '1.4.16', pack: { version: '0.1.32', gameVersion: '2.10.X', sha256: 'abc' },
    language: 'en_us', license: 'GTNH-Guide-Pack: CC BY-NC-SA 4.0',
    guides: [{ id: 'gregtech:guidenh', namespace: 'gregtech', folder: 'guidenh', pages: 2 }],
    pages: [
      { id: 'gregtech:b.md', guide: 'gregtech:guidenh', file: 'pages/gregtech/b.md.json', title: 'B',
        navigation: { title: 'B', parent: 'gregtech:a.md', position: 2, icon: { item: 'minecraft:stone', name: 'Stone' } },
        itemKeys: [{ item: 'gregtech:gt.metaitem.01@32600', name: 'Motor' }], bindings: [{ type: 'betterquesting', id: 'AAAAAAAAAAAAAAAAAAAA-w' }], items: ['minecraft:stone'] },
      { id: 'gregtech:a.md', guide: 'gregtech:guidenh', file: 'pages/gregtech/a.md.json', items: [] },
    ],
  }));
  return src;
}

test('build: index, chunks, pictures by content, LaTeX kept, scenes and unused files left out', async () => {
  const root = mkdtempSync(join(tmpdir(), 'build-guide-'));
  const src = fixture(root, await png(1500, 300), await png(8, 8));
  const out = join(root, 'out');
  mkdirSync(out);
  writeFileSync(join(out, 'stale.json'), 'old');
  const stats = await buildGuide(src, out);
  assert.equal(existsSync(join(out, 'stale.json')), false);
  const index = JSON.parse(readFileSync(join(out, 'index.json'), 'utf8'));
  assert.equal(index.format, FORMAT);
  assert.equal(index.pack.version, '0.1.32');
  assert.match(index.licenseUrl, /by-nc-sa\/4\.0/);
  assert.deepEqual(index.pages.map((p: { id: string }) => p.id), ['gregtech:a.md', 'gregtech:b.md']);
  const b = index.pages[1];
  assert.deepEqual(
    { title: b.title, parent: b.parent, position: b.position, icon: b.icon, item_ids: b.item_ids, mentions: b.mentions, nav: b.nav },
    { title: 'B', parent: 'gregtech:a.md', position: 2, icon: 'minecraft:stone', item_ids: ['gregtech:gt.metaitem.01@32600'], mentions: undefined, nav: true },
  );
  assert.deepEqual(b.ids, ['x:y:0', 'x:z 1-3', 'fluid:water']);
  assert.equal(index.pages[0].nav, undefined);
  assert.equal(index.chunks.length, 1);
  const chunk = JSON.parse(readFileSync(join(out, index.chunks[index.pages[1].chunk]), 'utf8'));
  const [img, latex, scene, ponder, items] = chunk.pages['gregtech:b.md'].tree.children;
  const aer = createHash('sha1').update('{Aspect:"aer"}').digest('hex').slice(0, 8);
  assert.deepEqual(items.children.map((n: { ref: { item: string } }) => n.ref.item), [`aspectrecipeindex:aspect@1#${aer}`, 'x:empty', 'x:y']);
  assert.match(img.asset, /^img\/[0-9a-f]{20}\.webp$/);
  assert.deepEqual(img.assetSize, [1500, 300]);
  assert.match(latex.latex.src, /^latex\/[0-9a-f]{20}\.png$/);
  assert.equal(scene.asset, undefined);
  assert.equal(scene.scene, createHash('sha1').update('{size:[2,3,4,],blocks:[]}').digest('hex'));
  assert.deepEqual(scene.sceneSize, [2, 3, 4]);
  assert.deepEqual(ponder.ponder, {
    label: 'Start', camera: { zoom: 2, rotX: 20, rotY: 100, rotZ: 0, offX: 2, offY: 0 }, cleared: [[1, 0, 0]],
    notes: [{ kind: 'text', pts: [], color: 0xffccccff, thick: 1, text: 'Hi', offY: -80, maxWidth: 180 }, { kind: 'box', pts: [[0, 1, 0], [1, 2, 1]], color: 0xff00ff00, thick: 2 }],
  });
  assert.deepEqual([stats.scenes, stats.ponders], [1, 1]);
  const a = chunk.pages['gregtech:a.md'];
  assert.equal(a.tree.children[0].asset, img.asset);
  assert.equal(a.tree.children[1].asset, undefined);
  assert.deepEqual([a.error, a.source], ['bad', '# A']);
  assert.equal(chunk.pages['gregtech:b.md'].source, undefined);
  assert.deepEqual(stats.missing, ['assets/gone.png']);
  assert.equal(readdirSync(join(out, 'img')).length, 1);
  assert.equal(readdirSync(join(out, 'latex')).length, 1);
  assert.deepEqual(JSON.parse(readFileSync(join(out, 'quests.json'), 'utf8')), { 'AAAAAAAAAAAAAAAAAAAA-w==': [['gregtech:b.md', 'B']] });
  assert.deepEqual([stats.files, stats.warnings], [7, []]);
  assert.deepEqual(JSON.parse(readFileSync(join(out, 'previews.json'), 'utf8')), { 'gregtech:a.md': ['', '', img.asset, 1500, 300], 'gregtech:b.md': ['B', '', img.asset, 1500, 300] });
  rmSync(root, { recursive: true });
});

test('build: the same input gives the same files', async () => {
  const root = mkdtempSync(join(tmpdir(), 'build-guide-'));
  const src = fixture(root, await png(1200, 200), await png(8, 8));
  await buildGuide(src, join(root, 'one'));
  await buildGuide(src, join(root, 'two'));
  const list = (d: string) => readdirSync(d, { recursive: true }).map(String).sort();
  assert.deepEqual(list(join(root, 'one')), list(join(root, 'two')));
  assert.equal(readFileSync(join(root, 'one', 'index.json'), 'utf8'), readFileSync(join(root, 'two', 'index.json'), 'utf8'));
  rmSync(root, { recursive: true });
});

test('build: with --edit, each page\'s file in the pack\'s repo at its tag, GuideNH\'s own pages left out', async () => {
  const root = mkdtempSync(join(tmpdir(), 'build-guide-'));
  const src = fixture(root, await png(120, 60), await png(8, 8));
  const guide = JSON.parse(readFileSync(join(src, 'guide.json'), 'utf8'));
  guide.pages.push({ id: 'gregtech:__mediawiki/special.md', guide: 'gregtech:guidenh', file: 'pages/gregtech/a.md.json' });
  writeFileSync(join(src, 'guide.json'), JSON.stringify(guide));
  const out = join(root, 'out');
  await buildGuide(src, out);
  assert.equal(existsSync(join(out, 'edit.json')), false);
  const stats = await buildGuide(src, out, true);
  assert.deepEqual(JSON.parse(readFileSync(join(out, 'edit.json'), 'utf8')), { v: 1, repo: 'GTNewHorizons/GTNH-Guide-Pack', ref: '0.1.32', pages: {
    'gregtech:a.md': 'assets/gregtech/guidenh/_en_us/a.md', 'gregtech:b.md': 'assets/gregtech/guidenh/_en_us/b.md',
  } });
  assert.ok(stats.editBytes! > 0);
  assert.deepEqual([packPath('ae2:x/y.md'), packPath('ae2:../y.md'), packPath('nothing')], ['assets/ae2/guidenh/_en_us/x/y.md', null, null]);
  rmSync(root, { recursive: true });
});

test('build: templates go into the pages that use them, and they and GuideNH\'s own pages are left out', async () => {
  const root = mkdtempSync(join(tmpdir(), 'build-guide-'));
  const src = fixture(root, await png(120, 60), await png(8, 8));
  const guide = JSON.parse(readFileSync(join(src, 'guide.json'), 'utf8'));
  const add = (id: string, children: unknown[], more = {}, entry = {}) => {
    const file = `pages/${id.replace(':', '/')}.json`;
    mkdirSync(join(src, file, '..'), { recursive: true });
    writeFileSync(join(src, file), JSON.stringify({ id, frontmatter: {}, tree: { type: 'root', children }, ...more }));
    guide.pages.push({ id, guide: 'gregtech:guidenh', file, ...entry });
  };
  const use = { type: 'mdxJsxFlowElement', name: 'Template', attributes: [{ name: 'name', value: 'pic' }], children: [] };
  add('gregtech:templates/pic.md', [{ type: 'mdxJsxFlowElement', name: 'img', asset: 'assets/big.png', children: [] }]);
  // A formula of its own, which the page using it doesn't list.
  add('gregtech:templates/sum.md', [{ type: 'mdxJsxFlowElement', name: 'p', children: [{ type: 'text', value: '$$y$$' }] }], { formulas: { y: { src: '_res/latex/f.png', width: 10, height: 5 } } });
  add('gregtech:d.md', [{ ...use, attributes: [{ name: 'name', value: 'sum' }] }]);
  add('gregtech:e.md', [{ ...use, attributes: [{ name: 'name', value: 'loop' }] }]);
  add('gregtech:templates/loop.md', [{ ...use, attributes: [{ name: 'name', value: 'loop' }] }]);
  add('gregtech:__mediawiki/special/pages.md', []);
  add('gregtech:c.md', [use, use, { type: 'mdxJsxFlowElement', name: 'p', children: [{ type: 'text', value: 'So $$x$$' }] }],
    { formulas: { x: { src: '_res/latex/f.png', width: 10, height: 5 } } }, { categories: ['Ores'] });
  writeFileSync(join(src, 'guide.json'), JSON.stringify(guide));
  const out = join(root, 'out');
  const stats = await buildGuide(src, out);
  const index = JSON.parse(readFileSync(join(out, 'index.json'), 'utf8'));
  assert.deepEqual(index.pages.map((p: { id: string }) => p.id), ['gregtech:a.md', 'gregtech:b.md', 'gregtech:c.md', 'gregtech:d.md', 'gregtech:e.md']);
  assert.deepEqual([stats.pages, index.guides[0].pages, index.pages[2].categories], [5, 5, ['Ores']]);
  const { pages } = JSON.parse(readFileSync(join(out, index.chunks[0]), 'utf8'));
  const [one, two, p] = pages['gregtech:c.md'].tree.children;
  assert.match(pages['gregtech:d.md'].tree.children[0].children[0].latex.src, /^latex\//);
  assert.equal(stats.warnings.length, 1);
  assert.match(stats.warnings[0], /^gregtech:e\.md: template loop /);
  assert.match(one.asset, /^img\//);
  assert.equal(two.asset, one.asset);
  assert.match(p.children[1].latex.src, /^latex\//);
  assert.deepEqual(stats.missing, ['assets/gone.png']);
  rmSync(root, { recursive: true });
});

/** The fixture with one more page that shows these files. */
function withPictures(root: string, big: Buffer, files: Record<string, Buffer>) {
  const src = fixture(root, big, big);
  const guide = JSON.parse(readFileSync(join(src, 'guide.json'), 'utf8'));
  for (const [name, data] of Object.entries(files)) writeFileSync(join(src, 'assets', name), data);
  writeFileSync(join(src, 'pages/p.json'), JSON.stringify({ tree: { type: 'root', children: Object.keys(files).map((f) => ({ name: 'img', asset: `assets/${f}` })) } }));
  guide.pages.push({ id: 'gregtech:p.md', guide: 'gregtech:guidenh', file: 'pages/p.json' });
  writeFileSync(join(src, 'guide.json'), JSON.stringify(guide));
  return src;
}
const shown = (out: string) => {
  const index = JSON.parse(readFileSync(join(out, 'index.json'), 'utf8'));
  return JSON.parse(readFileSync(join(out, index.chunks[0]), 'utf8')).pages['gregtech:p.md'].tree.children as { asset?: string; assetSize?: number[]; sceneAsset?: string }[];
};

test('build: a picture that can\'t be read is left out with a warning, and the page still builds', async () => {
  const root = mkdtempSync(join(tmpdir(), 'build-guide-'));
  const good = await png(300, 300);
  const src = withPictures(root, good, { 'cut.png': good.subarray(0, good.length >> 1), 'page.png': Buffer.from('<html>'), 'empty.png': Buffer.alloc(0), 'good.png': good });
  const stats = await buildGuide(src, join(root, 'out'));
  assert.deepEqual(shown(join(root, 'out')).map((n) => !!n.asset), [false, false, false, true]);
  assert.deepEqual(stats.warnings.map((w) => /^gregtech:p\.md: picture assets\/(\w+)\.png can't be read: .+$/.exec(w)?.[1]), ['cut', 'page', 'empty']);
  assert.equal(existsSync(join(root, 'out/index.json')), true);
  rmSync(root, { recursive: true });
});

test('build: other kinds of pictures count, and an unknown kind of file gets a warning', async () => {
  const root = mkdtempSync(join(tmpdir(), 'build-guide-'));
  const good = await png(40, 20);
  const files = { 'a.jpg': await sharp(good).jpeg().toBuffer(), 'b.JPEG': await sharp(good).jpeg({ quality: 50 }).toBuffer(), 'c.gif': await sharp(good).gif().toBuffer(), 'd.webp': await sharp(good).webp().toBuffer(), 'e.bmp': good, 'f.snbt': good };
  const stats = await buildGuide(withPictures(root, good, files), join(root, 'out'));
  const nodes = shown(join(root, 'out'));
  for (const n of nodes.slice(0, 4)) assert.deepEqual([/^img\/.*\.webp$/.test(n.asset!), n.assetSize], [true, [40, 20]]);
  assert.deepEqual(nodes.slice(4, 5), [{ name: 'img' }]);
  assert.match((nodes[5] as { scene?: string }).scene ?? '', /^[0-9a-f]{40}$/);
  assert.deepEqual(stats.warnings, ['gregtech:p.md: unknown kind of file: assets/e.bmp']);
  rmSync(root, { recursive: true });
});

test('build: a guide that fails leaves nothing behind, says so, and the site build goes on', async () => {
  const root = mkdtempSync(join(tmpdir(), 'build-guide-'));
  const src = fixture(root, await png(8, 8), await png(8, 8));
  // The second page read, so the build is under way.
  writeFileSync(join(src, 'pages/gregtech/b.md.json'), '{ cut short');
  const out = join(root, 'out'), summary = join(root, 'summary');
  mkdirSync(out);
  writeFileSync(join(out, 'index.json'), '{}');
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('build-guide.ts', import.meta.url)), src, out, '--summary'], { encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: summary } });
  assert.equal(r.status, 1);
  assert.equal(existsSync(out), false);
  assert.match(r.stdout, /^::error title=Guide not built::.+$/m);
  assert.match(readFileSync(summary, 'utf8'), /\*\*Guide\*\*: not built, so the site has none\. .+/);
  const yml = readFileSync(new URL('../../.github/workflows/build-site.yml', import.meta.url), 'utf8');
  assert.match(yml.split('- name: ').find((s) => s.startsWith('Build guide data'))!, /^ +continue-on-error: true$/m);
  rmSync(root, { recursive: true });
});
