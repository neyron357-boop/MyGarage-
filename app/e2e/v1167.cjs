const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * v1.167 — №6, variant 1 «Пришло − ушло»: the net profit of the Money Tracker is one subtraction — all that came less all that was paid. «Ушло»
 * touched — what it went on, each line its own list with the same sum; «Пришло» — its list. What is to come back from cars not paid for, by car.
 * The same sum from the other side: the cash and the account. A day — its own money. Every figure here is added up by hand.
 *   node e2e/v1167.cjs [base]        ONLY=390|390en|320|desk — one of them
 * Shots — test-results/v1167/. Invented data only.
 */
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const SHOTS = path.join(__dirname, '..', 'test-results', 'v1167');
fs.mkdirSync(SHOTS, { recursive: true });
const SCREENS = [
  { name: '390', w: 390, h: 844, lang: 'ru', scheme: 'light' },
  { name: '390en', w: 390, h: 797, lang: 'en', scheme: 'light' },
  { name: '320', w: 320, h: 640, lang: 'ru', scheme: 'dark' },
  { name: 'desk', w: 1440, h: 900, lang: 'ru', scheme: 'light', desk: true },
].filter((s) => !process.env.ONLY || process.env.ONLY === s.name);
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

/** An invented December: paid cars, one billed and not paid, one with a prepayment only, parts on credit, an old debt given back, the owner's money. */
const seed = (page) =>
  page.evaluate(async () => {
    const { ensureSeed } = await import('/src/services/seed.ts');
    await ensureSeed();
    const { db } = await import('/src/db/db.ts');
    const { runAt } = await import('/src/domain/dates.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { quickInvoice, addPayment, addExpense } = await import('/src/services/money.ts');
    const { addIncome } = await import('/src/services/ledger.ts');
    const { payCreditsNow } = await import('/src/services/debts.ts');
    const { saveOwner } = await import('/src/services/finance.ts');
    const { setOwnerTransport } = await import('/src/services/ownerApp.ts');
    setOwnerTransport(async () => ({ link: null, page: '', copies: [] }));
    await saveOwner({ name: 'Test Owner', categories: ['emil'] });
    const at = (d, fn) => runAt(new Date(`${d}T12:00:00+04:00`).toISOString(), fn);
    const dec = (d) => `2026-12-${String(d).padStart(2, '0')}`;
    const cats = await db.expenseCategories.toArray();
    const cat = (code) => cats.find((c) => c.code === code).id;
    const CARS = [['Toyota', 'Camry'], ['Nissan', 'Patrol'], ['Honda', 'Accord'], ['Hyundai', 'Elantra'], ['Kia', 'Sportage'], ['Mazda', '6']];
    let n = 0;
    const spend = (d, code, aed, more = {}) => at(d, () => addExpense({ date: d, categoryId: cat(code), amountFils: aed * 100, vatFils: 0, method: 'cash', overLimitComment: 'test', ...more }));
    const job = async (d, labour, part, { buy, how = 'cash', invoice = true, before } = {}) => {
      const [make, model] = CARS[n++ % CARS.length];
      const o = await at(d, () => checkIn({ plate: { emirate: 'DXB', code: 'Z', number: String(52000 + n * 7) }, make, model, name: `Test Client ${n}`, phone: '', docLanguage: 'en', complaint: '', arrivedNow: true }));
      await at(d, async () => {
        await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Repair work', qty: 1, unitPriceFils: labour * 100 });
        if (part) await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Spare part', qty: 1, unitPriceFils: part * 100 });
      });
      if (buy) await spend(d, 'parts', buy[0], { orderId: o.id, vendor: 'Test Spares', ...buy[1] });
      if (before) await at(d, () => addPayment(o.id, { kind: 'prepayment', method: 'cash', amountFils: before * 100 }));
      if (!invoice) return o.id;
      const inv = await at(d, () => quickInvoice(o.id));
      if (how) await at(d, () => addPayment(o.id, { kind: 'payment', method: how, amountFils: inv.totalFils }));
      return o.id;
    };
    const ids = {
      camry: await job(dec(5), 600, 640, { buy: [420] }),
      patrol: await job(dec(8), 1000, 0, { how: 'card' }),
      accord: await job(dec(8), 400, 600, { buy: [300, { method: 'credit' }] }),
      unpaid: await job(dec(12), 300, 200, { buy: [150], how: null }),
      ahead: await job(dec(14), 300, 900, { buy: [900], invoice: false, before: 500 }),
      owner: await job(dec(18), 200, 0, { how: 'outside' }),
    };
    await at(dec(2), () => addIncome({ category: 'emil', amountFils: 500_000, method: 'cash', date: dec(2) }));
    await at(dec(16), () => addIncome({ category: 'other', amountFils: 32_000, method: 'cash', date: dec(16), note: 'Scrap' }));
    await spend(dec(3), 'rent', 1000, { method: 'transfer' });
    await spend(dec(5), 'salaries', 700);
    await spend(dec(10), 'utilities', 210);
    await spend(dec(10), 'tools', 90);
    await spend(dec(20), 'parts', 45);
    await spend('2026-11-20', 'parts', 250, { method: 'credit', vendor: 'Test Spares' });
    const old = (await db.expenses.toArray()).find((e) => e.date === '2026-11-20');
    await at(dec(9), () => payCreditsNow([old.id], { amountFils: 25_000, method: 'cash', date: dec(9) }));
    return ids;
  });

// (Labour and parts with VAT 5 %: 1,302 + 1,050 + 1,050 paid, 500 ahead, 320 for scrap; 420 + 150 + 900 + 250 + 45 of parts.)
const IN = 422_200;
const OUT = 376_500;
const NET = IN - OUT;
const GROUPS = { parts: -176_500, staff: -70_000, rent: -100_000, rest: -30_000 };

async function screen(browser, S) {
  const errors = [];
  const say = [];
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
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|net::ERR|8787/.test(m.text()) && errors.push(m.text().slice(0, 300)));
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: path.join(SHOTS, `${S.name}-${n}.png`) });
  const top = (sel) => page.locator(S.desk ? `${sel}:visible` : `.screen[data-role="top"] ${sel}`);
  const go = async (h) => (await page.evaluate((x) => void (location.hash = x), h), wait(1000));
  const press = (loc) => (S.desk ? loc.click() : loc.tap());
  const back = async () => (await page.goBack(), wait(1000));
  const hash = () => page.evaluate(() => location.hash);
  const num = (loc, k) => loc.first().getAttribute(k).then(Number);
  const figures = async () => [await num(top('[data-fin-top-sum]'), 'data-fin-top-sum'), await num(top('[data-fin-money="in"]'), 'data-fils'), await num(top('[data-fin-money="out"]'), 'data-fils')];
  const rowsOf = (sel) => top(`${sel} [data-fin-profit-row]`).evaluateAll((e) => e.map((x) => [x.dataset.finProfitRow, +x.dataset.fils]));
  const total = async () => Math.round(Number((await top('.fin-total b').first().innerText()).replace(/[^\d.]/g, '')) * 100);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const fits = async (what) => {
    const bad = await page.evaluate((desk) => {
      const out = [];
      const root = document.querySelector(desk ? '.fin' : '.screen[data-role="top"] .fin');
      for (const e of root.querySelectorAll('button:not(.fin-pbar), .fin-profit-row, .fin-top-label, .fin-profit-sum, .fin-go-row, .fin-flow-row')) {
        if (!e.offsetParent || e.closest('[inert]')) continue;
        const r = e.getBoundingClientRect();
        if (!e.closest('.chip-row') && (r.left < -0.5 || r.right > innerWidth + 0.5)) out.push(['out', e.textContent]);
        if (!e.closest('.fin-period') && e.scrollWidth > e.clientWidth + 1) out.push(['cut', e.textContent, e.scrollWidth, e.clientWidth]);
        if (!desk && e.tagName === 'BUTTON' && !e.closest('.fin-period, .chip-row') && r.height < 43.5) out.push(['small', e.textContent, r.height]);
      }
      return out;
    }, !!S.desk);
    check(!bad.length, `${what}: nothing cut, everything can be hit`, bad);
  };
  const month = '#/money/tracker?p=month&m=2026-12';
  try {
    await page.goto(BASE + '#/money');
    await wait(2500);
    const ids = await seed(page);
    await go(month);
    await top('[data-fin-back]').waitFor();
    await wait(600);

    /* ---------- The month ---------- */
    check(same(await figures(), [NET, IN, OUT]), 'came − went = what is left', await figures());
    const wide = await top('.fin-flow-track i').evaluateAll((l) => l.map((e) => e.getBoundingClientRect().width));
    check(Math.abs(wide[1] / wide[0] - OUT / IN) < 0.01, 'the grey bar beside the green one — as the sums are', wide);
    check((await top('[data-fin-bar]').count()) === 31, 'its days under it');
    check((await num(top('[data-fin-back]'), 'data-fin-back')) === 55_000, 'still to come back: 150 billed and not paid, 400 over the prepayment');
    const ties = await top('[data-fin-ties="yes"]').innerText();
    check(/\+5,407\.00/.test(ties) && /\+50\.00/.test(ties) && /\+5,000\.00/.test(ties), 'the cash and the account — and the owner’s money in it', ties);
    check(/210\.00/.test(await top('[data-fin-past]').innerText()), 'what the owner took himself — said, in no sum');
    check((await page.evaluate(() => [...document.querySelectorAll('.fin [data-tone="good"]')].filter((e) => e.offsetParent && !e.closest('[inert]')).length)) === 1, 'one green sum on the screen');
    await fits('the month');
    await shot('1-month');

    await press(top('[data-fin-money="out"]'));
    await wait(600);
    const made = await rowsOf('[data-fin-out-rows]');
    check(same(Object.fromEntries(made), GROUPS) && made.reduce((s, x) => s + x[1], 0) === -OUT, '«Ушло» — what on, the same sum', made);
    const parts = await top('[data-fin-profit-row="parts"]').innerText();
    check(/550\.00/.test(parts) && /300\.00/.test(parts), 'parts: not paid by customers yet, on credit', parts);
    await fits('«Ушло» unfolded');
    await shot('2-out');
    for (const [k, fils] of Object.entries(GROUPS)) {
      await press(top(`[data-fin-profit-row="${k}"]`));
      await top('[data-fin-expenses]').waitFor();
      await wait(700);
      check((await total()) === -fils && (await hash()).includes(`of=${k}`) && (await hash()).includes('m=2026-12'), `${k} — its list, the same sum`, [await total(), fils]);
      if (k === 'parts' || k === 'rest') await shot(`3-${k}`);
      if (k === 'parts') await fits('the list of parts');
      await back();
    }
    await press(top('[data-fin-money="in"]'));
    await top('[data-fin-income]').waitFor();
    await wait(700);
    check((await total()) === IN && (await top('[data-fin-row]').count()) === 5, '«Пришло» — its list, the same sum', await total());
    await fits('the list of what came');
    await shot('4-in');
    await press(top('[data-fin-of="prepaid"]'));
    await wait(400);
    check((await total()) === 50_000 && (await top('[data-fin-row]').count()) === 1, 'only the prepayments');
    await back();
    if (!(await top('[data-fin-top]').count())) await go(month);

    /* ---------- Still to come back ---------- */
    await press(top('[data-fin-back-open]'));
    await wait(700);
    const cars = await rowsOf('[data-fin-back]');
    check(same(cars, [['back', 40_000], ['back', 15_000]]), 'by car, the largest first', cars);
    await top('[data-fin-back]').scrollIntoViewIfNeeded();
    await fits('the cars');
    await shot('5-back');
    await press(top('[data-fin-back] [data-fin-profit-row]').first());
    await wait(1200);
    check((await hash()).includes(ids.ahead), 'a car — its job', await hash());
    await back();

    /* ---------- A day ---------- */
    await go(`${month}&on=2026-12-08`);
    await wait(600);
    check(same(await figures(), [210_000, 210_000, 0]), 'the 8th: two cars paid', await figures());
    await wait(900);
    check(same(await rowsOf('[data-fin-day-rows]'), [['came', 105_000], ['came', 105_000], ['parts', 0]]) || same(await rowsOf('[data-fin-day-rows]'), [['came', 105_000], ['came', 105_000], ['parts', -0]]), 'its cars, and what was taken on credit — in no sum', await rowsOf('[data-fin-day-rows]'));
    check(/750\.00/.test(await top('[data-fin-day-rows]').innerText()), 'what a car itself left stays its own: 1,050 − 300');
    check(await page.evaluate(() => [...document.querySelectorAll('[data-fin-out-rows]')].every((e) => e.closest('[inert]'))), 'nothing unfolds twice');
    await fits('a day');
    await shot('6-day');
    await go(`${month}&on=2026-12-14`);
    await wait(900);
    check(same(await figures(), [-40_000, 50_000, 90_000]), 'the 14th: a prepayment less the part — below zero', await figures());
    await shot('7-minus');
    await press(top('[data-fin-day-rows] [data-fin-profit-row="parts"]'));
    await top('[data-fin-expenses]').waitFor();
    await wait(600);
    check((await total()) === 90_000, 'its parts — that day’s list', await total());
    await back();

    /* ---------- The days add up ---------- */
    const added = await top('[data-fin-bar]').evaluateAll((l) => l.map((e) => e.getAttribute('aria-label').match(/−?[\d,]+\.\d\d/g).map((x) => Math.round(Number(x.replace('−', '-').replace(/,/g, '')) * 100))).reduce((s, x) => s.map((y, i) => y + x[i]), [0, 0, 0]));
    check(same(added, [IN, OUT, NET]), 'the days add up to the month', added);

    /* ---------- The expenses tab: what it has more ---------- */
    await go('#/money/tracker/list?p=month&m=2026-12&tab=expenses');
    await wait(600);
    check((await total()) === OUT + 30_000, '«Все» — with what was bought on credit', await total());

    /* ---------- A sum said to be the owner's — out of it at once ---------- */
    await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const { setOpType } = await import('/src/services/finance.ts');
      const i = (await db.incomes.toArray()).find((x) => x.amountFils === 32_000);
      await setOpType(`income:${i.id}`, 'owner_cash_advance');
    });
    await go(month);
    await wait(1200);
    check(same(await figures(), [NET - 32_000, IN - 32_000, OUT]), 'said to be the owner’s money — no income', await figures());
    /* ---------- Outside work of a car not paid for; a shop's money back; a group that month has none of ---------- */
    await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const { runAt } = await import('/src/domain/dates.ts');
      const { addExpense } = await import('/src/services/money.ts');
      const { addIncome } = await import('/src/services/ledger.ts');
      const cats = await db.expenseCategories.toArray();
      const orders = await db.orders.toArray();
      const plate = async (model) => orders.find((o) => o.id && cars.get(o.vehicleId)?.model === model);
      const cars = new Map((await db.vehicles.toArray()).map((v) => [v.id, v]));
      const waits = await plate('Elantra');
      const paid = await plate('Accord');
      await runAt('2026-12-22T08:00:00.000Z', () => addExpense({ date: '2026-12-22', categoryId: cats.find((c) => c.code === 'subcontract').id, amountFils: 12_000, vatFils: 0, method: 'cash', orderId: waits.id, overLimitComment: 'test' }));
      await runAt('2026-12-08T09:00:00.000Z', () => addIncome({ category: 'supplier_refund', amountFils: 7_000, method: 'cash', date: '2026-12-08', orderId: paid.id, vehicleId: paid.vehicleId }));
    });
    await page.evaluate(async () => {
      const { runAt } = await import('/src/domain/dates.ts');
      const { addVoucher } = await import('/src/services/vouchers.ts');
      await runAt('2026-12-24T08:00:00.000Z', () => addVoucher({ to: { kind: 'new', name: 'Test Spares' }, amountFils: 20_000, method: 'cash', date: '2026-12-24' }));
    });
    await go('#/money/tracker/list?p=day&d=2026-12-24&tab=expenses&of=parts');
    await wait(900);
    check((await total()) === 20_000 && /Детали на машины|Parts for cars/.test(await (S.desk ? page.locator('.desk-title') : top('.large-title')).first().innerText()), 'a voucher left at a shop — in its list’s sum; the list is named by its line', await total());
    await go(month);
    await wait(1200);
    if ((await top('[data-fin-money="out"]').getAttribute('aria-expanded')) === 'false') await press(top('[data-fin-money="out"]'));
    await wait(600);
    check(/120\.00\D+−120\.00/s.test(await top('[data-fin-out-rows] [data-fin-profit-row="outside"]').innerText()) && /550\.00/.test(await top('[data-fin-out-rows] [data-fin-profit-row="parts"]').innerText()), 'each line says its own: outside work, parts', await top('[data-fin-out-rows]').innerText());
    await go(`${month}&on=2026-12-08`);
    await wait(700);
    const mixed = await rowsOf('[data-fin-day-rows]');
    check(mixed.filter((x) => x[0] === 'came').map((x) => x[1]).sort((a, b) => a - b).join() === '7000,105000,105000' && /Вернул магазин|Shop gave back|back/i.test(await top('[data-fin-day-rows]').innerText()), 'a shop’s money back is not the customer’s payment', mixed);
    await shot('9-shop-back');
    await go('#/money/tracker/list?p=month&m=2026-12&tab=expenses&of=parts');
    await wait(500);
    check((await top('[data-fin-method="credit"]').count()) === 0, 'within a group — only the ways it was paid by');
    await go('#/money/tracker/list?p=month&m=2026-11&tab=expenses&of=rent');
    await wait(500);
    check((await total()) === 0 && (await top('[data-fin-of="rent"][data-active="true"]').count()) === 1, 'a month without it — the group asked for is still said');

    await go('#/money/tracker?p=month&m=2024-04');
    check(same(await figures(), [0, 0, 0]) && (await top('[data-fin-notes]').count()) === 0, 'a month with nothing — a plain zero', [await figures(), await top('[data-fin-notes]').count()]);
    await shot('8-empty');
  } catch (e) {
    check(false, `broke: ${e.message.slice(0, 400)}`);
    await shot('broke').catch(() => undefined);
  }
  check(!errors.length, 'the console is clean', errors);
  console.log(say.join('\n'));
  await ctx.close();
}

(async () => {
  const browser = await launch();
  await Promise.all(SCREENS.map((s) => screen(browser, s)));
  await browser.close();
  console.log(failed.length ? `\n${failed.length} failed` : '\nall passed');
  process.exit(failed.length ? 1 : 0);
})();
