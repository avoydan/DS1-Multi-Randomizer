import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import i18next from 'i18next';
import { validateLanguage } from '../../../../tools/i18n/validate.mjs';
import { areaFiles, flatten, languageFolders, loadFlat, requiredPluralForms } from '../../../../tools/i18n/lib.mjs';
import { DEVELOPER_ONLY_AREAS, FULL_DEVELOPER_TEXT_LANGUAGES, LANGUAGES, MAIN_PROCESS_AREAS } from './languages.ts';

// Localization completeness (docs/I18N.md). English (locales/en) is the canonical source. Every language folder that exists must be complete and
// clean (tools/i18n/validate.mjs is the single definition of "complete": same keys, no extras, plural forms the language needs, identical
// {{placeholders}}, protected tokens untouched, UTF-8, right script, no untranslated English sentence). The product requires all 24 languages
// (tests below), English is the fallback, and the language never reaches generation.
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'locales');
const sourceDirectory = path.join(root, '..');
const load = (language) => Object.fromEntries(readdirSync(path.join(root, language)).filter((name) => name.endsWith('.json')).sort()
  .map((name) => [name.replace(/\.json$/u, ''), JSON.parse(readFileSync(path.join(root, language, name), 'utf8'))]));
const en = load('en');
const pl = load('pl');
const present = languageFolders().filter((code) => code !== 'en');
const PLURAL = /_(zero|one|two|few|many|other)$/u;
const base = (key) => key.replace(PLURAL, '');
const variables = (text) => [...String(text).matchAll(/\{\{\s*([\w.]+)\s*\}\}/gu)].map((match) => match[1]).sort();
const enFlat = flatten(en);
const codes = LANGUAGES.map((entry) => entry.code);

test('the product languages are exactly the 24 agreed ones, in the agreed order, with their own names (no Russian, no Arabic)', () => {
  assert.deepEqual(codes, ['en', 'es', 'zh-CN', 'pt-BR', 'tr', 'de', 'ko', 'pl', 'fr', 'zh-TW', 'it', 'uk', 'ja', 'cs', 'th', 'pt-PT', 'sv', 'fi', 'hu', 'no', 'nl', 'vi', 'ro', 'da']);
  assert.deepEqual(LANGUAGES.map((entry) => entry.endonym), [
    'English', 'Español', '简体中文', 'Português (Brasil)', 'Türkçe', 'Deutsch', '한국어', 'Polski', 'Français', '繁體中文', 'Italiano', 'Українська', '日本語',
    'Čeština', 'ไทย', 'Português (Portugal)', 'Svenska', 'Suomi', 'Magyar', 'Norsk', 'Nederlands', 'Tiếng Việt', 'Română', 'Dansk',
  ]);
  for (const entry of LANGUAGES) assert.doesNotThrow(() => new Intl.PluralRules(entry.intl), `${entry.code} has a valid Intl tag`);
  assert.equal(new Set(codes).size, codes.length);
});

test('no locale folder exists that is not a product language (a stray ru or ar folder must not ship)', () => {
  assert.deepEqual(languageFolders().filter((code) => !codes.includes(code)), []);
});

test('all 24 product languages ship: every one has a folder, covers 100% of the English keys (plural forms by its own rules) and has no extra key', () => {
  assert.deepEqual(codes.filter((code) => !languageFolders().includes(code)), [], 'a product language has no locale folder');
  assert.equal(codes.length, 24);
  const reachable = (code) => {
    const target = flatten(loadFlat(code));
    const source = flatten(loadFlat('en'));
    const baseKeys = (flat) => new Set(Object.keys(flat).map(base));
    const wanted = [...baseKeys(source)].filter((key) => FULL_DEVELOPER_TEXT_LANGUAGES.includes(code) || !key.startsWith('smoke.'));
    return { missing: wanted.filter((key) => !baseKeys(target).has(key)), extra: [...baseKeys(target)].filter((key) => !baseKeys(source).has(key)) };
  };
  for (const code of codes.filter((entry) => entry !== 'en')) assert.deepEqual(reachable(code), { missing: [], extra: [] }, `${code} coverage`);
});

