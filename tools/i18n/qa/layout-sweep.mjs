#!/usr/bin/env node
// Locale layout / font sweep (docs/I18N.md, "Layout QA"). Real Chrome, headless, loopback only; the page is the dev preview (canned answers, no desktop
// shell, no backend). It is a local QA tool: nothing here runs in CI or in the product.
//
//   1. in apps/desktop:  npx vite --config vite.preview.config.ts          (serves http://127.0.0.1:5180)
//   2. in the repo:      node tools/i18n/qa/layout-sweep.mjs --langs all [--widths 900,967,...] [--tabs-at 900,1280,1600] [--shots en,de,...] [--out dir]
//
// Per language and width it checks the invariants: no horizontal document overflow, no clipped text, no control outside the window, no overlapping
// controls, no text under 11 px, the top navigation fits and every tab is reachable, the version footer is visible at the bottom, the navigation stays
// usable at every scroll position, popups stay inside the window and never widen the document. At the `--tabs-at` widths it also walks every settings
// tab, every view and the generation-failure state. Once per language it checks that every character of the language renders with a real glyph.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LANGUAGES, flatten, loadAreas, repo } from '../lib.mjs';

if (process.argv.includes('--help') || process.argv.includes('-h')) {
  console.log('node tools/i18n/qa/layout-sweep.mjs [--langs all|en,de] [--widths 900,1266] [--tabs-at 900,1280,1600] [--height 818] [--shots en,de] [--out dir] [--tag name] [--extra-glyphs chars]');
  console.log('Needs the preview server: cd apps/desktop && npx vite --config vite.preview.config.ts');
  process.exit(0);
}
const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, value, index, all) => (value.startsWith('--') ? [...pairs, [value.slice(2), all[index + 1] && !all[index + 1].startsWith('--') ? all[index + 1] : 'true']] : pairs), []));
const langs = !args.langs || args.langs === 'all' ? LANGUAGES.map((entry) => entry.code) : args.langs.split(',');
const widths = (args.widths ?? '900,967,1100,1266,1280,1366,1447,1600,1920').split(',').map(Number);
const tabsAt = (args['tabs-at'] ?? '900,1280,1600').split(',').map(Number);
const height = Number(args.height ?? 818);
const shots = new Set((args.shots ?? '').split(',').filter(Boolean));
const out = path.resolve(args.out ?? path.join(repo, '.workspace', 'qa', 'i18n'));
const preview = args.preview ?? 'http://127.0.0.1:5180/preview.html';
const chrome = args.chrome ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const port = Number(args.port ?? 9351);
mkdirSync(path.join(out, 'screens'), { recursive: true });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
try { await fetch(preview, { method: 'GET' }); } catch { console.error(`The preview server is not running at ${preview}. Start it: cd apps/desktop && npx vite --config vite.preview.config.ts`); process.exit(2); }

const profile = mkdtempSync(path.join(tmpdir(), 'ds1tr-i18n-qa-'));
const proc = spawn(chrome, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--hide-scrollbars=false', 'about:blank'], { stdio: 'ignore' });
async function targetUrl() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try { const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); const page = list.find((entry) => entry.type === 'page'); if (page) return page.webSocketDebuggerUrl; } catch { /* not up yet */ }
    await sleep(250);
  }
  throw new Error('chrome did not start');
}
const ws = new WebSocket(await targetUrl());
await new Promise((resolve) => { ws.onopen = resolve; });
let id = 0;
const pending = new Map();
ws.onmessage = (event) => { const message = JSON.parse(event.data); if (message.id && pending.has(message.id)) { pending.get(message.id)(message); pending.delete(message.id); } };
const send = (method, params = {}) => new Promise((resolve, reject) => { id += 1; pending.set(id, (message) => (message.error ? reject(new Error(`${method}: ${JSON.stringify(message.error)}`)) : resolve(message.result))); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async (expression) => { const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails).slice(0, 900)); return result.result.value; };
const pageScript = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'page.js'), 'utf8');
const shoot = async (name) => { const shot = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(path.join(out, 'screens', name), Buffer.from(shot.data, 'base64')); };

async function load(query, width, lang) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `${preview}?lang=${lang}&${query}` });
  for (let attempt = 0; attempt < 100; attempt += 1) {
    await sleep(150);
    const ready = await evaluate(`!!document.querySelector('.category-tabs button') && !!document.querySelector('.sidebar') && document.fonts.status === 'loaded' && document.documentElement.lang === ${JSON.stringify(lang)}`).catch(() => false);
    if (ready) break;
  }
  await sleep(300);
  await evaluate(pageScript);
}

