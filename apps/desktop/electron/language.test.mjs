import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { LANGUAGE_CODES, LANGUAGE_SETTINGS, languageFromLocale, languageFromSystem, mainMessage, MAIN_MESSAGE_TABLES, normalizeLanguageSetting, resolveLanguage } from '../dist-electron/language.js';
import { migrateSettings } from '../dist-electron/settings.js';
import { buildGeneratedSource, generatedPath } from '../../../tools/i18n/sync-main-messages.mjs';
import { LANGUAGES } from '../src/i18n/languages.ts';

const here = path.dirname(fileURLToPath(import.meta.url));

test('the main process knows exactly the product languages, in the product order (the renderer list is the other copy of it)', () => {
  assert.deepEqual([...LANGUAGE_CODES], LANGUAGES.map((entry) => entry.code));
  assert.deepEqual([...LANGUAGE_SETTINGS], ['auto', ...LANGUAGES.map((entry) => entry.code)]);
  assert.equal(LANGUAGE_CODES.length, 24);
  for (const dropped of ['ru', 'ar', 'uk-UA', 'zh', 'pt', 'nb', 'en-GB']) assert.ok(!LANGUAGE_CODES.includes(dropped), `${dropped} is not a language code of the product`);
});

test('Auto follows the operating system: every language tag maps to its translation', () => {
  const table = {
    en: ['en', 'en-US', 'en-GB', 'EN', 'en_AU'], es: ['es', 'es-ES', 'es-MX', 'es-419', 'es_AR'], tr: ['tr', 'tr-TR'], de: ['de', 'de-DE', 'de-AT', 'de-CH'], ko: ['ko', 'ko-KR'],
    pl: ['pl', 'pl-PL', 'pl_PL', 'PL', 'pl-Latn-PL'], fr: ['fr', 'fr-FR', 'fr-CA', 'fr-BE'], it: ['it', 'it-IT', 'it-CH'], uk: ['uk', 'uk-UA'], ja: ['ja', 'ja-JP'], cs: ['cs', 'cs-CZ'],
    th: ['th', 'th-TH'], sv: ['sv', 'sv-SE', 'sv-FI'], fi: ['fi', 'fi-FI'], hu: ['hu', 'hu-HU'], nl: ['nl', 'nl-NL', 'nl-BE'], vi: ['vi', 'vi-VN'], ro: ['ro', 'ro-RO', 'ro-MD'], da: ['da', 'da-DK'],
    'zh-CN': ['zh', 'zh-CN', 'zh-SG', 'zh-Hans', 'zh-Hans-CN', 'zh-Hans-SG', 'zh-CHS', 'zh_CN'], 'zh-TW': ['zh-TW', 'zh-HK', 'zh-MO', 'zh-Hant', 'zh-Hant-TW', 'zh-Hant-HK', 'zh-CHT', 'zh-Hant-CN'],
    'pt-BR': ['pt', 'pt-BR', 'PT-br', 'pt-Latn-BR', 'pt_BR', 'pt-US', 'pt-CA'], 'pt-PT': ['pt-PT', 'pt_PT', 'pt-AO', 'pt-MZ', 'pt-CV', 'pt-Latn-PT'], no: ['no', 'nb', 'nn', 'nb-NO', 'nn-NO', 'no-NO', 'nob', 'nno'],
  };
  for (const [expected, locales] of Object.entries(table)) for (const locale of locales) assert.equal(resolveLanguage('auto', [locale]), expected, locale);
  assert.deepEqual(Object.keys(table).sort(), [...LANGUAGE_CODES].sort(), 'every product language is covered by the table');
});

test('Auto: unsupported and malformed locales give English', () => {
  for (const locale of ['ru-RU', 'ru', 'ar-SA', 'ar', 'he-IL', 'el-GR', 'ca-ES', 'id-ID', 'fil-PH', '', 'x', null, undefined, 7, 'de DE', '!!', '-de']) assert.equal(resolveLanguage('auto', [locale]), 'en', String(locale));
  assert.equal(resolveLanguage('auto', []), 'en');
  assert.equal(resolveLanguage(undefined, ['pl-PL']), 'pl', 'no saved choice means Auto');
  assert.equal(languageFromLocale('ru-RU'), null);
});

test('the first supported system language wins; unsupported ones before it are skipped', () => {
  assert.equal(languageFromSystem(['ru-RU', 'de-DE', 'en-US']), 'de');
  assert.equal(languageFromSystem(['ar-SA', 'pl-PL', 'en-US']), 'pl');
  assert.equal(languageFromSystem(['en-US', 'pl-PL']), 'en');
  assert.equal(languageFromSystem(['zh-Hant-TW', 'zh-Hans-CN']), 'zh-TW');
});

