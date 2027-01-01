const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.141: where a money that came in went — tapping a plus shows what went since and what is left, gives the PDF for the garage's owner
 * (the plus, each minus with what was left after it, what is still not paid for this car, every receipt), sends it by a tap. Everything
 * is made up; the garage's server is played in the page.
 *
 * Usage: the dev server started afresh, then: BASE_URL=http://localhost:5182/ node e2e/v1141.cjs
 *   W=390 H=844  WHERE=phone|desk  SCHEME=light|dark  LANG_UI=ru|en  OUT=<folder>
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = process.env.OUT || path.join(__dirname, '..', 'test-results', 'v1141');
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
      const { addExpense, addPayment, addIncome } = await import('/src/services/money.ts');
      const { saveWaAuto } = await import('/src/services/waAuto.ts');
      const { dubaiDate, shiftDay } = await import('/src/domain/dates.ts');
      await ensureSeed();
      await db.settings.update('main', { cashStartFils: 1150 });
      window.__sent = [];
      setWaTransport(async (p, init) => {
        if (p === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' } };
        if (p === 'chats') return { chats: [], total: 0, unread: 0 };
        if (p === 'messages') return { messages: [], more: false };
        if (p === 'number') return { ok: true, chat: 'x@c.us' };
        if (p === 'send' || p === 'file') {
          const chat = p === 'send' ? init.body.chat : init.query.chat;
          window.__sent.push({ p, chat, text: p === 'send' ? init.body.text : (init.query.caption ?? ''), name: init.query?.name });
          return { ok: true, msg: { id: `true_${chat}_${window.__sent.length}`, chat, me: true, t: Date.now(), type: 'document', text: window.__sent.at(-1).text, ack: 1 } };
        }
        return {};
      });
      await refreshWa();
      await saveWaAuto('boss', { to: { chat: '971501230000@c.us', name: 'Omar' }, on: false });
      const cat = async (code) => (await db.expenseCategories.where('code').equals(code).first())?.id;
      const parts = await cat('parts');
      const day = (n) => shiftDay(dubaiDate(), n);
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
      const pay = await addPayment(o1.id, { kind: 'prepayment', method: 'cash', amountFils: 310000, date: day(-3) });
      const card = await addPayment(o2.id, { kind: 'prepayment', method: 'card', amountFils: 45000, date: day(-3) });
      const buy = async (n, fils, vendor, no, rows, more = {}) => (await addExpense({ date: day(n), categoryId: parts, amountFils: fils, vatFils: 0, method: 'cash', vendor, note: no, lines: rows.map((name) => ({ name, qty: 1 })), receipt: await paper(no, vendor, rows), ...more })).id;
      await buy(-3, 81500, 'Star Spares Trading', '#5550101', ['FRONT BUMPER ASSY', 'BUMPER CLIP SET'], { orderId: o1.id });
      await buy(-2, 64000, 'Moon Motors', '#90317', ['RADIATOR'], { orderId: o1.id, method: 'credit' });
      const bare = await buy(-2, 37500, 'Star Spares Trading', '#5550113', ['OIL PUMP', 'GASKET'], { orderId: o2.id, receipt: undefined });
      for (let i = 0; i < 12; i++) await buy(-1, 4100 + i * 1300, i % 3 ? 'Al Noor Al Jadeed Auto Spare Parts and Accessories Trading Company LLC' : 'Moon Motors', '#77' + (100 + i), ['SUSPENSION BUSHING FRONT LOWER CONTROL ARM ' + (i + 1)], { orderId: i % 2 ? o2.id : undefined });
      await addPayment(o2.id, { kind: 'prepayment', method: 'cash', amountFils: 20000, date: day(-1) });
      return { pay: pay.id, card: card.id, bare };
    });

    // 1. The plus in the book: a tap — its card.
    const month = await page.evaluate(async () => { const d = await import('/src/domain/dates.ts'); return d.shiftDay(d.dubaiDate(), -3).slice(0, 7); });
    await page.goto(BASE + '#/money?tab=ledger&month=' + month); // (the 1st–3rd of a month: three days ago is the month before)
    await wait(1800);
    /** A line of the book, found by its car (the search is by number, name, note). */
    const line = async (sum) => {
      const box = page.locator('input[placeholder]').filter({ visible: true }).first();
      await box.fill('11901');
      await wait(1200);
      return page.locator('[data-entry], .ledger-row, .list-row, tr').filter({ hasText: sum }).filter({ visible: true }).first();
    };
    const plus = await line('3,100');
    await plus.waitFor({ timeout: 15000 });
    await plus.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await wait(300);
    await press(plus);
    const block = page.locator('[data-money-trail="ready"]').filter({ visible: true }).first();
    await block.waitFor({ timeout: 10000 });
    await wait(700);
    await shot('1-plus');
    await press(block.locator('[data-trail-row-open]')); // v1.163: one row, unfolded by a tap
    await block.locator('[data-trail-figures]').waitFor();
    await wait(600);
    await shot('1a-plus-open');
    const fig = await block.locator('[data-trail-figures]').evaluate((e) => ({ out: +e.dataset.out, left: +e.dataset.left }));
    const cash = await page.evaluate(async () => (await (await import('/src/services/ledger.ts')).loadLedger()).cash);
    check(fig.left === cash && fig.out > 0, 'what is left is the cash box', { fig, cash });
    const boxes = await block.locator('button').evaluateAll((l) => l.map((e) => ({ h: Math.round(e.getBoundingClientRect().height), over: [...e.querySelectorAll('span')].some((s) => s.scrollWidth > s.clientWidth + 1 && getComputedStyle(s).display !== 'inline') })));
    check(boxes.length >= 2 && boxes.every((b) => !b.over && b.h >= (desk ? 30 : 44)), 'its row, the report: words whole', boxes);

    // 2. The PDF straight from the card.
    await press(page.locator('[data-entry-more]').filter({ visible: true }).last());
    await press(page.locator('[data-entry-menu] [data-trail-pdf]'));
    await page.locator('.pdfv canvas').first().waitFor({ timeout: 40000 });
    await wait(1200);
    await shot('2-viewer');
    await page.keyboard.press('Escape');
    await wait(700);

    // 3. The sheet for the owner.
    await press(block.locator('[data-trail-open]'));
    const sheet = page.locator('.mantine-Modal-content').filter({ has: page.locator('[data-trail-sheet]') });
    await sheet.waitFor({ timeout: 8000 });
    const made = () => until(async () => (await sheet.locator('[data-trail-openpdf]:not([disabled]):not([data-loading])').count()) === 1);
    check(await made(), 'the PDF is made');
    await wait(500);
    await shot('3-sheet');
    const text = await sheet.locator('[data-trail-text]').inputValue();
    check(/Received 3,100\.00 AED/.test(text) && /This car — 815\.00/.test(text) && /Still not paid for this car[^\n]*640\.00/.test(text) && !/[а-яё]/i.test(text), 'the message — in English', text);
    const missing = await sheet.locator('[data-trail-no-receipt]').evaluateAll((l) => l.map((e) => e.getAttribute('data-trail-row')));
    check(missing.join() === `expense:${ids.bare}`, 'the purchase without its receipt is named', missing);
    const pdf = await page.evaluate(async (id) => {
      const { trailPdf } = await import('/src/services/moneyTrail.ts');
      const { loadPdfjs } = await import('/src/services/pdfText.ts');
      const pdfjs = await loadPdfjs();
      const out = [];
      for (const ref of [id.pay, id.card]) {
        const f = await trailPdf({ source: 'payment', id: ref });
        const bytes = new Uint8Array(await f.blob.arrayBuffer());
        let raw = '';
        for (let i = 0; i < bytes.length; i += 0x8000) raw += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
        const text = [];
        for (let i = 1; i <= doc.numPages; i++) text.push((await (await doc.getPage(i)).getTextContent()).items.map((x) => x.str).join(' '));
        out.push({ b64: btoa(raw), text });
      }
      return out;
    }, ids);
    pdf.forEach((p, i) => fs.writeFileSync(`${OUT}/${['cash', 'card'][i]}.pdf`, Buffer.from(p.b64, 'base64')));
    const all = pdf[0].text.join(' ');
    check(pdf[0].text.filter((x) => /Receipts and invoices/.test(x)).length === 14, 'every receipt on its page', pdf[0].text.map((x) => x.slice(0, 40)));
    check(/Still not paid for this car/.test(all) && !/[а-яё]|no receipt|moneyTrail\./i.test(all), 'the PDF — English, no word of what is missing');
    check(/not the bank balance/.test(pdf[1].text[0]), 'by card — not the bank’s balance');

    // 4. Its photo added right here — the file is made again.
    await sheet.locator('[data-trail-no-receipt] input[type="file"]').first().setInputFiles(path.join(__dirname, 'fixtures', 'car.jpg'));
    check(await until(async () => (await sheet.locator('[data-trail-no-receipt]').count()) === 0), 'the photo added in the sheet — nothing left to check');
    check(await made(), 'the PDF is made again');
    await wait(500);
    await sheet.locator('[data-trail-checks]').evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await wait(300);
    await shot('4-ready');

    // Written on another device meanwhile: the figures, the message (the greeting above it stays) and the file follow.
    const box = sheet.locator('[data-trail-text]');
    await box.fill('Good morning!\n\n' + (await box.inputValue()));
    await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const { addExpense } = await import('/src/services/money.ts');
      const { dubaiDate } = await import('/src/domain/dates.ts');
      const fuel = (await db.expenseCategories.toArray()).find((c) => c.code !== 'parts' && c.code !== 'salaries' && c.code !== 'debts');
      await addExpense({ date: dubaiDate(), categoryId: fuel.id, amountFils: 7150, vatFils: 0, method: 'cash', vendor: 'Test Fuel' });
    });
    check(await until(async () => /Left in cash: 700\.00/.test(await box.inputValue())), 'an expense from elsewhere — the message says it', await box.inputValue());
    check((await box.inputValue()).startsWith('Good morning!') && (await box.inputValue()).split('Received').length === 2, 'the greeting stays, the words are not doubled');
    check(await made(), 'and the file is made again');
    await box.fill('My own words');
    await press(sheet.locator('.day-pill input, .day-pill button').first());
    await wait(700);
    await shot('5-day');
    await page.keyboard.press('Escape');
    await wait(500);

    // 5. To the owner — only by the tap.
    check((await page.evaluate(() => window.__sent.length)) === 0, 'nothing went by itself');
    await press(sheet.locator('[data-trail-wa]:not([disabled])'));
    check(await until(() => page.evaluate(() => window.__sent.length > 0)), 'sent to the owner’s chat');
    const sent = await page.evaluate(() => window.__sent);
    check(sent.length === 1 && sent[0].p === 'file' && sent[0].chat === '971501230000@c.us' && /^Where the money went - .*\.pdf$/.test(sent[0].name) && sent[0].text === 'My own words', 'one file with the words', sent);
    check(await until(async () => !(await sheet.isVisible())), 'the sheet closes');

    // Deleted on another device while its sheet is open: said, nothing to send.
    await press(block.locator('[data-trail-open]'));
    await sheet.locator('[data-trail-wa]:not([disabled])').waitFor({ timeout: 40000 });
    const kept = await page.evaluate(async (id) => {
      const { db } = await import('/src/db/db.ts');
      const p = await db.payments.get(id);
      await db.payments.delete(id);
      return !!p;
    }, ids.pay);
    check(kept && (await until(async () => (await page.getByText(/Этой операции больше нет|This entry is no longer there/).filter({ visible: true }).count()) === 1 || !(await sheet.isVisible()))), 'deleted elsewhere — the sheet says so, or the book has closed it');
    check((await page.locator('[data-trail-wa]').filter({ visible: true }).count()) === 0, 'nothing to send of it');
    await shot('6-gone');
    await page.keyboard.press('Escape');
    await wait(600);

    // 6. Money out has no such card.
    await page.keyboard.press('Escape');
    await wait(700);
    const minus = await line('815');
    await minus.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await wait(300);
    await press(minus);
    await wait(1200);
    check((await page.locator('[data-money-trail]').filter({ visible: true }).count()) === 0, 'money out has no such card');
  } catch (e) {
    errors.push(String(e?.stack ?? e));
    await shot('fail').catch(() => undefined);
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log('\nFAILED:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('\nall ok');
})();
