#!/usr/bin/env node
// i18n audit (docs/I18N.md, docs/I18N_AUDIT.md). Read-only: it reports, it never edits.
//   node tools/i18n/audit.mjs            human-readable report
//   node tools/i18n/audit.mjs --json     machine-readable report (counts + lists)
// It answers: how many keys per language, which keys are missing/extra (plural forms counted as ONE key), which keys are really used
// (literal AND template-built keys), which English text is hard-coded outside the resources, which texts are duplicated.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const desktop = path.join(repo, 'apps', 'desktop');
const localesRoot = path.join(desktop, 'src', 'locales');
const json = process.argv.includes('--json');

const PLURAL = /_(zero|one|two|few|many|other)$/u;
export const baseKey = (key) => key.replace(PLURAL, '');
const flatten = (value, prefix = '', out = {}) => {
  for (const [key, child] of Object.entries(value)) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (child !== null && typeof child === 'object') flatten(child, full, out); else out[full] = child;
  }
  return out;
};
export const languages = () => readdirSync(localesRoot).filter((name) => statSync(path.join(localesRoot, name)).isDirectory());
export const loadLanguage = (language) => {
  const flat = {};
  for (const file of readdirSync(path.join(localesRoot, language)).filter((name) => name.endsWith('.json')).sort()) {
    Object.assign(flat, flatten({ [file.replace(/\.json$/u, '')]: JSON.parse(readFileSync(path.join(localesRoot, language, file), 'utf8')) }));
  }
  return flat;
};
const walk = (dir, accept, out = []) => {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name === 'release' || name === 'locales') continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, accept, out); else if (accept(full)) out.push(full);
  }
  return out;
};
const isSource = (file) => /\.(ts|tsx)$/u.test(file) && !/\.test\.|\.d\.ts$/u.test(file);
const rel = (file) => path.relative(repo, file).split(path.sep).join('/');

const en = loadLanguage('en');
const enBases = new Set(Object.keys(en).map(baseKey));
const areas = [...new Set(Object.keys(en).map((key) => key.split('.')[0]))];

// ---- 1. keys per language ------------------------------------------------------------------------------------------------------------------
const perLanguage = {};
for (const language of languages()) {
  const flat = loadLanguage(language);
  const bases = new Set(Object.keys(flat).map(baseKey));
  perLanguage[language] = {
    leaves: Object.keys(flat).length,
    baseKeys: bases.size,
    missingBases: [...enBases].filter((key) => !bases.has(key)),
    extraBases: [...bases].filter((key) => !enBases.has(key)),
    forms: Object.keys(flat).filter((key) => PLURAL.test(key)).length,
  };
}

// ---- 2. which keys are used ---------------------------------------------------------------------------------------------------------------
const sourceRoots = [path.join(desktop, 'src'), path.join(desktop, 'electron'), path.join(repo, 'packages', 'contracts', 'src'), path.join(repo, 'apps', 'backend', 'src')];
const sourceFiles = sourceRoots.flatMap((root) => walk(root, isSource));
const areaPattern = areas.join('|');
const literalKey = new RegExp(`(['"\`])((?:${areaPattern})\\.[A-Za-z0-9_.\\-]+)\\1`, 'gu');
const templateKey = new RegExp('`((?:' + areaPattern + ')\\.(?:[^`$]|\\$\\{[^}]*\\})*\\$\\{(?:[^`])*?)`', 'gu');
const usedLiteral = new Set();
const dynamicPatterns = new Map();
for (const file of sourceFiles) {
  const text = readFileSync(file, 'utf8');
  for (const match of text.matchAll(literalKey)) usedLiteral.add(match[2]);
  for (const match of text.matchAll(templateKey)) {
    const source = match[1];
    const pattern = '^' + source.split(/\$\{[^}]*\}/u).map((part) => part.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')).join('[A-Za-z0-9_.\\-]+') + '$';
    const list = dynamicPatterns.get(pattern) ?? []; list.push(`${rel(file)}: \`${source}\``); dynamicPatterns.set(pattern, list);
  }
}
const dynamicRegexes = [...dynamicPatterns.keys()].map((pattern) => new RegExp(pattern, 'u'));
const isUsed = (base) => usedLiteral.has(base)
  || [...usedLiteral].some((used) => base.startsWith(`${used}.`)) // an object-valued lookup (returnObjects, a whole group)
  || dynamicRegexes.some((regex) => regex.test(base));
