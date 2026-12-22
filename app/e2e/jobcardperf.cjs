const { chromium } = require('playwright');
const { openJobTab } = require('./jobtab.cjs');
/*
 * The job card's 3D car on a slow phone (v1.38: «детализированной… но оптимизация должна быть, чтобы телефон не зависал»): demo
 * data, a job, CPU slowed ×4; the tap on «Job card» to the car drawn, the main thread's long tasks while the details come in
 * steps (the 4 s after the tap), and the frames while a finger turns the car for 1.5 s. WebGL here is the software renderer —
 * its frame times are worse than a phone's GPU; the long tasks (the JavaScript that builds the car) are what a phone feels.
 *   node e2e/jobcardperf.cjs [base] [cpu]   (a running dev server, or `npm run preview`)
 */
const BASE = process.argv[2] || 'http://localhost:5173/';
const SLOW = Number(process.argv[3] || 4);

async function launch() {
  for (const channel of [process.env.E2E_BROWSER, 'chromium', 'chrome', 'msedge'].filter(Boolean)) {
    try {
      return await chromium.launch(channel === 'chromium' ? { args: ['--enable-unsafe-swiftshader'] } : { channel, args: ['--enable-unsafe-swiftshader'] });
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

(async () => {
  const browser = await launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true });
  await ctx.addInitScript(() => {
    localStorage.getItem('mygarage.feedback') ?? localStorage.setItem('mygarage.feedback', '0');
    window.__long = [];
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) window.__long.push({ at: e.startTime, ms: e.duration });
    }).observe({ type: 'longtask', buffered: true });
  });
  const page = await ctx.newPage();
  await page.goto(BASE + '#/settings?tab=data');
  await page.getByRole('button', { name: 'Загрузить демо-данные' }).click();
  await page.waitForTimeout(300);
  await page.waitForFunction(() => !document.querySelector('button[data-loading]'), null, { timeout: 120000 });
  const orderId = await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts').catch(() => ({ db: null }));
    if (!db) return null;
    const o = (await db.orders.toArray()).find((x) => !['closed', 'cancelled'].includes(x.stage));
    await db.vehicles.update(o.vehicleId, { color: 'Silver' });
    return o.id;
  });
  if (orderId) await page.goto(BASE + '#/orders/' + orderId);
  else {
    await page.goto(BASE + '#/');
    await page.locator('.screen[data-role="top"] .job-row').first().click();
  }
  // On a phone at «Нужна цена» / «В работе» the car's card is one row — opened first (v1.18.9).
  await openJobTab(page, 'car');
  // (a build before v1.108: the car's card folded into one row over the lines)
  if (await page.locator('.job-car-compact-open').count()) await page.locator('.job-car-compact-open').first().click();
  const chip = page.locator('button.vin-chip[aria-label="Job card"]').first();
  await chip.waitFor({ timeout: 30000 });
  const cdp = await ctx.newCDPSession(page);
  // The 3D part fetched and read first (as the app does after a visit), then measured: the first opening, and again (v1.38: the
  // car of the job card closed last is kept — the second opens with nothing to build).
  await page.evaluate(() => import('/src/ui/car3d/scene.ts').catch(() => undefined));
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOW });
  const rows = [];
  let long = [];
  for (const run of ['first', 'again']) {
    const t0 = await page.evaluate(() => ((window.__long = []), performance.now()));
    await chip.click();
    await page.waitForFunction(() => {
      const c = document.querySelector('.car3d:not([data-loading]) canvas.car3d-canvas');
      return c && c.width > 0;
    }, null, { timeout: 60000 });
    // The car on the screen: its first frame is drawn when its shaders are made — a pixel of the canvas is not empty.
    await page.waitForFunction(() => window.__drawn?.() ?? true, null, { timeout: 60000 });
    const drawn = await page.evaluate(() => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => res(performance.now())))));
    await page.waitForTimeout(4000);
    long = await page.evaluate((t0) => window.__long.filter((e) => e.at >= t0), t0);
    rows.push({ run, 'tap → car drawn ms': Math.round(drawn - t0), 'long tasks (4 s)': long.length, 'longest ms': Math.round(Math.max(0, ...long.map((e) => e.ms))), 'over 200 ms': long.filter((e) => e.ms > 200).length });
    console.log(run, 'long tasks:', long.map((e) => `${Math.round(e.at - t0)}:${Math.round(e.ms)}`).join(' '));
    if (run === 'first') {
      await page.getByRole('dialog', { name: 'Job card' }).getByRole('button', { name: 'Готово' }).click();
      await page.waitForTimeout(1000);
    }
  }
  // A finger turning the car for 1.5 s: the frames between.
  const b = await page.locator('canvas.car3d-canvas').boundingBox();
  await page.evaluate(() => {
    window.__frames = [];
    let last = performance.now();
    const tick = (now) => {
      window.__frames.push(now - last);
      last = now;
      if (window.__frames.length < 400) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.mouse.move(b.x + b.width * 0.3, b.y + b.height * 0.5);
  await page.mouse.down();
  for (let i = 0; i < 45; i++) {
    await page.mouse.move(b.x + b.width * (0.3 + i * 0.01), b.y + b.height * 0.5);
    await page.waitForTimeout(33);
  }
  await page.mouse.up();
  const frames = await page.evaluate(() => window.__frames.slice(2));
  const sorted = [...frames].sort((a, z) => a - z);
  const pct = (p) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  console.table(rows.map((r) => ({ cpu: `×${SLOW}`, ...r })));
  console.log(`turning the car: frame p50 ${pct(0.5)} ms, p95 ${pct(0.95)} ms`);
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