test('English is complete in itself: no empty text, no marker, every text a string', () => {
  for (const [key, text] of Object.entries(enFlat)) {
    assert.ok(typeof text === 'string' && text.trim() !== '', `en:${key} is empty`);
    assert.ok(!/\[(PL|EN|TODO)\]/u.test(text), `en:${key} is a placeholder`);
  }
});

for (const code of present) {
  test(`${code}: complete and clean (keys, plural forms, placeholders, protected text, encoding, script)`, () => {
    const errors = validateLanguage(code).filter((issue) => issue.level === 'error');
    assert.deepEqual(errors.map((issue) => `${issue.key}: ${issue.message}`), []);
  });
}

test('every language provides every area; the developer-only test-panel texts exist for English and Polish only and fall back to English elsewhere', () => {
  const enAreas = areaFiles('en').map((name) => name.replace(/\.json$/u, ''));
  for (const code of present) {
    const areas = areaFiles(code).map((name) => name.replace(/\.json$/u, ''));
    const expected = enAreas.filter((area) => FULL_DEVELOPER_TEXT_LANGUAGES.includes(code) || !DEVELOPER_ONLY_AREAS.includes(area));
    assert.deepEqual(areas, expected, `${code} areas`);
  }
  assert.deepEqual([...DEVELOPER_ONLY_AREAS], ['smoke']);
  assert.deepEqual([...FULL_DEVELOPER_TEXT_LANGUAGES], ['en', 'pl']);
  for (const code of present.filter((entry) => !FULL_DEVELOPER_TEXT_LANGUAGES.includes(entry))) assert.ok(!existsSync(path.join(root, code, 'smoke.json')), `${code} has no smoke.json`);
  assert.deepEqual([...MAIN_PROCESS_AREAS], ['main']);
});

test('the area files are plain UTF-8 without a byte-order mark and without replacement characters', () => {
  for (const code of ['en', ...present]) {
    for (const name of areaFiles(code)) {
      const bytes = readFileSync(path.join(root, code, name));
      assert.ok(!(bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf), `${code}/${name} has a BOM`);
      assert.doesNotThrow(() => new TextDecoder('utf-8', { fatal: true }).decode(bytes), `${code}/${name} is UTF-8`);
      assert.ok(!bytes.toString('utf8').includes('�'), `${code}/${name} contains U+FFFD`);
    }
  }
});

test('the translations carry no update-checker strings (the in-app update check was removed)', () => {
  for (const code of ['en', ...present]) assert.equal(load(code).app.update, undefined, code);
});

test('the local game convenience (Skill Issue Mode) is translated and the removed free-cursor texts are gone', () => {
  assert.equal(en.app.views.settings.gameConveniencesTitle, 'Game conveniences');
  assert.equal(pl.app.views.settings.gameConveniencesTitle, 'Udogodnienia gry');
  for (const code of ['en', ...present]) {
    const settings = load(code).app.views.settings;
    assert.ok(settings.skillIssueLabel, `${code}: skillIssueLabel`);
    assert.equal(Object.keys(settings).filter((key) => /cursor/iu.test(key)).length, 0, `${code}: no free-cursor string is left`);
  }
});

test('plural forms are complete for every language: exactly the categories its plural rules use for whole numbers', () => {
  for (const entry of LANGUAGES) {
    if (entry.code !== 'en' && !present.includes(entry.code)) continue;
    const flat = flatten(load(entry.code));
    const forms = new Map();
    for (const key of Object.keys(flat)) if (PLURAL.test(key)) forms.set(base(key), [...(forms.get(base(key)) ?? []), key.match(PLURAL)[1]]);
    const required = requiredPluralForms(entry.code);
    for (const [name, have] of forms) assert.deepEqual([...have].sort(), required, `${entry.code} ${name}`);
  }
  assert.deepEqual(requiredPluralForms('en'), ['one', 'other']);
  assert.deepEqual(requiredPluralForms('pl'), ['few', 'many', 'one', 'other']);
  assert.deepEqual(requiredPluralForms('uk'), ['few', 'many', 'one', 'other']);
  assert.deepEqual(requiredPluralForms('cs'), ['few', 'one', 'other']);
  assert.deepEqual(requiredPluralForms('ro'), ['few', 'one', 'other']);
  assert.deepEqual(requiredPluralForms('ja'), ['other']);
  assert.deepEqual(requiredPluralForms('zh-CN'), ['other']);
});

