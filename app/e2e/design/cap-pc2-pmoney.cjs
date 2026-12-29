/* Money on the PC: the book and its entries; the cash, the expenses, the papers, the salaries. */
const { X, SIDE } = require('./cap-pc2.cjs');
const F = 'src/features/money/';
const E = F + 'MoneyEntry.tsx';
const TAB = (i) => `[data-money-head] [role="tab"]:nth-of-type(${i}), [data-money-head] .mantine-SegmentedControl-control:nth-of-type(${i})`;
const HEAD = [...SIDE, ['[data-fin-open]', 'pc-money-tracker'], ['[data-money-excel]', 'pc-money-excel'], ['[data-glance="box"]', 'pc-money-cash'], ['[data-glance="in"]', 'pc-money'], ['[data-glance="out"]', 'pc-money-expenses'], ['[data-glance="owed"]', 'pc-money-debts'], ['[data-glance="owe"]', 'pc-money-debts'], [TAB(1), 'pc-money'], [TAB(2), 'pc-money-cash'], [TAB(3), 'pc-money-expenses'], [TAB(4), 'pc-money-salaries'], [TAB(5), 'pc-money-debts']];
exports.HEAD = undefined;
const parts = module.exports = {};
const openEntry = async ({ page, p }, w) => { await page.locator('.desk-ledger button').filter({ hasText: w }).first().click(); await page.locator('[data-entry-save]').waitFor(); await p.wait(600); };
const BOOK = [...HEAD, ['[data-mg="in"]', 'pc-money-in'], ['[data-mg="out"]', 'pc-money-out'], ['.money-card-main', 'pc-money-start'], ['.money-card-sum', 'pc-money-moves'], ['[data-day-report-open]', 'pc-money-day-report'], ['.ledger-filters .chip', 'pc-money-found'], ['[data-mg-row="pay"]', 'pc-money-op-payment'], ['[data-mg-row="out"]', 'pc-money-op-expense'], ['[data-mg-row="debt"]', 'pc-money-op-debt']];
const marks = async (c) => { await c.tag({ 'Приход': 'in', 'Расход': 'out' }, '.desk-ledger button:not(.chip)'); await c.ev(() => { for (const tr of document.querySelectorAll('.dt tr[data-row]')) { const s = tr.textContent; const k = /^\s*Оплата долга/.test(s) ? 'debt' : /^\s*Оплата заказа/.test(s) ? 'pay' : /Запчасти|Noor/.test(s) ? 'out' : ''; const e = tr.querySelector('.dt-who'); if (k && e) e.setAttribute('data-mg-row', k); } }); };

parts.book = { seed: 'money', async run(c) {
  const { p, page, s, go, sh, shown, sum } = c;
  const G = 'Деньги · Учёт'; const L = F + 'LedgerTab.tsx';
  await go('#/money', 1700); await marks(c);
  await s('pc-money', 'Деньги · Учёт', G, { fit: true, max: 1500, links: BOOK, code: [F + 'MoneyPage.tsx', F + 'MoneyOverview.tsx', L] });
  await s('pc-money-moves', 'Приход и расход по способам', G, { links: BOOK.map((x) => (x[1] === 'pc-money-moves' ? ['.money-card-sum', 'pc-money'] : x)), code: L }, async () => { await page.locator('.money-card-sum').click(); await p.wait(700); });
  await page.locator('.money-card-sum').click().catch(() => 0);
  await s('pc-money-found', 'Поиск и фильтры', G, { links: [...HEAD, ['.dt .dt-who', 'pc-money-op-expense']], code: L }, async () => {
    await page.locator('input[placeholder="Номер, имя, заметка"]').fill('quoz');
    await page.locator('.ledger-filters .chip').nth(1).click();
    await page.locator('[data-ledger-found]').waitFor(); await p.wait(600);
  });
  await go('#/money', 1300); await marks(c);
  await s('pc-money-start', 'Начальный остаток', G, { links: X('pc-money'), code: L }, async () => { await page.locator('.money-card-main').click(); await shown(); });
  await s('pc-money-day-report', 'Отчёт дня владельцу', G, { sheet: true, links: [...X('pc-money'), ['[data-day-wa]', 'pc-wa-confirm']], code: F + 'DayReport.tsx' }, async () => {
    await page.locator('[data-day-report-open]').first().click(); await page.locator('[data-day-figures]').waitFor();
    await page.waitForFunction(() => !document.querySelector('.mantine-Modal-content [data-loading], .mantine-Modal-content [data-day-wa][disabled]'), null, { timeout: 9000 }).catch(() => 0); await p.wait(600);
  });
  await s('pc-money-excel', 'Excel книги денег', G, { links: X('pc-money'), code: F + 'MoneySheetActions.tsx' }, async () => { await page.locator('[data-money-excel]').click(); await p.wait(900); });
  void sh; void sum;
} };

