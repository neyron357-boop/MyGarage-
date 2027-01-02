const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.115 — the owner's notes of 23/12, №129–№136, each on a phone and on a PC:
 *   129 the model's example photo opens full screen, the camera is the button in its corner;
 *   130 a photo added to a job whose car has no plate: the plate read off it opens beside the photo, «Сохранить» puts it in, «Отменить»;
 *   131 the order to a shop asks nothing;
 *   132 an expense on credit: its invoice on the debt's sheet, whole screen by a tap;
 *   133 the scanner's mileage on the job by itself, nothing asked;
 *   134 the net profit on the Money Tracker, its invoices — their list, the same sum (v1.118: a page of their own, «Отчёт», before);
 *   135 what to check before sending — folded under one quiet line;
 *   136 when an operation was written down, whatever day it is of.
 * Every name, plate, VIN and sum made up. Shots — test-results/v1115/. `DARK=1` — the dark theme, `LANG_UI=en` — English, `W=320` — the phone's
 * width, `ONLY=134` — one note, `WHERE=desk|phone` — one of the two.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5173/ node e2e/v1115.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const EN = process.env.LANG_UI === 'en';
const DARK = !!process.env.DARK;
const W = Number(process.env.W || 390);
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const OUT = path.join(__dirname, '..', 'test-results', `v1115${EN ? '-en' : ''}${DARK ? '-dark' : ''}${W !== 390 ? `-${W}` : ''}`);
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