const failuresOf = (snapshot) => {
  const found = [];
  if (snapshot.hOverflow) found.push(`horizontal overflow ${snapshot.docW}>${snapshot.clientW}`);
  for (const [name, list] of [['clipped', snapshot.clipped], ['offscreen', snapshot.offscreen], ['overlap', snapshot.overlaps], ['tiny', snapshot.tooSmall], ['name-split', snapshot.brokenNames ?? []], ['stacked-button', snapshot.tallButtons ?? []]]) for (const item of list) found.push(`${name}: ${item}`);
  return found;
};

const TABS = ['items', 'combat', 'transitions', 'world', 'keys', 'extras'];
const VIEWS = [['game', 0], ['saved', 1], ['transfer', 2], ['settings', 3], ['about', 4]];
const results = [];

function charactersOf(lang) {
  const set = new Set();
  for (const text of Object.values(flatten(loadAreas(lang)))) for (const character of String(text)) set.add(character);
  for (const entry of LANGUAGES) for (const character of entry.endonym) set.add(character);
  for (const character of args['extra-glyphs'] ?? '') set.add(character); // self-test: characters the fonts do not have must be reported
  return [...set];
}

try {
  await send('Page.enable'); await send('Runtime.enable');
  for (const lang of langs) {
    const record = { lang, widths: {}, glyphs: [], failures: [] };
    const fail = (where, message) => record.failures.push(`${where}: ${message}`);
    process.stderr.write(`${lang} `);
    // the dev server reloads the page when a locale file is written meanwhile (translators at work): redo that width instead of aborting
    for (const width of widths) for (let retry = 0; ; retry += 1) {
      const failureMark = record.failures.length;
      try {
      const where = `${lang}@${width}`;
      const entry = {};
      await load('phase=applied', width, lang);
      entry.header = await evaluate('window.__qa.header()');
      entry.footer = await evaluate('window.__qa.footer()');
      entry.main = await evaluate('window.__qa.snapshot()');
      entry.sticky = await evaluate('window.__qa.stickyNav()');
      for (const message of failuresOf(entry.main)) fail(`${where} main`, message);
      if (entry.header.tabsHidden.length) fail(`${where} header`, `tabs not reachable: ${entry.header.tabsHidden.join(',')}`);
      if (entry.header.tabTextClipped.length) fail(`${where} header`, `tab text clipped: ${entry.header.tabTextClipped.join(',')}`);
      if (entry.header.brandOverlap) fail(`${where} header`, 'brand text overlaps the tab bar');
      if (entry.header.navScrolls) fail(`${where} header`, 'the tab bar scrolls sideways');
      if (!entry.footer.present || !entry.footer.visible) fail(`${where} footer`, 'the version footer is not visible');
      else if (entry.footer.gapToBottom > 48 || entry.footer.gapToBottom < 0) fail(`${where} footer`, `the version footer is ${entry.footer.gapToBottom}px from the bottom`);
      for (const step of entry.sticky) if (!step.navInView || !step.activeReachable) fail(`${where} sticky`, `navigation not usable at scroll ${step.y}`);
      if (shots.has(lang) && [1266, 1600].includes(width)) await shoot(`${lang}-main-${width}.png`);

      // history rows: Regenerate files, Apply to game (generated files on disk, game original), Launch game (applied) and the retired-profile pill
      entry.history = {};
      for (const [name, query] of [['regenerate-retired', 'phase=applied&retired=1'], ['apply', 'phase=ready&history=files'], ['launch', 'phase=applied&history=files']]) {
        await load(query, width, lang);
        await evaluate(`document.querySelector('.history-toggle')?.click()`);
        await sleep(300);
        entry.history[name] = await evaluate('window.__qa.snapshot()');
        for (const message of failuresOf(entry.history[name])) fail(`${where} history ${name}`, message);
        if (shots.has(lang) && width === 1266) { await evaluate(`document.querySelector('.history')?.scrollIntoView({ block: 'start' })`); await sleep(200); await shoot(`${lang}-history-${name}-${width}.png`); }
      }
      // readiness failures: the Retry button sits in a narrow grid column next to a long text
      entry.readiness = {};
      for (const [name, query] of [['missing', 'phase=ready&components=missing'], ['data-failed', 'phase=ready&components=data-failed'], ['blocked', 'phase=blocked']]) {
        await load(query, width, lang);
        entry.readiness[name] = await evaluate('window.__qa.snapshot()');
        for (const message of failuresOf(entry.readiness[name])) fail(`${where} readiness ${name}`, message);
        if (shots.has(lang) && width === 1266) await shoot(`${lang}-readiness-${name}-${width}.png`);
      }
      await load('phase=applied', width, lang);

      // popups: the run menu and a help tooltip at the right edge
      entry.popups = {};
      const menuPoint = await evaluate(`(() => { const b = document.querySelector('.run-card [aria-haspopup=menu]'); if (!b) return null; b.scrollIntoView({ block: 'nearest' }); b.click(); return true; })()`);
      if (menuPoint) {
        await sleep(350);
        entry.popups.menu = await evaluate(`window.__qa.popup('.menu')`);
        if (entry.popups.menu && (!entry.popups.menu.inside || entry.popups.menu.docW > entry.popups.menu.clientW)) fail(`${where} popup`, `menu leaves the window ${JSON.stringify(entry.popups.menu)}`);
        if (shots.has(lang) && width === 1266) await shoot(`${lang}-popup-menu-${width}.png`);
        await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
        await sleep(150);
      }
      await evaluate(`document.querySelector('#tab-combat')?.click()`);
      await sleep(300);
      const helpTarget = await evaluate(`(() => { const list = [...document.querySelectorAll('.help-button')].map((b) => ({ b, r: b.getBoundingClientRect() })).filter((x) => x.r.top > 140 && x.r.bottom < innerHeight - 20 && x.r.width > 0).sort((a, b) => b.r.right - a.r.right); if (!list.length) return null; const r = list[0].r; return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      if (helpTarget) {
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: helpTarget.x, y: helpTarget.y });
        await sleep(350);
        entry.popups.tooltip = await evaluate(`window.__qa.popup('.help-tip:not([style*="display: none"])')`);
        if (entry.popups.tooltip && (!entry.popups.tooltip.inside || entry.popups.tooltip.docW > entry.popups.tooltip.clientW)) fail(`${where} popup`, `tooltip leaves the window ${JSON.stringify(entry.popups.tooltip)}`);
        if (shots.has(lang) && width === 1266) await shoot(`${lang}-popup-tooltip-${width}.png`);
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 });
      }

      // popups at the window edges: tooltips of the left-most, right-most and lowest help buttons in view, and the run menu with the page scrolled to the bottom
      entry.edges = {};
      for (const scrollTo of ['top', 'bottom']) {
        await evaluate(`window.scrollTo(0, ${scrollTo === 'top' ? '0' : 'document.documentElement.scrollHeight'})`);
        await sleep(300);
        for (const edge of ['left', 'right', 'bottom']) {
          const target = await evaluate(`(() => { const list = [...document.querySelectorAll('.help-button')].map((b) => ({ r: b.getBoundingClientRect() })).filter((x) => x.r.top > 140 && x.r.bottom < innerHeight - 4 && x.r.width > 0); if (!list.length) return null; const edge = ${JSON.stringify(edge)}; list.sort((a, b) => edge === 'left' ? a.r.left - b.r.left : edge === 'right' ? b.r.right - a.r.right : b.r.bottom - a.r.bottom); const r = list[0].r; return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
          if (!target) continue;
          await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: target.x, y: target.y });
          await sleep(300);
          const tip = await evaluate(`window.__qa.popup('.help-tip:not([style*="display: none"])')`);
          entry.edges[`${scrollTo}-${edge}`] = tip;
          if (tip && (!tip.inside || tip.docW > tip.clientW)) fail(`${where} popup`, `tooltip at the ${edge} edge (page at ${scrollTo}) leaves the window ${JSON.stringify(tip)}`);
          await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 });
        }
        const opened = await evaluate(`(() => { const b = document.querySelector('.run-card [aria-haspopup=menu]'); if (!b) return false; b.scrollIntoView({ block: 'end' }); b.click(); return true; })()`);
        if (opened) {
          await sleep(350);
          const menu = await evaluate(`window.__qa.popup('.menu')`);
          entry.edges[`${scrollTo}-menu`] = menu;
          if (menu && (!menu.inside || menu.docW > menu.clientW)) fail(`${where} popup`, `run menu (page at ${scrollTo}) leaves the window ${JSON.stringify(menu)}`);
          if (shots.has(lang) && width === 1266 && scrollTo === 'bottom') await shoot(`${lang}-popup-menu-bottom-${width}.png`);
          await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
          await sleep(150);
        }
      }
      await evaluate(`window.scrollTo(0, 0)`);

      if (tabsAt.includes(width)) {
        entry.tabs = {};
        for (const tab of TABS) {
          await evaluate(`document.querySelector('#tab-${tab}')?.click()`);
          await sleep(250);
          entry.tabs[tab] = await evaluate('window.__qa.snapshot()');
          for (const message of failuresOf(entry.tabs[tab])) fail(`${where} tab ${tab}`, message);
          if (shots.has(lang) && tab === 'combat' && [1266, 1600].includes(width)) await shoot(`${lang}-tab-combat-${width}.png`);
        }
        await evaluate(`document.querySelector('#tab-items')?.click()`);
        entry.views = {};
        for (const [view, index] of VIEWS) {
          await evaluate(`[...document.querySelectorAll('.sidebar .nav-list button')][${index}]?.click()`);
          await sleep(300);
          entry.views[view] = await evaluate('window.__qa.snapshot()');
          for (const message of failuresOf(entry.views[view])) fail(`${where} view ${view}`, message);
          if (shots.has(lang) && ['settings', 'transfer'].includes(view) && width === 1280) await shoot(`${lang}-view-${view}-${width}.png`);
        }
        await load('phase=ready&generate=fail', width, lang);
        const clicked = await evaluate(`(() => { const b = document.querySelector('.run-card button.primary.big'); if (!b) return false; b.click(); return true; })()`);
        if (clicked) {
          for (let attempt = 0; attempt < 60; attempt += 1) { await sleep(250); if (await evaluate(`!!document.querySelector('.generation-failed')`)) break; }
          entry.failure = await evaluate('window.__qa.snapshot()');
          entry.failureShown = await evaluate(`!!document.querySelector('.generation-failed')`);
          if (!entry.failureShown) fail(`${where} failure`, 'the failure notice did not appear');
          for (const message of failuresOf(entry.failure)) fail(`${where} failure`, message);
          if (shots.has(lang) && [1280].includes(width)) await shoot(`${lang}-generation-failed-${width}.png`);
        } else fail(`${where} failure`, 'the Generate button was not found');
        await load('phase=ready', width, lang);
        if (shots.has(lang) && width === 1280) await shoot(`${lang}-generate-ready-${width}.png`);
      }
      record.widths[width] = entry;
      break;
      } catch (error) {
        record.failures.length = failureMark;
        if (retry >= 4) throw error;
        process.stderr.write(`(reload, retry ${retry + 1}) `);
        await sleep(2500);
      }
    }
    // glyphs: once per language, in the language's own font stack
    await load('phase=applied', 1280, lang);
    record.glyphs = await evaluate(`window.__qa.glyphs(${JSON.stringify(charactersOf(lang).join(''))}.split(''))`);
    for (const missing of record.glyphs) fail(`${lang} glyph`, `no glyph for ${missing}`);
    results.push(record);
    process.stderr.write(`${record.failures.length === 0 ? 'ok' : `${record.failures.length} issue(s)`}\n`);
  }
} finally {
  ws.close(); proc.kill(); await sleep(500);
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* locked a moment */ }
}
const stamp = args.tag ?? 'sweep';
writeFileSync(path.join(out, `${stamp}.json`), JSON.stringify(results, null, 1));
const pad = (value, n) => String(value).padEnd(n);
console.log(`\n${pad('locale', 8)}${pad('widths', 8)}${pad('issues', 8)}${pad('glyphs', 8)}first issues`);
for (const record of results) console.log(`${pad(record.lang, 8)}${pad(Object.keys(record.widths).length, 8)}${pad(record.failures.length, 8)}${pad(record.glyphs.length, 8)}${record.failures.slice(0, 2).join(' | ').slice(0, 160)}`);
console.log(`\nwritten ${path.relative(process.cwd(), path.join(out, `${stamp}.json`))}; screenshots in ${path.relative(process.cwd(), path.join(out, 'screens'))}`);
process.exitCode = results.some((record) => record.failures.length) ? 1 : 0;
