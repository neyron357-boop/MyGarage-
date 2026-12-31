const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * v1.150 — a service's card (№23 «Тот же лист, другой порядок», №24 «Прямо в «Платим»»): what it is with the oil's photo off the work group, who does it
 * over the money — «Сами», the contractors who did this work before with their last price — the oil its own work takes, what stays, «Ещё»; the archive in «⋯».
 * A name's tap puts his price and the customer's with the markup — into the empty fields only, saved by «Сохранить»; the oil typed is kept with the line and
 * the job's own cost does not count it (it is on its receipt).
 *   node e2e/v1150.cjs [base]        ONLY=390|390en|320|desk — one of them
 * Shots — test-results/v1150/. Invented data only.
 */
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'v1150');
const SCREENS = [
  { name: '390', w: 390, h: 844, lang: 'ru', scheme: 'light' },
  { name: '390en', w: 390, h: 844, lang: 'en', scheme: 'light' },
  { name: '320', w: 320, h: 640, lang: 'en', scheme: 'dark' },
  { name: 'desk', w: 1440, h: 900, lang: 'ru', scheme: 'light', desk: true },
].filter((s) => !process.env.ONLY || process.env.ONLY === s.name);
const W = {
  ru: { noShelf: 'на полке нет, купить', save: 'Сохранить', undo: 'Отменить', noName: 'На стороне, без имени', cost: 'Платим', price: 'Цена клиенту', w6: '6 мес.', edit: 'Изменить', litres: 'Сколько литров', on: /на полке 12/ },
  en: { noShelf: 'not on the shelf, buy', save: 'Save', undo: 'Undo', noName: 'Outsourced, no name yet', cost: 'We pay', price: 'Customer price', w6: '6 months', edit: 'Edit', litres: 'How many litres', on: /12 .*on the shelf/ },
};
const failed = [];