// the `main` area belongs to the Electron main process: its keys are used as say('key') / mainMessage(language, 'key') in apps/desktop/electron
const mainProcessSource = sourceFiles.filter((file) => file.startsWith(path.join(desktop, 'electron')) && !file.endsWith('.generated.ts')).map((file) => readFileSync(file, 'utf8')).join('\n');
const usedByMainProcess = (key) => key.startsWith('main.') && new RegExp(`\\b(?:say|mainMessage)\\([^)]*'${key.slice('main.'.length)}'`, 'u').test(mainProcessSource);
const unused = [...enBases].filter((key) => !isUsed(key) && !usedByMainProcess(key));

// ---- 3. hard-coded user-facing text ----------------------------------------------------------------------------------------------------
const hardcoded = [];
const jsxFiles = sourceFiles.filter((file) => file.endsWith('.tsx') && file.startsWith(path.join(desktop, 'src')) && !file.endsWith('main.tsx'));
for (const file of jsxFiles) {
  const source = readFileSync(file, 'utf8');
  for (const match of source.matchAll(/>([^<>{}=;()\n][^<>{}\n]*[A-Za-z]{3,}[^<>{}\n]*)</gu)) {
    const text = match[1].trim();
    const looksLikeCode = /^[\w$]+\.[\w.$]+$/u.test(text) || text === 'Promise' || /&&|\|\||===|!==|=>/u.test(text);
    if (text !== '' && !/^[\s\W]*$/u.test(text) && !looksLikeCode) hardcoded.push({ file: rel(file), kind: 'jsx-text', text });
  }
  for (const match of source.matchAll(/>\s*\{\s*(['"])([^'"{}]*[A-Za-z]{3,}[^'"{}]*)\1\s*\}\s*</gu)) hardcoded.push({ file: rel(file), kind: 'jsx-literal-expression', text: match[2] });
  for (const match of source.matchAll(/\b(title|placeholder|aria-label|aria-description|aria-roledescription|alt|label|hint)=(?:"([^"{]*[A-Za-z]{3,}[^"]*)"|\{\s*(['"`])([^'"`{}$]*[A-Za-z]{3,}[^'"`{}$]*)\3\s*\})/gu)) {
    hardcoded.push({ file: rel(file), kind: `attribute ${match[1]}`, text: match[2] ?? match[4] });
  }
}
// .ts text builders and the main process: string literals that read like sentences or labels (two words or more, letters, no code-looking content).
const sentence = /^[A-Z][a-z]+(?:[ '][A-Za-z0-9,.:()'’\-/%+]+){1,}[.!?:]?$/u;
const textBuilders = sourceFiles.filter((file) => (file.startsWith(path.join(desktop, 'src')) && file.endsWith('.ts'))
  || file.startsWith(path.join(desktop, 'electron'))).filter((file) => !file.endsWith('.generated.ts'));
const candidateLiterals = [];
for (const file of textBuilders) {
  const source = readFileSync(file, 'utf8');
  source.split(/\r?\n/u).forEach((line, index) => {
    if (/^\s*(\/\/|\*|\/\*)/u.test(line) || /\bimport\b|\bfrom '/u.test(line) || /\bt\(\s*['"`]/u.test(line)) return;
    for (const match of line.matchAll(/'((?:[^'\\]|\\.)+)'/gu)) {
      const text = match[1].replace(/\\'/gu, "'");
      if (sentence.test(text) && /\s/u.test(text) && !/^[A-Z][A-Z0-9_ ]+$/u.test(text)) candidateLiterals.push({ file: rel(file), line: index + 1, text });
    }
  });
}
// strings stitched together from fragments around a translation call (rule: sentences are whole keys)
const stitched = [];
for (const file of sourceFiles.filter((f) => f.startsWith(path.join(desktop, 'src')))) {
  readFileSync(file, 'utf8').split(/\r?\n/u).forEach((line, index) => {
    if (/\bt\([^)]*\)\s*\+\s*['"`]|['"`]\s*\+\s*t\(|`[^`]*\$\{\s*t\([^)]*\)\s*\}[^`]*[A-Za-z]{3,}[^`]*`/u.test(line)) stitched.push({ file: rel(file), line: index + 1, text: line.trim().slice(0, 160) });
  });
}

// ---- 4. duplicates (the same English text under several keys) -----------------------------------------------------------------------------
const byText = new Map();
for (const [key, text] of Object.entries(en)) {
  if (typeof text !== 'string' || text.length < 12 || key.startsWith('smoke.')) continue;
  const list = byText.get(text) ?? []; list.push(key); byText.set(text, list);
}
const duplicates = [...byText].filter(([, keys]) => new Set(keys.map(baseKey)).size > 1).map(([text, keys]) => ({ text, keys }));

const report = {
  languages: perLanguage,
  areas: areas.map((area) => ({ area, enLeaves: Object.keys(en).filter((key) => key.startsWith(`${area}.`)).length, enBaseKeys: [...enBases].filter((key) => key.startsWith(`${area}.`)).length })),
  enLeaves: Object.keys(en).length,
  enBaseKeys: enBases.size,
  sourceFilesScanned: sourceFiles.length,
  jsxFilesScanned: jsxFiles.length,
  dynamicKeyPatterns: [...dynamicPatterns].map(([pattern, sites]) => ({ pattern, sites })),
  unusedBaseKeys: unused,
  hardcodedJsx: hardcoded,
  hardcodedCandidateLiterals: candidateLiterals,
  stitchedFragments: stitched,
  duplicateEnglishTexts: duplicates,
};
if (json) { process.stdout.write(`${JSON.stringify(report, null, 1)}\n`); process.exit(0); }

const line = (text = '') => process.stdout.write(`${text}\n`);
line('# i18n audit');
line(`English: ${report.enLeaves} leaf texts = ${report.enBaseKeys} base keys (plural forms counted once); ${areas.length} areas`);
for (const row of report.areas) line(`  ${row.area.padEnd(12)} ${String(row.enBaseKeys).padStart(5)} base keys, ${String(row.enLeaves).padStart(5)} texts`);
line('\nLanguages found:');
for (const [language, row] of Object.entries(perLanguage)) line(`  ${language.padEnd(6)} ${row.baseKeys} base keys, ${row.leaves} texts (${row.forms} plural forms); missing ${row.missingBases.length}; extra ${row.extraBases.length}`);
for (const [language, row] of Object.entries(perLanguage)) {
  if (row.missingBases.length) line(`\n${language} missing: ${row.missingBases.join(', ')}`);
  if (row.extraBases.length) line(`\n${language} extra: ${row.extraBases.join(', ')}`);
}
line(`\nSources scanned: ${sourceFiles.length} (.ts/.tsx without tests), ${jsxFiles.length} screens (recursive)`);
line(`Dynamic key patterns (template literals): ${dynamicPatterns.size}`);
for (const [pattern, sites] of dynamicPatterns) line(`  ${pattern}  <- ${sites[0]}${sites.length > 1 ? ` (+${sites.length - 1})` : ''}`);
line(`\nBase keys with no literal or dynamic use: ${unused.length}`);
for (const key of unused) line(`  ${key}`);
line(`\nHard-coded text in screens (.tsx, recursive): ${hardcoded.length}`);
for (const row of hardcoded) line(`  ${row.file} [${row.kind}] ${JSON.stringify(row.text)}`);
line(`\nSentence-like string literals in .ts text builders and the main process (candidates, triage by hand): ${candidateLiterals.length}`);
for (const row of candidateLiterals) line(`  ${row.file}:${row.line} ${JSON.stringify(row.text)}`);
line(`\nStitched fragments around t(): ${stitched.length}`);
for (const row of stitched) line(`  ${row.file}:${row.line} ${row.text}`);
line(`\nDuplicated English texts under different keys (>= 12 characters): ${duplicates.length}`);
for (const row of duplicates) line(`  ${JSON.stringify(row.text.slice(0, 90))} <- ${row.keys.join(', ')}`);
