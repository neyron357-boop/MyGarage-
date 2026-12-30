const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.18.2 — the stress audit of 30/11, block Г: paying at the counter (a phone 390×844 with touch and a PC 1440×900; every
 * name and number is made up):
 * - Г2: the payment sheet says whose job — the plate and the customer beside «Оплата · №…»;
 * - Г1: «Без оплаты» apart from the ways, grey (not the orange of «В долг»), and «Отменить» brings the job back owing;
 * - Г3: a job typed in after the fact — the payment's day is today, the invoice's day a chip;
 * - Г5: on credit with a part now — the part's way is cash, the button says «Сейчас … наличными · в долг …»;
 * - Г6 (PC): a refund of a card payment — «Возврат на карту»;
 * - Г7: paid in full — «Выдать» is not tappable at once.
 * Screenshots — test-results/v1182/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5181/ node e2e/v1182.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1182');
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

async function seed(page) {
  await page.goto(BASE + '#/');
  await page.waitForTimeout(800);
  await page.evaluate(async () => (await import('/src/services/demo.ts')).loadDemoData());
  return page.evaluate(async () => {
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { approveAll } = await import('/src/services/flow.ts');
    const { addPayment, quickInvoice } = await import('/src/services/money.ts');
    const { shiftDay, dubaiDate } = await import('/src/domain/dates.ts');
    const car = (code, number, make, model, name, phone, day) =>
      checkIn({ plate: { emirate: 'DXB', code, number }, make, model, name, phone, docLanguage: 'en', complaint: 'Check', arrivedNow: true, day });
    const job = async (o, aed, invDay) => {
      await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'FULL SERVICE', unitPriceFils: aed * 100 });
      await approveAll(o.id);
      await quickInvoice(o.id, invDay ? { day: invDay } : {});
      return { id: o.id, n: o.number };
    };
    const unpaid = await job(await car('M', '71101', 'Mazda', 'CX-5', 'Omar Test', '050 111 7110'), 400);
    const back = shiftDay(dubaiDate(), -20);
    const late = await job(await car('N', '71202', 'Kia', 'Rio', 'Layla Test', '050 222 7120', back), 300, back);
    const credit = await job(await car('P', '71303', 'Toyota', 'Yaris', 'Sami Test', '050 333 7130'), 500);
    const full = await job(await car('R', '71404', 'Nissan', 'Sunny', 'Huda Test', '050 444 7140'), 200);
    const refund = await job(await car('S', '71505', 'Honda', 'City', 'Nour Test', '050 555 7150'), 250);
    await addPayment(refund.id, { kind: 'payment', method: 'card', amountFils: 26250 });
    return { unpaid, late, credit, full, refund, back };
  });
}

