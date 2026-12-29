/* Every colour and shadow variable of the app, resolved in both themes, on the phone and on the PC → vars.json */
const fs = require('fs');
const { open, launch, HERE } = require('./lib.cjs');
const read = async (page) => page.evaluate(async () => {
  const names = new Set();
  const walk = (rules) => { for (const r of rules) { if (r.style) for (const n of r.style) if (n.startsWith('--')) names.add(n); if (r.cssRules) walk(r.cssRules); } };
  for (const s of document.styleSheets) { try { walk(s.cssRules); } catch {} }
  const scopes = { root: document.documentElement, screen: document.querySelector('.screen[data-role="top"], .desk-main, #root') };
  const wa = document.querySelector('[class*="wa-"]');
  if (wa) scopes.wa = wa;
  const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const hex2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  const norm = (c) => {
    let m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/.exec(c), v;
    if (m) v = [+m[1], +m[2], +m[3], m[4] == null ? 1 : +m[4]];
    else if ((m = /^color\(srgb\s+([-\d.e]+)\s+([-\d.e]+)\s+([-\d.e]+)(?:\s*\/\s*([\d.e-]+))?\s*\)$/.exec(c))) v = [m[1] * 255, m[2] * 255, m[3] * 255, m[4] == null ? 1 : +m[4]];
    else { cv.clearRect(0, 0, 1, 1); cv.fillStyle = '#000'; cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; v = [d[0], d[1], d[2], d[3] / 255]; }
    return '#' + hex2(v[0]) + hex2(v[1]) + hex2(v[2]) + (v[3] >= 0.999 ? '' : hex2(v[3] * 255));
  };
  const out = {};
  for (const [sn, el] of Object.entries(scopes)) {
    const probe = document.createElement('i');
    probe.style.cssText = 'position:absolute;transition:none!important;display:none';
    el.append(probe);
    out[sn] = {};
    const get = (th) => {
      document.documentElement.setAttribute('data-mantine-color-scheme', th);
      for (const n of names) {
        const raw = getComputedStyle(probe).getPropertyValue(n).trim();
        if (!raw || /url\(/.test(raw)) continue;
        if (CSS.supports('color', raw)) { probe.style.color = raw; (out[sn][n] ??= {})[th] = norm(getComputedStyle(probe).color); probe.style.color = ''; }
        else if (/px/.test(raw) && CSS.supports('box-shadow', raw)) { probe.style.boxShadow = raw; (out[sn][n] ??= {})[th] = 'S:' + getComputedStyle(probe).boxShadow; probe.style.boxShadow = ''; }
      }
    };
    get('light'); get('dark');
    document.documentElement.setAttribute('data-mantine-color-scheme', 'light');
    probe.remove();
  }
  return out;
});
(async () => {
  const b = await launch();
  const res = {};
  await Promise.all(['phone', 'desk'].map(async (w) => {
    const p = await open(b, w);
    await p.go('#/', 1200);
    const a = await read(p.page);
    await p.open(p.C); await p.wait(400);
    const c = await read(p.page);
    res[w] = { ...a, ...Object.fromEntries(Object.entries(c).map(([k, v]) => ['wa_' + k, v])) };
  }));
  await b.close();
  fs.writeFileSync(HERE + '/vars.json', JSON.stringify(res));
  for (const w in res) for (const s in res[w]) console.log(w, s, Object.keys(res[w][s]).length);
})().catch((e) => { console.error(e); process.exit(1); });
