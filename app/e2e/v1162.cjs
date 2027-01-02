const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * v1.162 — №36 «Сначала дни»: the Money Tracker opens on the net profit and its days in one card. A day touched — its sum, its cars and its result
 * there, the month stays; the finger led along the bars — the sum goes day by day, let go off them — the month; «Назад», the swipe from the edge
 * and «×» close the day, not the screen; up and down the page scrolls. The general expenses and the month's result right under; «Из чего прибыль»
 * folded; the tabs — rows at the end (a PC keeps them). Every figure is the app's own report (domain/reports.ts).
 *   node e2e/v1162.cjs [base]        ONLY=390|390en|320|desk — one of them
 * Shots — test-results/v1162/. Invented data only.
 */
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'v1162');
fs.mkdirSync(OUT, { recursive: true });
const SCREENS = [
  { name: '390', w: 390, h: 844, lang: 'ru', scheme: 'light' },
  { name: '390en', w: 390, h: 797, lang: 'en', scheme: 'light' },
  { name: '320', w: 320, h: 640, lang: 'en', scheme: 'dark' },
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

/** Two invented months: the last — cars paid on most days, a car at a loss, one with no cost, a receipt with no job; the one before — three cars. */
async function seed(page) {
  return page.evaluate(async () => {
    const { ensureSeed } = await import('/src/services/seed.ts');
    await ensureSeed();
    const { db } = await import('/src/db/db.ts');
    const { runAt } = await import('/src/domain/dates.ts');
    const { shiftMonth } = await import('/src/domain/payroll.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { quickInvoice, addPayment, addExpense } = await import('/src/services/money.ts');
    const { addIncome } = await import('/src/services/ledger.ts');
    const { saveOwner } = await import('/src/services/finance.ts');
    const { setOwnerTransport } = await import('/src/services/ownerApp.ts');
    setOwnerTransport(async () => ({ link: null, page: '', copies: [] }));
    await saveOwner({ name: 'Test Owner', categories: [] });
    const last = shiftMonth(new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 7), -1);
    const prev = shiftMonth(last, -1);
    const day = (m, d) => `${m}-${String(d).padStart(2, '0')}`;
    const at = (d, fn) => runAt(new Date(`${d}T12:00:00+04:00`).toISOString(), fn);
    const cats = await db.expenseCategories.toArray();
    const cat = (code) => cats.find((c) => c.code === code).id;
    const CARS = [['Toyota', 'Camry'], ['Nissan', 'Patrol'], ['Honda', 'Accord'], ['Hyundai', 'Elantra'], ['Kia', 'Sportage']];
    let n = 0;
    const job = async (d, labour, cost, price, pay = true) => {
      const [make, model] = CARS[n % CARS.length];
      n += 1;
      return at(d, async () => {
        const o = await checkIn({ plate: { emirate: 'DXB', code: 'Z', number: String(51000 + n * 7) }, make, model, name: `Test Client ${n}`, phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });
        await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Repair work', qty: 1, unitPriceFils: labour * 100 });
        if (price) await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Spare part', qty: 1, unitPriceFils: price * 100, ...(cost === null ? {} : { costPriceFils: cost * 100 }) });
        if (!pay) return o.id;
        const inv = await quickInvoice(o.id);
        await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: inv.totalFils });
        return o.id;
      });
    };
    const spend = (d, code, aed) => at(d, () => addExpense({ date: d, categoryId: cat(code), amountFils: aed * 100, vatFils: 0, method: 'transfer' }));
    for (const [d, l, c, p] of [[1, 600, 420, 640], [2, 950, 700, 1020], [4, 1400, 1180, 1650], [8, 720, 510, 760], [8, 300, 0, 0], [10, 1850, 1600, 2240], [12, 200, 1500, 300], [16, 640, 300, 450], [17, 900, null, 380], [20, 1100, 820, 1180], [24, 500, 200, 300]]) await job(day(last, d), l, c, p);
    await spend(day(last, 3), 'rent', 2600);
    await spend(day(last, 8), 'tools', 90);
    await spend(day(last, 26), 'utilities', 410);
    await spend(day(last, 20), 'parts', 145);
    await at(day(last, 16), () => addIncome({ category: 'other', amountFils: 32_000, method: 'cash', date: day(last, 16), note: 'Scrap' }));
    for (const d of [5, 14, 22]) await job(day(prev, d), 400, 100, 200);
    return { last, prev };
  });
}

