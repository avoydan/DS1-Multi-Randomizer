#!/usr/bin/env node
// Screen-context screenshots for the semantic QA of the translations (docs/I18N.md, "Semantic QA"): the same canned application states for every language, so a
// reviewer sees each text where the application shows it. Real Chrome, headless, loopback only; the page is the dev preview (canned answers, no desktop shell).
//
//   1. in apps/desktop:  npx vite --config vite.preview.config.ts          (serves http://127.0.0.1:5180)
//   2. in the repo:      node tools/i18n/qa/semantic-shots.mjs --langs all|de,ja [--out dir] [--width 1280] [--height 900]
//
// Writes <out>/<lang>/NN-name.png (default out: .workspace/qa/i18n/semantic).
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { LANGUAGES, repo } from '../lib.mjs';

if (process.argv.includes('--help') || process.argv.includes('-h')) {
  console.log('node tools/i18n/qa/semantic-shots.mjs [--langs all|en,de] [--out dir] [--width 1280] [--height 900]');
  process.exit(0);
}
const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, value, index, all) => (value.startsWith('--') ? [...pairs, [value.slice(2), all[index + 1] && !all[index + 1].startsWith('--') ? all[index + 1] : 'true']] : pairs), []));
const langs = !args.langs || args.langs === 'all' ? LANGUAGES.map((entry) => entry.code) : args.langs.split(',');
const width = Number(args.width ?? 1280);
const height = Number(args.height ?? 900);
const out = path.resolve(args.out ?? path.join(repo, '.workspace', 'qa', 'i18n', 'semantic'));
const preview = args.preview ?? 'http://127.0.0.1:5180/preview.html';
const chrome = args.chrome ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const port = Number(args.port ?? 9352);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
try { await fetch(preview, { method: 'GET' }); } catch { console.error(`The preview server is not running at ${preview}.`); process.exit(2); }

const profile = mkdtempSync(path.join(tmpdir(), 'ds1tr-i18n-shots-'));
const proc = spawn(chrome, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking', '--disable-component-update', '--disable-sync', 'about:blank'], { stdio: 'ignore' });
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
const evaluate = async (expression) => { const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails).slice(0, 600)); return result.result.value; };