parts.entry = { seed: 'money', async run(c) {
  const { p, page, s, go, sh, sum } = c;
  const G = 'Записать операцию';
  const KINDS = [['.mantine-Modal-content .mantine-SegmentedControl-control:nth-of-type(1)', 'pc-money-in'], ['.mantine-Modal-content .mantine-SegmentedControl-control:nth-of-type(2)', 'pc-money-out'], ...X('pc-money')];
  const OUT = [...KINDS, ['[data-way="credit"]', 'pc-money-credit'], ['[data-way="parts"]', 'pc-money-split'], ['[data-link-find]', 'pc-money-link'], ['[data-cat="debts"]', 'pc-money-out-debt'], ['[data-entry-save]', 'pc-money']];
  const cat = (k) => page.locator(`[data-cat="${k}"]`).click();
  const note = (v) => sh('input, textarea').and(page.getByLabel('Заметка')).first().fill(v);
  await go('#/money', 1500);
  await s('pc-money-out', 'Расход', G, { sheet: true, links: OUT, code: E }, async () => { await openEntry(c, /^Расход$/); await sum(441); await note('Радиатор и патрубок'); await cat('parts'); await p.wait(500); });
  await s('pc-money-link', 'Для чего: найти машину', G, { keep: true, links: [['[data-car-finder] .list-row', 'pc-money-out-car']], code: F + 'LinkPicker.tsx' }, async () => { if (!(await page.locator('[data-entry-save]').count())) { await openEntry(c, /^Расход$/); await cat('parts'); } await sh('[data-link-find]').first().click(); await page.locator('[data-car-finder]').waitFor(); await p.wait(900); });
  await s('pc-money-out-car', 'Расход на заказ', G, { keep: true, sheet: true, links: OUT, code: [E, F + 'LinkPicker.tsx'] }, async () => {
    if (!(await page.locator('[data-car-finder]').count())) { await openEntry(c, /^Расход$/); await sum(441); await cat('parts'); await sh('[data-link-find]').first().click(); await page.locator('[data-car-finder]').waitFor(); }
    await page.locator('.mantine-Modal-content input').last().fill('Patrol'); await p.wait(900);
    await page.locator('[data-car-finder] .list-row').filter({ hasText: 'Patrol' }).first().click(); await page.locator('[data-link-picked]').waitFor(); await p.wait(700);
  });
  await go('#/money', 1100);
  await s('pc-money-split', 'Расход частями', G, { sheet: true, links: OUT, code: E }, async () => {
    await openEntry(c, /^Расход$/); await sum(903); await cat('parts'); await page.locator('[data-way="parts"]').click(); await page.locator('[data-split-rows]').waitFor(); await p.wait(300);
    await page.locator('[data-split-rows] input').first().fill('500'); await page.locator('[data-owed-shop] .chip').filter({ hasText: 'Al Quoz' }).first().click(); await p.wait(500);
  });
  await go('#/money', 1100);
  await s('pc-money-credit', 'Расход в кредит', G, { sheet: true, links: OUT, code: [E, F + 'OwedTo.tsx'] }, async () => {
    await openEntry(c, /^Расход$/); await sum(504); await cat('parts'); await page.locator('[data-way="credit"]').click(); await page.locator('[data-owed-shop]').waitFor(); await p.wait(400);
    await page.locator('[data-owed-shop] .chip').filter({ hasText: 'Sharjah Spares' }).first().click(); await p.wait(600);
  });
  await go('#/money', 1100);
  await s('pc-money-out-debt', 'Возврат долга с подписью', G, { sheet: true, links: KINDS, code: [E, F + 'PaidSign.tsx'] }, async () => {
    await openEntry(c, /^Расход$/); await sum(249); await cat('debts'); await page.locator('[data-debt-out]').waitFor(); await p.wait(500);
    await page.locator('[data-debt-out] .chip').filter({ hasText: 'Bilal' }).first().click(); await page.locator('[data-debt-known]').waitFor(); await p.wait(300);
    await page.locator('[data-paid-sign-open]').click(); await page.locator('.sig-pad canvas').waitFor(); await c.sign();
  });
  await go('#/money', 1100);
  await s('pc-money-in', 'Приход', G, { sheet: true, links: [...KINDS, ['[data-income="debt"]', 'pc-money-in-debt'], ['[data-entry-save]', 'pc-money']], code: E }, async () => { await openEntry(c, /^Приход$/); await sum(350); await note('Старые диски 17"'); await page.locator('[data-income="sales"]').click(); await p.wait(500); });
  await go('#/money', 1100);
  await s('pc-money-in-debt', 'Приход: оплата долга', G, { sheet: true, links: [...KINDS, ['[data-entry-save]', 'pc-money-op-debt']], code: E }, async () => {
    await openEntry(c, /^Приход$/); await page.locator('[data-income="debt"]').click(); await p.wait(700);
    const who = sh('[data-debtor]').filter({ hasText: 'Blue Palm' }).first(); if (await who.count()) await who.click(); else await sh('button, .list-row').filter({ hasText: 'Blue Palm Rent a Car' }).first().click();
    await page.locator('[data-debt-month]').first().waitFor(); await p.wait(700); await page.locator('[data-debt-month]').first().click(); await p.wait(600);
  });
  // the operations' own windows
  const O = 'Операция';
  const op = async (re) => {
    await go('#/money', 1100);
    const r = page.locator('.dt tr[data-row]').filter({ hasText: re }).first(); await r.scrollIntoViewIfNeeded(); await p.wait(250); await r.click(); await page.locator('.mantine-Modal-content').last().waitFor();
    for (let i = 0, calm = 0; i < 60 && calm < 4; i++) { await p.wait(500); calm = (await c.ev(() => { const x = document.querySelector('.mantine-Modal-content [data-share-entry]'); return !!x && !x.hasAttribute('data-loading'); })) ? calm + 1 : 0; }
    await c.ev(() => scrollTo(0, 0));
  };
  const S = [...X('pc-money'), ['[data-share-entry]', 'pc-wa-confirm'], ['[data-boss-send]', 'pc-wa-confirm'], ['[data-link-job]', 'pc-job'], ['[data-pay-credit]', 'pc-money-credit-pay'], ['[data-link-find]', 'pc-money-link']];
  const L = F + 'LedgerTab.tsx';
  await s('pc-money-op-expense', 'Расход с чеком', O, { sheet: true, links: S, code: [L, F + 'PaperLines.tsx', F + 'BossSend.tsx'] }, () => op(/RADIATO/));
  await s('pc-money-op-payment', 'Оплата заказа', O, { sheet: true, links: S, code: L }, () => op(/Оплата заказа.*55207/s));
  await s('pc-money-op-debt', 'Оплата долга', O, { sheet: true, links: S, code: L }, () => op(/Оплата долга.*Blue Palm/s));
} };

