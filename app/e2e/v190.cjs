const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.90 (v1.90.1 — the money as it went, in English, with the receipts) — the day's money for the owner. The demo data and a made-up
 * day on top of it (a job paid in cash, parts in cash with a receipt photo, an expense by card without one, the cash counted short),
 * then «Деньги → Учёт → Отчёт дня» on an iPhone 12 and «Касса → Отчёт дня» on a PC 1440×900:
 * - what came by each way — cash in hand and the card, each with its icon; no notes block, no language to pick;
 * - the message in English (the short count, the card);
 * - the PDF: English, the money of the day in its order, the receipt's photo in it (and on a page of its own); opened in the
 *   app's own viewer;
 * - no WhatsApp here — «Отправить» shares the PDF with the words;
 * - v1.97 (#82): the Excel book of the books goes with the PDF; what the owner would ask about (the card rent without its
 *   receipt) is listed under «Проверить перед отправкой» before anything goes.
 * Screenshots — test-results/v190/ (the PDF too: day.pdf).
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5173/ node e2e/v190.cjs
 */
const BASE = process.env.BASE_URL || process.argv[2] || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v190');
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

/** The demo data and a made-up day on top of it. */
async function seed(p) {
  await p.goto(BASE + '#/settings?tab=data');
  await p.getByRole('button', { name: 'Загрузить демо-данные' }).click();
  await p.getByText('Демо-данные загружены').first().waitFor({ timeout: 30000 });
  await p.waitForTimeout(1200);
  await p.evaluate(async () => {
    const { checkIn, loadOrderBundle, bundleAmountDue } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { approveAll } = await import('/src/services/flow.ts');
    const { quickInvoice, addPayment, addExpense, cashState, closeCashDay } = await import('/src/services/money.ts');
    const { db } = await import('/src/db/db.ts');
    const { dubaiDate } = await import('/src/domain/dates.ts');
    const o = await checkIn({ plate: { emirate: 'DXB', code: 'V', number: '19090' }, make: 'Toyota', model: 'Corolla', name: 'V190 Karim', phone: '050 190 9090', docLanguage: 'en', complaint: '', arrivedNow: true });
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'OIL CHANGE', unitPriceFils: 18000 });
    await approveAll(o.id);
    await quickInvoice(o.id);
    await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: bundleAmountDue(await loadOrderBundle(o.id)) });
    const rent = (await db.expenseCategories.where('code').equals('rent').first()).id;
    const parts = (await db.expenseCategories.where('code').equals('parts').first()).id;
    // The receipt's photo — the e2e's own invented picture.
    const receipt = await (await fetch('/e2e/fixtures/car.jpg')).blob();
    await addExpense({ date: dubaiDate(), categoryId: parts, amountFils: 4200, vatFils: 200, method: 'cash', vendor: 'V190 Spares', orderId: o.id, receipt, lines: [{ name: 'OIL FILTER', qty: 1 }] });
    await addExpense({ date: dubaiDate(), categoryId: rent, amountFils: 25000, vatFils: 0, method: 'card', vendor: 'V190 Office' });
    const st = await cashState();
    await closeCashDay(st.expected - 1500, 'V190 not found');
  });
  await p.waitForTimeout(600);
  await p.addStyleTag({ content: '.mantine-Notifications-root { display: none !important; }' });
}

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what, info) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}${ok || info === undefined ? '' : ' ' + JSON.stringify(info)}`);
    if (!ok) errors.push(what);
  };
  const watch = (page) => {
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket/.test(m.text()) && errors.push(`console: ${m.text()}`));
  };
  try {
    // ---------------- the phone
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ru-RU' });
    await phone.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const p = await phone.newPage();
    watch(p);
    await seed(p);
    await p.goto(BASE + '#/money?tab=book');
    await p.waitForTimeout(1500);
    const open = p.locator('[data-day-report-open]:visible').first();
    check((await open.count()) === 1, 'Учёт: «Отчёт дня» under «Приход» and «Расход»');
    await open.click();
    await p.locator('[data-day-figures]').waitFor({ timeout: 15000 });
    const ways = await p.locator('[data-day-figures] [data-day-way]').evaluateAll((l) => l.map((x) => x.getAttribute('data-day-way')));
    check(ways.join() === 'cash,card', 'what came by each way: the cash in hand, the card', ways);
    check((await p.locator('[data-day-figures] .day-way-icon svg').count()) === 2, 'each way with its icon');
    const cashTile = await p.locator('[data-day-way="cash"]').innerText();
    check(/В кассе/.test(cashTile) && /недостача 15\.00/.test(cashTile), 'the cash tile: in hand, the short count', cashTile);
    check((await p.locator('[data-day-lang], [data-day-notes]').count()) === 0, 'no language to pick, no notes block');
    const en = await p.locator('[data-day-text]').inputValue();
    check(/^📊 \*Day report · \d\d\/\d\d\/\d{4}\*/.test(en) && /short 15\.00/.test(en) && /💳 Card: − 250\.00/.test(en), 'the message in English: the short count, the card', en);
    await p.locator('[data-day-pdf]:not([disabled]):not([data-loading])').waitFor({ timeout: 30000 });
    await p.locator('[data-day-excel]:not([disabled]):not([data-loading])').waitFor({ timeout: 30000 });
    check(/Excel/.test(en), 'the message says the Excel table goes with it', en.split('\n').at(-1));
    const checks = await p.locator('[data-day-checks] [data-day-check]').allTextContents();
    check(checks.length === 1 && /V190 Office/.test(checks[0]) && /чека/.test(checks[0]), 'the card rent without its receipt — under «Проверить перед отправкой»', checks);
    await p.waitForTimeout(400);
    await p.screenshot({ path: path.join(OUT, 'phone-1-sheet.png') });
    // The PDF itself: English, the day's money in its order, the receipt's photo in it.
    const made = await p.evaluate(async () => {
      const { dayReportFile } = await import('/src/services/dayReport.ts');
      const { dubaiDate } = await import('/src/domain/dates.ts');
      const { loadPdfjs } = await import('/src/services/pdfText.ts');
      const f = await dayReportFile(dubaiDate());
      const bytes = new Uint8Array(await f.pdf.blob.arrayBuffer());
      let raw = '';
      for (let i = 0; i < bytes.length; i += 0x8000) raw += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      const pdfjs = await loadPdfjs();
      const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
      const words = [];
      for (let i = 1; i <= doc.numPages; i++) for (const it of (await (await doc.getPage(i)).getTextContent()).items) words.push(it.str);
      return { b64: btoa(raw), pages: doc.numPages, jpegs: (raw.match(/\/DCTDecode/g) || []).length, words: words.join(' ') };
    });
    fs.writeFileSync(path.join(OUT, 'day.pdf'), Buffer.from(made.b64, 'base64'));
    for (const w of ['Daily cash report', 'Money movement', 'Cash at the start of the day', 'Job payment', 'Parts · V190 Spares', 'Rent · V190 Office', 'Cash count', 'Cash at the end of the day', 'Receipts and photos'])
      check(made.words.includes(w), `the PDF says «${w}»`);
    check(!/Обратите|Please note|profit/.test(made.words), 'the PDF: no notes block, no profit, no Russian');
    check(made.jpegs >= 1 && made.pages >= 2, 'the receipt’s photo in the PDF, on a page of its own', made);
    check((await p.locator('[data-day-share]').count()) === 1, 'no WhatsApp here — «Отправить» shares the PDF');
    // The sheet scrolled to its foot.
    await p.locator('[data-day-share]').scrollIntoViewIfNeeded();
    await p.waitForTimeout(300);
    await p.screenshot({ path: path.join(OUT, 'phone-2-sheet-foot.png') });
    await p.locator('[data-day-pdf]').click();
    await p.locator('.pdfv canvas').first().waitFor({ timeout: 30000 });
    await p.waitForTimeout(1200);
    await p.screenshot({ path: path.join(OUT, 'phone-3-pdf.png') });
    check((await p.locator('.pdfv').count()) > 0, 'the PDF opens in the app’s viewer');
    await phone.close();

    // ---------------- the PC
    const pc = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'ru-RU' });
    await pc.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const d = await pc.newPage();
    watch(d);
    await seed(d);
    await d.goto(BASE + '#/money?tab=cash');
    await d.waitForTimeout(1500);
    const cashOpen = d.locator('[data-day-report-open]:visible').first();
    check((await cashOpen.count()) === 1, 'Касса: «Отчёт дня» beside «Закрыть день»');
    await d.screenshot({ path: path.join(OUT, 'pc-1-cash.png') });
    await cashOpen.click();
    await d.locator('[data-day-pdf]:not([disabled]):not([data-loading])').waitFor({ timeout: 30000 });
    await d.waitForTimeout(400);
    await d.screenshot({ path: path.join(OUT, 'pc-2-sheet.png') });
    await d.keyboard.press('Escape');
    await d.goto(BASE + '#/money?tab=book');
    await d.waitForTimeout(1500);
    await d.screenshot({ path: path.join(OUT, 'pc-3-book.png') });
    check((await d.locator('[data-day-report-open]:visible').count()) === 1, 'Учёт on the PC: «Отчёт дня» in its left column');
    await pc.close();
  } catch (e) {
    errors.push(String(e?.stack ?? e));
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log('\nFAILED:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('\nall ok');
})();
