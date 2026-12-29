/* Packed boards drawn from the canvas's own folder: node drawn.cjs <set> out.png name…  (Main is the first board) */
const { launch } = require('./lib.cjs'); const path = require('path'); const fs = require('fs'); const http = require('http');
(async () => {
  const [, , set, out, ...names] = process.argv; const root = path.join(__dirname, 'o', set, 'project');
  const T = { html: 'text/html; charset=utf-8', css: 'text/css', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', woff2: 'font/woff2' };
  const bad = [];
  const srv = http.createServer((q, r) => {
    const f = path.join(root, decodeURI(q.url.split('?')[0]));
    if (!f.startsWith(root) || !fs.existsSync(f)) { if (!/support\.js|favicon/.test(f)) bad.push(q.url); r.statusCode = 404; return r.end(); }
    r.setHeader('content-type', T[f.split('.').pop()] || 'text/plain'); r.end(fs.readFileSync(f));
  }).listen(0);
  const idx = JSON.parse(fs.readFileSync(path.join(root, 'canvas.json'))).boards; const b = await launch(); const shots = [];
  for (const n of names) {
    const k = idx[n + '.dc.html']; const p = await b.newPage({ viewport: { width: k.w, height: k.h } });
    await p.goto(`http://localhost:${srv.address().port}/${n}.dc.html`); await p.evaluate(() => document.fonts.ready.then(() => 0));
    shots.push((await p.screenshot()).toString('base64')); await p.close();
  }
  const p = await b.newPage({ viewport: { width: 1400, height: 400 } });
  await p.setContent(`<body style="margin:0;display:flex;flex-wrap:wrap;gap:8px;background:#888;align-items:flex-start">${shots.map((s) => `<img src="data:image/png;base64,${s}" style="max-width:460px">`).join('')}`);
  await p.screenshot({ path: out, fullPage: true }); await b.close(); srv.close(); srv.closeAllConnections?.(); console.log(set, 'missing files', bad);
})();