parts.cash = { seed: 'money', async run(c) {
  const { p, page, s, go, sh, sum, ids, tag } = c;
  let G = 'Касса и расходы'; const M = F + 'MoneyPage.tsx';
  await go('#/money?tab=cash', 1600);
  await tag({ 'Закрыть день': 'close', 'Приход / расход': 'move' });
  const K = [...HEAD, ['[data-mg="close"]', 'pc-money-cash-close'], ['[data-mg="move"]', 'pc-money-cash-move'], ['[data-day-report-open]', 'pc-money-day-report'], ['.list-row', 'pc-money-op-expense']];
  await s('pc-money-cash', 'Касса', G, { fit: true, links: K, code: M });
  await s('pc-money-cash-close', 'Закрыть день · не хватает', G, { links: [...X('pc-money-cash'), ['[data-cash-close]', 'pc-money-cash']], code: M }, async () => {
    await page.locator('button').filter({ hasText: 'Закрыть день' }).locator('visible=true').first().click(); await page.locator('[data-cash-close]').waitFor();
    const e = await c.ev(async () => (await (await import('/src/services/money.ts')).cashState()).expected);
    await sum(((e - 2500) / 100).toFixed(2)); await page.locator('[data-diff-reasons] .chip').first().click(); await p.wait(700);
  });
  await go('#/money?tab=cash', 1100);
  await s('pc-money-cash-move', 'Внести / изъять', G, { links: [...X('pc-money-cash'), ['[data-cash-move-save]', 'pc-money-cash']], code: M }, async () => {
    await page.locator('button').filter({ hasText: 'Приход / расход' }).locator('visible=true').first().click(); await page.locator('[data-cash-reasons]').waitFor();
    await page.locator('[data-cash-dir="out"]').click(); await page.locator('[data-cash-reasons] .chip').first().click(); await sum(1500); await sh('input').nth(1).fill('Omar').catch(() => 0); await p.wait(500);
  });
  await go('#/money?tab=expenses', 1700); await tag({ 'Добавить расход': 'add' });
  await s('pc-money-expenses', 'Расходы', G, { fit: true, max: 1700, links: [...HEAD, ['[data-mg="add"]', 'pc-money-out'], ['[data-open-papers]', 'pc-money-papers'], ['.list-row', 'pc-money-op-expense']], code: M });
  G = 'Инвойсы поставщиков'; const code = F + 'Papers.tsx';
  const PL = [['.back-btn, [data-back]', 'pc-money-expenses'], ['.list-row', 'pc-money-paper']];
  await go('#/money/papers', 1600);
  await s('pc-money-papers', 'Инвойсы поставщиков', G, { links: [...SIDE, ...PL], code });
  await s('pc-money-papers-find', 'Найти инвойс по детали', G, { links: [...SIDE, ['.list-row, .invoice-hit', 'pc-money-paper']], code: [code, F + 'InvoiceSearch.tsx'] }, async () => { await page.locator('.search-field input').locator('visible=true').last().fill('brake'); await p.wait(1400); });
  await go(`#/money/papers?open=${ids.paper}`, 1700);
  await s('pc-money-paper', 'Инвойс поставщика', G, { keep: true, sheet: true, links: [...X('pc-money-papers'), ['.papers-photo', 'pc-money-paper-photo']], code }, async () => { await page.locator('[data-paper-sheet]').waitFor(); await p.wait(800); });
  await s('pc-money-paper-photo', 'Фото инвойса', G, { keep: true, code: 'src/ui/PaperImage.tsx' }, async () => { await page.locator('.papers-photo').click(); await p.wait(1700); });
  await page.locator('.viewer .viewer-top button').first().click().catch(() => 0); await p.wait(700);
  await go(`#/money/papers?open=${ids.look}`, 1700);
  await s('pc-money-paper-look', 'Инвойс: проверить', G, { keep: true, sheet: true, links: [...X('pc-money-papers'), ['[data-paper-settle]', 'pc-money-papers']], code }, async () => { await page.locator('[data-paper-doubts]').waitFor(); await p.wait(700); });
} };