/** What the app's own report says of these days. */
const told = (page, from, to) =>
  page.evaluate(
    async ([a, b]) => {
      // (v1.167: all that came less all that was paid — domain/monthMoney.ts.)
      const { loadFinance, reportOf } = await import('/src/services/finance.ts');
      const { costCategories } = await import('/src/domain/profit.ts');
      const { moneyOf } = await import('/src/domain/monthMoney.ts');
      const data = await loadFinance();
      const m = moneyOf(reportOf(data, { from: a, to: b }).ops, costCategories([...data.lookups.expenseCats.values()]));
      return { net: m.net, in: m.inFils, out: m.outFils, rest: -(m.out.find((g) => g.key === 'rest')?.fils ?? 0) };
    },
    [from, to],
  );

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
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${S.name}-${n}.png`) });
  const top = (sel) => page.locator(S.desk ? `${sel}:visible` : `.screen[data-role="top"] ${sel}`);
  const go = async (h) => (await page.evaluate((x) => void (location.hash = x), h), wait(900));
  const press = (loc) => (S.desk ? loc.click() : loc.tap());
  const sum = async () => Number(await top('[data-fin-top-sum]').first().getAttribute('data-fin-top-sum'));
  const open = async () => (await top('[data-fin-top]').first().getAttribute('data-fin-top-at')) ?? '';
  const hash = () => page.evaluate(() => location.hash);
  const scrolled = () => page.evaluate(() => document.querySelector('.screen[data-role="top"] .screen-scroll')?.scrollTop ?? window.scrollY);
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  /** The finger from point to point, a frame a step; `hold` — before it goes. */
  const drag = async (from, to, { steps = 24, hold = 0, up = true, each } = {}) => {
    await touch('touchStart', ...from);
    if (hold) await wait(hold);
    for (let i = 1; i <= steps; i++) {
      await touch('touchMove', from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps);
      await wait(16);
      if (each) await each();
    }
    if (up) await touch('touchEnd');
  };
  const barAt = async (d) => {
    // (In sight, above the tab bar.)
    await top(`[data-fin-bar="${d}"]`).evaluate((e) => {
      const r = e.getBoundingClientRect();
      if (r.top < 60 || r.bottom > innerHeight - 110) e.scrollIntoView({ block: 'center' });
    });
    const b = await top(`[data-fin-bar="${d}"]`).boundingBox();
    return [b.x + b.width / 2, b.y + b.height / 2];
  };
  /** Nothing sticks out of the screen or is cut, every button can be hit (the bars are caught by the nearest day). */
  const fits = async (what) => {
    const bad = await page.evaluate((desk) => {
      const out = [];
      const root = document.querySelector(desk ? '.fin' : '.screen[data-role="top"] .fin');
      for (const e of root.querySelectorAll('button:not(.fin-pbar), .fin-profit-row, .fin-top-label, .fin-profit-sum')) {
        if (!e.offsetParent || e.closest('[inert]')) continue;
        const r = e.getBoundingClientRect();
        if (r.left < -0.5 || r.right > innerWidth + 0.5) out.push(['out', e.textContent]);
        if (!e.closest('.fin-period') && e.scrollWidth > e.clientWidth + 1) out.push(['cut', e.textContent, e.scrollWidth, e.clientWidth]);
        if (!desk && e.tagName === 'BUTTON' && !e.closest('.fin-period') && r.height < 43.5) out.push(['small', e.textContent, r.height]);
      }
      const t = document.querySelector(desk ? '.desk-title' : '.screen[data-role="top"] .large-title');
      if (t && t.scrollWidth > t.clientWidth + 1) out.push(['title', t.textContent, t.scrollWidth, t.clientWidth]);
      return out;
    }, !!S.desk);
    check(!bad.length, `${what}: nothing cut, everything can be hit`, bad);
  };
  const monthUrl = (m, more = '') => `#/money/tracker?p=month&m=${m}${more}`;
  try {
    await page.goto(BASE + '#/money');
    await wait(2500);
    const { last, prev } = await seed(page);
    const d = (n) => `${last}-${String(n).padStart(2, '0')}`;
    const end = new Date(Date.UTC(+last.slice(0, 4), +last.slice(5), 0)).getUTCDate();
    const month = await told(page, d(1), d(end));
    await go('#/money');
    await press(top('[data-fin-open]').first());
    await top('[data-fin-top]').first().waitFor();
    await page.locator('[data-fin-period] .month-field button, [data-fin-period] [aria-label="Прошлый месяц"], [data-fin-period] [aria-label="Previous month"]').first().click();
    await top('[data-fin-bars]').first().waitFor();
    await wait(700);

    /* ---------- The month ---------- */
    check((await sum()) === month.net && (await open()) === '', 'the month: its net profit on top', [await sum(), month.net]);
    check((await top('[data-fin-bar]').count()) === end, 'a column each day of the month');
    const said = await top('[data-fin-profit]').evaluate((e) => [+e.dataset.finProfit, ...['in', 'out'].map((k) => +e.querySelector(`[data-fin-money="${k}"]`).dataset.fils)]);
    check(said[0] === said[1] - said[2] && said[1] === month.in && said[2] === month.out, 'what came less what went', said);
    const order = await page.evaluate((desk) => {
      const root = document.querySelector(desk ? '.fin' : '.screen[data-role="top"] .fin');
      return ['.fin-flows', '[data-fin-bars]', '[data-fin-notes]'].map((s) => root.querySelector(s).getBoundingClientRect().top);
    }, !!S.desk);
    check(order[0] < order[1] && order[1] < order[2], 'the two sums, the days, what is to know — in this order', order);
    check((await top('[data-fin-money="out"]').getAttribute('aria-expanded')) === 'false', '«Ушло» — folded');
    check((await page.locator('.fin .scroll-tabs:not([data-segmented]):visible').count()) === (S.desk ? 1 : 0) && (await top('[data-fin-rest-row]').count()) === (S.desk ? 0 : 5), S.desk ? 'a PC keeps its tabs' : 'the tabs are rows at the end');
    check(S.desk || (await page.locator('.screen[data-role="top"] .nav-heading').count()) === 0, 'the dates are said once');
    await fits('the month');
    await shot('1-month');

    /* ---------- A day ---------- */
    const eighth = await told(page, d(8), d(8));
    const tap = async (p) => (S.desk ? page.mouse.click(...p) : page.touchscreen.tap(...p));
    await tap(await barAt(d(8)));
    await wait(600);
    check((await open()) === d(8) && (await sum()) === eighth.net, 'a tap on the 8th — its sum on top', [await open(), await sum(), eighth.net]);
    const rows = await top('[data-fin-day-rows] [data-fin-profit-row]').evaluateAll((e) => e.map((x) => [x.dataset.finProfitRow, +x.dataset.fils]));
    check(rows.filter((x) => x[0] === 'came').length === 2 && rows.reduce((a, x) => a + x[1], 0) === eighth.net, 'its cars, its expenses — they add up to its sum', rows);
    check(/p=month|m=/.test(await hash()) && (await top('[data-fin-period] [aria-selected="true"]').innerText()).length > 0 && (await hash()).includes(`m=${last}`), 'the month stays where it was');
    check((await top('[data-fin-notes]').count()) === 0, 'the month’s own rows are away');
    await fits('the day');
    await shot('2-day');

    // «×» — the month; «Назад» — the month; twice — the screen it was opened from.
    await press(top('[data-fin-top-back]'));
    await wait(500);
    check((await open()) === '' && (await sum()) === month.net, '«×» — the month again');
    await tap(await barAt(d(3)));
    await wait(500);
    check((await sum()) < 0 && (await top('[data-fin-bar][aria-pressed="true"] [data-of="out"]').count()) === 1, 'a day of expenses only — a sum below zero, a bar down', await sum());
    await shot('3-loss');
    // Another day with one open: no step more.
    await tap(await barAt(d(4)));
    await wait(500);
    check((await open()) === d(4), 'a day after a day');
    await (S.desk ? page.goBack() : top('.nav-back').tap());
    await wait(700);
    check(/#\/money\/tracker/.test(await hash()) && (await open()) === '' && (await sum()) === month.net, '«Назад» closes the day, not the screen', await hash());

    // A car — its job; back — the day as it was.
    await tap(await barAt(d(8)));
    await wait(600);
    await press(top('[data-fin-profit-row="came"]').first());
    await wait(1200);
    check(/#\/orders\//.test(await hash()), 'a car of the day — its job', await hash());
    await page.goBack();
    await wait(1200);
    check((await open()) === d(8), 'back from the job — the same day');
    // The general expenses of the day — their list, the same sum.
    await press(top('[data-fin-day-rows] [data-fin-profit-row="rest"]'));
    await top('[data-fin-expenses]').waitFor();
    await wait(600);
    check(/90\.00/.test(await top('.fin-total b').innerText()) && !/2,600/.test(await top('[data-fin-expenses]').innerText()), 'the day’s general expenses — that day’s list', await top('.fin-total b').innerText());
    await page.goBack();
    await wait(900);

    /* ---------- The finger along the bars ---------- */
    if (!S.desk) {
      // The swipe from the edge: the day closes, the tracker stays.
      await drag([4, S.h / 2], [S.w * 0.8, S.h / 2 + 4], { steps: 12 });
      await wait(800);
      check(/#\/money\/tracker/.test(await hash()) && (await open()) === '', 'the swipe from the edge closes the day', [await hash(), await open()]);
      check(await page.evaluate(() => !document.querySelector('.screen[data-role="top"]').style.transform), 'the screen stands in its place');

      await page.evaluate(() => document.querySelector('.screen[data-role="top"] .screen-scroll').scrollTo(0, 0));
      await wait(200);
      const seen = [];
      const [from, to] = [await barAt(d(2)), await barAt(d(20))];
      const y0 = await scrolled();
      await page.evaluate(() => {
        window.__long = [];
        new PerformanceObserver((l) => window.__long.push(...l.getEntries().map((e) => Math.round(e.duration)))).observe({ entryTypes: ['longtask'] });
      });
      await drag(from, [to[0], to[1] + 14], { steps: 40, up: false, each: async () => seen.push(await open()) });
      const over = [await open(), await sum()];
      await shot('4-scrub');
      const twentieth = await told(page, d(20), d(20));
      check(new Set(seen.filter(Boolean)).size >= 17 && seen.filter(Boolean).every((x, i, a) => !i || x >= a[i - 1]), 'the finger led along — day by day', [...new Set(seen)]);
      check(over[0] === d(20) && over[1] === twentieth.net && !/on=/.test(await hash()), 'its sum on top while the finger is there, nothing picked yet', over);
      check((await scrolled()) === y0, 'the page does not scroll under it');
      await touch('touchEnd');
      await wait(600);
      check((await open()) === d(20) && /on=/.test(await hash()), 'let go on a day — it is open', await open());
      console.log(`  [${S.name}] long tasks while led: ${JSON.stringify(await page.evaluate(() => window.__long))}`);
      // Led off the bars and let go — the month.
      await drag(from, [to[0], from[1] - 20], { steps: 24, up: false });
      for (let i = 1; i <= 12; i++) {
        await touch('touchMove', to[0], from[1] - 20 - i * 14);
        await wait(16);
      }
      check((await sum()) === month.net, 'the finger off the bars — the month’s sum on top already', await sum());
      await touch('touchEnd');
      await wait(700);
      check((await open()) === '' && !/on=/.test(await hash()) && (await sum()) === month.net, 'let go off the bars — the month', [await open(), await hash()]);
      // Held still: that day's sum; let go — open.
      await drag(from, [from[0] + 1, from[1]], { steps: 2, hold: 320 });
      await wait(600);
      check((await open()) === d(2), 'held and let go — that day');
      await press(top('[data-fin-top-back]'));
      await wait(500);
      // Up and down — the page.
      await drag(from, [from[0] + 6, from[1] - 160], { steps: 14 });
      await wait(700);
      check((await scrolled()) > 40 && (await open()) === '' && !/on=/.test(await hash()), 'up and down from the bars the page scrolls, no day is opened', [await scrolled(), await open()]);
      await page.evaluate(() => document.querySelector('.screen[data-role="top"] .screen-scroll').scrollTo(0, 0));
      await wait(300);
      // Beside the bar — the bar meant.
      const nine = await barAt(d(9));
      await page.touchscreen.tap(...nine);
      await wait(600);
      check([d(8), d(10)].includes(await open()), 'an empty day between two — the nearest with money', await open());
    } else {
      // A mouse: over a day — its sum; away — the month; the day picked stays.
      await page.goBack();
      await wait(500);
      const ten = await barAt(d(10));
      await page.mouse.move(...ten);
      await wait(200);
      check((await open()) === d(10) && !/on=/.test(await hash()), 'the mouse over a day — its sum', await open());
      await page.mouse.move(20, 700);
      await wait(200);
      check((await open()) === '' && (await sum()) === month.net, 'the mouse away — the month');
      await tap(ten);
      await wait(400);
    }

    /* ---------- Other days asked for with a day open ---------- */
    const day = await open();
    await press(top('[data-fin-period] [role="tab"]').first());
    await wait(1100);
    const one = await told(page, day, day);
    check((await hash()).includes(`d=${day}`) && /p=day/.test(await hash()) && (await sum()) === one.net && (await top('[data-fin-bars]').count()) === 0, '«День» with a day open — that day', [day, await hash(), await sum(), one.net]);
    check((await top('[data-fin-day-rows]').count()) === 1 && (await top('[data-fin-notes]').count()) === 1, 'a day of its own: its cars, then what is to know');
    await fits('a day of its own');
    await shot('5-one-day');
    await press(top('[data-fin-period] [role="tab"]').nth(1));
    await wait(900);
    check((await top('[data-fin-bar]').count()) === 7, 'a week — seven columns');
    await fits('a week');
    await shot('6-week');
    // v1.164.1: a word and a number under each — never run into the next one's.
    const apart = () =>
      top('[data-fin-bars]').evaluate((root) => {
        // (the words themselves, not their boxes: one above the other each is as wide as its column)
        const at = [...root.querySelectorAll('.fin-pbar-day')].map((e) => {
          const words = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
          const day = [];
          while (words.nextNode()) {
            if (!words.currentNode.data.trim()) continue;
            const range = document.createRange();
            range.selectNodeContents(words.currentNode);
            day.push(range.getBoundingClientRect());
          }
          const of = (k, pick) => pick(...day.map((r) => r[k]));
          return { text: e.innerText.replace(/\s+/g, ' ').trim(), left: of('left', Math.min), right: of('right', Math.max), top: of('top', Math.min), bottom: of('bottom', Math.max), box: e.getBoundingClientRect() };
        });
        return { words: at.map((x) => x.text), gap: Math.min(...at.slice(1).map((x, i) => x.left - at[i].right)), inside: at.every((x) => x.bottom <= x.box.bottom + 1 && x.top >= x.box.top - 1) };
      });
    const week = await apart();
    check(week.gap >= 3 && week.inside && week.words.every((x) => /^\S+ \d+$/.test(x)), 'the days of a week stand apart', week);
    await press(top('[data-fin-period] [role="tab"]').nth(2));
    await wait(900);
    await tap(await barAt(d(16)));
    await wait(500);
    check((await open()) === d(16) && /Scrap/.test(await top('[data-fin-day-rows]').innerText()), 'the other money in — a row of its day');
    await page.locator('[data-fin-period] .month-field button, [data-fin-period] [aria-label="Прошлый месяц"], [data-fin-period] [aria-label="Previous month"]').first().click();
    await wait(1100);
    check((await open()) === '' && (await hash()).includes(`m=${prev}`) && !/on=/.test(await hash()), 'another month — no day open in it', await hash());
    if (!S.desk) {
      await top('.nav-back').tap();
      await wait(1000);
      check(/#\/money(\?|$)/.test(await hash()), '«Назад» from the other month — «Деньги», no step left behind', await hash());
    }

    /* ---------- What it is made of, what makes it unsure ---------- */
    await go(monthUrl(last));
    await press(top('[data-fin-money="out"]'));
    await wait(500);
    const made = Object.fromEntries(await top('[data-fin-out-rows] [data-fin-profit-row]').evaluateAll((e) => e.map((x) => [x.dataset.finProfitRow, +x.dataset.fils])));
    check(Object.values(made).reduce((a, x) => a + x, 0) === -month.out && made.rest === month.rest, 'the lines of «Ушло» add up to it', made);
    await fits('what it went on');
    await shot('7-why');
    await press(top('[data-fin-loose-open]'));
    await page.locator('.mantine-Modal-content .list-row').first().waitFor();
    await wait(500);
    check((await page.locator('.mantine-Modal-content .list-row').count()) === 1, 'a receipt with no job — its list');
    await page.keyboard.press('Escape');
    await wait(700);
    // (A car with no cost — said on «Инвойсы».)
    await go(`#/money/tracker/list?tab=invoices&p=month&m=${last}&only=noCost`);
    await top('[data-fin-only="noCost"][data-active="true"]').waitFor();
    check((await top('[data-fin-job]').count()) === 1, 'the car with no cost — on «Инвойсы»');
    await go(monthUrl(last));
    // «Остальное» — its list, with what it went on.
    if ((await top('[data-fin-money="out"]').getAttribute('aria-expanded')) === 'false') await press(top('[data-fin-money="out"]'));
    await wait(400);
    await press(top('[data-fin-out-rows] [data-fin-profit-row="rest"]'));
    await top('[data-fin-general] [data-fin-bar-cat]').first().waitFor();
    await wait(500);
    check((await top('[data-fin-general] [data-fin-bar-cat]').count()) === 2, 'the rest by what it went on — over its list');
    await shot('8-general');
    await press(top('[data-fin-general] [data-fin-bar-cat]').first());
    await wait(400);
    check(/410\.00/.test(await top('.fin-total b').innerText()) && (await top('[data-fin-expense]').count()) === 1, 'one of them — its expenses');
    await page.goBack();
    await wait(900);

    /* ---------- The rows that were the tabs ---------- */
    if (!S.desk) {
      for (const [row, sel] of [['invoices', '[data-fin-lists]'], ['expenses', '[data-fin-expenses]'], ['days', '[data-fin-days]'], ['owner', '[data-fin-owner]'], ['count', '[data-fin-count]']]) {
        await top(`[data-fin-rest-row="${row}"]`).tap();
        await top(sel).first().waitFor();
        await wait(600);
        const title = await top('.large-title').first().innerText();
        check(!/Money Tracker/.test(title) && (await hash()).includes(`m=${last}`), `«${title}» — its own screen, the same month`);
        await top('.nav-back').tap();
        await wait(900);
      }
      check((await top('[data-fin-top]').count()) === 1, 'and back');
      await page.evaluate(() => document.querySelector('.screen[data-role="top"] .screen-scroll').scrollTo(0, 99999));
      await wait(300);
      await shot('9-rest');
    }

    /* ---------- A long time, by its months; a month with nothing ---------- */
    await go(`#/money/tracker?p=custom&from=${prev.slice(0, 4) - 1}-01-01&to=${d(end)}`);
    check((await top('[data-fin-bar]').count()) === 2, 'a long time — a column a month, from the first with anything', await top('[data-fin-bar]').count());
    await tap(await barAt(prev));
    await wait(600);
    const before = await told(page, `${prev}-01`, `${prev}-31`);
    check((await open()) === prev && (await sum()) === before.net && (await top('[data-fin-open-month]').count()) === 1, 'a month of it — its sum and the way to its days');
    await fits('a month of a long time');
    await shot('10-months');
    await press(top('[data-fin-open-month]'));
    await wait(1100);
    check((await hash()).includes(`m=${prev}`) && (await open()) === '' && (await top('[data-fin-bar]').count()) > 27, 'its days', await hash());
    await go(monthUrl(`${+last.slice(0, 4) - 3}-04`));
    check((await sum()) === 0 && (await top('[data-fin-bars]').count()) === 0, 'a month with nothing — a plain zero, no empty picture');
    await shot('11-empty');
    // An address on a day: «×» leaves it with no step to go back to.
    await go(monthUrl(last, `&on=${d(10)}`));
    check((await open()) === d(10), 'an address of a day');
    await press(top('[data-fin-top-back]'));
    await wait(500);
    check((await open()) === '' && /#\/money\/tracker/.test(await hash()), '«×» — its month', await hash());
    await go(monthUrl(last, `&on=${prev}-05`));
    check((await open()) === '', 'a day of other days is no day of these');
    // A week of numbers of two figures — the widest words.
    await go(`#/money/tracker?p=week&d=${d(22)}`);
    const wide = await apart();
    check(wide.words.length === 7 && wide.gap >= 3 && wide.inside, 'two figures — apart too', wide);
    await shot('12-week-wide');

    /* ---------- «Проверьте операции» of the owner's app, a day open (v1.164.1) ---------- */
    await page.evaluate(async (date) => (await import('/src/services/ledger.ts')).addIncome({ category: 'other', amountFils: 50, method: 'cash', date, note: 'Even the cash' }), d(5));
    for (const how of ['touched', 'of the address']) {
      await go('#/money');
      if (how === 'touched') {
        await go(monthUrl(last));
        await tap(await barAt(d(10)));
        await wait(600);
      } else await go(monthUrl(last, `&on=${d(10)}`));
      check((await open()) === d(10), `a day open — ${how}`, await open());
      await press(top('[data-owner-app-open]').first());
      const ask = page.locator('[data-owner-app] .list-row').filter({ hasText: /Проверьте операции|Check the operations/ });
      await ask.waitFor();
      await wait(500);
      await press(ask);
      await wait(2200);
      const list = await page.evaluate(() => [...document.querySelectorAll('[data-fin-proposals]')].filter((x) => x.offsetParent).map((x) => ({ open: x.querySelector('[data-fin-proposals-open]').getAttribute('aria-expanded'), seen: x.getBoundingClientRect().top > 0 && x.getBoundingClientRect().top < innerHeight - 100, rows: x.querySelectorAll('[data-fin-row]').length })));
      check((await open()) === '' && /p=custom/.test(await hash()) && !/on=/.test(await hash()) && list.length === 1 && list[0].open === 'true' && list[0].seen && list[0].rows === 1, `…${how}: the operations themselves — unfolded, in sight`, [await hash(), list]);
      if (how === 'touched') await shot('13-to-check');
      await (S.desk ? page.goBack() : top('.nav-back').tap());
      await wait(900);
      check(!/\/money\/tracker/.test(await hash()) || !/on=/.test(await hash()), `…${how}: «Назад» is not the day again`, await hash());
    }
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
