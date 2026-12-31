const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.36 — the statement with its invoices, for any customer, right after the invoices (the owner: «у одного клиента было 2
 * отдельных заказа и инвойса, мне нужно было ему отправить один файл — на первой странице стейтмент, а на остальных инвойсы…
 * сейчас только для компании… независимо компания это или нет… не обязательно, чтобы было в долг»). Every name made up:
 * - a private customer (not a company), two jobs of one car invoiced at «Готово» — the cars still here, 2 000 paid to the owner;
 * - his card: «Инвойсы и выписка → Выписка с инвойсами» — both invoices picked, «К оплате» 845.50 (2 845.50 − 2 000); «+ Recovery» 200 —
 *   1 045.50; one taken off — the other's sum; «Без инвойсов» off — «PDF» opens the app's viewer with 1 page, on — 3;
 * - the job: «…» → «Выписка» — the same sheet, both invoices; «Отправить» — the message with the balance;
 * - a PC 1440×900: the sheet.
 * Shots — test-results/v136/.
 *
 * Usage: BASE_URL=http://localhost:5209/ node e2e/v136.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v136');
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

/** Two jobs of one private customer's car, each invoiced at «Готово»; 2 000 of the first paid to the owner. */
async function seed(page) {
  return page.evaluate(async () => {
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { approveAll } = await import('/src/services/flow.ts');
    const { addPayment, quickInvoice } = await import('/src/services/money.ts');
    const job = async (lines, customerId, vehicleId) => {
      const o = await checkIn({ vehicleId, plate: { emirate: 'AUH', code: '21', number: '73764' }, make: 'Ford', model: 'EcoSport', customerId, name: customerId ? '' : 'MR. Juan', phone: customerId ? '' : '056 626 0858', docLanguage: 'en', complaint: '', arrivedNow: true });
      for (const [title, aed, qty] of lines) await addItem(o.id, { kind: 'part', block: 'A', titleEn: title, qty, unitPriceFils: aed * 100 });
      await approveAll(o.id);
      await quickInvoice(o.id);
      return o;
    };
    const a = await job([
      ['HEAD GASKET', 200, 1],
      ['HEAD VALVE', 75, 12],
      ['VALVE SEAL', 30, 12],
      ['MACHINE SHOP', 450, 1],
    ]);
    const b = await job(
      [
        ['ENGINE TIMING BELT', 380, 1],
        ['MAIN PULLEY', 420, 1],
      ],
      a.customerId,
      a.vehicleId,
    );
    await addPayment(a.id, { kind: 'payment', method: 'outside', amountFils: 200_000 });
    return { a: a.id, b: b.id, customer: a.customerId };
  });
}

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`console: ${m.text()}`));
    const shot = (name, p = page) => p.screenshot({ path: `${OUT}/${name}.png` });
    const top = (sel, o, p = page) => p.locator(`.screen[data-role="top"] ${sel}`, o);
    const sheet = (p = page) => p.locator('.mantine-Modal-content').last();
    const sumText = async (p = page) => (await sheet(p).locator('[data-statement-sum]').innerText()).replace(/\s+/g, ' ');

    await page.goto(BASE + '#/');
    await page.waitForTimeout(1500);
    const ids = await seed(page);
    check(!!ids.customer, 'two jobs invoiced, the cars still here');

    // 1. His card (a private customer): the statement is there.
    await page.goto(BASE + `#/customers/${ids.customer}/about`);
    await top('.list-row', { hasText: 'Выписка с инвойсами' }).waitFor({ timeout: 20000 });
    await shot('01-customer-card');
    await top('.list-row', { hasText: 'Выписка с инвойсами' }).tap();
    await sheet().locator('[data-statement]').waitFor();
    await sheet().locator('[data-statement-line]').first().waitFor({ timeout: 10000 });
    await page.waitForTimeout(500);
    check((await sheet().locator('[data-statement-line]').count()) === 2, 'both invoices listed');
    check((await sheet().locator('[data-statement-line][aria-pressed="true"]').count()) === 2, 'both picked');
    check(/К оплате/.test(await sheet().locator('[data-statement-period="due"]').innerText()) && (await sheet().locator('[data-statement-period="due"]').getAttribute('aria-checked')) === 'true', '«К оплате» chosen');
    check(/2,845\.50/.test(await sumText()) && /845\.50AED$/.test(await sumText()), `2 845.50 − 2 000.00 = 845.50: «${await sumText()}»`);
    await shot('02-sheet');

    // 2. «+ Recovery» 200.
    await sheet().locator('[data-statement-add="recovery"]').tap();
    await sheet().locator('[data-statement-extra]').first().getByRole('textbox', { name: 'Сумма' }).fill('200');
    await page.waitForTimeout(900);
    check(/Recovery 200\.00/.test(await sumText()) && /1,045\.50AED$/.test(await sumText()), `with Recovery 1 045.50: «${await sumText()}»`);
    await shot('03-sheet-recovery');

    // 3. One invoice taken off.
    await sheet().locator(`[data-statement-line="${ids.a}"]`).tap();
    await page.waitForTimeout(900);
    check(/1,040\.00AED$/.test(await sumText()), `the other one + Recovery 1 040.00: «${await sumText()}»`);
    await sheet().locator(`[data-statement-line="${ids.a}"]`).tap();
    await page.waitForTimeout(250);

    // 4. PDF: the statement, then both invoices.
    const pages = async () => {
      const v = page.locator('[data-pdf-viewer]');
      await v.waitFor({ timeout: 30000 });
      await page.waitForFunction(() => document.querySelectorAll('[data-pdf-viewer] [data-page]').length > 0 || !!document.querySelector('[data-pdf-viewer] .pdfv-page'), null, { timeout: 30000 }).catch(() => undefined);
      await page.waitForTimeout(1200);
      const n = await page.evaluate(() => document.querySelectorAll('[data-pdf-viewer] [data-page], [data-pdf-viewer] .pdfv-page').length);
      return n;
    };
    await sheet().locator('[data-statement-pdf]').tap();
    const n3 = await pages();
    check(n3 === 3, `the PDF: ${n3} pages (the statement and two invoices)`);
    await shot('04-pdf');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);
    await sheet().getByText('Приложить инвойсы').click();
    await page.waitForTimeout(200);
    await sheet().locator('[data-statement-pdf]').tap();
    const n1 = await pages();
    check(n1 === 1, `without the invoices: ${n1} page`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);

    // 5. «Отправить»: the words with the balance.
    await sheet().locator('[data-statement-send]').tap();
    await page.waitForTimeout(800);
    const words = await sheet().locator('textarea').first().inputValue().catch(() => '');
    check(/statement of account/.test(words) && /1,045\.50/.test(words), `the message: «${words}»`);
    await shot('05-send');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);

    // 6. The job: «…» → «Выписка».
    await page.goto(BASE + `#/orders/${ids.b}`);
    await top('button[aria-label="Ещё"]').first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(800);
    await top('button[aria-label="Ещё"]').first().tap();
    await sheet().locator('.action-tile', { hasText: 'Выписка' }).first().waitFor();
    await shot('06-job-more');
    await sheet().locator('.action-tile', { hasText: 'Выписка' }).first().tap();
    await page.waitForTimeout(700);
    await sheet().locator('[data-statement-line]').first().waitFor({ timeout: 10000 });
    check((await sheet().locator('[data-statement-line]').count()) === 2, 'from the job — the same sheet, both invoices');
    await shot('07-job-sheet');

    // 7. A PC.
    const desk = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
    await desk.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const pc = await desk.newPage();
    pc.on('pageerror', (e) => errors.push(`pc: ${e.message}`));
    await pc.goto(BASE + '#/');
    await pc.waitForTimeout(1500);
    const pcIds = await seed(pc);
    await pc.goto(BASE + `#/customers/${pcIds.customer}`);
    await pc.locator('.list-row', { hasText: 'Выписка с инвойсами' }).first().waitFor({ timeout: 20000 });
    await pc.locator('.list-row', { hasText: 'Выписка с инвойсами' }).first().click();
    await sheet(pc).locator('[data-statement-line]').first().waitFor({ timeout: 10000 });
    await pc.waitForTimeout(500);
    await shot('08-pc-sheet', pc);
  } catch (e) {
    errors.push(`script: ${e.message}`);
    console.log(e);
  } finally {
    await browser.close();
  }
  console.log(errors.length ? `\n${errors.length} problem(s):\n${errors.join('\n')}` : '\nall ok');
  process.exit(errors.length ? 1 : 0);
})();
