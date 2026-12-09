#!/usr/bin/env node
// Dark Souls proper names against the glossary (docs/I18N_GLOSSARY.md, section 2): wherever the English text of a key mentions a name of the glossary, the text
// of a language WITH game text must carry that language's official name, and the text of a language WITHOUT game text must keep the English name. It lists
// the places where it cannot find the expected name, for a human to judge: an inflected form, a short official form and a pronoun are legitimate, an invented
// local name is not (pt-PT follows the Brazilian game names). A report tool, not a gate (it exits 0).
//   node tools/i18n/names-check.mjs [code ...]      default: every language except en
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { LANGUAGES, loadFlat, repo } from './lib.mjs';

const OFFICIAL = ['es', 'fr', 'de', 'it', 'pt-BR', 'pl', 'ja', 'ko', 'zh-CN', 'zh-TW'];
const glossary = readFileSync(path.join(repo, 'docs', 'I18N_GLOSSARY.md'), 'utf8').split(/\r?\n/u);
const section2 = glossary.slice(glossary.findIndex((line) => line.startsWith('## 2.')), glossary.findIndex((line) => line.startsWith('## 3.')));
const clean = (cell) => cell.replace(/\*[^*]*\*/gu, '').replace(/\s+—.*$/u, '').replace(/\s*\([^)]*\)\s*$/u, '').replace(/`/gu, '').trim();
const names = [];
for (const line of section2) {
  if (!line.startsWith('|') || /^\|\s*-/u.test(line) || /^\|\s*English/u.test(line)) continue;
  const cells = line.split('|').slice(1, -1).map((cell) => cell.trim());
  if (cells.length < 11) continue;
  const english = clean(cells[0]);
  if (!english) continue;
  const official = Object.fromEntries(OFFICIAL.map((code, index) => [code, clean(cells[index + 1])]));
  names.push({ english, official });
}
const targets = process.argv.slice(2).length ? process.argv.slice(2) : LANGUAGES.map((entry) => entry.code).filter((code) => code !== 'en');
const en = loadFlat('en');
/** Every word of the expected name must be there, allowing an ending (plural, case): the first letters of each word of 4+ letters are compared. CJK names are compared whole. */
const present = (name, text) => {
  const lowered = text.toLowerCase();
  if (!/\s/u.test(name) || /[぀-ヿ㐀-鿿가-힯]/u.test(name)) return lowered.includes(name.toLowerCase());
  return name.toLowerCase().split(/[\s'’-]+/u).filter(Boolean).every((word) => (word.length < 4 ? lowered.includes(word) : lowered.includes(word.slice(0, Math.max(4, word.length - 2)))));
};
// Generic words the glossary lists next to the names (a class, a kind of enemy) are not checked; "Asylum" is the UI's short form of the official name, so one distinctive word of it is enough.
const GENERIC = new Set(['Undead', 'Knight', 'Hollow', 'Cleric', 'Hunter', 'Pyromancer', 'Sorcerer']);
const SHORT_FORM = new Set(['Asylum']);
const rows = [];
let checked = 0;
for (const code of targets) {
  const flat = loadFlat(code);
  for (const [key, source] of Object.entries(en)) {
    if (key.startsWith('smoke.')) continue;
    for (const name of names) {
      if (name.english.length < 5 || GENERIC.has(name.english) || !source.includes(name.english)) continue;
      const text = flat[key];
      if (typeof text !== 'string') continue;
      checked += 1;
      const expected = OFFICIAL.includes(code) ? name.official[code] : code === 'pt-PT' ? name.official['pt-BR'] : name.english;
      if (!expected || expected === '—') {
        if (!text.includes(name.english)) rows.push({ code, key, kind: 'no official entry: English expected', english: name.english, expected: name.english });
        continue;
      }
      const lowered = text.toLowerCase();
      if (present(expected, text)) continue;
      if (SHORT_FORM.has(name.english) && expected.toLowerCase().split(/[\s'’-]+/u).some((word) => word.length >= 4 && lowered.includes(word.slice(0, Math.max(4, word.length - 2))))) continue;
      if (SHORT_FORM.has(name.english) && /[぀-ヿ㐀-鿿가-힯]/u.test(expected) && lowered.includes(expected.slice(-3).toLowerCase())) continue;
      if ((OFFICIAL.includes(code) || code === 'pt-PT') && lowered.includes(name.english.toLowerCase())) { rows.push({ code, key, kind: 'English name where an official one exists', english: name.english, expected }); continue; }
      rows.push({ code, key, kind: OFFICIAL.includes(code) || code === 'pt-PT' ? 'official name not found' : 'English name not preserved', english: name.english, expected });
    }
  }
}
const byLang = new Map();
for (const row of rows) byLang.set(row.code, (byLang.get(row.code) ?? 0) + 1);
console.log(`glossary names: ${names.length}; name occurrences checked: ${checked}; places to judge: ${rows.length}`);
console.log([...byLang].map(([code, count]) => `${code}:${count}`).join('  '));
if (process.env.NAMES_VERBOSE !== '0') for (const row of rows) console.log(`${row.code}\t${row.key}\t${row.kind}\t${row.english} -> ${row.expected}`);
