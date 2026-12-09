#!/usr/bin/env node
// Locale validator (docs/I18N.md, "Completeness checks"). Used by the locale tests and by every translator before handing a language in.
//   node tools/i18n/validate.mjs de            one language
//   node tools/i18n/validate.mjs all           every language folder except en
//   add --json for machine output, --warnings to list warnings too
// ERRORS fail the build: missing/extra keys, wrong plural forms for the language, placeholder mismatch (missing, extra, misspelled), protected tokens
// that were altered, encoding problems, empty or leftover-marker texts, an unchanged English sentence, text in the wrong script, mixed zh-CN/zh-TW or
// pt-BR/pt-PT vocabulary. WARNINGS are layout hints (very long texts) and "looks English" suspicions.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  areaFiles, baseKey, DEVELOPER_ONLY_AREAS, FULL_DEVELOPER_TEXT_LANGUAGES, languageFolders, LANGUAGES, loadFlat, localesRoot, placeholders, PLURAL, pluralForm,
  requiredPluralForms,
} from './lib.mjs';

const ALLOWED = JSON.parse(readFileSync(fileURLToPath(new URL('./allow-unchanged.json', import.meta.url)), 'utf8'));
const ALLOW_UNCHANGED_EVERYWHERE = new Set(ALLOWED.keys);
const allowsUnchanged = (language, key) => ALLOW_UNCHANGED_EVERYWHERE.has(key) || (ALLOWED.languages?.[language] ?? []).includes(key);

const SCRIPTS = {
  'han-simplified': /\p{Script=Han}/u,
  'han-traditional': /\p{Script=Han}/u,
  hangul: /\p{Script=Hangul}/u,
  japanese: /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u,
  thai: /\p{Script=Thai}/u,
  cyrillic: /\p{Script=Cyrillic}/u,
};
const FOREIGN_SCRIPT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Greek}]/u;

// simplified -> traditional pairs of characters that differ; a Chinese translation must not mix the two sets
const HAN_PAIRS = '个個 这這 为為 们們 开開 关關 过過 还還 时時 说說 实實 现現 项項 页頁 无無 体體 战戰 种種 给給 点點 样樣 来來 对對 应應 动動 态態 数數 据據 门門 间間 钥鑰 设設 钮鈕 选選 择擇 随隨 机機 确確 认認 错錯 误誤 检檢 档檔 终終 请請 将將 与與 从從 删刪 载載 导導 级級 继繼 续續 获獲 显顯 览覽 码碼 编編 条條 块塊 边邊 报報 变變 创創 运運 进進 达達 连連 难難 区區 复複 灵靈 灾災 术術 总總 发發 单單 备備 优優 传傳 储儲 兴興 兰蘭 内內 冲衝 决決 况況 减減 则則 动動 务務 劳勞 势勢 压壓 县縣 参參 双雙 变變 叶葉 号號 吗嗎 员員 响響 团團 围圍 图圖 场場 坏壞 声聲 处處 头頭 学學 宁寧 宝寶 审審 对對 导導 层層 岁歲 币幣 帮幫 师師 并並 开開 张張 当當 录錄 报報 择擇 护護 拥擁 挂掛 损損 换換 摇搖 敌敵 无無 旧舊 显顯 暂暫 术術 机機 杀殺 条條 构構 查查 标標 样樣 栏欄 档檔 检檢 欢歡 毕畢 気氣 汇匯 泪淚 温溫 满滿 灭滅 爱愛 状狀 独獨 猎獵 画畫 监監 盖蓋 离離 积積 稳穩 窗窗 类類 红紅 级級 约約 纪紀 线線 组組 结結 绝絕 统統 维維 网網 罗羅 习習 联聯 肤膚 胜勝 脑腦 节節 范範 荐薦 萨薩 号號 补補 视視 览覽 触觸 订訂 计計 记記 设設 访訪 证證 评評 识識 译譯 试試 话話 该該 详詳 语語 误誤 读讀 调調 负負 败敗 货貨 质質 购購 资資 赛賽 转轉 轻輕 载載 较較 辅輔 输輸 边邊 迁遷 选選 钟鐘 钱錢 铁鐵 银銀 锁鎖 错錯 键鍵 镜鏡 长長 闭閉 问問 队隊 阶階 际際 随隨 隐隱 难難 预預 领領 题題 风風 飞飛 馆館 验驗 骨骨 鱼魚 鸟鳥 黄黃 齐齊'.split(/\s+/u);
const SIMPLIFIED_ONLY = new Set(HAN_PAIRS.filter((pair) => pair.length === 2 && pair[0] !== pair[1]).map((pair) => pair[0]));
const TRADITIONAL_ONLY = new Set(HAN_PAIRS.filter((pair) => pair.length === 2 && pair[0] !== pair[1]).map((pair) => pair[1]));
// words that mark the OTHER Portuguese
const BRAZILIAN_ONLY = /(?<![\p{L}])(arquivos?|telas?|salvar|usuários?|aplicativos?|baixar|deletar|compartilh\p{L}*|equipes?|mouse|você)(?![\p{L}])/iu;
const EUROPEAN_ONLY = /(?<![\p{L}])(ficheiros?|ecrã|ecrãs|utilizadores?|descarregar|partilh\p{L}*|equipas?|rato|palavra-passe)(?![\p{L}])/iu;
const ENGLISH_WORDS = /(?<![\p{L}])(the|this|that|your|with|from|you|are|will|and|not|have|has|can|could|please)(?![\p{L}])/giu;

