#!/usr/bin/env node
// Translation context sheet: for every English key, WHERE the application shows it, in what kind of element, with which parameters, and what the
// feature does. A translator reads this next to the English file, so a key is never translated as an isolated string (docs/I18N_STYLE_GUIDE.md).
//   node tools/i18n/context.mjs                    writes .workspace/i18n/context/<area>.txt (git-ignored; regenerate any time)
//   node tools/i18n/context.mjs --stdout <area>    prints one area
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { baseKey, desktop, loadFlat, repo } from './lib.mjs';

const walk = (dir, out = []) => {
  for (const name of readdirSync(dir)) {
    if (['node_modules', 'dist', 'release', 'locales'].includes(name)) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out); else if (/\.(ts|tsx)$/u.test(full) && !/\.test\.|\.d\.ts$/u.test(full)) out.push(full);
  }
  return out;
};
const sources = [path.join(desktop, 'src'), path.join(desktop, 'electron'), path.join(repo, 'packages', 'contracts', 'src'), path.join(repo, 'apps', 'backend', 'src')]
  .flatMap((root) => walk(root)).map((file) => ({ file: path.relative(repo, file).split(path.sep).join('/'), lines: readFileSync(file, 'utf8').split(/\r?\n/u) }));

const KINDS = [
  [/aria-label=/u, 'aria-label (read by screen readers, not shown)'], [/aria-description|aria-roledescription/u, 'screen-reader description (not shown)'],
  [/\btitle=/u, 'tooltip (title attribute)'], [/placeholder=/u, 'input placeholder'], [/<button|className="[^"]*(?:primary|secondary|icon-button)[^"]*"/u, 'button label'],
  [/<h[1-4]\b/u, 'heading'], [/<legend|<label|<summary/u, 'label'], [/<option\b/u, 'dropdown option'], [/<th\b|<dt\b/u, 'table / list term'], [/<li\b/u, 'list item'],
  [/role="alert"|setError|errors\./u, 'error message'], [/setMessage|setViewMessage|role="status"/u, 'status message'], [/className="[^"]*pill[^"]*"|chip/u, 'small status badge'],
  [/<p\b|<span\b|<strong\b|<div\b/u, 'text'],
];
const kindOf = (line) => KINDS.find(([regex]) => regex.test(line))?.[1] ?? 'text';
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

const en = loadFlat('en');
const bases = [...new Set(Object.keys(en).map(baseKey))];
const areas = [...new Set(bases.map((key) => key.split('.')[0]))];

const literal = new Map();
const dynamic = [];
const areaPattern = areas.join('|');
const literalRegex = new RegExp(`(['"\`])((?:${areaPattern})\\.[A-Za-z0-9_.\\-]+)\\1`, 'gu');
const templateRegex = new RegExp('`((?:' + areaPattern + ')\\.(?:[^`$]|\\$\\{[^}]*\\})*\\$\\{[^`]*?)`', 'gu');
for (const { file, lines } of sources) {
  lines.forEach((line, index) => {
    for (const match of line.matchAll(literalRegex)) {
      const call = new RegExp(`t[x]?\\(\\s*['"\`]${escapeRegex(match[2])}['"\`]\\s*,\\s*\\{([^}]*)\\}`, 'u').exec(line);
      const list = literal.get(match[2]) ?? [];
      list.push({ file, line: index + 1, kind: kindOf(line), params: call ? call[1].replace(/\s+/gu, ' ').trim() : '' });
      literal.set(match[2], list);
    }
    for (const match of line.matchAll(templateRegex)) {
      const pattern = new RegExp('^' + match[1].split(/\$\{[^}]*\}/u).map(escapeRegex).join('[A-Za-z0-9_.\\-]+') + '$', 'u');
      dynamic.push({ pattern, file, line: index + 1, kind: kindOf(line) });
    }
  });
}

let registry = new Map();
try { const { SETTINGS } = await import('@ds1tr/contracts'); registry = new Map(SETTINGS.map((setting) => [setting.id, setting])); } catch { /* the registry is optional context */ }

const ROLES = [
  [/^app\.tabs\./u, 'a tab of the top header; ONE ROW at wide windows: keep it short (about 22 Latin characters or 10 Chinese/Japanese characters at most)'],
  [/^app\.nav\./u, 'an entry of the left sidebar navigation (short noun phrase)'], [/^app\.banner\./u, 'the title line under a category tab (a banner)'],
  [/^app\.panels\./u, 'the title or note of a settings panel inside a category tab'], [/^app\.phase\./u, 'the state of the main generate button / world card'],
  [/^app\.run\./u, 'the world card: generate, apply, seed actions'], [/^app\.outcome\./u, 'result notice after generating, applying or restoring a world'],
  [/^app\.state\./u, 'the state of the game files (verified, update detected, ...)'], [/^app\.work\./u, 'the label of a long-running operation with a progress bar'],
  [/^app\.views\./u, 'a full-page view (settings, about, transfer, presets)'], [/^app\.preset\./u, 'messages around saving / loading / resetting settings'],
  [/^common\./u, 'a shared control label used in many places'], [/^game\./u, 'the game-folder card and readiness status of the application'],
  [/^history\./u, 'the run history list (every generated world is one entry)'], [/^diagnostics\./u, 'the Diagnostics view (technical information for support)'],
  [/^support\./u, 'the support bundle export (a zip with logs for bug reports)'], [/^solver\./u, 'the Solver route viewer (the order in which the fog randomizer solved the world)'],
  [/^hints\./u, 'the Hint sheet (a spoiler-controlled summary of the generated world, also exported as text)'], [/^pool\./u, 'the enemy pool editor (choose which enemies may appear)'],
  [/^plan\./u, 'the plan preview (what the generator will do for the current settings)'], [/^seed\./u, 'the Seed Code box in the Settings transfer view'],
  [/^errors\.codes\./u, 'a notice shown when generation / apply / restore fails with that stable code (the CODE is only shown in "Technical details" and is never translated)'],
  [/^errors\.problems\./u, 'one line in the list of problems found in an imported settings file or Seed Code'], [/^errors\./u, 'an error notice'],
  [/^help\.reasons\./u, 'why an option is currently unavailable (shown in the help panel and next to the disabled option)'], [/^help\.ui\./u, 'a fixed label of the option help panel'],
];
const roleOf = (base) => ROLES.find(([regex]) => regex.test(base))?.[1] ?? '';