parts.salaries = { seed: 'money', async run(c) {
  const { p, page, s, go, sh, sum, ids, sign, pdf } = c;
  const G = 'Зарплаты'; const code = F + 'Salaries.tsx';
  const ROW = [['[data-pay-advance]', 'pc-money-salary-advance'], ['[data-pay-salary]', 'pc-money-salary-pay']];
  await go('#/money?tab=salaries', 1600);
  await s('pc-money-salaries', 'Зарплаты', G, { links: [...HEAD, ...ROW, ['[data-staff-add]', 'pc-money-staff-new'], ['.dt .dt-who', 'pc-money-staff']], code });
  await s('pc-money-salary-pay', 'Выдать зарплату', G, { sheet: true, links: X('pc-money-salaries'), code }, async () => { await page.locator('tr[data-row]').filter({ hasText: 'Imran Sabri' }).locator('[data-pay-salary]').click(); await page.locator('[data-salary-sheet]').waitFor(); await p.wait(800); });
  await go('#/money?tab=salaries', 1100);
  await s('pc-money-salary-advance', 'Аванс с подписью', G, { sheet: true, links: X('pc-money-salaries'), code }, async () => { await page.locator('[data-pay-advance]').first().click(); await page.locator('[data-salary-sheet]').waitFor(); await sum(500); await p.wait(500); await sign(); });
  await go('#/money?tab=salaries', 1100);
  await s('pc-money-staff-new', 'Новый сотрудник', G, { sheet: true, links: X('pc-money-salaries'), code: F + 'Employee.tsx' }, async () => { await page.locator('[data-staff-add]').click(); await page.locator('[data-employee-sheet]').waitFor(); await p.wait(700); });
  await go(`#/money/staff/${ids.faisal}?month=2026-12`, 1500);
  await s('pc-money-staff', 'Сотрудник', G, { links: [...SIDE, ...ROW, ['[data-pay-deduction]', 'pc-money-deduction'], ['[data-staff-edit]', 'pc-money-staff-edit'], ['[data-payslip]', 'pc-money-payslip']], code: F + 'StaffPage.tsx' });
  await s('pc-money-deduction', 'Удержание', G, { links: X('pc-money-staff'), code }, async () => { await page.locator('[data-pay-deduction]').click(); await page.locator('[data-deduction-sheet]').waitFor(); await sum(150); await sh('[data-deduction-sheet] input').nth(1).fill('Прогул 17/12'); await p.wait(500); });
  await go(`#/money/staff/${ids.faisal}?month=2026-12`, 1200);
  await s('pc-money-staff-edit', 'Карточка сотрудника', G, { sheet: true, links: X('pc-money-staff'), code: F + 'Employee.tsx' }, async () => { await page.locator('[data-staff-edit]').click(); await page.locator('[data-employee-sheet]').waitFor(); await p.wait(800); });
  await go(`#/money/staff/${ids.faisal}?month=2026-12`, 1200);
  await s('pc-money-payslip', 'Расчётный лист', G, { links: [['[data-pdf-close]', 'pc-money-staff']], code: [F + 'StaffPage.tsx', 'src/ui/PdfViewer.tsx', 'src/pdf/Payslip.tsx'] }, async () => { await c.paper(); await page.locator('[data-payslip]').click(); await pdf(); });
} };