const bundleOf = () => {
  const resources = {};
  for (const code of ['en', ...present]) resources[code] = { translation: load(code) };
  return resources;
};
const make = async (language, resources) => {
  const instance = i18next.createInstance();
  await instance.init({ resources, lng: language, fallbackLng: 'en', supportedLngs: codes, load: 'currentOnly', defaultNS: 'translation', interpolation: { escapeValue: false }, returnNull: false });
  return instance;
};

test('English is the fallback: a key missing in a language shows the English text, never the key', async () => {
  const resources = bundleOf();
  const broken = structuredClone(resources.pl.translation);
  delete broken.common.copied;
  const instance = await make('pl', { en: resources.en, pl: { translation: broken } });
  assert.equal(instance.t('common.copied'), en.common.copied);
  assert.equal(instance.t('common.cancel'), pl.common.cancel);
  assert.notEqual(instance.t('common.cancel'), instance.t('common.copied'));
  // a developer-only text of a language that has none shows the English text
  const english = await make('en', resources);
  for (const code of present.filter((entry) => !FULL_DEVELOPER_TEXT_LANGUAGES.includes(entry))) {
    assert.equal((await make(code, resources)).t('smoke.estimateSeconds', { count: 5 }), english.t('smoke.estimateSeconds', { count: 5 }), code);
  }
});

test('every plural text resolves for every language and every count (no raw key, {{count}} always filled in)', async () => {
  const resources = bundleOf();
  const plural = [...new Set(Object.keys(enFlat).filter((key) => PLURAL.test(key)).map(base))].filter((key) => !DEVELOPER_ONLY_AREAS.includes(key.split('.')[0]));
  assert.ok(plural.length > 0);
  for (const code of ['en', ...present]) {
    const instance = await make(code, resources);
    for (const key of plural) {
      for (const count of [0, 1, 2, 3, 4, 5, 11, 12, 21, 22, 25, 100, 101]) {
        const text = instance.t(key, { count });
        assert.ok(typeof text === 'string' && text !== key && !text.includes('{{count}}'), `${code}: ${key} (${count}) -> ${text}`);
      }
    }
  }
});

test('plurals follow the language: Polish has one/few/many/other, English one/other', async () => {
  const resources = bundleOf();
  const polish = await make('pl', resources);
  const english = await make('en', resources);
  assert.equal(polish.t('pool.slots', { count: 1 }), '1 slot');
  assert.equal(polish.t('pool.slots', { count: 3 }), '3 sloty');
  assert.equal(polish.t('pool.slots', { count: 5 }), '5 slotów');
  assert.equal(polish.t('pool.slots', { count: 22 }), '22 sloty');
  assert.equal(english.t('pool.slots', { count: 1 }), '1 slot');
  assert.equal(english.t('pool.slots', { count: 3 }), '3 slots');
});

test('interpolation works and does not escape paths', async () => {
  const resources = bundleOf();
  const polish = await make('pl', resources);
  assert.equal(polish.t('game.useCopy', { path: 'D:\\Games\\DSR' }), 'Użyj kopii w D:\\Games\\DSR');
  for (const code of ['en', ...present]) {
    const instance = await make(code, resources);
    const text = instance.t('game.useCopy', { path: 'D:\\Games\\DSR' });
    assert.ok(text.includes('D:\\Games\\DSR') && !text.includes('{{'), `${code}: ${text}`);
  }
});

test('every backend error code has a translation in every language, so no code ever shows its English text elsewhere', () => {
  const errorCodes = Object.keys(en.errors.codes);
  for (const code of present) assert.deepEqual(Object.keys(load(code).errors.codes).sort(), [...errorCodes].sort(), code);
  for (const required of ['GAME_INVALID', 'FOG_KEY_CONFLICT', 'PACKAGE_TAMPERED', 'CHECKSUM', 'ACTIVATION_INTERRUPTED', 'RETIRED_PROFILE', 'WORLD_DATA_RECONSTRUCTION_FAILED', 'FOG_RETRIES_EXHAUSTED']) assert.ok(errorCodes.includes(required), required);
});

