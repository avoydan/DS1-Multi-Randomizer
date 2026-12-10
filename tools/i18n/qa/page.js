// Runs INSIDE the page of the dev preview (injected by tools/i18n/qa/layout-sweep.mjs). It only measures; it never changes the page except for
// scrolling and for opening popups on request. Every function returns plain JSON.
window.__qa = (() => {
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return false;
    const style = getComputedStyle(el);
    return style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity) !== 0;
  };
  const describe = (el) => {
    const text = (el.innerText || el.getAttribute('aria-label') || el.value || '').replace(/\s+/g, ' ').trim().slice(0, 48);
    const id = el.id ? `#${el.id}` : '';
    const cls = typeof el.className === 'string' && el.className ? `.${el.className.trim().split(/\s+/).slice(0, 2).join('.')}` : '';
    return `${el.tagName.toLowerCase()}${id}${cls}${text ? ` "${text}"` : ''}`;
  };
  const insideScroller = (el) => {
    for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (/(auto|scroll)/.test(style.overflowX) && node.scrollWidth > node.clientWidth + 1) return true;
    }
    return false;
  };
  const interactive = () => [...document.querySelectorAll('button, a[href], select, input:not([type=hidden]), textarea, [role=tab], summary')].filter(visible);

  /** Text that is cut off: the element hides its overflow and its content is wider / taller than it is. */
  const clipped = () => {
    const found = [];
    for (const el of document.querySelectorAll('body *')) {
      if (!visible(el) || el.closest('svg') || el.tagName === 'OPTION') continue;
      // by design: screen-reader-only text, and the Seed Code pill / line, which shows the start and end of a long code (the whole code is its title and the copy button)
      if (el.closest('.sr-only, .seed-pill, .seed-line')) continue;
      if (el.tagName === 'TEXTAREA' || el.tagName === 'PRE' || el.tagName === 'INPUT') continue;
      const style = getComputedStyle(el);
      const hidesX = /(hidden|clip)/.test(style.overflowX);
      const hidesY = /(hidden|clip)/.test(style.overflowY);
      const ellipsis = style.textOverflow === 'ellipsis';
      if ((hidesX || ellipsis) && el.scrollWidth > el.clientWidth + 1 && el.innerText && el.innerText.trim() !== '') found.push(`x: ${describe(el)} (${el.scrollWidth}>${el.clientWidth})`);
      else if (hidesY && el.scrollHeight > el.clientHeight + 1 && el.innerText && el.innerText.trim() !== '' && el.children.length === 0) found.push(`y: ${describe(el)} (${el.scrollHeight}>${el.clientHeight})`);
    }
    return found;
  };

  /** Product names that a line break cuts in the middle of the word ("Remaster / ed"): the name is allowed to wrap between words, never inside one. */
  const NAME_WORDS = /\b(Remastered|Randomizer)\b/g;
  const brokenNames = () => {
    const found = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (!parent || !visible(parent) || parent.closest('svg, script, style, textarea, .sr-only')) continue;
      const text = node.textContent;
      NAME_WORDS.lastIndex = 0;
      for (let match = NAME_WORDS.exec(text); match; match = NAME_WORDS.exec(text)) {
        const range = document.createRange();
        range.setStart(node, match.index);
        range.setEnd(node, match.index + match[0].length);
        const tops = [...new Set([...range.getClientRects()].filter((r) => r.width > 0.5).map((r) => Math.round(r.top / 4)))];
        if (tops.length > 1) found.push(`${match[0]} cut: ${describe(parent)}`);
      }
    }
    return found;
  };

  /** A button label stacked on three or more lines ("Prøv / på / nytt" in a squeezed grid column): the control is too narrow for its own text. */
  const tallButtons = () => {
    const found = [];
    for (const el of document.querySelectorAll('button, [role=button]')) {
      if (!visible(el) || el.closest('.category-tabs, .nav-list, .menu, svg')) continue;
      if ([...el.children].filter((child) => child.tagName.toLowerCase() !== 'svg').length > 1) continue; // composite buttons (title + note) stack on purpose
      // Only the boxes of the label text count (not the icon, not a wrapper box that spans two lines). One line can still hold several text boxes (the text of each font that renders part of the label, e.g. Latin and CJK fallback, with different heights): group them by their vertical centre, not by a rounded top.
      const centres = [];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent.trim() || node.parentElement.closest('svg')) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const r of range.getClientRects()) if (r.width > 0.5 && r.height > 4) centres.push({ c: r.top + r.height / 2, h: r.height });
      }
      centres.sort((a, b) => a.c - b.c);
      const lines = [];
      for (const box of centres) {
        const last = lines[lines.length - 1];
        if (last && box.c - last.c < Math.max(6, 0.45 * Math.min(box.h, last.h))) last.c = Math.max(last.c, box.c); else lines.push({ c: box.c, h: box.h });
      }
      if (lines.length >= 3) found.push(`${lines.length} lines: ${describe(el)}`);
    }
    return found;
  };

  /** Controls that stick out of the window (not counting controls inside an intentional scroller). */
  const offscreen = () => {
    const width = document.documentElement.clientWidth;
    return interactive().filter((el) => {
      const r = el.getBoundingClientRect();
      return (r.right > width + 0.5 || r.left < -0.5) && !insideScroller(el);
    }).map(describe);
  };

  /** Controls that overlap each other (two different controls, neither inside the other). */
  const overlaps = () => {
    const items = interactive().filter((el) => el.tagName !== 'INPUT' || el.type !== 'checkbox').map((el) => ({ el, r: el.getBoundingClientRect() }));
    const found = [];
    for (let i = 0; i < items.length; i += 1) {
      for (let j = i + 1; j < items.length; j += 1) {
        const a = items[i];
        const b = items[j];
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
        const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
        const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
        if (w > 2 && h > 2) found.push(`${describe(a.el)} X ${describe(b.el)}`);
      }
    }
    return found;
  };

  const tooSmall = () => {
    const found = new Set();
    for (const el of document.querySelectorAll('body *')) {
      if (!visible(el) || !el.childNodes.length) continue;
      const own = [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim() !== '');
      if (own && parseFloat(getComputedStyle(el).fontSize) < 11) found.add(describe(el));
    }
    return [...found];
  };

  const header = () => {
    const nav = document.querySelector('.category-tabs');
    const brand = document.querySelector('.brand-block');
    const tabs = nav ? [...nav.querySelectorAll('button')] : [];
    const width = document.documentElement.clientWidth;
    const navRect = nav ? nav.getBoundingClientRect() : null;
    const hidden = tabs.filter((tab) => {
      const r = tab.getBoundingClientRect();
      const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
      return r.left < -0.5 || r.right > width + 0.5 || !hit || !tab.contains(hit);
    }).map((tab) => tab.id);
    const brandParts = brand ? [...brand.querySelectorAll('.brand-text > *')].map((el) => { const range = document.createRange(); range.selectNodeContents(el); return range.getBoundingClientRect(); }) : [];
    const brandOverlap = navRect ? brandParts.filter((r) => r.left < navRect.right - 0.5 && r.right > navRect.left + 0.5 && r.top < navRect.bottom - 0.5 && r.bottom > navRect.top + 0.5).length : 0;
    const lines = tabs.map((tab) => { const span = tab.querySelector('span'); if (!span) return 1; const range = document.createRange(); range.selectNodeContents(span); return Math.round(range.getBoundingClientRect().height / (parseFloat(getComputedStyle(span).lineHeight) || 18)); });
    const tabTextClipped = tabs.filter((tab) => { const span = tab.querySelector('span'); return span && span.scrollWidth > span.clientWidth + 1; }).map((tab) => tab.id);
    return {
      layout: navRect && brand && navRect.left >= brand.getBoundingClientRect().right - 0.5 ? 'wide' : 'compact',
      tabsHidden: hidden, tabLines: lines, tabTextClipped, brandOverlap,
      navScrolls: nav ? nav.scrollWidth > nav.clientWidth + 1 : null,
      tabRows: [...new Set(tabs.map((tab) => Math.round(tab.getBoundingClientRect().top)))].length,
    };
  };

  const footer = () => {
    const version = document.querySelector('.sidebar .version');
    if (!version) return { present: false };
    const r = version.getBoundingClientRect();
    const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
    return { present: true, visible: !!hit && version.contains(hit), gapToBottom: +(innerHeight - r.bottom).toFixed(1), text: version.innerText.trim() };
  };

  const stickyNav = () => {
    const total = document.documentElement.scrollHeight - innerHeight;
    const results = [];
    for (const y of [0, Math.round(total / 2), Math.max(total - 24, 0)]) {
      window.scrollTo(0, y);
      const nav = document.querySelector('.category-tabs');
      const r = nav.getBoundingClientRect();
      const active = nav.querySelector('button[aria-selected="true"]');
      const ar = active.getBoundingClientRect();
      const hit = document.elementFromPoint((ar.left + ar.right) / 2, (ar.top + ar.bottom) / 2);
      results.push({ y, navInView: r.top >= -0.5 && r.bottom <= innerHeight, activeReachable: !!hit && active.contains(hit) });
    }
    window.scrollTo(0, 0);
    return results;
  };

  const snapshot = () => ({
    docW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth,
    hOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 0.5,
    clipped: clipped(), offscreen: offscreen(), overlaps: overlaps(), tooSmall: tooSmall(), brokenNames: brokenNames(), tallButtons: tallButtons(),
  });

  /** The popup currently open (menu or tooltip): is it inside the window? */
  const popup = (selector) => {
    const el = document.querySelector(selector);
    if (!el || !visible(el)) return null;
    const r = el.getBoundingClientRect();
    const width = document.documentElement.clientWidth;
    return { l: +r.left.toFixed(1), r: +r.right.toFixed(1), t: +r.top.toFixed(1), b: +r.bottom.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1), clientW: width, innerH: innerHeight, inside: r.left >= 7.5 && r.right <= width - 7.5 && r.top >= 7.5 && r.bottom <= innerHeight - 7.5, docW: document.documentElement.scrollWidth };
  };

  /** Does every character render with a real glyph? A character whose picture equals the picture of a code point no font has (or is blank) is missing. */
  const glyphs = (characters) => {
    const family = getComputedStyle(document.body).fontFamily;
    const canvas = document.createElement('canvas');
    canvas.width = 48; canvas.height = 48; canvas.lang = document.documentElement.lang;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const paint = (character, weight) => {
      ctx.clearRect(0, 0, 48, 48);
      ctx.font = `${weight} 28px ${family}`;
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#000';
      ctx.fillText(character, 4, 4);
      const data = ctx.getImageData(0, 0, 48, 48).data;
      let hash = 0; let ink = 0;
      for (let i = 3; i < data.length; i += 4) { hash = (hash * 31 + data[i]) >>> 0; if (data[i] > 0) ink += 1; }
      return { hash, ink };
    };
    const missing = [];
    for (const weight of ['400', '700']) {
      const references = [0x10fffd, 0xffff, 0xe0fff, 0x10ffff].map((cp) => paint(String.fromCodePoint(cp), weight));
      for (const character of characters) {
        const cp = character.codePointAt(0);
        if (cp <= 0x20 || (cp >= 0x7f && cp <= 0xa0) || (cp >= 0x200b && cp <= 0x200f) || cp === 0x2060 || cp === 0xfeff || (cp >= 0x2028 && cp <= 0x202f) || cp === 0x3000 || cp === 0x2009 || cp === 0x202f || cp === 0x00ad) continue;
        const image = paint(character, weight);
        if (image.ink === 0 || references.some((reference) => reference.hash === image.hash && reference.ink > 0)) missing.push(`${character} U+${cp.toString(16).toUpperCase().padStart(4, '0')} (${weight})`);
      }
    }
    return [...new Set(missing)];
  };

  return { snapshot, header, footer, stickyNav, popup, glyphs, interactive: () => interactive().length };
})();
