const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.116 — the net profit made over (the owner, 24/12: «внутри инвойса есть расходы на запчасти… вот это разделить, оставить чистую прибыль из
 * инвойса… то, что не касается расходов данного автомобиля, не нужно минусовать из чистой прибыли других автомобилей… показатели понятны одним
 * взглядом»); v1.117 the same day — only money that came in («неоплаченных не отображать, не считать… только если оплатили фактически»).
 * An invented month typed through the app's own services on a clock set to its days. On a phone and on a PC:
 * - a day: what customers paid, what those very cars cost (a part bought the day before too), the profit; the garage's own expenses and the
 *   day's result; an invoice not paid is nowhere; what was bought for another car, a prepayment are said and counted in nothing; the month —
 *   the sum of its days; paid in part — the car's cost first;
 * - every figure tapped opens its own list with the same sum: the invoices, the general expenses, the other cars, the prepayments, the
 *   other money in;
 * - «Инвойсы» (v1.118, №138: the page «Отчёт» is gone, its lists are the tracker's tab) — each invoice with its own profit, the same as the
 *   job says; its filters; the receipts with no job from the card itself; the accountant's CSV in the export; the old address «#/reports»;
 * - the days as bars: a tap says the day, another opens it; the cash card adds up; nothing past the edge, no errors.
 * Shots — test-results/v1116/. `DARK=1` — the dark theme, `LANG_UI=en` — English, `W=320` — the phone's width, `WHERE=desk|phone` — one of the two.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5173/ node e2e/v1116.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const EN = process.env.LANG_UI === 'en';
const DARK = !!process.env.DARK;
const W = Number(process.env.W || 390);
const OUT = path.join(__dirname, '..', 'test-results', `v1116${EN ? '-en' : ''}${DARK ? '-dark' : ''}${W !== 390 ? `-${W}` : ''}`);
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

const TODAY = '2027-03-23';
const at = (day, hhmm = '10:00') => new Date(`${day}T${hhmm}:00+04:00`);

/** The invented month: what each day has, through the services, on its own day. */
async function seed(page) {
  const day = async (d, fn, arg) => {
    await page.clock.setFixedTime(at(d));
    return page.evaluate(fn, arg);
  };
  await day('2027-03-01', async () => {
    const { ensureSeed } = await import('/src/services/seed.ts');
    const { setOpeningBalances } = await import('/src/services/ledger.ts');
    const { saveOwner } = await import('/src/services/finance.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { quickInvoice, addPayment, addExpense, closeUnpaid } = Object.assign({}, await import('/src/services/money.ts'), await import('/src/services/flow.ts'));
    const { db } = await import('/src/db/db.ts');
    await ensureSeed();
    await setOpeningBalances(900_000, 0);
    await saveOwner({ name: 'Emil', categories: ['emil'] });
    const cat = async (code) => (await db.expenseCategories.where('code').equals(code).first()).id;
    window.__p = {
      cat,
      car: (make, model, number, name) => checkIn({ plate: { emirate: 'DXB', code: 'K', number }, make, model, name, phone: '', docLanguage: 'en', complaint: '', arrivedNow: true }),
      labour: (id, aed) => addItem(id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGE', qty: 1, unitPriceFils: aed * 100 }),
      part: (id, titleEn, cost, price, qty = 1) => addItem(id, { kind: 'part', block: 'A', titleEn, qty, unitPriceFils: price * 100, ...(cost === null ? {} : { costPriceFils: cost * 100 }) }),
      spend: async (date, code, aed, more = {}) => addExpense({ date, categoryId: await cat(code), amountFils: Math.round(aed * 100), vatFils: 0, method: 'cash', overLimitComment: 'test', ...more }),
      addItem,
      quickInvoice,
      addPayment,
      closeUnpaid,
    };
  });
  const ids = {};
  // A month of small jobs: labour, sometimes a part, sometimes rent and salaries — the shape of a garage's days.
  const CARS = [
    ['2027-03-02', 'Toyota', 'Camry', '11802', 'Omar Haddad', 900, 300, 480],
    ['2027-03-03', 'Honda', 'Accord', '20415', 'Sami Noor', 450, 0, 0],
    ['2027-03-05', 'Nissan', 'Sunny', '33077', 'Hala Yusuf', 700, 900, 1250],
    ['2027-03-08', 'Ford', 'Explorer', '40711', 'Peak Transport LLC', 2400, 2100, 2900],
    ['2027-03-09', 'Toyota', 'Hiace', '51820', 'Peak Transport LLC', 350, 0, 0],
    ['2027-03-11', 'Kia', 'Sportage', '62203', 'Rashid Karim', 1200, 640, 890],
    ['2027-03-15', 'Mitsubishi', 'Pajero', '73914', 'Lina Aziz', 1500, 1150, 1600],
    ['2027-03-17', 'Hyundai', 'Tucson', '80226', 'Omar Haddad', 300, 0, 0],
    ['2027-03-19', 'Lexus', 'ES', '91530', 'Nadia Faris', 2600, 1800, 2700],
  ];
  const carDay = async (c) => {
    ids[c[2]] = await day(
      c[0],
      async ([d, make, model, plate, name, labour, cost, price]) => {
        const p = window.__p;
        const o = await p.car(make, model, plate, name);
        await p.labour(o.id, labour);
        if (price) await p.part(o.id, 'BRAKE PADS FRONT', cost, price);
        const inv = await p.quickInvoice(o.id);
        // (The Sunny and the Hiace owe all of it, the Explorer and the Lexus — a part.)
        if (['Camry', 'Accord', 'Sportage', 'Tucson'].includes(model)) await p.addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: inv.totalFils });
        if (cost && model !== 'Explorer') await p.spend(d, 'parts', cost * 1.05, { orderId: o.id, vendor: 'Noor Spare Parts' });
        return o.id;
      },
      c,
    );
  };
  // (In the order of the days: an invoice is never of a day before the last one.)
  const until = async (d) => {
    while (CARS.length && CARS[0][0] < d) await carDay(CARS.shift());
  };
  await until('2027-03-04');
  await day('2027-03-04', async () => {
    const p = window.__p;
    await p.spend('2027-03-04', 'rent', 2200, { note: 'Rent' });
  });
  await until('2027-03-10');
  // Closed without payment; a part with no purchase price.
  ids.letGo = await day('2027-03-10', async () => {
    const p = window.__p;
    const o = await p.car('Jeep', 'Cherokee', '26119', 'Tarek Said');
    await p.labour(o.id, 300);
    await p.part(o.id, 'OIL FILTER', 80, 120);
    await p.quickInvoice(o.id);
    await p.closeUnpaid(o.id);
    return o.id;
  });
  await until('2027-03-12');
  ids.noCost = await day('2027-03-12', async () => {
    const p = window.__p;
    const o = await p.car('Mazda', 'CX-5', '15008', 'Yasin Malik');
    await p.labour(o.id, 200);
    await p.part(o.id, 'DOOR MIRROR LEFT', null, 380);
    const inv = await p.quickInvoice(o.id);
    await p.addPayment(o.id, { kind: 'payment', method: 'card', amountFils: inv.totalFils });
    return o.id;
  });
  await day('2027-03-13', async () => {
    const p = window.__p;
    await p.spend('2027-03-13', 'salaries', 1500, { note: 'Salary' });
    await p.spend('2027-03-13', 'parts', 185, { vendor: 'Gulf Bearings', note: 'Receipt with no car' });
    await p.spend('2027-03-13', 'tools', 140, { note: 'Rags and gloves' });
  });
  await until('2027-03-16');
  // Off the garage's own shelf (paid for when it was bought); a contractor's bill, and the line that says the same.
  await day('2027-03-15', async (id) => {
    const p = window.__p;
    const { db } = await import('/src/db/db.ts');
    const { editInvoice, quickInvoice } = await import('/src/services/flow.ts').then(async (f) => ({ ...f, ...(await import('/src/services/money.ts')) }));
    await editInvoice(id);
    const own = await p.part(id, 'WIPER BLADES', 40, 60);
    await db.items.update(own.id, { fromStock: { id: 'st1116', qty: 1, at: new Date().toISOString() } });
    await p.addItem(id, { kind: 'labor', block: 'A', titleEn: 'WHEEL ALIGNMENT', qty: 1, unitPriceFils: 15_000, costPriceFils: 10_000, outsource: { state: 'back' } });
    await quickInvoice(id);
    await p.spend('2027-03-15', 'subcontract', 105, { orderId: id, vendor: 'Star Alignment' });
  }, ids.Pajero);
  // An invoice from before the app, paid now.
  await day('2027-03-16', async (id) => {
    const { db } = await import('/src/db/db.ts');
    const { addDebtPayment } = await import('/src/services/debts.ts');
    const job = await db.orders.get(id);
    await db.historyInvoices.put({ id: 'h1116', customerId: job.customerId, vehicleId: job.vehicleId, template: 'B', numberKind: 'job', number: 'H-1', date: '2026-10-02', plateRaw: 'K 80226', plate: 'K-80226', vehicleText: 'Hyundai Tucson', lines: [], netFils: 90_000, vatFils: 0, totalFils: 90_000, source: { file: 'x.pdf', sha256: 'x', page: 1 }, importedAt: '' });
    await addDebtPayment({ customerId: job.customerId, amountFils: 90_000, method: 'cash' });
  }, ids.Camry);
  await until('2027-03-20');
  // Paid days after the invoice: whole; more than the car cost; less than it cost.
  await day('2027-03-20', async ([pajero, explorer, lexus]) => {
    const p = window.__p;
    const { db } = await import('/src/db/db.ts');
    const inv = (await db.invoices.where('orderId').equals(pajero).toArray()).find((i) => i.status === 'issued');
    await p.addPayment(pajero, { kind: 'payment', method: 'card', amountFils: inv.totalFils });
    await p.addPayment(explorer, { kind: 'payment', method: 'transfer', amountFils: 300_000 });
    await p.addPayment(lexus, { kind: 'payment', method: 'cash', amountFils: 100_000 });
  }, [ids.Pajero, ids.Explorer, ids.ES]);
  // The day of the owner's words. The part of one of its cars was bought the day before.
  ids.water = await day('2027-03-22', async () => {
    const p = window.__p;
    const o = await p.car('Toyota', 'Corolla', '37450', 'Omar Haddad');
    await p.part(o.id, 'WATER PUMP', 200, 400);
    await p.labour(o.id, 1000);
    await p.spend('2027-03-22', 'parts', 210, { orderId: o.id, vendor: 'Noor Spare Parts' });
    return o.id;
  });
  const last = await day(TODAY, async (water) => {
    const p = window.__p;
    const { addIncome } = await import('/src/services/ledger.ts');
    const inv = await p.quickInvoice(water);
    await p.addPayment(water, { kind: 'payment', method: 'cash', amountFils: inv.totalFils });
    const k = await p.car('Kia', 'Sorento', '48861', 'Peak Transport LLC');
    await p.labour(k.id, 600);
    await p.quickInvoice(k.id);
    const n = await p.car('Nissan', 'Patrol', '59972', 'Hala Yusuf');
    await p.part(n.id, 'GEARBOX', 2800, 3600);
    await p.spend('2027-03-23', 'parts', 2940, { orderId: n.id, vendor: 'Gearbox House' });
    await p.addPayment(n.id, { kind: 'prepayment', method: 'cash', amountFils: 50_000 });
    await p.spend('2027-03-23', 'utilities', 400, { note: 'Water and power' });
    await addIncome({ category: 'sales', amountFils: 12_000, method: 'cash' });
    await addIncome({ category: 'emil', amountFils: 200_000, method: 'cash' });
    return { kia: k.id, patrol: n.id };
  }, ids.water);
  // (From here the clock runs: a fixed one would hold the screens' moves half-way.)
  await page.clock.setSystemTime(at(TODAY, '18:00'));
  return { ...ids, ...last };
}

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what, more) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}${ok || more === undefined ? '' : ` ${JSON.stringify(more)}`}`);
    if (!ok) errors.push(what);
  };
  const PHONE = { viewport: { width: W, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };
  const DESK = { viewport: { width: 1440, height: 900 } };

  const run = async (name, opts) => {
    const phone = name === 'phone';
    const ctx = await browser.newContext({ locale: EN ? 'en-US' : 'ru-RU', timezoneId: 'Asia/Dubai', colorScheme: DARK ? 'dark' : 'light', ...opts });
    await ctx.addInitScript(
      ({ EN, DARK }) => {
        localStorage.setItem('mygarage.feedback', '0');
        localStorage.setItem('mygarage.zamVoice', '0');
        localStorage.setItem('mygarage.zamSound', '0');
        localStorage.setItem('mygarage.lang', EN ? 'en' : 'ru');
        localStorage.setItem('mygarage.scheme', DARK ? 'dark' : 'light');
      },
      { EN, DARK },
    );
    const page = await ctx.newPage();
    page.setDefaultTimeout(12_000);
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text()) && errors.push(`${name}: ${m.text().slice(0, 200)}`));
    await page.clock.install({ time: at('2027-03-01', '08:00') });
    await page.goto(BASE, { timeout: 60_000 });
    await page.waitForTimeout(800);
    const ids = await seed(page);
    const go = async (hash) => {
      await page.goto(BASE + '#/');
      await page.waitForTimeout(150);
      await page.goto(BASE + hash);
      await page.locator('[data-fin-profit]').locator('visible=true').first().waitFor();
      await page.waitForTimeout(700);
      // (v1.167: what it went on — folded.)
      const f = page.locator('[data-fin-money="out"][aria-expanded="false"]').locator('visible=true').first();
      if (await f.count()) await f.click();
      await page.waitForTimeout(400);
    };
    const shot = async (n, full) => {
      await page.screenshot({ path: path.join(OUT, `${name}-${n}.png`) });
      if (!full) return;
      // The whole screen, piece by piece.
      for (let i = 1; i <= full; i++) {
        const more = await page.evaluate((phone) => {
          const el = phone ? document.querySelector('.screen[data-role="top"] .screen-scroll') : document.scrollingElement;
          const was = el.scrollTop;
          el.scrollTop += (phone ? el.clientHeight : innerHeight) - 140;
          return el.scrollTop > was + 20;
        }, phone);
        if (!more) break;
        await page.waitForTimeout(350);
        await page.screenshot({ path: path.join(OUT, `${name}-${n}-${i + 1}.png`) });
      }
      await page.evaluate((phone) => ((phone ? document.querySelector('.screen[data-role="top"] .screen-scroll') : document.scrollingElement).scrollTop = 0), phone);
    };
    /** Words or figures past the screen's edge, cut in their own box, or laid on one another inside a line. */
    const spills = () =>
      page.evaluate(() => {
        const W = document.documentElement.clientWidth;
        const seen = (e) => e.offsetParent && !e.closest('.chip-row, .fade-row, .scroll-tabs, [inert], .screen[data-role="under"]');
        const bad = [...document.querySelectorAll('button, p, span, b, li, a')]
          .filter((e) => seen(e) && e.children.length === 0 && (e.textContent || '').trim())
          .filter((e) => {
            const r = e.getBoundingClientRect();
            return r.width && (r.right > W + 1 || r.left < -1);
          })
          .map((e) => `edge ${e.textContent.slice(0, 40)}`);
        for (const row of document.querySelectorAll('.fin-profit-row, .fin-go-row, .fin-bar-row, .fin-job, .fin-card-sum')) {
          if (!seen(row)) continue;
          const kids = [...row.children].map((c) => c.getBoundingClientRect()).filter((r) => r.width);
          for (let i = 1; i < kids.length; i++) if (kids[i].left < kids[i - 1].right - 1 && Math.abs(kids[i].top - kids[i - 1].top) < 20) bad.push(`over ${row.textContent.slice(0, 50)}`);
          if (row.scrollWidth > row.clientWidth + 1) bad.push(`wide ${row.textContent.slice(0, 50)}`);
        }
        for (const e of document.querySelectorAll('.fin *')) if (seen(e) && !e.closest('.fin-stepper, .mantine-Button-root') && e.clientWidth && e.children.length === 0 && (e.textContent || '').trim() && e.scrollWidth > e.clientWidth + 1) bad.push(`cut ${e.textContent.slice(0, 40)}`);
        return bad;
      });
    const card = () =>
      page.evaluate(() => {
        const c = [...document.querySelectorAll('[data-fin-profit]')].find((e) => e.offsetParent && !e.closest('.screen[data-role="under"]'));
        const flow = (k) => Number(c.querySelector(`[data-fin-money="${k}"]`).dataset.fils);
        return { net: Number(c.dataset.finProfit), in: flow('in'), out: flow('out'), back: Number(c.querySelector('[data-fin-back]')?.dataset.finBack ?? 0), sum: c.querySelector('.fin-profit-sum').textContent, rows: Object.fromEntries([...c.querySelectorAll('[data-fin-day-rows] [data-fin-profit-row], [data-fin-out-rows] [data-fin-profit-row]')].filter((r) => !r.closest('[inert]')).map((r) => [r.dataset.finProfitRow, Number(r.dataset.fils)])), loose: c.querySelectorAll('[data-fin-loose-open]').length };
      });
    const total = async () => Math.round(Number((await page.locator('[data-fin-expenses] .fin-total b').innerText()).replace(/[^\d.]/g, '')) * 100);
    const row = (key) => page.locator(`[data-fin-profit-row="${key}"]`).locator('visible=true').first();

    try {
      /* ---------- a day ---------- */
      await go(`#/money/tracker?p=day&d=${TODAY}`);
      const d = await card();
      // 1,470 and a prepayment of 500 paid (630 more invoiced — nobody paid it), 120 of other money; the Patrol's gearbox 2,940, 400 of the garage's own; the owner's 2,000 is not earned.
      check(d.in === 209_000 && d.out === 334_000 && d.net === -125_000, `${name}: what came less what was paid that day`, d);
      check(d.rows.parts === -294_000 && d.rows.rest === -40_000, `${name}: what it went on`, d);
      check(d.back === 244_000, `${name}: the gearbox over the prepayment — to come back`, d);
      await shot('1-day');
      check((await spills()).length === 0, `${name}: a day — nothing past the edge`, await spills());
      await row('parts').click();
      await page.locator('[data-fin-expenses]').waitFor();
      await page.waitForTimeout(500);
      check((await total()) === 294_000, `${name}: «Детали на машины» — its list, the same sum`, await total());
      await go(`#/money/tracker?p=day&d=${TODAY}`);
      await row('rest').click();
      await page.locator('[data-fin-expenses]').waitFor();
      await page.waitForTimeout(500);
      check((await total()) === 40_000, `${name}: «Остальное» — its list, the same sum`, await total());
      await page.locator('[data-fin-method="all"]').click();
      await page.waitForTimeout(300);
      check((await total()) === 334_000, `${name}: «Все» — all money out of the day`, await total());

      /* ---------- the month ---------- */
      await go('#/money/tracker?p=month&m=2027-03');
      const m = await card();
      await shot('2-month', 4);
      check((await spills()).length === 0, `${name}: the month — nothing past the edge`, await spills());
      // (Added up by hand from the seed: VAT 5 % on the invoices.)
      check(m.in === 1_550_550 && m.out === 1_270_950 && m.net === 279_600, `${name}: the month — what came less what was paid`, m);
      check(m.rows.parts === -836_450 && m.rows.outside === -10_500 && m.rows.staff === -150_000 && m.rows.rent === -220_000 && m.rows.rest === -54_000, `${name}: what it went on`, m);
      check(m.back === 427_500 && m.loose === 1, `${name}: still to come back — the Sunny, the Lexus in part, the Patrol; a receipt with no car`, m);
      const days = await page.locator('[data-fin-bar]').locator('visible=true').evaluateAll((l) => l.map((e) => e.getAttribute('aria-label').match(/−?[\d,]+\.\d\d/g).map((x) => Math.round(Number(x.replace('−', '-').replace(/,/g, '')) * 100))).reduce((s, x) => s.map((y, i) => y + x[i]), [0, 0, 0]));
      check(days.join() === [m.in, m.out, m.net].join(), `${name}: the days add up to the month`, [days, m]);
      const report = await page.evaluate(async () => {
        const { loadReportRecords, reportFor } = await import('/src/services/report.ts');
        const r = reportFor(await loadReportRecords(), '2027-03-01', '2027-03-23');
        return { fromInvoices: r.jobs.reduce((s, j) => s + j.profit, 0), received: r.jobs.reduce((s, j) => s + j.received, 0), spent: r.jobs.reduce((s, j) => s + j.spent, 0), prepaid: r.prepaid.gross, other: r.otherIncome, cars: r.otherCars.gross };
      });
      // Every fils customers paid: on «Инвойсы», or waiting for an invoice, or for an old one.
      const paid = await page.evaluate(async () => (await (await import('/src/db/db.ts')).db.payments.toArray()).reduce((s, p) => s + p.amountFils, 0));
      check(paid === report.received + report.prepaid && m.in === paid + 90_000 + report.other, `${name}: all that customers paid, and nothing they did not`, [paid, report]);
      // The bars: a tap — the day, right there (v1.162), the month stays.
      const bar = page.locator('[data-fin-bar="2027-03-13"]').locator('visible=true');
      await bar.scrollIntoViewIfNeeded();
      await bar.click();
      const says = page.locator('[data-fin-day-rows]').locator('visible=true');
      await says.waitFor();
      check(/13\/03/.test(await page.locator('.fin-top-label').locator('visible=true').innerText()) && Number(await page.locator('[data-fin-top-sum]').locator('visible=true').getAttribute('data-fin-top-sum')) === -182_500 && /1,500\.00/.test(await says.innerText()), `${name}: a tap on a day — its figures`, await says.innerText());
      check(/m=2027-03/.test(page.url()) && /on=2027-03-13/.test(page.url()), `${name}: …the month stays`, page.url());
      await shot('3-bars');
      await page.waitForTimeout(500);
      // The cash card adds up (a phone: the cash is on «По дням»).
      await go('#/money/tracker?p=month&m=2027-03');
      if (!phone) {
      const cash = await page.evaluate(() => {
        const n = (e) => Math.round(Number(e.textContent.replace('−', '-').replace(/[^\d.-]/g, '')) * 100);
        const c = document.querySelector('[data-fin-cash]');
        return { closing: Number(c.dataset.finCash), cells: [...c.querySelectorAll('.fin-cash-fils')].map(n) };
      });
      check(cash.cells.reduce((a, b) => a + b, 0) === cash.closing, `${name}: the cash — was, came, went, there is`, cash);
      const owed = await page.locator('[data-fin-tile="owed"] .fin-kpi-value').innerText();
      check(/\d/.test(owed), `${name}: who owes the garage`, owed);
      await page.locator('[data-fin-cash]').click();
      } else await page.locator('[data-fin-rest-row="days"]').locator('visible=true').click();
      await page.locator('[data-fin-days] [data-fin-waterfall]').waitFor();
      await page.waitForTimeout(400);
      await shot('4-days');
      check((await spills()).length === 0, `${name}: «По дням» — nothing past the edge`, await spills());

      /* ---------- the invoices ---------- */
      await go('#/money/tracker?p=month&m=2027-03');
      check((await page.locator('[data-fin-profit-report]').count()) === 0, `${name}: no «Подробно» on the card`);
      await page.goto(BASE + '#/money/tracker/list?p=month&m=2027-03&tab=invoices');
      await page.locator('[data-fin-invoices]').waitFor();
      await page.waitForTimeout(900);
      check(/tab=invoices/.test(page.url()) && /m=2027-03/.test(page.url()), `${name}: «Инвойсы» — the same days`, page.url());
      await shot('5-invoices', 4);
      check((await spills()).length === 0, `${name}: «Инвойсы» — nothing past the edge`, await spills());
      check((await page.locator('.scroll-tabs [data-tab="overview"]').locator('visible=true').count()) === 0, `${name}: a figure's list — a screen of its own, without the row of tabs`);
      // …and the same from the row of tabs.
      await go('#/money/tracker?p=month&m=2027-03');
      await page.locator(phone ? '[data-fin-rest-row="invoices"]' : '.scroll-tabs [data-tab="invoices"]').locator('visible=true').click();
      await page.locator('[data-fin-invoices]').locator('visible=true').first().waitFor();
      await page.waitForTimeout(600);
      // (A phone: the tabs are rows at the end of the overview — v1.162.)
      const tabs = phone ? { n: 6, on: 'invoices', seen: true, page: await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth) } : await page.evaluate(() => {
        const row = [...document.querySelectorAll('.scroll-tabs')].find((x) => x.offsetParent && x.querySelector('[data-tab="invoices"]') && !x.closest('.screen[data-role="under"]'));
        const on = row.querySelector('[data-active="true"]').getBoundingClientRect();
        const box = row.getBoundingClientRect();
        return { n: row.querySelectorAll('[role="tab"]').length, on: row.querySelector('[data-active="true"]').dataset.tab, seen: on.left >= box.left - 1 && on.right <= box.right + 1, page: document.documentElement.scrollWidth <= innerWidth };
      });
      check(tabs.n === 6 && tabs.on === 'invoices' && tabs.seen && tabs.page, `${name}: six tabs, the one open in sight`, tabs);
      if (await page.locator('[data-fin-whole]').count()) await page.locator('[data-fin-whole]').click();
      await page.waitForTimeout(300);
      const jobs = await page.evaluate(() => [...document.querySelectorAll('[data-fin-job]')].map((r) => [r.dataset.finJob, Number(r.dataset.fils)]));
      const listed = Number(await page.locator('[data-fin-invoices-sum]').getAttribute('data-fin-invoices-sum'));
      const how = await page.locator('[data-fin-invoices] .fin-jobs-how').innerText();
      check(how.split(' − ').map((x) => Math.round(Number(x.replace(/,/g, '')) * 100)).join() === [report.received, report.spent].join(), `${name}: what was paid and what the cars cost`, [how, report]);
      check(jobs.length === 10 && ![ids.Sunny, ids.Hiace, ids.kia].some((x) => jobs.some(([id]) => id === x)) && listed === report.fromInvoices && jobs.reduce((s, [, f]) => s + f, 0) === listed, `${name}: each invoice with its profit — they add up`, [jobs.length, jobs.reduce((s, [, f]) => s + f, 0)]);
      const same = await page.evaluate(async (jobs) => {
        const { jobProfit } = await import('/src/domain/profit.ts');
        const { loadOrderBundle } = await import('/src/services/orders.ts');
        const { loadJobSpending } = await import('/src/services/jobSpending.ts');
        const { loadReportRecords, reportFor } = await import('/src/services/report.ts');
        const rows = new Map(reportFor(await loadReportRecords(), '2027-03-01', '2027-03-23').jobs.map((j) => [j.orderId, j]));
        const out = [];
        for (const [id, fils] of jobs) {
          const b = await loadOrderBundle(id);
          // (Paid in part — not all of it yet.)
          if (rows.get(id).part) continue;
          const p = jobProfit({ order: b.order, items: b.items, invoices: b.invoices, ...(await loadJobSpending(id)) });
          // (The own shelf's part is said on the row: the job takes its cost off.)
          if (p.profit !== fils - rows.get(id).stock) out.push([b.order.number, p.profit, fils, rows.get(id).stock]);
        }
        return out;
      }, jobs);
      check(!same.length, `${name}: the profit of an invoice is what its job says`, same);
      const inPart = await Promise.all([ids.Explorer, ids.ES].map((x) => page.locator(`[data-fin-job="${x}"]`).innerText()));
      // 3,000 paid, the car cost 2,205; 1,000 paid, it cost 1,890: no profit yet, and no loss.
      check(/795\.00/.test(inPart[0]) && /3,000\.00 − 2,205\.00/.test(inPart[0]) && /1,000\.00 − 1,000\.00/.test(inPart[1]) && /(оплачено|of)/.test(inPart[1]), `${name}: paid in part — the car's cost first`, inPart);
      const pajero = await page.locator(`[data-fin-job="${ids.Pajero}"]`).innerText();
      check(/42\.00/.test(pajero), `${name}: a part off the own shelf — said on the row`, pajero);
      await page.locator('[data-fin-only="noCost"]').click();
      await page.waitForTimeout(300);
      check((await page.locator('[data-fin-job]').count()) === 1, `${name}: «Без закупки» — the one car`);
      await shot('6-only');
      // The choice is the address's own: the job opened from the list, and back — the same list; another tab forgets it.
      await page.locator('[data-fin-job]').first().click();
      await page.waitForTimeout(900);
      await page.goBack();
      await page.waitForTimeout(900);
      check((await page.locator('[data-fin-only="noCost"][data-active="true"]').locator('visible=true').count()) === 1, `${name}: back from the job — the same list`, page.url());
      if (phone) await page.locator('.screen[data-role="top"] .nav-back').click();
      else await page.locator('.scroll-tabs [data-tab="overview"]').locator('visible=true').click();
      await page.waitForTimeout(900);
      check(!/only=/.test(page.url()), `${name}: another tab — the choice forgotten`, page.url());
      await page.locator('[data-fin-loose-open]').locator('visible=true').first().click();
      await page.locator('.mantine-Modal-content .list-row').first().waitFor();
      await page.waitForTimeout(400);
      check((await page.locator('.mantine-Modal-content .list-row').count()) === 1, `${name}: receipts with no car — their list`, await page.locator('.mantine-Modal-content .list-row').count());
      await shot('7-loose');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
      // «В отчёте» of such a receipt — on this very screen: its operation opens; «Назад» after it — a PC: the overview, then
      // «Деньги» (a phone too, v1.162: no row of tabs there — a step of the same screen), no tap that does nothing.
      const back = async () => {
        await page.locator(phone ? '.screen[data-role="top"] .nav-back' : '.desk-back').first().click();
        await page.waitForTimeout(1000);
      };
      // (by taps from the board: an address typed has no place in the history «Назад» counts by)
      await page.goto(BASE + '#/');
      await page.reload();
      await page.locator(phone ? '.tab-bar button[data-href="/money"]' : 'a[href="#/money"], [data-route="/money"]').locator('visible=true').first().click();
      await page.locator('[data-fin-open]').locator('visible=true').first().click();
      await page.locator('[data-fin-profit]').locator('visible=true').first().waitFor();
      await page.waitForTimeout(900);
      await page.locator('[data-fin-loose-open]').locator('visible=true').first().click();
      await page.locator('.mantine-Modal-content .list-row').first().click();
      await page.locator('[data-entry-more]').last().click(); // v1.163: in the sheet's «…»
      await page.locator('[data-fin-from-entry]').first().click();
      await page.waitForTimeout(1500);
      check((await page.locator('.mantine-Modal-content').locator('visible=true').count()) === 1 && /tab=days/.test(page.url()) && !/op=/.test(page.url()), `${name}: «В отчёте» of a receipt with no job — its operation, the list under it gone`, page.url());
      await shot('7-loose-op');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(800);
      await back();
      check(/money\/tracker$/.test(page.url()), `${name}: «Назад» once — the overview of the month`, page.url());
      await back();
      check(/#\/money$/.test(page.url()), `${name}: «Назад» — «Деньги»`, page.url());
      await go('#/money/tracker?p=month&m=2027-03');
      // The accountant's CSV: quiet in the export — a phone hands the three over at once, a PC saves them.
      await page.evaluate(() => {
        navigator.canShare = () => true;
        navigator.share = async (d) => void (window.__shared = d.files.map((f) => f.name));
      });
      const saved = [];
      page.on('download', (d) => saved.push(d.suggestedFilename()));
      await page.locator('[data-fin-export-open]').locator('visible=true').first().click();
      const csv = page.locator('[data-fin-csv]:not([disabled])');
      await csv.waitFor();
      await page.locator('[data-fin-pdf]:not([disabled])').waitFor({ timeout: 60_000 });
      await page.waitForTimeout(500);
      await shot('8-export');
      check((await spills()).length === 0, `${name}: the export — nothing past the edge`, await spills());
      await csv.click();
      await page.waitForTimeout(1500);
      const csvs = ['invoices', 'expenses', 'payments'].map((x) => `${x}-2027-03-01-2027-03-23.csv`).join();
      const given = phone ? await page.evaluate(() => window.__shared ?? []) : saved;
      check(given.join() === csvs, `${name}: the accountant's three files`, given);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(600);
      // The prepayment, the other money in: their own lists, in sight, the same sums.
      for (const [key, more] of [['prepaid', `[data-fin-car="${ids.patrol}"]`], ['other', '.fin-profit-row']]) {
        await page.goto(BASE + '#/money/tracker/list?p=month&m=2027-03&tab=invoices');
        await page.locator(`[data-fin-${key}] ${more}`).first().waitFor();
        await page.waitForTimeout(900);
        await page.locator(`[data-fin-${key}] .fin-card-title`).evaluate((e) => e.scrollIntoView({ block: 'center' }));
        await page.waitForTimeout(400);
        await shot(`6-${key}`);
        check((await spills()).length === 0, `${name}: ${key} — nothing past the edge`, await spills());
        const own = await page.evaluate((key) => {
          const c = document.querySelector(`[data-fin-${key}]`);
          const t = c.querySelector('.fin-card-title').getBoundingClientRect();
          const e = document.elementFromPoint(t.left + 20, t.top + t.height / 2);
          return { sum: Math.round(Number(c.querySelector('.fin-card-title .tnum').textContent.replace(/[^\d.]/g, '')) * 100), seen: !!e && c.contains(e) };
        }, key);
        check(own.sum === report[key] && own.seen, `${name}: ${key} — its own list, the same sum`, [own, report[key]]);
      }
      // What the job itself says: its profit is still to come.
      await page.goto(`${BASE}#/orders/${ids.Sunny}`);
      const own = page.locator('[data-job-earn]').locator('visible=true').first();
      await own.waitFor();
      await own.scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
      check(/когда оплатят|when it is paid/.test(await own.innerText()), `${name}: the job's own profit — when it is paid`, await own.innerText());
      await shot('6-job');
      // The money for invoices from before the app: its payments, on those days.
      await page.goto(BASE + '#/money/tracker/list?p=month&m=2027-03&tab=invoices');
      await page.locator('[data-fin-old]').locator('visible=true').click();
      await page.waitForTimeout(1200);
      const paidOld = await page.locator(phone ? '.screen[data-role="top"]' : 'body').innerText();
      check(/900\.00/.test(paidOld) && /16\/03|16 марта|16 March|March 16/.test(paidOld), `${name}: «Оплачены старые инвойсы» — the payment itself`, paidOld.slice(0, 300));
      check(await page.locator('[data-pays-old]').locator('visible=true').count(), `${name}: only what was paid for them`);
      await shot('6-old-paid');
      // A tap on the invoices: their list, its title in sight under the bar — and once: the address does not ask again.
      await go('#/money/tracker?p=month&m=2027-03');
      await page.locator(phone ? '[data-fin-rest-row="invoices"]' : '.scroll-tabs [data-tab="invoices"]').locator('visible=true').click();
      await page.locator('[data-fin-invoices]').waitFor();
      await page.waitForTimeout(900);
      const sight = await page.evaluate(() => {
        const t = document.querySelector('[data-fin-invoices] .fin-card-title').getBoundingClientRect();
        const e = document.elementFromPoint(t.left + 20, t.top + t.height / 2);
        return { top: t.top, seen: !!e?.closest('[data-fin-invoices]') };
      });
      check(sight.seen, `${name}: «Оплачено по инвойсам» — their list, its title in sight`, sight);
      check(/900\.00/.test(await page.locator('[data-fin-old]').locator('visible=true').innerText()), `${name}: the old invoices' money — said on «Инвойсы» too`);
      // The cars spent on whose money is of another day: by car, the card's own sum, each says why it is not counted.
      const others = page.locator('[data-fin-other-cars]').locator('visible=true');
      if (report.cars) {
        const said = await others.innerText();
        check(Math.round(Number((await others.locator('.fin-card-title .tnum').innerText()).replace(/[^\d.]/g, '')) * 100) === report.cars && (await others.locator('[data-fin-car]').count()) > 0, `${name}: the other cars — by car, the same sum`, said);
        check((await others.locator('.fin-job-sub').allInnerTexts()).every((x) => /инвойса ещё нет|ещё не оплачен|^оплачен|оплачено|без оплаты|no invoice yet|not paid yet|^paid|of |without payment/i.test(x)), `${name}: …and why each is not counted`, said);
      }
      // «Назад» — the card again, on the days asked for (v1.118: the list was written over it, and «Назад» left the tracker).
      if (phone) await page.locator('.screen[data-role="top"] .nav-back').first().click();
      else await page.locator('.scroll-tabs [data-tab="overview"]').locator('visible=true').click();
      await page.waitForTimeout(1000);
      const backTo = await card();
      check(/money\/tracker\?/.test(page.url()) && /m=2027-03/.test(page.url()) && backTo.net === m.net, `${name}: «Назад» from the list — the card, the same days`, [page.url(), backTo.net]);
      // The car with no cost: its chip on «Инвойсы».
      await page.goto(BASE + '#/money/tracker/list?p=month&m=2027-03&tab=invoices&only=noCost');
      await page.locator('[data-fin-only="noCost"][data-active="true"]').waitFor();
      await page.waitForTimeout(700);
      const seen = await page.evaluate(() => {
        const b = document.querySelector('[data-fin-job]').getBoundingClientRect();
        return b.top > 0 && b.bottom < innerHeight;
      });
      check(seen, `${name}: «Без закупки» by the address — that car in sight`);
      await page.locator('[data-fin-job]').first().click();
      await page.waitForTimeout(700);
      check(page.url().includes(ids.noCost), `${name}: …and its job`, page.url());
      // «Отчёты» is gone from the menus; its old address — the tracker, on the days it asks for.
      await go('#/reports?p=month&m=2027-03');
      const old = await card();
      check(old.net === m.net && old.in === m.in, `${name}: the old address — the same card, the same days`, [old, m]);
      await shot('9-old-address');
      await page.goto(BASE + (phone ? '#/more' : '#/'));
      if (phone) await page.locator('.more-menu').waitFor();
      await page.waitForTimeout(900);
      check((await page.locator('[data-route="/reports"]').count()) === 0, `${name}: no «Отчёты» in the menu`);
      await shot('9-menu');
      // A month with nothing.
      await page.goto(BASE + '#/money/tracker?p=month&m=2027-01&tab=invoices');
      await page.waitForTimeout(900);
      await shot('9-empty');
      check((await page.locator('[data-fin-lists]').locator('visible=true').count()) === 0 && /Оплаченных инвойсов нет|No paid invoices/.test(await page.locator(phone ? '.screen[data-role="top"]' : 'body').innerText()), `${name}: a month with nothing — said so`);
    } catch (e) {
      check(false, `${name}: ${e.message.split('\n')[0]}`);
      await page.screenshot({ path: path.join(OUT, `${name}-failed.png`) });
    }
    await ctx.close();
  };
  await Promise.all([['phone', PHONE], ['desk', DESK]].filter(([n]) => !process.env.WHERE || process.env.WHERE === n).map(([n, o]) => run(n, o)));
  await browser.close();
  console.log(errors.length ? `FAILED ${errors.length}\n${errors.join('\n')}` : 'v1.116 e2e: all ok');
  process.exit(errors.length ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
