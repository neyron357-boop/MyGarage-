const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * v1.163 — №37 вариант 2 «Как в банке»: an operation's sheet — the sum large, calm rows that unfold in place, one main button, the camera and «…».
 * A transfer asks «Пришёл на счёт? · Да» and is marked in «Учёт» until said; no sum moves with it; «Отменить» brings the question back. The way by its
 * row — «Забрал владелец» with «Отменить»; the day by its row; the car opens its job; where the money went — one line; everything else in «…».
 * The same sheet of an expense (its photo on top, its category, another job behind the pencil), of a credit and of a debt payment.
 *   node e2e/v1163.cjs [base]        ONLY=390|390en|320|desk — one of them
 * Shots — test-results/v1163/. Invented data only.
 */
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'v1163');
const PHOTO = path.join(__dirname, 'fixtures', 'car.jpg');
const SCREENS = [
  { name: '390', w: 390, h: 844, lang: 'ru', scheme: 'light' },
  { name: '390en', w: 390, h: 797, lang: 'en', scheme: 'light' },
  { name: '320', w: 320, h: 640, lang: 'en', scheme: 'dark' },
  { name: 'desk', w: 1440, h: 900, lang: 'ru', scheme: 'light', desk: true },
].filter((s) => !process.env.ONLY || process.env.ONLY === s.name);
const W = {
  ru: { ask: 'пришёл на счёт?', yes: 'пришёл на счёт', done: 'Перевод пришёл на счёт', undo: 'Отменить', took: 'Забрал владелец', written: /записано в \d\d:\d\d/, none: 'пока ничего не ушло', went: /ушло [\d,.]+ · осталось/, receipt: 'Квитанция', gone: 'Операция удалена' },
  en: { ask: 'in the account?', yes: 'in the account', done: 'The transfer is in the account', undo: 'Undo', took: 'Owner took it', written: /recorded at \d\d:\d\d/, none: 'nothing went out yet', went: /[\d,.]+ went out · .* left/, receipt: 'Receipt', gone: 'Entry deleted' },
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

async function seed(page) {
  return page.evaluate(async () => {
    const { ensureSeed } = await import('/src/services/seed.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { setOpeningBalances, addIncome } = await import('/src/services/ledger.ts');
    const { addExpense, addPayment } = await import('/src/services/money.ts');
    const { addDebtPayment } = await import('/src/services/debts.ts');
    const { dubaiDate } = await import('/src/domain/dates.ts');
    const { db } = await import('/src/db/db.ts');
    await ensureSeed();
    await setOpeningBalances(100000, 0);
    const job = async (number, make, model, name) => {
      const o = await checkIn({ plate: { emirate: 'AJM', code: 'B', number }, make, model, year: 2019, docLanguage: 'en', complaint: '', arrivedNow: true, name, phone: '050 1631' + number.slice(-3) });
      await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Repair', unitPriceFils: 90000, vatRateBp: 0 });
      return o;
    };
    const o1 = await job('55163', 'Lexus', 'RX 350', 'Test Client');
    const o2 = await job('55164', 'Nissan', 'Patrol', 'Other Client');
    const cat = async (code) => (await db.expenseCategories.where('code').equals(code).first()).id;
    const old = await addPayment(o2.id, { kind: 'prepayment', method: 'transfer', amountFils: 11100 });
    await db.payments.update(old.id, { arrived: undefined });
    const pay = await addPayment(o1.id, { kind: 'prepayment', method: 'transfer', amountFils: 29900 });
    const cash = await addPayment(o2.id, { kind: 'prepayment', method: 'cash', amountFils: 40000 });
    const buy = await addExpense({ date: dubaiDate(), categoryId: await cat('parts'), amountFils: 7350, vatFils: 0, method: 'cash', vendor: 'Star Spares Trading', note: 'Oil filter', orderId: o1.id });
    const owed = await addExpense({ date: dubaiDate(), categoryId: await cat('parts'), amountFils: 12500, vatFils: 0, method: 'credit', vendor: 'Moon Motors', orderId: o2.id });
    const sale = await addIncome({ category: 'sales', amountFils: 5000, method: 'transfer', note: 'Old battery' });
    await db.orders.update(o2.id, { stage: 'delivered' });
    const debt = await addDebtPayment({ amountFils: 3000, method: 'cash', customerId: o2.customerId });
    return { o1: o1.id, o2: o2.id, old: old.id, pay: pay.id, cash: cash.id, buy: buy.id, owed: owed.id, sale: sale.id, debt: debt.income.id };
  });
}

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
    localStorage.setItem('mygarage.feedback', '0');
    localStorage.setItem('mygarage.scheme', s);
    localStorage.setItem('mygarage.lang', l);
  }, [S.scheme, S.lang]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => errors.push(e.message));
  // (a video's sheet shut before it is made: its library says so in the console — not of this sheet)
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|net::ERR|8787|AudioSample was garbage/.test(m.text()) && errors.push(m.text().slice(0, 300)));
  const press = (loc) => (S.desk ? loc.click() : loc.tap());
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${S.name}-${n}.png`) });
  const until = async (fn, ms = 8000) => {
    for (const end = Date.now() + ms; Date.now() < end; await wait(100)) if (await fn()) return true;
    return false;
  };
  const sheet = page.locator('.mantine-Modal-content').filter({ has: page.locator('[data-entry-sheet]') }).filter({ visible: true }).last();
  const row = (sel) => sheet.locator(sel);
  const rec = (table, id) => page.evaluate(async ([t, i]) => (await import('/src/db/db.ts')).db.table(t).get(i), [table, id]);
  /** All the book says in money. */
  const sums = () =>
    page.evaluate(async () => {
      const { loadLedger } = await import('/src/services/ledger.ts');
      const { cashState } = await import('/src/services/money.ts');
      const b = await loadLedger();
      return JSON.stringify([b.cash, b.card, (await cashState()).expected, b.entries.map((e) => [e.id, e.amountFils, e.method, e.purse, e.date])]);
    });
  const lineOf = (sum) => page.locator('.ledger-row, .list-row, tr').filter({ hasText: sum }).filter({ visible: true }).first();
  const open = async (sum, l = lineOf(sum)) => {
    await l.waitFor();
    await l.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await wait(200);
    await press(l);
    await sheet.waitFor();
    await wait(700);
  };
  const shut = async () => {
    await press(sheet.locator('.mantine-Modal-close'));
    await sheet.waitFor({ state: 'detached' });
    await wait(300);
  };
  const more = async () => {
    await press(row('[data-entry-more]'));
    await page.locator('[data-entry-menu]').waitFor();
    await wait(300);
    return page.locator('[data-entry-menu]');
  };
  const toast = (words) => page.locator('.mantine-Notification-root, [data-undo-toast], .undo-toast, [role="alert"], .toast').filter({ hasText: words }).filter({ visible: true }).first();
  const undo = async () => {
    await press(page.getByRole('button', { name: w.undo }).filter({ visible: true }).last());
    await wait(500);
  };
  const fits = async (what) => {
    const bad = await sheet.evaluate((root, least) => {
      const out = [];
      const box = root.getBoundingClientRect();
      for (const b of root.querySelectorAll('button:not(.mantine-Modal-close)')) {
        const r = b.getBoundingClientRect();
        if (!r.height || getComputedStyle(b).visibility === 'hidden') continue;
        if (r.height < least) out.push(['small', b.innerText || b.getAttribute('aria-label'), r.height]);
        if (r.left < box.left - 1 || r.right > box.right + 1) out.push(['out', b.innerText]);
        const l = b.querySelector('.mantine-Button-label');
        if ((l && l.scrollWidth > l.clientWidth + 1) || (b.matches('.chip') && b.scrollWidth > b.clientWidth + 1)) out.push(['cut', b.innerText]);
      }
      if (root.scrollWidth > root.clientWidth + 1) out.push(['wide', root.scrollWidth]);
      return out;
    }, S.desk ? 29.5 : 43.5);
    check(!bad.length, `${what}: nothing cut, every button can be hit`, bad);
  };
  try {
    await page.goto(BASE + '#/money');
    await wait(2500);
    const id = await seed(page);
    await page.evaluate(() => void (location.hash = '#/money?tab=ledger'));
    await wait(1500);

    /* ---------- The book: what waits is marked ---------- */
    const marks = () => page.locator('[data-arrive-mark]').filter({ visible: true }).count();
    check(await until(async () => (await marks()) === 2), 'two transfers wait — two marks; cash, a credit and a transfer from before the question have none', await marks());
    check((await lineOf('299.00').locator('[data-arrive-mark]').count()) === 1 && (await lineOf('111.00').locator('[data-arrive-mark]').count()) === 0, 'the mark is on the new transfer, not on the old one');
    await lineOf('299.00').evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await wait(300);
    await shot('1-book');

    /* ---------- A payment by transfer ---------- */
    await open('299.00');
    const text = await sheet.innerText();
    check(text.includes(w.ask) && w.written.test(text) && /Lexus RX 350/.test(text) && text.includes(w.none), 'its rows: the way with the question, the day and its minute, the car, where it went', text);
    check((await row('.chip').filter({ visible: true }).count()) === 0 && (await row('.sheet-footer button').filter({ visible: true }).count()) === 3, 'no chips until asked, three buttons at the foot');
    const box = await sheet.boundingBox();
    if (S.name.startsWith('390')) check(box.height < S.h * 0.75, 'the sheet is no taller than its rows', box.height);
    await fits('a payment');
    const big = await row('.entry-sum .money').evaluate((e) => ({ px: parseFloat(getComputedStyle(e).fontSize), top: e.getBoundingClientRect().top, head: document.querySelector('.mantine-Modal-header:last-of-type')?.getBoundingClientRect().bottom ?? 0 }));
    check(big.px >= 30, 'the sum is the largest thing of the sheet', big);
    await shot('2-payment');

    const was = await sums();
    await press(row('[data-arrived-yes]'));
    check(await until(async () => typeof (await rec('payments', id.pay)).arrived === 'string'), '«Да» — kept on the payment');
    check(await until(async () => (await row('[data-way-row]').innerText()).includes(w.yes) && (await row('[data-arrived-yes]').count()) === 0), 'the row says it came, the button is gone');
    check((await sums()) === was, 'no sum of the book moved');
    await toast(w.done).waitFor();
    await wait(400);
    await shot('3-arrived');
    await undo();
    check((await rec('payments', id.pay)).arrived === false && (await until(async () => (await row('[data-arrived-yes]').count()) === 1)), '«Отменить» — asked again');
    await press(row('[data-arrived-yes]'));
    await until(async () => typeof (await rec('payments', id.pay)).arrived === 'string');

    // The way: one shown, the others by its row.
    await press(row('[data-way-row]'));
    await row('.entry-pick').waitFor();
    await wait(500);
    await fits('the ways');
    await shot('4-ways');
    check((await row('.entry-pick .chip').count()) === 4, 'four ways, in columns');
    await press(row('[data-way="outside"]'));
    check(await until(async () => (await rec('payments', id.pay)).method === 'outside'), '«Забрал владелец» — kept');
    check(!('arrived' in (await rec('payments', id.pay))), 'nothing to ask of it any more');
    await wait(500);
    check((await row('[data-way-row]').innerText()).includes(w.took) && !(await row('.entry-pick').isVisible()), 'the row names it, the ways are folded back');
    await shot('5-owner-took');
    await undo();
    check(await until(async () => (await rec('payments', id.pay)).method === 'transfer' && typeof (await rec('payments', id.pay)).arrived === 'string'), '«Отменить» — a transfer that came, as it was');

    // The day by its row.
    await press(row('.entry-cover button'));
    const cal = page.locator('.mantine-DatePickerInput-calendar, .mantine-DatePickerInput-day').filter({ visible: true }).first();
    await cal.waitFor();
    await wait(400);
    await shot('6-day');
    await page.keyboard.press('Escape');
    await wait(500);
    check(await sheet.isVisible(), 'the calendar closes alone, the sheet stays');

    // Where it went — in its place.
    await press(row('[data-trail-row-open]'));
    await row('[data-trail-open]').waitFor();
    check((await row('[data-trail-figures]').count()) === 0, 'nothing went — no «0.00», one report for the owner');
    await wait(500);
    await shot('7-trail');
    await press(row('[data-trail-row-open]'));

    // The note: its field takes the typing in the very tap.
    await press(row('[data-entry-note]'));
    check(await sheet.evaluate((x) => x.contains(document.activeElement) && document.activeElement.tagName === 'INPUT'), 'the note’s field is focused in the tap');
    await page.keyboard.type('Came by bank');
    await page.keyboard.press('Enter');
    check(await until(async () => (await rec('payments', id.pay)).reference === 'Came by bank') && (await until(async () => /Came by bank/.test(await row('[data-entry-note]').innerText()))), 'the note is kept, the row says it');

    // «…» has all the rest.
    const menu = await more();
    for (const s of ['[data-share-entry]', '[data-trail-report]', '[data-trail-pdf]', '[data-owner-video]', '[data-entry-amount]', '[data-fin-from-entry]', '[data-entry-delete]']) check((await menu.locator(s).count()) === 1, `«…»: ${s}`);
    check(await menu.evaluate((m) => { const r = m.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth; }), '«…» is whole on the screen');
    await shot('8-more');
    await press(menu.locator('[data-owner-video]'));
    const video = page.locator('.mantine-Modal-content').filter({ visible: true }).last();
    check(await until(async () => (await page.locator('.mantine-Modal-content').filter({ visible: true }).count()) === 2), 'the video’s sheet opens over it');
    await press(video.locator('.mantine-Modal-close'));
    await until(async () => (await page.locator('.mantine-Modal-content').filter({ visible: true }).count()) === 1);
    await wait(400);

    // The sum from «…»: typed, kept, back.
    await press((await more()).locator('[data-entry-amount]'));
    const field = sheet.locator('.entry-sum input').first();
    await field.waitFor();
    await field.fill('300');
    await press(sheet.locator('.entry-sum button').last());
    check(await until(async () => (await rec('payments', id.pay)).amountFils === 30000), 'a new sum from «…»');
    await undo();
    check(await until(async () => (await rec('payments', id.pay)).amountFils === 29900), '…and back');

    // The camera: a photo by a tap — it stands on top.
    await sheet.locator('[data-photo-input="proof"]').setInputFiles(PHOTO);
    check(await until(async () => (await sheet.locator('.photo-strip img, .strip-tile img, .strip-row img').count()) === 1), 'the camera: the photo is in the sheet');
    await wait(600);
    await shot('9-photo');

    // The receipt.
    await press(row('[data-payment-receipt]'));
    check(await until(async () => (await page.locator('.pdfv').count()) > 0, 15000), '«Квитанция» opens the receipt');
    await page.locator('.pdfv .pdfv-page canvas').first().waitFor({ timeout: 40000 });
    await wait(900);
    await shot('10-receipt');
    await press(page.locator('.pdfv button').first());
    await wait(600);

    // The car opens its job.
    if (!(await sheet.isVisible())) await open('299.00');
    await press(row('[data-route]'));
    check(await until(() => page.evaluate((o) => location.hash.startsWith(`#/orders/${o}`), id.o1)), 'the car opens its job');
    await wait(900);
    await page.evaluate(() => void (location.hash = '#/money?tab=ledger'));
    await wait(1200);
    check((await marks()) === 1, 'said to have come — its mark is gone from the book, the other stands', await marks());

    /* ---------- Other operations: the same sheet ---------- */
    await open('400.00');
    check(w.went.test(await row('[data-money-trail]').innerText()), 'cash received before an expense: one line — how much went, what is left', await row('[data-money-trail]').innerText());
    check((await row('[data-arrived-yes]').count()) === 0, 'cash asks nothing');
    await press(row('[data-trail-row-open]'));
    await row('[data-trail-went]').first().waitFor();
    await wait(500);
    await fits('where it went');
    await shot('11-went');
    await shut();

    await open('73.50');
    await fits('an expense');
    await shot('12-expense');
    check((await row('[data-entry-relink]').count()) === 1 && (await row('[data-share-entry]').count()) === 1, 'an expense: another job behind the pencil, «Поделиться» as the main one');
    await press(row('[data-entry-relink]'));
    await row('[data-link-picked], .car-card, [data-link-off]').first().waitFor();
    await wait(500);
    await shot('13-relink');
    await press(row('[data-entry-relink]'));
    await press(row('[data-way-row]'));
    await wait(500);
    await fits('the ways of an expense');
    await shot('14-expense-ways');
    await press(row('[data-way-row]'));
    await shut();

    await open('125.00');
    check((await row('[data-credit-left]').count()) === 1, 'a credit: what is still owed stands under its way');
    await fits('a credit');
    await shot('15-credit');
    await shut();

    await open('50.00');
    check((await row('[data-arrived-yes]').count()) === 1, 'other money in by transfer asks too');
    await shot('16-income');
    await press((await more()).locator('[data-entry-delete]'));
    check(await until(async () => !(await rec('incomes', id.sale))), 'deleted from «…»');
    await undo();
    check(await until(async () => (await rec('incomes', id.sale))?.arrived === false), '«Отменить» — back, still asking');

    await open('30.00');
    check((await row('[data-debt-receipt]').count()) === 1, 'a debt payment: its receipt is the main one');
    await fits('a debt payment');
    await shot('17-debt');
    await shut();

    await open('111.00');
    check((await row('[data-arrived-yes]').count()) === 0, 'a transfer from before the question asks nothing');
    await shut();

    /* ---------- Opened from elsewhere, it follows the record all the same (v1.164.1) ---------- */
    const pick = async (way) => {
      await press(row('[data-way-row]'));
      await row(`[data-way="${way}"]`).waitFor();
      await wait(450);
      await press(row(`[data-way="${way}"]`));
    };
    const way = () => row('[data-way-row]').getAttribute('data-way-row');
    /** Another way and the one it had: written both times, said both times. */
    const bothWays = async (table, rid, what) => {
      const had = await way();
      const other = had === 'card' ? 'transfer' : 'card';
      for (const m of [other, had]) {
        await pick(m);
        check(await until(async () => (await rec(table, rid)).method === m && (await way()) === m, 5000), `${what}: ${m} — written, and the sheet says it`, [(await rec(table, rid)).method, await way()]);
        await wait(400);
      }
    };
    const asksAndHears = async (table, rid, what) => {
      check((await row('[data-arrived-yes]').count()) === 1, `${what}: the transfer asks`);
      await press(row('[data-arrived-yes]'));
      check(await until(async () => typeof (await rec(table, rid)).arrived === 'string' && (await row('[data-arrived-yes]').count()) === 0, 5000), `${what}: «Да» — it asks no more`);
      await wait(400);
      await undo();
      check(await until(async () => (await row('[data-arrived-yes]').count()) === 1, 5000), `${what}: «Отменить» — it asks again`);
      await bothWays(table, rid, what);
      await wait(400);
    };
    const go = async (h) => (await page.evaluate((x) => void (location.hash = x), h), wait(1500));
    const more2 = await page.evaluate(async (o) => {
      const { addDebtPayment } = await import('/src/services/debts.ts');
      const { paySalary, addExpense } = await import('/src/services/money.ts');
      const { dubaiDate } = await import('/src/domain/dates.ts');
      const { db } = await import('/src/db/db.ts');
      const debt = await addDebtPayment({ amountFils: 2345, method: 'transfer', customerId: (await db.orders.get(o)).customerId });
      const today = dubaiDate();
      await db.employees.add({ id: 'emp1', name: 'Test Mechanic', role: 'mechanic', monthlySalaryFils: 200000, active: true, since: today.slice(0, 7) });
      await paySalary({ employeeId: 'emp1', month: today.slice(0, 7), kind: 'advance', amountFils: 15000, method: 'card', date: today });
      const pay = (await db.salaryPayments.toArray())[0];
      const rent = await addExpense({ date: today, categoryId: (await db.expenseCategories.where('code').equals('tools').first()).id, amountFils: 64100, vatFils: 0, method: 'card', vendor: 'Demo Hardware', note: 'Jack' });
      return { today, debt: debt.income.id, adv: pay.expenseId, tool: rent.id };
    }, id.o2);

    await go('#/money/payments?by=payment');
    await open('23.45');
    await shot('18-payments');
    await asksAndHears('incomes', more2.debt, '«Платежи»');
    await page.evaluate(async (i) => (await import('/src/services/entries.ts')).updateEntry({ source: 'income', id: i }, { date: '2026-01-05' }), more2.debt);
    await wait(700);
    check(await sheet.isVisible(), 'moved to a day out of the period — still open');
    await shut();

    // (What the garage paid for: a part of a credit, and the purchase itself.)
    const part = await page.evaluate(async (e) => {
      const { payCreditsNow } = await import('/src/services/debts.ts');
      await payCreditsNow([e], { amountFils: 3131, method: 'card' });
      return (await (await import('/src/db/db.ts')).db.creditPayments.where('expenseId').equals(e).first()).id;
    }, id.owed);
    await go('#/money/payments?side=owe&by=payment');
    // (the payment itself: above it stands whom it was paid to, with the same sum)
    await open('31.31', (S.desk ? page.locator('tr[data-row]') : page.locator('.list-row').filter({ has: page.locator('[data-pays-row]') })).filter({ hasText: '31.31' }).filter({ visible: true }).first());
    await bothWays('creditPayments', part, '«Платежи», a credit paid');
    await shut();

    await go(`#/money/tracker?p=day&d=${more2.today}&tab=days&op=${encodeURIComponent(`payment:${id.old}`)}`);
    await page.evaluate(async (i) => (await import('/src/db/db.ts')).db.payments.update(i, { arrived: false }), id.old);
    await wait(900);
    await press(page.locator('[data-fin-record]').filter({ visible: true }).last());
    await sheet.waitFor();
    await wait(900);
    await asksAndHears('payments', id.old, 'the Money Tracker');
    await shut();

    await go('#/money/staff/emp1');
    await open('150.00');
    await bothWays('expenses', more2.adv, 'his page');
    await shut();

    await go('#/money?tab=ledger');
    await press(page.locator('[data-day-report-open]').filter({ visible: true }).first());
    await press(page.locator('[data-day-checks-row]'));
    await wait(600);
    await press(page.locator(`[data-day-check="receipt ${more2.tool}"]`));
    await sheet.waitFor();
    await wait(900);
    await bothWays('expenses', more2.tool, 'the day’s report');
    await shot('19-from-report');
    await press((await more()).locator('[data-entry-delete]'));
    check(await until(async () => !(await rec('expenses', more2.tool))) && (await until(async () => (await page.locator('[data-entry-sheet]').filter({ visible: true }).count()) === 0)), 'deleted there — its sheet is gone, the report stays');
    check(await until(async () => (await page.locator(`[data-day-check="receipt ${more2.tool}"]`).count()) === 0 && (await page.locator('[data-day-report]').count()) === 1), 'the day is read again');
  } catch (e) {
    failed.push(`[${S.name}] ${e.message.split('\n')[0]}`);
    say.push(`✗ [${S.name}] ${e.message.slice(0, 900)}`);
    await shot('fail').catch(() => undefined);
  }
  check(!errors.length, 'no console errors', errors.slice(0, 5));
  await ctx.close();
  return say;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  const all = await Promise.all(SCREENS.map((S) => screen(browser, S)));
  await browser.close();
  console.log(all.flat().join('\n'));
  console.log(failed.length ? `\n${failed.length} FAILED` : '\nall good');
  process.exit(failed.length ? 1 : 0);
})();
