const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.17.1, as the owner sees it: «По месяцам» of a customer (/money/months) — each job of the month open can be opened in a
 * tab of its own on a PC (a right click — «Открыть в новой вкладке»; the wheel — a tab behind; a click — this tab, as before);
 * on a phone a tap opens the job as before. Demo data. Screenshots — test-results/v1171/.
 *
 * Usage: start the dev server afresh (npm run dev -- --port 5173), then: node e2e/v1171.cjs (BASE_URL to aim elsewhere).
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1171');
fs.mkdirSync(OUT, { recursive: true });

async function launch() {
  for (const channel of [process.env.E2E_BROWSER, undefined, 'chrome', 'msedge'].filter((x, i) => x || i === 1)) {
    try {
      return await chromium.launch(channel ? { channel } : {});
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

/** A customer with a month whose works include a job (demo data loaded first). */
const seed = (page) =>
  page.evaluate(async () => {
    await (await import('/src/services/demo.ts')).loadDemoData();
    const { db } = await import('/src/db/db.ts');
    const { loadWorkMonths } = await import('/src/services/workMonths.ts');
    // The month with the most jobs (two at least, if there is one: the wheel opens the second).
    let best = null;
    for (const c of await db.customers.toArray()) {
      const v = await loadWorkMonths(c.id);
      for (const m of v?.months ?? []) {
        const jobs = m.works.filter((w) => w.orderId).map((w) => w.orderId);
        if (jobs.length && (!best || jobs.length > best.jobs.length)) best = { who: c.id, month: m.month, jobs };
      }
    }
    return best;
  });

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    if (!ok) throw new Error('v1.17.1 e2e: ' + what);
    console.log('ok', what);
  };
  const watch = (page) => {
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text()) && errors.push(m.text().slice(0, 200)));
  };

  /* ---------- The PC ---------- */
  const deskCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'ru-RU' });
  await deskCtx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
  const p = await deskCtx.newPage();
  watch(p);
  await p.goto(BASE + '#/');
  await p.waitForTimeout(1200);
  const s = await seed(p);
  check(!!s, 'demo data: a customer with a month of jobs');
  await p.goto(BASE + `#/money/months?who=${s.who}&month=${s.month}`);
  const rows = p.locator('.desk-tab[data-tab="main"] .month-panel .list-row[data-route^="/orders/"]');
  await rows.first().waitFor({ timeout: 20000 });
  await p.waitForTimeout(600);
  check((await rows.count()) === s.jobs.length, `PC: every job of the month carries its address (${await rows.count()} of ${s.jobs.length})`);
  const first = await rows.first().getAttribute('data-route');
  await p.screenshot({ path: `${OUT}/pc-00-months.png` });
  await rows.first().click({ button: 'right' });
  const item = p.getByRole('menuitem', { name: 'Открыть в новой вкладке' });
  await item.waitFor();
  await p.screenshot({ path: `${OUT}/pc-01-menu.png` });
  await item.click();
  await p.locator('.desk-tabs').waitFor();
  await p.waitForTimeout(800);
  const front = () => p.locator('.desk-tab:not([style*="none"])');
  // v1.43 (the owner's note #38): the new tab comes behind — «По месяцам» stays in front.
  check((await p.locator('.desk-tab-chip').count()) === 2 && (await front().getAttribute('data-tab')) === 'main', 'PC: a job’s right click — «Открыть в новой вкладке»: a new tab behind (v1.43)');
  await p.locator('.desk-tab-chip').last().click();
  // (A list row ties a number to its word with a no-break space — «RX 350»; the job's title has a plain one.)
  const car = (await rows.first().locator('.title').innerText()).replace(/\s+/g, ' ').trim();
  // (A tab opened behind draws its job when it can: wait for it rather than a fixed moment.)
  const shown = await p
    .waitForFunction((c) => [...document.querySelectorAll('.desk-tab')].some((el) => el.style.display !== 'none' && (el.querySelector('.desk-title')?.textContent ?? '').replace(/\s+/g, ' ').includes(c)), car, { timeout: 8000 })
    .then(() => true, () => false);
  check(shown, `PC: … the job open in it (${car})`);
  check((await p.evaluate(() => location.hash)).startsWith('#/money/months'), 'PC: … «По месяцам» stays in the window’s own tab');
  await p.screenshot({ path: `${OUT}/pc-02-job-tab.png` });
  await p.locator('[data-tab-chip="main"]').click();
  await p.waitForTimeout(500);
  if (s.jobs.length > 1) {
    await rows.nth(1).click({ button: 'middle' });
    await p.waitForTimeout(800);
    check((await p.locator('.desk-tab-chip').count()) === 3 && (await front().getAttribute('data-tab')) === 'main', 'PC: the wheel on a job — a tab behind, the months stay in front');
  }
  await rows.first().click();
  await p.waitForFunction((to) => location.hash === '#' + to, first, { timeout: 10000 });
  check(true, 'PC: a plain click — the job in this tab, as before');
  await p.screenshot({ path: `${OUT}/pc-03-tabs.png` });
  await deskCtx.close();

  /* ---------- The phone: a tap opens the job as before ---------- */
  const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ru-RU' });
  await phoneCtx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
  const page = await phoneCtx.newPage();
  watch(page);
  await page.goto(BASE + '#/');
  await page.waitForTimeout(1200);
  const ps = await seed(page);
  await page.goto(BASE + `#/money/months?who=${ps.who}&month=${ps.month}`);
  const prow = page.locator('.screen[data-role="top"] .month-panel .list-row[data-route^="/orders/"]').first();
  await prow.waitFor({ timeout: 20000 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/phone-01-month.png` });
  const to = await prow.getAttribute('data-route');
  await prow.tap();
  await page.waitForFunction((to) => location.hash === '#' + to, to, { timeout: 10000 });
  check(true, 'phone: a tap on a job — the job, as before');
  await phoneCtx.close();

  await browser.close();
  if (errors.length) throw new Error('console errors: ' + errors.slice(0, 5).join(' | '));
  console.log('v1.17.1 e2e: all good');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
