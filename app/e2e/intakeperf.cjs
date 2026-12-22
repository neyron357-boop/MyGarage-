const fs = require('fs');
const http = require('http');
const path = require('path');
const pw = require('playwright');
/*
 * Taking a car in with the app's camera, as on the phone (v1.54.1, the owner's iPhone recording of 05/12: the shutter 0.3–0.4 s,
 * «Новый заказ» 0.3–0.4 s after it, the first field 0.3–1.1 s, «Принять» → the job 1.4–1.6 s to settle): a board of OPEN open
 * jobs (the garage had ~70), the camera a canvas filming a car with a Dubai plate, CPU slowed SLOW×; RUNS times:
 *   shoot   — the shutter tapped: until «Новый заказ» is up with the photo and quiet (3 s);
 *   field   — the plate's code field tapped (the keyboard's own work is not here — Chromium has none);
 *   accept  — «Принять» tapped: until the job is up and quiet (3 s).
 * For each: the long animation frames (Chrome's LoAF: what ran, style and layout, paint) — the longest, the sum over 50 ms,
 * and the scripts that took most. Usage:
 *   npm run build -- --outDir <dir>;  node e2e/intakeperf.cjs <dist> [<other dist>]      DEV=http://localhost:5173/ — the dev
 *   server instead (names of functions, slower)                                          PROFILE=shoot|field|accept — a CPU profile
 */
const DIRS = process.env.DEV ? [process.env.DEV] : [process.argv[2] || 'dist', process.argv[3]].filter(Boolean);
const OPEN = Number(process.env.OPEN ?? 60);
const RUNS = Number(process.env.RUNS || 3);
const SLOW = Number(process.env.SLOW || 4);
const PROFILE = process.env.PROFILE || '';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.wasm': 'application/wasm', '.traineddata': 'application/octet-stream', '.gz': 'application/gzip' };

function serve(dir) {
  if (/^https?:/.test(dir)) return Promise.resolve({ server: null, base: dir.replace(/\/?$/, '/') });
  const root = path.resolve(dir);
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent((req.url || '/').split('?')[0]);
    let file = path.join(root, url === '/' ? 'index.html' : url);
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'index.html');
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, 'localhost', () => resolve({ server, base: `http://localhost:${server.address().port}/` })));
}

