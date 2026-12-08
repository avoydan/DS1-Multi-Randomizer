// 1.0.0 UI gate: the responsive header (two modes, one brand size), the sticky navigation, the sidebar as a fixed column with the version as its footer, and the one global
// readiness status. The geometry itself is measured in a real browser (docs/UI_ARCHITECTURE.md, "Header modes"); these tests pin the rules that keep it that way.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import * as readiness from './readiness.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, '..');
const css = readFileSync(path.join(src, 'styles.css'), 'utf8').replace(/\r\n/gu, '\n');
const read = (...parts) => readFileSync(path.join(src, ...parts), 'utf8').replace(/\r\n/gu, '\n');
const resources = Object.fromEntries(['en', 'pl'].map((language) => [language, Object.fromEntries(readdirSync(path.join(src, 'locales', language)).filter((name) => name.endsWith('.json')).map((name) => [name.replace(/\.json$/u, ''), JSON.parse(read('locales', language, name))]))]));

/** The media blocks of the stylesheet as [condition, body] (the blocks are flat enough for a brace counter). */
function mediaBlocks() {
  const blocks = [];
  for (const match of css.matchAll(/@media ([^{]+)\{/gu)) {
    let depth = 1;
    let index = match.index + match[0].length;
    while (depth > 0 && index < css.length) { depth += css[index] === '{' ? 1 : css[index] === '}' ? -1 : 0; index += 1; }
    blocks.push([match[1].trim(), css.slice(match.index + match[0].length, index - 1)]);
  }
  return blocks;
}
/** The bodies of the top-level (column 0) rules of one selector; rules inside media blocks are indented and not counted. */
const rulesOf = (selector) => [...css.matchAll(new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}\\s*\\{([^}]*)\\}`, 'gu'))].map((match) => match[2]);

test('the brand has one size at every width: no media query touches its size, its column or its font, and nothing keys on the window height', () => {
  for (const [condition, body] of mediaBlocks()) {
    assert.doesNotMatch(condition, /max-height|min-height/u, `a height-based media query (${condition}) must not exist: it shrank the brand on short windows`);
    // Below 761px (the single-column phone layout) is outside the desktop window's minimum width (980px): the art is dropped there on purpose.
    if (/^\(max-width:\s*7[0-6]\d?px\)$/u.test(condition)) continue;
    assert.doesNotMatch(body, /\.brand-(top|name|game|text|sword)\s*\{[^}]*(font-size|height|letter-spacing)/u, `${condition}: the brand art or text size changes with the width`);
    assert.doesNotMatch(body, /\.brand-block\s*\{[^}]*(width|min-width|height)\s*:\s*\d/u, `${condition}: the brand column changes with the width`);
  }
  assert.equal(rulesOf('.brand-top').length, 1, 'one .brand-top rule');
  assert.equal(rulesOf('.brand-block').length, 1, 'one top-level .brand-block rule');
  assert.match(css, /--brand-w:\s*328px/u);
});

test('two header modes only: compact by default, wide from 1400px, and the wide threshold leaves every tab label on one line', () => {
  const wide = mediaBlocks().filter(([condition]) => /min-width:\s*1400px/u.test(condition));
  assert.equal(wide.length, 1, 'exactly one WIDE block');
  assert.match(wide[0][1], /\.app-header\s*\{[^}]*grid-template-columns:\s*max-content minmax\(0, 1fr\)/u);
  // The default (compact) header is one column: brand on its own row, the tabs under it. No flex wrapping tricks, no second breakpoint for the header.
  assert.match(rulesOf('.app-header')[0], /display:\s*grid;[^}]*grid-template-columns:\s*minmax\(0, 1fr\)/u);
  assert.doesNotMatch(css, /\.app-header\s*\{[^}]*flex-wrap/u);
  const headerBreakpoints = mediaBlocks().filter(([, body]) => /\.app-header\s*\{[^}]*grid-template-columns/u.test(body));
  assert.equal(headerBreakpoints.length, 1, 'the header changes layout at ONE breakpoint');
  // Arithmetic of the threshold (measured in a real browser: the longest label, "Wrogowie i bossowie", is 151px wide at 15px bold; a tab has 6px padding each side).
  const brand = 328; const padding = 14 + 24; const gap = 22; const scrollbar = 15; const border = 2;
  const tab = (1400 - scrollbar - padding - brand - gap - border) / 6;
  assert.ok(tab >= 151 + 12 + 2, `a tab at the breakpoint is ${tab.toFixed(1)}px: the longest label would wrap`);
  const wrapsBelow = 6 * (151 + 12) + border + padding + brand + gap + scrollbar;
  assert.ok(1400 >= wrapsBelow + 10 && 1400 <= 1440, `the breakpoint (1400) sits just above the width where the longest label starts to wrap (${wrapsBelow}) and below 1440`);
});

test('the header is sticky (CSS only): all of it in WIDE, only the tab row in COMPACT, and what sits below it starts below the pinned part', () => {
  const header = rulesOf('.app-header')[0];
  assert.match(header, /position:\s*sticky/u);
  assert.match(header, /top:\s*calc\(-1 \* var\(--brand-row\)\)/u, 'compact: the brand row scrolls away, the tabs stay');
  assert.match(header, /z-index:\s*3\d/u);
  assert.doesNotMatch(read('ui', 'AppHeader.tsx'), /addEventListener|scroll|IntersectionObserver|useLayoutEffect/u, 'no scroll tracking in script');
  const wide = mediaBlocks().find(([condition]) => /min-width:\s*1400px/u.test(condition))[1];
  assert.match(wide, /--pin-h:\s*151px/u);
  assert.match(wide, /\.app-header\s*\{[^}]*top:\s*0/u, 'wide: the whole header stays');
  assert.match(css, /--pin-h:\s*125px/u, 'compact: the pinned part is the tab row');
  assert.match(css, /\.game-side\s*\{[^}]*top:\s*calc\(var\(--pin-h\) \+ 14px\)/u, 'the run panel sticks below the pinned header');
  assert.match(css, /html\s*\{[^}]*scroll-padding-top:\s*var\(--pin-h\)/u, 'keyboard focus is never hidden under the header');
  // Opaque: the header paints its own dark base under the art, so cards scrolling underneath never show through.
  assert.match(css, /\.app-header[^]*?var\(--header-ruins\)[^;]*#07090d;/u);
});

test('the sidebar is a fixed column: navigation on top, flexible empty area, the version alone at the bottom edge, no status widget', () => {
  const sidebarRule = rulesOf('.sidebar')[0];
  assert.match(sidebarRule, /display:\s*flex;\s*flex-direction:\s*column/u);
  assert.doesNotMatch(sidebarRule, /overflow|height:|position:/u, 'an overflow or a fixed height on the column would stop the sticky parts or reintroduce a magic offset');
  assert.match(rulesOf('.sidebar-top')[0], /position:\s*sticky;\s*top:\s*var\(--pin-h\)/u);
  const foot = rulesOf('.sidebar-foot')[0];
  assert.match(foot, /position:\s*sticky;\s*bottom:\s*0/u);
  assert.match(foot, /margin-top:\s*auto/u);
  assert.doesNotMatch(css, /(^|\n)\.status\b/u, 'the status pill styles are gone');
  const sidebar = read('ui', 'Sidebar.tsx');
  assert.doesNotMatch(sidebar, /app\.status|className=\{?[`"']status|online|offline|backend/u, 'the sidebar carries no readiness/status widget');
  const foots = sidebar.match(/<div className="sidebar-foot">([^]*?)<\/div>/u);
  assert.ok(foots, 'a sidebar footer exists');
  assert.equal([...foots[1].matchAll(/<(?!\/)[a-z]+/gu)].length, 1, 'the footer holds exactly one element');
  assert.match(foots[1], /className="version"/u);
  for (const language of ['en', 'pl']) {
    assert.equal(resources[language].app.status, undefined, `${language}: the old sidebar status texts are gone`);
    assert.match(resources[language].app.nav.version, /\{\{version\}\}/u);
  }
});

