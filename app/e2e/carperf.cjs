const fs = require('fs');
const http = require('http');
const path = require('path');
const zlib = require('zlib');
const { chromium } = require('playwright');

/*
 * The customer's page of their car, measured (v1.46.3 — the owner: «оптимизация веб для клиента, чтобы работало быстро без
 * зависаний и в высоком FPS; чтобы видео и фото загружались максимально быстро»). The built site (dist-site, `npm run site`)
 * on a phone 390×844 (DPR 3, touch), the CPU slowed (×4), the garage's server played behind a tunnel as Cloudflare's is (150 ms
 * there and back, 2 MB/s): a car with 6 visits, 40 photos, 4 round videos, damage points.
 *   first ms  — the page drawn (its car's name on the screen), from the tap on the link;
 *   hero ms   — the car's photo there (sharp);
 *   circles ms — the round videos' pictures there (v1.59: the list of them; no gallery, no 3D car), from the moment they are scrolled to;
 *   load long — long tasks (> 50 ms) while it opens: how many, how long in all;
 *   scroll    — the whole page scrolled by a finger, top to bottom: frames drawn, late (> 25 ms apart), main-thread ms, paint,
 *               raster; long tasks while scrolling.
 *   node e2e/carperf.cjs [dist-site] [other dist-site]   (CPU=×n, NET=0 — no tunnel)
 */
const DIRS = [process.argv[2] || 'dist-site', process.argv[3]].filter(Boolean);
const SLOW = Number(process.env.CPU || 4);
const NET = process.env.NET !== '0';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.jpg': 'image/jpeg' };
function serveSite(dir) {
  const root = path.resolve(dir);
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent((req.url || '/').split('?')[0]);
    let file = path.join(root, url === '/' ? 'index.html' : url);
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'index.html');
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'max-age=600' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, base: `http://127.0.0.1:${server.address().port}/` })));
}

/** The car's page as the app makes it — big: six visits, forty photos, four round videos, points. */
function bigPage() {
  const cars = fs.readdirSync(path.join(__dirname, '..', 'public', 'cars')).filter((f) => f.endsWith('.jpg')).slice(0, 40);
  const media = cars.map((f, i) => ({ id: `p${i}`, kind: 'photo', at: new Date(Date.UTC(2026, 11, 3) - i * 86_400_000 * 9).toISOString(), visit: `v${i % 6}`, file: f }));
  for (let i = 0; i < 4; i++) media.unshift({ id: `c${i}`, kind: 'video', round: true, poster: true, secs: 8 + i, at: new Date(Date.UTC(2026, 11, 4, 8, i)).toISOString(), visit: i < 3 ? 'v0' : 'v2', ...(i % 2 ? { title: 'FRONT BRAKE PADS' } : {}), file: cars[i] });
  const visits = Array.from({ length: 6 }, (_, k) => ({
    id: `v${k}`,
    number: 400 - k,
    at: new Date(Date.UTC(2026, 11 - k * 2, 3)).toISOString(),
    ...(k ? { until: new Date(Date.UTC(2026, 11 - k * 2, 4)).toISOString() } : {}),
    km: 90000 - k * 7000,
    state: k ? 'done' : 'work',
    complaint: 'Noise from the front, check please',
    summary: 'We replaced the worn parts and checked the car on the road.',
    lines: Array.from({ length: 6 }, (_, n) => ({ n: n + 1, name: ['FRONT BRAKE PADS', 'ENGINE OIL 5W-30', 'OIL FILTER', 'AIR FILTER', 'WHEEL ALIGNMENT', 'AC GAS REFILL'][n], kind: n < 4 ? 'part' : 'work', state: k ? 'done' : n < 3 ? 'done' : 'work', text: 'So the car runs safely and smoothly.', media: media.filter((m) => m.visit === `v${k}` && m.kind === 'photo').slice(n, n + 2).map((m) => m.id) })),
    media: media.filter((m) => m.visit === `v${k}`).map((m) => m.id),
    marks: k % 2 ? [] : [{ id: `m${k}a`, n: 1, view: 'front', x: 0.3, y: 0.6, type: 'scratch', partWords: 'Front bumper', typeWords: 'Scratch', media: [media[5].id] }, { id: `m${k}b`, n: 2, view: 'left', x: 0.5, y: 0.5, type: 'dent', partWords: 'Front left door', typeWords: 'Dent', media: [] }],
    events: [{ at: new Date(Date.UTC(2026, 11 - k * 2, 3, 6)).toISOString(), kind: 'in' }, { at: new Date(Date.UTC(2026, 11 - k * 2, 3, 7)).toISOString(), kind: 'photos', n: 8 }, { at: new Date(Date.UTC(2026, 11 - k * 2, 3, 9)).toISOString(), kind: 'work' }],
    ...(k ? { checks: ['Test drive · 5 km', 'No leaks', 'Washed'] } : {}),
    team: [{ name: 'Ali', role: 'Mechanic' }],
  }));
  return {
    page: {
      v: 1,
      lang: 'en',
      made: new Date().toISOString(),
      garage: { name: 'MADE UP GARAGE LLC', phone: '+97140000000', maps: 'https://maps.google.com/?q=x' },
      customer: { name: 'Made Up Owner' },
      car: { title: 'Toyota Camry', make: 'Toyota', model: 'Camry', year: 2021, plate: { emirate: 'DXB', code: 'C', number: '12345' }, plateText: 'Dubai C 12345', vin: 'JTNB11HK0J1234567', color: 'White', paint: 'white', shape: 'sedan', km: 90000, cover: 'p0' },
      media: media.map(({ file: _f, ...m }) => m),
      visits,
      next: [{ name: 'Engine oil & filter', at: new Date(Date.UTC(2027, 2, 1)).toISOString(), state: 'ok' }],
      brief: '',
    },
    files: new Map(media.map((m) => [m.id, m.file])),
  };
}

