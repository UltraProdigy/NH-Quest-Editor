// All of the texts here are made up, but the summaries file's own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { overlap, readSummaries, tooClose, wordsOf } from './thaum-summaries.ts';

test('summaries: research keys to page numbers to texts, or refused', () => {
  assert.deepEqual(readSummaries({ v: 1, pages: { A: { 1: 'One.', 12: 'Two.' } } }), { pages: { A: { 1: 'One.', 12: 'Two.' } }, pack: {} });
  for (const bad of [null, {}, { v: 2 }, { v: 1, pages: [] }, { v: 1, pages: { A: 'x' } }, { v: 1, pages: { A: { 0: 'x' } } }, { v: 1, pages: { A: { one: 'x' } } },
    { v: 1, pages: { A: { 1: ' ' } } }, { v: 1, pages: { A: { 1: 3 } } }, { v: 1, pack: { A: { 1: '' } } }]) {
    assert.throws(() => readSummaries(bad), /./, JSON.stringify(bad));
  }
});

test('summaries: the overlap check counts shared runs of words, without the game\'s codes', () => {
  const source = 'The §5bright§0 lantern<BR>glows when the moon rises over the quiet hills and fades at dawn.';
  assert.deepEqual(wordsOf(source).slice(0, 4), ['the', 'bright', 'lantern', 'glows']);
  assert.equal(overlap('When the moon rises over the quiet hills it lights up.', source).run, 8);
  assert.match(tooClose('When the moon rises over the quiet hills it lights up.', source) ?? '', /8 words in a row/);
  assert.equal(overlap('A lamp that shines at night and dims by day.', source).run, 1);
  assert.equal(tooClose('A lamp that shines at night and dims by day.', source), null);
  // Short runs, but too many of them.
  assert.match(tooClose('Glows when the moon is out, then fades at dawn.', source) ?? '', /4-word runs/);
  assert.match(tooClose('A lamp shining at night, dimming by day, lit by moonlight over hills and dark at dawn.', source) ?? '', /shorter/);
});

test('summaries: the check prints keys and numbers only, and fails on a summary too close to its pages', () => {
  const root = mkdtempSync(join(tmpdir(), 'thaum-sums-'));
  const sums = join(root, 's.json'), src = join(root, 'o.json');
  writeFileSync(src, JSON.stringify({ 'A#1': 'The bright lantern glows when the moon rises over the quiet hills.', 'A#2': 'It fades again at dawn, every single day of the year.', 'B#3': 'Something else entirely, said at some length here.' }));
  writeFileSync(sums, JSON.stringify({ v: 1, pages: { A: { 1: 'A lamp lit at night, out by day.' }, B: { 3: 'Something else entirely, said at length.' } } }));
  const run = () => spawnSync(process.execPath, [fileURLToPath(new URL('thaum-summaries.ts', import.meta.url)), sums, src], { encoding: 'utf8' });
  const bad = run();
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /^B#3: shares \d+% of its 4-word runs$/m);
  assert.doesNotMatch(bad.stdout, /lantern|Something/);
  writeFileSync(sums, JSON.stringify({ v: 1, pages: { A: { 1: 'A lamp lit at night, out by day.' } } }));
  const good = run();
  assert.equal(good.status, 0);
  assert.match(good.stdout, /1 summaries checked, 0 failed/);
  rmSync(root, { recursive: true });
});

test('summaries: the site\'s file is plain English text by research key', () => {
  const { pages, pack } = readSummaries(JSON.parse(readFileSync(new URL('../thaum-summaries.json', import.meta.url), 'utf8')));
  assert.ok(Object.keys(pages).length > 300);
  for (const [key, list] of Object.entries({ ...pages, ...pack })) {
    for (const [n, text] of Object.entries(list)) {
      assert.doesNotMatch(text, /§|<[A-Z]+>|%[sd]|\n/, `${key}#${n}`);
      assert.ok(wordsOf(text).length <= 120, `${key}#${n} is long`);
    }
  }
});
