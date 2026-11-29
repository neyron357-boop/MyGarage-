const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright');
/*
 * The app's start by kind of work (v1.13): from the reload to the board's first job on screen — compiling and running the
 * scripts, the styles, layout, paint, IndexedDB — main-thread CPU from a Chrome trace, several starts averaged.
 *   node e2e/startcost.cjs dist [cpuSlowdown] [otherDist]
 */
const DIRS = [process.argv[2] || 'dist', process.argv[4]].filter(Boolean);
const SLOW = Number(process.argv[3] || 4);
const RUNS = Number(process.env.RUNS || 4);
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
async function launch() {
  for (const channel of [process.env.E2E_BROWSER, 'chromium', 'chrome', 'msedge'].filter(Boolean)) {
    try {
      return await chromium.launch(channel === 'chromium' ? {} : { channel });
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}
const KINDS = {
  'compile JS': ['v8.compile', 'V8.CompileCode', 'v8.compileModule', 'V8.CompileLazy'],
  'run JS': ['EvaluateScript', 'v8.evaluateModule', 'FunctionCall', 'TimerFire', 'FireAnimationFrame', 'EventDispatch', 'V8.Execute', 'RunMicrotasks'],
  styles: ['UpdateLayoutTree', 'ParseAuthorStyleSheet'],
  layout: ['Layout'],
  paint: ['Paint', 'PaintImage', 'Layerize', 'UpdateLayer', 'PrePaint', 'Commit'],
  html: ['ParseHTML'],
  gc: ['MinorGC', 'MajorGC', 'V8.GCScavenger', 'V8.GCCompactor', 'BlinkGC.AtomicPhase'],
};

async function run(dir) {
  const { server, base } = await serve(dir);
  const browser = await launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: false });
  await ctx.addInitScript(() => localStorage.getItem('mygarage.feedback') ?? localStorage.setItem('mygarage.feedback', '0'));
  // when the first paint, the first screen and the board's first job came (ms from the navigation)
  await ctx.addInitScript(() => {
    const w = window;
    w.__start = {};
    new PerformanceObserver((l) => l.getEntries().forEach((e) => (w.__start[e.name] = Math.round(e.startTime)))).observe({ type: 'paint', buffered: true });
    const mo = new MutationObserver(() => {
      if (!w.__start.screen && document.querySelector('.screen')) w.__start.screen = Math.round(performance.now());
      if (!w.__start.skeleton && document.querySelector('.skeleton-page')) w.__start.skeleton = Math.round(performance.now());
      if (!w.__start.board && document.querySelector('.screen[data-role="top"] .job-row')) {
        w.__start.board = Math.round(performance.now());
        mo.disconnect();
      }
    });
    document.addEventListener('readystatechange', () => (w.__start[document.readyState] = Math.round(performance.now())));
    mo.observe(document, { subtree: true, childList: true });
  });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
  await page.goto(base + '#/settings?tab=data');
  await page.getByRole('button', { name: 'Загрузить демо-данные' }).click();
  await page.waitForTimeout(300);
  await page.waitForFunction(() => !document.querySelector('button[data-loading]'), null, { timeout: 120000 });
  await page.goto(base + '#/');
  await top('.job-row').first().waitFor({ timeout: 60000 });
  await page.waitForTimeout(1500);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOW });
  const sums = {};
  const walls = [];
  for (let r = 0; r < RUNS; r++) {
    await browser.startTracing(page, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'v8', 'disabled-by-default-v8.compile'] });
    const t0 = Date.now();
    await page.reload();
    await top('.job-row').first().waitFor({ timeout: 60000 });
    walls.push(Date.now() - t0);
    const marks = await page.evaluate(() => window.__start);
    for (const [k, v] of Object.entries(marks)) sums['at ' + k] = (sums['at ' + k] ?? 0) + v / RUNS;
    const events = JSON.parse((await browser.stopTracing()).toString()).traceEvents;
    await page.waitForTimeout(1200);
    const names = new Map();
    for (const e of events) if (e.ph === 'M' && e.name === 'thread_name') names.set(`${e.pid}:${e.tid}`, e.args.name);
    const mains = [...names.entries()].filter(([, n]) => n === 'CrRendererMain').map(([k]) => k);
    let best = { cpu: -1 };
    for (const k of mains) {
      const tasks = events.filter((e) => `${e.pid}:${e.tid}` === k && e.name === 'RunTask' && e.ph === 'X');
      const cpu = tasks.reduce((s, e) => s + (e.tdur || 0), 0);
      if (cpu > best.cpu) best = { cpu, k };
    }
    const mine = events.filter((e) => `${e.pid}:${e.tid}` === best.k && e.ph === 'X');
    // only the outermost event of each kind counts (no double counting of nested ones)
    for (const [kind, list] of Object.entries(KINDS)) {
      const evs = mine.filter((e) => list.includes(e.name)).sort((a, b) => a.ts - b.ts);
      let end = 0;
      let ms = 0;
      for (const e of evs) {
        if (e.ts >= end) {
          ms += (e.tdur ?? e.dur ?? 0) / 1000;
          end = e.ts + (e.dur ?? 0);
        }
      }
      sums[kind] = (sums[kind] ?? 0) + ms / RUNS;
    }
    sums['all main thread'] = (sums['all main thread'] ?? 0) + best.cpu / 1000 / RUNS;
  }
  await browser.close();
  server.close();
  return { wall: Math.round(walls.reduce((a, b) => a + b, 0) / walls.length), sums };
}

(async () => {
  const out = [];
  for (const d of DIRS) out.push({ d, ...(await run(d)) });
  for (const o of out) {
    console.log(`\n${o.d} (CPU ×${SLOW}, ${RUNS} starts): until the board ${o.wall} ms`);
    for (const [k, v] of Object.entries(o.sums)) console.log(`  ${k.padEnd(16)} ${v.toFixed(1).padStart(7)} ms`);
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
