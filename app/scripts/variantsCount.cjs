/*
 * How loaded a screen is, counted in the page itself (the «10 вариантов» builder, 02/01/2027). Runs in the browser: no closures, no imports.
 *
 *   actions — different things to tap in sight: the same control on every row is one, a tab strip or a chip rail is one; not counted — the bottom
 *             bar's places, back, close, and a row that only opens itself;
 *   dark    — buttons filled with ink or a strong colour: what fights for «the main one» (the bottom bar's own round button is not counted);
 *   sizes   — different sizes of text;  words — words of two letters and more (sums and plates are not words);
 *   names   — what was counted, so a person can check the number.
 */
module.exports = function countScreen() {
  const W = innerWidth;
  const H = innerHeight;
  const sel = 'button, a[href], input, textarea, select, [role="button"], [role="tab"], [role="switch"], [role="checkbox"], [role="radio"], [role="slider"]';
  const rgb = (s) => (s.match(/[\d.]+/g) ?? []).map(Number);
  const seen = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8) return null;
    const x0 = Math.max(0, r.left), x1 = Math.min(W, r.right), y0 = Math.max(0, r.top), y1 = Math.min(H, r.bottom);
    if (x1 - x0 < Math.min(r.width, 24) * 0.6 || y1 - y0 < Math.min(r.height, 24) * 0.6) return null;
    const s = getComputedStyle(el);
    if (s.visibility === 'hidden' || Number(s.opacity) < 0.05) return null;
    for (const [a, b] of [[0.5, 0.5], [0.2, 0.5], [0.8, 0.5]]) {
      const hit = document.elementFromPoint(x0 + (x1 - x0) * a, y0 + (y1 - y0) * b);
      if (hit && (el === hit || el.contains(hit) || (hit.contains(el) && hit.closest('label') === hit))) return r;
    }
    return null;
  };
  const words = (el) => (el.getAttribute('aria-label') || el.placeholder || el.innerText || el.getAttribute('title') || '').replace(/\s+/g, ' ').trim();
  const look = (el) => `${el.tagName}.${[...el.classList].filter((c) => !/^m_|active|selected/.test(c)).sort().join('.')}`;
  const isBar = (el) => !!el.closest('.tab-bar, .tabbar, [data-tab-bar], .phone-tabs') || (el.matches('.tab-plus') && !document.querySelector('.screen[data-role="top"] .screen-bottom .sticky-bar'));
  const scrollsX = (el) => {
    for (let p = el.parentElement, i = 0; p && i < 4; p = p.parentElement, i += 1) if (/auto|scroll/.test(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth + 4) return p;
    return null;
  };
  const ids = new Map();
  const id = (o) => { if (!ids.has(o)) ids.set(o, ids.size); return ids.get(o); };
  const found = new Map();
  let dark = 0;
  const darkNames = [];
  for (const el of document.querySelectorAll(sel)) {
    if (isBar(el) || el.closest('[data-fb-ui], .nav-back') || (el.matches('.nav-glass') && el.closest('.nav-left'))) continue;
    const r = seen(el);
    if (!r) continue;
    const label = words(el);
    if (/^(назад|back|закрыть|close)$/i.test(label)) continue;
    const s = getComputedStyle(el);
    const c = rgb(s.backgroundColor);
    const lum = c.length >= 3 ? (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255 : 1;
    const strong = c.length >= 3 && (c[3] ?? 1) > 0.8 && (lum < 0.3 || (lum < 0.62 && Math.max(...c.slice(0, 3)) - Math.min(...c.slice(0, 3)) > 90));
    const tabs = el.closest('[role="tablist"], [role="radiogroup"], .mantine-SegmentedControl-root');
    if (strong && r.height >= 28 && r.width >= 28) { dark += 1; darkNames.push(label.slice(0, 30)); }
    // A wide row with others inside it, or standing in a list, opens itself: content, not a choice.
    if (!strong && !tabs && r.width > W * 0.6 && r.height >= 40 && !/INPUT|TEXTAREA|SELECT/.test(el.tagName) && el.closest('.list, .list-row, .job-lines, [data-row]')) continue;
    const rail = scrollsX(el);
    const row = el.closest('.list-row, [data-row]');
    const key = tabs ? `tabs${id(tabs)}` : rail && el.offsetHeight < 60 ? `rail${id(rail)}` : row ? `row ${look(el)}` : `${look(el)}|${label.slice(0, 40)}|${id(el)}`;
    if (!found.has(key)) found.set(key, tabs ? `вкладки (${label.slice(0, 16)}…)` : rail ? `лента (${label.slice(0, 16)}…)` : label.slice(0, 40) || look(el));
  }
  // (the strips of the app draw the chosen one as a pill of its own behind the word)
  for (const el of document.querySelectorAll(".scroll-tabs-pill")) {
    const r = el.getBoundingClientRect();
    const p = rgb(getComputedStyle(el).backgroundColor);
    if (r.width > 27 && r.top >= 0 && r.bottom <= H && p.length >= 3 && (p[3] ?? 1) > 0.8 && (p[0] + p[1] + p[2]) / 765 < 0.3 && el.checkVisibility({ visibilityProperty: true })) { dark += 1; darkNames.push("выбранное в ленте"); }
  }
  const sizes = new Set();
  let count = 0;
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let t = w.nextNode(); t; t = w.nextNode()) {
    const p = t.parentElement;
    if (!t.data.trim() || !p || p.closest('svg, style, script, .plate, [class*="plate"]') || isBar(p) || !seen(p)) continue;
    sizes.add(Math.round(parseFloat(getComputedStyle(p).fontSize)));
    count += (t.data.match(/\p{L}{2,}/gu) ?? []).length;
  }
  return { actions: found.size, dark, sizes: sizes.size, words: count, names: [...found.values()], darkNames, px: [...sizes].sort((a, b) => a - b) };
};