/** The garage's server behind a tunnel: 150 ms there and back, 2 MB/s — and its files as the server keeps them (thumb · card). */
function serveGarage(big) {
  const dir = path.join(__dirname, '..', 'public', 'cars');
  const json = JSON.stringify(big.page);
  const server = http.createServer((req, res) => {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type' };
    if (req.method === 'OPTIONS') return res.writeHead(204, cors).end();
    const parts = req.url.split('?')[0].split('/').filter(Boolean);
    const later = (fn) => setTimeout(fn, NET ? 75 : 0);
    if (parts.length === 3) {
      const gz = /gzip/.test(req.headers['accept-encoding'] || '') && process.env.GZIP !== '0';
      const body = gz ? zlib.gzipSync(json) : Buffer.from(json);
      return later(() => res.writeHead(200, { ...cors, 'Content-Type': 'application/json', ...(gz ? { 'Content-Encoding': 'gzip' } : {}) }).end(body));
    }
    const f = big.files.get(decodeURIComponent(parts[4] || ''));
    if (!f) return res.writeHead(404, cors).end();
    const bytes = fs.readFileSync(path.join(dir, f));
    later(() => {
      res.writeHead(200, { ...cors, 'Content-Type': 'image/jpeg', 'Content-Length': bytes.length, 'Cache-Control': 'private, max-age=31536000, immutable' });
      // 2 MB/s: the bytes in pieces.
      if (!NET) return res.end(bytes);
      let at = 0;
      const step = () => {
        if (at >= bytes.length) return res.end();
        const piece = bytes.subarray(at, at + 20_000);
        at += piece.length;
        res.write(piece);
        setTimeout(step, 10);
      };
      step();
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, base: `http://127.0.0.1:${server.address().port}` })));
}

