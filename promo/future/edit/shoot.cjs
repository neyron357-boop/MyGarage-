// node shoot.cjs frames <с> <по>           — кадры ролика в build/out (30 кадров/с)
// node shoot.cjs look 0.5 1.3 2.4 …        — лист этих секунд в build/look.png
// node shoot.cjs events                    — звуки и касания в build/events.json
const http = require('http'), fs = require('fs'), path = require('path'); const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..', '..', '..'), B = path.join(__dirname, '..', 'build'); const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2' };
(async () => {
  const srv = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': TYPE[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); }).listen(0); const port = srv.address().port;
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1080, height: 1920 } }); p.on('pageerror', (e) => console.log('ERR', e.message)); p.on('console', (m) => m.text().startsWith('нет') && console.log(m.text()));
  await p.goto(`http://localhost:${port}/promo/future/edit/reel.html`); const info = await p.evaluate(() => window.ready); const cdp = await p.context().newCDPSession(p);
  const shot = async (t, f, format, quality) => { await p.evaluate((x) => window.seek(x), t); fs.writeFileSync(f, Buffer.from((await cdp.send('Page.captureScreenshot', { format, quality })).data, 'base64')); };
  const [mode, ...a] = process.argv.slice(2);
  if (mode === 'events') { fs.writeFileSync(path.join(B, 'events.json'), JSON.stringify(await p.evaluate(() => window.EVENTS))); console.log(info.taps.map((x) => x.join(' ')).join('\n')); }
  if (mode === 'look') { fs.rmSync(path.join(B, 'look'), { recursive: true, force: true }); fs.mkdirSync(path.join(B, 'look')); for (const t of a) await shot(+t, path.join(B, 'look', `${String(Math.round(t * 100)).padStart(5, '0')}.jpg`), 'jpeg', 88); }
  if (mode === 'frames') { fs.mkdirSync(path.join(B, 'out'), { recursive: true }); for (let i = Math.round(a[0] * 30); i < Math.round(a[1] * 30); i++) await shot(i / 30, path.join(B, 'out', `${String(i).padStart(5, '0')}.jpg`), 'jpeg', 96); }
  await b.close(); srv.close();
})().catch((e) => { console.error('FAILED', e.message); process.exit(1); });
