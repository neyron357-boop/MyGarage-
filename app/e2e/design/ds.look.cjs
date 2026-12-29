/* Draws every preview as the system's page does (tokens.css first, data-theme on the root), measures its height, takes pictures. node ds.look.cjs [Comp,…] [theme,…] */
const fs = require('fs');
const http = require('http');
const path = require('path');
const { launch } = require('./lib.cjs');
const P = path.join(__dirname, 'ds/project');
const only = process.argv[2] && process.argv[2] !== '-' ? process.argv[2].split(',') : null;
const themes = (process.argv[3] || 'light,dark').split(',');
const W = +(process.env.W || 900);
(async () => {
  const srv = http.createServer((q, r) => { const f = path.join(P, decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(P) || !fs.existsSync(f)) { r.statusCode = 404; return r.end(); } let b = fs.readFileSync(f); if (f.endsWith('preview.html')) b = b.toString().replace('<head>', '<head><link rel="stylesheet" href="/tokens.css">').replace(/<html([^>]*)>/, `<html$1 data-theme="${new URL(q.url, 'http://x').searchParams.get('t')}">`); r.setHeader('content-type', { '.html': 'text/html', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' }[path.extname(f)] || 'application/octet-stream'); r.end(b); }).listen(0);
  const port = srv.address().port;
  const b = await launch();
  const hs = fs.existsSync('ds.heights.json') ? JSON.parse(fs.readFileSync('ds.heights.json', 'utf8')) : {};
  fs.mkdirSync('ds-shots', { recursive: true });
  const list = fs.readdirSync(path.join(P, 'components')).filter((c) => fs.existsSync(path.join(P, 'components', c, 'preview.html')) && (!only || only.includes(c)));
  const ctx = await b.newContext({ viewport: { width: W, height: 300 }, deviceScaleFactor: 1.5 });
  await Promise.all([0, 1, 2].map(async (k) => {
    const pg = await ctx.newPage();
    pg.on('response', (r) => { if (r.status() >= 400) console.log('404', r.url()); });
    for (const c of list.filter((_, i) => i % 3 === k)) for (const t of themes) {
      await pg.setViewportSize({ width: c === 'Cover' ? 960 : W, height: c === 'Cover' ? 288 : 300 });
      await pg.goto(`http://localhost:${port}/components/${c}/preview.html?t=${t}`);
      const h = await pg.evaluate(() => Math.ceil(document.querySelector('.pv')?.getBoundingClientRect().height ?? 288));
      const wide = await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (wide > 0) console.log('wide', c, wide);
      if (c !== 'Cover') hs[c] = Math.max(40, Math.min(4000, h));
      await pg.screenshot({ path: `ds-shots/${c}.${t}.png`, fullPage: true });
    }
  }));
  fs.writeFileSync('ds.heights.json', JSON.stringify(hs));
  await b.close(); srv.close();
  console.log(list.length, 'drawn');
})();
