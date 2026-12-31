const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.54 — the status audit 05/12, packages С6–С8 (a phone 390×844 with touch and a PC 1440×900; every name and number is made up):
 * - С6: the customer in one line — «Должен 600 · с октября · просрочен 20 д · Hiace у нас — В работе» on the customer's card, a found
 *   customer and the head of their chat;
 * - С7: money paid before the invoice said («Оплачено · Осталось»); an invoice cancelled by a credit note named («Инвойс … отменён —
 *   выписать новый»);
 * - С8: a part sent back to its seller from its sheet, said on its line «возвращена поставщику» and in «Запчасти → Возвраты»; «Смета» on
 *   the board's card only with a priced line.
 * Screenshots — test-results/v154/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5181/ node e2e/v154.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v154');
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
    const { checkIn } = await import(window.__url('services/orders.ts'));
    const { createCustomer } = await import(window.__url('services/customers.ts'));
    const { addItem } = await import(window.__url('services/estimate.ts'));
    const { approveAll, leaveOnDebt, amendInvoice, syncStage } = await import(window.__url('services/flow.ts'));
    const { quickInvoice, addPayment } = await import(window.__url('services/money.ts'));
    const { saveSupplier, setProcurement } = await import(window.__url('services/parts.ts'));
    const sig = new Blob(['sig'], { type: 'image/png' });
    // A company on account: October gone and owing (past the 15th of November), one car here in work.
    const fleet = await createCustomer({ name: 'Fleet Desk', phone: '050 777 5400', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'company', companyName: 'LINE FLEET LLC' });
    for (const [number, model, day] of [['54001', 'Coaster', '2026-10-20'], ['54002', 'Rosa', '2026-10-22']]) {
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'M', number }, make: 'Toyota', model, customerId: fleet.id, name: '', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true, day });
      await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'SERVICE', unitPriceFils: 30000, vatRateBp: 0 });
      await quickInvoice(o.id, { day });
      await leaveOnDebt(o.id, { amountFils: 30000, dueDate: '2026-10-30', signature: sig });
    }
    const here = await checkIn({ plate: { emirate: 'DXB', code: 'M', number: '54003' }, make: 'Toyota', model: 'Hiace', customerId: fleet.id, name: '', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });
    await addItem(here.id, { kind: 'labor', block: 'A', titleEn: 'BRAKE SERVICE', unitPriceFils: 20000 });
    await syncStage(here.id);
    // A person: a part from a seller and its work, agreed; paid before the invoice.
    const seller = await saveSupplier({ name: 'LINE TEST PARTS', phone: '+971501115401' });
    const pre = await checkIn({ plate: { emirate: 'DXB', code: 'N', number: '54004' }, make: 'Nissan', model: 'Patrol', name: 'Omar Prepay', phone: '050 777 5404', docLanguage: 'en', complaint: 'Brakes', arrivedNow: true });
    const pads = await addItem(pre.id, { kind: 'part', block: 'A', titleEn: 'BRAKE PADS', unitPriceFils: 40000 });
    await setProcurement(pads.id, { status: 'needed', supplierId: seller.id, costPriceFils: 25000 });
    await addItem(pre.id, { kind: 'labor', block: 'A', titleEn: 'BRAKE PADS REPLACEMENT', unitPriceFils: 20000 });
    await approveAll(pre.id);
    await addPayment(pre.id, { kind: 'prepayment', method: 'cash', amountFils: 10000 });
    // A person: invoiced, then the invoice changed — a credit note and no new one yet.
    const cn = await checkIn({ plate: { emirate: 'DXB', code: 'N', number: '54005' }, make: 'Kia', model: 'Sportage', name: 'Sara Credit', phone: '050 777 5405', docLanguage: 'en', complaint: '', arrivedNow: true });
    await addItem(cn.id, { kind: 'labor', block: 'A', titleEn: 'AC SERVICE', unitPriceFils: 25000 });
    await approveAll(cn.id);
    const inv = await quickInvoice(cn.id);
    await amendInvoice(cn.id);
    // A job of lines without a price: no «Смета» on its card.
    const bare = await checkIn({ plate: { emirate: 'DXB', code: 'N', number: '54006' }, make: 'Mazda', model: 'CX-5', name: 'Bare Lines', phone: '050 777 5406', docLanguage: 'en', complaint: '', arrivedNow: true });
    await addItem(bare.id, { kind: 'part', block: 'A', titleEn: 'AIR FILTER', unitPriceFils: 0 });
    return { fleet: fleet.id, pre: pre.id, pads: pads.id, cn: cn.id, invNumber: inv.number, bare: bare.id };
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
      await ctx.addInitScript(() => {
        localStorage.setItem('mygarage.feedback', '0');
        window.__url = (name) => performance.getEntriesByType('resource').map((x) => x.name).filter((n) => new RegExp(`/src/${name}(\\?|$)`).test(n)).pop() ?? `/src/${name}`;
      });
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${view} page: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket/.test(m.text()) && errors.push(`${view} console: ${m.text()}`));
      const shot = (name) => page.screenshot({ path: `${OUT}/${view}-${name}.png` });
      const top = (sel) => page.locator(phone ? `.screen[data-role="top"] ${sel}` : sel);
      const tap = (loc) => (phone ? loc.tap() : loc.click());
      const ids = await seed(page);

      // С6: the customer's card.
      await page.goto(`${BASE}#/customers/${ids.fleet}`);
      // (v1.149: the debt is a row of its own with «Принять», the car in the garage — the card on top)
      const line = top('[data-customer-owes]').first();
      await line.waitFor({ timeout: 15000 });
      await page.waitForTimeout(500);
      const words = await line.innerText();
      check(/Должен\s600/.test(words) && /октябрь/.test(words) && /просрочен \d+ д/.test(words), `${view}: the card — what they owe, since when, overdue (${words.replace(/\s+/g, ' ')})`);
      const now = await top('[data-customer-now]').first().innerText();
      check(/Hiace/.test(now) && /В работе/.test(now), `${view}: the card — their car here and what we wait for`);
      await shot('customer');

      // С6: the search — a customer found says their line.
      await page.goto(`${BASE}#/search`);
      const q = top('input:not([type="file"]):visible').first();
      await q.waitFor();
      await q.fill('LINE FLEET');
      const found = top('.list-row').filter({ hasText: 'LINE FLEET LLC' }).first();
      await found.waitFor({ timeout: 15000 });
      await found.locator('[data-customer-line]').first().waitFor({ timeout: 15000 });
      check(/Должен 600/.test(await found.innerText()), `${view}: the search — the customer's line under them`);
      await shot('search');

      // С6: the head of their chat (the server played: WhatsApp ready, their chat).
      await page.evaluate(async () => {
        const wa = await import(window.__url('services/whatsapp.ts'));
        const t = Date.now() - 600_000;
        const chat = { id: '971507775400@c.us', name: 'Fleet Desk', group: false, phone: '971507775400', unread: 0, t, archived: false, pinned: false, muted: false, self: false, last: { id: 'false_x_1', t, me: false, type: 'chat', text: 'ok', ack: 0 } };
        wa.setWaTransport(async (p) => {
          if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 1, unread: 0 };
          if (p === 'chats') return { chats: [chat], total: 1, unread: 0 };
          if (p === 'messages') return { messages: [{ ...chat.last, chat: chat.id }] };
          return {};
        }, () => '');
        await wa.refreshWa();
        await wa.loadChats(true);
      });
      await page.goto(`${BASE}#/whatsapp/chat/${encodeURIComponent('971507775400@c.us')}`);
      const head = page.locator('.wa-head-line').first();
      await page.waitForFunction(() => /Должен/.test(document.querySelector('.wa-head-line')?.textContent ?? ''), null, { timeout: 15000 }).catch(() => {});
      check(/Должен 600/.test((await head.innerText().catch(() => '')) || ''), `${view}: the head of their chat — their line (${(await head.innerText().catch(() => '')).replace(/\s+/g, ' ')})`);
      await shot('chat-head');

      // С7: paid before the invoice.
      await page.goto(`${BASE}#/orders/${ids.pre}`);
      await top('[data-job-status]').waitFor();
      await page.waitForTimeout(700);
      const paidRow = top('.list-row').filter({ has: page.locator('[data-prepaid]') });
      const leftRow = top('.list-row').filter({ has: page.locator('[data-prepaid-left]') });
      check((await paidRow.count()) === 1 && /100/.test(await paidRow.innerText()), `${view}: «Оплачено 100» before the invoice`);
      check((await leftRow.count()) === 1 && /530/.test(await leftRow.innerText()), `${view}: «Осталось 530» (630 with VAT less 100)`);
      await paidRow.scrollIntoViewIfNeeded();
      await shot('prepaid');

      // С8: the part sent back to its seller — from its sheet.
      await tap(top('.list-row').filter({ has: page.locator(`[data-line="${ids.pads}"]`) }).first());
      const sheet = page.locator('.mantine-Modal-content').last();
      await sheet.locator('[data-line-return]').waitFor({ timeout: 10000 }).catch(async (e) => {
        await shot('fail-return');
        console.log('sheet:', (await sheet.innerText().catch(() => '')).replace(/s+/g, ' ').slice(0, 300));
        throw e;
      });
      check((await sheet.locator('[data-line-return]').count()) === 1, `${view}: «Возврат поставщику» in the part's sheet`);
      await tap(sheet.locator('[data-line-return]'));
      const form = page.locator('[data-supplier-return]');
      await form.waitFor();
      await form.locator('input').first().fill('Wrong size');
      // a person types the reason: the second tap on the same spot right after the first is the double tap the app drops (tapGuard)
      await page.waitForTimeout(800);
      await shot('return-form');
      await tap(form.locator('[data-create-return]'));
      await page.waitForTimeout(900);
      const note = top('[data-part-note="returned"]');
      await note.first().waitFor({ timeout: 10000 }).catch(async (e) => {
        await shot('fail-returned');
        console.log('returns:', await page.evaluate(async () => (await import(window.__url('db/db.ts'))).db.supplierReturns.count()));
        throw e;
      });
      check(/возвращена поставщику/.test(await note.first().innerText()), `${view}: the line — «возвращена поставщику»`);
      await page.goto(`${BASE}#/parts?tab=returns`);
      await page.waitForTimeout(900);
      check(/BRAKE PADS/.test(await top('.list-row').first().innerText().catch(() => '')), `${view}: «Запчасти → Возвраты» — the same part`);
      await shot('returns');

      // С7: the invoice cancelled by a credit note, no new one.
      await page.goto(`${BASE}#/orders/${ids.cn}`);
      const cancelled = top('[data-invoice-cancelled]');
      await cancelled.waitFor({ timeout: 10000 });
      check(new RegExp(`${ids.invNumber.replace(/[-]/g, '\\-')}.*отменён — выписать новый`).test(await cancelled.innerText()), `${view}: «Инвойс ${ids.invNumber}-… отменён — выписать новый» (${await cancelled.innerText()})`);
      await cancelled.scrollIntoViewIfNeeded();
      await shot('cancelled');

      // С8: «Смета» on the board's card only with a priced line.
      if (phone) {
        await page.goto(`${BASE}#/`);
        // the paper's button is on the large cards («Вид» → «Крупно»); the compact rows have none
        await page.evaluate(async () => (await import(window.__url('ui/boardView.ts'))).setBoardView({ size: 'large' }));
        await page.waitForTimeout(1200);
        const card = (name) => top('.job-card').filter({ hasText: name }).first();
        await card('CX-5').waitFor({ timeout: 15000 });
        check((await card('CX-5').locator('.job-card-doc').count()) === 0, 'phone: no «Смета» on a card of lines without a price');
        check((await card('Patrol').locator('.job-card-doc').count()) === 1, 'phone: «Смета» on a card with priced lines');
        await shot('board');
      }
      await ctx.close();
    }
  } catch (e) {
    errors.push(String(e.stack || e));
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log(`\n${errors.length} problem(s):\n- ${errors.join('\n- ')}`);
    process.exit(1);
  }
  console.log('\nall ok');
})();