const infoFor = (base) => {
  const sites = [...(literal.get(base) ?? []), ...(literal.get(`${base}_one`) ?? [])];
  const seen = new Set();
  const places = [];
  const add = (site) => { const tag = `${site.file.split('/').pop()}:${site.line} ${site.kind}`; if (!seen.has(tag)) { seen.add(tag); places.push(tag); } };
  sites.forEach(add);
  dynamic.filter((entry) => entry.pattern.test(base)).slice(0, 2).forEach(add);
  const text = en[base] ?? en[`${base}_other`] ?? '';
  const vars = [...new Set([...String(text).matchAll(/\{\{\s*([\w.]+)\s*\}\}/gu)].map((match) => match[1]))];
  const callArgs = [...new Set(sites.map((site) => site.params).filter(Boolean))][0] ?? '';
  return { role: roleOf(base), used: places.slice(0, 3).join(' | ') || '(no direct call site: built from its group)', vars, callArgs };
};

// settings.* and help.settings.* are generated from the settings registry: described once by pattern and an option table
const PER_OPTION = /^(settings|help\.settings)\./u;
const optionTable = () => [...registry.values()].map((setting) => {
  const label = en[`settings.${setting.id}.label`] ?? '';
  return `  ${setting.id}  =  "${label}"  (${setting.kind}, section ${setting.section}${setting.choices ? `, choices: ${setting.choices.join('/')}` : ''})`;
}).join('\n');
const OPTION_GUIDE = [
  'Every option id below has: settings.<id>.label (row label), settings.<id>.options.<value> (dropdown choices), help.settings.<id>.short|what|affects|limits|important|example',
  '(parts of the help panel opened by the ? button; the panel headings are help.ui.what / affects / limits / example / important / choices) and',
  'help.settings.<id>.choices.<value> (one explanation per dropdown choice). Read the option table to know what each id is.',
].join('\n');

const renderArea = (area) => {
  const keys = bases.filter((key) => key.startsWith(`${area}.`));
  const lines = [];
  if (area === 'settings' || area === 'help') lines.push('## OPTION TABLE (id = English label, control kind, section)', OPTION_GUIDE, optionTable(), '');
  const rows = keys.filter((key) => !PER_OPTION.test(key)).map((key) => ({ key, ...infoFor(key) }));
  let group = [];
  const flush = () => {
    if (!group.length) return;
    const first = group[0];
    if (group.length === 1) {
      lines.push(`${first.key}  ::  ${[first.role, `used: ${first.used}`, first.vars.length ? `params: ${first.vars.join(', ')}` : '', first.callArgs ? `call args: ${first.callArgs}` : ''].filter(Boolean).join('  ::  ')}`);
    } else {
      lines.push(`## ${group.length} keys  ::  ${first.role}  ::  used: ${first.used}`);
      for (const row of group) lines.push(`  ${row.key}${row.vars.length ? `   params: ${row.vars.join(', ')}` : ''}${row.callArgs ? `   (args: ${row.callArgs})` : ''}`);
    }
    group = [];
  };
  for (const row of rows) { if (group.length && (group[0].role !== row.role || group[0].used !== row.used)) flush(); group.push(row); }
  flush();
  return { count: keys.length, text: lines.join('\n') };
};

const outDir = path.join(repo, '.workspace', 'i18n', 'context');
const only = process.argv.includes('--stdout') ? process.argv[process.argv.indexOf('--stdout') + 1] : null;
if (!only) mkdirSync(outDir, { recursive: true });
let total = 0;
for (const area of areas) {
  if (only && area !== only) continue;
  const { count, text } = renderArea(area);
  total += count;
  const header = `# Context for area "${area}" (${count} keys). Read it next to apps/desktop/src/locales/en/${area}.json. A line is: key :: what it is :: where the application shows it :: parameters. A "##" line describes the keys below it.\n`;
  if (only) process.stdout.write(`${header}${text}\n`); else writeFileSync(path.join(outDir, `${area}.txt`), `${header}${text}\n`);
}
if (!only) console.log(`context sheet: ${total} keys in ${areas.length} areas -> ${path.relative(repo, outDir)}`);
