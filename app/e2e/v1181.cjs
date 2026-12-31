const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.18.1 — the five critical findings of the stress audit of 30/11 (a phone 390×844 and a PC 1440×900; every name and number
 * is made up):
 * - Д1: «Приход» for a car whose job waits for its money — the sheet says «Оплата заказа №… · к оплате …» and its button
 *   «Оплата №…»: the job's payment (the job paid, no income beside it); a car gone on credit — «Оплата долга» with its customer;
 * - Д2: «Оплата долга» with nobody picked — not written, «Выберите, кто платит долг»;
 * - В1: «Ждём» with a line added after the quote went (no price) — «Не отправлены клиенту · 1»; «Согласен» agrees only the
 *   line the customer saw, the new one stays a draft;
 * - В2: two quote options — «Варианты клиенту · 2», no «Согласен лично», each option's sum instead of one total; the button
 *   opens the options.
 * (Е1 — the supplier's order to the number it answered from — is a service test: services/audit.test.ts.)
 * Screenshots — test-results/v1181/.
 *
 * Usage: start the dev server afresh (npm run dev -- --port 5173), then: node e2e/v1181.cjs (BASE_URL to aim elsewhere).
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1181');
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

/** Four jobs of made-up customers: invoiced and here, gone on credit, waiting with a line added since, two options. */
async function seed(page) {
  await page.goto(BASE + '#/');
  await page.waitForTimeout(800);
  await page.evaluate(async () => (await import('/src/services/demo.ts')).loadDemoData());
  return page.evaluate(async () => {
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem, sendVersion } = await import('/src/services/estimate.ts');
    const { approveAll, leaveOnDebt, syncStage } = await import('/src/services/flow.ts');
    const { quickInvoice } = await import('/src/services/money.ts');
    const { addQuoteOption, toggleOptionLine } = await import('/src/services/quoteOptions.ts');
    const car = (code, number, make, model, name, phone) =>
      checkIn({ plate: { emirate: 'DXB', code, number }, make, model, name, phone, docLanguage: 'en', complaint: 'Check', arrivedNow: true });
    // Д1: invoiced, the car still here
    const here = await car('M', '61101', 'Mazda', 'CX-5', 'Omar Test', '050 111 6110');
    await addItem(here.id, { kind: 'labor', block: 'A', titleEn: 'FULL SERVICE', unitPriceFils: 40000 });
    await approveAll(here.id);
    await quickInvoice(here.id);
    // Д1: gone on credit
    const gone = await car('N', '61202', 'Kia', 'Rio', 'Layla Test', '050 222 6120');
    await addItem(gone.id, { kind: 'labor', block: 'A', titleEn: 'AC SERVICE', unitPriceFils: 20000 });
    await approveAll(gone.id);
    await quickInvoice(gone.id);
    await leaveOnDebt(gone.id, { amountFils: 21000, dueDate: '2026-12-31', signature: new Blob(['sig'], { type: 'image/png' }) });
    // В1: the quote went; a line added since, no price yet
    const wait = await car('P', '61303', 'Toyota', 'Yaris', 'Sami Test', '050 333 6130');
    const pads = await addItem(wait.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', unitPriceFils: 30000 });
    await sendVersion(wait.id, { via: 'whatsapp' });
    await syncStage(wait.id);
    const discs = await addItem(wait.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE DISCS', unitPriceFils: 0 });
    // В2: the original and the copy — two options
    const opt = await car('R', '61404', 'Nissan', 'Sunny', 'Huda Test', '050 444 6140');
    const orig = await addItem(opt.id, { kind: 'part', block: 'A', titleEn: 'FRONT BUMPER ORIGINAL', unitPriceFils: 90000 });
    const copy = await addItem(opt.id, { kind: 'part', block: 'A', titleEn: 'FRONT BUMPER COPY', unitPriceFils: 50000 });
    const o1 = await addQuoteOption(opt.id);
    const o2 = await addQuoteOption(opt.id);
    await toggleOptionLine(opt.id, o1.id, copy.id);
    await toggleOptionLine(opt.id, o2.id, orig.id);
    return { here: { id: here.id, n: here.number }, gone: { id: gone.id, n: gone.number, customerId: gone.customerId }, wait: { id: wait.id, pads: pads.id, discs: discs.id }, opt: { id: opt.id } };
  });
}

const dueOf = (page, id) =>
  page.evaluate(async (id) => {
    const { loadOrderBundle, bundleAmountDue } = await import('/src/services/orders.ts');
    return bundleAmountDue(await loadOrderBundle(id));
  }, id);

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
      const s = await seed(page);

      // Д1 — «Приход» for a car whose job waits for its money
      const openIncome = async () => {
        await page.goto(BASE + '#/money');
        await page.reload();
        await top('button').filter({ hasText: /^\s*Приход\s*$/ }).first().click();
        await sheet().waitFor();
        await page.waitForTimeout(400);
      };
      // v1.111: the field opens the finder — the car by its plate, with its photo
      const pickCar = async (number) => {
        await sheet().locator('[data-link-find]').click();
        await page.locator('[data-car-finder] input').fill(number);
        await page.locator('[data-car-finder] [data-link-car]').filter({ hasText: number }).filter({ hasText: /Mazda|Kia/ }).first().click();
        await page.locator('[data-car-finder]').waitFor({ state: 'detached' });
        await page.waitForTimeout(900);
      };
      await openIncome();
      const strip = await sheet().locator('[data-link-strip] [data-link-car]').allInnerTexts();
      check(strip.some((t) => t.includes('61101')) && !strip.some((t) => t.includes('61202')), `${view} №126: the cars in the garage now stand under the field, one gone does not (${strip.map((t) => t.replace(/\s+/g, ' ')).join(' | ')})`);
      await pickCar('61101');
      check((await sheet().locator('[data-link-picked]').innerText()).includes('Mazda') && (await sheet().locator('[data-link-job][data-active="true"]').innerText()).includes(`№${s.here.n}`), `${view} №126: the car picked is a card, its only open job №${s.here.n} linked`);
      const row = sheet().locator('[data-entry-pays-job]');
      check((await row.count()) === 1 && (await row.innerText()).includes(`№${s.here.n}`), `${view} Д1: «Оплата заказа №${s.here.n} · к оплате …» under the car`);
      const save = sheet().locator('[data-entry-save]');
      check(new RegExp(`Оплата №${s.here.n} · 420`).test(await save.innerText()), `${view} Д1: the button «Оплата №${s.here.n} · 420.00 AED» (${(await save.innerText()).replace(/\s+/g, ' ')})`);
      await shot('01-income-pays-job');
      await save.click();
      await page.waitForTimeout(1200);
      check((await dueOf(page, s.here.id)) === 0, `${view} Д1: the job paid — nothing due`);
      const incomes = await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.incomes.toArray()).filter((i) => i.orderId === id).length, s.here.id);
      check(incomes === 0, `${view} Д1: no income beside the job`);
      check((await page.locator('.mantine-Notification-root', { hasText: `Оплата №${s.here.n} записана` }).count()) > 0, `${view} Д1: «Оплата №… записана · Отменить»`);

      // Д1 — the car gone on credit: «Оплата долга» with its customer
      await openIncome();
      await pickCar('61202');
      check((await sheet().locator('.chip[data-active="true"]', { hasText: 'Оплата долга' }).count()) === 1, `${view} Д1: a car gone on credit — «Оплата долга» picked by itself`);
      check((await sheet().innerText()).includes('Layla Test'), `${view} Д1: its customer picked`);
      await shot('02-income-debt');
      await sheet().locator('[data-entry-save]').click();
      await page.waitForTimeout(1200);
      check((await dueOf(page, s.gone.id)) === 0, `${view} Д1: the debt paid`);

      // Д2 — «Оплата долга» with nobody picked
      await openIncome();
      await sheet().locator('input:not([type="radio"])').first().fill('150');
      await sheet().locator('.chip', { hasText: 'Оплата долга' }).click();
      await page.waitForTimeout(300);
      const before = await page.evaluate(async () => (await (await import('/src/db/db.ts')).db.incomes.count()));
      await sheet().locator('[data-entry-save]').click();
      await page.waitForTimeout(700);
      check((await sheet().locator('[data-entry-missing]').innerText()).includes('кто платит долг'), `${view} Д2: «Выберите, кто платит долг»`);
      check((await page.evaluate(async () => (await (await import('/src/db/db.ts')).db.incomes.count()))) === before, `${view} Д2: nothing written`);
      await shot('03-debt-nobody');

      // В1 — «Ждём» with a line added since the quote went
      await page.goto(BASE + `#/orders/${s.wait.id}`);
      await page.reload();
      await top('.list-row').first().waitFor({ timeout: 30000 });
      const fresh = top('.part-head[data-part="new"]');
      await fresh.scrollIntoViewIfNeeded();
      check((await fresh.count()) === 1 && /Новое/.test(await fresh.innerText()) && /1.строка/.test(await fresh.innerText()), `${view} В1: «Новое · 1 строка» on «Ждём» (v1.152)`);
      await shot('04-wait-new-line');
      await page.locator('[data-agree-waiting]').click();
      await page.waitForTimeout(1200);
      const states = await page.evaluate(async (w) => {
        const { db } = await import('/src/db/db.ts');
        return [(await db.items.get(w.pads)).approvalState, (await db.items.get(w.discs)).approvalState];
      }, s.wait);
      check(JSON.stringify(states) === '["approved","draft"]', `${view} В1: «Согласен» — the pads agreed, the discs (never sent, no price) still a draft (${states})`);
      check((await page.locator('.mantine-Notification-root', { hasText: 'Согласовано · строк: 1' }).count()) > 0, `${view} В1: «Согласовано · строк: 1»`);
      await shot('05-wait-agreed');

      // В2 — two options
      await page.goto(BASE + `#/orders/${s.opt.id}`);
      await page.reload();
      await top('.list-row').first().waitFor({ timeout: 30000 });
      const go = page.locator('[data-to-client]');
      check(/Варианты клиенту · 2/.test(await go.innerText()), `${view} В2: «Варианты клиенту · 2», not one summed quote`);
      check((await page.locator('[data-agreed-in-person]').count()) === 0, `${view} В2: no «Согласен лично» while the customer chooses`);
      const totals = top('[data-option-totals]');
      await totals.scrollIntoViewIfNeeded();
      const tt = await totals.innerText();
      check(/945/.test(tt) && /525/.test(tt) && !/1\s?470/.test(tt), `${view} В2: each option's sum, not their total (${tt.replace(/\s+/g, ' ')})`);
      await shot('06-options');
      await go.click();
      await page.locator('.mantine-Modal-content').filter({ hasText: 'Варианты сметы' }).waitFor({ timeout: 8000 });
      check(true, `${view} В2: the button opens the options`);
      await page.waitForTimeout(500);
      await shot('07-options-sheet');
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
  console.log('v1.18.1 e2e: all ok');
})();
