const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.128 (the owner's note №149): «Платежи → Мы должны», one creditor paid off in full: each payment says what it paid for, what was
 * bought on credit in these days, and one PDF of it with the invoices — opened, sent by a tap. Everything is made up; the garage's
 * server is played in the page.
 *
 * Usage: BASE_URL=http://localhost:5181/ node e2e/v1128.cjs   W=390 H=844  WHERE=phone|desk  SCHEME=light|dark  LANG_UI=ru|en  OUT=<folder>
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = process.env.OUT || path.join(__dirname, '..', 'test-results', 'v1128');
fs.mkdirSync(OUT, { recursive: true });
const desk = process.env.WHERE === 'desk';
const W = Number(process.env.W || (desk ? 1440 : 390));
const H = Number(process.env.H || (desk ? 900 : 844));
const SCHEME = process.env.SCHEME || 'light';
const L = process.env.LANG_UI || 'ru';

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

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what, info) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}${ok || info === undefined ? '' : ' ' + JSON.stringify(info)}`);
    if (!ok) errors.push(what);
  };
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, isMobile: !desk, hasTouch: !desk, locale: 'ru-RU', colorScheme: SCHEME, acceptDownloads: true });
  await ctx.addInitScript(
    ([s, l]) => {
      localStorage.setItem('mygarage.feedback', '0');
      localStorage.setItem('mygarage.scheme', s);
      localStorage.setItem('mygarage.lang', l);
    },
    [SCHEME, L],
  );
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text()) && errors.push(`console: ${m.text().slice(0, 200)}`));
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (name) => page.screenshot({ path: `${OUT}/${desk ? 'desk' : W}-${SCHEME}-${L}-${name}.png` });
  const press = (loc) => (desk ? loc.click() : loc.tap());
  const until = async (fn) => {
    for (let k = 0; k < 60; k++) {
      if (await fn()) return true;
      await wait(200);
    }
    return false;
  };
  try {
    await page.goto(BASE + '#/');
    await wait(1200);
    const ids = await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const { ensureSeed } = await import('/src/services/seed.ts');
      const { setWaTransport, refreshWa } = await import('/src/services/whatsapp.ts');
      const { checkIn } = await import('/src/services/orders.ts');
      const { addExpense } = await import('/src/services/money.ts');
      const { payCredit, loadCreditors, paySupplier } = await import('/src/services/debts.ts');
      const { saveWaAuto } = await import('/src/services/waAuto.ts');
      const { dubaiDate } = await import('/src/domain/dates.ts');
      await ensureSeed();
      await db.settings.update('main', { cashStartFils: 500000 });
      window.__sent = [];
      setWaTransport(async (p, init) => {
        if (p === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' } };
        if (p === 'chats') return { chats: [], total: 0, unread: 0 };
        if (p === 'messages') return { messages: [], more: false };
        if (p === 'number') return { ok: true, chat: 'x@c.us' };
        if (p === 'send' || p === 'file') {
          const chat = p === 'send' ? init.body.chat : init.query.chat;
          window.__sent.push({ p, chat, text: p === 'send' ? init.body.text : (init.query.caption ?? ''), name: init.query?.name, type: init.file?.type, size: init.file?.size });
          return { ok: true, msg: { id: `true_${chat}_${window.__sent.length}`, chat, me: true, t: Date.now(), type: 'document', text: window.__sent.at(-1).text, ack: 1 } };
        }
        return {};
      });
      await refreshWa();
      await saveWaAuto('boss', { to: { chat: '971501230000@c.us', name: 'Omar' }, on: false });
      const parts = (await db.expenseCategories.where('code').equals('parts').first()).id;
      /** An invoice of its own, drawn here: its number, its shop, its positions. */
      const paper = (no, shop, rows) => {
        const c = document.createElement('canvas');
        c.width = 1000;
        c.height = 1414;
        const x = c.getContext('2d');
        x.fillStyle = '#fff';
        x.fillRect(0, 0, 1000, 1414);
        x.fillStyle = '#111';
        x.font = 'bold 44px sans-serif';
        x.fillText(shop, 70, 120);
        x.font = '34px sans-serif';
        x.fillText('TAX INVOICE ' + no, 70, 190);
        rows.forEach((r, i) => x.fillText(`${i + 1}.  ${r}`, 70, 320 + i * 60));
        return new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.9));
      };
      const job = async (number, make, model, name) => checkIn({ plate: { emirate: 'DXB', code: 'B', number }, make, model, year: 2019, docLanguage: 'en', complaint: '', arrivedNow: true, name, phone: '050 1191' + number.slice(-3) });
      const o1 = await job('11901', 'Toyota', 'Camry', 'Ahmed Saleh');
      const o2 = await job('11902', 'Nissan', 'Patrol', 'Yusuf Karimov');
      const to = { kind: 'new', name: 'Test Payer', phone: '+971500000119' };
      const today = dubaiDate();
      const buy = async (date, fils, vendor, note, lines, more = {}) => (await addExpense({ date, categoryId: parts, amountFils: fils, vatFils: lines ? Math.round(fils / 21) : 0, method: 'credit', vendor, note, ...(lines ? { lines, receipt: await paper(note, vendor, lines.map((l) => l.name)) } : {}), owedTo: to, ...more })).id;
      // (this month's days, whatever today is)
      const hose = await buy(today, 14700, 'Star Spares Trading', '#5550101', [{ name: 'AC HOSE FRONT', qty: 1, unitFils: 10000 }, { name: 'O-RING', qty: 2, unitFils: 2000 }], { orderId: o1.id });
      const pump = await buy(today, 16800, 'Moon Motors', '#90317', [{ name: 'OIL PUMP', qty: 1, unitFils: 16000 }], { orderId: o2.id });
      await buy(today, 3500, 'Desert Gas', 'gas for two cylinders', undefined, { orderId: o1.id });
      await buy(today, 21000, 'Star Spares Trading', 'side mirror');
      await payCredit(hose, { amountFils: 14700, method: 'cash', date: today });
      await payCredit(pump, { amountFils: 14500, method: 'card', date: today });
      const c = (await loadCreditors()).creditors.find((x) => x.name === 'Test Payer');
      await new Promise((r) => setTimeout(r, 50));
      await paySupplier(c.credits.map((d) => d.expense.id), { amountFils: 26800, method: 'cash', date: today });
      // Another one, still owed.
      await buy(today, 9900, 'Al Noor', 'belt', undefined, { owedTo: { kind: 'new', name: 'Second Payer', phone: '+971500000120' } });
      return { key: c.key, hose, pump };
    });

    // 1. Everyone: a payment says what for.
    await page.goto(BASE + '#/money/payments?side=owe');
    await page.locator('[data-pays-owner]:visible').first().waitFor({ timeout: 20000 });
    await wait(600);
    await shot('1-all');
    const all = await page.locator('body').innerText();
    check(/OIL PUMP/.test(all) && /AC HOSE FRONT \+1/.test(all), 'everyone: each payment says what it was for');
    check((await page.locator('[data-pays-paper]:visible').count()) === 0, 'no PDF until one is picked');

    // 2. One, paid off in full.
    await press(page.locator('[data-pays-owner]:visible').filter({ hasText: 'Test Payer' }));
    await page.locator('[data-pays-bought]:visible').waitFor({ timeout: 10000 });
    await wait(600);
    await shot('2-one');
    const list = await page.locator('[data-pays-bought]:visible').innerText();
    check((await page.locator('[data-pays-bought]:visible').getAttribute('data-pays-bought')) === '4', 'his four purchases');
    for (const s of ['560.00', 'side mirror', 'gas for two cylinders', '#90317', 'Moon Motors', 'Toyota Camry', '11902', '168.00']) check(list.includes(s), 'the purchases say ' + s, list);
    const over = await page.evaluate(() => {
      const W = document.documentElement.clientWidth;
      return [...document.querySelectorAll('[data-pays-bought] *, [data-pays-paper]')].filter((e) => e.getBoundingClientRect().width && (e.getBoundingClientRect().right > W + 1 || e.getBoundingClientRect().left < -1)).length;
    });
    check(over === 0, 'nothing sticks out', over);
    await page.locator('[data-pays-list-title]:visible').evaluate((e) => e.scrollIntoView({ block: 'start' }));
    await wait(400);
    await shot('3-payments');
    // a purchase opens its operation, the invoice in it
    const row = desk ? page.locator('[data-pays-bought]:visible tr[data-row]').filter({ hasText: 'OIL PUMP' }) : page.locator(`[data-pays-purchase="${ids.pump}"]:visible`);
    await row.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await wait(300);
    await press(row);
    const op = page.locator('.mantine-Modal-content:visible');
    await op.waitFor({ timeout: 8000 });
    await op.locator('.strip-tile img, .strip-row img').first().waitFor({ timeout: 8000 });
    await wait(600);
    await shot('4-purchase');
    check(/168\.00/.test(await op.innerText()), 'a purchase opens its operation with the invoice');
    await page.keyboard.press('Escape');
    await op.waitFor({ state: 'hidden', timeout: 8000 });

    // 3. The PDF.
    await wait(400);
    const button = page.locator('[data-pays-paper]:visible');
    await button.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await wait(300);
    await press(button);
    const sheet = page.locator('.mantine-Modal-content').filter({ has: page.locator('[data-owe-sheet]') });
    await sheet.waitFor({ timeout: 8000 });
    check(await until(async () => (await sheet.locator('[data-owe-pdf]:not([disabled]):not([data-loading])').count()) === 1), 'the PDF is made');
    await wait(500);
    await shot('5-sheet');
    const text = await sheet.locator('[data-owe-text]').inputValue();
    check(/Bought on credit: Test Payer/.test(text) && /Bought 560\.00 · paid 560\.00 · left 0\.00/.test(text) && !/[а-яё]/i.test(text), 'the message — in English, the sums said', text);
    check((await sheet.locator('[data-owe-no-invoice]').count()) === 2, 'two purchases without an invoice ask for it');
    await press(sheet.locator('[data-owe-pdf]'));
    await page.locator('.pdfv canvas').first().waitFor({ timeout: 30000 });
    await wait(1200);
    await shot('6-viewer');
    await page.keyboard.press('Escape');
    await wait(700);
    if (!(await sheet.isVisible())) await press(button);
    await sheet.locator('[data-owe-wa]:not([disabled])').waitFor({ timeout: 20000 });
    check((await page.evaluate(() => window.__sent.length)) === 0, 'nothing went by itself');
    await press(sheet.locator('[data-owe-wa]'));
    check(await until(() => page.evaluate(() => window.__sent.length > 0)), 'sent to the owner’s chat by a tap');
    const sent = await page.evaluate(() => window.__sent);
    check(sent.length === 1 && sent[0].p === 'file' && /^Purchases on credit - Test Payer - .*\.pdf$/.test(sent[0].name), 'one file, under its name', sent);
    const b64 = await page.evaluate(async (key) => {
      const { owePdf } = await import('/src/services/owePaper.ts');
      const { periodRange } = await import('/src/domain/account.ts');
      const { dubaiDate } = await import('/src/domain/dates.ts');
      const f = await owePdf({ key, period: { ...periodRange('month', {}, dubaiDate()), by: 'invoice' } });
      const bytes = new Uint8Array(await f.blob.arrayBuffer());
      let raw = '';
      for (let i = 0; i < bytes.length; i += 0x8000) raw += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(raw);
    }, ids.key);
    fs.writeFileSync(`${OUT}/paper.pdf`, Buffer.from(b64, 'base64'));

    // 4. By payment date; the customers' side — as it was.
    await wait(600);
    await press(page.locator('.payment-controls:visible button').filter({ hasText: L === 'ru' ? 'По оплатам' : 'By payment date' }));
    await wait(700);
    check((await page.locator('[data-pays-bought="4"]:visible').count()) === 1, 'by payment date — the same four');
    await press(page.locator('.payment-controls:visible button').filter({ hasText: L === 'ru' ? 'Нам должны' : 'Owed to us' }));
    await wait(700);
    check((await page.locator('[data-pays-bought]:visible, [data-pays-paper]:visible').count()) === 0, 'the customers’ side has none of it');
  } catch (e) {
    errors.push(String(e).slice(0, 700));
    await shot('fail');
  }
  await browser.close();
  console.log(errors.length ? `FAILED\n${errors.join('\n')}` : 'ALL OK');
  process.exit(errors.length ? 1 : 0);
})();