// Where text is short by design (docs/I18N_STYLE_GUIDE.md, section 6). Warnings, not errors: the layout sweep (tools/i18n/qa) has the last word.
const WIDE_SCRIPTS = new Set(['han-simplified', 'han-traditional', 'japanese', 'hangul']);
const BUDGETS = [
  { match: /^app\.tabs\.(items|combat|transitions|world|keys|extras)$/u, chars: 20, wide: 9, word: 15, what: 'settings tab (six tabs on one line)' },
  { match: /^app\.nav\.(game|saved|transfer|settings|about)$/u, chars: 18, wide: 8, word: 15, what: 'navigation entry' },
  { match: /^app\.run\.(randomize|apply|randomizeAgain|restore|restoreShared)$/u, chars: 26, wide: 12, what: 'button' },
  { match: /^app\.phase\./u, chars: 28, wide: 14, what: 'phase chip' },
  { match: /^common\.chips\./u, chars: 14, wide: 6, word: 13, what: 'chip' },
];

/** Things that must reach the translation exactly as written (docs/I18N.md, "Never translated"). */
export const protectedTokens = (text) => {
  const found = new Set();
  const add = (regex, clean = (value) => value) => { for (const match of String(text).matchAll(regex)) found.add(clean(match[0])); };
  add(/DS1TR1-[A-Za-z0-9.\-]*/gu, (value) => value.replace(/[.\-]+$/u, ''));
  add(/\bds1tr-[a-z0-9-]+/gu);
  add(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/gu);
  add(/https?:\/\/[^\s)'"<>]+/gu, (value) => value.replace(/[.,;:]+$/u, ''));
  add(/\b[\w-]+\.(?:exe|json|txt|md|dll|bnd|dcx|log|zip|bak|msgbnd|yml)\b/giu);
  // Keyboard keys (Ctrl+C) are not protected: a translation uses the label printed on the keyboards of its language (German: Strg+C).
  for (const name of ['DS1 Multi Randomizer', 'Dark Souls Remastered', 'FogHost', 'DsrDataTool', 'FogMod', 'Steam', 'Windows', 'GitHub', 'Nexus Mods']) if (String(text).includes(name)) found.add(name);
  return [...found];
};
const stripTokens = (text) => {
  let rest = String(text).replace(/\{\{\s*[\w.]+\s*\}\}/gu, ' ');
  for (const token of protectedTokens(text)) rest = rest.split(token).join(' ');
  return rest;
};

export function validateLanguage(language, { englishFlat, localeFlat } = {}) {
  const issues = [];
  const error = (key, message) => issues.push({ level: 'error', key, message });
  const warn = (key, message) => issues.push({ level: 'warn', key, message });
  const meta = LANGUAGES.find((entry) => entry.code === language);
  if (!meta) { error('-', `${language} is not in the product language list (src/i18n/languages.ts)`); return issues; }
  const en = englishFlat ?? loadFlat('en');
  const flat = localeFlat ?? loadFlat(language);
  const needsDeveloperText = FULL_DEVELOPER_TEXT_LANGUAGES.includes(language);
  const included = (key) => needsDeveloperText || !DEVELOPER_ONLY_AREAS.includes(key.split('.')[0]);

  // files / areas
  const enAreas = new Set(areaFiles('en').map((name) => name.replace(/\.json$/u, '')));
  const areas = new Set(areaFiles(language).map((name) => name.replace(/\.json$/u, '')));
  for (const area of enAreas) if (!areas.has(area) && (needsDeveloperText || !DEVELOPER_ONLY_AREAS.includes(area))) error(`${area}.json`, 'area file is missing');
  for (const area of areas) if (!enAreas.has(area)) error(`${area}.json`, 'area file does not exist in English');

  // keys, with plural forms collapsed to one key
  const enBases = new Map(); // base -> { plural: bool, forms: Map(form -> text) }
  for (const [key, text] of Object.entries(en)) {
    if (!included(key)) continue;
    const base = baseKey(key);
    const entry = enBases.get(base) ?? { plural: false, forms: new Map() };
    if (PLURAL.test(key)) entry.plural = true;
    entry.forms.set(pluralForm(key) ?? '', text); enBases.set(base, entry);
  }
  const localeBases = new Map();
  for (const [key, text] of Object.entries(flat)) {
    if (!included(key)) continue;
    const base = baseKey(key);
    const entry = localeBases.get(base) ?? { plural: false, forms: new Map() };
    if (PLURAL.test(key)) entry.plural = true;
    entry.forms.set(pluralForm(key) ?? '', text); localeBases.set(base, entry);
  }
  for (const base of enBases.keys()) if (!localeBases.has(base)) error(base, 'key is missing');
  for (const base of localeBases.keys()) if (!enBases.has(base)) error(base, 'key does not exist in English');

  const required = requiredPluralForms(language);
  for (const [base, source] of enBases) {
    const target = localeBases.get(base);
    if (!target) continue;
    if (source.plural !== target.plural) { error(base, source.plural ? 'English has plural forms here, the translation has a single text' : 'the translation has plural forms, English has a single text'); continue; }
    if (source.plural) {
      const have = [...target.forms.keys()].sort();
      for (const form of required) if (!have.includes(form)) error(base, `plural form _${form} is missing (${language} needs ${required.join(', ')})`);
      for (const form of have) if (!required.includes(form)) error(base, `plural form _${form} is not used by ${language} (needs ${required.join(', ')})`);
    }
    // placeholders: the union of the group must match; every text uses only variables of the group; _other keeps {{count}} when English does
    const sourceVars = new Set([...source.forms.values()].flatMap(placeholders));
    const targetVars = new Set([...target.forms.values()].flatMap(placeholders));
    for (const name of sourceVars) if (!targetVars.has(name)) error(base, `placeholder {{${name}}} is missing`);
    for (const name of targetVars) if (!sourceVars.has(name)) error(base, `unknown placeholder {{${name}}} (a typo? English uses ${[...sourceVars].map((v) => `{{${v}}}`).join(', ') || 'none'})`);
    if (!source.plural) {
      const a = placeholders(source.forms.get('')).join(','); const b = placeholders(target.forms.get('') ?? '').join(',');
      if (a !== b) error(base, `placeholders differ: English [${a}] translation [${b}]`);
    } else if (source.forms.has('other') && placeholders(source.forms.get('other')).includes('count') && target.forms.has('other') && !placeholders(target.forms.get('other')).includes('count')) {
      error(base, 'the _other form has lost {{count}}');
    }
    // per-text checks
    for (const [form, text] of target.forms) {
      const key = form ? `${base}_${form}` : base;
      const sourceText = source.forms.get(form) ?? source.forms.get('other') ?? source.forms.get('') ?? '';
      if (typeof text !== 'string') { error(key, 'value is not a string'); continue; }
      if (text.trim() === '') { error(key, 'empty text'); continue; }
      // TODO / TBD only as upper-case words: "todo" and "método" are ordinary Portuguese and Spanish words
      if (/\[(PL|EN|TODO|TBD|XX)\]|lorem ipsum/iu.test(text) || /(?<!\p{L})(TODO|TBD)(?!\p{L})/u.test(text)) error(key, 'leftover marker (TODO / [XX] / lorem ipsum)');
      if (/�/u.test(text)) error(key, 'contains U+FFFD (broken encoding)');
      if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(text)) error(key, 'contains a control character');
      if (/(^\s|\s$)/u.test(text) !== /(^\s|\s$)/u.test(sourceText)) warn(key, 'leading/trailing space differs from English');
      if ((text.match(/\n/gu) ?? []).length !== (sourceText.match(/\n/gu) ?? []).length) warn(key, 'number of line breaks differs from English');
      if (/\{[^{}]+\}(?!\})|(?<!\{)\{\{[^{}]*$|%[sd]/u.test(text.replace(/\{\{[^{}]*\}\}/gu, ''))) error(key, 'a stray brace or printf placeholder: use {{name}} only');
      for (const token of protectedTokens(sourceText)) if (!text.includes(token)) error(key, `protected text was changed or dropped: ${token}`);
      const meaningful = stripTokens(sourceText).replace(/[^\p{L}]/gu, '');
      if (meaningful.length >= 12 && text === sourceText && language !== 'en' && !allowsUnchanged(language, base)) error(key, 'identical to the English text (untranslated)');
      if (language !== 'en' && meaningful.length >= 40) {
        const words = new Set((stripTokens(text).match(ENGLISH_WORDS) ?? []).map((word) => word.toLowerCase()));
        if (words.size >= 3 && !['en'].includes(language)) warn(key, `looks partly English (${[...words].join(', ')})`);
      }
      // script and vocabulary
      const letters = stripTokens(text);
      const expected = SCRIPTS[meta.script];
      if (expected && meaningful.length >= 8 && text !== sourceText && !expected.test(letters)) error(key, `contains none of the expected ${meta.script} characters`);
      if (!expected && language !== 'en' && FOREIGN_SCRIPT.test(letters)) error(key, 'contains characters of a different script');
      if (meta.script === 'han-simplified' || meta.script === 'han-traditional') {
        const bad = [...letters].filter((ch) => (meta.script === 'han-traditional' ? SIMPLIFIED_ONLY : TRADITIONAL_ONLY).has(ch));
        if (bad.length) error(key, `${meta.script === 'han-traditional' ? 'simplified' : 'traditional'} characters in a ${language} text: ${[...new Set(bad)].join('')}`);
      }
      if (language === 'uk' && /[ыэъёЫЭЪЁ]/u.test(text)) error(key, 'Russian-only letters in Ukrainian text (ы э ъ ё)');
      if (language === 'pt-PT' && BRAZILIAN_ONLY.test(text)) error(key, `Brazilian vocabulary in pt-PT: ${text.match(BRAZILIAN_ONLY)[0]}`);
      if (language === 'pt-BR' && EUROPEAN_ONLY.test(text)) error(key, `European Portuguese vocabulary in pt-BR: ${text.match(EUROPEAN_ONLY)[0]}`);
      // length budgets of the short places (tabs, navigation, buttons, chips): the longest single word matters too, compounds do not wrap
      const budget = BUDGETS.find((entry) => entry.match.test(base));
      if (budget) {
        const limit = WIDE_SCRIPTS.has(meta.script) ? budget.wide : budget.chars;
        if ([...text].length > limit) warn(key, `longer than the ${budget.what} budget: ${[...text].length} characters, budget ${limit}`);
        const longestWord = Math.max(...text.split(/\s+/u).map((word) => [...word].length));
        if (budget.word && !WIDE_SCRIPTS.has(meta.script) && meta.script !== 'thai' && longestWord > budget.word) warn(key, `a single word of ${longestWord} characters in a ${budget.what} (budget ${budget.word}): it cannot wrap`);
      }
      // layout hint: much longer than English (CJK and Thai are compared by character count, so they are usually shorter)
      if (sourceText.length >= 24 && text.length > sourceText.length * 1.9 + 12) warn(key, `very long: ${text.length} characters against ${sourceText.length} in English`);
    }
  }

  // file hygiene: UTF-8 without BOM, the area files parse
  for (const name of areaFiles(language)) {
    const bytes = readFileSync(path.join(localesRoot, language, name));
    if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) error(name, 'has a UTF-8 byte-order mark');
    try { new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { error(name, 'is not valid UTF-8'); }
  }
  return issues;
}

// ---- CLI ---------------------------------------------------------------------------------------------------------------------------------
if (import.meta.url === `file://${process.argv[1].replace(/\\/gu, '/')}` || process.argv[1]?.endsWith('validate.mjs')) {
  const args = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
  const asJson = process.argv.includes('--json');
  const showWarnings = process.argv.includes('--warnings');
  const targets = args[0] === 'all' || args.length === 0 ? languageFolders().filter((name) => name !== 'en') : args;
  const englishFlat = loadFlat('en');
  let failed = 0;
  const all = {};
  for (const language of targets) {
    const issues = validateLanguage(language, { englishFlat });
    all[language] = issues;
    const errors = issues.filter((issue) => issue.level === 'error');
    if (errors.length) failed += 1;
    if (!asJson) {
      console.log(`${language}: ${errors.length === 0 ? 'OK' : `${errors.length} error(s)`}, ${issues.length - errors.length} warning(s)`);
      for (const issue of issues) if (issue.level === 'error' || showWarnings) console.log(`  ${issue.level === 'error' ? 'ERROR' : 'warn '} ${issue.key}: ${issue.message}`);
    }
  }
  if (asJson) console.log(JSON.stringify(all, null, 1));
  process.exitCode = failed ? 1 : 0;
}
