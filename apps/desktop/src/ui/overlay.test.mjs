// 1.0.0 UI gate: popups never leave the window. The geometry (flip / shift / clamp) is a pure function, pinned here for the right edge, the left edge, the bottom edge, a window
// narrower than the popup and the exact situation that was reported (the Seed menu of the run panel at a ~1297px window); the structure tests pin that every menu of the
// application goes through the one shared component and that nothing hides a horizontal overflow instead of preventing it. The real-browser matrix lives in docs/UI_ARCHITECTURE.md.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { placeOverlay } from './overlay.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, '..');
const read = (...parts) => readFileSync(path.join(src, ...parts), 'utf8').replace(/\r\n/gu, '\n');

const MARGIN = 8;
/** The popup's rectangle after the placement, with the size actually used (the width is limited by the placement, the height as well). */
function rectOf(request, result) {
  const width = Math.min(request.size.width, result.maxWidth);
  const height = Math.min(request.size.height, result.maxHeight);
  return { left: result.left, top: result.top, right: result.left + width, bottom: result.top + height, width, height };
}
function assertInside(request, label) {
  const result = placeOverlay({ margin: MARGIN, ...request });
  const rect = rectOf(request, result);
  assert.ok(rect.left >= MARGIN, `${label}: left ${rect.left} < ${MARGIN}`);
  assert.ok(rect.top >= MARGIN, `${label}: top ${rect.top} < ${MARGIN}`);
  assert.ok(rect.right <= request.viewport.width - MARGIN + 1e-9, `${label}: right ${rect.right} > ${request.viewport.width - MARGIN}`);
  assert.ok(rect.bottom <= request.viewport.height - MARGIN + 1e-9, `${label}: bottom ${rect.bottom} > ${request.viewport.height - MARGIN}`);
  return { result, rect };
}

test('right edge: a menu whose trigger sits at the right edge opens to the left and stays inside the window', () => {
  const request = { trigger: { left: 1250, top: 300, width: 38, height: 38 }, size: { width: 190, height: 160 }, viewport: { width: 1296, height: 818 } };
  const { result, rect } = assertInside(request, 'right edge');
  assert.equal(result.horizontal, 'end', 'the menu grows to the left when it does not fit to the right');
  assert.ok(rect.right <= 1296 - MARGIN);
  assert.equal(rect.right, 1250 + 38, 'aligned with the trigger\'s right edge');
});

test('the reported case: the Seed menu at a ~1297px window, a trigger 6px from the right edge, never widens the document', () => {
  // The old menu was `position: absolute; left: 0; min-width: 190px` under a trigger at x=1253..1291: it ended at 1443 and the document got a horizontal scrollbar.
  const request = { trigger: { left: 1253, top: 612, width: 38, height: 38 }, size: { width: 230, height: 142 }, viewport: { width: 1297, height: 818 } };
  const { result, rect } = assertInside(request, 'reported case');
  assert.ok(rect.right <= 1297 - MARGIN, `the right edge ${rect.right} must be inside the window`);
  assert.equal(result.horizontal, 'end');
  // The trigger's own right edge (1291) is 6px from the window edge, inside the 8px margin: the menu is end-aligned (left 1061) and shifted by the 2px that are left over.
  assert.equal(rect.left, 1297 - MARGIN - 230);
  assert.ok(rect.right > 1253, 'flipped, not teleported: it still hangs from the trigger');
});

test('left edge: an end-aligned menu whose trigger is at the left edge is shifted in, not clipped', () => {
  const request = { trigger: { left: 2, top: 200, width: 38, height: 38 }, size: { width: 220, height: 120 }, viewport: { width: 1200, height: 800 }, prefer: { horizontal: 'end' } };
  const { result, rect } = assertInside(request, 'left edge');
  assert.equal(result.horizontal, 'start', 'flips to grow to the right');
  assert.ok(rect.left >= MARGIN);
  // A start-aligned menu with a trigger left of the margin is clamped.
  const clamped = assertInside({ trigger: { left: -30, top: 200, width: 38, height: 38 }, size: { width: 200, height: 100 }, viewport: { width: 1200, height: 800 } }, 'trigger partly outside');
  assert.equal(clamped.rect.left, MARGIN);
});

test('bottom edge: a menu that does not fit below the trigger opens above it, and is inside the window either way', () => {
  const request = { trigger: { left: 400, top: 770, width: 38, height: 38 }, size: { width: 200, height: 200 }, viewport: { width: 1200, height: 818 } };
  const { result, rect } = assertInside(request, 'bottom edge');
  assert.equal(result.vertical, 'above');
  assert.ok(rect.bottom <= 770 - 4 + 1e-9, 'above the trigger with the gap');
  const roomy = placeOverlay({ margin: MARGIN, trigger: { left: 400, top: 100, width: 38, height: 38 }, size: { width: 200, height: 200 }, viewport: { width: 1200, height: 818 } });
  assert.equal(roomy.vertical, 'below', 'the preferred side when it fits');
  assert.equal(roomy.top, 100 + 38 + 4);
});

