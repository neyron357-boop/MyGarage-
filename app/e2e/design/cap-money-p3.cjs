/* Salaries; debts both ways; payments, months, the statement. */
const { start, tag, TABS, HEAD, TOP, F } = require('./cap-money.cjs');
/** A PDF in the app's view: its pages drawn. */
const pdf = async (p) => { await p.page.locator('.pdfv-page canvas').first().waitFor({ timeout: 25000 }); await p.wait(1600); };
module.exports = {
  async salaries(b) {
    const { p, h, ids } = await start(b);
    const G = 'Зарплаты';
    const code = F + 'Salaries.tsx';
    const again = async (hash) => { await p.close(); await p.go('#/', 450); await p.go('#/money?tab=salaries', 700); if (!/^#\/money\?/.test(hash)) await p.go(hash, 1100); };
    const ROW = [['[data-pay-advance]', 'phone-money-salary-advance'], ['[data-pay-salary]', 'phone-money-salary-pay']];
    await p.go('#/money?tab=salaries', 1600);
    await h.take('phone-money-salaries', 'Зарплаты', G, async () => ({ fit: true, links: [...TABS, ...HEAD, ...ROW, ['[data-staff-add]', 'phone-money-staff-new'], ['.list-row > .body', 'phone-money-staff']], code }));
    await h.take('phone-money-salary-pay', 'Выдать зарплату', G, async () => {
      await p.sel('.list-row, .card, .mantine-Stack-root').filter({ hasText: 'Imran Sabri' }).last().locator('[data-pay-salary]').click();
      await p.page.locator('[data-salary-sheet]').waitFor();
      await p.wait(700);
      return { h: 1000, links: [['[data-salary-later]', 'phone-money-staff']], code };
    });
    await again('#/money?tab=salaries');
    await h.take('phone-money-salary-advance', 'Аванс с подписью', G, async () => {
      await p.sel('[data-pay-advance]').first().click();
      await p.page.locator('[data-salary-sheet]').waitFor();
      await h.sum(500);
      await h.blur();
      await p.page.setViewportSize({ width: 390, height: 1000 });
      await p.wait(700);
      await h.sign();
      await p.wait(400);
      return { links: [['[data-salary-give]', 'phone-money-staff']], code };
    });
    await p.page.setViewportSize({ width: 390, height: 844 });
    await again(`#/money/staff/${ids.faisal}?month=2026-12`);
    const page = F + 'StaffPage.tsx';
    await h.take('phone-money-staff', 'Сотрудник', G, async () => ({ fit: true, links: [...ROW, ['[data-pay-deduction]', 'phone-money-deduction'], ['[data-staff-edit]', 'phone-money-staff-edit'], ['[data-payslip]', 'phone-money-payslip']], code: page }));
    await h.take('phone-money-deduction', 'Удержание', G, async () => {
      await p.sel('[data-pay-deduction]').click();
      await p.page.locator('[data-deduction-sheet]').waitFor();
      await h.sum(150);
      await p.sheet().locator('[data-deduction-sheet] input').nth(1).fill('Прогул 17/12');
      await p.wait(500);
      return { links: [['[data-deduction-save]', 'phone-money-staff']], code };
    });
    await again(`#/money/staff/${ids.faisal}?month=2026-12`);
    await h.take('phone-money-staff-edit', 'Карточка сотрудника', G, async () => {
      await p.sel('[data-staff-edit]').click();
      await p.page.locator('[data-employee-sheet]').waitFor();
      await p.sheet().locator('input[inputmode="decimal"]').first().fill('3400');
      await p.page.locator('[data-salary-from]').waitFor();
      await p.wait(500);
      return { h: 1080, links: [['[data-position-add]', 'phone-money-position'], ['[data-employee-save]', 'phone-money-staff']], code: F + 'Employee.tsx' };
    });
    await h.take('phone-money-position', 'Новая должность', G, async () => {
      await p.page.locator('[data-position-add]').click();
      await p.page.locator('[data-position-sheet]').waitFor();
      await p.page.locator('[data-position-sheet] input').first().fill('Маляр');
      await p.wait(500);
      return { code: F + 'Employee.tsx' };
    });
    await again(`#/money/staff/${ids.suresh}?month=2026-12`);
    await h.take('phone-money-salary-unsigned', 'Выдача без подписи', G, async () => {
      await p.sel('.list-row').filter({ hasText: 'Аванс' }).first().click();
      await p.page.locator('[data-sign-now]').waitFor();
      await p.page.waitForFunction(() => !document.querySelector('.mantine-Modal-content [data-share-entry][data-loading]'), null, { timeout: 15000 }).catch(() => 0);
      await p.wait(600);
      return { h: 1000, links: [['[data-sign-now]', 'phone-money-salary-sign']], code };
    });
    await h.take('phone-money-salary-sign', 'Подписать выдачу', G, async () => {
      await p.page.locator('[data-sign-now]').click();
      await p.page.locator('[data-sign-sheet]').waitFor();
      await p.wait(500);
      await h.sign();
      return { links: [['[data-sign-save]', 'phone-money-staff']], code };
    });
    await again(`#/money/staff/${ids.faisal}?month=2026-12`);
    await h.take('phone-money-payslip', 'Расчётный лист', G, async () => {
      await p.sel('[data-payslip]').click();
      await pdf(p);
      return { links: [['[data-pdf-close]', 'phone-money-staff']], code: `${page}, src/pdf/Payslip.tsx` };
    });
    await p.page.keyboard.press('Escape');
    await p.wait(500);
    await again('#/money?tab=salaries');
    await h.take('phone-money-staff-new', 'Новый сотрудник', G, async () => {
      await p.sel('[data-staff-add]').click();
      await p.page.locator('[data-employee-sheet]').waitFor();
      await p.wait(600);
      return { h: 900, links: [['[data-position-add]', 'phone-money-position']], code: F + 'Employee.tsx' };
    });
    await p.page.close();
  },
  async debts(b) {
    const { p, h } = await start(b);
    const code = F + 'Debts.tsx';
    const SIDES = [['.kpi-tab[data-side="owed"]', 'phone-money-debts'], ['.kpi-tab[data-side="owe"]', 'phone-money-owe']];
    const again = async (hash) => { await p.close(); await p.go('#/', 450); await p.go(hash, 1200); };
    let G = 'Нам должны';
    const ACT = [['[data-debt-remind]', 'phone-money-remind'], ['[data-debtor-months]', 'phone-money-months'], ['[data-debt-month]', 'phone-money-month'], ['[data-debtor-payments]', 'phone-money-payments-who'], ['[data-debtor-statement]', 'phone-money-statement'], ['[data-mg="pay"]', 'phone-money-in-debt'], ['[data-mg="card"]', 'phone-customer']];
    const LINE = [['.list-row:has([data-debt-payments])', 'phone-money-payments'], ['.list-row:has([data-debtors-pdf])', 'phone-money-debtors-pdf']];
    await p.go('#/money?tab=debts', 1600);
    await h.take('phone-money-debts', 'Долги · Нам должны', G, async () => ({ fit: true, links: [...TABS, ...HEAD, ...SIDES, ...LINE, ['.debt-card', 'phone-money-debtor']], code }));
    const card = (name) => p.page.locator(`${TOP} .debt-card`).filter({ hasText: name }).first();
    await h.take('phone-money-debtor', 'Долг компании по месяцам', G, async () => {
      await card('Blue Palm').locator('.list-row').first().click();
      await p.wait(900);
      await tag(p, { 'Оплата': 'pay', 'Клиент': 'card' });
      return { fit: true, links: [...TABS, ...HEAD, ...SIDES, ...LINE, ...ACT], code };
    });
    await again('#/money?tab=debts');
    await h.take('phone-money-debtors-pdf', 'Список должников PDF', G, async () => {
      await p.sel('.list-row:has([data-debtors-pdf])').click();
      await pdf(p);
      return { links: [['[data-pdf-close]', 'phone-money-debts']], code: `${code}, src/pdf` };
    });
    await p.page.keyboard.press('Escape');
    await p.wait(500);
    G = 'Мы должны';
    await again('#/money?tab=debts&side=owe');
    await h.take('phone-money-owe', 'Долги · Мы должны', G, async () => ({ fit: true, links: [...TABS, ...HEAD, ...SIDES, ['.list-row:has([data-debt-payments])', 'phone-money-payments-owe'], ['.debt-card', 'phone-money-creditor']], code }));
    const OWE = [['[data-pay-supplier]', 'phone-money-pay-supplier'], ['[data-creditor-payments]', 'phone-money-payments-owe'], ['[data-owe-paper]', 'phone-money-owe-paper'], ['[data-lender-contact]', 'phone-money-lender'], ['.debt-card .list-row:nth-child(n+1)', 'phone-money-credit-pay']];
    await h.take('phone-money-creditor', 'Что мы должны магазину', G, async () => {
      await card('Al Quoz Auto Parts').locator('.list-row').first().click();
      await p.wait(700);
      await card('Bilal Aslam').locator('.list-row').first().click();
      await p.wait(900);
      await p.scrollBy('top');
      await p.wait(300);
      return { fit: true, links: [...TABS, ...HEAD, ...SIDES, ...OWE], code };
    });
    await h.take('phone-money-pay-supplier', 'Заплатить магазину', G, async () => {
      await card('Al Quoz Auto Parts').locator('[data-pay-supplier]').click();
      await p.page.locator('[data-pay-credit]').waitFor();
      await h.sum(600);
      await p.wait(700);
      return { h: 960, links: [['[data-pay-credit]', 'phone-money-owe']], code };
    });
    await again('#/money?tab=debts&side=owe');
    await card('Al Quoz Auto Parts').locator('.list-row').first().click().catch(() => 0);
    await p.wait(600);
    await h.take('phone-money-credit-pay', 'Один кредит', G, async () => {
      await card('Al Quoz Auto Parts').locator('.list-row').nth(1).click();
      await p.page.locator('[data-credit-left]').waitFor();
      await p.wait(1200);
      return { h: 1250, links: [['[data-pay-credit]', 'phone-money-owe'], ['[data-owe-paper]', 'phone-money-owe-paper']], code };
    });
    await again('#/money?tab=debts&side=owe');
    await card('Al Quoz Auto Parts').locator('.list-row').first().click().catch(() => 0);
    await p.wait(600);
    await h.take('phone-money-owe-paper', 'Долг бумагой для владельца', G, async () => {
      await card('Al Quoz Auto Parts').locator('[data-owe-paper]').click();
      await p.page.locator('[data-owe-figures]').waitFor();
      await p.page.waitForFunction(() => !document.querySelector('.mantine-Modal-content [data-loading], .mantine-Modal-content [data-owe-wa][disabled]'), null, { timeout: 25000 }).catch(() => 0);
      await p.wait(500);
      return { h: 1100, links: [['[data-owe-wa]', 'phone-wa-confirm']], code: F + 'OwePaper.tsx' };
    });
    await again('#/money?tab=debts&side=owe');
    await card('Bilal Aslam').locator('.list-row').first().click().catch(() => 0);
    await p.wait(600);
    await h.take('phone-money-lender', 'Контакт того, кому должны', G, async () => {
      await p.sel('[data-lender-contact]').click();
      await p.sheet().waitFor();
      await p.wait(600);
      return { code };
    });
    await again('#/money?tab=debts');
    await h.take('phone-money-remind', 'Напомнить о долге', 'Нам должны', async () => {
      await card('Рашид').locator('.list-row').first().click();
      await p.wait(700);
      await card('Рашид').locator('[data-debt-remind]').click();
      await p.sheet().waitFor();
      await p.wait(1500);
      return { h: 900, code: 'src/features/job/SendSheet.tsx' };
    });
    await p.page.close();
  },
  async months(b) {
    const { p, h, ids } = await start(b);
    const G = 'Платежи, месяцы, выписка';
    const again = async (hash) => { await p.close(); await p.go('#/', 450); await p.go('#/money?tab=debts', 700); await p.go(hash, 1200); };
    await p.go('#/money?tab=debts', 900);
    const pays = F + 'DebtPayments.tsx';
    const SIDE = [['.scroll-tabs [role="tab"]:nth-child(2)', 'phone-money-payments-owe']];
    await p.go('#/money/payments?side=owed', 1500);
    await h.take('phone-money-payments', 'Платежи долгов', G, async () => ({ fit: true, max: 1700, links: [['.list-row:has([data-pays-owner])', 'phone-money-payments-who'], ...SIDE, ['.list-row:has([data-pays-row])', 'phone-money-op-debt']], code: pays }));
    await again(`#/money/payments?side=owed&who=${ids.palm}`);
    await h.take('phone-money-payments-who', 'Платежи одного клиента', G, async () => ({ fit: true, max: 1700, links: [['[data-pays-statement]', 'phone-money-statement'], ['.list-row', 'phone-money-op-debt']], code: pays }));
    await again('#/money/payments?side=owe');
    await h.take('phone-money-payments-owe', 'Платежи магазинам', G, async () => ({ fit: true, max: 1700, links: [['.list-row', 'phone-money-op-lender']], code: pays }));
    const code = F + 'CustomerMonths.tsx';
    const M = [['[data-month-lock]', 'phone-money-month-locked'], ['[data-month-pay]', 'phone-money-in-debt'], ['[data-month-statement]', 'phone-money-statement'], ['[data-month-add]', 'phone-new-order'], ['[data-months-add]', 'phone-new-order'], ['.month-card .list-row', 'phone-money-month']];
    await again(`#/money/months?who=${ids.palm}`);
    await h.take('phone-money-months', 'Месяцы клиента', G, async () => ({ fit: true, links: M, code }));
    await again(`#/money/months?who=${ids.palm}&month=2026-12`);
    await h.take('phone-money-month', 'Месяц по дням', G, async () => ({ fit: true, links: [...M, ['.month-panel .list-row', 'phone-job']], code }));
    await again(`#/money/months?who=${ids.palm}&month=2026-09`);
    await h.take('phone-money-month-locked', 'Закрытый месяц', G, async () => ({ fit: true, links: [...M, ['.month-panel .list-row', 'phone-money-old-invoice']], code }));
    await h.take('phone-money-old-invoice', 'Инвойс до приложения', G, async () => {
      await p.sel('.month-panel .list-row').first().click();
      await p.sheet().waitFor();
      await p.wait(600);
      return { code };
    });
    await p.close();
    await h.take('phone-money-month-unlock', 'Открыть месяц?', G, async () => {
      await p.sel('[data-month-lock]').click();
      await p.sheet().waitFor();
      await p.wait(600);
      return { code: `${code}, src/ui/components.tsx` };
    });
    const st = F + 'Statement.tsx';
    await p.close();
    await p.go('#/', 450);
    await p.go('#/money?tab=debts', 1200);
    await h.take('phone-money-statement', 'Выписка клиенту', G, async () => {
      await p.page.locator(`${TOP} .debt-card`).filter({ hasText: 'Blue Palm' }).first().locator('.list-row').first().click();
      await p.wait(700);
      await p.sel('[data-debtor-statement]').first().click();
      await p.page.locator('[data-statement-line]').first().waitFor();
      await p.wait(700);
      return { h: 1200, links: [['[data-statement-send]', 'phone-link-send'], ['[data-statement-pdf]', 'phone-money-statement-pdf'], ['[data-statement-period="month"]', 'phone-money-statement-month']], code: st };
    });
    await h.take('phone-money-statement-month', 'Выписка за месяц с Recovery', G, async () => {
      await p.page.locator('[data-statement-period="month"]').click();
      await p.wait(700);
      await p.page.locator('[data-statement-add="recovery"]').click();
      await p.wait(300);
      await p.page.locator('[data-statement-extra] input').last().fill('150');
      await p.wait(600);
      return { h: 1320, links: [['[data-statement-send]', 'phone-link-send'], ['[data-statement-pdf]', 'phone-money-statement-pdf']], code: st };
    });
    await h.take('phone-money-statement-pdf', 'Выписка PDF', G, async () => {
      await p.page.locator('[data-statement-pdf]').click();
      await pdf(p);
      return { links: [['[data-pdf-close]', 'phone-money-statement']], code: `${st}, src/pdf` };
    });
    await p.page.close();
  },
};
