const path = require('path');
const { chromium } = require('playwright');
/*
 * v1.145 — the top of «Учёт» on a phone in one line (No. 2 of ten, the owner's pick): the cash, what today did to it, the day's report, «＋», «−».
 * A tap on the sum unfolds the month by the way it went and its start; the opening balances only behind that. A PC keeps its card.
 *   node e2e/v1145.cjs [base]      ONLY=390|320|desk — one of them
 * Shots — test-results/v1145/. Invented data only.
 */
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'v1145');
const SCREENS = [
  { name: '390', w: 390, h: 844, lang: 'ru', scheme: 'light' },
  { name: '320', w: 320, h: 640, lang: 'en', scheme: 'dark' },
  { name: 'desk', w: 1440, h: 900, lang: 'ru', scheme: 'light', desk: true },
].filter((s) => !process.env.ONLY || process.env.ONLY === s.name);
const W = {
  ru: { in: 'Приход', out: 'Расход', quiet: /без движений/, opening: 'Начальные остатки', minus: /Касса в минусе/, prev: 'Предыдущий месяц' },
  en: { in: 'Income', out: 'Expense', quiet: /no moves/, opening: 'Opening balances', minus: /below zero/, prev: 'Previous month' },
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
    localStorage.setItem('mygarage.scheme', s);
    localStorage.setItem('mygarage.lang', l);
  }, [S.scheme, S.lang]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|net::ERR|8787/.test(m.text()) && errors.push(m.text().slice(0, 300)));
  const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${S.name}-${n}.png`) });
  const add = (kind, amountFils, method = 'cash', back = 0) =>
    page.evaluate(async ([kind, amountFils, method, back]) => {
      const { addIncome } = await import('/src/services/ledger.ts');
      const { addExpense } = await import('/src/services/money.ts');
      const { dubaiDate } = await import('/src/domain/dates.ts');
      const { db } = await import('/src/db/db.ts');
      const date = dubaiDate(new Date(Date.now() - back * 864e5));
      if (kind === 'in') await addIncome({ date, amountFils, method, category: 'other' });
      else await addExpense({ date, amountFils, method, vatFils: 0, noLimit: true, categoryId: (await db.expenseCategories.toArray()).find((c) => c.active && c.code !== 'debts').id });
    }, [kind, amountFils, method, back]);
  const day = () => top('[data-till-day]').getAttribute('data-till-day');
  const till = () => page.evaluate(async () => (await (await import('/src/services/ledger.ts')).loadLedger()).cash);
  /** What sticks out of the line, or lies one on another. */
  const fits = () =>
    page.evaluate(() => {
      const t = document.querySelector('.screen[data-role="top"] [data-till]');
      const fig = t.querySelector('.till-figure .money').getBoundingClientRect();
      const line = t.querySelector('.till-day').getBoundingClientRect();
      const btns = [...t.querySelectorAll('.till-row button:not(.till-sum)')].map((b) => b.getBoundingClientRect());
      return { px: Math.round(parseFloat(getComputedStyle(t.querySelector('.till-figure .money')).fontSize)), line: Math.round(line.height), gap: Math.round(btns[0].left - fig.right), right: Math.round(innerWidth - btns.at(-1).right), size: Math.min(...btns.map((b) => Math.min(b.width, b.height))), h: Math.round(t.getBoundingClientRect().height), scroll: document.documentElement.scrollWidth - innerWidth };
    });
  try {
    await page.goto(BASE + '#/money?tab=book');
    if (S.desk) {
      await page.locator('.money-card:visible').first().waitFor({ timeout: 40000 });
      await wait(1500);
      check((await page.locator('[data-till]').count()) === 0, 'a PC: no line, the card is there');
      check((await page.locator('.money-card-start:visible').count()) === 1 && (await page.locator('[data-day-report-open]:visible').innerText()).trim() === 'Отчёт дня', 'a PC: the start and «Отчёт дня» in words, as before');
      check((await page.locator('.desk-ledger button:not(.chip):visible').filter({ hasText: /^(Приход|Расход)$/ }).count()) === 2, 'a PC: «Приход» and «Расход» in words');
      await shot('1-book');
    } else {
      await top('[data-till]').waitFor({ timeout: 40000 });
      await wait(2000);
      check((await top('.money-card').count()) === 0, 'the ink card is gone');
      check((await day()) === 'quiet' && w.quiet.test(await top('.till-day').innerText()), 'nothing today — says so', await day());
      await shot('1-quiet');
      const was = await till();
      await add('in', 124000);
      await add('out', 35050);
      await add('in', 90000, 'card');
      await add('out', 10000, 'cash', 1);
      await wait(1200);
      check((await day()) === '88950', 'today: +889.50 — cash only, yesterday not in it', await day());
      check((await till()) - was === 78950, 'the cash itself', (await till()) - was);
      let f = await fits();
      check(f.gap >= 4 && f.right >= 0 && f.size >= 44 && f.scroll <= 0 && f.h < 90 && f.line <= 20 && f.px >= (S.w > 350 ? 32 : 24), 'the sum large, the line under it one line, three buttons of 44', f);
      await shot('2-day');

      // A tap on the sum: the month, not the opening balances.
      await top('.till-figure').tap({ position: { x: 24, y: 22 } });
      await wait(500);
      check((await top('.till-sum').getAttribute('aria-expanded')) === 'true' && (await page.getByRole('dialog').count()) === 0, 'the sum unfolds the month, no sheet');
      check((await top('[data-month-purse="card"]').getAttribute('data-in')) >= 90000, 'the card is in the month');
      await shot('3-month');
      await top('[data-till-start]').tap();
      await page.getByRole('dialog').getByText(w.opening).first().waitFor();
      await wait(600); // (its step in the history)
      check(true, 'the start opens the opening balances');
      await page.goBack();
      await page.getByRole('dialog').waitFor({ state: 'detached' });
      await top('.till-figure').tap({ position: { x: 24, y: 22 } });
      await wait(400);

      // Between the round buttons — never the month under them (the browser gives a near miss to the closest button).
      const b = await top('[data-day-report-open]').boundingBox();
      await page.touchscreen.tap(b.x + b.width + 4, b.y + 22);
      await wait(400);
      check((await top('.till-sum').getAttribute('aria-expanded')) === 'false', 'a tap between the buttons does not unfold the month');
      if (await page.getByRole('dialog').count()) {
        await wait(500);
        await page.goBack();
        await page.getByRole('dialog').waitFor({ state: 'detached' });
        await wait(300);
      }

      // Each button — its own sheet.
      for (const [name, save] of [[w.in, 'in'], [w.out, 'out']]) {
        await top(`[data-till] button[aria-label="${name}"]`).tap();
        await page.getByRole('dialog').locator('[data-entry-save]').waitFor();
        await wait(500);
        const words = await page.getByRole('dialog').locator('[data-entry-save]').innerText();
        check(S.lang === 'en' || words.toLowerCase().includes(save === 'in' ? 'приход' : 'расход'), `«${name}» opens its own sheet`, words);
        await page.goBack();
        await page.getByRole('dialog').waitFor({ state: 'detached' });
        await wait(300);
      }
      await top('[data-day-report-open]').tap();
      await page.locator('[data-day-figures]').waitFor();
      await wait(600);
      check(true, 'the symbol opens the day’s report');
      await page.goBack();
      await page.getByRole('dialog').waitFor({ state: 'detached' });

      // A long sum, then below zero.
      await add('in', 123456789);
      await wait(1500);
      f = await fits();
      check(f.gap >= 4 && f.right >= 0 && f.scroll <= 0, 'a million in the till fits', f);
      await shot('4-long');
      await add('out', 123456789 + 9000000);
      await wait(1500);
      f = await fits();
      check((await top('[data-till]').getAttribute('data-negative')) !== null && w.minus.test(await top('[data-cash-minus]').innerText()) && f.gap >= 4, 'below zero: red, and says what to do', f);
      await shot('5-minus');

      // A month gone: the day the sum is of, no «сегодня».
      await page.goto(BASE + '#/money?tab=book&month=2026-10');
      await wait(1200);
      check((await top('[data-till-day]').count()) === 0 && /31\/10/.test(await top('.till-day').innerText()), 'a past month: «на 31/10»', await top('.till-day').innerText());
      await shot('6-past');
    }
  } catch (e) {
    check(false, 'ran to the end', e.message.slice(0, 400));
    await shot('9-stopped').catch(() => 0);
  }
  check(!errors.length, 'no errors in the console', errors);
  await ctx.close();
  console.log(say.join('\n'));
}

(async () => {
  const browser = await launch();
  await Promise.all(SCREENS.map((S) => screen(browser, S)));
  await browser.close();
  console.log(failed.length ? `\n${failed.length} FAILED` : '\nall passed');
  process.exit(failed.length ? 1 : 0);
})();
