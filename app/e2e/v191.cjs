const fs = require('fs');
const path = require('path');
const { launch } = require('./v1671.cjs');

/*
 * v1.91 — the owner's notes of 17/12:
 *  №78 «добавить для авто компании, в группу клиента смету… файл сметы тоже чтобы можно было сразу»: a company's job, «＋» →
 *      «Группе клиента» — «Проверить и отправить» holds the words, the photo and the quote's PDF (seen before it goes; nothing goes).
 *  №79 «добавить тут печать пдф квитанции, для подтверждения что я получил деньги»: a debt payment's sheet — «Квитанция» opens its
 *      receipt in the PDF viewer.
 * (№77 — the photo, not the scan, in the tiles — `node e2e/v167.cjs`.) A phone 390×844 with touch and a PC 1440×900; the WhatsApp
 * server is played in the page; every name made up. Shots — test-results/v191/.
 *
 * Usage: BASE_URL=http://localhost:5173/ node e2e/v191.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v191');
fs.mkdirSync(OUT, { recursive: true });

const GROUP = { chat: '120363000000091001@g.us', name: 'Fleet Test — cars' };

async function seed(page) {
  return page.evaluate(async (group) => {
    const { createCustomer, createVehicle } = await import(window.__url('services/customers.ts'));
    const { createOrder } = await import(window.__url('services/orders.ts'));
    const { addItem } = await import(window.__url('services/estimate.ts'));
    const { quickInvoice } = await import(window.__url('services/money.ts'));
    const { leaveOnDebt } = await import(window.__url('services/flow.ts'));
    const { addDebtPayment } = await import(window.__url('services/debts.ts'));
    const { setCustomerGroup } = await import(window.__url('services/waAuto.ts'));
    const fleet = await createCustomer({ name: 'Rami Test', companyName: 'FLEET TEST LLC', phone: '+971501110191', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'company' });
    await setCustomerGroup(fleet.id, group);
    const car = async (number) => createVehicle(fleet.id, { plate: { emirate: 'DXB', code: 'H', number }, make: 'Toyota', model: 'Hilux' });
    // At the garage now, priced: the quote goes to the group with the words.
    const here = await createOrder({ customerId: fleet.id, vehicleId: (await car('91001')).id, complaint: '', arrivedNow: true });
    await addItem(here.id, { kind: 'part', block: 'A', titleEn: 'REAR LIGHT', unitPriceFils: 18900 });
    // Gone on credit, then 377 AED of it paid.
    const gone = await createOrder({ customerId: fleet.id, vehicleId: (await car('91002')).id, complaint: '', arrivedNow: true });
    await addItem(gone.id, { kind: 'labor', block: 'A', titleEn: 'SERVICE', unitPriceFils: 60000, vatRateBp: 0 });
    await quickInvoice(gone.id);
    await leaveOnDebt(gone.id, { amountFils: 60000, dueDate: '2026-12-31', signature: new Blob(['sig'], { type: 'image/png' }) });
    const { income } = await addDebtPayment({ customerId: fleet.id, amountFils: 37700, method: 'cash' });
    return { here: here.id, gone: gone.id, income: income.id };
  }, GROUP);
}

/** The garage's WhatsApp, played: ready, the company's group among its chats. */
const playWa = (page) =>
  page.evaluate(async (group) => {
    const wa = await import(window.__url('services/whatsapp.ts'));
    const t = Date.now() - 600_000;
    const chat = { id: group.chat, name: group.name, group: true, phone: '', unread: 0, t, archived: false, pinned: false, muted: false, self: false, last: { id: 'false_x_1', t, me: false, type: 'chat', text: 'ok', ack: 0 } };
    wa.setWaTransport(async (p) => {
      if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 1, unread: 0 };
      if (p === 'chats') return { chats: [chat], total: 1, unread: 0 };
      if (p === 'messages') return { messages: [] };
      if (p === 'outbox') return { items: [] };
      return {};
    }, () => '');
    await wa.refreshWa();
    await wa.loadChats(true);
  }, GROUP);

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
      await ctx.addInitScript(() => {
        localStorage.setItem('mygarage.feedback', '0');
        window.__url = (name) => performance.getEntriesByType('resource').map((x) => x.name).filter((n) => new RegExp(`/src/${name}(\\?|$)`).test(n)).pop() ?? `/src/${name}`;
      });
      const page = await ctx.newPage();
      page.setDefaultNavigationTimeout(180000);
      page.on('pageerror', (e) => errors.push(`${view} page: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket/.test(m.text()) && errors.push(`${view} console: ${m.text()}`));
      const shot = (name) => page.screenshot({ path: `${OUT}/${view}-${name}.png` });
      const top = (sel) => page.locator(phone ? `.screen[data-role="top"] ${sel}` : sel);
      const sheet = () => page.locator('.mantine-Modal-content').last();
      const tap = (loc) => (phone ? loc.tap() : loc.click());
      await page.goto(BASE + '#/');
      await page.waitForSelector('.nav-bar, .tab-bar, [data-tabbar], .desk-side', { timeout: 60000 });
      const s = await seed(page);
      await playWa(page);

      // №78: a company's job — «＋» (a phone's) → «Группе клиента»: the words, the photo and the quote.
      if (phone) {
        await page.goto(BASE + `#/orders/${s.here}`);
        await top('.list-row').first().waitFor({ timeout: 30000 });
        await page.waitForTimeout(800);
        // (v1.108: a tap adds a line; the job's sendings — held, here a right click)
        await page.locator('.tab-plus').click({ button: 'right' });
        const item = page.locator('.quick-item[data-quick="toClient"]');
        await item.waitFor({ timeout: 10000 });
        await page.waitForTimeout(400);
        await shot('1-quick');
        await item.tap();
        const card = page.locator('[data-wa-ask^="client:hand:"]').first();
        await card.waitFor({ timeout: 20000 });
        await page.waitForTimeout(800);
        const file = card.locator('[data-wa-ask-file]');
        check((await file.count()) === 1 && /Quotation/i.test(await file.innerText()), `the customer's group: the quote's PDF beside the words (${(await file.allInnerTexts()).join(' | ')})`);
        check(/group|групп/i.test(await card.locator('[data-wa-ask-to]').innerText()), 'to the group');
        const words = await card.locator('textarea').first().inputValue().catch(() => '');
        check(!/AED|189/.test(words), 'the words still without prices');
        await shot('2-to-group');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(600);
      }

      // №79: the debt payment's sheet — «Квитанция» → its PDF.
      await page.goto(BASE + '#/money');
      await page.waitForTimeout(1500);
      const row = page.locator(phone ? '.screen[data-role="top"] .list-row' : 'tr:not(.dt-group), .list-row', { hasText: '377' }).first();
      await row.waitFor({ timeout: 20000 });
      await tap(row);
      await sheet().waitFor({ timeout: 10000 });
      const btn = sheet().locator('[data-debt-receipt]');
      await btn.waitFor({ timeout: 10000 });
      check(await btn.isVisible(), `${view}: «Квитанция» in the debt payment's sheet`);
      await page.waitForTimeout(500);
      await shot('3-debt-sheet');
      await tap(btn);
      await page.locator('.pdfv .pdfv-page canvas').first().waitFor({ timeout: 30000 });
      await page.waitForTimeout(1200);
      check(await page.locator('.pdfv').isVisible(), `${view}: the receipt in the PDF viewer`);
      await shot('4-debt-receipt');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
      await ctx.close();
    }
  } catch (e) {
    errors.push(`script: ${e.message}`);
    console.log(e);
  } finally {
    await browser.close();
  }
  console.log(errors.length ? `\n${errors.length} problem(s):\n${errors.join('\n')}` : '\nall good');
  process.exit(errors.length ? 1 : 0);
})();
