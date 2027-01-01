const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * v1.161 — №35 «Одна цифра»: «Зарплаты» on the 1st of January open on December, still owed for; one sum — that of the rows under it — and whether
 * the cash box has it; a tap on a person — the money with his sum in it, his signature, «Отменить»; what he did not sign for — signed from there;
 * his face — his page; those settled folded, one ahead says so himself. All given — said, December stays; opened again — January.
 * On a PC the same sums over the table.
 *   node e2e/v1161salary.cjs [base]        ONLY=390|390en|320|desk — one of them
 * Shots — test-results/v1161salary/. Invented data only.
 */
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'v1161salary');
const NOW = '2027-01-01T10:00:00+04:00';
const SCREENS = [
  { name: '390', w: 390, h: 844, lang: 'ru', scheme: 'light' },
  { name: '390en', w: 390, h: 797, lang: 'en', scheme: 'light' },
  { name: '320', w: 320, h: 640, lang: 'en', scheme: 'dark' },
  { name: 'desk', w: 1440, h: 900, lang: 'ru', scheme: 'light', desk: true },
].filter((s) => !process.env.ONLY || process.env.ONLY === s.name);
const W = {
  ru: { short: /В кассе 4,829\.57.*не хватит 2,670\.43/s, enough: /хватит всем/, settled: 'Рассчитаны · 2', unsigned: /не подписал 400\.00/, ahead: /взял вперёд 200\.00/, given: /Всё роздано/, undo: 'Отменить', none: /Оклад не указан/, gone: /Уволен/, dec: /декабрь 2026/i, jan: /январь 2027/i, missing: /Введите сумму|сумм/i },
  en: { short: /In the till 4,829\.57.*short 2,670\.43/s, enough: /enough for all/, settled: 'Settled · 2', unsigned: /not signed 400\.00/, ahead: /paid ahead 200\.00/, given: /All paid out/, undo: 'Undo', none: /No salary set/, gone: /Let go/, dec: /december 2026/i, jan: /january 2027/i, missing: /amount/i },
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

/** Six people: 7,500 is left of December to four of them (400 of it from November), one is ahead by 200, one is paid. */
const seed = (page) =>
  page.evaluate(async () => {
    const { ensureSeed } = await import('/src/services/seed.ts');
    const { setOpeningBalances } = await import('/src/services/ledger.ts');
    const { paySalary } = await import('/src/services/money.ts');
    const { db } = await import('/src/db/db.ts');
    await ensureSeed();
    await db.employees.clear();
    const who = (id, name, role, aed, since = '2026-12') => db.employees.add({ id, name, role, monthlySalaryFils: aed * 100, active: true, since });
    await who('bil', 'Bilal Anwar', 'ac', 2800);
    await who('dan', 'Danilo Cruz', 'washer', 1500);
    await who('imr', 'Imran Qureshi', 'helper', 1800);
    await who('jos', 'Joseph Mathew', 'mechanic', 3000);
    await who('sur', 'Suresh Pillai', 'body', 2700);
    await who('tar', 'Tariq Nasser', 'electrician', 3800, '2026-11');
    await setOpeningBalances(482957 + 40000, 0);
    const pay = (employeeId, kind, aed, method, month = '2026-12', date = '2026-12-15') => paySalary({ employeeId, month, kind, amountFils: aed * 100, method, date });
    await pay('tar', 'salary', 3300, 'transfer', '2026-11', '2026-12-01');
    await pay('bil', 'advance', 400, 'cash');
    await pay('dan', 'advance', 1700, 'transfer');
    await pay('imr', 'advance', 1200, 'transfer');
    await pay('jos', 'salary', 3000, 'transfer');
    await pay('sur', 'advance', 500, 'transfer');
    await pay('tar', 'advance', 2000, 'transfer');
  });

async function screen(browser, S) {
  const w = W[S.lang];
  const say = [];
  const errors = [];
  const check = (is, m, info) => {
    say.push(`${is ? '✓' : '✗'} [${S.name}] ${m}${is || info === undefined ? '' : ` ${JSON.stringify(info)}`}`);
    if (!is) failed.push(`[${S.name}] ${m}`);
  };
  const ctx = await browser.newContext({ viewport: { width: S.w, height: S.h }, deviceScaleFactor: 2, locale: 'ru-RU', colorScheme: S.scheme, isMobile: !S.desk, hasTouch: !S.desk });
  await ctx.addInitScript(([s, l, now]) => {
    localStorage.setItem('mygarage.feedback', '0');
    localStorage.setItem('mygarage.scheme', s);
    localStorage.setItem('mygarage.lang', l);
    // The 1st of January, the clock going on.
    const Real = Date;
    const shift = Real.parse(now) - Real.now();
    window.Date = class extends Real {
      constructor(...a) {
        super(...(a.length ? a : [Real.now() + shift]));
      }
      static now() {
        return Real.now() + shift;
      }
    };
  }, [S.scheme, S.lang, NOW]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|net::ERR|8787/.test(m.text()) && errors.push(m.text().slice(0, 300)));
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${S.name}-${n}.png`) });
  const go = async (h) => (await page.evaluate((x) => void (location.hash = x), h), wait(900));
  const top = (sel) => page.locator(S.desk ? `${sel}:visible` : `.screen[data-role="top"] ${sel}`);
  const sheet = (sel) => page.locator(`.mantine-Modal-content ${sel}`).last();
  const row = (name) => top('[data-salaries] .list-row').filter({ hasText: name }).first();
  const pays = () => page.evaluate(async () => (await (await import('/src/db/db.ts')).db.salaryPayments.toArray()));
  const left = async () => Number(await top('[data-pay-day]').getAttribute('data-pay-day'));
  const rows = async () => (await top('[data-pay-left]').evaluateAll((l) => l.map((x) => Number(x.dataset.payLeft))));
  const closed = () => page.locator('.mantine-Modal-content').last().waitFor({ state: 'detached' }).catch(() => undefined).then(() => wait(350));
  const signHere = async (root) => {
    const pad = sheet(`${root} .sig-pad canvas`);
    await pad.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await wait(400);
    const b = await pad.boundingBox();
    await page.mouse.move(b.x + 30, b.y + b.height * 0.6);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(b.x + 30 + i * 13, b.y + b.height * 0.6 - Math.sin(i / 2) * 20, { steps: 2 });
    await page.mouse.up();
    await wait(200);
  };
  /** Nothing past the screen's edge, nothing cut, a finger's place for every button of `sel`. */
  const fits = async (root, what) => {
    const bad = await root.evaluate((el, least) => {
      const out = [];
      const W = document.documentElement.clientWidth;
      for (const x of el.querySelectorAll('*')) {
        const r = x.getBoundingClientRect();
        if (r.width && x.closest('.fold:not([data-open])') === null && (r.right > W + 1 || r.left < -1) && !x.closest('canvas, .chip-row')) out.push(['out', x.className?.toString().slice(0, 40), Math.round(r.right)]);
      }
      for (const b of el.querySelectorAll('.pay-face, .list-row.clickable')) {
        const r = b.getBoundingClientRect();
        if (r.height && (r.height < least || r.width < least)) out.push(['small', b.innerText, r.width, r.height]);
      }
      return out;
    }, S.desk ? 30 : 44);
    check(!bad.length, `${what}: inside the screen, touchable`, bad.slice(0, 4));
  };

  try {
    await page.goto(BASE + '#/');
    await wait(1200);
    await seed(page);
    await go('#/money?tab=salaries');
    await top('[data-pay-day]').waitFor();
    await wait(900);

    // The 1st: December is open, one sum — that of the rows — and the cash.
    const head = () => top('[data-salaries]').innerText();
    check(w.dec.test(await top('[data-salaries] .month-field').innerText()), 'on the 1st December is open');
    check((await left()) === 750000, 'the sum is 7,500', await left());
    check(w.short.test((await top('[data-pay-cash]').innerText()).replace(/\s+/g, ' ')), 'the cash and how much is short', await top('[data-pay-cash]').innerText());
    await shot('1-open');
    await fits(top('[data-salaries]'), 'the list');

    if (S.desk) {
      check(/Начислено 15,600\.00.*Выдано 8,800\.00.*С прошлых месяцев 500\.00.*Выдано вперёд 200\.00/s.test((await top('[data-payroll-totals]').innerText()).replace(/\s+/g, ' ')), 'all the sum is made of at the end of the line', await top('[data-payroll-totals]').innerText());
      check((await top('[data-pay-salary]').count()) === 4 && (await top('[data-pay-advance]').count()) === 6, '«Зарплата» — only where there is some to give');
      // v1.164.1: one taken on from January is not of December — neither his salary nor an advance of his; the parts are still the sum.
      const parts = async () => (await top('[data-payroll-totals]').innerText()).replace(/\s+/g, ' ');
      const was = await parts();
      await page.evaluate(async () => {
        const { db } = await import('/src/db/db.ts');
        await db.employees.add({ id: 'nxt', name: 'Yusuf Karim', role: 'helper', monthlySalaryFils: 250000, active: true, since: '2027-01' });
      });
      await wait(900);
      check((await parts()) === was && (await left()) === 750000 && (await top('tr[data-row]').filter({ hasText: 'Yusuf' }).count()) === 0, 'one from January: not in December’s sums', await parts());
      await shot('1-later');
      await page.evaluate(async () => (await import('/src/services/money.ts')).paySalary({ employeeId: 'nxt', month: '2026-12', kind: 'advance', amountFils: 30000, method: 'transfer', date: '2026-12-20' }));
      await wait(900);
      check((await parts()) === was && /300\.00/.test(await top('tr[data-row]').filter({ hasText: 'Yusuf' }).innerText()), 'his advance — in his own row alone', await parts());
      await top('tr[data-row]').filter({ hasText: 'Imran' }).locator('[data-pay-salary]').click();
      await sheet('[data-salary-sheet]').waitFor();
      await wait(500);
      check((await sheet('.money-big input').inputValue()) === '600.00', 'his sum is in it');
      await shot('2-sheet');
      await sheet('[data-salary-later]').click();
      await closed();
      check((await left()) === 690000, 'given — the sum is less by it', await left());
      await top('tr[data-row]').filter({ hasText: 'Danilo' }).locator('.dt-main').click();
      await top('[data-staff-page]').waitFor();
      check(true, 'a row opens his page');
      return;
    }

    check((await rows()).reduce((a, b) => a + b, 0) === (await left()), 'the rows add up to the sum', await rows());
    check((await rows()).length === 4 && (await top('[data-pay-salary], [data-pay-advance]').count()) === 0, 'four to pay, no buttons in the rows');
    check(w.unsigned.test((await row('Bilal').innerText()).replace(/\s+/g, ' ')), 'not signed 400 under his name', await row('Bilal').innerText());
    check((await head()).includes(w.settled) && !(await row('Danilo').isVisible()), 'those settled are folded');

    // Unfolded: the one ahead says so himself; his row — his page.
    await top('.pay-done > .list-row').tap();
    await wait(450);
    check(w.ahead.test((await row('Danilo').innerText()).replace(/\s+/g, ' ')), 'ahead by 200 — in his own row', await row('Danilo').innerText());
    await shot('2-settled');
    await fits(top('[data-salaries]'), 'unfolded');
    await row('Danilo').tap();
    await top('[data-staff-page]').waitFor();
    await wait(600);
    await page.goBack();
    await wait(800);
    check((await left()) === 750000 && w.dec.test(await top('[data-salaries] .month-field').innerText()), 'his page, and back to the same month');

    // A tap — the money: his sum in it, the signature, given; «Отменить».
    await row('Imran').tap();
    await sheet('[data-salary-sheet]').waitFor();
    await wait(600);
    check((await sheet('[data-salary-sheet] .money-big input').inputValue()) === '600.00', 'the sheet has his 600', await sheet('[data-salary-sheet] .money-big input').inputValue());
    await shot('3-sheet');
    await fits(sheet('[data-salary-sheet]'), 'the sheet');
    await sheet('[data-kind="advance"]').tap();
    await wait(300);
    check((await sheet('[data-salary-sheet] .money-big input').inputValue()) === '', 'an advance — the sum is typed');
    await sheet('[data-kind="salary"]').tap();
    await wait(300);
    await signHere('[data-salary-sheet]');
    await sheet('[data-salary-give]').tap();
    await closed();
    check((await left()) === 690000 && (await rows()).length === 3, 'given — 6,900 to three', await left());
    const his = (await pays()).filter((p) => p.employeeId === 'imr' && p.kind === 'salary');
    check(his.length === 1 && his[0].month === '2026-12' && his[0].amountFils === 60000 && !!his[0].signatureMediaId, 'kept: for December, in cash, signed', his);
    await shot('4-given');
    await page.locator('.mantine-Notification-root').getByText(w.undo).last().tap();
    await wait(900);
    check((await left()) === 750000 && (await pays()).filter((p) => p.employeeId === 'imr').length === 1, '«Отменить» — as it was');

    // What he did not sign for — from his sheet.
    await row('Bilal').tap();
    await sheet('[data-salary-sheet]').waitFor();
    await wait(600);
    await shot('5-unsigned');
    await sheet('[data-sign-now]').tap();
    await sheet('[data-sign-sheet]').waitFor();
    await wait(500);
    await signHere('[data-sign-sheet]');
    await shot('6-sign');
    await sheet('[data-sign-save]').tap();
    await wait(900);
    check((await pays()).filter((p) => p.employeeId === 'bil').every((p) => p.signatureMediaId), 'signed — kept with the advance');
    check((await sheet('[data-sign-now]').count()) === 0, 'gone from the sheet');
    // …and to his page from it.
    await sheet('.pay-who > .list-row').first().tap();
    await top('[data-staff-page]').waitFor();
    await wait(700);
    check((await page.locator('.mantine-Modal-content').count()) === 0, 'the sheet is gone, his page is there');
    await page.goBack();
    await wait(800);
    check((await top('[data-unsigned]').count()) === 0, 'no «not signed» in the list');

    // His face — his page.
    await row('Tariq').locator('[data-pay-face]').tap();
    await top('[data-staff-page]').waitFor();
    await wait(600);
    check(/4,300\.00|2,300\.00/.test(await top('[data-staff-left]').innerText()), 'his page says the same sum', await top('[data-staff-left]').innerText());
    await page.goBack();
    await wait(800);

    // Someone let go and owed, one with no salary, a long name; all given but one signature.
    await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const { paySalary } = await import('/src/services/money.ts');
      await db.employees.add({ id: 'new', name: 'Nadeem', role: 'driver', monthlySalaryFils: 0, active: true, since: '2026-12' });
      await db.employees.update('sur', { active: false, until: '2026-12', name: 'Sureshkumar Ramachandran Pillai' });
      await paySalary({ employeeId: 'bil', month: '2026-12', kind: 'salary', amountFils: 240000, method: 'cash' });
      await paySalary({ employeeId: 'tar', month: '2026-12', kind: 'salary', amountFils: 230000, method: 'transfer' });
    });
    await wait(900);
    check(w.gone.test(await row('Sureshkumar').innerText()) && (await left()) === 280000, 'let go and owed — still to pay', await left());
    check(w.none.test(await row('Nadeem').innerText()), 'no salary set — said');
    check((await row('Bilal').locator('[data-pay-left]').count()) === 0 && (await row('Bilal').locator('[data-unsigned]').count()) === 1, 'all given, not signed — still there');
    await shot('7-crowd');
    await fits(top('[data-salaries]'), 'a long name');
    await row('Bilal').tap();
    await sheet('[data-sign-sheet]').waitFor();
    check(true, 'his row — the signature at once');
    await wait(500);
    await shot('8-sign-row');
    await signHere('[data-sign-sheet]');
    await sheet('[data-sign-save]').tap();
    await closed();

    // The last of it given: said, December stays; opened again — January with its own sum.
    await page.evaluate(async () => {
      const { paySalary } = await import('/src/services/money.ts');
      await paySalary({ employeeId: 'sur', month: '2026-12', kind: 'salary', amountFils: 220000, method: 'transfer' });
      await paySalary({ employeeId: 'imr', month: '2026-12', kind: 'salary', amountFils: 60000, method: 'transfer' });
    });
    await wait(900);
    check(w.given.test(await top('[data-pay-day]').innerText()) && w.dec.test(await top('[data-salaries] .month-field').innerText()), 'all given — said, December stays');
    await shot('9-all');
    await go('#/money?tab=cash');
    await go('#/money?tab=salaries');
    await top('[data-pay-day]').waitFor();
    await wait(700);
    check(w.jan.test(await top('[data-salaries] .month-field').innerText()), 'opened again — January');
    // January: 2,800 + 1,300 + 1,800 + 3,000 + 3,800 (the one ahead owes 200 of his; the one let go — none).
    check((await left()) === 1270000, 'its sum: the 200 taken ahead is off his own pay', await left());
    await shot('10-january');
    await page.evaluate(async () => void (await (await import('/src/db/db.ts')).db.employees.clear()));
    await wait(900);
    await shot('11-none');
    check(await top('[data-staff-add]').isVisible(), 'nobody — the first one is added here');
  } catch (e) {
    check(false, `script: ${e.message.split('\n')[0]}`);
    await shot('error').catch(() => undefined);
  } finally {
    check(!errors.length, 'no errors in the console', errors.slice(0, 3));
    console.log(say.join('\n'));
    await ctx.close();
  }
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  await Promise.all(SCREENS.map((S) => screen(browser, S)));
  await browser.close();
  console.log(failed.length ? `\nFAILED ${failed.length}:\n${failed.join('\n')}` : '\nall ok');
  process.exit(failed.length ? 1 : 0);
})();
