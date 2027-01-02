const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * v1.172 — «Кто привёл» and «Маркетологи»: a new customer marked at the check-in, the old ones ticked in a list, the profit by marketer
 * (the same as «Инвойсы»), a customer's jobs, a change «only new jobs», «Отменить», settings.
 *   node e2e/v1172.cjs [base]        ONLY=390|320|desk — one of them
 * Shots — test-results/v1172/. Invented data only.
 */
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'v1172');
fs.mkdirSync(OUT, { recursive: true });
const SCREENS = [
  { name: '390', w: 390, h: 844, lang: 'ru', scheme: 'light' },
  { name: '320', w: 320, h: 640, lang: 'en', scheme: 'dark' },
  { name: 'desk', w: 1440, h: 900, lang: 'ru', scheme: 'light', desk: true },
].filter((s) => !process.env.ONLY || process.env.ONLY === s.name);
const failed = [];

const seed = (page) =>
  page.evaluate(async () => {
    await (await import('/src/services/seed.ts')).ensureSeed();
    const { db } = await import('/src/db/db.ts');
    const { runAt } = await import('/src/domain/dates.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { approveAll } = await import('/src/services/flow.ts');
    const { quickInvoice, addPayment } = await import('/src/services/money.ts');
    const { addMarketer } = await import('/src/services/marketers.ts');
    const a = await addMarketer('Test Marketer');
    const b = await addMarketer('Second Marketer With A Long Name');
    const job = (daysAgo, number, name, phone, price, cost, pay, more = {}) =>
      runAt(new Date(Date.now() - daysAgo * 86_400_000).toISOString(), async () => {
        const o = await checkIn({ plate: { emirate: 'DXB', code: 'T', number }, make: 'Toyota', model: 'Camry', name, phone, docLanguage: 'en', complaint: '', arrivedNow: true, ...more });
        await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Test part', unitPriceFils: price * 100, costPriceFils: cost * 100, vatRateBp: 0 });
        await approveAll(o.id);
        await quickInvoice(o.id);
        if (pay) await addPayment(o.id, { method: 'cash', amountFils: pay * 100, kind: 'payment' });
        return o;
      });
    const o1 = await job(0, '11101', 'Test Old One', '050 765 1101', 913, 213, 913);
    const o2 = await job(0, '11102', 'Test Old Two', '050 765 1102', 517, 117, 217);
    const o3 = await job(0, '11103', 'Test Instagram', '050 765 1103', 641, 241, 641, { marketerId: a.id, source: 'instagram' });
    const o4 = await job(0, '11104', '', '', 331, 131, 331);
    return { a: a.id, b: b.id, o1: o1.id, c1: o1.customerId, c2: o2.customerId, c3: o3.customerId, c4: o4.customerId };
  });

(async () => {
  let browser;
  for (const how of [{}, { channel: 'chrome' }, { channel: 'msedge' }]) {
    try {
      browser = await chromium.launch(how);
      break;
    } catch {
      // next
    }
  }
  for (const S of SCREENS) {
    const ok = (name, yes, more = '') => (console.log(`${yes ? 'ok  ' : 'FAIL'} ${S.name}: ${name}${more ? ` — ${more}` : ''}`), yes || failed.push(`${S.name}: ${name}`));
    const ctx = await browser.newContext({ viewport: { width: S.w, height: S.h }, deviceScaleFactor: 2, colorScheme: S.scheme, isMobile: !S.desk, hasTouch: !S.desk });
    await ctx.route((u) => u.origin !== new URL(BASE).origin && u.protocol.startsWith('http'), (r) => r.abort());
    await ctx.addInitScript(([s, l]) => {
      localStorage.setItem('mygarage.feedback', '0');
      localStorage.setItem('mygarage.scheme', s);
      localStorage.setItem('mygarage.lang', l);
    }, [S.scheme, S.lang]);
    const page = await ctx.newPage();
    page.setDefaultTimeout(12_000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && !/ERR_FAILED|Failed to load/.test(m.text()) && errors.push(m.text()));
    const go = async (h) => {
      await page.evaluate((x) => (location.hash = x), h);
      await page.waitForTimeout(900);
    };
    const shot = (n) => page.screenshot({ path: path.join(OUT, `${S.name}-${n}.png`) });
    const last = (sel) => page.locator(sel).last();
    const fits = async (what) => {
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      ok(`${what}: nothing past the edge`, wide <= 0, String(wide));
    };
    const fils = (id) => page.locator(`[data-mk-row="${id}"]`).last().getAttribute('data-fils').then(Number);
    const whose = (id) => page.evaluate(async (x) => (await import('/src/domain/marketers.ts')).marketerNow(await (await import('/src/db/db.ts')).db.customers.get(x)), id);
    try {
      await page.goto(BASE, { timeout: 90_000 });
      await page.waitForTimeout(1200);
      const ids = await seed(page);
      // the way in: the Money Tracker
      await go('#/money/tracker');
      if (S.desk) await page.locator('[data-fin-marketers]').click();
      else await page.locator('[data-fin-rest-row="marketers"]').last().click();
      await last('[data-marketers] [data-mk-row]').waitFor();
      await page.waitForTimeout(600);
      ok('the marked one is the marketer’s, the rest the garage’s', (await fils(ids.a)) === 40_000 && (await fils('garage')) === 70_000 + 10_000 + 20_000, `${await fils(ids.a)} / ${await fils('garage')}`);
      const invoices = await page.evaluate(async () => {
        const { loadReportRecords, reportFor } = await import('/src/services/report.ts');
        return reportFor(await loadReportRecords(), '2000-01-01', '2999-12-31').invoicesProfit;
      });
      await shot('list');
      await fits('the list');
      // the old customers, ticked at once
      await last(`[data-mk-row="${ids.a}"]`).click();
      await last('[data-mk-pick]').click();
      await last(`[data-mk-tick="${ids.c1}"]`).waitFor();
      await page.waitForTimeout(500);
      await last(`[data-mk-tick="${ids.c1}"]`).click();
      await last(`[data-mk-tick="${ids.c2}"]`).click();
      await shot('pick');
      ok('the one marked is not offered', (await page.locator(`[data-mk-tick="${ids.c3}"]`).count()) === 0);
      await last('[data-mk-save]').click();
      await page.waitForFunction((n) => [...document.querySelectorAll('[data-mk-total]')].some((e) => e.dataset.mkTotal === n), '120000');
      await page.waitForTimeout(700);
      ok('both with their jobs', (await whose(ids.c1)) === ids.a && (await whose(ids.c2)) === ids.a);
      ok('what is not paid stands apart', (await last('.mk-total [data-mk-due]').getAttribute('data-mk-due')) === '30000');
      await last(`[data-mk-customer="${ids.c1}"]`).click();
      await last(`[data-mk-job="${ids.o1}"]`).waitFor();
      await page.waitForTimeout(450);
      await shot('one');
      await fits('a marketer');
      await last('[data-mk-source="instagram"]').click();
      await page.waitForTimeout(300);
      ok('by the source', (await last('[data-mk-total]').getAttribute('data-mk-total')) === '40000');
      // taken back
      await page.locator('.undo-btn').first().click().catch(() => undefined);
      await page.waitForTimeout(900);
      const back = await whose(ids.c1);
      ok('«Отменить» takes both back', back === undefined, String(back));
      // (the customer's own sheet)
      await go(S.desk ? `#/customers/${ids.c3}` : `#/customers/${ids.c3}/about`);
      await last('[data-customer-marketer]').click();
      await last(`[data-marketer-pick="${ids.b}"]`).waitFor();
      await page.waitForTimeout(450);
      await shot('sheet');
      await last(`[data-marketer-pick="${ids.b}"]`).click();
      await last('[data-marketer-from="new"]').waitFor();
      await page.waitForTimeout(300);
      await shot('ask');
      await last('[data-marketer-from="new"]').click();
      await page.waitForTimeout(700);
      ok('changed from now on', (await whose(ids.c3)) === ids.b);
      await go('#/money/marketers?p=all');
      await page.waitForTimeout(900);
      ok('the job before stays with the one of then', (await fils(ids.a)) === 40_000 && (await fils(ids.b)) === 0);
      ok('the rows are «Инвойсы» to the fils', (await fils(ids.a)) + (await fils(ids.b)) + (await fils('garage')) === invoices, String(invoices));
      // one added right in the sheet is named in the word after it, not «Гараж»
      await go(S.desk ? `#/customers/${ids.c1}` : `#/customers/${ids.c1}/about`);
      await last('[data-customer-marketer]').click();
      await last('[data-marketer-sheet] [data-marketer-add]').click();
      await last('[data-marketer-edit] input').fill('Test Third');
      await page.waitForTimeout(400);
      await last('[data-marketer-save]').click();
      for (let i = 0; i < 40 && !(await whose(ids.c1)); i++) await page.waitForTimeout(100);
      await page.waitForTimeout(900);
      const said = await page.locator('body').innerText();
      ok('a new one is named', /(Кто привёл|Brought by): Test Third/.test(said), said.match(/(Кто привёл|Brought by): .*/g)?.join(' | '));
      await shot('added');
      await page.locator('.undo-btn').last().click();
      await page.waitForTimeout(700);
      ok('and taken back', (await whose(ids.c1)) === undefined);
      // the job says whose it is
      await go(`#/orders/${ids.o1}?tab=car`);
      if (!S.desk) {
        const row = last('[data-car-row="marketer"]');
        if (!(await row.count())) await page.getByText(S.lang === 'ru' ? 'Машина' : 'Car', { exact: true }).last().click();
        await row.scrollIntoViewIfNeeded();
        await page.waitForTimeout(400);
        ok('the job says whose it is', /Гараж|Garage/.test(await row.innerText()));
        await shot('job');
      }
      // a new customer at the check-in
      await go('#/orders/new');
      const chip = last(`[data-brought-by="${ids.a}"]`);
      await chip.waitFor();
      await chip.scrollIntoViewIfNeeded();
      ok('nobody is picked by itself', (await chip.getAttribute('aria-pressed')) === 'false');
      await chip.click();
      await last('[data-brought] [data-source="tiktok"]').click();
      await page.waitForTimeout(400);
      await shot('new');
      await fits('the check-in');
      // settings
      await go('#/settings?tab=marketers');
      await page.waitForTimeout(400);
      await shot('settings');
      ok('the list in the settings', (await page.getByText('Test Marketer').count()) > 0);
      ok('no errors', !errors.length, errors.slice(0, 3).join(' | '));
    } catch (e) {
      ok('ran to the end', false, e.message.split('\n').slice(0, 4).join(' '));
      await shot('stuck');
      if (errors.length) console.log(errors.slice(0, 3));
    }
    await ctx.close();
  }
  await browser.close();
  console.log(failed.length ? `FAILED ${failed.length}` : 'all good');
  process.exit(failed.length ? 1 : 0);
})();
