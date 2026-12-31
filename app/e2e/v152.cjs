const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { listNames, pickList } = require('./boardlists.cjs');

/*
 * v1.52 — «Чей ход» (the status audit 05/12, packages С1–С3): one status of a job everywhere, «Стоит» with its reason instead of
 * the tabs put by hand, consent as a fact (a phone 390×844 with touch and a PC 1440×900; every name and number is made up):
 * - the board's tabs are whose move it is: (a phone, v1.145) «Все машины · Мои дела · Ждём клиента · У механиков · Машины ещё нет» («Поставщик» only with cars);
 * - a person's priced lines not told — «Сказать цену · 2», ○ on each line; a company's — «В работе», no marks, «Готово»;
 * - a line without a price — «Нужна цена · 1»; a quote sent — «Ждём ответ», ⧗ on its lines; a booking — under «Машины нет»;
 * - invoiced and unpaid — «Ждём оплату», under «Клиент» (a PC: not in «Все»);
 * - the job's head: a tap — «Стоит» → «Клиент думает» (with «Отменить»); the head and the card say it;
 * - «Готово» on lines never told — the history says «Согласовано устно при выписке», not that a quote went.
 * Screenshots — test-results/v152/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5181/ node e2e/v152.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v152');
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
  return page.evaluate(async () => {
    const { checkIn } = await import('/src/services/orders.ts');
    const { createCustomer } = await import('/src/services/customers.ts');
    const { addItem, sendVersion } = await import('/src/services/estimate.ts');
    const { syncStage } = await import('/src/services/flow.ts');
    const { quickInvoice } = await import('/src/services/money.ts');
    const car = (code, number, make, model, name, extra = {}) => checkIn({ plate: { emirate: 'DXB', code, number }, make, model, name, phone: name ? '050 777 ' + number.slice(1) : '', docLanguage: 'en', complaint: 'Check', arrivedNow: true, ...extra });
    const tell = await car('A', '52101', 'Honda', 'Accord', 'Omar Tell');
    await addItem(tell.id, { kind: 'labor', block: 'A', titleEn: 'AC SERVICE', unitPriceFils: 20000 });
    await addItem(tell.id, { kind: 'labor', block: 'A', titleEn: 'WHEEL ALIGNMENT', unitPriceFils: 10000 });
    const company = await createCustomer({ name: 'Fleet Desk', phone: '', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'company', companyName: 'TEST FLEET LLC' });
    const fleet = await car('B', '52202', 'Toyota', 'Hiace', '', { customerId: company.id });
    await addItem(fleet.id, { kind: 'labor', block: 'A', titleEn: 'OIL CHANGE', unitPriceFils: 15000 });
    await addItem(fleet.id, { kind: 'labor', block: 'A', titleEn: 'BRAKE PADS REPLACEMENT', unitPriceFils: 9000 });
    await syncStage(fleet.id);
    const price = await car('C', '52303', 'Nissan', 'Patrol', 'Rami Price');
    await addItem(price.id, { kind: 'labor', block: 'A', titleEn: 'GEARBOX CHECK', unitPriceFils: 0 });
    const wait = await car('D', '52404', 'Kia', 'Sorento', 'Huda Wait');
    await addItem(wait.id, { kind: 'labor', block: 'A', titleEn: 'SUSPENSION CHECK', unitPriceFils: 30000 });
    await sendVersion(wait.id, { via: 'whatsapp' });
    await syncStage(wait.id);
    const booked = await car('E', '52505', 'Mazda', 'CX-5', 'Sami Booked', { arrivedNow: false, bookedFor: new Date(Date.now() + 26 * 3600_000).toISOString() });
    const pay = await car('F', '52606', 'Ford', 'Explorer', 'Nora Pay');
    await addItem(pay.id, { kind: 'labor', block: 'A', titleEn: 'BATTERY REPLACEMENT', unitPriceFils: 40000 });
    await quickInvoice(pay.id);
    return { tell: tell.id, fleet: fleet.id, price: price.id, wait: wait.id, booked: booked.id, pay: pay.id };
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
    for (const view of ['phone', 'pc']) {
      const phone = view === 'phone';
      const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true } : { viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
      await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${view} page: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`${view} console: ${m.text()}`));
      const shot = (name) => page.screenshot({ path: `${OUT}/${view}-${name}.png` });
      const top = (sel) => page.locator(phone ? `.screen[data-role="top"] ${sel}` : sel);
      const tap = (loc) => (phone ? loc.tap() : loc.click());
      const ids = await seed(page);
      await page.goto(BASE + '#/');
      await page.waitForTimeout(1200);

      if (phone) {
        // The board's tabs: whose move it is.
        const names = await listNames(page);
        check(JSON.stringify(names) === JSON.stringify(['Все машины', 'Мои дела', 'Ждём клиента', 'У механиков', 'Машины ещё нет']), `phone: the tabs are whose move it is — ${names.join(' · ')}`);
        await shot('board-all');
        const allText = await top('.tab-panel').innerText();
        check(/Explorer/.test(allText), 'phone: «Все машины» — every car, the one awaiting its money too (v1.145)');
        const tabText = async (k) => {
          await pickList(page, k);
          await page.waitForTimeout(500);
          return top('.tab-panel').innerText();
        };
        const me = await tabText('me');
        check(/Accord/.test(me) && /Сказать цену · 2/.test(me) && /Patrol/.test(me) && /Нужна цена · 1/.test(me), 'phone: «Мне» — «Сказать цену · 2» and «Нужна цена · 1»');
        await shot('board-me');
        const client = await tabText('client');
        check(/Sorento/.test(client) && /Ждём ответ/.test(client) && /Explorer/.test(client) && /Ждём оплату/.test(client), 'phone: «Клиент» — «Ждём ответ» and «Ждём оплату»');
        const mech = await tabText('mech');
        check(/Hiace/.test(mech) && /В работе/.test(mech), 'phone: «Механики» — the company’s priced lines «В работе»');
        const away = await tabText('away');
        check(/CX-5/.test(away) && /Ждём машину/.test(away), 'phone: «Машины нет» — the booking');
        await shot('board-away');
      } else {
        const bar = page.locator('[data-board-steps]');
        await bar.waitFor();
        const t = await bar.innerText();
        check(/Мне/.test(t) && /Клиент/.test(t) && /Механики/.test(t) && /Машины нет/.test(t) && !/Ожидание|Заявки/.test(t), 'pc: the bar is whose move it is');
        const words = (await page.locator('.dstep-name').allInnerTexts()).join(' | ');
        check(/Сказать цену · 2/.test(words) && /В работе/.test(words) && /Нужна цена · 1/.test(words), `pc: the cards say the status — ${words}`);
        await shot('board');
      }

      // A person's job: «Сказать цену · 2», ○ on its lines.
      await page.goto(`${BASE}#/orders/${ids.tell}`);
      const pill = top('[data-job-status]');
      await pill.waitFor();
      check(/Сказать цену · 2/.test(await pill.innerText()), `${view}: the head says «Сказать цену · 2»`);
      check((await top('.line-mark, .part-head').count()) === 0, `${view}: nothing sent — no marks, no headings (v1.152)`);
      await shot('job-tell');
      // «Стоит» by hand.
      await tap(pill);
      const sheet = page.getByRole('dialog');
      const reason = sheet.locator('.list-row', { hasText: 'Клиент думает' });
      await reason.waitFor();
      check((await sheet.locator('.list-row', { hasText: 'Машины нет' }).count()) === 1, `${view}: the sheet offers «Машины нет»`);
      await shot('status-sheet');
      await tap(reason);
      await page.getByRole('button', { name: 'Отменить' }).first().waitFor();
      await top('[data-job-status][data-hold="client"]').waitFor();
      const held = top('[data-job-status]');
      check(/Клиент думает/.test(await held.innerText()) && /Клиент думает · Сказать цену · 2/.test((await held.getAttribute('aria-label')) ?? ''), `${view}: «Стоит» — the reason in the head, the facts with it for a screen reader and in its sheet`);
      await shot('job-hold');

      // A company's job: «В работе», no marks, «Готово».
      await page.goto(`${BASE}#/orders/${ids.fleet}`);
      await top('[data-job-status]').waitFor();
      check(/В работе/.test(await top('[data-job-status]').innerText()), `${view}: a company’s priced lines — «В работе»`);
      check((await top('.part-head').count()) === 0, `${view}: a company — no headings over its lines (v1.152)`);
      // (the screen on top only — the job before stays under it on a phone)
      await page.waitForTimeout(700);
      check((await top('button').filter({ hasText: /^Готово/ }).count()) > 0 && (await top('button:not(.action-tile)').filter({ hasText: /^Клиенту/ }).count()) === 0, `${view}: a company — «Готово», no «Клиенту»`); // (the tile «Клиенту» — «Показать клиенту», v1.93 — is not it)
      await shot('job-company');

      // A quote sent: ⧗.
      await page.goto(`${BASE}#/orders/${ids.wait}`);
      await top('[data-job-status]').waitFor();
      check((await top('.part-head[data-part="waiting"]').count()) === 1, `${view}: the quote sent — «Ждёт клиента» over what waits (v1.152)`);

      // «Готово» on lines never told — the history says so.
      if (phone) {
        await page.evaluate(async (id) => (await import('/src/services/money.ts')).quickInvoice(id), ids.tell);
        await page.goto(`${BASE}#/orders/${ids.tell}?tab=notes`);
        await page.waitForTimeout(1200);
        // (v1.108: small changes of a moment are folded in one line — unfolded, all read)
        for (const b of await top('[data-feed-small] > button[aria-expanded="false"]').all()) await b.tap();
        await page.waitForTimeout(400);
        const hist = await top('.tab-panel, .notes-chat, main').first().innerText().catch(() => page.innerText('body'));
        const body = hist || (await page.innerText('body'));
        check(/Согласовано устно при выписке/.test(body) && !/Смета №1 отправлена/.test(body), `${view}: the history — «Согласовано устно при выписке»`);
        await shot('history');
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log(`\n${errors.length} problem(s):\n- ${errors.join('\n- ')}`);
    process.exit(1);
  }
  console.log('\nall ok');
})();
