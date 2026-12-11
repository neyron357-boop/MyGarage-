const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.69 — the owner, 11/12: «перепутал… номер автомобиля и данные совсем относятся к другому автомобилю… такой же номер
 * существовал, система не позволяла изменить»; «изменения данных клиентов… изменить на новые данные, а тот клиент оставался в
 * системе как было»; «сумма инвойса 5000 + такс 250, клиент заплатил 5000 наличными… 250 считать оплаченными, но в кассу не
 * внести… закрыть инвойс как полная оплата, чтобы в долг не шло». A phone 390×844 with touch, then a PC; every name made up:
 * - a job of 5,000 + VAT 250, invoiced: «Оплата» → 5000, «Остаток 250.00 — списать» → «Наличные · 5,000.00 · остаток 250.00
 *   списан»: the job — «Остаток списан», «Выдать», nothing owed, the cash +5,000 only;
 * - another job with part paid earlier: «Списать остаток» as a way of its own;
 * - a job on car DXB K 11111 (Wrong Owner): a tap on its plate, the plate of DXB K 22222 (Right Owner) typed — «Этот номер — у
 *   другой машины», «Заказ — на эту машину»: the job on 22222 and Right Owner's; 11111 stays as it was;
 * - its customer's name typed over with another person's: «Новый клиент для заказа» first; the customer it had stays.
 * Shots — test-results/v169/.
 *
 * Usage: BASE_URL=http://localhost:5173/ node e2e/v169.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v169');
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

/** A job of 5,000 + VAT 5 %, invoiced; `paid` — paid before (cash). */
async function seed(page, { plateNo, name, phone, paid = 0, other }) {
  return page.evaluate(
    async ([plateNo, name, phone, paid, other]) => {
      const { createCustomer, createVehicle } = await import('/src/services/customers.ts');
      const { createOrder } = await import('/src/services/orders.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const { approveAll } = await import('/src/services/flow.ts');
      const { quickInvoice, addPayment } = await import('/src/services/money.ts');
      const c = await createCustomer({ name, phone, preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
      const car = await createVehicle(c.id, { plate: { emirate: 'DXB', code: 'K', number: plateNo }, make: 'Nissan', model: 'Patrol' });
      if (other) await createOrder({ customerId: c.id, vehicleId: car.id, complaint: '', arrivedNow: true });
      const o = await createOrder({ customerId: c.id, vehicleId: car.id, complaint: 'NOISE', arrivedNow: true });
      await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'ENGINE REPAIR', unitPriceFils: 500000, vatRateBp: 500 });
      await approveAll(o.id);
      await quickInvoice(o.id);
      if (paid) await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: paid });
      return { orderId: o.id, customerId: c.id, vehicleId: car.id };
    },
    [plateNo, name, phone, paid, other],
  );
}