async function launch() {
  const args = ['--enable-unsafe-swiftshader'];
  for (const channel of [process.env.E2E_BROWSER, 'chromium', 'chrome', 'msedge'].filter(Boolean)) {
    try {
      return await chromium.launch(channel === 'chromium' ? { args } : { channel, args });
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

function frameStats(events) {
  const names = new Map();
  for (const e of events) if (e.ph === 'M' && e.name === 'thread_name') names.set(`${e.pid}:${e.tid}`, e.args.name);
  const mains = [...names.entries()].filter(([, v]) => v === 'CrRendererMain').map(([k]) => k);
  let main = { cpu: -1, k: '' };
  for (const k of mains) {
    const cpu = events.filter((e) => `${e.pid}:${e.tid}` === k && e.name === 'RunTask' && e.ph === 'X').reduce((s, e) => s + (e.tdur || e.dur || 0), 0);
    if (cpu > main.cpu) main = { cpu, k };
  }
  const pid = main.k.split(':')[0];
  const ofMain = events.filter((e) => `${e.pid}:${e.tid}` === main.k && e.ph === 'X');
  const sum = (n) => ofMain.filter((e) => e.name === n).reduce((s, e) => s + (e.tdur || e.dur || 0), 0) / 1000;
  const long = ofMain.filter((e) => e.name === 'RunTask' && (e.dur || 0) > 50_000);
  const workers = [...names.entries()].filter(([k, v]) => /CompositorTileWorker/.test(v) && k.startsWith(`${pid}:`)).map(([k]) => k);
  const raster = events.filter((e) => workers.includes(`${e.pid}:${e.tid}`) && e.ph === 'X' && /RasterTask|TaskGraphRunner::RunTask/.test(e.name)).reduce((s, e) => s + (e.tdur || e.dur || 0), 0) / 1000;
  const draws = events.filter((e) => String(e.pid) === pid && e.name === 'DrawFrame').map((e) => e.ts).sort((a, b) => a - b);
  let late = 0;
  for (let i = 1; i < draws.length; i++) if (draws[i] - draws[i - 1] > 25000) late++;
  return { frames: draws.length, late, main: Math.round(main.cpu / 1000), paint: Math.round(sum('Paint')), raster: Math.round(raster), long: long.length, longMs: Math.round(long.reduce((s, e) => s + e.dur, 0) / 1000) };
}

async function run(dir) {
  const { server: site, base } = await serveSite(dir);
  const big = bigPage();
  const { server: garage, base: g } = await serveGarage(big);
  const browser = await launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'en-GB' });
  // VARIANT=css — a suspect switched off (the same page otherwise).
  if (process.env.VARIANT) await ctx.addInitScript((css) => document.addEventListener('DOMContentLoaded', () => document.head.appendChild(Object.assign(document.createElement('style'), { textContent: css }))), process.env.VARIANT);
  await ctx.addInitScript(() => {
    window.__long = [];
    try {
      new PerformanceObserver((l) => window.__long.push(...l.getEntries().map((e) => e.duration))).observe({ type: 'longtask', buffered: true });
    } catch {
      // no long tasks here
    }
  });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  // The browser's text and fonts warmed first (a fresh browser lays out its first page of text slowly — a phone's are warm).
  await page.setContent('<p style="font: 17px -apple-system, system-ui, sans-serif">Warm ١٢٣ Тест</p>');
  await page.evaluate(() => document.body.offsetHeight);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOW });
  if (process.env.PROFILE) await browser.startTracing(page, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'v8.execute'] });
  const t0 = Date.now();
  await page.goto(`${base}?server=${encodeURIComponent(g)}#Gr4ge7k7Qm2Xa9rT`.replace('http://127.0.0.1', 'http://localhost'), { waitUntil: 'commit' });
  await page.locator('.cp-head h1').waitFor({ timeout: 60000 });
  const first = Date.now() - t0;
  await page.waitForFunction(() => !!document.querySelector('.cp-hero-slide img[data-in], .cp-photo img[data-in]'), null, { timeout: 60000, polling: 50 });
  const hero = Date.now() - t0;
  await page.waitForTimeout(1500);
  const loadLong = await page.evaluate(() => window.__long.slice());
  if (process.env.PROFILE) {
    const ev = JSON.parse((await browser.stopTracing()).toString()).traceEvents.filter((e) => e.ph === 'X' && e.dur > 8000);
    const by = new Map();
    for (const e of ev) {
      const k = e.name + (e.args?.data?.url ? ' ' + String(e.args.data.url).split('/').pop() : e.args?.data?.functionName ? ' ' + e.args.data.functionName : '');
      by.set(k, (by.get(k) ?? 0) + e.dur / 1000);
    }
    const lays = ev.filter((e) => e.name === 'Layout').sort((x, y) => y.dur - x.dur).slice(0, 8);
    for (const l of lays) console.log('LAYOUT', Math.round(l.dur / 1000), 'ms objects', l.args?.beginData?.dirtyObjects, '/', l.args?.beginData?.totalObjects, 'forced by', (l.args?.beginData?.stackTrace ?? []).slice(0, 3).map((f) => f.functionName + ':' + f.lineNumber).join(' < '));
    console.log([...by.entries()].sort((a, b) => b[1] - a[1]).slice(0, 18).map(([k, v]) => `${Math.round(v)} ms  ${k}`).join(String.fromCharCode(10)));
  }
  // The round videos: scrolled to, the open group's pictures there.
  await page.evaluate(() => document.getElementById('circles')?.scrollIntoView({ block: 'start' }));
  const tg = Date.now();
  await page.waitForFunction(() => { const imgs = [...document.querySelectorAll('#circles .cp-reel-group[data-open] .cp-reel img, #circles > .cp-reels .cp-reel img')]; return imgs.length > 0 && imgs.every((i) => i.hasAttribute('data-in')); }, null, { timeout: 60000, polling: 50 });
  const grid = Date.now() - tg;
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(1200);
  // The whole page scrolled by a finger, top to bottom.
  await page.evaluate(() => {
    window.__long = [];
    // Frames as the page sees them: each animation frame's moment while it scrolls.
    window.__frames = [];
    const tick = (t) => {
      window.__frames.push(t);
      if (!window.__stop) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await browser.startTracing(page, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'disabled-by-default-devtools.timeline.frame', 'cc', 'benchmark'] });
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < height; y += 1600) await cdp.send('Input.synthesizeScrollGesture', { x: 195, y: 600, yDistance: -1600, speed: 2400, gestureSourceType: 'touch', repeatCount: 1 });
  const scroll = frameStats(JSON.parse((await browser.stopTracing()).toString()).traceEvents);
  const fr = await page.evaluate(() => {
    window.__stop = true;
    const f = window.__frames;
    const gaps = f.slice(1).map((t, i) => t - f[i]);
    return { n: f.length, late: gaps.filter((g) => g > 25).length, worst: Math.round(Math.max(0, ...gaps)), fps: Math.round((f.length - 1) / ((f[f.length - 1] - f[0]) / 1000)) };
  });
  const scrollLong = await page.evaluate(() => window.__long.slice());
  await browser.close();
  site.close();
  garage.close();
  const total = (l) => Math.round(l.reduce((s, x) => s + x, 0));
  return {
    'first ms': first,
    'hero ms': hero,
    'circles ms': grid,
    'load long': `${loadLong.length} · ${total(loadLong)} ms`,
    fps: fr.fps,
    'late frames': `${fr.late}/${fr.n}`,
    'worst frame ms': fr.worst,
    'scroll main ms': scroll.main,
    paint: scroll.paint,
    raster: scroll.raster,
    'scroll long': `${scrollLong.length} · ${total(scrollLong)} ms (max ${Math.round(Math.max(0, ...scrollLong))})`,
  };
}

(async () => {
  const rows = {};
  for (const d of DIRS) rows[d] = await run(d);
  console.log(`\nthe car's page (CPU ×${SLOW}${NET ? ', tunnel 150 ms · 2 MB/s' : ''})`);
  console.table(rows);
})();