parts.debts = { seed: 'money', async run(c) {
  const { p, page, s, go, ids, tag, sum, pdf } = c;
  let G = 'Долги'; const code = F + 'Debts.tsx';
  const card = (n) => page.locator('.debt-card').filter({ hasText: n }).first();
  const LINE = [['.list-row:has([data-debt-payments])', 'pc-money-payments'], ['[data-debtors-pdf]', 'pc-pdf']];
  const ACT = [['[data-debt-remind]', 'pc-money-remind'], ['[data-debtor-months]', 'pc-money-months'], ['[data-debt-month]', 'pc-money-months'], ['[data-debtor-payments]', 'pc-money-payments'], ['[data-debtor-statement]', 'pc-money-statement'], ['[data-mg="pay"]', 'pc-money-in-debt'], ['[data-mg="card"]', 'pc-customer-company']];
  const OWE = [['[data-pay-supplier]', 'pc-money-pay-supplier'], ['[data-owe-paper]', 'pc-money-owe-paper']];
  await go('#/money?tab=debts', 1700);
  await s('pc-money-debts', 'Долги: нам и мы', G, { links: [...HEAD, ...LINE, ['.debt-card', 'pc-money-debtor']], code });
  await s('pc-money-debtor', 'Долги раскрыты', G, { fit: true, links: [...HEAD, ...LINE, ...ACT, ...OWE], code }, async () => {
    await card('Blue Palm').locator('.list-row').first().click(); await p.wait(700); await card('Al Quoz Auto Parts').locator('.list-row').first().click(); await p.wait(900); await tag({ 'Оплата': 'pay', 'Клиент': 'card' });
  });
  const open = async (n) => { await go('#/money?tab=debts', 1200); await card(n).locator('.list-row').first().click(); await p.wait(700); };
  await s('pc-money-pay-supplier', 'Заплатить магазину', G, { sheet: true, links: X('pc-money-debts'), code }, async () => { await open('Al Quoz Auto Parts'); await card('Al Quoz Auto Parts').locator('[data-pay-supplier]').click(); await page.locator('[data-pay-credit]').waitFor(); await sum(600); await p.wait(700); });
  await s('pc-money-credit-pay', 'Один кредит', G, { sheet: true, links: [...X('pc-money-debts'), ['[data-owe-paper]', 'pc-money-owe-paper']], code }, async () => { await open('Al Quoz Auto Parts'); await card('Al Quoz Auto Parts').locator('.list-row').nth(1).click(); await page.locator('[data-credit-left]').waitFor(); await p.wait(1300); });
  await s('pc-money-owe-paper', 'Долг бумагой для владельца', G, { sheet: true, links: [...X('pc-money-debts'), ['[data-owe-wa]', 'pc-wa-confirm']], code: F + 'OwePaper.tsx' }, async () => { await open('Al Quoz Auto Parts'); await card('Al Quoz Auto Parts').locator('[data-owe-paper]').click(); await page.locator('[data-owe-figures]').waitFor(); await page.waitForFunction(() => !document.querySelector('.mantine-Modal-content [data-loading], .mantine-Modal-content [data-owe-wa][disabled]'), null, { timeout: 25000 }).catch(() => 0); await p.wait(600); });
  const D = G; G = 'Платежи, месяцы, выписка';
  const st = F + 'Statement.tsx';
  await go('#/money/payments?side=owed', 1500);
  await s('pc-money-payments', 'Платежи долгов', G, { links: [...SIDE, ['.list-row:has([data-pays-owner])', 'pc-money-months'], ['.dt tr[data-row] td:nth-child(5) .money', 'pc-money-op-debt']], code: F + 'DebtPayments.tsx' });
  const M = [['[data-month-pay]', 'pc-money-in-debt'], ['[data-month-statement]', 'pc-money-statement'], ['[data-month-add]', 'pc-new-order'], ['[data-months-add]', 'pc-new-order']];
  await go(`#/money/months?who=${ids.palm}`, 1500);
  await s('pc-money-months', 'Компания по месяцам', G, { links: [...SIDE, ...M, ['[data-month-lock]', 'pc-money-month-locked'], ['.month-panel .list-row', 'pc-job']], code: F + 'CustomerMonths.tsx' });
  await go(`#/money/months?who=${ids.palm}&month=2026-09`, 1500);
  await s('pc-money-month-locked', 'Закрытый месяц', G, { links: [...SIDE, ...M], code: F + 'CustomerMonths.tsx' });
  await s('pc-money-statement', 'Выписка клиенту', G, { sheet: true, links: [...X('pc-money-debts'), ['[data-statement-pdf]', 'pc-money-statement-pdf']], code: st }, async () => { await open('Blue Palm'); await page.locator('[data-debtor-statement]').first().click(); await page.locator('[data-statement-line]').first().waitFor(); await p.wait(800); });
  await s('pc-money-statement-pdf', 'Выписка PDF', G, { keep: true, links: [['[data-pdf-close]', 'pc-money-statement']], code: [st, 'src/ui/PdfViewer.tsx'] }, async () => { if (!(await page.locator('[data-statement-pdf]').count())) { await open('Blue Palm'); await page.locator('[data-debtor-statement]').first().click(); await page.locator('[data-statement-line]').first().waitFor(); await p.wait(800); } await c.paper(); await page.locator('[data-statement-pdf]').click(); await pdf(); });
  await s('pc-money-remind', 'Напомнить о долге', D, { sheet: true, links: X('pc-money-debts'), code: 'src/ui/SendDialog.tsx' }, async () => { await open('Рашид'); await card('Рашид').locator('[data-debt-remind]').click(); await page.locator('.mantine-Modal-content').last().waitFor(); await p.wait(1600); });
} };

