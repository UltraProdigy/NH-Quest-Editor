import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { buildGuide, chunkPages, encodePicture, FORMAT, MAX_WIDTH } from './build-guide.ts';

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
  writeFileSync(join(src, 'assets', 's.snbt'), '{}');
  writeFileSync(join(src, '_res', 'latex', 'f.png'), small);
  writeFileSync(join(src, 'guide.json'), JSON.stringify({
    format: 'nh-quest-editor.books.guide.v1', guideNhVersion: '1.4.16', pack: { version: '0.1.32', gameVersion: '2.10.X', sha256: 'abc' },
    language: 'en_us', license: 'GTNH-Guide-Pack: CC BY-NC-SA 4.0',
    guides: [{ id: 'gregtech:guidenh', namespace: 'gregtech', folder: 'guidenh', pages: 2 }],
    pages: [
      { id: 'gregtech:b.md', guide: 'gregtech:guidenh', file: 'pages/gregtech/b.md.json', title: 'B',
        navigation: { title: 'B', parent: 'gregtech:a.md', position: 2, icon: { item: 'minecraft:stone', name: 'Stone' } },
        itemKeys: [{ item: 'gregtech:gt.metaitem.01@32600', name: 'Motor' }], bindings: [{ type: 'betterquesting', id: 'q' }], items: ['minecraft:stone'] },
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
    { title: 'B', parent: 'gregtech:a.md', position: 2, icon: 'minecraft:stone', item_ids: ['gregtech:gt.metaitem.01@32600'], mentions: ['minecraft:stone'], nav: true },
  );
  assert.deepEqual(b.ids, ['x:y:0', 'x:z 1-3', 'fluid:water']);
  assert.equal(index.pages[0].nav, undefined);
  assert.equal(index.chunks.length, 1);
  const chunk = JSON.parse(readFileSync(join(out, index.chunks[index.pages[1].chunk]), 'utf8'));
  const [img, latex, scene] = chunk.pages['gregtech:b.md'].tree.children;
  assert.match(img.asset, /^img\/[0-9a-f]{20}\.webp$/);
  assert.deepEqual(img.assetSize, [1500, 300]);
  assert.match(latex.latex.src, /^latex\/[0-9a-f]{20}\.png$/);
  assert.equal(scene.asset, undefined);
  assert.equal(scene.sceneAsset, 'assets/s.snbt');
  const a = chunk.pages['gregtech:a.md'];
  assert.equal(a.tree.children[0].asset, img.asset);
  assert.equal(a.tree.children[1].asset, undefined);
  assert.deepEqual([a.error, a.source], ['bad', '# A']);
  assert.equal(chunk.pages['gregtech:b.md'].source, undefined);
  assert.deepEqual(stats.missing, ['assets/gone.png']);
  assert.equal(readdirSync(join(out, 'img')).length, 1);
  assert.equal(readdirSync(join(out, 'latex')).length, 1);
  assert.equal(stats.files, 5);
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
  add('gregtech:__mediawiki/special/pages.md', []);
  add('gregtech:c.md', [use, use, { type: 'mdxJsxFlowElement', name: 'p', children: [{ type: 'text', value: 'So $$x$$' }] }],
    { formulas: { x: { src: '_res/latex/f.png', width: 10, height: 5 } } }, { categories: ['Ores'] });
  writeFileSync(join(src, 'guide.json'), JSON.stringify(guide));
  const out = join(root, 'out');
  const stats = await buildGuide(src, out);
  const index = JSON.parse(readFileSync(join(out, 'index.json'), 'utf8'));
  assert.deepEqual(index.pages.map((p: { id: string }) => p.id), ['gregtech:a.md', 'gregtech:b.md', 'gregtech:c.md']);
  assert.deepEqual([stats.pages, index.guides[0].pages, index.pages[2].categories], [3, 3, ['Ores']]);
  const [one, two, p] = JSON.parse(readFileSync(join(out, index.chunks[0]), 'utf8')).pages['gregtech:c.md'].tree.children;
  assert.match(one.asset, /^img\//);
  assert.equal(two.asset, one.asset);
  assert.match(p.children[1].latex.src, /^latex\//);
  assert.deepEqual(stats.missing, ['assets/gone.png']);
  rmSync(root, { recursive: true });
});
