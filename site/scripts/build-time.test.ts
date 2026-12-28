import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generatedAt } from './build-time.ts';

test('data files carry the time they were built, or the one a saved version sets', () => {
  const was = process.env.GENERATED_AT;
  try {
    process.env.GENERATED_AT = '2026-12-11T20:15:00+08:00'; // as git prints a commit's date
    assert.equal(generatedAt(), '2026-12-11T12:15:00.000Z');
    process.env.GENERATED_AT = '';
    assert.throws(generatedAt, /Invalid time/);
    delete process.env.GENERATED_AT;
    assert.ok(Math.abs(Date.parse(generatedAt()) - Date.now()) < 60_000);
  } finally {
    if (was === undefined) delete process.env.GENERATED_AT;
    else process.env.GENERATED_AT = was;
  }
});
