const fs = require('fs');
const path = require('path');
const { launch } = require('./v1671.cjs');

/*
 * v1.85.1 — замечание владельца №64 (карточка машины, «Расходы и приходы»): «сделай так чтобы отсюда мог сразу открыть карточку
 * расхода, посмотреть инвойс и тд». A car with an expense whose receipt was photographed (its positions too), an expense without a
 * photo and an income: on the car's page and the customer's, the rows are taps — the receipt's photo is the row's square, a tap
 * opens the operation's own sheet (the receipt's photo, the positions, the job, «Поделиться»). A phone 390×844 with touch and a PC
 * 1440×900. Every name made up. Shots — test-results/v1851/.
 *
 * Usage: BASE_URL=http://localhost:5173/ node e2e/v1851.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1851');
fs.mkdirSync(OUT, { recursive: true });

async function seed(page) {
  return page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { createCustomer, createVehicle } = await import('/src/services/customers.ts');
    const { createOrder } = await import('/src/services/orders.ts');
    const { addExpense } = await import('/src/services/money.ts');
    const { addIncome } = await import('/src/services/ledger.ts');
    // A receipt: a white paper with a few printed lines, as a JPEG.
    const c = document.createElement('canvas');
    c.width = 600;
    c.height = 800;
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 600, 800);
    g.fillStyle = '#111';
    g.font = 'bold 30px sans-serif';
    g.fillText('TEST SPARE PARTS LLC', 40, 70);
    g.font = '24px sans-serif';
    ['TAX INVOICE 7781', 'BRAKE PADS FRT   1 x 150.00', 'DISC ROTOR FRT   2 x 90.00', 'TOTAL AED 346.50'].forEach((s, i) => g.fillText(s, 40, 150 + i * 50));
    const receipt = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
    const person = await createCustomer({ name: 'Sami Test', phone: '+971501118511', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    const car = await createVehicle(person.id, { plate: { emirate: 'DXB', code: 'Q', number: '18511' }, make: 'Cadillac', model: 'SRX' });
    const job = await createOrder({ customerId: person.id, vehicleId: car.id, complaint: '', arrivedNow: true });
    const parts = (await db.expenseCategories.where('code').equals('parts').first()).id;
    const tools = (await db.expenseCategories.where('code').equals('tools').first()).id;
    const today = new Date(Date.now() + 4 * 3600_000).toISOString().slice(0, 10);
    const bought = await addExpense({
      date: today,
      categoryId: parts,
      amountFils: 34650,
      vatFils: 1650,
      method: 'card',
      vendor: 'Test Spare Parts LLC',
      note: '#7781',
      lines: [
        { name: 'BRAKE PADS FRT', qty: 1 },
        { name: 'DISC ROTOR FRT', qty: 2 },
      ],
      receipt,
      orderId: job.id,
      vehicleId: car.id,
      customerId: person.id,
    });
    const plain = await addExpense({ date: today, categoryId: tools, amountFils: 5000, vatFils: 0, method: 'cash', note: 'tyre ring repair', orderId: job.id, vehicleId: car.id, customerId: person.id });
    const got = await addIncome({ date: today, category: 'other', amountFils: 5000, method: 'cash', note: 'For recovery', orderId: job.id, vehicleId: car.id, customerId: person.id });
    return { car: car.id, customer: person.id, bought: bought.id, plain: plain.id, got: got.id, number: job.number };
  });
}

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    for (const view of ['phone', 'pc']) {
      const phone = view === 'phone';
      const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true } : { viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
      await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
      const page = await ctx.newPage();
      page.setDefaultNavigationTimeout(180000);
      page.on('pageerror', (e) => errors.push(`${view} page: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`${view} console: ${m.text()}`));
      const shot = (name) => page.screenshot({ path: `${OUT}/${view}-${name}.png` });
      const top = (sel) => page.locator(phone ? `.screen[data-role="top"] ${sel}` : sel);
      const sheet = () => page.locator('.mantine-Modal-content').last();
      const tap = (loc) => (phone ? loc.tap() : loc.click());
      await page.goto(BASE + '#/');
      await page.waitForSelector('.nav-bar, .tab-bar, [data-tabbar], .desk-side', { timeout: 60000 });
      const s = await seed(page);
      for (const where of ['vehicles', 'customers']) {
        await page.goto(BASE + `#/${where}/${where === 'vehicles' ? s.car : `${s.customer}${phone ? '/about' : ''}`}`); // (v1.149: a phone has the customer's money under «О клиенте»)
        const row = (text) => top('.list-row').filter({ hasText: text }).first();
        await row('Test Spare Parts').waitFor({ timeout: 30000 });
        await row('Test Spare Parts').scrollIntoViewIfNeeded();
        await page.waitForTimeout(600);
        check((await row('Test Spare Parts').locator('img').count()) > 0, `${view} ${where}: the receipt's photo is the row's square`);
        check(await row('Test Spare Parts').evaluate((el) => el.classList.contains('clickable')), `${view} ${where}: the expense row is a tap`);
        if (where === 'vehicles') await shot('1-rows');
        await tap(row('Test Spare Parts'));
        await sheet().waitFor({ timeout: 10000 });
        await page.waitForTimeout(700);
        const text = await sheet().innerText();
        check(/Test Spare Parts/.test(text), `${view} ${where}: the sheet is the expense's («${text.split('\n')[0]}»)`);
        check(/BRAKE PADS FRT/.test(text) && /DISC ROTOR FRT/.test(text), `${view} ${where}: the sheet lists the receipt's positions`);
        check((await sheet().locator('img').count()) > 0, `${view} ${where}: the sheet shows the receipt's photo`);
        check(/346[.,]50/.test(text), `${view} ${where}: the sheet says the sum`);
        if (where === 'vehicles') await shot('2-expense');
        await page.keyboard.press('Escape');
        await sheet().waitFor({ state: 'detached', timeout: 10000 }).catch(() => undefined);
        await page.waitForTimeout(500);
        check((await page.locator('.mantine-Modal-content').count()) === 0, `${view} ${where}: the sheet closes`);
        await tap(row('For recovery'));
        await sheet().waitFor({ timeout: 10000 });
        await page.waitForTimeout(600);
        const inText = await sheet().innerText();
        const typed = await sheet().locator('textarea, input').evaluateAll((els) => els.map((el) => el.value).join(' '));
        check(/Прочий приход/.test(inText) && /For recovery/.test(`${typed} ${inText}`), `${view} ${where}: an income opens its own sheet`);
        if (where === 'vehicles') await shot('3-income');
        await page.keyboard.press('Escape');
        await sheet().waitFor({ state: 'detached', timeout: 10000 }).catch(() => undefined);
        await page.waitForTimeout(400);
      }
      await ctx.close();
    }
  } catch (e) {
    errors.push(String(e && e.stack ? e.stack : e));
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log('\nERRORS:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('\nall ok');
})();
