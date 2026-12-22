const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright');
/*
 * What the browser lays out in a move (v1.13): each style recalculation and layout of the move's busiest task — how many
 * elements, how many objects dirty of how many — so a page that makes the browser redo the screens under it shows.
 *   node e2e/layoutcost.cjs dist [cpuSlowdown]
 */
const DIR = process.argv[2] || 'dist';
const SLOW = Number(process.argv[3] || 4);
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

(async () => {
  const { server, base } = await serve(DIR);
  const browser = await launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: false });
  await ctx.addInitScript(() => localStorage.getItem('mygarage.feedback') ?? localStorage.setItem('mygarage.feedback', '0'));
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
  await page.goto(base + '#/settings?tab=data');
  await page.getByRole('button', { name: 'Загрузить демо-данные' }).click();
  await page.waitForTimeout(300);
  await page.waitForFunction(() => !document.querySelector('button[data-loading]'), null, { timeout: 120000 });
  await page.goto(base + '#/');
  await top('.job-row').first().waitFor({ timeout: 60000 });
  await page.waitForTimeout(2500);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOW });
  const look = async (name, fn) => {
    await page.waitForTimeout(900);
    await browser.startTracing(page, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'blink'] });
    await fn();
    await page.waitForTimeout(800);
    const events = JSON.parse((await browser.stopTracing()).toString()).traceEvents;
    const names = new Map();
    for (const e of events) if (e.ph === 'M' && e.name === 'thread_name') names.set(`${e.pid}:${e.tid}`, e.args.name);
    const mains = [...names.entries()].filter(([, n]) => n === 'CrRendererMain').map(([k]) => k);
    let best = { cpu: -1 };
    for (const k of mains) {
      const tasks = events.filter((e) => `${e.pid}:${e.tid}` === k && e.name === 'RunTask' && e.ph === 'X');
      const cpu = tasks.reduce((s, e) => s + (e.tdur || 0), 0);
      if (cpu > best.cpu) best = { cpu, k, tasks };
    }
    const all = events.filter((e) => `${e.pid}:${e.tid}` === best.k);
    const big = [...best.tasks].sort((a, b) => (b.tdur || 0) - (a.tdur || 0)).slice(0, 3);
    console.log(`\n=== ${name}`);
    for (const t of big) {
      console.log(`task ${(t.tdur / 1000).toFixed(1)} ms`);
      const inside = all.filter((e) => e.ts >= t.ts && e.ts <= t.ts + t.dur && (e.name === 'UpdateLayoutTree' || e.name === 'Layout' || e.name === 'RecalculateStyles'));
      for (const e of inside) {
        if (e.ph === 'B' || e.ph === 'X') {
          const a = e.args?.beginData ?? e.args?.data ?? {};
          const end = all.find((x) => x.ph === 'E' && x.name === e.name && x.ts >= e.ts);
          const ms = e.ph === 'X' ? (e.tdur || e.dur) / 1000 : end ? (end.ts - e.ts) / 1000 : 0;
          const stack = (a.stackTrace ?? []).slice(0, 2).map((f) => `${f.functionName}@${path.basename(f.url)}:${f.lineNumber}`).join(' < ');
          console.log(`  ${e.name.padEnd(17)} ${ms.toFixed(1).padStart(6)} ms  ${a.elementCount !== undefined ? `elements ${a.elementCount}` : ''}${a.dirtyObjects !== undefined ? `dirty ${a.dirtyObjects}/${a.totalObjects}${a.partialLayout ? ' partial' : ''}` : ''}  ${stack}`);
        }
      }
    }
  };
  await look('board → job', async () => {
    await top('.job-row').filter({ hasText: 'Nissan Patrol' }).first().click();
    await top('.list-row').first().waitFor();
  });
  await look('job → board', async () => {
    await page.goBack();
    await top('.job-row').first().waitFor();
  });
  await look('board → another job', async () => {
    await top('.job-row').nth(Number(process.env.OTHER || 0)).click();
    await top('.list-row').first().waitFor();
  });
  await page.goBack();
  await top('.job-row').first().waitFor();
  // (since v1.108 a tap on the big button is the camera: the job typed by hand is among its actions, brought up before the measure)
  const byHand = (await page.locator('.tab-plus[data-plus="camera"]').count()) > 0;
  if (byHand) {
    await page.locator('.tab-plus').click({ button: 'right' });
    await page.locator('.quick-item[data-quick="order"]').waitFor();
  }
  await look('new job up', async () => {
    await page.locator(byHand ? '.quick-item[data-quick="order"]' : '.tab-plus').click();
    await top('input[aria-label="Номер"]').first().waitFor();
  });
  const counts = await page.evaluate(() => [...document.querySelectorAll('.stack-root > .screen, .screen')].map((s) => `${s.getAttribute('data-role')}:${s.querySelectorAll('*').length}`));
  console.log('\nscreens (role: elements):', counts.join('  '), ' document:', await page.evaluate(() => document.querySelectorAll('*').length));
  await browser.close();
  server.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
