import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { folderOf, measure, judge, report, limits, type Budget } from './asset-budget.ts';

test('files group three folders deep', () => {
  assert.equal(folderOf('index.html'), '(root)');
  assert.equal(folderOf('data/icons/ab.png'), 'data/icons');
  assert.equal(folderOf('data/latest/nei/sheets/1.png'), 'data/latest/nei');
  assert.equal(folderOf('data/v/2.9.3/nei/r/0.json'), 'data/v/2.9.3');
});

test('measures a tree and breaks it down by folder', () => {
  const dir = mkdtempSync(join(tmpdir(), 'budget-'));
  try {
    mkdirSync(join(dir, 'data/latest/nei'), { recursive: true });
    writeFileSync(join(dir, 'index.html'), 'abc');
    writeFileSync(join(dir, 'data/latest/nei/a.json'), '12345');
    writeFileSync(join(dir, 'data/latest/nei/b.json'), '1');
    const b = measure(dir);
    assert.equal(b.files, 3);
    assert.equal(b.bytes, 9);
    assert.deepEqual(b.folders.get('data/latest/nei'), { files: 2, bytes: 6 });
    assert.deepEqual(judge(b), { errors: [], warnings: [] });
    assert.match(report(b, judge(b)), /budget: OK[\s\S]*\| data\/latest\/nei \| 2 \| 66\.7% \| 6 B \|/);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

const fake = (files: number, large: Budget['large'] = []): Budget => ({ files, bytes: 0, folders: new Map(), large });

test('warns at the alarm, fails past the guard, flags big files', () => {
  assert.equal(judge(fake(limits.warnFiles - 1)).warnings.length, 0);
  assert.equal(judge(fake(limits.warnFiles)).warnings.length, 1);
  assert.equal(judge(fake(limits.failFiles)).errors.length, 0);
  assert.equal(judge(fake(limits.failFiles + 1)).errors.length, 1);
  const v = judge(fake(10, [{ path: 'big.bin', bytes: 26 << 20 }, { path: 'near.bin', bytes: 21 << 20 }]));
  assert.equal(v.errors.length, 1);
  assert.equal(v.warnings.length, 1);
  assert.match(report(fake(10), v), /budget: FAIL/);
});
