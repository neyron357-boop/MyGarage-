const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.90 — the day's money for the owner. The demo data and a made-up day on top of it (a job paid in cash, an expense by card
 * without a receipt photo, the cash counted short), then «Деньги → Учёт → Отчёт дня» on an iPhone 12 and «Касса → Отчёт дня» on
 * a PC 1440×900:
 * - the four figures and what not to miss (the short count, the expense without a photo);
 * - the message in the owner's language (English by default), Russian a tap away;
 * - the PDF made and opened in the app's own viewer;
 * - no WhatsApp here — «Отправить» shares the PDF with the words.
 * Screenshots — test-results/v190/.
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
    const figures = await p.locator('[data-day-figures] .owner-figure').count();
    check(figures === 4, 'the four figures', figures);
    const notes = (await p.locator('[data-day-notes] .day-note').allInnerTexts()).join(' | ');
    check(/Недостача/.test(notes) && /без фото чека/.test(notes), 'what not to miss: the short count and the expense without a photo', notes);
    await p.locator('[data-day-pdf]:not([disabled]):not([data-loading])').waitFor({ timeout: 30000 });
    const en = await p.locator('[data-day-text]').inputValue();
    check(/^📊 \*Day report · \d\d\/\d\d\/\d{4}\*/.test(en), 'the message in the owner’s language — English by default', en.split('\n')[0]);
    await p.waitForTimeout(400);
    await p.screenshot({ path: path.join(OUT, 'phone-1-sheet.png') });
    await p.locator('[data-day-lang="ru"]').click();
    await p.waitForFunction(() => document.querySelector('[data-day-text]')?.value.startsWith('📊 *Отчёт дня'));
    const ru = await p.locator('[data-day-text]').inputValue();
    check(/недостача 15\.00/.test(ru) && /Подробно — в PDF\./.test(ru), 'Russian: the short count in the message, the PDF for the rest', ru);
    await p.locator('[data-day-pdf]:not([disabled]):not([data-loading])').waitFor({ timeout: 30000 });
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