/** The demo's open jobs copied `n` times, with what belongs to them (as e2e/boardload.cjs). */
function grow(page, n) {
  return page.evaluate(async (n) => {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('mygarage');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    const all = (store) =>
      new Promise((res, rej) => {
        const r = db.transaction(store).objectStore(store).getAll();
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
    const tables = ['orders', 'items', 'invoices', 'payments', 'events', 'versions', 'decisions', 'media', 'notes', 'messages', 'debts', 'inspections'];
    const got = Object.fromEntries(await Promise.all(tables.map(async (t) => [t, await all(t)])));
    const open = got.orders.filter((o) => o.stage !== 'closed' && o.stage !== 'cancelled');
    const id = () => Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
    const put = Object.fromEntries(tables.map((t) => [t, []]));
    for (let k = 0; k < n; k++) {
      const src = open[k % open.length];
      const oid = id();
      put.orders.push({ ...src, id: oid, number: 200000 + k });
      const map = new Map([[src.id, oid]]);
      for (const it of got.items.filter((i) => i.orderId === src.id)) map.set(it.id, id()), put.items.push({ ...it, id: map.get(it.id), orderId: oid });
      for (const v of got.versions.filter((x) => x.orderId === src.id)) map.set(v.id, id()), put.versions.push({ ...v, id: map.get(v.id), orderId: oid });
      for (const x of got.inspections.filter((y) => y.orderId === src.id)) map.set(x.id, id()), put.inspections.push({ ...x, id: map.get(x.id), orderId: oid });
      for (const x of got.debts.filter((y) => y.orderId === src.id)) map.set(x.id, id()), put.debts.push({ ...x, id: map.get(x.id), orderId: oid });
      for (const d of got.decisions.filter((x) => x.orderId === src.id)) put.decisions.push({ ...d, id: id(), orderId: oid, versionId: map.get(d.versionId) ?? d.versionId, itemId: map.get(d.itemId) ?? d.itemId });
      for (const inv of got.invoices.filter((x) => x.orderId === src.id)) put.invoices.push({ ...inv, id: id(), orderId: oid, number: `G-${k}-${inv.number}` });
      for (const x of got.payments.filter((y) => y.orderId === src.id)) put.payments.push({ ...x, id: id(), orderId: oid });
      for (const e of got.events.filter((x) => x.orderId === src.id)) put.events.push({ ...e, id: id(), orderId: oid });
      for (const x of got.notes.filter((y) => y.orderId === src.id)) put.notes.push({ ...x, id: id(), orderId: oid });
      for (const x of got.messages.filter((y) => y.orderId === src.id)) put.messages.push({ ...x, id: id(), orderId: oid });
      for (const m of got.media.filter((x) => map.has(x.ownerId))) put.media.push({ ...m, id: id(), ownerId: map.get(m.ownerId) });
    }
    await new Promise((res, rej) => {
      const tx = db.transaction(Object.keys(put), 'readwrite');
      for (const [store, list] of Object.entries(put)) for (const r of list) tx.objectStore(store).put(r);
      tx.oncomplete = res;
      tx.onerror = () => rej(tx.error);
    });
    db.close();
    return open.length + n;
  }, n);
}

/** The camera: a canvas filming a car with a Dubai plate «B <number>» (as e2e/smoke.cjs), 1920 × 1440 like the iPhone's. */
function fakeCamera(page, number) {
  return page.evaluate((number) => {
    window.__e2eCamera?.done();
    const c = document.createElement('canvas');
    c.width = 1920;
    c.height = 1440;
    const g = c.getContext('2d');
    const bg = g.createLinearGradient(0, 0, 0, c.height);
    bg.addColorStop(0, '#9aa4ad');
    bg.addColorStop(1, '#5d5a55');
    g.fillStyle = bg;
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#26303b';
    g.beginPath();
    g.roundRect(230, 260, 1460, 900, 110);
    g.fill();
    const pw = 540;
    const ph = pw / 4.7;
    g.translate(960, 950);
    g.fillStyle = '#f7f7f2';
    g.strokeStyle = '#111';
    g.lineWidth = 4;
    g.beginPath();
    g.roundRect(-pw / 2, -ph / 2, pw, ph, 12);
    g.fill();
    g.stroke();
    const big = ph * 0.62;
    g.fillStyle = '#111';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `bold ${big * 0.3}px Arial`;
    g.fillText('DUBAI', -pw / 2 + pw * 0.1, -ph * 0.12);
    g.font = `bold ${big}px Arial`;
    g.fillText('B', -pw / 2 + pw * 0.3, ph * 0.04);
    g.fillText(String(number), pw * 0.16, ph * 0.04);
    const live = document.createElement('canvas');
    live.width = c.width;
    live.height = c.height;
    const lg = live.getContext('2d');
    let n = 0;
    const paint = () => {
      lg.drawImage(c, 0, 0);
      lg.fillStyle = n++ % 2 ? '#5d5a55' : '#5e5a55';
      lg.fillRect(0, live.height - 2, 2, 2);
    };
    paint();
    const timer = setInterval(paint, 80);
    const stream = live.captureStream(15);
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    window.__e2eCamera = { done: () => (clearInterval(timer), (navigator.mediaDevices.getUserMedia = real)) };
    navigator.mediaDevices.getUserMedia = async () => stream.clone();
  }, number);
}

/** Long animation frames, kept from the start (buffered) — read for a window of time. */
const watchFrames = () => {
  window.__loaf = [];
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries())
        window.__loaf.push({
          t: e.startTime,
          d: e.duration,
          block: e.blockingDuration,
          layout: e.renderStart && e.styleAndLayoutStart ? e.duration - (e.styleAndLayoutStart - e.startTime) : 0,
          scripts: (e.scripts || []).map((s) => ({ d: s.duration, inv: s.invoker, fn: s.sourceFunctionName, url: (s.sourceURL || '').split('/').pop(), at: s.sourceCharPosition, forced: s.forcedStyleAndLayoutDuration })),
        });
    }).observe({ type: 'long-animation-frame', buffered: true });
  } catch {
    // not here
  }
  window.__taps = [];
  addEventListener('touchstart', () => window.__taps.push(performance.now()), { capture: true, passive: true });
};