async function launch() {
  for (const how of [{}, { executablePath: '/opt/pw-browsers/chromium' }, { channel: 'chrome' }, { channel: 'msedge' }]) {
    try {
      return await chromium.launch(how);
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

/** A made-up car's job: the work done before by two contractors and by the garage; gear oil of another grade and engine oil on the shelf. */
const seed = () => async () => {
  const { db } = await import('/src/db/db.ts');
  const { runAt, addDays, nowIso } = await import('/src/domain/dates.ts');
  const { createCustomer, createVehicle } = await import('/src/services/customers.ts');
  const { createOrder } = await import('/src/services/orders.ts');
  const { addItem } = await import('/src/services/estimate.ts');
  const { saveSupplier } = await import('/src/services/parts.ts');
  const { addShelfProduct, countShelf } = await import('/src/services/shelf.ts');
  const ago = (d, fn) => runAt(addDays(nowIso(), -d), fn);
  const who = {};
  for (const [k, name] of [['gear', 'Deira Gearbox Centre'], ['diesel', 'Rashid Diesel Works'], ['paint', 'Shine Paint Works'], ['align', 'Union Alignment']]) who[k] = (await ago(90, () => saveSupplier({ name, service: true }))).id;
  const gearOil = await addShelfProduct({ name: 'LUBEX GEAR OIL 80W-90 4L', role: 'gearOil', brand: 'LUBEX' });
  await countShelf(gearOil.id, 12);
  const engine = await addShelfProduct({ name: 'LUBEX 5W-30 4L', role: 'engineOil', brand: 'LUBEX' });
  await countShelf(engine.id, 12);
  await db.stock.update(engine.id, { costFils: 1800 });
  const c = await createCustomer({ name: 'Samir Haddad', phone: '+971500000201', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
  const cars = [];
  for (const [make, model, number] of [['Nissan', 'X-Trail', '20417'], ['Honda', 'CR-V', '33806'], ['Toyota', 'RAV4', '70928']]) cars.push(await createVehicle(c.id, { plate: { emirate: 'DXB', code: 'T', number }, make, model, year: 2019, type: 'suv' }));
  for (const [d, car, cost, sup] of [[52, 1, 19000, 'gear'], [40, 1, 21000, 'diesel'], [31, 2, 18000, 'gear']])
    await ago(d, async () => {
      const o = await createOrder({ customerId: c.id, vehicleId: cars[car].id, complaint: 'Gear oil', arrivedNow: true });
      await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'GEAR OIL CHANGE', qty: 1, unitPriceFils: 30000, costPriceFils: cost, outsource: { state: 'back', supplierId: who[sup] } });
    });
  const job = await ago(1, () => createOrder({ customerId: c.id, vehicleId: cars[0].id, complaint: 'Gearbox jerks', arrivedNow: true }));
  const add = async (key, x) => localStorage.setItem(`e2e.${key}`, (await addItem(job.id, { kind: 'labor', block: 'A', qty: 1, unitPriceFils: 0, ...x })).id);
  await add('oil', { titleEn: 'GEAR OIL CHANGE', detail: '7LTR ATF WS' });
  await db.items.update(localStorage.getItem('e2e.oil'), { fromPhoto: { kind: 'oil', chat: 'demo@g.us', msg: 'm1', at: nowIso(), detail: '7LTR ATF WS' } });
  await add('engine', { titleEn: 'ENGINE OIL CHANGE WITHOUT FILTER', unitPriceFils: 20000 });
  await add('paint', { titleEn: 'BUMPER PAINT' });
  await add('align', { titleEn: 'WHEEL ALIGNMENT', qty: 2, unitPriceFils: 12000, costPriceFils: 8000, outsource: { state: 'todo', supplierId: who.align } });
  localStorage.setItem('e2e.job', job.id);
  localStorage.setItem('e2e.who', JSON.stringify(who));
};

async function screen(browser, S) {
  const w = W[S.lang];
  const say = [];
  const errors = [];
  const check = (is, m, info) => {
    say.push(`${is ? '✓' : '✗'} [${S.name}] ${m}${is || info === undefined ? '' : ` ${JSON.stringify(info)}`}`);
    if (!is) failed.push(`[${S.name}] ${m}`);
  };
  const ctx = await browser.newContext({ viewport: { width: S.w, height: S.h }, deviceScaleFactor: 2, locale: 'ru-RU', colorScheme: S.scheme, isMobile: !S.desk, hasTouch: !S.desk });
  await ctx.addInitScript(([s, l]) => {
    localStorage.setItem('mygarage.scheme', s);
    localStorage.setItem('mygarage.lang', l);
  }, [S.scheme, S.lang]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|net::ERR|8787/.test(m.text()) && errors.push(m.text().slice(0, 300)));
  const press = (loc) => (S.desk ? loc.click() : loc.tap());
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${S.name}-${n}.png`) });
  // (the phone's screens are a stack; a PC has one page)
  const top = (q) => page.locator(S.desk ? q : `.screen[data-role="top"] ${q}`);
  const card = page.locator('.mantine-Modal-content.line-sheet');
  const id = (k) => page.evaluate((x) => localStorage.getItem(`e2e.${x}`), k);
  const line = (k) => page.evaluate(async (x) => (await import('/src/db/db.ts')).db.items.get(localStorage.getItem(`e2e.${x}`)), k);
  const open = async (title) => {
    await press(top('.list-row').filter({ hasText: title }).first().locator('text=' + title).first());
    await card.waitFor();
    await wait(500);
  };
  const sum = async (k) => (await card.locator(`.pb-results [data-sum="${k}"] .pb-res-value`).innerText()).replace(/\s/g, '');
  /** Nothing cut, everything a full touch, the card inside the screen. */
  const fits = async (what) => {
    const bad = await card.evaluate((root) => {
      const out = [];
      const box = root.getBoundingClientRect();
      for (const el of root.querySelectorAll('.svc-row-word, .svc-row-sub, .pb-res-label, .pb-res-value, .svc-money .chip, .svc-more .chip, .svc-more-hint, .svc-field, .svc-row-sum')) {
        if (!el.offsetParent || el.closest('[aria-hidden="true"]')) continue;
        const r = el.getBoundingClientRect();
        if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow !== 'visible') out.push(`cut: ${el.textContent}`);
        if (!el.closest('.svc-who-names') && (r.left < box.left - 1 || r.right > box.right + 1)) out.push(`out: ${el.textContent}`);
      }
      for (const el of root.querySelectorAll('.svc-money button, .svc-money input, .svc-more button')) {
        if (!el.offsetParent || el.closest('[aria-hidden="true"]') || el.matches('.line-buy-vat, .qty-step')) continue;
        if (el.closest('.mantine-Input-wrapper') && el.closest('.qty-stepper')) continue;
        const r = el.getBoundingClientRect();
        if (!document.documentElement.classList.contains('desk') && (r.height < 43.5 || r.width < 43.5)) out.push(`small: ${el.getAttribute('aria-label') || el.textContent} ${Math.round(r.width)}×${Math.round(r.height)}`);
      }
      return out;
    });
    check(!bad.length, `${what}: nothing cut, every control a full touch`, bad);
  };
  try {
    await page.goto(BASE + '#/', { timeout: 90000 });
    await page.locator('.fb-fab').waitFor({ timeout: 90000 });
    await wait(1200);
    await page.evaluate(`(${seed().toString()})()`);
    // The work group's photo comes from the garage's server: here — a picture of its own.
    await page.evaluate(async () => {
      const m = await import('/src/services/whatsapp.ts');
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#50565f"/><rect x="30" y="14" width="40" height="74" rx="6" fill="#8d9299"/><rect x="34" y="42" width="32" height="34" fill="#f4f4f2"/><rect x="34" y="42" width="32" height="9" fill="#b3282d"/><text x="50" y="65" font-family="Arial" font-size="9" font-weight="700" text-anchor="middle">ATF WS</text></svg>';
      m.setWaTransport(undefined, () => `data:image/svg+xml,${encodeURIComponent(svg)}`);
    });
    await page.evaluate(() => void (location.hash = `#/orders/${localStorage.getItem('e2e.job')}`));
    await top('.job-lines .list-row').first().waitFor();
    await wait(1600);

    // Its own work: «Сами», the oil by the line's words — not the 80W-90 of the shelf — and what stays.
    await open('GEAR OIL CHANGE');
    const row = card.locator('[data-material="gearOil"]');
    await page.waitForFunction(() => document.querySelector('[data-material="gearOil"]')?.getAttribute('data-state') === 'none');
    check((await row.innerText()).includes('ATF WS') && (await row.innerText()).includes(w.noShelf), 'the oil: ATF WS, not on the shelf', await row.innerText());
    check((await card.locator('[data-who="own"]').getAttribute('aria-pressed')) === 'true' && (await card.locator('[data-svc-money]').getAttribute('data-svc-money')) === 'own', '«Сами» — a line nobody handed out');
    check((await card.locator('[data-group-photo] img').count()) === 1, 'the oil’s photo of the group stands by the name');
    const chips = await card.locator('[data-svc-who] .chip-supplier').allInnerTexts();
    check(chips.length === 2 && /Deira.*180/s.test(chips[0]) && /Rashid.*210/s.test(chips[1]), 'who did it before, the newest first, with his last price', chips);
    const order = await card.evaluate((r) => ['.line-name', '[data-svc-who]', '[data-material]', '[data-sum="price"]', '.pb-results', '[data-svc-more]', '.sheet-footer'].map((q) => r.querySelector(q).getBoundingClientRect().top));
    check(order.every((y, i) => !i || y >= order[i - 1]), 'what, who, money, «Ещё», «Сохранить» — from the top down', order);
    check((await card.locator('.line-tools').count()) === 0, 'no tools’ row');
    await shot('1-own');
    await fits('its own');
    await row.locator('input').fill('22');
    await card.getByLabel(w.price, { exact: true }).fill('300');
    await wait(500);
    const own = [await sum('paid'), await sum('total'), await sum('margin')];
    check(own.join() === '161.70,315.00,+153.30', '7 × 22 with VAT, of 315 — 153.30 stays', own);
    await shot('2-own-filled');

    // The photo opens whole.
    await press(card.locator('[data-group-photo]'));
    await page.locator('.viewer').first().waitFor({ timeout: 5000 }).catch(() => check(false, 'the photo opens'));
    await wait(400);
    await page.keyboard.press('Escape');
    await wait(400);
    check((await card.isVisible()) && (await page.locator('.viewer').count()) === 0 && (await page.getByRole('dialog').count()) === 1, 'the photo shut — the card is still here');

    await press(card.getByRole('button', { name: w.save, exact: true }));
    await card.waitFor({ state: 'detached' });
    await wait(700);
    let it = await line('oil');
    check(!it.outsource && it.costPriceFils === undefined && it.unitPriceFils === 30000 && JSON.stringify(it.ownCost) === JSON.stringify([{ role: 'gearOil', costFils: 2200 }]), 'saved: its own work, the oil’s price with it, no purchase of the line', it);
    const cost = await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const { shelfCost } = await import('/src/domain/shelf.ts');
      const { itemCostPaid } = await import('/src/domain/items.ts');
      const i = await db.items.get(localStorage.getItem('e2e.oil'));
      return [shelfCost(i), itemCostPaid(i)];
    });
    check(cost.join() === '0,0', 'the job’s cost has none of it: it is on its receipt', cost);

    // A name: him, his price, the customer's with the markup — into the empty fields; 300 typed stays.
    await open('GEAR OIL CHANGE');
    await press(card.locator('.chip-supplier', { hasText: 'Deira' }));
    await wait(350);
    check((await card.getByLabel(w.cost, { exact: true }).inputValue()) === '180.00' && (await card.getByLabel(w.price, { exact: true }).inputValue()) === '300.00', 'his price; the customer’s, set before, stays');
    await card.getByLabel(w.price, { exact: true }).fill('');
    await press(card.locator('[data-who="own"]'));
    await wait(300);
    check((await card.locator('[data-svc-money]').getAttribute('data-svc-money')) === 'own' && (await card.locator('[data-material]').count()) === 1, '«Сами» — the oil again');
    await page.keyboard.press('Escape');
    await wait(400);
    const leave = page.getByRole('dialog').last().getByRole('button').filter({ hasText: /Не сохранять|Discard|Don.t save|Закрыть|Close/ });
    if (await leave.count()) await press(leave.first());
    await card.waitFor({ state: 'detached' });
    await page.evaluate(async () => (await import('/src/db/db.ts')).db.items.update(localStorage.getItem('e2e.oil'), { unitPriceFils: 0, unitGrossFils: undefined }));
    await wait(700);
    await open('GEAR OIL CHANGE');
    await press(card.locator('.chip-supplier', { hasText: 'Deira' }));
    await wait(500);
    const vals = async () => [await card.getByLabel(w.cost, { exact: true }).inputValue(), await card.getByLabel(w.price, { exact: true }).inputValue()];
    check((await vals()).join() === '180.00,234.00', 'empty: 180 and 234 with the garage’s +30 %', await vals());
    check([await sum('paid'), await sum('total'), await sum('margin')].join() === '189.00,245.70,+56.70', 'what it comes to', [await sum('paid'), await sum('total'), await sum('margin')]);
    check(!(await line('oil')).outsource, 'nothing is written before «Сохранить»');
    await shot('3-deira');
    await fits('outside');
    await press(card.locator('.chip-supplier', { hasText: 'Rashid' }));
    await wait(300);
    check((await vals()).join() === '210.00,273.00', 'another name — his price in place of the first’s', await vals());
    await press(card.locator('.chip-supplier', { hasText: 'Deira' }));
    await wait(200);
    await card.getByLabel(w.cost, { exact: true }).fill('200');
    await wait(200);
    await press(card.locator('.chip-supplier', { hasText: 'Rashid' }));
    await wait(200);
    check((await vals())[0] === '200.00', 'a sum typed by hand stays', await vals());
    await press(card.locator('.chip-supplier', { hasText: 'Deira' }));

    // «Ещё»: the warranty, VAT, the discount, the quantity.
    await press(card.locator('.svc-more-row'));
    await wait(450);
    await press(card.getByRole('button', { name: w.w6, exact: true }));
    await press(card.locator('[data-svc-more] .line-off-chips .chip').first());
    await wait(300);
    await card.locator('[data-svc-more]').scrollIntoViewIfNeeded();
    await shot('4-more');
    await fits('«Ещё»');
    check(/6/.test(await card.locator('.svc-more-hint').innerText()) && /5 %/.test(await card.locator('.svc-more-hint').innerText()), 'what is set is said on its row', await card.locator('.svc-more-hint').innerText());
    await press(card.locator('.svc-more-row'));
    await wait(400);
    await press(card.getByRole('button', { name: w.save, exact: true }));
    await card.waitFor({ state: 'detached' });
    await wait(700);
    it = await line('oil');
    const who = JSON.parse(await id('who'));
    check(it.outsource?.supplierId === who.gear && it.costPriceFils === 20000 && it.unitPriceFils === 26000 && !it.ownCost && it.lineOff?.pctBp === 500 && /WARRANTY 6/.test(it.detail), 'saved: him, 200, 260, the warranty, the discount', it);

    // The archive — in «⋯», with «Отменить»; the oil off the shelf — its own price; nobody known — «На стороне».
    await open('ENGINE OIL CHANGE');
    const eng = card.locator('[data-material="engineOil"]');
    await page.waitForFunction(() => document.querySelector('[data-material="engineOil"]')?.getAttribute('data-state'));
    check((await eng.locator('[data-own-litres]').count()) === 1 && (await sum('paid')) === '—' && (await sum('margin')) === '—', 'litres nobody said — asked, no sum made up', await eng.innerText());
    await eng.locator('[data-own-litres]').fill('4');
    await wait(500);
    check(w.on.test(await eng.innerText()) && (await sum('paid')) === '75.60' && (await sum('margin')) === '+134.40', 'off the shelf at its own price: 4 × 18', [await eng.innerText(), await sum('paid'), await sum('margin')]);
    await shot('5-shelf');
    await fits('off the shelf');
    await press(card.locator('[data-material-shelf]'));
    await page.locator('[data-shelf-sheet="engineOil"]').waitFor();
    await wait(400);
    await shot('6-shelf-sheet');
    await page.keyboard.press('Escape');
    await page.locator('[data-shelf-sheet="engineOil"]').waitFor({ state: 'detached' });
    await press(card.getByRole('button', { name: w.save, exact: true }));
    await card.waitFor({ state: 'detached' });
    await wait(700);
    check(JSON.stringify((await line('engine')).ownCost) === JSON.stringify([{ role: 'engineOil', qty: 4 }]), 'its litres kept with the line', (await line('engine')).ownCost);
    const planned = await page.evaluate(async () => (await (await import('/src/services/shelf.ts')).shelfForJob(localStorage.getItem('e2e.job')))?.plan.find((u) => u.lineId === localStorage.getItem('e2e.engine')));
    check(planned?.qty === 4 && planned.litres === 'line', '…and go off the shelf at the invoice', planned);

    await open('BUMPER PAINT');
    check((await card.locator('[data-who="outside"]').count()) === 1 && (await card.locator('.chip-supplier').count()) === 0 && (await card.locator('[data-material]').count()) === 0, 'nobody known for it: «Сами», «На стороне», the search');
    await shot('7-nobody');
    await press(card.locator('[data-who="outside"]'));
    await wait(300);
    check((await card.getByLabel(w.cost, { exact: true }).count()) === 1 && (await card.locator('.chip-supplier').count()) > 0, '«На стороне» — «Платим», the usual contractors a tap away');
    await shot('8-outside');
    await fits('nobody named');
    await press(card.locator('.svc-who-find'));
    await wait(600);
    await shot('9-find');
    await press(page.getByRole('dialog').last().locator('.list-row', { hasText: 'Shine Paint' }));
    await wait(500);
    await card.getByLabel(w.cost, { exact: true }).fill('300');
    await wait(300);
    check((await vals()).map(Number).join() === '300,390', 'a cost typed — the customer’s price follows with the markup', await vals());
    await press(card.locator('[data-line-more]'));
    await wait(300);
    await shot('10-menu');
    await press(page.locator('[data-line-archive]'));
    await wait(500);
    check((await line('paint')).unconfirmed === true, '«⋯» → «В архив»');
    await page.getByRole('button', { name: w.undo }).last().click();
    await wait(500);
    check(!(await line('paint')).unconfirmed, '…and «Отменить»');
    await press(card.getByRole('button', { name: w.save, exact: true }));
    await card.waitFor({ state: 'detached' });
    await wait(700);
    it = await line('paint');
    check(it.outsource?.supplierId === who.paint && it.costPriceFils === 30000 && it.unitPriceFils === 39000, 'saved: the one found by the search', it);

    // Two and more — in sight; a filled one is only read until «Изменить».
    await open('WHEEL ALIGNMENT');
    check((await card.locator('[data-line-read]').count()) === 1 && (await card.locator('[data-svc-money]').count()) === 0, 'all its money in — read, as before');
    await press(card.locator('[data-line-more]'));
    await press(page.locator('[data-line-unlock]'));
    await wait(500);
    check((await card.locator('.svc-money [data-sum="qty"]').count()) === 1, 'a quantity other than one stands in sight');
    await shot('11-qty');
    await fits('a quantity');
    check(!errors.length, 'no errors in the console', errors);
  } catch (e) {
    check(false, `stopped: ${e.message.split('\n')[0]}`);
    await shot('error');
  }
  await ctx.close();
  console.log(say.join('\n'));
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  for (const S of SCREENS) await screen(browser, S);
  await browser.close();
  console.log(failed.length ? `\n${failed.length} FAILED` : '\nall good');
  process.exit(failed.length ? 1 : 0);
})();