/** The garage of the notes: a job without a plate, an expense on credit with its photo, one typed days later, the owner's own money, a scan. */
async function seed(page) {
  return page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { ensureSeed } = await import('/src/services/seed.ts');
    const { setOpeningBalances, addIncome } = await import('/src/services/ledger.ts');
    const { saveOwner } = await import('/src/services/finance.ts');
    const { addExpense, quickInvoice, addPayment } = await import('/src/services/money.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { saveScannerPrefs } = await import('/src/services/scanDiags.ts');
    const { dubaiDate, shiftDay } = await import('/src/domain/dates.ts');
    await ensureSeed();
    await setOpeningBalances(50_000, 0);
    await (await import('/src/testGarage.ts')).addOwnerCategory();
    await saveOwner({ name: 'Oscar', categories: ['c_oscar'] });
    const today = dubaiDate();
    const before = shiftDay(today, -3) < `${today.slice(0, 7)}-01` ? today : shiftDay(today, -3);
    const cat = async (code) => (await db.expenseCategories.where('code').equals(code).first()).id;
    const car = (o) => ({ name: 'Omar Haddad', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true, ...o });
    // №129, №130: a car with no plate and no photo of its own (its model's example shown)
    const bare = await checkIn(car({ plate: { emirate: 'DXB', code: '', number: '' }, make: 'Toyota', model: 'Camry' }));
    // №133: a scan of a car with an open job
    const vin = 'JN1AB0000AB000001';
    const scanned = await checkIn(car({ plate: { emirate: 'DXB', code: 'R', number: '40711' }, make: 'Nissan', model: 'Altima', name: 'Sami Noor', phone: '050 111 7711', vin }));
    await saveScannerPrefs({ unit: 'km', notify: false });
    const now = new Date();
    await db.scanDiags.put({
      id: 'sd_v1115', key: 'sn:1:v1115', hash: 'b'.repeat(64), vid: 1, sn: '1', startedRaw: 'today', startedAt: new Date(now.getTime() - 60_000).toISOString(), receivedAt: now.toISOString(), firstReceivedAt: now.toISOString(), vin,
      vehicle: { make: 'NISSAN', model: 'ALTIMA', mileage: '64639' }, vinInfo: null, systems: [{ id: 1, name: 'Engine', nameId: 'ECM' }], dtcs: [{ id: 1, systemId: 1, code: 'P0300', description: 'Misfire', status: 'CRNT' }],
    });
    // №134: an invoice, expenses, the owner's money in and back
    const paid = await checkIn(car({ plate: { emirate: 'DXB', code: 'C', number: '51820' }, make: 'Kia', model: 'Sportage', name: 'Hala Yusuf', phone: '050 111 7722' }));
    await addItem(paid.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGE', qty: 1, unitPriceFils: 400_000 });
    await quickInvoice(paid.id);
    await addPayment(paid.id, { kind: 'payment', method: 'cash', amountFils: 420_000 });
    await addIncome({ category: 'c_oscar', amountFils: 800_000, method: 'cash' });
    await addExpense({ date: today, categoryId: await cat('rent'), amountFils: 150_000, vatFils: 0, method: 'cash', vendor: 'Al Quoz Yard', note: 'Rent', overLimitComment: 'test' });
    // №132: on credit, its paper photographed
    const c = document.createElement('canvas');
    c.width = 900;
    c.height = 1200;
    const g = c.getContext('2d');
    g.fillStyle = '#8a7f72';
    g.fillRect(0, 0, 900, 1200);
    g.fillStyle = '#fff';
    g.fillRect(90, 110, 720, 980);
    g.fillStyle = '#222';
    g.font = 'bold 44px Arial';
    g.fillText('NOOR SPARE PARTS', 140, 210);
    g.font = '30px Arial';
    ['1  WATER PUMP      210.00', '2  THERMOSTAT       90.00', 'VAT 5%              15.00', 'TOTAL              315.00'].forEach((s, i) => g.fillText(s, 140, 320 + i * 70));
    const receipt = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
    const credit = await addExpense({ date: today, categoryId: await cat('parts'), amountFils: 31_500, vatFils: 1_500, method: 'credit', vendor: 'Noor Spare Parts', note: 'Pump', owedTo: { kind: 'new', name: 'Rashid' }, receipt });
    // (money out that is no expense of the month: it is in the list of all money out, not in the profit)
    const { addCashMovement } = await import('/src/services/money.ts');
    await addCashMovement({ direction: 'out', amountFils: 6_000, reason: 'other', note: 'Lent for a day' });
    // №136: an expense of an earlier day, typed now
    const late = await addExpense({ date: before, categoryId: await cat('other'), amountFils: 7_500, vatFils: 0, method: 'cash', vendor: 'Taxi', note: 'Backdated', overLimitComment: 'test' });
    return { bare: bare.id, scanned: scanned.id, credit: credit.id, late: { id: late.id, at: late.createdAt, date: before }, today };
  });
}

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what, more) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}${ok || more === undefined ? '' : ` ${JSON.stringify(more)}`}`);
    if (!ok) errors.push(what);
  };
  const PHONE = { viewport: { width: W, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };
  const DESK = { viewport: { width: 1440, height: 900 } };

  const run = async (name, opts) => {
    const phone = name === 'phone';
    const ctx = await browser.newContext({ locale: EN ? 'en-US' : 'ru-RU', timezoneId: 'Asia/Dubai', colorScheme: DARK ? 'dark' : 'light', ...opts });
    await ctx.addInitScript(
      ({ EN, DARK }) => {
        localStorage.setItem('mygarage.feedback', '0');
        localStorage.setItem('mygarage.zamVoice', '0');
        localStorage.setItem('mygarage.zamSound', '0');
        localStorage.setItem('mygarage.lang', EN ? 'en' : 'ru');
        localStorage.setItem('mygarage.scheme', DARK ? 'dark' : 'light');
      },
      { EN, DARK },
    );
    const page = await ctx.newPage();
    page.setDefaultTimeout(10_000);
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text()) && errors.push(`${name}: ${m.text().slice(0, 200)}`));
    await page.goto(BASE);
    await page.waitForTimeout(800);
    const ids = await seed(page);
    const top = (sel) => page.locator(phone ? `.screen[data-role="top"] ${sel}` : sel);
    const sheet = () => page.locator('.mantine-Modal-content').last();
    const go = async (hash) => {
      await page.goto(BASE + '#/');
      await page.waitForTimeout(150);
      await page.goto(BASE + hash);
      await page.waitForTimeout(700);
    };
    const shot = (n) => page.screenshot({ path: path.join(OUT, `${name}-${n}.png`) });
    /** Words or figures past the screen's edge, or past their own box. */
    const spills = () =>
      page.evaluate(() => {
        const W = document.documentElement.clientWidth;
        return [...document.querySelectorAll('button, p, span, li, a')]
          .filter((e) => e.offsetParent && !e.closest('.chip-row, .fade-row, .scroll-tabs, [inert], .screen[data-role="under"]') && e.children.length === 0 && (e.textContent || '').trim())
          .filter((e) => {
            const r = e.getBoundingClientRect();
            return r.width && (r.right > W + 1 || r.left < -1);
          })
          .map((e) => e.textContent.slice(0, 40));
      });

    const notes = {
      /* ---------- the model's example photo ---------- */
      async 129() {
        await go(`#/orders/${ids.bare}`);
        const cover = top('.job-cover[data-stock]').first();
        await cover.waitFor();
        await page.waitForTimeout(500);
        await shot('129-1-job');
        const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 1200 }).catch(() => null), page.mouse.click(...(await cover.boundingBox().then((b) => [b.x + b.width / 2, b.y + b.height / 2])))]);
        check(!chooser, `${name} №129: a tap in the middle of the example photo — no camera`);
        await page.locator('.viewer').waitFor();
        await page.waitForTimeout(500);
        const v = await page.evaluate(() => {
          const img = document.querySelector('.viewer .viewer-img');
          return { src: img?.getAttribute('src'), w: img?.getBoundingClientRect().width, share: document.querySelectorAll('.viewer :is([aria-label="Поделиться"], [aria-label="Share"], [aria-label="Сохранить"], [aria-label="Save"])').length, text: document.querySelector('.viewer .viewer-bottom')?.textContent };
        });
        check(/cars\/toyota-camry\.jpg/.test(v.src || '') && v.w > (phone ? W * 0.9 : 500), `${name} №129: the model's photo across the screen`, v);
        check(v.share === 0 && /Пример фото модели|Example photo/.test(v.text || ''), `${name} №129: said to be an example, not shared`, v);
        await shot('129-2-viewer');
        const [cam] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.viewer').getByRole('button', { name: EN ? 'Take a photo' : 'Снять' }).click()]);
        check(!!cam, `${name} №129: the camera from there`);
        await page.keyboard.press('Escape');
        await page.locator('.viewer').waitFor({ state: 'detached' });
        const take = cover.locator('.job-cover-take');
        const b = await take.boundingBox();
        check(!phone || (b.width >= 44 && b.height >= 44), `${name} №129: the camera button is 44 pt`, b);
        const [own] = await Promise.all([page.waitForEvent('filechooser'), take.click()]);
        check(!!own, `${name} №129: the corner — the camera at once`);
      },
      /* ---------- a photo added later: its plate ---------- */
      async 130() {
        await go(`#/orders/${ids.bare}`);
        await top('.job-cover').first().waitFor();
        // A plate as Dubai's look, on a dark car: read by the phone's own reader.
        const png = await page.evaluate(async () => {
          const c = document.createElement('canvas');
          c.width = 1600;
          c.height = 1000;
          const g = c.getContext('2d');
          g.fillStyle = '#2b3138';
          g.fillRect(0, 0, 1600, 1000);
          g.fillStyle = '#f6f6f4';
          g.fillRect(350, 430, 900, 200);
          g.fillStyle = '#111';
          g.font = 'bold 170px Arial';
          g.fillText('N', 390, 592);
          g.fillText('38472', 660, 592);
          g.font = 'bold 34px Arial';
          g.fillText('DUBAI', 540, 470);
          return c.toDataURL('image/jpeg', 0.92).split(',')[1];
        });
        const plate = () => page.evaluate(async (id) => (await import('/src/db/db.ts')).db.orders.get(id).then(async (o) => (await (await import('/src/db/db.ts')).db.vehicles.get(o.vehicleId)).plate), ids.bare);
        const [chooser] = await Promise.all([page.waitForEvent('filechooser'), top('.job-cover-take').first().click()]);
        await chooser.setFiles({ name: 'car.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(png, 'base64') });
        await page.locator('[data-plate-sheet]').waitFor({ timeout: 45_000 });
        await page.waitForTimeout(700);
        const f = await page.evaluate(() => {
          const s = document.querySelector('[data-plate-sheet]');
          return { number: s.querySelectorAll('input')[1]?.value, code: s.querySelectorAll('input')[0]?.value, state: s.querySelector('.car-shot')?.dataset.state };
        });
        check(f.number === '38472', `${name} №130: the plate read off the photo opens beside it, filled in`, f);
        check((await plate()).number === '', `${name} №130: nothing written before a person looks`);
        await shot('130-1-sheet');
        await page.locator('[data-plate-save]').click();
        await page.locator('[data-plate-sheet]').waitFor({ state: 'detached' });
        await page.waitForTimeout(300);
        check((await plate()).number === '38472', `${name} №130: «Сохранить» — in the car's card`, await plate());
        await shot('130-2-saved');
        await page.locator('.undo-toast .undo-btn').first().click();
        await page.waitForTimeout(500);
        check((await plate()).number === '', `${name} №130: «Отменить» — off again`);
        // …and by a tap on «Без номера»: the photo and the plate again
        await top('[data-add-plate]').first().click();
        await page.locator('[data-plate-sheet] .car-shot').waitFor({ timeout: 45_000 });
        await page.waitForTimeout(600);
        // A plate another car has: said, with the way to it, not saved.
        await page.locator('[data-plate-sheet] input').nth(0).fill('R');
        await page.locator('[data-plate-sheet] input').nth(1).fill('40711');
        await page.locator('[data-plate-taken]').waitFor();
        check(await page.locator('[data-plate-save]').isDisabled(), `${name} №130: another car's plate is not taken`);
        await shot('130-3-taken');
        check((await spills()).length === 0, `${name} №130: nothing past the edge`, await spills());
        await page.keyboard.press('Escape');
        await page.waitForTimeout(400);
        // Taken from the photo's full screen: that closes, the plate opens on the job.
        await top('.job-cover').first().click({ position: { x: 20, y: 20 } });
        await page.locator('.viewer').waitFor();
        await page.waitForTimeout(400);
        const [again] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.viewer').getByRole('button', { name: /Переснять|Retake/ }).click()]);
        await again.setFiles({ name: 'car2.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(png, 'base64') });
        await page.locator('[data-plate-sheet]').waitFor({ timeout: 45_000 });
        check((await page.locator('.viewer').count()) === 0, `${name} №130: a photo taken from the full screen — the plate opens on the job, not behind it`);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(500);
        check((await page.locator('[data-plate-sheet]').count()) === 0, `${name} №130: closed — stays closed`);
        // Gone to the board before it is read: the message goes back to the job, the plate opens there.
        const [third] = await Promise.all([page.waitForEvent('filechooser'), (await top('.job-cover').first().click({ position: { x: 20, y: 20 } }), await page.locator('.viewer').waitFor(), await page.waitForTimeout(400), page.locator('.viewer').getByRole('button', { name: /Переснять|Retake/ }).click())]);
        await third.setFiles({ name: 'car3.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(png, 'base64') });
        await page.locator('.viewer').waitFor({ state: 'detached' });
        await page.evaluate(() => (location.hash = '#/clients'));
        const look = page.locator('.undo-toast .undo-btn').filter({ hasText: /Открыть|Open/ }).last();
        await look.waitFor({ timeout: 45_000 });
        check((await page.locator('[data-plate-sheet]').count()) === 0, `${name} №130: on another screen — only a message`);
        await shot('130-4-message');
        await look.click();
        await page.locator('[data-plate-sheet]').waitFor({ timeout: 10_000 });
        check(/orders/.test(page.url()), `${name} №130: «Открыть» — the job, the plate on it`, page.url());
        await page.waitForTimeout(500);
        // …a digit typed and «Сохранить» at once: every digit is there
        await page.locator('[data-plate-sheet] input').nth(1).click();
        await page.locator('[data-plate-sheet] input').nth(1).fill('');
        await page.keyboard.type('90817', { delay: 8 });
        await page.keyboard.press('Enter');
        await page.locator('[data-plate-sheet]').waitFor({ state: 'detached' });
        check((await plate()).number === '90817', `${name} №130: typed and saved at once — whole`, await plate());
      },
      /* ---------- the order to a shop ---------- */
      async 131() {
        const text = await page.evaluate(async () => (await import('/src/domain/supplierOrder.ts')).supplierOrderText({ title: 'Toyota Camry 2018', number: 512 }, [{ name: 'WATER PUMP', qty: 1, costFils: 21000 }], { by: 'deliver' }, undefined, { sum: 22050, vat: 1050 }));
        check(!text.includes('?') && /Please deliver to the garage\.\nThank you!$/.test(text.trim()), `${name} №131: the order asks nothing`, text);
      },
      /* ---------- the invoice on a debt ---------- */
      async 132() {
        await go('#/money?tab=debts&side=owe');
        await page.waitForTimeout(600);
        const rashid = page.getByText('Rashid', { exact: false }).locator('visible=true').first();
        await rashid.click();
        await page.waitForTimeout(600);
        if (!(await page.locator('[data-credit-left]').count())) await page.getByText('Noor Spare Parts', { exact: false }).locator('visible=true').last().click();
        await page.locator('[data-credit-left]').waitFor();
        await page.waitForTimeout(700);
        const tiles = sheet().locator('.strip-tile img');
        const pay = await sheet().locator('[data-pay-credit]').boundingBox();
        check(pay && pay.y + pay.height <= page.viewportSize().height, `${name} №132: the button that pays is in reach`, pay);
        check((await tiles.count()) >= 1, `${name} №132: the invoice's photo on the debt's sheet`);
        check(/·\s\d\d:\d\d:\d\d/.test(await sheet().locator('[data-entry-written]').innerText()), `${name} №132: when it was written down`);
        await shot('132-1-sheet');
        await sheet().locator('.strip-tile').first().click();
        await page.locator('.viewer .viewer-img').waitFor();
        await page.waitForTimeout(500);
        await shot('132-2-photo');
        check(true, `${name} №132: a tap — whole screen`);
        await page.keyboard.press('Escape');
        await page.locator('.viewer').waitFor({ state: 'detached' });
        check(await page.locator('[data-credit-left]').isVisible(), `${name} №132: the debt stays open under it`);
        check((await spills()).length === 0, `${name} №132: nothing past the edge`, await spills());
      },
      /* ---------- the scanner's mileage ---------- */
      async 133() {
        await page.evaluate(async () => (await import('/src/services/scanDiags.ts')).settleScanDiags());
        const km = await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.orders.get(id)).mileageKm, ids.scanned);
        check(km === 64639, `${name} №133: the mileage is on the job by itself`, km);
        await go('#/diagnostics/sd_v1115');
        await page.waitForTimeout(700);
        const text = await page.evaluate(() => document.body.innerText);
        check(!/Записать пробег|Write mileage/.test(text), `${name} №133: nothing asked`);
        check(/64\s639 (км · в заказе|km · on the job)/.test(text), `${name} №133: the job's mileage said`);
        await shot('133-diagnostic');
        await go(`#/orders/${ids.scanned}${phone ? '?tab=car' : ''}`);
        const row = top('.odo-chip').first();
        await row.waitFor();
        await page.waitForTimeout(400);
        // (v1.148: on the phone — a mark on the car: its number with the scanner's symbol, the words for a screen reader)
        const said = `${await row.innerText()} ${await row.getAttribute('aria-label')}`;
        check(/64\s639.*(сканер|scanner)/s.test(said), `${name} №133: on the job — said to be the scanner's`, said);
        await shot('133-job');
      },
      /* ---------- the net profit ---------- */
      async 134() {
        await go('#/money/tracker');
        await page.locator('[data-fin-profit]').waitFor();
        await page.waitForTimeout(500);
        const said = await page.evaluate(() => ({
          fils: Number(document.querySelector('[data-fin-profit]').dataset.finProfit),
          result: Number(document.querySelector('[data-fin-profit]').dataset.finResult),
          sum: document.querySelector('.fin-profit-sum').textContent,
          rows: [...document.querySelectorAll('[data-fin-profit-row]')].map((r) => [r.dataset.finProfitRow, r.querySelector('.fin-profit-fils').textContent]),
          top: document.querySelector('[data-fin-profit]').getBoundingClientRect().top < (document.querySelector('[data-fin-kpis], [data-fin-rest]')?.getBoundingClientRect().top ?? 0) + 1,
        }));
        // 4,200 invoiced; 1,500 rent, 315 on credit, 75 taxi — the garage's own (v1.116: off the result, not off the profit); the owner's 8,000 is not earned.
        check(said.fils === 420_000 && said.result === 420_000 - 150_000 - 31_500 - 7_500, `${name} №134: the invoice, less every expense in the result, without the owner's money`, said);
        check(said.top && said.rows.some(([k]) => k === 'invoices') && said.rows.some(([k]) => k === 'general') && !said.rows.some(([k]) => k === 'other'), `${name} №134: first on the page, what it is made of`, said);
        await shot('134-1-tracker');
        check((await spills()).length === 0, `${name} №134: nothing past the edge`, await spills());
        // (v1.162: what it is made of — folded on a phone.)
        const why = page.locator('[data-fin-why-open][aria-expanded="false"]');
        if (await why.count()) await why.click();
        await page.waitForTimeout(400);
        await page.locator('[data-fin-profit-row="invoices"]').click();
        await page.locator('[data-fin-invoices]').waitFor();
        await page.waitForTimeout(500);
        const listed0 = Number(await page.locator('[data-fin-invoices-sum]').getAttribute('data-fin-invoices-sum'));
        check(listed0 === said.fils, `${name} №134: «Инвойсы» — their list, the same figure`, [listed0, said.fils]);
        await shot('134-2-invoices');
        await go('#/money/tracker');
        await page.locator('[data-fin-profit-row="general"]').click();
        await page.locator('[data-fin-expenses]').waitFor();
        await page.waitForTimeout(300);
        const listed = await page.locator('[data-fin-expenses] .fin-total b').innerText();
        const row = said.rows.find(([k]) => k === 'general')[1];
        check(listed.replace(/[^\d.,]/g, '') === row.replace(/[^\d.,]/g, ''), `${name} №134: «Общие расходы» — their list, the same figure`, [listed, row]);
        await shot('134-3-expenses');
        await page.locator('[data-fin-method="all"]').click();
        await page.waitForTimeout(300);
        check((await page.locator('[data-fin-expenses] .fin-total b').innerText()) !== listed && (await page.locator('[data-fin-of][data-active="true"]').count()) === 0, `${name} №134: «Все» — all money out`);
      },
      /* ---------- what to check — folded ---------- */
      async 135() {
        // (v1.162: on a phone — on «Сверка», its row at the end of the overview.)
        await go('#/money/tracker?tab=count');
        const st = page.locator('[data-fin-status]').first();
        await st.waitFor();
        await page.waitForTimeout(400);
        const closed = await st.boundingBox();
        check(closed.height <= 60, `${name} №135: one quiet line`, closed);
        const color = await st.locator('.fin-status-cash').evaluate((e) => getComputedStyle(e).color);
        const grey = await page.evaluate(() => {
          const d = document.createElement('span');
          d.style.color = 'var(--app-label-2)';
          document.querySelector('.fin').append(d);
          const c = getComputedStyle(d).color;
          d.remove();
          return c;
        });
        check(color === grey, `${name} №135: grey, not orange`, [color, grey]);
        await st.locator('[data-fin-checks-open]').click();
        await page.waitForTimeout(450);
        check((await st.boundingBox()).height > closed.height + 20 && (await st.locator('[data-fin-checks] li').count()) > 0, `${name} №135: a tap — the list`);
        await shot('135-open');
        await st.locator('[data-fin-checks-open]').click();
        await page.waitForTimeout(450);
        check(Math.abs((await st.boundingBox()).height - closed.height) <= 1, `${name} №135: and away again`);
      },
      /* ---------- when it was written down ---------- */
      async 136() {
        await go(`#/money/tracker?p=day&d=${ids.late.date}&tab=days&op=${encodeURIComponent(`expense:${ids.late.id}`)}`);
        await page.locator('[data-fin-op]').waitFor();
        await page.waitForTimeout(500);
        const at = await page.locator('[data-fin-op] [data-written-at]').getAttribute('data-written-at');
        const words = await page.locator('[data-fin-op] [data-written-at]').innerText();
        check(at === ids.late.at && /\d\d\/\d\d\/\d{4} · \d\d:\d\d:\d\d/.test(words), `${name} №136: the moment it was typed, to the second`, [at, words]);
        if (ids.late.date !== ids.today) check(/задним числом|backdated/.test(words), `${name} №136: said to be of an earlier day`, words);
        check(!/время не записано|time not recorded/.test(await page.locator('[data-fin-op]').innerText()), `${name} №136: no «time not recorded»`);
        await shot('136-1-tracker');
        await page.locator('[data-fin-record]').click();
        await page.locator('[data-entry-written] [data-written-at]').waitFor();
        await page.waitForTimeout(500);
        await shot('136-2-record');
        await page.evaluate(async (id) => (await import('/src/services/entries.ts')).updateEntry({ source: 'expense', id }, { amountFils: 8_000 }), ids.late.id);
        await page.waitForTimeout(500);
        check((await page.locator('[data-entry-written] [data-written-at]').getAttribute('data-written-at')) === ids.late.at, `${name} №136: a change does not move it`);
      },
    };
    for (const [n, fn] of Object.entries(notes)) {
      if (ONLY.length && !ONLY.includes(n)) continue;
      try {
        await fn();
      } catch (e) {
        check(false, `${name} №${n}: ${e.message.split('\n')[0]}`);
        await shot(`${n}-failed`);
      }
    }
    await ctx.close();
  };
  await Promise.all([['phone', PHONE], ['desk', DESK]].filter(([n]) => !process.env.WHERE || process.env.WHERE === n).map(([n, o]) => run(n, o)));
  await browser.close();
  console.log(errors.length ? `FAILED ${errors.length}\n${errors.join('\n')}` : 'v1.115 e2e: all ok');
  process.exit(errors.length ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