const stageOf = (page, id) => page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.orders.get(id)).stage, id);

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    for (const view of ['phone', 'pc']) {
      const phone = view === 'phone';
      const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true } : { viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
      await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${view} page: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`${view} console: ${m.text()}`));
      const shot = (name) => page.screenshot({ path: `${OUT}/${view}-${name}.png` });
      const top = (sel) => page.locator(phone ? `.screen[data-role="top"] ${sel}` : sel);
      const sheet = () => page.locator('.mantine-Modal-content').last();
      const tap = (loc) => (phone ? loc.tap() : loc.click());
      const s = await seed(page);
      const openJob = async (id) => {
        await page.goto(BASE + `#/orders/${id}`);
        await page.reload();
        await top('.list-row').first().waitFor({ timeout: 30000 });
        await page.waitForTimeout(500);
      };
      const openPay = async () => {
        await tap(page.locator('button').filter({ hasText: /^\s*Оплата · / }).last());
        await sheet().waitFor();
        await page.waitForTimeout(600);
      };

      // Г2 + Г1
      await openJob(s.unpaid.id);
      await openPay();
      const title = await sheet().locator('[data-pay-title]').innerText();
      check(/71101/.test(title) && /Omar Test/.test(title), `${view} Г2: the title says the plate and the customer (${title.replace(/\s+/g, ' ')})`);
      check((await sheet().locator('.pay-unpaid').count()) === 1, `${view} Г1: «Без оплаты» on a row of its own`);
      await tap(sheet().locator('.pay-unpaid .tap, .pay-unpaid button').first());
      await page.waitForTimeout(300);
      const btn = sheet().locator('[data-pay-save]');
      const bg = await btn.evaluate((e) => getComputedStyle(e).backgroundColor);
      check(!/rgb\(2[34]\d, 1[0-4]\d, \d+\)/.test(bg), `${view} Г1: «Закрыть · денег не будет» not orange (${bg})`);
      await shot('01-unpaid');
      await tap(btn);
      await page.waitForTimeout(1000);
      check((await stageOf(page, s.unpaid.id)) === 'closed', `${view} Г1: closed with no money`);
      const toast = page.locator('.mantine-Notification-root', { hasText: 'Заказ закрыт без оплаты' });
      check((await toast.count()) > 0, `${view} Г1: «Заказ закрыт без оплаты · Отменить»`);
      await shot('02-unpaid-undo-toast');
      await toast.getByRole('button', { name: 'Отменить' }).click();
      await page.waitForTimeout(1200);
      check((await stageOf(page, s.unpaid.id)) === 'ready', `${view} Г1: «Отменить» — the job is back, owing`);

      // Г3
      await openJob(s.late.id);
      await openPay();
      const chip = sheet().locator('[data-pay-invoice-day]');
      check((await chip.count()) === 1 && (await chip.getAttribute('data-active')) === 'false', `${view} Г3: today by default, the invoice's day a chip (${(await chip.count()) ? await chip.innerText() : '—'})`);
      await shot('03-late-day');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);

      // Г5
      await openJob(s.credit.id);
      await openPay();
      await tap(sheet().locator('.pay-others .tap, .pay-others button').first());
      await page.waitForTimeout(300);
      await sheet().locator('input').filter({ hasNot: page.locator('[readonly]') }).nth(1).fill('200');
      await page.waitForTimeout(300);
      const credit = (await sheet().locator('[data-pay-save]').innerText()).replace(/\s+/g, ' ');
      check(/Сейчас 200.00 AED наличными · в долг 325.00 AED/.test(credit), `${view} Г5: «${credit}»`);
      check((await sheet().locator('.chip[data-active="true"]', { hasText: 'Наличные' }).count()) === 1, `${view} Г5: the part now — cash`);
      await shot('04-credit-now');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);

      // Г7
      await openJob(s.full.id);
      await openPay();
      // (v1.138: the car does not go with the payment — the step after it)
      await tap(sheet().locator('[data-pay-leave]'));
      await tap(sheet().locator('[data-pay-save]'));
      await page.waitForTimeout(250);
      const hand = page.locator('[data-hand-over]').last();
      await hand.waitFor({ timeout: 5000 });
      check(await hand.isDisabled(), `${view} Г7: «Выдать» not tappable at once`);
      await page.waitForTimeout(1500);
      check(!(await hand.isDisabled()), `${view} Г7: «Выдать» tappable a moment later`);
      await shot('05-hand-over');

      // Г6 (PC: the tile beside the job)
      if (!phone) {
        await openJob(s.refund.id);
        await page.locator('.action-tile', { hasText: 'Возврат' }).first().click();
        await sheet().waitFor();
        await page.waitForTimeout(500);
        await sheet().locator('input').first().fill('100');
        await page.waitForTimeout(200);
        const r = (await sheet().locator('[data-pay-save]').innerText()).replace(/\s+/g, ' ');
        check(/Возврат на карту · 100.00 AED/.test(r), `${view} Г6: «${r}»`);
        await shot('06-refund');
      }
      await ctx.close();
    }
  } catch (e) {
    errors.push(String(e && e.stack ? e.stack : e));
  }
  await browser.close();
  if (errors.length) {
    console.log('ERRORS:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('v1.18.2 e2e: all ok');
})();