async function run(browser, phone, errors, check) {
  const ctx = await browser.newContext(
    phone
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true }
      : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'ru-RU' },
  );
  await ctx.addInitScript(() => {
    localStorage.setItem('mygarage.feedback', '0');
    localStorage.setItem('mygarage.carCompact', '0');
  });
  const page = await ctx.newPage();
  const tag = phone ? 'phone' : 'pc';
  page.on('pageerror', (e) => errors.push(`${tag} page: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`${tag} console: ${m.text()}`));
  const shot = (name) => page.screenshot({ path: `${OUT}/${tag}-${name}.png` });
  const top = (sel) => (phone ? page.locator(`.screen[data-role="top"] ${sel}`) : page.locator(sel));
  const sheet = () => page.locator('.mantine-Modal-content').last();
  const tap = (l) => (phone ? l.tap() : l.click());
  const db = (fn, arg) =>
    page.evaluate(
      async ([src, a]) => {
        const { db } = await import('/src/db/db.ts');
        return new Function('db', 'a', `return (${src})(db, a)`)(db, a);
      },
      [fn.toString(), arg],
    );
  const gone = async () => {
    await sheet()
      .waitFor({ state: 'detached', timeout: 10000 })
      .catch(() => undefined);
    await page.waitForTimeout(500);
  };
  await page.goto(BASE + '#/');
  await page.waitForTimeout(1500);
  const n = phone ? 1 : 5;

  // 1. 5,000 paid of 5,250 — the rest let go in the same tap.
  const a = await seed(page, { plateNo: `5${n}234`, name: 'Rashid Test', phone: '' });
  const cash0 = await page.evaluate(async () => (await (await import('/src/services/money.ts')).cashState()).expected);
  await page.goto(BASE + `#/orders/${a.orderId}`);
  const payBtn = top('.mantine-Button-root').filter({ hasText: /5,250\.00/ });
  await payBtn.first().waitFor({ timeout: 20000 });
  await tap(payBtn.first());
  await sheet().locator('[data-pay-save]').waitFor();
  await page.waitForTimeout(500);
  await sheet().getByRole('textbox', { name: 'Сумма' }).fill('5000');
  await page.waitForTimeout(300);
  const chip = sheet().locator('[data-pay-rest]');
  check((await chip.count()) === 1 && /Остаток 250\.00/.test(await chip.innerText()), `${tag}: the chip «Остаток 250.00 — списать»`);
  await tap(chip);
  await page.waitForTimeout(200);
  const label = (await sheet().locator('[data-pay-save]').innerText()).replace(/\s+/g, ' ');
  check(/Наличные · 5,000\.00/.test(label) && (await chip.getAttribute('data-active')) === 'true', `${tag}: «${label}», the chip chosen`);
  await shot('01-pay-rest');
  await tap(sheet().locator('[data-pay-save]'));
  await gone();
  const job = await db((d, id) => d.orders.get(id), a.orderId);
  check(job.waived && job.waived.via === 'rest' && job.waived.fils === 25000, `${tag}: the rest let go: ${JSON.stringify(job.waived)}`);
  const cash1 = await page.evaluate(async () => (await (await import('/src/services/money.ts')).cashState()).expected);
  check(cash1 - cash0 === 500000, `${tag}: the cash +5,000.00 only (${(cash1 - cash0) / 100})`);
  await top('[data-rest-off]').first().waitFor({ timeout: 10000 });
  check((await top('[data-hand-over]').count()) === 1, `${tag}: «Выдать» — the job owes nothing`);
  await shot('02-rest-off');

  // 2. Part paid before: «Списать остаток» as a way.
  const b = await seed(page, { plateNo: `6${n}234`, name: 'Saeed Test', phone: '', paid: 500000 });
  await page.goto(BASE + `#/orders/${b.orderId}`);
  const pay2 = top('.mantine-Button-root').filter({ hasText: /250\.00/ });
  await pay2.first().waitFor({ timeout: 20000 });
  await tap(pay2.first());
  await sheet().locator('[data-pay-save]').waitFor();
  await page.waitForTimeout(500);
  const way = sheet().locator('[data-pay-rest-way] .select-card, [data-pay-rest-way] button').first();
  check((await sheet().locator('[data-pay-rest-way]').count()) === 1, `${tag}: «Списать остаток» is a way`);
  await tap(way);
  await page.waitForTimeout(200);
  const label2 = (await sheet().locator('[data-pay-save]').innerText()).replace(/\s+/g, ' ');
  check(/Инвойс оплачен · списать 250\.00/.test(label2), `${tag}: «${label2}»`);
  await shot('03-rest-way');
  await tap(sheet().locator('[data-pay-save]'));
  await gone();
  check(((await db((d, id) => d.orders.get(id), b.orderId)).waived || {}).via === 'rest', `${tag}: written off`);

  // 3. The job on another car the base has (by its plate).
  const ids = await page.evaluate(async (n) => {
    const { createCustomer, createVehicle } = await import('/src/services/customers.ts');
    const { createOrder } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const x = await createCustomer({ name: 'Wrong Owner', phone: `05011${n}2233`, preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    const y = await createCustomer({ name: 'Right Owner', phone: `05044${n}5566`, preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    const carA = await createVehicle(x.id, { plate: { emirate: 'DXB', code: 'K', number: `1111${n}` }, make: 'Toyota', model: 'Camry' });
    const carB = await createVehicle(y.id, { plate: { emirate: 'DXB', code: 'K', number: `2222${n}` }, make: 'Toyota', model: 'Corolla' });
    await createOrder({ customerId: x.id, vehicleId: carA.id, complaint: '', arrivedNow: true });
    const o = await createOrder({ customerId: x.id, vehicleId: carA.id, complaint: 'BRAKES', arrivedNow: true });
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'BRAKE PADS', unitPriceFils: 20000 });
    return { o: o.id, x: x.id, y: y.id, carA: carA.id, carB: carB.id };
  }, n);
  await page.goto(BASE + `#/orders/${ids.o}`);
  const plateBtn = top('[data-edit-car]');
  await plateBtn.first().waitFor({ timeout: 20000 });
  await tap(plateBtn.first());
  await sheet().getByRole('textbox', { name: 'Номер' }).waitFor();
  await page.waitForTimeout(400);
  await sheet().getByRole('textbox', { name: 'Номер' }).fill(`2222${n}`);
  await sheet().locator('[data-plate-taken]').waitFor({ timeout: 5000 });
  const taken = (await sheet().locator('[data-plate-taken]').innerText()).replace(/\s+/g, ' ');
  check(/у другой машины/.test(taken) && /Corolla/.test(taken) && /Right Owner/.test(taken), `${tag}: «${taken}»`);
  check((await sheet().locator('[data-car-owner][data-active="true"]').count()) === 1, `${tag}: the job's customer — the car's owner, chosen`);
  await shot('04-plate-taken');
  await tap(sheet().locator('[data-its-car]'));
  await gone();
  const moved = await db((d, id) => d.orders.get(id), ids.o);
  const carA = await db((d, id) => d.vehicles.get(id), ids.carA);
  check(moved.vehicleId === ids.carB && moved.customerId === ids.y, `${tag}: the job on 2222${n}, Right Owner's`);
  check(carA.plate.number === `1111${n}` && carA.customerId === ids.x, `${tag}: 1111${n} stays as it was`);
  await page.waitForTimeout(600);
  check(/2222/.test(await top('[data-car-row]').first().innerText()), `${tag}: the job shows the new car`);
  await shot('05-moved');

  // 4. The job's customer: another person's name over one with other jobs — «Новый клиент для заказа» first.
  const c = await page.evaluate(async (n) => {
    const { createCustomer, createVehicle } = await import('/src/services/customers.ts');
    const { createOrder } = await import('/src/services/orders.ts');
    const x = await createCustomer({ name: 'Ahmed Test', phone: `05012${n}4567`, preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    const car = await createVehicle(x.id, { plate: { emirate: 'DXB', code: 'K', number: `3333${n}` }, make: 'Lexus', model: 'LX' });
    await createOrder({ customerId: x.id, vehicleId: car.id, complaint: '', arrivedNow: true });
    const o = await createOrder({ customerId: x.id, vehicleId: car.id, complaint: '', arrivedNow: true });
    return { o: o.id, x: x.id, car: car.id };
  }, n);
  await page.goto(BASE + `#/orders/${c.o}`);
  const nameBtn = top('.job-car-row-name').filter({ hasText: 'Ahmed Test' });
  await nameBtn.first().waitFor({ timeout: 20000 });
  await tap(nameBtn.first());
  const nameField = sheet().getByRole('textbox', { name: 'Имя' });
  await nameField.waitFor();
  await page.waitForTimeout(400);
  await nameField.fill('Salim Other');
  await page.waitForTimeout(400);
  const first = sheet().locator('.mantine-Button-root').filter({ hasText: /Новый клиент для заказа|Исправить этого клиента/ }).first();
  check(/Новый клиент для заказа/.test(await first.innerText()), `${tag}: «Новый клиент для заказа» first`);
  check((await sheet().locator('[data-fix-customer]').count()) === 1, `${tag}: «Исправить этого клиента» second`);
  await shot('06-new-customer');
  await tap(sheet().locator('[data-new-for-job]'));
  await gone();
  const after = await db((d, id) => d.orders.get(id), c.o);
  const was = await db((d, id) => d.customers.get(id), c.x);
  const now = await db((d, id) => d.customers.get(id), after.customerId);
  const car = await db((d, id) => d.vehicles.get(id), c.car);
  check(after.customerId !== c.x && now.name === 'Salim Other' && !now.phone, `${tag}: the job — Salim Other (no number of Ahmed's): ${JSON.stringify({ name: now.name, phone: now.phone })}`);
  check(was.name === 'Ahmed Test' && was.phone, `${tag}: Ahmed Test stays as he was`);
  check(car.customerId === c.x, `${tag}: Ahmed's car (another visit of his) stays his`);
  await ctx.close();
}

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    await run(browser, true, errors, check);
    await run(browser, false, errors, check);
  } catch (e) {
    errors.push(`thrown: ${e.stack || e}`);
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log(`\n${errors.length} problem(s):\n${errors.join('\n')}`);
    process.exit(1);
  }
  console.log('\nall ok');
})();
