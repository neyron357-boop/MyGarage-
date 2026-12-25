/*
 * Runs in the page: the screen as it stands → markup of its own (inline styles, the code's class names), with every colour
 * read twice — in the light theme and in the dark one — and left as a placeholder the build turns into a token.
 *   @@C{light|dark|ctx}@@   a colour (ctx: text | bg | line | fx)
 *   @@A{key}@@              a picture (its bytes come beside the markup)
 */
(() => {
  const INHERITED = ['color', 'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'word-spacing', 'text-align', 'text-transform', 'text-indent', 'white-space-collapse', 'text-wrap-mode', 'text-wrap-style', 'word-break', 'overflow-wrap', 'hyphens', 'direction', 'visibility', 'list-style-type', 'font-variant-numeric', 'font-feature-settings', 'border-collapse', 'border-spacing', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'stroke-dashoffset', 'fill-opacity', 'stroke-opacity', 'fill-rule', 'paint-order', 'text-anchor', '-webkit-text-fill-color', 'text-shadow'];
  const OWN = ['display', 'box-sizing', 'position', 'top', 'right', 'bottom', 'left', 'z-index', 'float', 'clear', 'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height', 'aspect-ratio', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'flex-direction', 'flex-wrap', 'flex-grow', 'flex-shrink', 'flex-basis', 'justify-content', 'align-items', 'align-self', 'align-content', 'justify-items', 'justify-self', 'order', 'row-gap', 'column-gap', 'grid-template-columns', 'grid-template-rows', 'grid-template-areas', 'grid-auto-flow', 'grid-auto-columns', 'grid-auto-rows', 'grid-column-start', 'grid-column-end', 'grid-row-start', 'grid-row-end', 'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width', 'border-top-style', 'border-right-style', 'border-bottom-style', 'border-left-style', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color', 'border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius', 'corner-shape', 'background-color', 'background-image', 'background-size', 'background-position-x', 'background-position-y', 'background-repeat', 'background-clip', 'background-origin', 'box-shadow', 'opacity', 'overflow-x', 'overflow-y', 'object-fit', 'object-position', 'transform', 'transform-origin', 'transform-box', 'translate', 'scale', 'rotate', 'filter', 'backdrop-filter', 'clip-path', 'mask-image', 'mask-size', 'mask-position', 'mask-repeat', 'mask-composite', 'mask-mode', 'mask-clip', 'mask-origin', 'text-overflow', 'text-decoration-line', 'text-decoration-color', 'text-decoration-style', 'text-decoration-thickness', 'text-underline-offset', 'vertical-align', '-webkit-line-clamp', '-webkit-box-orient', 'isolation', 'mix-blend-mode', 'outline-width', 'outline-style', 'outline-color', 'outline-offset', 'appearance', 'table-layout', 'contain', 'container-type', 'writing-mode', 'column-count', 'field-sizing', 'pointer-events', 'stop-color', 'stop-opacity'];
  const COLOR = new Set(['color', 'fill', 'stroke', '-webkit-text-fill-color', 'background-color', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color', 'text-decoration-color', 'outline-color', 'stop-color']);
  const PAINTED = ['box-shadow', 'text-shadow', 'background-image', 'mask-image', 'filter', 'backdrop-filter'];
  const SKIP_TAG = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'LINK', 'META', 'IFRAME', 'AUDIO', 'TITLE']);
  let SKIP_SEL = '.haptic-hit, .haptic-switch, .haptic-label, [data-focus-guard], .mantine-VisuallyHidden-root, .vh, .sr-only, .mantine-Notifications-root, .zam-says, [data-zam-says], [data-feedback-root], .fb-root, .screen:not([data-role="top"]):not([data-keep])';

  const hex2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const colorCache = new Map();
  /** Any computed colour → #rrggbb or #rrggbbaa. */
  function norm(c) {
    if (c == null) return c;
    c = String(c).trim();
    if (colorCache.has(c)) return colorCache.get(c);
    let out = c;
    let m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(c);
    let v = null;
    if (m) v = [+m[1], +m[2], +m[3], m[4] == null ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : +m[4]];
    else if ((m = /^color\(srgb\s+([-\d.e]+)\s+([-\d.e]+)\s+([-\d.e]+)(?:\s*\/\s*([\d.e-]+))?\s*\)$/.exec(c))) v = [m[1] * 255, m[2] * 255, m[3] * 255, m[4] == null ? 1 : +m[4]];
    else if (/^(oklab|oklch|lab|lch|color)\(/.test(c)) {
      probe.clearRect(0, 0, 1, 1);
      probe.fillStyle = '#000';
      probe.fillStyle = c;
      probe.fillRect(0, 0, 1, 1);
      const d = probe.getImageData(0, 0, 1, 1).data;
      v = [d[0], d[1], d[2], d[3] / 255];
    } else if (c === 'transparent') v = [0, 0, 0, 0];
    if (v) out = '#' + hex2(v[0]) + hex2(v[1]) + hex2(v[2]) + (v[3] >= 0.999 ? '' : hex2(v[3] * 255));
    colorCache.set(c, out);
    return out;
  }
  const COLOR_FN = /(?:rgba?|color|oklab|oklch|lab|lch)\((?:[^()]|\([^()]*\))*\)/g;

  /* What a bare element of a tag looks like under the artboard's own reset; which inherited properties the tag sets itself. */
  const RESET = '*,*::before,*::after{box-sizing:border-box}button,input,textarea,select{margin:0;padding:0;border:0;background:none;font:inherit;color:inherit;letter-spacing:inherit;text-align:inherit;appearance:none;border-radius:0;outline:0}h1,h2,h3,h4,h5,h6,p,ul,ol,li,dl,dd,dt,figure,blockquote,pre,fieldset{margin:0;padding:0;border:0;font:inherit;list-style:none}a{color:inherit;text-decoration:none}b,strong{font-weight:inherit}em,i{font-style:inherit}small,code,mark,sub,sup{font:inherit;color:inherit;background:none}table{border-collapse:separate;border-spacing:0;text-indent:0;font:inherit;color:inherit}th,td{padding:0;font:inherit;text-align:inherit;vertical-align:inherit}img,svg,video,canvas{display:block}input::placeholder,textarea::placeholder{opacity:1}*{scrollbar-width:none}textarea{resize:none}';
  const box = document.createElement('iframe');
  box.style.cssText = 'position:fixed;left:-9999px;top:0;width:600px;height:400px;border:0;visibility:hidden';
  const SENT = { color: 'rgb(1, 2, 3)', 'font-family': 'sentinel', 'font-size': '31px', 'font-weight': '350', 'font-style': 'italic', 'line-height': '37px', 'letter-spacing': '3px', 'word-spacing': '5px', 'text-align': 'right', 'text-transform': 'uppercase', 'text-indent': '7px', 'white-space-collapse': 'preserve', 'text-wrap-mode': 'nowrap', 'text-wrap-style': 'stable', 'word-break': 'break-all', 'overflow-wrap': 'anywhere', hyphens: 'auto', direction: 'rtl', visibility: 'hidden', 'list-style-type': 'square', 'font-variant-numeric': 'tabular-nums', 'font-feature-settings': '"zero"', 'border-collapse': 'collapse', 'border-spacing': '9px 9px', fill: 'rgb(4, 5, 6)', stroke: 'rgb(7, 8, 9)', 'stroke-width': '4px', 'stroke-linecap': 'round', 'stroke-linejoin': 'bevel', 'stroke-dasharray': '3px', 'stroke-dashoffset': '2px', 'fill-opacity': '0.4', 'stroke-opacity': '0.3', 'fill-rule': 'evenodd', 'paint-order': 'stroke', 'text-anchor': 'end', '-webkit-text-fill-color': 'rgb(9, 9, 1)', 'text-shadow': 'rgb(1, 1, 1) 1px 1px 1px' };
  const bare = new Map();
  const SVG_NS = 'http://www.w3.org/2000/svg';
  function bareOf(tag, svg) {
    const key = (svg ? 'svg:' : '') + tag;
    if (bare.has(key)) return bare.get(key);
    const d = box.contentDocument;
    const wrap = d.createElement('div');
    wrap.style.cssText = Object.entries(SENT).map(([k, v]) => `${k}:${v}`).join(';');
    let host = wrap;
    if (svg && tag !== 'svg') {
      host = d.createElementNS(SVG_NS, 'svg');
      wrap.append(host);
    }
    const el = svg ? d.createElementNS(SVG_NS, tag) : d.createElement(tag);
    if (['td', 'th'].includes(tag)) {
      const tr = d.createElement('tr');
      const tb = d.createElement('tbody');
      const t = d.createElement('table');
      t.append(tb);
      tb.append(tr);
      tr.append(el);
      host.append(t);
    } else host.append(el);
    d.body.append(wrap);
    const map = el.computedStyleMap();
    const wmap = wrap.computedStyleMap();
    const own = {};
    const sets = {};
    for (const p of OWN) own[p] = str(map, p);
    for (const p of INHERITED) {
      const v = str(map, p);
      sets[p] = v === str(wmap, p) ? null : v; // null — the tag inherits it
    }
    wrap.remove();
    const out = { own, sets };
    bare.set(key, out);
    return out;
  }
  function str(map, p) {
    try {
      const all = map.getAll(p);
      if (!all.length) return '';
      return all.map((v) => v.toString()).join(', ');
    } catch {
      return '';
    }
  }

  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\u00a0/g, '&nbsp;').replace(/\{\{/g, '{&#8203;{');
  const escA = (s) => esc(String(s)).replace(/"/g, '&quot;').replace(/\n/g, ' ');

  const assets = new Map();
  async function asset(src, el) {
    if (!src) return null;
    if (assets.has(src)) return assets.get(src).key;
    try {
      const r = await fetch(src);
      let blob = await r.blob();
      let type = blob.type || 'image/png';
      if (/svg/.test(type)) {
        const text = await blob.text();
        const key = 'a' + (await digest(new TextEncoder().encode(text)));
        assets.set(src, { key, ext: 'svg', text });
        return key;
      }
      // No larger than twice what the screen shows of it.
      const bmp = await createImageBitmap(blob);
      const r2 = el?.getBoundingClientRect?.();
      const want = r2 && r2.width ? Math.max(r2.width, r2.height) * 2.2 : 1200;
      const k = Math.min(1, want / Math.min(bmp.width, bmp.height), (el?.closest?.('.pdfv-page') ? 2500 : 1600) / Math.max(bmp.width, bmp.height));
      if (k < 0.9 || !/(png|jpeg|webp|gif)/.test(type)) {
        const c = new OffscreenCanvas(Math.max(1, Math.round(bmp.width * k)), Math.max(1, Math.round(bmp.height * k)));
        c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
        type = /png|webp|gif/.test(type) ? 'image/png' : 'image/jpeg';
        blob = await c.convertToBlob({ type, quality: 0.86 });
      }
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const key = 'a' + (await digest(bytes));
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      assets.set(src, { key, ext: { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }[type] || 'png', b64: btoa(bin) });
      return key;
    } catch (e) {
      warn(`asset ${String(src).slice(0, 80)}: ${e.message}`);
      return null;
    }
  }
  async function digest(bytes) {
    const h = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(h).slice(0, 6), hex2).join('');
  }
  let warns = [];
  const warn = (s) => warns.length < 60 && warns.push(s);

  /** The visible parts, first pass: the element's own styles in the theme on now. */
  function readStyles(node) {
    const el = node.el;
    const map = el.computedStyleMap();
    const s = {};
    for (const p of OWN) s[p] = str(map, p);
    for (const p of INHERITED) s[p] = str(map, p);
    return s;
  }
  function readPseudo(el, which) {
    const cs = getComputedStyle(el, which);
    const content = cs.content;
    if (!content || content === 'none' || content === 'normal' || cs.display === 'none') return null;
    const s = {};
    for (const p of OWN) s[p] = cs.getPropertyValue(p);
    for (const p of INHERITED) s[p] = cs.getPropertyValue(p);
    s.$content = content;
    return s;
  }
  const px = (v) => parseFloat(v) || 0;

  const ORDER_CTX = (p) => (p === 'background-color' ? 'bg' : p.startsWith('border') || p.startsWith('outline') ? 'line' : 'text');
  const C = (a, b, ctx) => `@@C{${a}|${b}|${ctx}}@@`;

  function paintValue(light, dark) {
    const a = light.match(COLOR_FN) || [];
    const b = (dark ?? light).match(COLOR_FN) || [];
    const shape = (x) => x.replace(COLOR_FN, '§');
    if (a.length !== b.length || shape(light) !== shape(dark ?? light)) {
      warn(`differs by theme: ${light.slice(0, 90)} ≠ ${String(dark).slice(0, 90)}`);
      let i = 0;
      return light.replace(COLOR_FN, () => C(norm(a[i]), norm(a[i++]), 'fx'));
    }
    let i = 0;
    return light.replace(COLOR_FN, () => {
      const r = C(norm(a[i]), norm(b[i]), 'fx');
      i++;
      return r;
    });
  }

  const hexed = (v) => v.replace(COLOR_FN, (x) => norm(x)).replace(/(#[0-9a-f]{6,8})((?: -?[\d.]+(?:px)?)+)( inset)?/g, (_, c, l, i) => `${i ? 'inset ' : ''}${l.trim().replace(/\b0px\b/g, '0')} ${c}`);
  /** A shadow, both themes — one of the system's, or its own. */
  const shadow = (a, b) => `@@S{${hexed(a)}|${hexed(b)}}@@`;

  const sides = (o, pre, suf = '') => ['top', 'right', 'bottom', 'left'].map((k) => o[`${pre}-${k}${suf}`]);
  const short4 = ([a, b, c, d]) => (a === b && b === c && c === d ? a : a === c && b === d ? `${a} ${b}` : b === d ? `${a} ${b} ${c}` : `${a} ${b} ${c} ${d}`);

  /** Properties that differ from a bare tag → one compact style string. */
  function styleOf(node, parent, bg) {
    const { s, d, tag, svg, pseudo } = node;
    const def = bareOf(pseudo ? 'span' : tag, svg);
    const out = new Map();
    const put = (k, v) => out.set(k, v);
    const inline = s.display === 'inline';
    for (const p of OWN) {
      const v = s[p];
      if (v === '' || v == null) continue;
      if (v === def.own[p] && !(p === 'display' && pseudo)) continue;
      out.set(p, v);
    }
    // display: a span made a block by its flex parent is no news
    const pd = parent?.s.display ?? '';
    if (out.get('display') === 'block' && /flex|grid/.test(pd) && def.own.display === 'inline') out.delete('display');
    if (svg && tag !== 'svg') for (const k of ['display', 'width', 'height', 'overflow-x', 'overflow-y', 'position', 'transform-origin']) if (k !== 'transform-origin' || !out.has('transform')) out.delete(k);
    if (out.has('box-sizing') && ((svg && tag !== 'svg') || !['top', 'right', 'bottom', 'left'].some((k) => px(s[`padding-${k}`]) || px(s[`border-${k}-width`])))) out.delete('box-sizing');
    if (inline) for (const k of ['width', 'height', 'min-width', 'min-height', 'max-width', 'max-height']) out.delete(k);
    if (s.position === 'static') for (const k of ['top', 'right', 'bottom', 'left']) out.delete(k);
    if (!/flex|grid/.test(s.display)) for (const k of ['flex-direction', 'flex-wrap', 'justify-content', 'align-items', 'align-content', 'justify-items', 'row-gap', 'column-gap', 'grid-template-columns', 'grid-template-rows', 'grid-template-areas', 'grid-auto-flow', 'grid-auto-columns', 'grid-auto-rows']) out.delete(k);
    if (!/flex|grid/.test(pd)) for (const k of ['flex-grow', 'flex-shrink', 'flex-basis', 'order', 'align-self', 'justify-self', 'grid-column-start', 'grid-column-end', 'grid-row-start', 'grid-row-end']) out.delete(k);
    if (/^(matrix\(1, 0, 0, 1, 0, 0\)|none|translate\(0px, 0px\)|translate\(0px\)|scale\(1\)|translateY\(0px\))$/.test(s.transform)) out.delete('transform');
    if (!out.has('transform') && !out.has('scale') && !out.has('rotate') && !node.keepOrigin) out.delete('transform-origin');
    if (s['-webkit-line-clamp'] && s['-webkit-line-clamp'] !== 'none') {
      out.set('display', '-webkit-box');
      out.set('-webkit-box-orient', 'vertical');
    }
    if (out.get('z-index') === 'auto') out.delete('z-index');
    // borders with no line, outlines with no line
    for (const k of ['top', 'right', 'bottom', 'left'])
      if (s[`border-${k}-style`] === 'none' || s[`border-${k}-width`] === '0px') for (const x of ['width', 'style', 'color']) out.delete(`border-${k}-${x}`);
      else for (const x of ['width', 'style', 'color']) out.set(`border-${k}-${x}`, s[`border-${k}-${x}`]);
    if (s['outline-style'] === 'none' || s['outline-width'] === '0px') for (const k of ['outline-width', 'outline-style', 'outline-color', 'outline-offset']) out.delete(k);
    if (s['text-decoration-line'] === 'none') for (const k of ['text-decoration-color', 'text-decoration-style', 'text-decoration-thickness', 'text-underline-offset']) out.delete(k);
    if (s['background-image'] === 'none' || !s['background-image']) for (const k of ['background-size', 'background-position-x', 'background-position-y', 'background-repeat', 'background-origin']) out.delete(k);
    if (s['mask-image'] === 'none' || !s['mask-image']) for (const k of ['mask-size', 'mask-position', 'mask-repeat', 'mask-composite', 'mask-mode', 'mask-clip', 'mask-origin']) out.delete(k);
    if (norm(s['background-color']) === '#00000000' && norm(d?.['background-color']) === '#00000000') {
      out.delete('background-color');
      if (s['background-image'] === 'none') out.delete('background-clip');
    } else if (d && norm(d['background-color']) !== norm(def.own['background-color'])) out.set('background-color', s['background-color']);
    if (pseudo) {
      // used values: a box placed by its insets needs only two of them
      if (/absolute|fixed/.test(s.position)) {
        out.delete('right');
        out.delete('bottom');
        for (const k of ['margin-top', 'margin-right', 'margin-bottom', 'margin-left']) if (s[k] === '0px') out.delete(k);
      }
      for (const k of ['min-width', 'min-height']) if (s[k] === '0px' || s[k] === 'auto') out.delete(k);
    }
    // what is inherited: said where it changes
    const from = parent?.said ?? {};
    const said = { ...from };
    for (const p of INHERITED) {
      const v = s[p];
      if (v === '' || v == null) continue;
      const dv = d ? d[p] : v;
      const isC = COLOR.has(p);
      const key = isC ? `${norm(v)}|${norm(dv)}` : v;
      let got = def.sets[p] == null ? from[p] : isC ? `${norm(def.sets[p])}|${norm(def.sets[p])}` : def.sets[p];
      if (p === '-webkit-text-fill-color') {
        if (norm(v) === norm(s.color)) {
          said[p] = undefined;
          continue;
        }
      }
      if ((p === 'fill' || p === 'stroke' || p.startsWith('stroke-') || p.startsWith('fill-') || p === 'text-anchor' || p === 'paint-order') && !svg) continue;
      if (got !== key) out.set(p, v);
      said[p] = key;
    }
    node.said = said;

    // colours, both themes
    const val = (p, v) => {
      if (COLOR.has(p)) {
        const a = norm(v);
        const b = norm(d ? d[p] : v);
        if ((p === 'fill' || p === 'stroke') && a === norm(s.color) && b === norm(d ? d.color : s.color)) return 'currentColor';
        if (/^url|^none|^context/.test(v)) return v;
        return C(a, b, ORDER_CTX(p));
      }
      if (p === 'box-shadow') return shadow(v, d ? d[p] : v);
      if (PAINTED.includes(p)) return paintValue(v, d ? d[p] : v);
      return v;
    };
    // pictures go to a rule of their own (never inline), and what is painted differently in each theme — to two
    const rules = [];
    const shape = (x) => String(x).replace(COLOR_FN, '§');
    for (const k of ['background-image', 'mask-image', 'filter', 'backdrop-filter']) {
      const a = s[k] || 'none';
      const b = (d ? d[k] : a) || 'none';
      if (!/url\(/.test(a + b) && shape(a) === shape(b)) continue;
      if (a === def.own[k] && b === def.own[k]) continue;
      out.delete(k);
      const same = a === b;
      const f = (v, w) => v.replace(COLOR_FN, (c) => (w ? norm(c) : C(norm(c), norm(c), 'fx')));
      rules.push([k, same ? f(a) : f(a, 1), same ? null : f(b, 1)]);
    }
    node.rules = rules;
    for (const [k, v] of [...out]) out.set(k, val(k, v));

    // compact
    const css = [];
    const take = (k) => {
      const v = out.get(k);
      out.delete(k);
      return v;
    };
    const say = (k, v) => css.push(`${k}: ${v}`);
    for (const k of ['position', 'top', 'right', 'bottom', 'left', 'z-index', 'float', 'clear', 'display']) if (out.has(k)) say(k, take(k));
    if (out.has('flex-direction')) say('flex-direction', take('flex-direction'));
    if (out.has('flex-wrap')) say('flex-wrap', take('flex-wrap'));
    for (const k of ['grid-template-columns', 'grid-template-rows', 'grid-template-areas', 'grid-auto-flow', 'grid-auto-columns', 'grid-auto-rows', 'align-items', 'justify-content', 'align-content', 'justify-items']) if (out.has(k)) say(k, take(k));
    if (out.has('row-gap') || out.has('column-gap')) {
      const a = take('row-gap') ?? 'normal';
      const b = take('column-gap') ?? 'normal';
      if (a === b) say('gap', a);
      else {
        if (a !== 'normal') say('row-gap', a);
        if (b !== 'normal') say('column-gap', b);
      }
    }
    if (out.has('flex-grow') || out.has('flex-shrink') || out.has('flex-basis')) {
      const g = take('flex-grow') ?? '0';
      const sh = take('flex-shrink') ?? '1';
      const b = take('flex-basis') ?? 'auto';
      say('flex', `${g} ${sh} ${b}`);
    }
    for (const k of ['align-self', 'justify-self', 'order', 'grid-column-start', 'grid-column-end', 'grid-row-start', 'grid-row-end', 'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height', 'aspect-ratio']) if (out.has(k)) say(k, take(k));
    for (const pre of ['margin', 'padding']) {
      const ks = ['top', 'right', 'bottom', 'left'].map((k) => `${pre}-${k}`);
      if (ks.some((k) => out.has(k))) {
        const v = ks.map((k) => out.get(k) ?? def.own[k] ?? '0px');
        ks.forEach((k) => out.delete(k));
        say(pre, short4(v));
      }
    }
    // borders: all four alike → one
    const b4 = ['top', 'right', 'bottom', 'left'].map((k) => (out.has(`border-${k}-style`) ? `${out.get(`border-${k}-width`)} ${out.get(`border-${k}-style`)} ${out.get(`border-${k}-color`)}` : ''));
    for (const k of ['top', 'right', 'bottom', 'left']) for (const x of ['width', 'style', 'color']) out.delete(`border-${k}-${x}`);
    if (b4.every((x) => x && x === b4[0])) say('border', b4[0]);
    else ['top', 'right', 'bottom', 'left'].forEach((k, i) => b4[i] && say(`border-${k}`, b4[i]));
    const rk = ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map((k) => `border-${k}-radius`);
    if (rk.some((k) => out.has(k))) {
      const v = rk.map((k) => (out.get(k) ?? '0px').split(/\s+/)[0]);
      rk.forEach((k) => out.delete(k));
      say('border-radius', short4(v));
    }
    if (out.has('overflow-x') || out.has('overflow-y')) {
      const a = take('overflow-x') ?? 'visible';
      const b = take('overflow-y') ?? 'visible';
      say('overflow', a === b ? a : `${a} ${b}`);
    }
    if (out.has('background-position-x') || out.has('background-position-y')) say('background-position', `${take('background-position-x') ?? '0%'} ${take('background-position-y') ?? '0%'}`);
    const ws = out.get('white-space-collapse');
    const tw = out.get('text-wrap-mode');
    if (ws || tw) {
      take('white-space-collapse');
      take('text-wrap-mode');
      const w = s['white-space-collapse'];
      const m = s['text-wrap-mode'];
      say('white-space', w === 'preserve' ? (m === 'nowrap' ? 'pre' : 'pre-wrap') : w === 'preserve-breaks' ? 'pre-line' : w === 'break-spaces' ? 'break-spaces' : m === 'nowrap' ? 'nowrap' : 'normal');
    }
    if (out.has('text-decoration-line')) {
      say('text-decoration', [take('text-decoration-line'), take('text-decoration-style'), out.has('text-decoration-color') && take('text-decoration-color') !== 'currentColor' ? '' : '', take('text-decoration-thickness')].filter((x) => x && x !== 'auto' && x !== 'solid').join(' '));
    }
    if (out.has('outline-style')) say('outline', `${take('outline-width') ?? s['outline-width']} ${take('outline-style')} ${take('outline-color') ?? 'currentColor'}`);
    if (out.has('mask-composite')) {
      const v = take('mask-composite');
      say('-webkit-mask-composite', v.replace(/exclude/g, 'xor').replace(/add/g, 'source-over').replace(/intersect/g, 'source-in').replace(/subtract/g, 'source-out'));
      say('mask-composite', v);
    }
    for (const [k, v] of out) say(k, v);
    return css.join('; ');
  }

  const CLASS_OK = (c) => !/^m_[0-9a-f]+$/.test(c) && !/^mantine-/.test(c) && !/^(active|focus|hover|tap|pop-in|fade-enter|rise-enter|page-enter|stagger|screen-in|entering|leaving|is-.*)$/.test(c) && /^[A-Za-z_][\w-]*$/.test(c) && c.length < 40;

  window.__mgSnap = async function snap({ links = [], height, cut = true } = {}) {
    warns = [];
    if (!box.isConnected) {
      document.body.append(box);
      box.contentDocument.open();
      box.contentDocument.write(`<!doctype html><html><head><style>${RESET}</style></head><body></body></html>`);
      box.contentDocument.close();
    }
    const still = document.createElement('style');
    still.textContent = '*,*::before,*::after{transition:none!important}';
    document.head.append(still);
    for (const a of document.getAnimations()) {
      try {
        if (a.timeline !== document.timeline) continue;
        const end = a.effect?.getComputedTiming().endTime;
        if (Number.isFinite(end)) a.finish();
        else a.pause();
      } catch {
        /* a finished one */
      }
    }
    const W = innerWidth;
    const H = height || innerHeight;
    const linkOf = new Map();
    for (const [sel, to] of links)
      for (let el of document.querySelectorAll(sel)) {
        // a row of a table cannot be a link: its first cell's content is
        if (/^(TR|TD|TH|TBODY)$/.test(el.tagName)) el = el.querySelector('a, button, span, div');
        if (!el || linkOf.has(el)) continue;
        if (/^(INPUT|TEXTAREA|SELECT|DETAILS)$/.test(el.tagName)) { warn(`link on <${el.tagName.toLowerCase()}> is skipped: ${sel}`); continue; }
        linkOf.set(el, to);
      }
    // no link within a link: the one inside wins, the outer one is let go
    for (const el of [...linkOf.keys()]) if ([...linkOf.keys()].some((x) => x !== el && el.contains(x)) || el.querySelector('a[href]')) { warn(`link with a link inside is let go: ${el.className}`); linkOf.delete(el); }

    let count = 0;
    /** The tree of what is seen. */
    function walk(el, parent, svg) {
      if (el === box || SKIP_TAG.has(el.tagName) || (el.matches?.(SKIP_SEL) && el.tagName !== 'BODY')) return null;
      const cs = getComputedStyle(el);
      if (cs.display === 'none') return null;
      const isSvg = svg || el.tagName === 'svg';
      const r = el.getBoundingClientRect();
      const gone = /absolute|fixed/.test(cs.position);
      if (gone && !isSvg) {
        if (cs.visibility === 'hidden' || (cs.opacity === '0' && !el.querySelector('input'))) {
          if (cs.opacity === '0' || !Array.from(el.querySelectorAll('*')).some((x) => getComputedStyle(x).visibility === 'visible')) return null;
        }
        if ((r.right <= 0 || r.left >= W || r.bottom <= 0 || r.top >= H) && cs.overflow !== 'visible') return null;
        if ((r.right <= 0 || r.left >= W || r.bottom <= 0 || r.top >= H) && !el.children.length) return null;
      }
      const node = { el, tag: isSvg ? el.tagName : el.tagName.toLowerCase(), svg: isSvg, kids: [], parent };
      node.s = readStyles(node);
      if (el.scrollTop || el.scrollLeft) node.scroll = [el.scrollLeft, el.scrollTop];
      count++;
      if (!isSvg) {
        const b = readPseudo(el, '::before');
        if (b) node.kids.push({ pseudo: true, el, which: '::before', tag: 'span', s: b, kids: [], parent: node });
      }
      if (!['input', 'textarea', 'img', 'canvas', 'video', 'select'].includes(node.tag)) {
        let below = 0;
        const flow = /auto|scroll/.test(cs.overflowY) || node.cut;
        for (const ch of el.childNodes) {
          if (ch.nodeType === 3) {
            const t = ch.nodeValue;
            if (t.trim() && !node.kids.some((q) => q.text?.trim()) && !isSvg && cs.textTransform === 'none' && getComputedStyle(el, '::first-letter').textTransform === 'uppercase') {
              node.kids.push({ text: t.replace(/\S/, (x) => x.toUpperCase()) });
              continue;
            }
            if (t && (t.trim() || (/\s/.test(t) && ((el.children.length && !/flex|grid/.test(cs.display)) || (ch.previousSibling?.nodeType === 3 && ch.nextSibling?.nodeType === 3))))) node.kids.push({ text: t });
          } else if (ch.nodeType === 1) {
            if (cut && !isSvg) {
              const br = ch.getBoundingClientRect();
              // what lies well under the frame's edge is not drawn
              if (br.height > 0 && br.top > H + 40 && !/absolute|fixed/.test(getComputedStyle(ch).position)) {
                below++;
                continue;
              }
            }
            const k = walk(ch, node, isSvg && ch.tagName !== 'foreignObject');
            if (k) node.kids.push(k);
          }
        }
        void flow;
        if (below) node.below = below;
      }
      if (!isSvg) {
        const a = readPseudo(el, '::after');
        if (a) node.kids.push({ pseudo: true, el, which: '::after', tag: 'span', s: a, kids: [], parent: node });
      }
      return node;
    }
    const tree = walk(document.body, null, false);

    // the same, in the other theme
    const html = document.documentElement;
    // pages without Mantine (the owner's app, the customer's page) bring a switch of their own — lib.cjs mediaTheme()
    const flip = window.__mgFlip || ((t) => html.setAttribute('data-mantine-color-scheme', t));
    const was = window.__mgFlip ? 'light' : html.getAttribute('data-mantine-color-scheme');
    flip(was === 'dark' ? 'light' : 'dark');
    void document.body.offsetHeight;
    (function other(n) {
      if (!n || n.text != null) return;
      n.o = n.pseudo ? readPseudo(n.el, n.which) ?? n.s : readStyles(n);
      if (['input', 'textarea'].includes(n.tag)) n.oph = getComputedStyle(n.el, '::placeholder').color;
      n.kids.forEach(other);
    })(tree);
    flip(was);
    void document.body.offsetHeight;
    // «light» is always first
    (function sort(n) {
      if (!n || n.text != null) return;
      if (was === 'dark') [n.s, n.d] = [n.o, n.s];
      else n.d = n.o;
      n.kids.forEach(sort);
    })(tree);

    const rules = new Map();
    const ruleFor = (body) => {
      if (!rules.has(body)) rules.set(body, `x${rules.size + 1}`);
      return rules.get(body);
    };
    async function urls(v, el) {
      const found = [...v.matchAll(/url\("?((?:[^"()\\]|\\.)*)"?\)/g)];
      for (const m of found) {
        const key = await asset(m[1].replace(/\\(.)/g, '$1'), null);
        v = v.replace(m[0], key ? `url("@@A{${key}}@@")` : 'none');
      }
      void el;
      return v;
    }

    async function emit(n, depth) {
      if (n.text != null) return esc(n.text.replace(/[ \t\r\n\f]+/g, (x) => (n.pre ? x : ' ')));
      const { el, tag } = n;
      const isBody = tag === 'body';
      let style = styleOf(n, n.parent, null);
      const cls = n.pseudo || isBody ? [] : Array.from(el.classList).filter(CLASS_OK).slice(0, 5);
      for (const [k, v, dv] of n.rules) {
        const say = (x) => `${k}: ${x};${/^mask|^backdrop/.test(k) ? ` -webkit-${k}: ${x};` : ''}`;
        const a = say(await urls(v, el));
        cls.push(ruleFor(dv == null ? a : `${a}@@DARK@@${say(await urls(dv, el))}`));
      }
      const at = [];
      let out = tag;
      if (isBody) out = 'div';
      if (n.svg) {
        if (tag === 'svg') out = 'svg';
        for (const a of el.attributes) {
          if (/^(class|style|data-|tabindex|xmlns)/.test(a.name)) continue;
          if (tag !== 'svg' || !/^(aria-|role)/.test(a.name)) if (['fill', 'stroke'].includes(a.name) && /var\(|color-mix/.test(a.value)) continue;
          at.push([a.name, a.value]);
        }
        // attributes already say it — the style need not
        const has = Object.fromEntries(at);
        if (style) {
          style = style
            .split('; ')
            .filter((x) => {
              const i = x.indexOf(': ');
              const k = x.slice(0, i);
              const v = x.slice(i + 2);
              if (has[k] == null) return true;
              const a = has[k];
              if (['stroke-width', 'stroke-dashoffset', 'width', 'height'].includes(k) && parseFloat(a) === parseFloat(v) && !/%/.test(v)) return false;
              return a !== v && !(a === 'currentColor' && v === 'currentColor');
            })
            .join('; ');
        }
        if (tag === 'svg' && !has['aria-label']) at.push(['aria-hidden', 'true']);
      } else if (tag === 'canvas') {
        out = 'img';
        let data = '';
        try {
          data = el.toDataURL('image/png');
        } catch (e) {
          warn(`canvas: ${e.message}`);
        }
        const key = data && (await asset(data, el));
        at.push(['src', key ? `@@A{${key}}@@` : ''], ['alt', el.getAttribute('aria-label') || '']);
        const r = el.getBoundingClientRect();
        if (!/width:/.test(style)) style = [style, `width: ${r.width}px`, `height: ${r.height}px`].filter(Boolean).join('; ');
      } else if (tag === 'video') {
        out = 'img';
        const key = await asset(el.poster || '', el);
        at.push(['src', key ? `@@A{${key}}@@` : ''], ['alt', '']);
        if (!/object-fit:/.test(style)) style = [style, 'object-fit: contain'].filter(Boolean).join('; ');
      } else if (tag === 'img') {
        const key = await asset(el.currentSrc || el.src, el);
        at.push(['src', key ? `@@A{${key}}@@` : ''], ['alt', el.alt || '']);
        if (!/(^|; )width:/.test(style) || !/(^|; )height:/.test(style)) {
          const cs = getComputedStyle(el);
          if (cs.display !== 'inline' && !/(^|; )(height|aspect-ratio):/.test(style)) style = [style, `height: ${cs.height}`].filter(Boolean).join('; ');
          if (cs.display !== 'inline' && !/(^|; )width:/.test(style)) style = [style, `width: ${cs.width}`].filter(Boolean).join('; ');
        }
      } else if (tag === 'input' || tag === 'textarea') {
        const type = el.type || 'text';
        if (tag === 'input') at.push(['type', ['checkbox', 'radio', 'range'].includes(type) ? type : 'text']);
        if (el.placeholder) at.push(['placeholder', el.placeholder]);
        if (tag === 'input' && el.value && !['checkbox', 'radio'].includes(type)) at.push(['value', el.value]);
        if (['checkbox', 'radio'].includes(type) && el.checked) at.push(['checked', 'checked']);
        if (tag === 'textarea' && el.rows !== 2) at.push(['rows', el.rows]);
        if (/^(time|date|datetime-local|month|number)$/.test(type) && !/(^|; )width:/.test(style)) style = [style, `width: ${el.offsetWidth}px`].filter(Boolean).join('; ');
        const name = el.getAttribute('aria-label') || el.labels?.[0]?.innerText || el.placeholder || '';
        if (name) at.push(['aria-label', name.trim().slice(0, 80)]);
        if (el.placeholder && !el.value) {
          const a = norm(getComputedStyle(el, '::placeholder').color);
          cls.push(ruleFor(`::placeholder{color: ${C(was === 'dark' ? norm(n.oph) : a, was === 'dark' ? a : norm(n.oph), 'text')}; opacity: 1}`));
        }
      } else if (tag === 'select') {
        out = 'div';
        const cs = getComputedStyle(el);
        style = [style, `line-height: ${parseFloat(cs.height) - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)}px`].filter(Boolean).join('; ');
      } else if (tag === 'form') out = 'div';
      else if (tag === 'button') {
        at.push(['type', 'button']);
        const name = el.getAttribute('aria-label') || (!el.innerText?.trim() && el.title) || '';
        if (name) at.push(['aria-label', name]);
      } else if (tag === 'a') at.push(['href', '#']);
      else if (tag === 'td' || tag === 'th') {
        if (el.colSpan > 1) at.push(['colspan', el.colSpan]);
        if (el.rowSpan > 1) at.push(['rowspan', el.rowSpan]);
      } else if (tag === 'details' && el.open) at.push(['open', 'open']);
      else if (tag === 'label') out = 'div';
      const to = !n.pseudo && linkOf.get(el);
      if (to) {
        out = 'a';
        const i = at.findIndex((x) => x[0] === 'href');
        if (i >= 0) at.splice(i, 1);
        at.unshift(['href', `${to}.dc.html`]);
        for (let j = at.length - 1; j >= 0; j--) if (at[j][0] === 'type') at.splice(j, 1);
        // a button lays its words in the middle by itself; a link does not
        if (tag !== 'a' && !/(^|; )display:/.test(style)) style = [`display: ${getComputedStyle(el).display}`, style].filter(Boolean).join('; ');
      }
      // a button is as wide as its words and centres them up and down by itself; the canvas draws it as a plain box — so both are said
      let mid = false;
      if (tag === 'button' && !n.pseudo) {
        const cs = getComputedStyle(el);
        const pd = el.parentElement ? getComputedStyle(el.parentElement).display : 'block';
        if (!/(^|; )width:/.test(style) && /^(block|flex|grid|flow-root|-webkit-box)$/.test(cs.display) && /^(block|flow-root|list-item|table-cell|inline-block)$/.test(pd) && !/absolute|fixed/.test(cs.position) && cs.float === 'none') style = [style, 'width: fit-content'].filter(Boolean).join('; ');
        if (/^(block|inline-block|flow-root)$/.test(cs.display) && el.childNodes.length) {
          const r = document.createRange();
          r.selectNodeContents(el);
          const c = r.getBoundingClientRect();
          const b = el.getBoundingClientRect();
          const free = b.height - c.height - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - parseFloat(cs.borderTopWidth) - parseFloat(cs.borderBottomWidth);
          if (free > 1.5) {
            mid = true;
            style = style.split('; ').filter((x) => !/^(display|align-items|justify-content):/.test(x)).join('; ');
            style = [`display: ${cs.display === 'inline-block' ? 'inline-flex' : 'flex'}; align-items: center`, style].filter(Boolean).join('; ');
          }
        }
      }
      if (cls.length) at.unshift(['class', cls.join(' ')]);
      if (isBody) return { style, inner: await inside(n, depth) };
      if (style) at.push(['style', style]);
      const open = `<${out}${at.map(([k, v]) => ` ${k}="${escA(v)}"`).join('')}>`;
      if (['img', 'input', 'br', 'hr', 'wbr'].includes(out)) return open;
      let body = '';
      if (n.pseudo) {
        const c = n.s.$content;
        const m = /^"((?:[^"\\]|\\.)*)"/.exec(c);
        body = m ? esc(m[1].replace(/\\(["\\])/g, '$1')) : '';
      } else if (tag === 'textarea') body = esc(el.value || '');
      else if (tag === 'select') body = esc(el.selectedOptions?.[0]?.textContent || '');
      else body = await inside(n, depth);
      if (mid) body = `<span style="flex: 1 1 auto; min-width: 0">${body}</span>`;
      return `${open}${body}</${out}>`;
    }
    async function inside(n, depth) {
      let s = '';
      const pre = /preserve/.test(n.s['white-space-collapse'] || '');
      for (const k of n.kids) {
        if (k.text != null) k.pre = pre;
        if (n.scroll && !k.text) {
          // scrolled: what is in it stands where it stood
          const st = k.s;
          if (st.position === 'static') {
            st.position = 'relative';
            st.top = `${-n.scroll[1]}px`;
            st.left = `${-n.scroll[0]}px`;
          } else if (st.position === 'relative') {
            st.top = `${px(st.top) - n.scroll[1]}px`;
            st.left = `${px(st.left) - n.scroll[0]}px`;
          } else if (st.position === 'absolute') {
            if (st.top !== 'auto') st.top = `${px(st.top) - n.scroll[1]}px`;
            if (st.left !== 'auto') st.left = `${px(st.left) - n.scroll[0]}px`;
          }
        }
        const x = await emit(k, depth + 1);
        const block = k.text == null && depth < 40 && !/^inline/.test(k.s?.display ?? 'inline') && !k.svg && /flex|grid|block/.test(n.s.display) && !n.kids.some((q) => q.text != null) && !pre;
        s += block ? `\n${x}` : x;
      }
      return s;
    }
    const root = await emit(tree, 0);
    still.remove();
    return { W, H, style: root.style, html: root.inner, count, warns, rules: [...rules].map(([body, name]) => [name, body]), assets: [...new Map([...assets.values()].map((a) => [a.key, a])).values()], url: location.hash, reset: RESET };
  };
})();
