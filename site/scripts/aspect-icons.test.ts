import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { lendNeiIcons, lendQuestIcons, planSheets, unknownAspects } from './aspect-icons.ts';

const A = 'aspectrecipeindex:aspect@0#';
// As in 2.9.x: 63 aspects shared one "?" cell, the primals had their own.
const saved = { keys: ['x:stone@0', `${A}aaaa`, `${A}bbbb`, `${A}cccc`, 'aspectrecipeindex:aspect@1#bbbb'], icons: [0, 1, 2, 2, 3], sheets: [16] };
const latest = { keys: [`${A}aaaa`, `${A}bbbb`, `${A}cccc`], icons: [0, 1, 2], sheets: [16] };

async function sheet(file: string, colors: number[]) {
  const data = Buffer.alloc(colors.length * 16 * 16 * 4);
  colors.forEach((c, i) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) data.writeUInt32BE(c, (y * colors.length * 16 + i * 16 + x) * 4);
  });
  await sharp(data, { raw: { width: colors.length * 16, height: 16, channels: 4 } }).png().toFile(file);
}

async function pixel(dir: string, items: { icons: number[]; sheets: number[] }, i: number) {
  const cell = items.icons[i], no = Math.floor(cell / 1024), n = cell % 1024, size = items.sheets[no];
  const { data, info } = await sharp(join(dir, 'icons', `${no}.png`)).raw().toBuffer({ resolveWithObject: true });
  const cols = info.width / size;
  return data.readUInt32BE((Math.floor(n / cols) * size * info.width + (n % cols) * size) * 4);
}

test('aspects sharing one icon are the unknown aspect; own icons are not', () => {
  assert.deepEqual(unknownAspects(saved), [2, 3]);
  assert.deepEqual(unknownAspects(latest), []);
});

test('saved versions get latest\'s icons for their unknown aspects, once', async () => {
  const root = mkdtempSync(join(tmpdir(), 'aspect-icons-'));
  try {
    const v = join(root, 'v'), l = join(root, 'latest');
    for (const d of [v, l]) mkdirSync(join(d, 'icons'), { recursive: true });
    writeFileSync(join(v, 'items.json'), JSON.stringify(saved));
    writeFileSync(join(l, 'items.json'), JSON.stringify(latest));
    await sheet(join(v, 'icons', '0.png'), [0x808080ff, 0xff0000ff, 0x111111ff, 0x00ff00ff]);
    await sheet(join(l, 'icons', '0.png'), [0xff0000ff, 0x0000ffff, 0xffff00ff]);
    assert.equal(await lendNeiIcons(v, l), 2);
    const out = JSON.parse(readFileSync(join(v, 'items.json'), 'utf8'));
    assert.deepEqual(unknownAspects(out), []);
    assert.equal(out.sheets.length, 2);
    assert.equal(await pixel(v, out, 1), 0xff0000ff);
    assert.equal(await pixel(v, out, 2), 0x0000ffff);
    assert.equal(await pixel(v, out, 3), 0xffff00ff);
    assert.equal(out.icons[0], 0);
    assert.equal(await lendNeiIcons(v, l), 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the quest index takes latest\'s aspect names and icons', () => {
  const root = mkdtempSync(join(tmpdir(), 'aspect-quest-'));
  try {
    const v = join(root, 'v'), l = join(root, 'latest');
    mkdirSync(join(l, 'icons'), { recursive: true });
    mkdirSync(v);
    writeFileSync(join(l, 'icons', 'perm.png'), 'png');
    writeFileSync(join(l, 'items.json'), JSON.stringify({ items: { [`${A}2a38`]: { n: 'Permutatio', i: 'perm.png' } } }));
    writeFileSync(join(v, 'items.json'), JSON.stringify({ items: { [`${A}2a38`]: { n: 'Unknown Aspect', i: 'q.png' }, 'x:y@0': { n: 'Y' } } }));
    assert.equal(lendQuestIcons(v, l), 1);
    const out = JSON.parse(readFileSync(join(v, 'items.json'), 'utf8'));
    assert.deepEqual(out.items[`${A}2a38`], { n: 'Permutatio', i: 'perm.png' });
    assert.equal(readFileSync(join(v, 'icons', 'perm.png'), 'utf8'), 'png');
    assert.equal(lendQuestIcons(v, l), 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('new sheets hold one icon size each and fill up before the next', () => {
  const plan = planSheets([16, 16, 32, ...Array(1023).fill(16)], 5);
  assert.deepEqual(plan.slice(0, 3), [{ cell: 5 * 1024, sheet: 5, at: 0 }, { cell: 5 * 1024 + 1, sheet: 5, at: 1 }, { cell: 6 * 1024, sheet: 6, at: 0 }]);
  assert.equal(plan.at(-1)!.sheet, 7);
});