test('the global readiness card replaces the fog-only card: new words in both languages, the old texts are gone', () => {
  assert.equal(resources.pl.game.components.ready, 'Wszystkie randomizery gotowe');
  assert.equal(resources.en.game.components.ready, 'All randomizers ready');
  assert.equal(resources.pl.game.components.attention, 'Randomizery wymagają uwagi');
  assert.equal(resources.en.game.components.attention, 'Randomizers need attention');
  for (const language of ['en', 'pl']) {
    for (const key of ['checking', 'preparing', 'ready', 'readyNote', 'attention', 'retry']) assert.ok(String(resources[language].game.components[key] ?? '').trim(), `${language}: game.components.${key}`);
    assert.equal(resources[language].game.world, undefined, `${language}: game.world is gone`);
    for (const code of ['READINESS_BACKEND_OFFLINE', 'READINESS_COMPONENTS_MISSING', 'READINESS_CANNOT_CHECK']) assert.ok(resources[language].errors.codes[code], `${language}: ${code}`);
  }
  const everything = JSON.stringify(resources);
  assert.doesNotMatch(everything, /Randomizer mgieł gotowy|Fog randomizer ready/u);
  const component = read('Readiness.tsx');
  assert.doesNotMatch(component, /game\.world\./u);
  assert.match(component, /summarizeReadiness\(/u, 'the card renders the pure verdict');
});

const ok = { kind: 'ready' };
const base = { backend: true, game: 'ready', engines: ok, worldData: ok };

test('global readiness is green only when every required component reported success', () => {
  assert.deepEqual(readiness.summarizeReadiness(base), { kind: 'ready' });
  // Every single missing answer or failure prevents "ready".
  for (const key of ['engines', 'worldData']) {
    for (const check of [{ kind: 'idle' }, { kind: 'checking' }, { kind: 'failed', code: 'X' }]) {
      const verdict = readiness.summarizeReadiness({ ...base, [key]: check });
      assert.notEqual(verdict.kind, 'ready', `${key}=${check.kind}`);
    }
  }
  for (const game of ['pending', 'blocked']) assert.notEqual(readiness.summarizeReadiness({ ...base, game }).kind, 'ready', `game=${game}`);
  for (const backend of [null, false]) assert.notEqual(readiness.summarizeReadiness({ ...base, backend }).kind, 'ready', `backend=${backend}`);
});

test('global readiness shows the specific problem, and an offline engine overrides everything', () => {
  assert.deepEqual(readiness.summarizeReadiness({ ...base, engines: { kind: 'failed', code: 'READINESS_COMPONENTS_MISSING', detail: 'fog: missing' }, worldData: { kind: 'idle' } }), { kind: 'attention', code: 'READINESS_COMPONENTS_MISSING', detail: 'fog: missing' });
  assert.deepEqual(readiness.summarizeReadiness({ ...base, worldData: { kind: 'failed', code: 'WORLD_DATA_RECONSTRUCTION_FAILED' } }), { kind: 'attention', code: 'WORLD_DATA_RECONSTRUCTION_FAILED' });
  assert.deepEqual(readiness.summarizeReadiness({ ...base, backend: false }), { kind: 'attention', code: 'READINESS_BACKEND_OFFLINE' });
  assert.deepEqual(readiness.summarizeReadiness({ ...base, backend: false, game: 'blocked' }), { kind: 'attention', code: 'READINESS_BACKEND_OFFLINE' });
  // Nothing to say while the engine starts or while the game card explains the game problem.
  assert.deepEqual(readiness.summarizeReadiness({ ...base, backend: null }), { kind: 'hidden' });
  assert.deepEqual(readiness.summarizeReadiness({ ...base, game: 'blocked' }), { kind: 'hidden' });
  assert.deepEqual(readiness.summarizeReadiness({ ...base, worldData: { kind: 'checking' } }), { kind: 'checking', preparing: true });
});

test('the packaged-component verdict: an empty or partial engine status is never a pass', () => {
  const engine = (name, ready) => ({ name, ready, mode: ready ? 'executable' : 'missing', detail: ready ? 'present' : 'missing files' });
  assert.deepEqual(readiness.engineCheck([engine('combined', true), engine('fog', true)]), { kind: 'ready' });
  assert.equal(readiness.engineCheck([engine('combined', true), engine('fog', false)]).kind, 'failed');
  assert.match(readiness.engineCheck([engine('combined', true), engine('fog', false)]).detail, /fog: missing files/u);
  assert.equal(readiness.engineCheck([]).kind, 'failed');
  assert.equal(readiness.engineCheck(undefined).kind, 'failed');
});
