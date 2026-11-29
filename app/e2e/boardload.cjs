const fs = require('fs');
const http = require('http');
const path = require('path');
const pw = require('playwright');
/*
 * The board at the start with a real garage's number of open jobs (v1.13: the garage had 69 on its board): the demo's open
 * jobs copied OPEN times (with their lines, journal, photos' records, versions, answers, money), then the app reloaded
 * RUNS times — when the first screen, the first paint and the board's first car came, ms from the navigation, in Chromium
 * with the CPU slowed down (WebKit on Windows stores no files in IndexedDB — the demo does not go in whole there):
 *   SLOW=4 node e2e/boardload.cjs dist [otherDist]       PROFILE=1 — and a CPU profile of one start
 */
const DIRS = [process.argv[2] || 'dist', process.argv[3]].filter(Boolean);
const ENGINE = process.env.ENGINE || 'chromium';
const OPEN = Number(process.env.OPEN ?? 60);
const RUNS = Number(process.env.RUNS || 5);
const SLOW = Number(process.env.SLOW || 4);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ttf': 'font/ttf' };
function serve(dir) {
  const root = path.resolve(dir);
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent((req.url || '/').split('?')[0]);
    let file = path.join(root, url === '/' ? 'index.html' : url);
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'index.html');
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, base: `http://127.0.0.1:${server.address().port}/` })));
}

/** The demo's open jobs copied `n` times, with what belongs to them, straight into the database. */
function grow(page, n) {
  return page.evaluate(async (n) => {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('mygarage');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    const all = (store) => new Promise((res, rej) => {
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

const step = (m) => process.env.DEBUG && console.log(new Date().toISOString().slice(11, 19), m);
async function launch() {
  if (ENGINE !== 'chromium') return pw[ENGINE].launch();
  for (const channel of [process.env.E2E_BROWSER, 'chromium', 'chrome', 'msedge'].filter(Boolean)) {
    try {
      return await pw.chromium.launch(channel === 'chromium' ? {} : { channel });
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

async function run(dir) {
  const { server, base } = await serve(dir);
  const browser = await launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU' });
  await ctx.addInitScript(() => {
    localStorage.getItem('mygarage.feedback') ?? localStorage.setItem('mygarage.feedback', '0');
    const w = window;
    w.__start = {};
    const mo = new MutationObserver(() => {
      if (!w.__start.screen && document.querySelector('.screen')) w.__start.screen = Math.round(performance.now());
      if (!w.__start.board && document.querySelector('.screen[data-role="top"] .job-row')) {
        w.__start.board = Math.round(performance.now());
        requestAnimationFrame(() => requestAnimationFrame(() => (w.__start.painted = Math.round(performance.now()))));
        mo.disconnect();
      }
    });
    mo.observe(document, { subtree: true, childList: true });
  });
  const page = await ctx.newPage();
  // a «leave the page?» of the app (unsaved work) — yes: the next start is measured
  page.on('dialog', (d) => void d.accept().catch(() => undefined));
  const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
  step('settings');
  await page.goto(base + '#/settings?tab=data');
  await page.getByRole('button', { name: 'Загрузить демо-данные' }).click();
  await page.waitForTimeout(300);
  await page.waitForFunction(() => !document.querySelector('button[data-loading]'), null, { timeout: 120000 });
  step('demo in');
  const jobs = OPEN ? await grow(page, OPEN) : '';
  step('grown');
  await page.goto(base + '#/');
  await top('.job-row').first().waitFor({ timeout: 60000 });
  await page.waitForTimeout(2000);
  if (ENGINE === 'chromium' && SLOW > 1) await (await ctx.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: SLOW });
  const rows = [];
  // PROFILE=1 (chromium): the CPU profile of one more start, its functions by own time and with what they call
  if (process.env.PROFILE && ENGINE === 'chromium') {
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 1000 });
    await cdp.send('Profiler.start');
    await page.reload({ waitUntil: 'commit' });
    await top('.job-row').first().waitFor({ timeout: 60000 });
    await page.waitForTimeout(300);
    const { profile } = await cdp.send('Profiler.stop');
    const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
    const parent = new Map();
    for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
    const self = new Map();
    const total = new Map();
    const name = (n) => `${n.callFrame.functionName || '(anon)'} ${path.basename(n.callFrame.url || '')}:${n.callFrame.lineNumber + 1}`;
    profile.samples.forEach((id, i) => {
      const ms = (profile.timeDeltas[i + 1] ?? 1000) / 1000;
      self.set(name(nodes.get(id)), (self.get(name(nodes.get(id))) ?? 0) + ms);
      const seen = new Set();
      for (let x = id; x !== undefined; x = parent.get(x)) {
        const k = name(nodes.get(x));
        if (!seen.has(k)) (seen.add(k), total.set(k, (total.get(k) ?? 0) + ms));
      }
    });
    const topOf = (m) => [...m.entries()].filter(([k]) => !/^\((root|program|idle)\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k, v]) => `${v.toFixed(1).padStart(8)}  ${k}`).join('\n');
    console.log('own\n' + topOf(self) + '\nwith callees\n' + topOf(total));
    await page.waitForTimeout(1500);
  }
  for (let r = 0; r < RUNS; r++) {
    step('reload ' + r);
    await page.reload({ waitUntil: 'commit' });
    await top('.job-row').first().waitFor({ timeout: 60000 });
    step('rows');
    await page.waitForFunction(() => window.__start.painted, null, { timeout: 60000 });
    rows.push(await page.evaluate(() => window.__start));
    await page.waitForTimeout(1500);
  }
  // SCROLL=1: the board scrolled down screen by screen — the cards drawn come before the end is reached
  if (process.env.SCROLL) {
    if (ENGINE === 'chromium' && SLOW > 1) await (await ctx.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const seen = [];
    for (let k = 0; k < 14; k++) {
      seen.push(await page.evaluate(() => {
        const top = document.querySelector('.screen[data-role="top"]');
        const sc = top.querySelector('.screen-scroll');
        const left = sc.scrollHeight - sc.clientHeight - sc.scrollTop;
        return `${top.querySelectorAll('.job-row').length} cards, ${Math.round(left)} px to the end`;
      }));
      await page.mouse.move(195, 500);
      await page.mouse.wheel(0, 600);
      await page.waitForTimeout(250);
    }
    console.log('scrolling: ' + seen.join(' · '));
  }
  await browser.close();
  server.close();
  const med = (k) => {
    const v = rows.map((x) => x[k]).filter((x) => x !== undefined).sort((a, b) => a - b);
    return v[Math.floor(v.length / 2)];
  };
  return { jobs, screen: med('screen'), board: med('board'), painted: med('painted'), all: rows.map((x) => x.painted).join(' ') };
}

(async () => {
  for (const d of DIRS) {
    const r = await run(d);
    console.log(`${d} · ${ENGINE}${SLOW > 1 ? ` CPU ×${SLOW}` : ''} · ${r.jobs} open jobs · median of ${RUNS}: first screen ${r.screen} ms, board's first car ${r.board} ms, painted ${r.painted} ms  (painted: ${r.all})`);
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
