// The words of the game's screens the site draws itself: the game's lang keys, English as the game's, the language's when set.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GAME_WORDS, HANDLER_WORDS, hotkey, setGameWords, usesWord, word, type GameWord } from '../src/lib/gameWords.ts';
import { standardLines } from '../src/nei/text.ts';

const enUS = Object.fromEntries(
  readFileSync(new URL('./fixtures/game-words.en_US.lang', import.meta.url), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
);

test('each word\'s English is the game\'s en_US text for its key', () => {
  for (const [k, v] of Object.entries(GAME_WORDS)) assert.equal(v, enUS[k], k);
  for (const k of Object.values(HANDLER_WORDS)) assert.ok(k in GAME_WORDS, k);
});

test('English until a language\'s words are set, then theirs, English where they lack one', () => {
  setGameWords({});
  assert.equal(word('nei.showHotkeys', 'ALT'), 'Hold ALT for hotkeys');
  assert.deepEqual(standardLines(30, 400), ['Total: 12,000 EU', 'Usage: 30 EU/t (§2LV§r)', 'Time: 20 seconds']);
  setGameWords({ 'nei.showHotkeys': '按住%s显示快捷键', 'nei.key.ctrl': 'Ctrl', 'nei.mouse.scroll': '滚轮', 'GT5U.nei.display.total': '总计：%s EU' });
  assert.equal(word('nei.showHotkeys', 'ALT'), '按住ALT显示快捷键');
  assert.equal(word('nei.itempanel.collapsed.hint.expand', 3), 'Expand Group (3 items)');
  assert.equal(hotkey('CTRL + ALT + Scroll'), 'Ctrl + ALT + 滚轮');
  assert.equal(hotkey('SHIFT + A'), 'SHIFT + A');
  assert.deepEqual(standardLines(30, 400), ['总计：12,000 EU', 'Usage: 30 EU/t (§2LV§r)', 'Time: 20 seconds']);
  setGameWords({});
});

test('only the words the site reads go out', () => {
  for (const k of ['bq_standard.task.retrieval', 'betterquesting.btn.claim', 'gui.back', 'nei.recipe.shaped', 'GT5U.nei.display.usage'] as (GameWord | string)[]) assert.ok(usesWord(k), k);
  for (const k of ['nei.options.inventory.cheatmode', 'GT5U.nei.display.windmill']) assert.ok(!usesWord(k), k);
});
