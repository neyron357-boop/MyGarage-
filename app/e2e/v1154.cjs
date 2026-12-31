const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * v1.154 — «Долги» and «По месяцам» (the owner's №26 option 4, №27 option 1, №28 option 1): the debtors are one list of rows — to the right «Оплата», to the left «Позвонить · Напомнить»;
 * a card opened says what is overdue and what is not yet, pays the overdue in one tap, and has only months under it; the months stand over the month open, a finger turns them;
 * a month with cars in the workshop asks before it closes, and any closing can be taken back.
 *   node e2e/v1154.cjs [base]        ONLY=390|en|320|desk — one of them
 * Shots — test-results/v1154/. Invented data only.
 */
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'v1154');
const SCREENS = [
  { name: '390', w: 390, h: 844, lang: 'ru', scheme: 'light' },
  { name: 'en', w: 390, h: 844, lang: 'en', scheme: 'light' },
  { name: '320', w: 320, h: 640, lang: 'en', scheme: 'dark' },
  { name: 'desk', w: 1440, h: 900, lang: 'ru', scheme: 'light', desk: true },
].filter((s) => !process.env.ONLY || process.env.ONLY === s.name);
const W = {
  ru: { pay: 'Оплата', call: 'Позвонить', remind: 'Напомнить', undo: 'Отменить', lock: 'Закрыть месяц', unlock: 'Открыть месяц', cancel: 'Отмена', sum: 'Сумма', cars: '2 машины' },
  en: { pay: 'Payment', call: 'Call', remind: 'Remind', undo: 'Undo', lock: 'Close the month', unlock: 'Open the month', cancel: 'Cancel', sum: 'Amount', cars: '2 cars' },
};
const failed = [];

