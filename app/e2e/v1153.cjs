const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * v1.153 — №25 «Сошлось?»: the cash box asks in its card — «Да, сошлось» closes the day, «Другая сумма» is typed there with its reason, closed — «Отменить» and the
 * day's report; one day is not closed twice, a day forgotten closes as its own; «Внести / изъять» and the report — signs in the corner.
 * №20 «Одна цифра»: the job for the owner — the profit without VAT and its part, the line with no cost by its name (a tap — its price), the PDF with the message through
 * «Проверить и отправить» (the words put right there), and once it went — on the job's «История».
 * v1.154.1 — an expense forgotten, written after the count: the count had it gone — the box, the report, the owner's summary (the finding «проверка сведения»).
 * …and one of the very day an earlier day's box was counted on in the evening; a count taken back and back again leaves the cash as it was; so does
 * a way changed in the operation's sheet and its «Отменить». A short day counted 5.00 too many, its expense forgotten: 5.00 over is all that is left.
 * The next day short too: what its card said is written down, the day before keeps its own; the expense's sheet promises what comes of it.
 * WhatsApp is played in the page — nothing goes out; no server needed.
 *   node e2e/v1153.cjs [base]        ONLY=390|390en|320|desk — one of them
 * Shots — test-results/v1153/. Invented data only.
 */
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'v1153');
const BOSS = '971501110009@c.us';
const SCREENS = [
  { name: '390', w: 390, h: 844, lang: 'ru', scheme: 'light' },
  { name: '390en', w: 390, h: 844, lang: 'en', scheme: 'light' },
  { name: '320', w: 320, h: 640, lang: 'en', scheme: 'dark' },
  { name: 'desk', w: 1440, h: 900, lang: 'ru', scheme: 'light', desk: true },
].filter((s) => !process.env.ONLY || process.env.ONLY === s.name);
const W = {
  ru: { short: /Не хватает 10\.00/, closed: 'День закрыт', day: (d) => `${d} закрыт`, closes: (d) => `Закроется ${d}`, high: /нет закупки, прибыль завышена/, msg: 'Без закупки: SPARK PLUG SET — прибыль завышена', shown: /Владельцу на проверку/, two: 'Внести / изъять' },
  en: { short: /Short (by )?10\.00|10\.00/, closed: 'Day closed', day: (d) => `${d} closed`, closes: (d) => `Closes ${d}`, high: /no cost entered, profit too high/, msg: 'No cost entered: SPARK PLUG SET — the profit is too high', shown: /Sent to the owner to check/, two: 'Put in / take out' },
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

async function seed(page, lang) {
  return page.evaluate(async ([boss, docLanguage]) => {
    const { ensureSeed } = await import('/src/services/seed.ts');
    const { setWaTransport, refreshWa } = await import('/src/services/whatsapp.ts');
    const { saveWaAuto } = await import('/src/services/waAuto.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { setOpeningBalances, addIncome } = await import('/src/services/ledger.ts');
    const { addExpense } = await import('/src/services/money.ts');
    const { db } = await import('/src/db/db.ts');
    await ensureSeed();
    const world = { out: [] };
    window.__wa = world;
    setWaTransport(async (p, init) => {
      if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '2.3000', error: '', chats: 1, unread: 0, later: true };
      if (p === 'chats') return { chats: [{ id: boss, name: 'Test Owner', group: false, phone: boss.split('@')[0], unread: 0, t: Date.now(), archived: false, pinned: false, muted: false, self: false, last: null }], total: 1, unread: 0 };
      if (p === 'messages') return { messages: [], more: false };
      if (p === 'number') return { ok: true, chat: init.query.phone + '@c.us' };
      if (p === 'outbox') {
        if (init.method === 'POST') for (const x of init.body.items) if (!world.out.some((o) => o.key === x.key)) world.out.push({ ...x, state: 'sent', at: Date.now() });
        return { items: world.out.map((x) => ({ key: x.key, state: x.state, at: x.at, title: x.title })) };
      }
      return {};
    });
    await refreshWa();
    await saveWaAuto('boss', { to: { chat: boss, name: 'Test Owner' }, on: false });
    await setOpeningBalances(124000, 0);
    await addIncome({ category: 'sales', amountFils: 54900, method: 'cash' });
    const cat = (await db.expenseCategories.where('code').equals('parts').first()).id;
    await addExpense({ date: (await import('/src/domain/dates.ts')).dubaiDate(), categoryId: cat, amountFils: 18500, vatFils: 0, method: 'cash' });
    const o = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: '14341' }, make: 'Hyundai', model: 'Sonata', year: 2016, name: 'Test Client', phone: '+971500000031', docLanguage, complaint: 'Service', arrivedNow: true });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', qty: 1, unitPriceFils: 64738, costPriceFils: 41500 });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'SPARK PLUG SET', qty: 1, unitPriceFils: 40000 });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'BATTERY 70 AH', qty: 1, unitPriceFils: 50000, costPriceFils: 30000 });
    return o.id;
  }, [BOSS, lang]);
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
    // The page's clock can go on by days (`clock`): when money was written down never changes (db/moneyLog.ts `fixWritten`) — days are lived through.
    const Real = Date;
    window.__shift = 0;
    window.Date = class extends Real {
      constructor(...a) {
        super(...(a.length ? a : [Real.now() + window.__shift]));
      }
      static now() {
        return Real.now() + window.__shift;
      }
    };
    localStorage.setItem('mygarage.scheme', s);
    localStorage.setItem('mygarage.lang', l);
  }, [S.scheme, S.lang]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|net::ERR|8787/.test(m.text()) && errors.push(m.text().slice(0, 300)));
  const press = (loc) => (S.desk ? loc.click() : loc.tap());
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${S.name}-${n}.png`) });
  const go = async (h) => (await page.evaluate((x) => void (location.hash = x), h), wait(900));
  const top = (sel) => page.locator(S.desk ? `${sel}:visible` : `.screen[data-role="top"] ${sel}`);
  const db = (fn, arg) => page.evaluate(fn, arg);
  /** Everything of `sel` inside the screen, buttons ≥ 44, nothing cut. */
  const fits = async (sel, what) => {
    const bad = await page.locator(sel).last().evaluate((root, least) => {
      const out = [];
      const box = root.getBoundingClientRect();
      for (const b of root.querySelectorAll('button:not(.mantine-Modal-close)')) {
        const r = b.getBoundingClientRect();
        if (r.height < least) out.push(['small', b.innerText || b.getAttribute('aria-label'), r.height]);
        if (r.left < box.left - 1 || r.right > box.right + 1) out.push(['out', b.innerText]);
        const l = b.querySelector('.mantine-Button-label');
        if (l && l.scrollWidth > l.clientWidth + 1) out.push(['cut', b.innerText]);
      }
      const corner = root.querySelector('.cash-corner')?.getBoundingClientRect();
      const words = root.querySelector('.cash-ask-head');
      if (corner && words) {
        const g = document.createRange();
        g.selectNodeContents(words);
        for (const r of g.getClientRects()) if (r.right > corner.left && r.top < corner.bottom && r.bottom > corner.top) out.push(['under the signs', r.right, corner.left]);
      }
      if (root.scrollWidth > root.clientWidth + 1) out.push(['wide', root.scrollWidth]);
      return out;
    }, S.desk ? 29.5 : 43.5);
    check(!bad.length, `${what}: nothing cut, every button can be hit`, bad);
  };
  try {
    await page.goto(BASE + '#/money');
    await wait(2500);
    const job = await seed(page, 'en');

    /* ---------- №25 ---------- */
    await go('#/money?tab=cash');
    const card = page.locator('[data-cash-ask]:visible').first();
    await card.waitFor();
    await wait(700);
    check(/1,604\.00/.test(await card.innerText()) && /1,240\.00/.test(await card.innerText()) && /\+549\.00/.test(await card.innerText()) && /[-−]185\.00/.test(await card.innerText()), 'the card: what it should hold and what it is made of', await card.innerText());
    await fits('[data-cash-ask]:visible', 'asks');
    await shot('1-cash-ask');

    await press(card.locator('[data-cash-move]'));
    await page.locator('[data-cash-reasons]').waitFor();
    check((await page.locator('.mantine-Modal-title:visible').last().innerText()).trim() === w.two, 'the sign in the corner opens «Внести / изъять»');
    await wait(500);
    await shot('1a-move');
    await page.keyboard.press('Escape');
    await page.locator('[data-cash-reasons]').waitFor({ state: 'detached' });

    // Another amount: the field in the card, focused in the tap.
    await press(card.locator('[data-cash-other]'));
    const field = card.locator('input').first();
    check(await field.evaluate((x) => x === document.activeElement), 'another amount: its field is focused in the tap');
    await field.fill('1594');
    await wait(300);
    check(w.short.test(await card.locator('[data-cash-diff="short"]').innerText()), 'at once — how much is short', await card.innerText());
    await fits('[data-cash-ask]:visible', 'another amount');
    await shot('2-cash-short');
    await press(card.locator('[data-cash-close]'));
    await card.locator('[data-diff-reasons]').waitFor();
    check(!(await card.locator('[data-cash-close]').isEnabled()), 'no reason — it is not closed');
    await press(card.locator('[data-diff-reasons] .chip').first());
    await wait(300);
    await fits('[data-cash-ask]:visible', 'the reason');
    await shot('3-cash-why');
    await press(card.locator('[data-cash-close]'));
    await page.locator('[data-cash-ask="closed"]:visible').waitFor();
    await wait(600);
    const closings = () => db(async () => (await (await import('/src/db/db.ts')).db.cashClosings.toArray()).map((c) => ({ id: c.id, date: c.date, diff: c.diffFils, why: c.comment })));
    let list = await closings();
    check(list.length === 1 && list[0].diff === -1000 && !!list[0].why, 'closed with the difference and its reason', list);
    check((await card.innerText()).includes(w.closed), 'closed: said so');
    await fits('[data-cash-ask]:visible', 'closed');
    await shot('4-cash-closed');
    const again = await db(async () => (await import('/src/services/money.ts')).closeCashDay(159400).then(() => 'closed', (e) => e.code));
    check(again === 'err.dayClosed', 'the same day is not closed twice', again);

    // «Отменить» in the card, and that taken back too.
    await press(card.locator('[data-cash-reopen]'));
    await page.locator('[data-cash-ask="ask"]:visible').waitFor();
    check((await closings()).length === 0, '«Отменить» — the day is open again');
    const undo = page.locator('.mantine-Notification-root button').first();
    await wait(400);
    await shot('5-cash-undone');
    await press(undo);
    await page.locator('[data-cash-ask="closed"]:visible').waitFor();
    check((await closings()).length === 1, 'the undoing undone — closed as it was');
    await wait(400);
    await press(card.locator('[data-cash-reopen]'));
    await page.locator('[data-cash-ask="ask"]:visible').waitFor();
    await wait(400);

    // One tap.
    await press(card.locator('[data-cash-yes]'));
    await page.locator('[data-cash-ask="closed"]:visible').waitFor();
    list = await closings();
    check(list.length === 1 && list[0].diff === 0, '«Да, сошлось» — one tap closes the day', list);
    // (a second quick tap at the same place is not taken — ui/tapGuard.ts)
    await wait(900);
    await press(card.locator('[data-day-report-open]'));
    await page.locator('[data-day-report]').waitFor();
    await wait(600);
    await shot('6-report');
    await page.keyboard.press('Escape');
    await page.locator('[data-day-report]').waitFor({ state: 'detached' });

    // Cash moved — asked again; the count forgotten yesterday closes as yesterday's.
    await db(async () => (await import('/src/services/ledger.ts')).addIncome({ category: 'sales', amountFils: 5000, method: 'cash' }));
    await page.locator('[data-cash-ask="ask"]:visible').waitFor();
    check(true, 'cash moved after it — asked again');
    const y = await db(async () => {
      const { db: d } = await import('/src/db/db.ts');
      const { shiftDay, dubaiDate } = await import('/src/domain/dates.ts');
      const [today, day, before] = [dubaiDate(), shiftDay(dubaiDate(), -1), shiftDay(dubaiDate(), -2)];
      // (the clock turned a day back: the count is of the day before yesterday, the last sum — of yesterday)
      const back = (iso, n) => new Date(new Date(iso).getTime() - n * 86400000).toISOString();
      for (const c of await d.cashClosings.toArray()) await d.cashClosings.update(c.id, { date: before, closedAt: back(c.closedAt, 2) });
      for (const m of await d.cashMovements.toArray()) await d.cashMovements.update(m.id, { at: back(m.at, m.closingId ? 2 : 1) });
      for (const i of await d.incomes.toArray()) await d.incomes.update(i.id, { date: i.date === today && i.amountFils === 5000 ? day : before, createdAt: back(i.createdAt, i.amountFils === 5000 ? 1 : 2) });
      for (const e of await d.expenses.toArray()) await d.expenses.update(e.id, { date: before, createdAt: back(e.createdAt, 2) });
      return { day, shown: `${day.slice(8)}/${day.slice(5, 7)}` };
    });
    await page.locator(`[data-cash-day="${y.day}"]:visible`).waitFor();
    check((await card.innerText()).includes(w.closes(y.shown)), 'forgotten yesterday: says which day it closes', await card.innerText());
    await wait(400);
    await shot('7-cash-yesterday');
    await press(card.locator('[data-cash-yes]'));
    await page.locator('[data-cash-ask="closed"]:visible').waitFor();
    list = await closings();
    check(list.some((c) => c.date === y.day), 'closed as yesterday’s', list);
    check((await card.innerText()).includes(w.day(y.shown)), 'and says so');
    await wait(400);
    await shot('8-cash-yesterday-closed');

    /* v1.154.1: what a count held is told by the moment it was made. Cash on day 3, none counted; the morning of day 5 the box is 100.00 short as
       day 3's; the expense of day 4 written after it — the count had it gone: the box as it was, no difference, day 4 closed. (The page's clock goes on.) */
    const day = (n) => db(async ([n, from]) => (await import('/src/domain/dates.ts')).shiftDay(from, n), [n, y.day]);
    const clock = (d, hhmm) => db(([d, hhmm]) => void (window.__shift += new Date(`${d}T${hhmm}:00+04:00`).getTime() - Date.now()), [d, hhmm]);
    const ddmm = (d) => `${d.slice(8)}/${d.slice(5, 7)}`;
    const [d3, d4, d5, d6, d7, d8, d9, d10, d11, d12, d13] = await Promise.all([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map(day));
    const spend = (d, fils, method = 'cash') => db(async ([d, fils, method]) => {
      const { db: x } = await import('/src/db/db.ts');
      const cat = (await x.expenseCategories.where('code').equals('parts').first()).id;
      return (await (await import('/src/services/money.ts')).addExpense({ date: d, categoryId: cat, amountFils: fils, vatFils: 0, method, vendor: 'TEST SPARES' })).id;
    }, [d, fils, method]);
    const remarks = (...days) => db(async (list) => {
      const { loadDay, dayChecks } = await import('/src/services/dayReport.ts');
      return Promise.all(list.map(async (x) => (await dayChecks(await loadDay(x), 'en')).filter((c) => c.kind === 'count').length));
    }, days);
    await clock(d3, '15:00');
    await db(async () => (await import('/src/services/ledger.ts')).addIncome({ category: 'sales', amountFils: 10000, method: 'cash' }));
    await page.locator('[data-cash-ask="ask"]:visible').waitFor();
    await clock(d5, '09:00');
    await go('#/money?tab=ledger');
    await go('#/money?tab=cash');
    await page.locator(`[data-cash-ask="ask"][data-cash-day="${d3}"]:visible`).waitFor();
    await press(card.locator('[data-cash-other]'));
    await card.locator('input').first().fill('1654');
    await press(card.locator('[data-cash-close]'));
    await card.locator('[data-diff-reasons]').waitFor();
    await press(card.locator('[data-diff-reasons] .chip').nth(1));
    await wait(900);
    await press(card.locator('[data-cash-close]'));
    await page.locator('[data-cash-ask="closed"]:visible').waitFor();
    check((await card.locator('[data-cash-diff="short"]').count()) === 1 && (await card.innerText()).includes(w.day(ddmm(d3))), 'counted two days later, 100.00 short — as the day of its last cash', await card.innerText());
    check((await db(async (d) => (await import('/src/services/money.ts')).cashBoxFor(d), d4)) === undefined, 'a new expense of the day between promises nothing left in the box: that cash is counted');
    await clock(d5, '11:00');
    await spend(d4, 10000);
    await page.locator(`[data-cash-ask="closed"][data-cash-day="${d4}"]:visible`).waitFor();
    await wait(500);
    const after = await card.innerText();
    check(/1,654\.00/.test(after) && !(await card.locator('[data-cash-diff]').count()) && after.includes(w.day(ddmm(d4))), 'the expense of the day between, written after the count: the box as it was counted, no difference, not asked again', after);
    await fits('[data-cash-ask]:visible', 'closed, an expense forgotten');
    await shot('8a-cash-forgotten');
    check(JSON.stringify(await remarks(d3, d4, d5)) === '[0,0,0]', 'the report of none of these days asks for a count', await remarks(d3, d4, d5));

    // Paid by card in the morning, the box counted as an earlier day's, then the card was cash: that count had it gone too.
    await clock(d5, '18:00');
    await db(async () => (await import('/src/services/ledger.ts')).addIncome({ category: 'sales', amountFils: 10000, method: 'cash' }));
    await clock(d6, '08:30');
    const byCard = await spend(d6, 5000, 'card');
    await clock(d6, '09:00');
    await db(async () => (await import('/src/services/money.ts')).closeCashDay(170400, 'Test'));
    await clock(d6, '09:30');
    await db(async (id) => (await import('/src/services/entries.ts')).updateEntry({ source: 'expense', id }, { method: 'cash' }), byCard);
    await page.locator(`[data-cash-ask="closed"][data-cash-day="${d6}"]:visible`).waitFor();
    check(/1,704\.00/.test(await card.innerText()) && !(await card.locator('[data-cash-diff]').count()), 'the card was cash, put right after the count: that count had it gone', await card.innerText());

    // Counted in the evening; the next evening its forgotten expense: that day stays counted, the report of today has nothing to ask.
    await clock(d6, '18:00');
    await db(async () => (await import('/src/services/ledger.ts')).addIncome({ category: 'sales', amountFils: 10000, method: 'cash' }));
    await clock(d6, '19:00');
    await db(async () => (await import('/src/services/money.ts')).closeCashDay(170400, 'Test'));
    await clock(d7, '20:10');
    await spend(d6, 10000);
    await wait(900);
    check((await card.getAttribute('data-cash-ask')) === 'closed' && /1,704\.00/.test(await card.innerText()) && !(await card.locator('[data-cash-diff]').count()), 'an evening’s count, its expense written the next evening — closed, the same sum', await card.innerText());
    await press(card.locator('[data-day-report-open]'));
    await page.locator('[data-day-text]').waitFor();
    await page.waitForFunction(() => document.querySelector('textarea[data-day-text]')?.value);
    await wait(900);
    check(!(await page.locator('[data-day-checks]').count()), 'its report has no remark', await page.locator('[data-day-checks]').allInnerTexts());
    const text = await page.locator('textarea[data-day-text]').inputValue();
    check(text.includes(`1,704.00 — counted ${ddmm(d6)}, no cash moved since`), 'and says: counted, no cash moved since', text.slice(0, 200));
    await shot('8b-report-counted');
    await page.keyboard.press('Escape');
    await page.locator('[data-day-report]').waitFor({ state: 'detached' });
    const evening = await db(async () => (await import('/src/services/dailySummary.ts')).dayToSummarize(undefined, ''));
    check(evening === d7, 'no cash today: the owner’s summary is ready from 20:00', evening);

    // Cash on day 8, counted on the evening of day 9 — 50.00 short; the next morning the forgotten expense of day 9: the count had it gone.
    const refresh = async () => (await go('#/money?tab=ledger'), await go('#/money?tab=cash'));
    await clock(d8, '15:00');
    const sale = await db(async () => (await (await import('/src/services/ledger.ts')).addIncome({ category: 'sales', amountFils: 10000, method: 'cash' })).id);
    await clock(d9, '19:00');
    await refresh();
    await page.locator(`[data-cash-ask="ask"][data-cash-day="${d8}"]:visible`).waitFor();
    await press(card.locator('[data-cash-other]'));
    await card.locator('input').first().fill('1754');
    await press(card.locator('[data-cash-close]'));
    await card.locator('[data-diff-reasons]').waitFor();
    await press(card.locator('[data-diff-reasons] .chip').nth(1));
    await wait(900);
    await press(card.locator('[data-cash-close]'));
    await page.locator(`[data-cash-ask="closed"][data-cash-day="${d8}"]:visible`).waitFor();
    check((await card.locator('[data-cash-diff="short"]').count()) === 1, 'yesterday’s box counted in the evening, 50.00 short', await card.innerText());
    await clock(d10, '09:00');
    await refresh();
    await spend(d9, 5000);
    await page.locator(`[data-cash-ask="closed"][data-cash-day="${d9}"]:visible`).waitFor();
    await wait(500);
    const evened = await card.innerText();
    check(/1,754\.00/.test(evened) && !(await card.locator('[data-cash-diff]').count()), 'the expense of the day it was counted on, written the next morning: the same sum, no difference, not asked again', evened);
    check(JSON.stringify(await remarks(d8, d9, d10)) === '[0,0,0]', 'no report of these days asks for a count', await remarks(d8, d9, d10));
    await fits('[data-cash-ask]:visible', 'closed, an expense of the day of the count');
    await shot('8c-cash-evening-forgotten');

    // Counted; an earlier income moved to that day after it — open; the next day the count is taken back and back again: nothing has moved.
    await spend(d10, 1000);
    await clock(d10, '19:00');
    const count = await db(async () => (await (await import('/src/services/money.ts')).closeCashDay(174400)).id);
    await clock(d10, '20:00');
    await db(async ([id, date]) => (await import('/src/services/entries.ts')).updateEntry({ source: 'income', id }, { date }), [sale, d10]);
    await clock(d11, '09:00');
    await refresh();
    const box = () => db(async (id) => {
      const st = await (await import('/src/services/money.ts')).cashState();
      const c = await (await import('/src/db/db.ts')).db.cashClosings.get(id);
      return [st.expected, c?.diffFils, st.lines.length];
    }, count);
    const stood = await box();
    check(stood[0] === 184400 && stood[1] === 0 && /1,844\.00/.test(await card.innerText()), 'an income moved to the day after its count is in the box', stood);
    await db(async (id) => {
      const { removeEntry, restoreEntry } = await import('/src/services/entries.ts');
      await restoreEntry(await removeEntry({ source: 'closing', id }));
    }, count);
    await wait(700);
    check(JSON.stringify(await box()) === JSON.stringify(stood) && /1,844\.00/.test(await card.innerText()), 'the count taken back and back again: the box and its difference as they were', await box());
    await shot('8d-count-back');

    // Its way tapped by mistake on this next day, and «Отменить» at once: still not counted — not put into the count it came after.
    await press(top('[data-cash-lines] .list-row, .list-row').filter({ hasText: '100.00' }).first());
    const sheet = page.locator('.mantine-Modal-content:has([data-way="card"])');
    await sheet.waitFor();
    await wait(500);
    await press(sheet.locator('[data-way="card"]'));
    const toast = page.locator('.mantine-Notification-root').filter({ hasText: S.lang === 'ru' ? 'Отменить' : 'Undo' }).last();
    await toast.waitFor();
    await wait(500);
    check((await box())[0] === 174400, 'the way changed to the card: out of the box', await box());
    await shot('8e-way-changed');
    await press(toast.locator('button').filter({ hasText: S.lang === 'ru' ? 'Отменить' : 'Undo' }));
    await wait(900);
    check(JSON.stringify(await box()) === JSON.stringify(stood), '«Отменить» of the way: the box and the count as they were', await box());
    await page.keyboard.press('Escape');
    await sheet.waitFor({ state: 'detached' });
    await wait(400);
    await shot('8f-way-back');

    // A short day: 100.00 spent and not written, 5.00 too many in the drawer — 95.00 short at 13:30. The expense written the next morning is in that
    // count: 5.00 over, the box as it was. One more written for that day and taken back at once leaves no trace.
    await clock(d11, '13:30');
    await db(async () => (await import('/src/services/money.ts')).closeCashDay(174900, 'Test'));
    await clock(d12, '08:30');
    await refresh();
    check(/95\.00/.test(await card.locator('[data-cash-diff="short"]').innerText()), 'a short day, 95.00 short', await card.innerText());
    await spend(d11, 10000);
    await card.locator('[data-cash-diff="over"]').waitFor();
    await wait(500);
    const slip = await card.innerText();
    check(/1,749\.00/.test(slip) && /5\.00/.test(await card.locator('[data-cash-diff]').innerText()) && (await card.getAttribute('data-cash-ask')) === 'closed', 'the forgotten 100.00 written the next morning: 5.00 over, the box as it was counted', slip);
    await fits('[data-cash-ask]:visible', 'a short day, 5.00 over');
    await shot('8g-short-day');
    await db(async (date) => {
      const { addIncome } = await import('/src/services/ledger.ts');
      const { removeEntry } = await import('/src/services/entries.ts');
      await removeEntry({ source: 'income', id: (await addIncome({ date, category: 'sales', amountFils: 2000, method: 'cash' })).id });
    }, d11);
    await wait(700);
    check((await card.innerText()) === slip, 'an income of that day written and taken back at once: the box and the count as they were', await card.innerText());

    // The next day is short too, by a little more: «Не хватает 125.00» said before the button is what is written down, the day before keeps its 5.00.
    // Its 120.00 written the next morning by the sheet: no «в кассе останется» — the count had it gone — and the box stays as it was counted.
    await clock(d12, '12:00');
    await db(async () => (await import('/src/services/ledger.ts')).addIncome({ category: 'sales', amountFils: 20000, method: 'cash' }));
    await clock(d12, '13:30');
    await refresh();
    await press(card.locator('[data-cash-other]'));
    await card.locator('input').first().fill('1824');
    await wait(300);
    check(/125\.00/.test(await card.locator('[data-cash-diff="short"]').innerText()), 'the second short day: 125.00 short, said before the button', await card.innerText());
    await press(card.locator('[data-cash-close]'));
    await card.locator('[data-diff-reasons]').waitFor();
    await press(card.locator('[data-diff-reasons] .chip').nth(1));
    await wait(900);
    await press(card.locator('[data-cash-close]'));
    await page.locator('[data-cash-ask="closed"]:visible').waitFor();
    await wait(500);
    const outs = () => db(async () => (await (await import('/src/db/db.ts')).db.cashClosings.toArray()).sort((a, b) => a.closedAt.localeCompare(b.closedAt)).slice(-2).map((c) => c.diffFils));
    check(/125\.00/.test(await card.locator('[data-cash-diff="short"]').innerText()) && (await outs()).join() === '500,-12500', '…and written down so; the day before as it was', [await card.innerText(), await outs()]);
    await shot('8h-two-short-days');
    await clock(d13, '08:30');
    await go('#/money?tab=cash');
    await go('#/money?tab=ledger');
    await press(page.getByRole('button', { name: /^(Расход|Expense)$/ }).locator('visible=true').first());
    const entry = page.locator('.mantine-Modal-content:has([data-entry-save])');
    await entry.waitFor();
    await wait(600);
    await entry.locator('.money-big input').fill('120');
    await wait(400);
    check((await entry.locator('[data-way-row]').innerText()).includes('1,704.00'), 'an expense of today: 1,704.00 left', await entry.innerText());
    await press(entry.locator('[data-cat-row]'));
    await wait(450);
    await press(entry.locator('[data-cat="tools"]'));
    await wait(450);
    await press(entry.locator('button.entry-day-input'));
    await wait(600);
    if (Number(d12.slice(8)) > Number(d13.slice(8))) await press(page.locator('.mantine-DatePickerInput-calendarHeaderControl[data-direction="previous"]').locator('visible=true').first()), await wait(300);
    await press(page.locator('.mantine-DatePickerInput-day:not([data-outside])').filter({ hasText: new RegExp(`^${Number(d12.slice(8))}$`) }).locator('visible=true').first());
    await wait(600);
    check(!/\d/.test(await entry.locator('[data-way-row="cash"]').innerText()), '…of yesterday: the count had it gone — nothing said of the box', await entry.innerText());
    await shot('8i-yesterday-sheet');
    await press(entry.locator('[data-entry-save]'));
    await entry.waitFor({ state: 'detached' });
    await go('#/money?tab=cash');
    await wait(500);
    check(/1,824\.00/.test(await card.innerText()) && (await outs()).join() === '500,-500', 'written: the box as it was counted, each day out by its own 5.00', [await card.innerText(), await outs()]);
    await shot('8j-both-right');

    /* ---------- №20 ---------- */
    const openCheck = async () => {
      await go(`#/orders/${job}`);
      await wait(600);
      const b = top('.add-extra').filter({ has: page.locator('text=/Владельцу|Owner|owner/') }).first();
      await ((await b.count()) ? press(b) : press(top('.add-extra[aria-label*="ладельцу"], .add-extra[aria-label*="wner"]').first()));
      await page.locator('[data-owner-check]').waitFor({ timeout: 40000 });
      await wait(700);
    };
    await openCheck();
    const one = page.locator('.mantine-Modal-content:has([data-owner-check])');
    const words = await one.innerText();
    // 1,547.38 − 715.00 without VAT
    check(/832\.38/.test(words) && /54\s*%/.test(words) && /1,547\.38/.test(words) && /715\.00/.test(words), 'the profit without VAT, its part, what it is made of', words);
    check((await one.locator('[data-owner-gap]').count()) === 1 && w.high.test(words) && /SPARK PLUG SET/.test(words), 'the line with no cost — by its name');
    check(!(await one.locator('textarea').count()), 'no field of the message');
    await fits('.mantine-Modal-content:has([data-owner-check])', 'the owner’s check');
    await shot('9-owner');
    await press(one.locator('[data-owner-gap] .list-row').first());
    await page.locator('.price-sheet').waitFor();
    await wait(700);
    check(/SPARK PLUG/i.test(await page.locator('.mantine-Modal-content:has(.price-sheet)').innerText().catch(() => page.locator('.price-sheet').innerText())), 'a tap on it — its price');
    await shot('10-price');
    await page.keyboard.press('Escape');
    await wait(700);

    await openCheck();
    await press(one.locator('[data-owner-wa]'));
    const send = page.locator('[data-wa-ask^="ownercheck:"] button.mantine-Button-root').first();
    await send.waitFor();
    await wait(700);
    check((await page.locator('[data-owner-check]').count()) === 0, 'its sheet went, «Проверить и отправить» alone');
    check((await page.evaluate(() => window.__wa.out.length)) === 0, 'nothing has gone before «Отправить»');
    await shot('11-review');
    const cap = page.locator('[data-wa-ask^="ownercheck:"] textarea').first();
    const caption = (await cap.count()) ? await cap.inputValue() : await page.locator('[data-wa-ask^="ownercheck:"]').innerText();
    check(caption.includes(w.msg) || caption.includes(W.en.msg) || caption.includes(W.ru.msg), 'the message names the line and says the profit is too high', caption);
    if (await cap.count()) await cap.fill(`${caption}\nTest words`);
    await wait(300);
    await press(send);
    await page.waitForFunction(() => window.__wa.out.length === 1);
    const went = await page.evaluate(() => window.__wa.out.map((x) => ({ to: x.chat, mark: x.ownerCheck, mime: x.parts[0].mime, cap: x.parts[0].caption })));
    check(went[0].to === BOSS && !went[0].mark && went[0].mime === 'application/pdf' && /Test words$/.test(went[0].cap), 'the PDF to the owner with the words put right', went);
    await page.waitForFunction(async (id) => (await (await import('/src/db/db.ts')).db.events.where('orderId').equals(id).toArray()).some((e) => e.type === 'owner_shown'), job);
    check(true, 'it went — on the job’s journal');
    await go(`#/orders/${job}?tab=notes`);
    await wait(900);
    await page.getByText(w.shown).first().waitFor();
    check(/832\.38/.test(await page.locator(S.desk ? 'body' : '.screen[data-role="top"]').innerText()), '«История»: shown to the owner, with the profit he saw');
    await shot('12-history');
  } catch (e) {
    failed.push(`[${S.name}] ${e.message.split('\n')[0]}`);
    say.push(`✗ [${S.name}] ${e.message.slice(0, 700)}`);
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
