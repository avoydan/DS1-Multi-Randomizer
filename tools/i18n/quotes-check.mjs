#!/usr/bin/env node
// Quoted interface labels (docs/I18N_STYLE_GUIDE.md): when an English text quotes the label of a button, option or tab ("Apply to game"), the same text of every
// language must carry that language's own label of the same control, not another wording and not a label that does not exist. Found by the semantic QA: a
// translation quoting “Apply” where the button reads “Apply to game”. Lists every place where the quoted label of the English text is not in the target text.
// A report tool, not a gate (it exits 0): a text may legitimately reword a label inside a sentence; a human judges the list.
//   node tools/i18n/quotes-check.mjs [code ...]      default: every language except en
import { LANGUAGES, loadFlat } from './lib.mjs';

const QUOTES = [['“', '”'], ['‘', '’'], ['"', '"'], ['«', '»'], ['„', '“'], ['「', '」'], ['『', '』'], ['《', '》']];
const normalize = (text) => text.replace(/[\s ]+/gu, ' ').replace(/[.…:;!?。！？：]+$/u, '').trim().toLowerCase();
const quoted = (text) => {
  const out = [];
  for (const [open, close] of QUOTES) {
    let from = 0;
    for (;;) {
      const start = text.indexOf(open, from);
      if (start < 0) break;
      const end = text.indexOf(close, start + 1);
      if (end < 0) break;
      out.push(text.slice(start + 1, end));
      from = end + 1;
    }
  }
  return out;
};
const plural = /_(zero|one|two|few|many|other)$/u;
const en = loadFlat('en');
// the labels of the English interface: normalized text -> the keys that carry it (no plural forms, no developer-only text, 3..60 characters)
const labels = new Map();
for (const [key, value] of Object.entries(en)) {
  if (key.startsWith('smoke.') || plural.test(key) || typeof value !== 'string' || value.length < 3 || value.length > 60) continue;
  const norm = normalize(value);
  labels.set(norm, [...(labels.get(norm) ?? []), key]);
}
const targets = process.argv.slice(2).length ? process.argv.slice(2) : LANGUAGES.map((entry) => entry.code).filter((code) => code !== 'en');
const rows = [];
let checked = 0;
for (const code of targets) {
  const flat = loadFlat(code);
  for (const [key, source] of Object.entries(en)) {
    if (key.startsWith('smoke.') || typeof source !== 'string') continue;
    const text = flat[key];
    if (typeof text !== 'string') continue;
    for (const segment of quoted(source)) {
      const keys = labels.get(normalize(segment));
      if (!keys || keys.includes(key)) continue;
      checked += 1;
      const candidates = keys.map((labelKey) => flat[labelKey]).filter((value) => typeof value === 'string').map(normalize);
      const haystack = normalize(text);
      if (candidates.some((candidate) => haystack.includes(candidate))) continue;
      rows.push({ code, key, segment, expected: [...new Set(candidates)].join(' | ') });
    }
  }
}
const byLang = new Map();
for (const row of rows) byLang.set(row.code, (byLang.get(row.code) ?? 0) + 1);
console.log(`quoted labels checked: ${checked}; places where the label of the target language is not in the text: ${rows.length}`);
console.log([...byLang].map(([code, count]) => `${code}:${count}`).join('  '));
if (process.env.QUOTES_VERBOSE !== '0') for (const row of rows) console.log(`${row.code}\t${row.key}\t“${row.segment}” -> ${row.expected}`);