async function launch() {
  // The project's own Chromium, the cloud session's, the PC's Chrome or Edge.
  for (const how of [{}, { executablePath: '/opt/pw-browsers/chromium' }, { channel: 'chrome' }, { channel: 'msedge' }]) {
    try {
      return await chromium.launch(how);
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

/** A company with four months — paid, half paid, overdue, not due yet — and two cars of this one in the workshop; people: overdue with two jobs, not due, with no term and no phone. */
async function seed(page) {
  return page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { runAt } = await import('/src/domain/dates.ts');
    const { issueInvoice, createDebt } = await import('/src/services/money.ts');
    const { addDebtPayment } = await import('/src/services/debts.ts');
    const { createCustomer, createVehicle } = await import('/src/services/customers.ts');
    const { createOrder, loadOrderBundle, bundleAmountDue } = await import('/src/services/orders.ts');
    const { addItem, setDone } = await import('/src/services/estimate.ts');
    const { approveAll } = await import('/src/services/flow.ts');
    const { demoSignature } = await import('/src/services/demoPhotos.ts');
    const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
    const [Y, M] = today.split('-').map(Number);
    /** Day `d` of the month `back` months ago — never after today. */
    const day = (back, d) => {
      const x = new Date(Date.UTC(Y, M - 1 - back, d)).toISOString().slice(0, 10);
      return back >= 0 && x > today ? today : x;
    };
    const at = (d, hm, fn) => runAt(new Date(`${d}T${hm}:00+04:00`).toISOString(), fn);
    const signature = await demoSignature(5);
    const car = (c, code, number, make, model) => createVehicle(c.id, { plate: { emirate: 'DXB', code, number }, make, model });
    const line = (o, fils) => addItem(o.id, { kind: 'labor', block: 'A', titleRu: 'Подвеска', titleEn: 'Suspension repair', unitPriceFils: fils });
    // One job gone on credit: its invoice on the day, the work — on it or `came` before; with a day signed or on account.
    const owe = async (c, v, d, fils, { came = d, due } = {}) => {
      const o = await at(came, '09:00', () => createOrder({ customerId: c.id, vehicleId: v.id, complaint: 'Test', arrivedNow: true }));
      await at(d, '10:00', async () => {
        await line(o, fils);
        await approveAll(o.id);
        for (const i of await db.items.where('orderId').equals(o.id).toArray()) if (!i.done) await setDone(i.id, true);
        await issueInvoice(o.id, 'tax_invoice', { day: d });
        if (due) await createDebt(o.id, bundleAmountDue(await loadOrderBundle(o.id)), due, signature);
        const left = new Date(`${d}T18:00:00+04:00`).toISOString();
        await db.orders.update(o.id, { stage: 'delivered', stageChangedAt: left, deliveredAt: left, outcome: 'completed' });
      });
    };
    const firm = await createCustomer({ name: 'Yusuf Rahman', phone: '050 700 1001', companyName: 'Palm Route Transport LLC', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'company' });
    const vans = [];
    for (const x of [['H', '20417', 'Toyota', 'Hiace'], ['H', '20418', 'Mitsubishi', 'Canter'], ['J', '61130', 'Nissan', 'Urvan'], ['M', '7754', 'Toyota', 'Hilux'], ['H', '20433', 'Toyota', 'Coaster']]) vans.push(await car(firm, ...x));
    const go = async (back, rows) => { for (const [d, v, fils, came] of rows) await owe(firm, vans[v], day(back, d), fils, came ? { came } : {}); };
    await go(3, [[4, 0, 42000], [11, 2, 96000]]);
    await go(2, [[3, 1, 118000], [8, 3, 24000], [21, 0, 36000]]);
    await addDebtPayment({ customerId: firm.id, amountFils: 144900, method: 'transfer', date: day(2, 6), note: '' });
    await addDebtPayment({ customerId: firm.id, amountFils: 80000, method: 'transfer', date: day(1, 14), note: '' });
    await go(1, [[1, 3, 64000], [2, 2, 128000], [4, 1, 41000], [6, 4, 17000], [9, 3, 139000], [15, 1, 176000, day(2, 27)], [17, 0, 29000], [22, 4, 97000], [25, 2, 53000], [27, 1, 15000]]);
    await go(0, [[1, 1, 137500], [3, 0, 98000]]);
    for (const v of [2, 4, 4]) {
      const o = await at(today, '09:30', () => createOrder({ customerId: firm.id, vehicleId: vans[v].id, complaint: 'Test', arrivedNow: true }));
      await line(o, 45000);
      await approveAll(o.id);
    }
    const person = (name, phone) => createCustomer({ name, phone, preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    const daniel = await person('Daniel Costa', '050 700 1003');
    const civic = await car(daniel, 'P', '3391', 'Honda', 'Civic');
    await owe(daniel, civic, day(1, 9), 75000, { due: day(1, 24) });
    await owe(daniel, civic, day(1, 15), 31000, { due: day(-1, 20) });
    const lina = await person('Lina Haddad', '050 700 1004');
    await owe(lina, await car(lina, 'S', '88205', 'Kia', 'Sorento'), day(0, 1), 120000, { due: day(-1, 5) });
    const omar = await person('Omar Nasser With A Rather Long Name Of The Family');
    await owe(omar, await car(omar, 'T', '4410', 'Ford', 'Explorer'), day(0, 1), 9900);
    return { firm: firm.id, daniel: daniel.id, lina: lina.id, omar: omar.id };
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
    // One day for every run — 30/12/2026, noon in Dubai: what is overdue, and a month still going, depend on it.
    const Real = Date;
    const off = Real.UTC(2026, 11, 30, 8) - Real.now();
    window.Date = class extends Real {
      constructor(...a) {
        if (a.length) super(...a);
        else super(Real.now() + off);
      }
      static now() {
        return Real.now() + off;
      }
    };
    localStorage.setItem('mygarage.scheme', s);
    localStorage.setItem('mygarage.lang', l);
  }, [S.scheme, S.lang]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|net::ERR|8787/.test(m.text()) && errors.push(m.text().slice(0, 300)));
  const press = (loc) => (S.desk ? loc.click() : loc.tap());
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${S.name}-${n}.png`) });
  const cdp = S.desk ? null : await ctx.newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  /** A finger over an element, sideways by `dx`, slowly enough to be no flick. */
  const drag = async (loc, dx, { from = dx < 0 ? 0.8 : 0.3, steps = 14, rest = 120 } = {}) => {
    const b = await loc.boundingBox();
    const x = b.x + b.width * from;
    const y = b.y + b.height / 2;
    await touch('touchStart', x, y);
    for (let i = 1; i <= steps; i++) await touch('touchMove', x + (dx * i) / steps, y), await wait(16);
    await wait(rest);
    await touch('touchEnd');
    await wait(450);
  };
  // (one screen of the stack on a phone; on a PC — the page)
  const front = (sel) => page.locator(S.desk ? sel : `.screen[data-role="top"] ${sel}`);
  const plain = (n) => (n / 100).toLocaleString('en-US', { minimumFractionDigits: 2 });
  const text = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ');
  const dialog = () => page.getByRole('dialog').last();
  const shut = async () => {
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').first().waitFor({ state: 'detached' }).catch(() => undefined);
    await wait(350);
  };
  /** What is wrong with the look of what is on the screen: a thing to tap under 44 pt, words or a row out of the screen's width. */
  const looks = async (sel, name) => {
    const bad = await page.evaluate(([q, desk]) => {
      const out = [];
      for (const root of document.querySelectorAll(q)) {
        for (const x of root.querySelectorAll('button, a, [role="button"], .list-row.clickable')) {
          const r = x.getBoundingClientRect();
          if (!r.width || x.closest('.swipe-action')) continue;
          if (!desk && r.height < 44) out.push(`low ${Math.round(r.height)}: ${x.textContent.slice(0, 30)}`);
          if (!x.closest('.month-strip') && (r.left < -1 || r.right > innerWidth + 1)) out.push(`out: ${x.textContent.slice(0, 30)}`);
        }
        for (const x of root.querySelectorAll('.mantine-Button-root')) for (const y of x.querySelectorAll('.mantine-Button-label, .mantine-Button-section')) if (y.offsetWidth && (y.getBoundingClientRect().left < x.getBoundingClientRect().left + 3 || y.getBoundingClientRect().right > x.getBoundingClientRect().right - 3)) out.push(`cut: ${x.textContent}`);
        for (const x of root.querySelectorAll('.debt-under, .work-under, .debt-sum-word, .mantine-Button-label, .month-chip span, .money')) if (x.scrollWidth > x.clientWidth + 1 && x.clientWidth) out.push(`cut: ${x.textContent.slice(0, 40)}`);
      }
      return out;
    }, [sel, !!S.desk]);
    check(!bad.length, `${name}: nothing cut, nothing too small to tap`, bad.slice(0, 6));
  };
  try {
    await page.goto(BASE + '#/money');
    await page.locator('[data-tab="book"]:visible').first().waitFor({ timeout: 60000 });
    const ids = await seed(page);
    await page.evaluate(async () => {
      const wa = await import('/src/services/whatsapp.ts');
      window.__sent = [];
      wa.setWaTransport(async (p) => {
        if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 0, unread: 0 };
        if (p === 'chats') return { chats: [], total: 0, unread: 0 };
        if (/send|out/.test(p)) window.__sent.push(p);
        return {};
      }, () => '');
      await wa.refreshWa();
    });
    // What it should say — by the app's own rules (their tests: domain/debts.test.ts).
    const facts = () => page.evaluate(async () => {
      const { loadDebtors } = await import('/src/services/debts.ts');
      const { debtSplit } = await import('/src/domain/debts.ts');
      const { dubaiDate } = await import('/src/domain/dates.ts');
      return (await loadDebtors()).map((d) => ({ id: d.customer.id, total: d.totalFils, months: d.months.map((m) => m.month), ...debtSplit(d, dubaiDate()) }));
    });
    const said = await facts();
    const firm = said.find((d) => d.id === ids.firm);
    const daniel = said.find((d) => d.id === ids.daniel);
    await page.evaluate(() => { location.hash = '#/money?tab=debts'; });
    const cardOf = (name) => front('.debt-card').filter({ hasText: name });
    const palm = cardOf('Palm Route');
    await palm.waitFor();
    await wait(900);
    await shot('1-list');

    // ---------- №26: rows ----------
    const names = await front('.debt-list .debt-card').allInnerTexts();
    check(names.length === 4 && /Palm Route/.test(names[0]) && /Daniel/.test(names[1]), 'the longest overdue first', names.map((x) => x.slice(0, 20)));
    check((await palm.locator('[data-debt-term="late"]').count()) === 1 && (await cardOf('Lina').locator('[data-debt-term="due"]').count()) === 1 && (await cardOf('Omar').locator('[data-debt-term="none"]').count()) === 1, 'each row has its term: overdue, a day, none');
    check(!/AED/.test(await front('.debt-list').innerText()), 'no «AED» in the rows');
    check((await text(palm)).includes(plain(firm.total)), 'the row has all that is owed');
    await looks('.debt-list, .debt-foot, .debt-sides', 'the list');
    if (!S.desk) {
      const row = palm.locator('.list-row').first();
      await drag(row, 90);
      await shot('2-swipe-pay');
      check(await palm.locator('.swipe-action.lead .swipe-btn').isVisible(), 'to the right — «Оплата»');
      await press(palm.locator('.swipe-action.lead .swipe-btn'));
      await dialog().getByLabel(w.sum).first().waitFor();
      check((await dialog().getByLabel(w.sum).first().inputValue()) === plain(firm.lateFils), '«Оплата»: the overdue sum in it', await dialog().getByLabel(w.sum).first().inputValue());
      await dialog().locator('.choice-card[data-active="true"] [data-debt-month]').first().waitFor({ state: 'attached' });
      await wait(400);
      check((await dialog().locator('.choice-card[data-active="true"] [data-debt-month]').count()) === firm.pick.months.length, '«Оплата»: the months overdue picked');
      await wait(500);
      await shot('3-pay');
      await shut();
      await drag(row, -170);
      const btns = palm.locator('.swipe-action:not(.lead) .swipe-btn');
      await shot('4-swipe-reach');
      const seen = await btns.evaluateAll((l) => l.map((b) => [b.textContent, b.getBoundingClientRect().width]));
      check(seen.length === 2 && seen[0][0] === w.call && seen[1][0] === w.remind && seen.every((x) => x[1] >= 44), 'to the left — «Позвонить · Напомнить»', seen);
      check((await front('.debt-side[data-active]').getAttribute('data-side')) === 'owed', 'a finger over the rows does not turn the page');
      await press(btns.nth(1));
      await dialog().waitFor();
      await wait(1200);
      await shot('5-remind');
      check((await dialog().innerText()).includes('Palm Route') && (await page.evaluate(() => window.__sent.length)) === 0, '«Напомнить» shows it first, nothing is sent');
      await shut();
      check((await cardOf('Omar').locator('.swipe-action:not(.lead)').count()) === 0, 'no phone — no call, no reminder');
      await press(front('.debt-side[data-side="owe"]'));
      await wait(500);
      await shot('6-owe');
      check((await front('.debt-side[data-active]').getAttribute('data-side')) === 'owe' && (await front('[data-debt-payments]').count()) === 1, '«Мы должны» — by a tap');
      await press(front('.debt-side[data-side="owed"]'));
      await wait(400);
    }

    // ---------- №27: a company opened ----------
    await press(palm.locator('.list-row').first());
    await wait(900);
    await palm.locator('.list-row').first().evaluate((x) => x.scrollIntoView({ block: 'center' }));
    await wait(300);
    await shot('7-company');
    check((await palm.locator('[data-debt-late]').getAttribute('data-debt-late')) === String(firm.lateFils) && (await text(palm)).includes(plain(firm.lateFils)), 'opened: what is overdue');
    check((await palm.locator('[data-debt-wait]').count()) === firm.waits.length && (await palm.locator('[data-debt-wait]').first().getAttribute('data-debt-wait')) === String(firm.waits[0].fils), 'and what is not yet, with its day');
    const shown = await palm.locator('[data-debt-month]').evaluateAll((l) => l.map((x) => x.dataset.debtMonth));
    check(shown.join() === [...firm.months].sort().join() && shown.length === 3, 'only its months under it, the oldest first', shown);
    check((await palm.locator('[data-debt-paid]').count()) === 1 && (await palm.locator('[data-debt-paid]').getAttribute('data-debt-paid')) === '80000', 'a bar at the month paid in part, none at the others');
    check((await palm.locator('[data-months-paid="1"]').count()) === 1, 'the months paid — one row');
    await looks('.debt-card.is-open', 'the company opened');
    await press(palm.locator('[data-debt-more]'));
    await wait(400);
    await shot('8-more');
    check((await page.locator('[role="menuitem"]').count()) === 5, '«⋯»: remind, call, invoices, payments, the customer', await page.locator('[role="menuitem"]').allInnerTexts());
    await page.keyboard.press('Escape');
    await wait(300);
    await press(palm.locator('[data-debt-pay]'));
    await dialog().getByLabel(w.sum).first().waitFor();
    check((await dialog().getByLabel(w.sum).first().inputValue()) === plain(firm.lateFils), 'its «Оплата» — the overdue sum');
    await shut();
    // A person: the same head, its jobs under it, each with its own day.
    const dan = cardOf('Daniel');
    await press(dan.locator('.list-row').first());
    await wait(900);
    await dan.locator('.list-row').first().evaluate((x) => x.scrollIntoView({ block: 'start' }));
    await page.evaluate(() => document.querySelector('.screen[data-role="top"] .screen-scroll')?.scrollBy(0, -140));
    await wait(300);
    await shot('9-person');
    check((await dan.locator('[data-debt-late]').getAttribute('data-debt-late')) === String(daniel.lateFils) && (await dan.locator('[data-work-on]').count()) === 2 && (await dan.locator('.list-row [data-debt-term]').count()) === 2, 'a person: what is overdue, two jobs with their own days');
    await looks('.debt-card.is-open', 'the person opened');

    // ---------- №28: the months ----------
    const last = firm.pick.months[firm.pick.months.length - 1];
    await press(palm.locator(`[data-debt-month="${last}"]`));
    const panel = (m) => front(`[data-month-panel="${m}"]`);
    await panel(last).waitFor();
    await wait(700);
    await shot('10-month');
    const strip = await front('[data-work-month]').evaluateAll((l) => l.map((x) => x.dataset.workMonth));
    check(strip.length === 4 && strip.join() === [...strip].sort().join(), 'the months side by side, the oldest first', strip);
    check((await panel(last).locator('[data-debt-term="late"]').count()) === 1 && (await panel(last).locator('.work-sum').count()) === 10, 'one month: overdue, its ten works');
    check((await panel(last).locator('[data-work-day]').count()) === 1, 'the work done in another month says so');
    await looks('.month-panel, .month-strip', 'the month');
    if (!S.desk) {
      // The strip stays; a finger turns the month; the chip follows.
      await page.evaluate(() => document.querySelector('.screen[data-role="top"] .screen-scroll').scrollTo(0, 400));
      await wait(400);
      await shot('11-scrolled');
      const top = await front('.month-strip').boundingBox();
      check(top.y > 30 && top.y < 110, 'scrolled: the months stay at the top', top);
      await drag(panel(last).locator('.list-row').nth(3), -S.w * 0.55, { steps: 8, rest: 0 });
      await wait(500);
      const next = strip[strip.indexOf(last) + 1];
      check((await panel(next).count()) === 1 && (await front('.month-chip[data-active]').getAttribute('data-work-month')) === next, 'a finger sideways — the next month');
    } else await press(front(`[data-work-month="${strip[3]}"]`));
    const now = strip[3];
    await panel(now).waitFor();
    await wait(500);
    await shot('12-this-month');
    const add = await front('[data-months-add]').getAttribute('data-route');
    check(add.includes(ids.firm) && add.includes(`day=${now}`), '«＋ Заказ» — into the month open', add);

    // Closing: asked with the cars in the workshop; done; taken back.
    const locks = () => page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.customers.get(id)).lockedMonths ?? [], ids.firm);
    const lock = async (m) => {
      await press(panel(m).locator('[data-debt-more]'));
      await wait(300);
      await press(page.locator('[data-month-lock]'));
      await wait(450);
    };
    await lock(now);
    await shot('13-lock-ask');
    check((await dialog().innerText()).includes(w.cars) && (await locks()).length === 0, 'closing asks: two cars still in the workshop', await dialog().innerText().catch(() => ''));
    await press(dialog().getByRole('button', { name: w.lock }));
    await panel(now).locator('[data-month-locked]').waitFor();
    check((await locks()).join() === now && (await front('[data-months-add]').isDisabled()), 'closed: no job is added to it');
    await wait(500);
    await shot('14-locked');
    await press(page.getByRole('button', { name: w.undo }));
    await panel(now).locator('[data-month-locked]').waitFor({ state: 'detached' });
    check((await locks()).length === 0, '«Отменить» opens it again');
    await press(front(`[data-work-month="${strip[0]}"]`));
    await panel(strip[0]).waitFor();
    await wait(500);
    await shot('15-paid-month');
    check((await panel(strip[0]).locator('[data-debt-pay]').count()) === 0, 'a month paid: no «Оплата»');
    await lock(strip[0]);
    check((await locks()).join() === strip[0] && (await page.getByRole('dialog').count()) === 0, 'a month over with nothing in the workshop closes at once');
    await press(page.getByRole('button', { name: w.undo }));
    await wait(500);
    check((await locks()).length === 0, 'and is taken back too');
    // Paid from here: the month's sum, in the database.
    await press(front(`[data-work-month="${strip[1]}"]`));
    await panel(strip[1]).waitFor();
    await press(panel(strip[1]).locator('[data-debt-pay]'));
    const field = dialog().getByLabel(w.sum).first();
    await field.waitFor();
    const left = firm.total - (await facts()).find((d) => d.id === ids.firm).total;
    const amount = await field.inputValue();
    await wait(500);
    await dialog().getByRole('button', { name: S.lang === 'ru' ? /^Записать приход/ : /^(Record|Save|Add)/ }).last().click();
    await page.getByRole('dialog').first().waitFor({ state: 'detached' });
    await wait(700);
    const after = (await facts()).find((d) => d.id === ids.firm);
    check(left === 0 && plain(firm.total - after.total) === amount && !after.months.includes(strip[1]), 'paid from the month: its sum is off the debt', [amount, after.total]);
    await shot('16-paid-now');
  } catch (e) {
    await shot('error').catch(() => undefined);
    check(false, `stopped: ${e.message.split('\n').slice(0, 3).join(' ')}`);
  }
  check(!errors.length, 'no errors in the console', errors.slice(0, 4));
  await ctx.close();
  console.log(say.join('\n'));
}

/**
 * v1.154.1: the first days of a month — it has no works yet and stands in the row, so a job of today has where to go; the month before closed —
 * it is the one open. And the term of a debtor on a narrow phone in Russian: never cut inside a word.
 */
async function newMonth(browser, S) {
  const tag = `${S.name}${S.lang} 05/01`;
  const check = (is, m, info) => {
    console.log(`${is ? '✓' : '✗'} [${tag}] ${m}${is || info === undefined ? '' : ` ${JSON.stringify(info)}`}`);
    if (!is) failed.push(`[${tag}] ${m}`);
  };
  const ctx = await browser.newContext({ viewport: { width: S.w, height: S.h }, deviceScaleFactor: 2, locale: 'ru-RU', colorScheme: S.scheme, isMobile: !S.desk, hasTouch: !S.desk });
  await ctx.addInitScript(([s, l]) => {
    const Real = Date;
    const off = Real.UTC(2027, 0, 5, 8) - Real.now();
    window.Date = class extends Real {
      constructor(...a) {
        if (a.length) super(...a);
        else super(Real.now() + off);
      }
      static now() {
        return Real.now() + off;
      }
    };
    localStorage.setItem('mygarage.feedback', '0');
    localStorage.setItem('mygarage.scheme', s);
    localStorage.setItem('mygarage.lang', l);
  }, [S.scheme, S.lang]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', (e) => check(false, `error: ${e.message}`));
  const press = (loc) => (S.desk ? loc.click() : loc.tap());
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${S.name}${S.lang}-${n}.png`) });
  const front = (sel) => page.locator(S.desk ? sel : `.screen[data-role="top"] ${sel}`);
  try {
    await page.goto(BASE + '#/money');
    await page.locator('[data-tab="book"]:visible').first().waitFor({ timeout: 60000 });
    const firm = await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const { runAt } = await import('/src/domain/dates.ts');
      const { issueInvoice, createDebt } = await import('/src/services/money.ts');
      const { createCustomer, createVehicle } = await import('/src/services/customers.ts');
      const { createOrder, loadOrderBundle, bundleAmountDue } = await import('/src/services/orders.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const { approveAll } = await import('/src/services/flow.ts');
      const { demoSignature } = await import('/src/services/demoPhotos.ts');
      const signature = await demoSignature(5);
      let n = 40100;
      const owe = async (c, day, fils, due) => {
        const v = await createVehicle(c.id, { plate: { emirate: 'DXB', code: 'H', number: String(++n) }, make: 'Toyota', model: 'Hiace' });
        await runAt(new Date(`${day}T10:00:00+04:00`).toISOString(), async () => {
          const o = await createOrder({ customerId: c.id, vehicleId: v.id, complaint: 'Test', arrivedNow: true });
          await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Suspension repair', unitPriceFils: fils });
          await approveAll(o.id);
          await issueInvoice(o.id, 'tax_invoice', { day });
          if (due) await createDebt(o.id, bundleAmountDue(await loadOrderBundle(o.id)), due, signature);
          const left = new Date(`${day}T18:00:00+04:00`).toISOString();
          await db.orders.update(o.id, { stage: 'delivered', stageChangedAt: left, deliveredAt: left, outcome: 'completed' });
        });
      };
      const who = (name, more) => createCustomer({ name, phone: '', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual', ...more });
      const a = await who('Dispatcher', { type: 'company', companyName: 'Sample Couriers LLC' });
      await owe(a, '2026-11-10', 80000);
      await owe(a, '2026-12-12', 150000);
      await owe(await who('Daniel Costa'), '2026-11-10', 150000, '2026-11-24');
      await owe(await who('Nora Sample'), '2026-08-10', 1250000, '2026-08-24');
      return a.id;
    });
    // The terms: every word of them whole, on one line of its own or with the rest.
    await page.evaluate(() => { location.hash = '#/money?tab=debts'; });
    await front('.debt-card').first().waitFor();
    await wait(900);
    await shot('17-terms');
    const terms = await page.evaluate(() => [...document.querySelectorAll('.debt-list [data-debt-term]')].filter((e) => e.offsetParent).map((e) => {
      const node = e.firstChild;
      const torn = [...node.data.matchAll(/[^ ]+/g)].filter((m) => {
        const r = document.createRange();
        r.setStart(node, m.index);
        r.setEnd(node, m.index + m[0].length);
        return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size > 1;
      });
      const box = e.closest('.debt-under').getBoundingClientRect();
      return { says: node.data, torn: torn.map((m) => m[0]), out: e.getBoundingClientRect().right > box.right + 1 };
    }));
    check(terms.length === 3 && terms.some((x) => /134/.test(x.says)) && terms.every((x) => !x.torn.length && !x.out), 'the terms are not cut inside a word', terms);

    const add = front('[data-months-add]');
    const months = async (query = '') => {
      await page.evaluate((h) => { location.hash = h; }, `#/money/months?who=${firm}${query}`);
      await front('[data-month-panel]').waitFor();
      await wait(700);
    };
    const chips = () => front('[data-work-month]').evaluateAll((l) => l.map((x) => x.dataset.workMonth));
    const shown = () => front('[data-month-panel]').getAttribute('data-month-panel');
    await months();
    check((await chips()).join() === '2026-11,2026-12,2027-01' && (await shown()) === '2026-12', 'the month going now is in the row; open — the newest with works', [await chips(), await shown()]);
    check((await add.getAttribute('data-route')).includes('day=2026-12-31'), 'December open — into December');
    await press(front('[data-work-month="2027-01"]'));
    await front('[data-month-panel="2027-01"]').waitFor();
    await wait(600);
    await shot('18-empty-month');
    check((await add.getAttribute('data-route')).includes('day=2027-01-05') && !(await add.isDisabled()), 'January picked — a job of today', await add.getAttribute('data-route'));
    check((await front('[data-month-panel]').locator('.list-row').count()) === 0 && (await front('[data-debt-pay]').count()) === 0, 'nothing in it, nothing to pay');

    // December closed from its own screen: it stays there — its statement and payment are what is needed next; «Отменить» opens it again.
    await page.evaluate(() => { location.hash = '#/money?tab=debts'; });
    await wait(700);
    await months();
    const dec = front('[data-month-panel="2026-12"]');
    const works = await dec.locator('.list-row').count();
    await press(dec.locator('[data-debt-more]'));
    await wait(300);
    await press(page.locator('[data-month-lock="close"]'));
    await dec.locator('[data-month-locked]').waitFor();
    await wait(700);
    await shot('19a-closed-stays');
    check(!page.url().includes('month=') && (await shown()) === '2026-12' && works > 0 && (await dec.locator('.list-row').count()) === works && (await dec.locator('[data-debt-pay]').count()) === 1, 'closed here — December stays open with its works and «Оплата»', [await shown(), works]);
    await press(page.getByRole('button', { name: W[S.lang].undo }));
    await dec.locator('[data-month-locked]').waitFor({ state: 'detached' });
    check((await shown()) === '2026-12', '«Отменить» — December still');

    // Closed before: the row opens at the month going now; December itself takes no job, and its button looks so.
    const looks = () => add.evaluate((e) => getComputedStyle(e).color);
    await wait(400); // (open again: the button's colour is on its way back)
    const alive = await looks();
    await page.evaluate(async (id) => (await import('/src/services/monthLock.ts')).setMonthLocked(id, '2026-12', true), firm);
    await page.evaluate(() => { location.hash = '#/money?tab=debts'; });
    await wait(700);
    await months();
    check((await shown()) === '2027-01' && !(await add.isDisabled()), 'December closed — a job of today in one tap', await shown());
    await press(front('[data-work-month="2026-12"]'));
    await front('[data-month-panel="2026-12"]').waitFor();
    await wait(500);
    await shot('19-closed-month');
    check((await add.isDisabled()) && (await looks()) !== alive, 'December — no job into it, and the button looks so', [alive, await looks()]);
    await press(front('[data-work-month="2027-01"]'));
    await wait(500);
    await press(add);
    await page.waitForFunction(() => location.hash.includes('/orders/new'));
    check(page.url().includes('day=2027-01-05'), 'the new job is of today', page.url());
  } catch (e) {
    await shot('error-05-01').catch(() => undefined);
    check(false, `stopped: ${e.message.split('\n').slice(0, 3).join(' ')}`);
  }
  await ctx.close();
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  try {
    for (const S of SCREENS) await screen(browser, S);
    for (const S of SCREENS) await newMonth(browser, S.name === '320' ? { ...S, lang: 'ru' } : S);
  } finally {
    await browser.close();
  }
  console.log(failed.length ? `\n${failed.length} failed` : '\nall passed');
  process.exit(failed.length ? 1 : 0);
})();