test('every code the backend turns into its own plain message is translated, and the backend wording is the English text', () => {
  const source = readFileSync(path.join(root, '..', '..', '..', 'backend', 'src', 'core', 'userMessages.ts'), 'utf8');
  const exact = [...source.matchAll(/^ {2}([A-Z][A-Z0-9_]+): '(.*)',$/gmu)].map((match) => [match[1], match[2].split(String.fromCharCode(92) + "'").join("'")]);
  assert.ok(exact.length > 40);
  for (const [code, text] of exact) {
    assert.ok(en.errors.codes[code], `${code} has an English text`);
    for (const language of present) assert.ok(load(language).errors.codes[code], `${code} has a ${language} text`);
    assert.equal(en.errors.codes[code], text, `${code}: the English resource is the backend message`);
  }
});

test('the DLC switch has its words in every language and does not claim to be unimplemented', () => {
  for (const code of ['en', ...present]) {
    const resources = load(code);
    const texts = { ...resources.help.settings.output.dlc, label: resources.settings.output.dlc.label, reason: resources.help.reasons.dlcWithFog };
    for (const key of ['label', 'short', 'what', 'affects', 'limits', 'reason']) assert.ok(texts[key] && texts[key].length > 3, `${code}: ${key}`);
    assert.doesNotMatch(Object.values(texts).join(' '), /not implemented|nie jest zaimplementowane/iu);
    assert.ok(resources.common.chips.dlc && resources.hints.summary.dlc, code);
  }
  assert.equal(en.settings.output.dlc.label, 'Include DLC content');
  assert.equal(pl.settings.output.dlc.label, 'Uwzględnij zawartość DLC');
  assert.match(en.help.settings.output.dlc.short, /^Includes DLC areas, enemies, bosses and items in randomization/u);
});

test('every validator sentence a person can meet has a translation in every language, with the variables it carries', async () => {
  const { PROBLEM_KEYS, problemKey } = await import('@ds1tr/contracts');
  for (const key of PROBLEM_KEYS) {
    assert.ok(en.errors.problems[key], `English: ${key}`);
    for (const code of present) {
      const text = load(code).errors.problems[key];
      assert.ok(text, `${code}: ${key}`);
      assert.deepEqual(variables(text), variables(en.errors.problems[key]), `${code}: ${key}`);
    }
  }
  assert.deepEqual(Object.keys(en.errors.problems).sort(), [...PROBLEM_KEYS].sort());
  const samples = [
    ['Preset is not valid JSON.', 'notJson'], ['Preset must be a JSON object.', 'notObject'], ['Preset format must be "ds1tr-preset".', 'format'],
    ['Preset version must be 15 (versions 1 to 14 are migrated).', 'version'], ['preset.items.laundromat is not supported in version 12.', 'unsupportedOption'],
    ['config.items.enabled is required.', 'missingOption'], ['config.fog.enabled must be a boolean.', 'wrongType'], ['Master seed is required.', 'masterSeedRequired'],
    ['Key placement mode is invalid.', 'invalidChoice'], ['Excluding DLC content needs the fog randomizer to be off: the fog randomizer always includes the DLC areas.', 'dlcWithFog'],
    ['Enable at least one supported randomization capability.', 'nothingEnabled'], ['Race Mode + is only available with Fair item difficulty.', 'racePlusFair'],
  ];
  for (const [sentence, key] of samples) assert.equal(problemKey(sentence)?.key, key, sentence);
  assert.equal(problemKey('Something nobody wrote a translation for.'), null);
});