async function tapAt(cdp, page, locator) {
  await locator.waitFor({ timeout: 60000 });
  const b = await locator.boundingBox();
  const x = b.x + b.width / 2;
  const y = b.y + b.height / 2;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await page.waitForTimeout(40);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

function summary(frames, from, to) {
  const inside = frames.filter((f) => f.t >= from && f.t < to);
  const sum = inside.reduce((a, f) => a + f.d, 0);
  const longest = inside.reduce((a, f) => Math.max(a, f.d), 0);
  const scripts = new Map();
  for (const f of inside)
    for (const s of f.scripts) {
      const k = `${s.inv || '?'} · ${s.fn || '(anon)'} ${s.url}${s.at >= 0 ? ':' + s.at : ''}`;
      scripts.set(k, (scripts.get(k) || 0) + s.d);
    }
  const layout = inside.reduce((a, f) => a + f.layout, 0);
  return { n: inside.length, sum: Math.round(sum), longest: Math.round(longest), layout: Math.round(layout), first: inside[0] ? Math.round(inside[0].t - from) : null, scripts: [...scripts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6) };
}

async function launch() {
  for (const channel of [process.env.E2E_BROWSER, 'chromium', 'chrome', 'msedge'].filter(Boolean)) {
    try {
      return await pw.chromium.launch(channel === 'chromium' ? {} : { channel });
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

async function profileOf(cdp, act) {
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
  await cdp.send('Profiler.start');
  await act();
  const { profile } = await cdp.send('Profiler.stop');
  const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
  const parent = new Map();
  for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const self = new Map();
  const total = new Map();
  const name = (n) => `${n.callFrame.functionName || '(anon)'} ${path.basename(n.callFrame.url || '').split('?')[0]}:${n.callFrame.lineNumber + 1}`;
  profile.samples.forEach((id, i) => {
    const ms = (profile.timeDeltas[i + 1] ?? 500) / 1000;
    const k0 = name(nodes.get(id));
    self.set(k0, (self.get(k0) ?? 0) + ms);
    const seen = new Set();
    for (let x = id; x !== undefined; x = parent.get(x)) {
      const k = name(nodes.get(x));
      if (!seen.has(k)) (seen.add(k), total.set(k, (total.get(k) ?? 0) + ms));
    }
  });
  const topOf = (m) => [...m.entries()].filter(([k]) => !/^\((root|program|idle)\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 45).map(([k, v]) => `${v.toFixed(1).padStart(8)}  ${k}`).join('\n');
  console.log('  own time\n' + topOf(self) + '\n  with what it calls\n' + topOf(total));
}

async function run(dir) {
  const { server, base } = await serve(dir);
  const browser = await launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, locale: 'ru-RU', hasTouch: true, isMobile: true });
  await ctx.addInitScript(() => localStorage.getItem('mygarage.feedback') ?? localStorage.setItem('mygarage.feedback', '0'));
  await ctx.addInitScript(watchFrames);
  const page = await ctx.newPage();
  page.on('dialog', (d) => void d.accept().catch(() => undefined));
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
  await page.goto(base + '#/settings?tab=data');
  await page.getByRole('button', { name: 'Загрузить демо-данные' }).click();
  await page.waitForTimeout(300);
  await page.waitForFunction(() => !document.querySelector('button[data-loading]'), null, { timeout: 120000 });
  if (OPEN) await grow(page, OPEN);
  await page.goto(base + '#/');
  await page.reload();
  await top('.job-row').first().waitFor({ timeout: 60000 });
  await page.waitForTimeout(2500);
  const cdp = await ctx.newCDPSession(page);
  if (SLOW > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOW });
  const out = [];
  for (let r = 0; r < RUNS; r++) {
    await fakeCamera(page, 70415 + r * 7);
    // «＋» held — «Фото номера» (a right click, as on a PC: the same quick actions).
    const plus = page.locator('.tab-plus');
    await plus.waitFor({ timeout: 30000 });
    // (since v1.108 the big button is that camera itself: a tap)
    if ((await page.locator('.tab-plus[data-plus="camera"]').count()) > 0) await plus.click();
    else {
      await plus.click({ button: 'right' });
      await page.locator('[data-quick="photo"]').click();
    }
    await page.locator('.cam[data-phase="live"]').waitFor({ timeout: 30000 });
    await page.locator('.plate-scan[data-state="stable"]').waitFor({ timeout: 60000 }).catch(() => undefined);
    await page.waitForTimeout(1200);
    const measure = async (name, act, ms) => {
      const n = await page.evaluate(() => window.__taps.length);
      if (PROFILE === name && r === 0) await profileOf(cdp, async () => (await act(), await page.waitForTimeout(ms)));
      else (await act(), await page.waitForTimeout(ms));
      const { t0, frames, extra } = await page.evaluate((n) => ({ t0: window.__taps[n], frames: window.__loaf, extra: window.__phase }), n);
      return { name, ...summary(frames, t0, t0 + ms), extra };
    };
    const shoot = await measure('shoot', () => tapAt(cdp, page, page.locator('.cam-shutter')), 3500);
    await page.waitForURL(/orders\/new\?photo=/, { timeout: 30000 });
    await top('.car-shot').waitFor({ timeout: 30000 });
    await page.waitForTimeout(2500);
    const field = await measure('field', () => tapAt(cdp, page, top('input[aria-label="Код"]')), 1500);
    // A number no car of the base has (the camera may read one that is there — then it is «Открыть №…», not «Принять»).
    await top('input[aria-label="Номер"]').fill(String(30000 + Math.floor(Math.random() * 60000)));
    await page.evaluate(() => document.activeElement?.blur());
    await page.waitForTimeout(1200);
    const accept = await measure('accept', () => tapAt(cdp, page, page.getByRole('button', { name: 'Принять' })), 3500);
    await page.waitForURL(/#\/orders\/(?!new)/, { timeout: 30000 });
    out.push([shoot, field, accept]);
    // Back to the board for the next car.
    await page.goto(base + '#/');
    await top('.job-row').first().waitFor({ timeout: 60000 });
    await page.waitForTimeout(2000);
  }
  await browser.close();
  server?.close();
  return { out, errors };
}

(async () => {
  for (const dir of DIRS) {
    const { out, errors } = await run(dir);
    console.log(`\n== ${dir} · ${OPEN} more open jobs · CPU ×${SLOW} · ${RUNS} runs`);
    for (const k of [0, 1, 2]) {
      const rows = out.map((r) => r[k]);
      const med = (f) => rows.map(f).sort((a, b) => a - b)[Math.floor(rows.length / 2)];
      console.log(`${rows[0].name.padEnd(7)} long frames: sum ${med((x) => x.sum)} ms · longest ${med((x) => x.longest)} ms · style+layout+paint ${med((x) => x.layout)} ms   (runs: ${rows.map((x) => `${x.sum}/${x.longest}`).join(', ')})`);
      for (const [s, d] of rows[0].scripts) console.log(`          ${String(Math.round(d)).padStart(5)} ms  ${s}`);
    }
    if (errors.length) console.log('page errors:', errors.slice(0, 5));
  }
})();
