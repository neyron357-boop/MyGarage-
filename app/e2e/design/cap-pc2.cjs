/* «ПК: деньги, WhatsApp, база» — the money, the chats, the customers, the stock and the settings of the PC.
 *   node cap-pc2.cjs <part>…   (parts — in cap-pc2-p*.cjs)   ONLY=name,name — those pictures only;  PROBE=file — a try on the part's seed */
const fs = require('fs');
const { open, req, RAW } = require('./lib.cjs');
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const TMP = __dirname + '/tmp-pc2';
const SEEDS = { money: require('./cap-pc2-seed-money.cjs'), base: async (p) => { const read = () => p.page.evaluate(async () => { const { db } = await import('/src/db/db.ts'); return (await db.settings.get('main')).logoDataUrl; }); const was = await read(); const ids = await require('./cap-pc2-seed-base.cjs')(p); await p.page.evaluate(async (l) => { const { db } = await import('/src/db/db.ts'); await db.settings.update('main', { logoDataUrl: l }); }, was); return ids; }, wa: (p) => require('./cap-pc2-seed-wa.cjs')(p.page), none: async () => ({}) };

const launchRu = async () => {
  const { chromium } = req('playwright');
  const args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--lang=ru-RU', '--enable-unsafe-swiftshader'];
  for (const channel of [undefined, 'chrome', 'msedge']) try { return await chromium.launch({ ...(channel ? { channel } : {}), args }); } catch { /* next */ }
  throw new Error('no browser');
};
const LAYERS = '.mantine-Modal-content, .mantine-Menu-dropdown, .mantine-Popover-dropdown, .viewer, .pdfv, .draw-full, [data-wa-files]';