// A rough but useful detector for text that was left in the source instead of the resources: visible JSX text and the text attributes (title,
// placeholder, aria-label, alt, label, hint) of every screen and component, in every folder under src/.
const sourceFiles = (directory) => readdirSync(directory).flatMap((name) => {
  const full = path.join(directory, name);
  if (statSync(full).isDirectory()) return ['locales', 'i18n'].includes(name) ? [] : sourceFiles(full);
  return /\.tsx$/u.test(name) && name !== 'main.tsx' ? [full] : [];
});
test('the screens contain no untranslated literal text (visible text and title / placeholder / aria-label / alt / label / hint attributes)', () => {
  const problems = [];
  for (const file of sourceFiles(sourceDirectory)) {
    const name = path.relative(sourceDirectory, file);
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(/>([^<>{}=;()\n][^<>{}\n]*[A-Za-z]{3,}[^<>{}\n]*)</gu)) {
      const text = match[1].trim();
      // Generic type arguments and member expressions that merely look like text (`Promise<string>`, `a.size < b`).
      const looksLikeCode = /^[\w$]+\.[\w.$]+$/u.test(text) || text === 'Promise' || /&&|\|\||===|!==|=>/u.test(text);
      if (text !== '' && !/^[\s\W]*$/u.test(text) && !looksLikeCode) problems.push(`${name}: text "${text}"`);
    }
    for (const match of source.matchAll(/\b(title|placeholder|aria-label|alt|label|hint)="([^"{]*[A-Za-z]{3,}[^"]*)"/gu)) {
      problems.push(`${name}: ${match[1]}="${match[2]}"`);
    }
  }
  assert.deepEqual(problems, []);
});

test('no text on the screens is smaller than 11 px', () => {
  const css = readFileSync(path.join(root, '..', 'styles.css'), 'utf8');
  const small = [...css.matchAll(/font-size:\s*([\d.]+)(px|rem|em)/gu)]
    .map((match) => (match[2] === 'px' ? Number(match[1]) : Number(match[1]) * 16))
    .filter((pixels) => pixels < 11);
  assert.deepEqual(small, []);
});

test('the CJK, Thai and Vietnamese scripts have a font fallback stack under :lang(), and the document language follows the app language', () => {
  const css = readFileSync(path.join(root, '..', 'styles.css'), 'utf8');
  for (const [code, font] of [['zh-CN', 'Microsoft YaHei'], ['zh-TW', 'Microsoft JhengHei'], ['ja', 'Yu Gothic'], ['ko', 'Malgun Gothic'], ['th', 'Leelawadee UI'], ['vi', 'Segoe UI']]) {
    const rule = css.split('\n').find((line) => line.startsWith(`:root:lang(${code}) {`));
    assert.ok(rule, `${code} has a font rule`);
    assert.ok(rule.includes(font), `${code} names ${font}`);
    assert.ok(/sans-serif;/u.test(rule), `${code} ends in a generic family`);
  }
  const index = readFileSync(path.join(root, '..', 'i18n', 'index.ts'), 'utf8');
  assert.match(index, /document\.documentElement\.lang = language/u);
});

test('the language selector lists Automatic and then every language by its own name, in the selector order, and the endonyms are constants (not translation keys)', () => {
  const select = readFileSync(path.join(root, '..', 'LanguageSelect.tsx'), 'utf8');
  assert.match(select, /LANGUAGES_FOR_SELECTOR\.map\(\(language\) => <option key=\{language\.code\} value=\{language\.code\} lang=\{language\.code\}>\{language\.endonym\}<\/option>\)/u);
  assert.ok(select.indexOf('common.language.auto') < select.indexOf('LANGUAGES_FOR_SELECTOR.map'));
  for (const code of ['en', ...present]) {
    const common = load(code).common.language;
    assert.deepEqual(Object.keys(common).sort(), ['auto', 'label'], `${code}: only Automatic and the label are translated`);
  }
});

test('the hint export language list is the same 24 languages by their own names', () => {
  const panel = readFileSync(path.join(root, '..', 'HintSheetPanel.tsx'), 'utf8');
  assert.match(panel, /LANGUAGES_FOR_SELECTOR\.map\(\(entry\) => <option key=\{entry\.code\} value=\{entry\.code\} lang=\{entry\.code\}>\{entry\.endonym\}<\/option>\)/u);
});
