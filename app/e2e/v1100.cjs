const fs = require('fs');
const path = require('path');
const { launch } = require('./v1671.cjs');

/*
 * v1.100 — замечания владельца №95–№96 (19/12):
 *  №96 — «создать справа от истории ещё одну вкладку расходы… такой список уже есть по кнопке авто… с инвойсами… с удобным
 *        просмотром»: a car with two visits; this job's expense with a receipt (its positions), the old visit's expense with a
 *        receipt, the car's own expense and an income — the job's third tab «Расходы»: the sums, the row of receipts (a tap — the
 *        whole-screen view, swiped through, «Расход» opens the entry), the visits (this job first), a row's photo — the view, the row —
 *        the entry's sheet, «Расход» linked to the job.
 *  №95 — «при нажатии на эту кнопку [«Поставщик» в карточке чата] сразу открылась карточка поставщика»: a supplier's chat → its
 *        card → «Поставщик» — the supplier's own card, not the list of suppliers.
 * A phone 390×844 with touch and a PC 1440×900. Every name made up. Shots — test-results/v1100/.
 *
 * Usage: BASE_URL=http://localhost:5173/ node e2e/v1100.cjs   (DARK=1 — the dark theme: shots only, under its own names)
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1100');
const DARK = !!process.env.DARK;
fs.mkdirSync(OUT, { recursive: true });

async function seed(page) {
  return page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { createCustomer, createVehicle } = await import('/src/services/customers.ts');
    const { createOrder } = await import('/src/services/orders.ts');
    const { addExpense } = await import('/src/services/money.ts');
    const { addIncome } = await import('/src/services/ledger.ts');
    const { saveSupplier } = await import('/src/services/parts.ts');
    const paper = async (title, rows) => {
      const c = document.createElement('canvas');
      c.width = 600;
      c.height = 800;
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, 600, 800);
      g.fillStyle = '#111';
      g.font = 'bold 30px sans-serif';
      g.fillText(title, 40, 70);
      g.font = '24px sans-serif';
      rows.forEach((s, i) => g.fillText(s, 40, 150 + i * 50));
      return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
    };
    const person = await createCustomer({ name: 'Rami Test', phone: '+971501110096', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    const car = await createVehicle(person.id, { plate: { emirate: 'DXB', code: 'Q', number: '11096' }, make: 'Nissan', model: 'Pathfinder' });
    const day = (back) => new Date(Date.now() + 4 * 3600_000 - back * 86_400_000).toISOString().slice(0, 10);
    const old = await createOrder({ customerId: person.id, vehicleId: car.id, complaint: '', arrivedNow: true, day: day(40) });
    const job = await createOrder({ customerId: person.id, vehicleId: car.id, complaint: '', arrivedNow: true });
    const parts = (await db.expenseCategories.where('code').equals('parts').first()).id;
    const link = (o) => ({ orderId: o.id, vehicleId: car.id, customerId: person.id });
    const pads = await addExpense({
      date: day(0),
      categoryId: parts,
      amountFils: 34650,
      vatFils: 1650,
      method: 'card',
      vendor: 'Desert Test Parts LLC',
      note: '#9601',
      lines: [
        { name: 'TIMING CHAIN GUIDE', qty: 1 },
        { name: 'TENSIONER', qty: 2 },
      ],
      receipt: await paper('DESERT TEST PARTS LLC', ['TAX INVOICE 9601', 'TIMING CHAIN GUIDE 1 x 150.00', 'TENSIONER 2 x 90.00', 'TOTAL AED 346.50']),
      ...link(job),
    });
    const oldOne = await addExpense({ date: day(40), categoryId: parts, amountFils: 12000, vatFils: 0, method: 'cash', vendor: 'Old Test Shop', note: 'filter', receipt: await paper('OLD TEST SHOP', ['OIL FILTER 1 x 120.00']), ...link(old) });
    const carOnly = await addExpense({ date: day(3), categoryId: parts, amountFils: 4000, vatFils: 0, method: 'cash', note: 'wiper blades', vehicleId: car.id, customerId: person.id });
    const got = await addIncome({ date: day(0), category: 'other', amountFils: 5000, method: 'cash', note: 'Recovery test', ...link(job) });
    const sup = await saveSupplier({ name: 'Mirage Test Auto Parts', phone: '+971509960095', makes: ['Nissan'] });
    return { job: job.id, number: job.number, old: old.number, pads: pads.id, oldOne: oldOne.id, carOnly: carOnly.id, got: got.id, sup: sup.id };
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
      await ctx.addInitScript((dark) => {
        localStorage.setItem('mygarage.feedback', '0');
        localStorage.setItem('mygarage.scheme', dark ? 'dark' : 'light');
      }, DARK);
      const page = await ctx.newPage();
      page.setDefaultNavigationTimeout(180000);
      page.on('pageerror', (e) => errors.push(`${view} page: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`${view} console: ${m.text()}`));
      const shot = (name) => page.screenshot({ path: `${OUT}/${view}${DARK ? '-dark' : ''}-${name}.png` });
      const top = (sel) => page.locator(phone ? `.screen[data-role="top"] ${sel}` : sel);
      const sheet = () => page.locator('.mantine-Modal-content').last();
      const tap = (loc) => (phone ? loc.tap() : loc.click());
      const closeSheet = async () => {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(700);
      };
      await page.goto(BASE + '#/');
      await page.waitForSelector('.nav-bar, .tab-bar, [data-tabbar], .desk-side', { timeout: 60000 });
      const s = await seed(page);

      // ---- №96: the job's «Расходы» tab
      await page.goto(BASE + `#/orders/${s.job}`);
      const tabs = top('.job-tabs .scroll-tabs > button');
      await tabs.first().waitFor({ timeout: 60000 });
      await page.waitForTimeout(800);
      const names = (await tabs.allInnerTexts()).map((x) => x.trim());
      check(names.join('|') === (phone ? 'Заказ|Машина|История|Расходы' : 'Заказ|История|Расходы'), `${view}: the job's tabs — ${names.join(' · ')}`);
      await tap(tabs.last());
      const tab = top('[data-job-money]');
      await tab.waitFor({ timeout: 20000 });
      await page.waitForTimeout(1200);
      check(/tab=expenses/.test(page.url()), `${view}: the address keeps the tab (${page.url().split('#')[1]})`);
      const text = await tab.innerText();
      check(/Этот заказ/.test(text) && /346[.,]50/.test(text), `${view}: «Этот заказ» — 346.50`);
      check(/Вся машина/.test(text) && /506[.,]50/.test(text), `${view}: «Вся машина» — 346.50 + 120.00 + 40.00 = 506.50`);
      const visits = await tab.locator('[data-job-money-visit]').evaluateAll((els) => els.map((el) => el.getAttribute('data-job-money-visit')));
      check(visits[0] === 'here' && visits.length === 3 && visits[2] === 'car', `${view}: the visits — this job first, the car's own last (${visits.join(', ')})`);
      check(new RegExp(`№${s.old}`).test(text), `${view}: the old visit is named by its number №${s.old}`);
      check(/TIMING CHAIN GUIDE · TENSIONER ×2/.test(text), `${view}: the receipt's positions under its row`);
      check(/Recovery test/.test(text) && /\+50[.,]00/.test(text), `${view}: the income — on this job, +50.00`);
      const tiles = tab.locator('[data-job-money-papers] .strip-tile');
      check((await tiles.count()) === 2, `${view}: «Чеки и инвойсы» — 2 photos (${await tiles.count()})`);
      await shot('1-tab');
      // the last row is reachable above «＋» (a phone) — scrolled to the end
      await tab.locator('.list-row').last().scrollIntoViewIfNeeded();
      await page.waitForTimeout(400);
      await shot('1b-end');
      if (phone) {
        const last = await tab.locator('.list-row').last().boundingBox();
        const plus = await page.locator('.tab-plus').first().boundingBox().catch(() => null);
        check(!plus || !last || last.y + last.height <= plus.y + 4 || (await page.evaluate(() => { const sc = document.querySelector('.screen[data-role="top"] .screen-scroll'); return sc ? sc.scrollHeight - sc.scrollTop - sc.clientHeight : 0; })) < 2, `${view}: the last row is not under «＋» once scrolled to the end`);
      }
      // the row of receipts → the whole screen, swiped through, each says what it is
      await tap(tiles.first());
      await page.locator('.viewer').waitFor({ timeout: 10000 });
      await page.waitForTimeout(800);
      const vText = await page.locator('.viewer').innerText();
      check(/Desert Test Parts/.test(vText) && /346[.,]50/.test(vText), `${view}: the view says whose receipt (${vText.split('\n').slice(0, 2).join(' / ')})`);
      check((await page.locator('[data-scan-print]').count()) + (await page.locator('[data-job-money-entry]').count()) >= 1, `${view}: the view — «Расход» (and «Печать» of a paper)`);
      await shot('2-view');
      await page.locator('[data-job-money-entry]').first().click();
      await sheet().waitFor({ timeout: 10000 });
      await page.waitForTimeout(800);
      const eText = await sheet().innerText();
      check(/Desert Test Parts/.test(eText) && /TIMING CHAIN GUIDE/.test(eText), `${view}: «Расход» in the view opens the expense's sheet`);
      check((await page.locator('.viewer').count()) === 0, `${view}: the view closed under the sheet`);
      await closeSheet();
      // a row's photo — the view; the row — its sheet
      const row = (words) => tab.locator('.list-row').filter({ hasText: words }).first();
      await tap(row('Old Test Shop').locator('[data-job-money-pic]'));
      await page.locator('.viewer').waitFor({ timeout: 10000 });
      await page.waitForTimeout(600);
      check(/Old Test Shop/.test(await page.locator('.viewer').innerText()), `${view}: the old visit's receipt — its photo on a tap`);
      check((await page.locator('.mantine-Modal-content').count()) === 0, `${view}: the photo's tap does not open the row's sheet`);
      await page.keyboard.press('Escape');
      await page.locator('.viewer').waitFor({ state: 'detached', timeout: 10000 }).catch(() => undefined);
      await page.waitForTimeout(600);
      await tap(row('wiper blades'));
      await sheet().waitFor({ timeout: 10000 });
      await page.waitForTimeout(600);
      check(/40[.,]00/.test(await sheet().innerText()), `${view}: the car's own expense — its sheet`);
      await closeSheet();
      // «Расход» linked to this job
      await tap(tab.locator('[data-job-money-add="out"]'));
      await sheet().waitFor({ timeout: 10000 });
      await page.waitForTimeout(800);
      check(new RegExp(`№${s.number}`).test(await sheet().innerText()), `${view}: «Расход» — linked to the job №${s.number}`);
      await shot('3-add');
      await closeSheet();
      await page.locator('.mantine-Modal-content').first().waitFor({ state: 'detached', timeout: 10000 }).catch(() => undefined);

      // ---- №95: the chat's card → «Поставщик» — the supplier's own card
      const CHAT = '971509960095@c.us';
      await page.evaluate(async (CHAT) => {
        const wa = await import('/src/services/whatsapp.ts');
        const t = Date.now() - 600_000;
        const last = { id: 'false_x_95', t, me: false, type: 'chat', text: 'available', ack: 0 };
        const chat = { id: CHAT, name: 'Mirage Test Auto Parts', group: false, phone: '971509960095', unread: 0, t, archived: false, pinned: false, muted: false, self: false, last };
        wa.setWaTransport(async (p) => {
          if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 1, unread: 0 };
          if (p === 'chats') return { chats: [chat], total: 1, unread: 0 };
          if (p === 'messages') return { messages: [last], more: false };
          return {};
        }, () => '');
        await wa.refreshWa();
        await wa.loadChats(true);
      }, CHAT);
      await page.goto(BASE + `#/whatsapp/chat/${encodeURIComponent(CHAT)}`);
      const head = top('[data-wa-head]').first();
      await head.waitFor({ timeout: 30000 });
      await page.waitForTimeout(800);
      await tap(head);
      const tile = page.locator('[data-wa-info="supplier"]').first();
      await tile.waitFor({ timeout: 10000 });
      await page.waitForTimeout(500);
      await shot('4-chat-card');
      await tap(tile);
      await page.waitForTimeout(1200);
      const card = sheet();
      await card.waitFor({ timeout: 10000 });
      const values = await card.locator('input').evaluateAll((els) => els.map((el) => el.value).join(' | '));
      const cText = await card.innerText();
      check(/Mirage Test Auto Parts/.test(values) && /Поставщик/.test(cText), `${view}: «Поставщик» opens the supplier's card (${cText.split('\n')[0]})`);
      check(!/#\/parts/.test(page.url()), `${view}: stays in the chat, not the list of suppliers (${page.url().split('#')[1]})`);
      await shot('5-supplier-card');
      await closeSheet();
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
