// Which language the site shows: a link's ?lang= for the visit, else the one picked, else the browser's if listed, else English.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickLanguage, withTranslation, language } from '../src/language.ts';

const listed = ['zh_CN', 'pt_BR', 'ko_KR', 'tr_TR', 'ru_RU', 'ja_JP'];

test('the browser\'s language when listed, else English', () => {
  assert.equal(pickLanguage(listed, null, '', ['ru-RU', 'en']), 'ru_RU');
  assert.equal(pickLanguage(listed, null, '', ['pt-BR']), 'pt_BR');
  assert.equal(pickLanguage(listed, null, '', ['pt']), 'pt_BR');
  assert.equal(pickLanguage(listed, null, '', ['zh-Hans-CN']), 'zh_CN');
  assert.equal(pickLanguage(listed, null, '', ['zh-TW']), null);
  assert.equal(pickLanguage(listed, null, '', ['de-DE', 'ja']), 'ja_JP');
  assert.equal(pickLanguage(listed, null, '', ['en-US', 'ru']), null);
  assert.equal(pickLanguage(listed, null, '', []), null);
  assert.equal(pickLanguage([], null, 'zh_CN', ['zh-CN']), null);
});

test('the one picked wins over the browser; a link\'s for its visit over both', () => {
  assert.equal(pickLanguage(listed, null, 'ko_KR', ['ru-RU']), 'ko_KR');
  assert.equal(pickLanguage(listed, null, 'en', ['ru-RU']), null);
  assert.equal(pickLanguage(listed, null, 'xx_XX', ['ru-RU']), 'ru_RU');
  assert.equal(pickLanguage(listed, 'ja_JP', 'ko_KR', ['ru-RU']), 'ja_JP');
  assert.equal(pickLanguage(listed, 'ja-jp', '', []), 'ja_JP');
  assert.equal(pickLanguage(listed, 'en', 'ko_KR', []), null);
  assert.equal(pickLanguage(listed, 'nope', 'ko_KR', []), 'ko_KR');
});

test('a book\'s credits name the translation only while it is shown translated', () => {
  const credits = [{ title: 'Book', lines: [] }, { title: 'This site', lines: [] }];
  assert.equal(withTranslation(credits, 'guide'), credits);
  Object.assign(language, { code: 'zh_CN', parts: ['guide'], credit: { title: 'Translation', lines: [] } });
  assert.deepEqual(withTranslation(credits, 'guide').map((c) => c.title), ['Book', 'Translation', 'This site']);
  assert.equal(withTranslation(credits, 'lexica'), credits);
  Object.assign(language, { code: null, parts: [], credit: null });
});