test('a menu taller than the window is limited (it scrolls inside itself) and the shift keeps it inside', () => {
  const request = { trigger: { left: 400, top: 300, width: 38, height: 38 }, size: { width: 200, height: 2000 }, viewport: { width: 1200, height: 600 } };
  const { result, rect } = assertInside(request, 'taller than the window');
  assert.equal(result.maxHeight, 600 - 2 * MARGIN);
  assert.equal(rect.height, 600 - 2 * MARGIN);
  assert.equal(rect.top, MARGIN);
});

test('a window narrower than the popup: the popup is limited to the window, so its text wraps instead of forcing the document wider', () => {
  const request = { trigger: { left: 300, top: 300, width: 38, height: 38 }, size: { width: 520, height: 120 }, viewport: { width: 360, height: 700 } };
  const { result, rect } = assertInside(request, 'narrow window');
  assert.equal(result.maxWidth, 360 - 2 * MARGIN);
  assert.equal(rect.left, MARGIN);
  assert.equal(rect.right, 360 - MARGIN);
});

test('sweep: for every window width of the QA matrix, every trigger position and both preferences the popup is inside the window', () => {
  const widths = [900, 967, 1100, 1266, 1280, 1296, 1297, 1366, 1447, 1600, 1920];
  const sizes = [{ width: 190, height: 120 }, { width: 262, height: 160 }, { width: 520, height: 260 }];
  for (const width of widths) {
    for (const height of [600, 818, 1080]) {
      for (const size of sizes) {
        for (let x = -20; x <= width + 20; x += 37) {
          for (let y = 0; y <= height; y += 61) {
            for (const horizontal of ['start', 'end']) {
              for (const vertical of ['below', 'above']) {
                assertInside({ trigger: { left: x, top: y, width: 38, height: 38 }, size, viewport: { width, height }, prefer: { horizontal, vertical } }, `${width}x${height} trigger ${x},${y} size ${size.width}x${size.height} ${horizontal}/${vertical}`);
              }
            }
          }
        }
      }
    }
  }
});

test('structure: every popup menu goes through the one shared component, nothing is positioned absolutely under its trigger', () => {
  const tsx = (dir) => readdirSync(path.join(src, dir), { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? tsx(path.join(dir, entry.name)) : /\.tsx?$/u.test(entry.name) ? [path.join(dir, entry.name)] : []));
  const files = ['.', ...['ui', 'i18n']].flatMap((dir) => (dir === '.' ? readdirSync(src).filter((name) => /\.tsx$/u.test(name)) : tsx(dir))).map((file) => file.replace(/\\/gu, '/'));
  const menuOwners = files.filter((file) => /role="menu"/u.test(read(file)));
  assert.deepEqual(menuOwners, ['ui/PopupMenu.tsx'], 'role="menu" is rendered in exactly one place');
  assert.deepEqual(files.filter((file) => /className="menu"|menu-anchor/u.test(read(file))), ['ui/PopupMenu.tsx'].filter((file) => /className="menu"/u.test(read(file))), 'no menu markup or wrapper class outside the shared component');
  for (const file of ['App.tsx', 'RunHistoryPanel.tsx']) {
    assert.match(read(file), /<PopupMenu\b/u, `${file} uses the shared PopupMenu`);
    assert.doesNotMatch(read(file), /aria-haspopup/u, `${file} does not build its own menu trigger`);
  }
  const popup = read('ui', 'PopupMenu.tsx');
  assert.match(popup, /createPortal\(/u, 'the menu is rendered in a portal');
  assert.match(popup, /placeOverlay\(/u, 'and positioned by the overlay model');
  const help = read('ui', 'HelpPanel.tsx');
  assert.match(help, /createPortal\(/u);
  assert.match(help, /placeOverlay\(/u, 'the help tooltip uses the same model');
});

test('styles: popups are fixed, bounded by the window, and no rule hides a horizontal overflow of the page', () => {
  const css = read('styles.css');
  const rule = (selector) => [...css.matchAll(new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}\\s*\\{([^}]*)\\}`, 'gu'))].map((match) => match[2]).join(' ');
  for (const selector of ['.menu', '.help-tip']) {
    const body = rule(selector);
    assert.match(body, /position:\s*fixed/u, `${selector} is position: fixed (out of the document flow)`);
    assert.match(body, /max-width:\s*calc\(100vw - 16px\)/u, `${selector} is never wider than the window`);
  }
  assert.doesNotMatch(css, /\.menu-anchor/u, 'the old wrapper (position: relative) is gone');
  // overflow-x masking of the page: html / body / the application shell must not clip horizontally.
  for (const selector of ['html', 'body', '#root', '.app-shell', '.content', '.workspace']) {
    assert.doesNotMatch(rule(selector), /overflow(-x)?:\s*(hidden|clip)/u, `${selector} must not mask a horizontal overflow`);
  }
});