async function load(query, lang, w = width) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `${preview}?lang=${lang}&${query}` });
  for (let attempt = 0; attempt < 80; attempt += 1) {
    await sleep(250);
    const ready = await evaluate(`!!document.querySelector('.category-tabs button') && !!document.querySelector('.sidebar') && document.fonts.status === 'loaded' && document.documentElement.lang === ${JSON.stringify(lang)}`).catch(() => false);
    if (ready) { await sleep(350); return; }
  }
  throw new Error(`page not ready: ${query} ${lang}`);
}
const click = (selector) => evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return false; e.scrollIntoView({ block: 'nearest' }); e.click(); return true; })()`);
const waitFor = async (selector, tries = 60) => { for (let i = 0; i < tries; i += 1) { await sleep(250); if (await evaluate(`!!document.querySelector(${JSON.stringify(selector)})`)) return true; } return false; };
const view = (index) => evaluate(`[...document.querySelectorAll('.sidebar .nav-list button')][${index}]?.click()`);

for (const lang of langs) {
  const dir = path.join(out, lang);
  mkdirSync(dir, { recursive: true });
  const written = [];
  const shoot = async (name) => { const shot = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(path.join(dir, name), Buffer.from(shot.data, 'base64')); written.push(name); };
  const missing = [];
  const step = async (label, fn) => { try { const ok = await fn(); if (ok === false) missing.push(label); } catch (error) { missing.push(`${label}: ${String(error.message).slice(0, 80)}`); } };

  await step('applied', async () => {
    await load('phase=applied', lang);
    await shoot('01-main-applied.png');
    await load('phase=applied', lang, 1600);
    await shoot('02-main-applied-wide.png');
    await load('phase=applied&retired=1', lang);
    await click('.history-toggle'); await sleep(300);
    await evaluate(`document.querySelector('.history')?.scrollIntoView({ block: 'start' })`); await sleep(250);
    await shoot('03-history-retired.png');
    await load('phase=applied', lang);
    await click('.history-toggle'); await sleep(300);
    await evaluate(`document.querySelector('.history')?.scrollIntoView({ block: 'start' })`); await sleep(250);
    await shoot('04-history-current.png');
    await load('phase=applied', lang);
    return click('.run-card [aria-haspopup=menu]');
  });
  await sleep(350);
  await step('popup-menu', async () => { await shoot('05-popup-menu.png'); });
  await step('history-apply', async () => {
    await load('phase=ready&history=files', lang);
    await click('.history-toggle'); await sleep(300);
    await evaluate(`document.querySelector('.history')?.scrollIntoView({ block: 'start' })`); await sleep(250);
    await shoot('20-history-apply.png');
  });
  await step('tooltip', async () => {
    await load('phase=applied', lang);
    await click('#tab-combat'); await sleep(300);
    const target = await evaluate(`(() => { const list = [...document.querySelectorAll('.help-button')].map((b) => ({ r: b.getBoundingClientRect() })).filter((x) => x.r.top > 140 && x.r.bottom < innerHeight - 20 && x.r.width > 0).sort((a, b) => a.r.top - b.r.top); if (!list.length) return null; const r = list[0].r; return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    if (!target) return false;
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: target.x, y: target.y });
    await sleep(450);
    await shoot('06-tooltip.png');
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 });
  });
  await step('views', async () => {
    await load('phase=applied', lang);
    await view(1); await sleep(350); await shoot('07-view-saved.png');
    await view(2); await sleep(350); await shoot('08-view-transfer.png');
    await evaluate('window.scrollTo(0, document.documentElement.scrollHeight)'); await sleep(250); await shoot('09-view-transfer-bottom.png');
    await view(3); await sleep(350); await shoot('10-view-settings.png');
    await view(4); await sleep(350); await shoot('11-view-about.png');
  });
  await step('ready', async () => {
    await load('phase=ready', lang);
    await shoot('12-ready.png');
    if (!await click('.run-card button.primary.big')) return false;
    if (!await waitFor('.run-card button.primary.launch', 80)) return false;
    await sleep(500);
    await shoot('13-generated-apply.png');
    // a change of settings after the world was created: the stale-world note
    const changed = await evaluate(`(() => { const list = [...document.querySelectorAll('input.switch:not(:disabled)')]; const target = list[2] ?? list[0]; if (!target) return false; target.click(); return true; })()`);
    await sleep(500);
    if (!changed || !await evaluate("!!document.querySelector('.stale-warning')")) missing.push('stale-warning not shown');
    await evaluate(`document.querySelector('.run-card')?.scrollIntoView({ block: 'center' })`);
    await sleep(250);
    await shoot('14-generated-stale.png');
  });
  await step('failed', async () => {
    await load('phase=ready&generate=fail', lang);
    if (!await click('.run-card button.primary.big')) return false;
    if (!await waitFor('.generation-failed', 80)) return false;
    await sleep(400);
    await shoot('15-generation-failed.png');
  });
  await step('repair', async () => { await load('phase=repair', lang); await shoot('16-repair.png'); });
  await step('blocked', async () => { await load('phase=blocked', lang); await shoot('17-blocked.png'); });
  await step('readiness-missing', async () => { await load('phase=ready&components=missing', lang); await shoot('18-readiness-attention.png'); });
  await step('readiness-data', async () => { await load('phase=ready&components=data-failed', lang); await shoot('19-readiness-data-failed.png'); });
  console.log(`${lang}: ${written.length} screenshots${missing.length ? `; MISSING ${missing.join(' | ')}` : ''}`);
}
ws.close();
proc.kill();
try { rmSync(profile, { recursive: true, force: true }); } catch { /* the profile directory may still be locked by Chrome */ }
writeFileSync(path.join(out, 'README.txt'), `Screen-context screenshots, ${width}x${height} (wide: 1600). Produced by tools/i18n/qa/semantic-shots.mjs from the preview states.\n`);