const T = F + 'tracker/';
parts.tracker = { seed: 'money', async run(c) {
  const { p, page, s, go, sum } = c;
  const G = 'Money Tracker'; const code = T + 'TrackerPage.tsx';
  await c.ev(async () => {
    const { setOwnerTransport } = await import('/src/services/ownerApp.ts');
    const at = (min) => new Date(Date.now() - min * 60_000).toISOString();
    const o = { link: { key: 'InventedOwnerKey00000001', at: at(4000), off: false }, page: 'https://garage.example/owner/', copies: [{ id: 'c1', name: 'iPhone', app: true, push: true, at: at(900), seenAt: at(12) }, { id: 'c2', name: 'Windows', app: false, push: false, at: at(4000), seenAt: at(1700) }] };
    setOwnerTransport(async () => structuredClone(o));
  });
  const K = [...SIDE, ...['overview', 'owner', 'days', 'invoices', 'expenses', 'count'].map((k) => [`[data-mg="t-${k}"]`, k === 'overview' ? 'pc-money-tracker' : 'pc-money-tracker-' + k]), ['[data-owner-app-open]', 'pc-owner-app'], ['[data-fin-export-open]', 'pc-money-tracker-export'], ['[data-fin-row="invoices"]', 'pc-money-tracker-invoices'], ['[data-fin-receive-open]', 'pc-money-tracker-receive'], ['[data-fin-count-row]', 'pc-money-tracker-explain'], ['[data-fin-expense]', 'pc-money-tracker-op']];
  const tabs = () => c.tag({ 'Сводка': 't-overview', 'Владелец': 't-owner', 'По дням': 't-days', 'Инвойсы': 't-invoices', 'Расходы': 't-expenses', 'Сверка': 't-count' }, '.fin .mantine-SegmentedControl-label, .fin [role="tab"]');
  await go('#/money/tracker', 2000); await tabs();
  await s('pc-money-tracker', 'Money Tracker · Сводка', G, { fit: true, links: K, code: [code, T + 'ProfitCard.tsx', T + 'charts.tsx'] });
  for (const [tab, title] of [['owner', 'Владелец'], ['days', 'По дням'], ['invoices', 'Инвойсы'], ['expenses', 'Расходы'], ['count', 'Сверка']]) {
    await go('#/money/tracker?tab=' + tab, 1700); await tabs();
    await s('pc-money-tracker-' + tab, `Money Tracker · ${title}`, G, { fit: true, max: 1700, links: K, code: tab === 'invoices' ? [code, T + 'Invoices.tsx'] : code });
  }
  await go('#/money/tracker?p=day&d=2026-12-25', 1700); await tabs();
  await s('pc-money-tracker-day', 'Money Tracker · один день', G, { fit: true, links: K, code });
  const S = T + 'sheets.tsx'; const H = 'Money Tracker: окна';
  await go('#/money/tracker?tab=expenses', 1500);
  await s('pc-money-tracker-op', 'Операция в отчёте', H, { sheet: true, links: X('pc-money-tracker-expenses'), code: S }, async () => { await page.locator('[data-fin-expense], [data-fin-row]').filter({ hasText: 'Съёмник' }).first().click(); await page.locator('[data-fin-op]').waitFor(); await p.wait(800); });
  await go('#/money/tracker?tab=count', 1500);
  await s('pc-money-tracker-explain', 'Почему не сошлось', H, { links: X('pc-money-tracker-count'), code: S }, async () => { await page.locator('[data-fin-count-row]').filter({ hasText: '16/12' }).first().click(); await page.locator('[data-fin-op]').waitFor(); await p.wait(500); await page.locator('[data-fin-explain]').click(); await page.locator('[data-fin-why]').waitFor(); await p.wait(700); });
  await go('#/money/tracker', 1500);
  await s('pc-money-tracker-export', 'Отчёт: PDF, Excel, WhatsApp', H, { sheet: true, links: [...X('pc-money-tracker'), ['[data-fin-wa]', 'pc-wa-confirm']], code: S }, async () => { await page.locator('[data-fin-export-open]').click(); await page.locator('[data-fin-export]').waitFor(); await page.waitForFunction(() => !document.querySelector('.mantine-Modal-content [data-loading]'), null, { timeout: 20000 }).catch(() => 0); await p.wait(900); });
  await go('#/money/tracker?tab=owner', 1500);
  await s('pc-money-tracker-receive', 'Получено от владельца', H, { links: X('pc-money-tracker-owner'), code: S }, async () => { await page.locator('[data-fin-receive-open]').click(); await page.locator('[data-fin-receive]').waitFor(); await sum(3000); await p.wait(600); });
  await go('#/money/tracker?tab=owner', 1500);
  await s('pc-owner-app', 'Приложение владельца', H, { sheet: true, links: [...X('pc-money-tracker'), ['[data-owner-app-send]', 'pc-wa-confirm']], code: F + 'OwnerApp.tsx' }, async () => { if (!(await page.locator('[data-owner-app-open]').count())) await go('#/money/tracker', 1500); await page.locator('[data-owner-app-open]').click(); await page.locator('[data-owner-app="on"]').waitFor(); await p.wait(1500); });
} };
