// Shared helpers of tools/i18n and of the locale tests: reading locale files, plural keys, placeholders.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LANGUAGES, DEVELOPER_ONLY_AREAS, FULL_DEVELOPER_TEXT_LANGUAGES } from '../../apps/desktop/src/i18n/languages.ts';

export const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const desktop = path.join(repo, 'apps', 'desktop');
export const localesRoot = path.join(desktop, 'src', 'locales');
export { LANGUAGES, DEVELOPER_ONLY_AREAS, FULL_DEVELOPER_TEXT_LANGUAGES };

export const PLURAL = /_(zero|one|two|few|many|other)$/u;
export const baseKey = (key) => key.replace(PLURAL, '');
export const pluralForm = (key) => key.match(PLURAL)?.[1] ?? null;

export const flatten = (value, prefix = '', out = {}) => {
  for (const [key, child] of Object.entries(value)) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (child !== null && typeof child === 'object') flatten(child, full, out); else out[full] = child;
  }
  return out;
};

export const areaFiles = (language) => {
  const dir = path.join(localesRoot, language);
  try { return readdirSync(dir).filter((name) => name.endsWith('.json')).sort(); } catch { return []; }
};
export const languageFolders = () => readdirSync(localesRoot).filter((name) => statSync(path.join(localesRoot, name)).isDirectory());

/** { area: parsed JSON } for a language. */
export const loadAreas = (language) => Object.fromEntries(areaFiles(language).map((name) => [name.replace(/\.json$/u, ''), JSON.parse(readFileSync(path.join(localesRoot, language, name), 'utf8'))]));
/** Flat { 'area.path.to.key': text } for a language (plural keys keep their `_one`/`_other` suffixes). */
export const loadFlat = (language) => {
  const flat = {};
  for (const [area, data] of Object.entries(loadAreas(language))) Object.assign(flat, flatten({ [area]: data }));
  return flat;
};

/** The plural forms a language needs for whole-number counts (what i18next asks for), plus `other` (the universal fallback, also fractions). */
export const requiredPluralForms = (language) => {
  const intl = LANGUAGES.find((entry) => entry.code === language)?.intl ?? language;
  const rules = new Intl.PluralRules(intl);
  const forms = new Set(['other']);
  for (let count = 0; count <= 10000; count += 1) forms.add(rules.select(count));
  return [...forms].sort();
};

export const placeholders = (text) => [...String(text).matchAll(/\{\{\s*([\w.]+)\s*\}\}/gu)].map((match) => match[1]).sort();
export const isDeveloperOnly = (key) => DEVELOPER_ONLY_AREAS.includes(key.split('.')[0]);