test('a saved explicit choice always wins over the system language, for every language', () => {
  for (const code of LANGUAGE_CODES) {
    assert.equal(resolveLanguage(code, ['pl-PL']), code);
    assert.equal(resolveLanguage(code, ['ja-JP', 'en-US']), code);
    assert.equal(resolveLanguage(code, []), code);
  }
});

test('the language setting is validated and persisted without touching other settings; the old en and pl settings stay valid', () => {
  for (const code of LANGUAGE_CODES) {
    assert.equal(normalizeLanguageSetting(code), code);
    assert.deepEqual(migrateSettings({ language: code }), { settings: { language: code }, changed: false }, code);
  }
  assert.equal(normalizeLanguageSetting('auto'), 'auto');
  for (const bad of ['ru', 'ar', 'de-DE', 'zh', 'pt', 'nb', 'xx', 'PL', 5, null, undefined, {}]) assert.equal(normalizeLanguageSetting(bad), null, String(bad));
  assert.deepEqual(migrateSettings({ gamePath: 'D:\Games\DSR', language: 'pl' }), { settings: { gamePath: 'D:\Games\DSR', language: 'pl' }, changed: false });
  assert.deepEqual(migrateSettings({ gamePath: 'D:\Games\DSR', language: 'zh-TW' }), { settings: { gamePath: 'D:\Games\DSR', language: 'zh-TW' }, changed: false });
  assert.deepEqual(migrateSettings({ language: 'xx' }), { settings: {}, changed: true }, 'an unknown language is dropped');
  assert.deepEqual(migrateSettings({ language: 'ru' }), { settings: {}, changed: true }, 'Russian is not a product language');
  assert.deepEqual(migrateSettings({ language: 'auto' }), { settings: {}, changed: true }, 'Auto is stored as no value');
});

test('Skill Issue Mode is a validated local setting that defaults off and persists without affecting world settings', () => {
  assert.deepEqual(migrateSettings({}), { settings: {}, changed: false });
  assert.deepEqual(migrateSettings({ skillIssueMode: true }), { settings: { skillIssueMode: true }, changed: false });
  assert.deepEqual(migrateSettings({ skillIssueMode: false }), { settings: { skillIssueMode: false }, changed: false });
  assert.deepEqual(migrateSettings({ skillIssueMode: 'yes' }), { settings: {}, changed: true });
});

test('the main process messages exist for the languages that have a main.json, with the same variables as English', () => {
  const english = MAIN_MESSAGE_TABLES.en;
  const variables = (text) => [...text.matchAll(/\{\{(\w+)\}\}/gu)].map((match) => match[1]).sort();
  const tables = Object.entries(MAIN_MESSAGE_TABLES);
  assert.ok(tables.length >= 2);
  for (const [code, table] of tables) {
    assert.ok(LANGUAGE_CODES.includes(code), `${code} is a product language`);
    assert.deepEqual(Object.keys(table), Object.keys(english), `${code}: same keys in the same order`);
    for (const key of Object.keys(english)) {
      assert.ok(table[key].trim() !== '', `${code}.${key}`);
      assert.deepEqual(variables(table[key]), variables(english[key]), `${code}.${key}`);
    }
  }
  assert.equal(mainMessage('pl', 'backendExited', { code: 3 }), 'Silnik zakończył pracę z kodem 3.');
  assert.equal(mainMessage('en', 'backendExited', { code: 3 }), 'Backend exited with code 3.');
  assert.equal(mainMessage('en', 'backendCannotStart', { reason: 'ENOENT' }), 'Cannot start backend: ENOENT');
});

test('all 24 languages have a main-process table (native dialogs and startup errors are translated everywhere)', () => {
  assert.deepEqual(LANGUAGE_CODES.filter((code) => !(code in MAIN_MESSAGE_TABLES)), []);
  assert.equal(Object.keys(MAIN_MESSAGE_TABLES).length, 24);
});

test('a language without a main-process table shows the English text (never nothing)', () => {
  const missing = LANGUAGE_CODES.find((code) => !(code in MAIN_MESSAGE_TABLES));
  if (missing) assert.equal(mainMessage(missing, 'saveFileTitle'), MAIN_MESSAGE_TABLES.en.saveFileTitle);
  else assert.ok(true, 'every language has a table');
});

test('electron/mainMessages.generated.ts is in sync with src/locales/<code>/main.json (run tools/i18n/sync-main-messages.mjs)', () => {
  assert.ok(existsSync(generatedPath));
  assert.equal(readFileSync(generatedPath, 'utf8').replace(/\r\n/gu, '\n'), buildGeneratedSource());
  assert.ok(path.relative(here, generatedPath).replace(/\\/gu, '/') === 'mainMessages.generated.ts');
});