async function hands(p) {
  const { page } = p;
  page.setDefaultTimeout(8000);
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const away = () => page.mouse.move(700, 3);
  const sh = (q) => page.locator('.mantine-Modal-content').last().locator(q);
  const shut = async () => {
    for (let i = 0; i < 8; i++) {
      if (!(await page.locator(LAYERS).count())) return;
      const ask = page.getByText(/Закрыть без сохранения\?/);
      if (await ask.count()) await page.locator('.mantine-Modal-content').last().getByRole('button', { name: 'Закрыть', exact: true }).locator('visible=true').first().click().catch(() => 0);
      else await page.keyboard.press('Escape');
      await p.wait(420);
    }
  };
  /** A screen opened afresh. */
  const go = async (hash, ms = 1300) => { await shut(); await p.go('#/notes', 250); await p.go(hash, ms); await ev(() => scrollTo(0, 0)); await away(); };
  const shown = async (ms = 800) => { await page.locator('.mantine-Modal-content').last().waitFor(); await p.wait(ms); };
  const row = (w, root = '.desk-main, main, body') => page.locator(`tr[data-row], .list-row`).filter({ hasText: w }).locator('visible=true').first();
  const btn = (w, root) => (root ? root.locator('button, a') : page.locator('button, a')).filter({ hasText: w }).locator('visible=true').first();
  /** Marks what is clicked by its words (a link needs a selector). */
  const tag = (m, sel = 'button, a, label, .list-row, tr[data-row], .ios-row') => ev(([m, sel]) => { for (const [w, k] of Object.entries(m)) for (const e of document.querySelectorAll(sel)) if (e.offsetParent && (e.innerText || '').trim().startsWith(w)) e.setAttribute('data-mg', k); }, [m, sel]);
  const sum = (v) => sh('input[inputmode="decimal"]').first().fill(String(v));
  const sign = async () => {
    const c = page.locator('.sig-pad canvas').last();
    await c.scrollIntoViewIfNeeded(); await p.wait(300);
    const b = await c.boundingBox();
    const at = (x, y) => [b.x + b.width * x, b.y + b.height * y];
    await page.mouse.move(...at(0.2, 0.6)); await page.mouse.down();
    for (const [x, y] of [[0.24, 0.3], [0.28, 0.25], [0.3, 0.5], [0.32, 0.72], [0.36, 0.45], [0.41, 0.4], [0.43, 0.6], [0.47, 0.42], [0.52, 0.55], [0.56, 0.38], [0.6, 0.56], [0.66, 0.44], [0.74, 0.5], [0.82, 0.42]]) await page.mouse.move(...at(x, y), { steps: 4 });
    await page.mouse.up(); await p.wait(300);
  };
  const pdf = async () => { await page.locator('.pdfv-page canvas').first().waitFor({ timeout: 25000 }); await p.wait(1600); };
  /** The papers' head: a made-up garage instead of the app's own defaults. */
  const paper = () => ev(async () => { const { db } = await import('/src/db/db.ts');
      const logo = (() => { const c = document.createElement('canvas'); c.width = c.height = 320; const g = c.getContext('2d'); g.fillStyle = '#1f3a5f'; g.beginPath(); g.roundRect(0, 0, 320, 320, 64); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 20; g.lineCap = 'round'; g.beginPath(); g.moveTo(70, 210); g.lineTo(70, 130); g.lineTo(160, 78); g.lineTo(250, 130); g.lineTo(250, 210); g.stroke(); g.fillStyle = '#f2a33a'; g.beginPath(); g.roundRect(108, 172, 104, 62, 16); g.fill(); return c.toDataURL('image/png'); })();
      await db.settings.update('main', { logoDataUrl: logo, name: 'MY GARAGE LLC', nameAr: 'ماي كراج ش.ذ.م.م', address: 'Al Quoz Industrial Area 3, Dubai, U.A.E.', addressAr: 'القوز الصناعية 3، دبي، الإمارات العربية المتحدة', phone: '+971 4 555 0100', email: 'garage@example.com', trn: '100000000000003', bankDetails: 'Emirates Bank · MY GARAGE LLC\nIBAN AE00 0000 0000 0000 0000 000' });
  });
  /** The mouse's right button, at a share of the element. */
  const right = async (l, x = 0.5, y = 0.5) => { const b = await l.boundingBox(); await page.mouse.click(b.x + b.width * x, b.y + b.height * y, { button: 'right' }); await page.locator('.mantine-Menu-dropdown').last().waitFor(); await p.wait(450); };
  const s = async (name, title, group, o, prep) => {
    if (ONLY.length && !ONLY.includes(name) && !(o.also || []).some((x) => ONLY.includes(x))) return;
    try {
      if (!o.keep) await shut();
      const more = await prep?.();
      if (ONLY.length && !ONLY.includes(name)) return;
      const { also, keep, hover, focus, code, ...rest } = { ...o, ...(more && typeof more === 'object' ? more : {}) };
      void also; void keep;
      if (!hover) await away();
      await page.waitForFunction(() => !document.querySelector('.wa-study'), null, { timeout: 15000 }).catch(() => 0);
      await ev((f) => { const a = document.activeElement; if (!f && a && a !== document.body) a.blur?.(); }, !!focus);
      await p.wait(300);
      // under a window the page stands at its top (the serializer draws it so)
      if (await ev(() => { if (!document.querySelector('.mantine-Modal-content') || !scrollY) return false; scrollTo(0, 0); return true; })) await p.wait(400);
      // a sheet longer than the window: the frame grows till it stands whole
      if (rest.sheet) {
        delete rest.sheet;
        const h = await ev(() => { const m = [...document.querySelectorAll('.mantine-Modal-content')].pop(); if (!m) return 0; let need = 0; for (const e of [m, ...m.querySelectorAll('*')]) { const y = getComputedStyle(e).overflowY; if ((y === 'auto' || y === 'scroll') && e.scrollHeight - e.clientHeight > 2 && e.clientHeight > 160) need = Math.max(need, e.scrollHeight - e.clientHeight); } const r = m.getBoundingClientRect(); return need ? Math.min(2000, Math.ceil((r.height + need) / 0.88) + 40) : r.height > innerHeight * 0.96 ? Math.ceil(r.height + 80) : 0; });
        if (h > 900) rest.h = h;
      }
      // the serializer's known gaps, said the other way in the page (areas' issues): an icon whose padding is outside its size
      await ev(() => { for (const e of document.querySelectorAll('svg')) { const c = getComputedStyle(e); const px = parseFloat(c.paddingLeft) + parseFloat(c.paddingRight); const py = parseFloat(c.paddingTop) + parseFloat(c.paddingBottom); if (c.boxSizing === 'content-box' && px + py > 0) { const w = parseFloat(c.width) + px, h = parseFloat(c.height) + py; e.style.boxSizing = 'border-box'; e.setAttribute('width', w); e.setAttribute('height', h); e.style.width = w + 'px'; e.style.height = h + 'px'; } } });
      const L = rest.links || [];
      const nested = await ev((links) => { const all = new Set(links.flatMap(([q]) => [...document.querySelectorAll(q)])); return [...all].filter((e) => { for (let x = e.parentElement; x; x = x.parentElement) if (all.has(x)) return true; return false; }).map((e) => e.className.toString().slice(0, 40)); }, L);
      if (nested.length) console.log(`WARN ${name}: a link in a link: ${nested.slice(0, 3)}`);
      const none = await ev((links) => links.filter(([q]) => !document.querySelector(q)).map(([q]) => q), L);
      if (none.length) console.log(`note ${name}: no element for ${none.join(' ; ')}`);
      await p.snap(name, { title, group, ...rest, code: [].concat(code || '').join(', ') });
      // a group's row of a table: the serializer drops `colspan`; a no-break space becomes a plain one
      const f = `${RAW}/${name}.json`;
      const raw = JSON.parse(fs.readFileSync(f, 'utf8'));
      const live = await ev(() => { const out = new Set(); const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); while (w.nextNode()) if (/\S\u00a0|\u00a0\S/.test(w.currentNode.data)) out.add(w.currentNode.data); return { nb: [...out], cols: document.querySelector('tr.dt-group td')?.colSpan || 1 }; });
      raw.html = raw.html.replace(/(<tr class="dt-group"[^>]*>\s*<td )(?!colspan)/g, `$1colspan="${live.cols}" `);
      const esc = (x) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      for (const t of live.nb.sort((a, b) => b.length - a.length)) { const a = esc(t.replace(/\s+/g, ' ').trim()), z = esc(t.replace(/[ \t\n\r]+/g, ' ').trim()).replace(/\u00a0/g, '&nbsp;'); if (a.length > 2 && a !== z) raw.html = raw.html.split('>' + a + '<').join('>' + z + '<'); }
      raw.html = raw.html.replace(/\bflow-(start|end)\b/g, 'flex-$1').replace(/class="zam-head"( data-[^>]*?)? style="/g, (m) => m + 'text-wrap: balance; ').replace(/class="zam-text"( data-[^>]*?)? style="/g, (m) => m + 'text-wrap: pretty; ');
      // line breaks put between the elements of a `pre-wrap` box are drawn as lines
      for (let at = 0, m; (m = /<(\w+)[^>]*white-space: pre-wrap[^>]*>\n</.exec(raw.html.slice(at))); ) {
        const from = at + m.index, tag = new RegExp('<(/?)' + m[1] + '\\b[^>]*>', 'g'); tag.lastIndex = from; let deep = 0, end = -1;
        for (let x; (x = tag.exec(raw.html)); ) { deep += x[1] ? -1 : 1; if (!deep) { end = tag.lastIndex; break; } }
        if (end < 0) break;
        const inner = raw.html.slice(from, end).replace(/>\n\s*</g, '><'); raw.html = raw.html.slice(0, from) + inner + raw.html.slice(end); at = from + 1;
      }
      const tw = await ev(() => document.querySelector('input.time-input')?.offsetWidth || 0);
      if (tw) raw.html = raw.html.replace(/(<input class="time-input"[^>]*? style=")/g, `$1width: ${tw}px; `);
      fs.writeFileSync(f, JSON.stringify(raw));
    } catch (e) {
      console.log(`FAIL ${name}: ${e.message.split('\n').slice(0, 3).join(' | ').slice(0, 400)}`);
      await page.screenshot({ path: `${TMP}/fail-${name}.png` }).catch(() => 0);
      await shut().catch(() => 0);
    }
  };
  const shot = async (n) => { await page.screenshot({ path: `${TMP}/${n}.png` }); console.log('shot', n); };
  return { ev, away, sh, shut, go, shown, row, btn, tag, sum, sign, pdf, s, shot, paper, right };
}
const X = (to) => [['.mantine-Modal-close', to]];
/** The side menu's own buttons (its places are linked by the harness). */
const SIDE = [['.desk-side > .mantine-Button-root', 'pc-new-order'], ['[data-side-toggle]', 'pc-side-open'], ['[data-twin-side]', 'pc-twin'], ['.desk-side-btn[aria-haspopup="dialog"]', 'pc-appearance']];
module.exports = { hands, X, SIDE, TMP, SEEDS };

if (require.main === module) (async () => {
  const PARTS = {};
  for (const f of fs.readdirSync(__dirname).filter((x) => /^cap-pc2-p\w+\.cjs$/.test(x)).sort()) Object.assign(PARTS, require('./' + f));
  const parts = process.argv.slice(2);
  const b = await launchRu();
  for (const part of parts) {
    const P = PARTS[part] || (process.env.PROBE ? { seed: part } : null);
    if (!P) { console.log('no part', part, Object.keys(PARTS).join(' ')); continue; }
    const t0 = Date.now();
    const p = await open(P.browser ? P.browser(b) : b, 'desk');
    try {
      const ids = await SEEDS[P.seed](p);
      const h = await hands(p);
      const ctx = { p, page: p.page, ids, ...h };
      if (process.env.PROBE) await require(process.env.PROBE)(ctx); else await P.run(ctx);
    } catch (e) { console.log('PART', part, (e.stack || e.message).split('\n').slice(0, 5).join(' | ')); }
    await p.ctx.close().catch(() => 0);
    console.log(part, ((Date.now() - t0) / 1000).toFixed(0) + 's');
  }
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
