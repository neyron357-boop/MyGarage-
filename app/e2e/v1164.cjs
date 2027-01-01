const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * v1.164 — №38 «Касса в заголовке»: the title of «Деньги» is the cash and its change since the morning, one head over all five tabs, a tap — «Касса»
 * (there the sum is in its card, the name stands in the title); no black card; «Расход», «Приход» and the day's report in one row, a dot on the
 * report till today's went; the month is the first chip: the months with what came and went, each way under the open one; «Начало учёта» — the last
 * line of «Касса»: put right there, after a count — only said, nothing to save.
 *   node e2e/v1164.cjs [base]        ONLY=390|390en|320|desk — one of them
 * Shots — test-results/v1164/. Invented data only; the page's clock — 15/01/2027, WhatsApp is played in the page.
 */
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'v1164');
const BOSS = '971501110009@c.us';
const SCREENS = [
  { name: '390', w: 390, h: 844, lang: 'ru', scheme: 'light' },
  { name: '390en', w: 390, h: 797, lang: 'en', scheme: 'light' },
  { name: '320', w: 320, h: 640, lang: 'en', scheme: 'dark' },
  { name: 'desk', w: 1440, h: 900, lang: 'ru', scheme: 'light', desk: true },
].filter((s) => !process.env.ONLY || process.env.ONLY === s.name);
const W = {
  ru: { name: 'Деньги', since: 'с утра', jan: 'Январь', dec: 'Декабрь 2026', undo: 'Отменить', wait: 'ещё не отправлен', minus: 'Касса в минусе' },
  en: { name: 'Money', since: 'today', jan: 'January', dec: 'December 2026', undo: 'Undo', wait: 'not sent yet', minus: 'The cash is below zero' },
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

const seed = (page) =>
  page.evaluate(async (boss) => {
    const { ensureSeed } = await import('/src/services/seed.ts');
    const { setWaTransport, refreshWa } = await import('/src/services/whatsapp.ts');
    const { saveWaAuto } = await import('/src/services/waAuto.ts');
    const { addIncome, setOpeningBalances } = await import('/src/services/ledger.ts');
    const { addExpense } = await import('/src/services/money.ts');
    const { db } = await import('/src/db/db.ts');
    await ensureSeed();
    window.__sent = [];
    setWaTransport(async (p, init) => {
      if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '2.3000', error: '', chats: 1, unread: 0, later: true };
      if (p === 'chats') return { chats: [], total: 0, unread: 0 };
      if (p === 'messages') return { messages: [], more: false };
      if (p === 'file') {
        if (window.__broken) throw new Error('not sent');
        const chat = init.query.chat;
        window.__sent.push(init.query.name);
        return { ok: true, msg: { id: `true_${chat}_${window.__sent.length}`, chat, me: true, t: Date.now(), type: 'document', text: init.query.caption ?? '', ack: 1 } };
      }
      return {};
    });
    await refreshWa();
    await saveWaAuto('boss', { to: { chat: boss, name: 'Test Owner' }, on: false });
    await setOpeningBalances(150000, 0);
    const cat = async (c) => (await db.expenseCategories.where('code').equals(c).first()).id;
    const out = async (date, code, amountFils, method, vendor, note) => addExpense({ date, categoryId: await cat(code), amountFils, vatFils: 0, method, vendor, note });
    await addIncome({ date: '2026-12-10', category: 'sales', amountFils: 84257, method: 'cash', note: 'Old battery' });
    await addIncome({ date: '2026-12-18', category: 'service', amountFils: 131200, method: 'card' });
    await out('2026-12-22', 'tools', 41800, 'cash', 'Demo Hardware', 'Torque wrench');
    await addIncome({ date: '2027-01-12', category: 'sales', amountFils: 0 + 5000, method: 'cash' });
    await out('2027-01-12', 'tools', 12000, 'card', 'Demo Hardware', 'Bearing puller');
    // today: a payment by card, cash in and out — 1,974.57 in the morning, +148.50
    await addIncome({ date: '2027-01-15', category: 'service', amountFils: 26250, method: 'cash' });
    await out('2027-01-15', 'tools', 11400, 'cash', 'Demo Oil Shop', 'Rags, cleaner, gloves');
    await addIncome({ date: '2027-01-15', category: 'service', amountFils: 29900, method: 'card' });
    await out('2027-01-15', 'tools', 1000, 'outside', 'Demo Cafe', 'Water');
    return true;
  }, BOSS);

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
    const Real = Date;
    const shift = new Real('2027-01-15T15:00:00+04:00').getTime() - Real.now();
    window.__shift = shift;
    window.Date = class extends Real {
      constructor(...a) {
        super(...(a.length ? a : [Real.now() + window.__shift]));
      }
      static now() {
        return Real.now() + window.__shift;
      }
    };
  }, [S.scheme, S.lang]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|net::ERR|8787|AudioSample/.test(m.text()) && errors.push(m.text().slice(0, 300)));
  const press = (loc) => (S.desk ? loc.click() : loc.tap());
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${S.name}-${n}.png`) });
  const top = (sel) => page.locator(S.desk ? `${sel}:visible` : `.screen[data-role="top"] ${sel}`);
  const text = (loc) => loc.innerText().then((x) => x.replace(/\s+/g, ' ').trim());
  const go = async (h) => (await page.evaluate((x) => void (location.hash = x), h), wait(900));
  const db = (fn, arg) => page.evaluate(fn, arg);
  const modal = page.locator('.mantine-Modal-content').last();
  const shut = async () => {
    await page.keyboard.press('Escape');
    await page.locator('.mantine-Modal-content').waitFor({ state: 'detached' }).catch(() => undefined);
    await wait(400);
  };
  /** Words and sums of `root` that do not fit their box, buttons smaller than 44. */
  const fits = async (sel, what) => {
    const bad = await page.locator(sel).last().evaluate((root, least) => {
      const out = [];
      for (const b of root.querySelectorAll('button, [role="button"]')) {
        const r = b.getBoundingClientRect();
        if (r.width && (r.height < least || r.width < least) && !/close/i.test(b.className)) out.push(['small', b.innerText || b.getAttribute('aria-label'), r.width, r.height]);
      }
      for (const m of root.querySelectorAll('.money, .mantine-Button-label, .money-till-day, .money-till-name, .money-till-name > span, .month-row-name')) {
        const box = m.closest('button, .list-row, .month-way, .mantine-Modal-body, .nav-title') ?? m;
        const [a, b] = [m.getBoundingClientRect(), box.getBoundingClientRect()];
        if (a.width && (a.right > b.right + 1 || a.left < b.left - 1)) out.push(['past', m.textContent, a.right, b.right]);
        if (m.closest('.month-sums') && (a.top < b.top + 4 || a.bottom > b.bottom)) out.push(['edge', m.textContent]);
        if (m.scrollWidth > m.clientWidth + 1 && getComputedStyle(m).overflow !== 'visible') out.push(['cut', m.textContent]);
      }
      return out;
    }, S.desk ? 28 : 43.5);
    check(!bad.length, `${what}: nothing cut, every button can be hit`, bad);
  };
  const till = S.desk ? page.locator('[data-glance="box"]') : page.locator('.screen[data-role="top"] [data-money-till], .screen-nav [data-money-till]').locator('visible=true').first();
  const sum = (x) => till.filter({ hasText: x }).waitFor({ timeout: 6000 }).then(() => true, () => false);
  const report = top('.day-report-sign');
  try {
    await page.goto(BASE + '#/settings');
    for (let n = 0; ; n++) {
      try {
        await seed(page);
        break;
      } catch (e) {
        if (n > 5 || !/import|destroyed|navigation/i.test(e.message)) throw e;
        await wait(1500);
      }
    }
    await go('#/money');
    await till.waitFor();

    /* ---------- the head ---------- */
    // (1,500.00 + 842.57 − 418.00 + 50.00 = 1,974.57 in the morning; +262.50 − 114.00)
    check(await sum('2,123.07'), 'the cash in the head', await text(till));
    check((await text(till)).includes(w.since) && (await text(till)).includes('+148.50'), 'its change since the morning', await text(till));
    check((await page.locator('.money-card').count()) === 0, 'no black card');
    if (!S.desk) {
      await fits('.nav-bar:visible', 'the head');
      const dot = await report.evaluate((x) => { const d = getComputedStyle(x, '::after'); return [d.left, d.top, d.width].map(parseFloat); });
      check(dot[0] > 26 && dot[0] < 40 && dot[1] < 14, 'the dot — at the sign’s upper right', dot);
      const list = await top('.ledger-adds').evaluate((x) => [...x.children].map((b) => Math.round(b.getBoundingClientRect().height)));
      check(list.length === 3 && list.every((h) => h === 52), 'one row: expense, income, the report', list);
      check((await top('.list-row').first().boundingBox()).y < 400, 'the operations almost at once', await top('.list-row').first().boundingBox());
    }
    await wait(500);
    await shot('1-book');

    /* ---------- the same head on every tab ---------- */
    if (!S.desk) {
      const at = async () => {
        const b = await till.boundingBox();
        const d = await till.locator('.money-till-day').boundingBox();
        return [b.x, b.y, b.height, d.y].map(Math.round).join();
      };
      const was = await at();
      for (const tab of ['cash', 'expenses', 'salaries', 'debts']) {
        await press(top(`[role="tab"]`).nth(['book', 'cash', 'expenses', 'salaries', 'debts'].indexOf(tab)));
        await wait(600);
        check((await at()) === was, `«${tab}»: the head where it was`, [was, await at()]);
        check((await text(till)).includes('+148.50') && (await text(till)).includes(tab === 'cash' ? w.name : '2,123.07'), `«${tab}»: what the head says`, await text(till));
      }
      await press(till);
      await page.locator('[data-cash-ask]:visible').waitFor();
      await fits('.nav-bar:visible', 'the name in the head');
      check(/tab=cash/.test(page.url()), 'a tap on the head — «Касса»', page.url());
      check(!(await text(till)).includes('2,123.07') && (await text(page.locator('[data-cash-ask]:visible'))).includes('2,123.07'), 'there the sum is in the card alone');
    } else {
      await press(till);
      await page.locator('[data-cash-ask]:visible').waitFor();
    }
    await wait(500);
    await shot('2-cash');

    /* ---------- «Начало учёта» ---------- */
    const start = top('[data-cash-start]');
    await start.scrollIntoViewIfNeeded();
    await wait(300);
    await shot('3-cash-start');
    await press(start);
    await page.locator('[data-opening="open"]').waitFor();
    await wait(400);
    await shot('4-opening');
    await modal.locator('input').first().fill('1600');
    await press(modal.locator('[data-opening] .mantine-Button-root'));
    await page.locator('[data-opening]').waitFor({ state: 'detached' });
    const startFils = () => db(async () => (await (await import('/src/db/db.ts')).db.settings.get('main')).cashStartFils);
    check((await startFils()) === 160000 && (await page.locator('[data-cash-ask]:visible').filter({ hasText: '2,223.07' }).waitFor().then(() => true, () => false)), 'put right: the cash follows', await startFils());
    await press(page.locator('.mantine-Notification-root button').filter({ hasText: w.undo }).last());
    await wait(700);
    check((await startFils()) === 150000, '«Отменить» — as it was');
    await db(async () => (await import('/src/services/money.ts')).closeCashDay(212307));
    await page.locator('[data-cash-start="locked"]').waitFor();
    await press(start);
    await page.locator('[data-opening="locked"]').waitFor();
    await wait(400);
    check((await modal.locator('input').count()) === 0 && (await modal.locator('.mantine-Button-root').count()) === 0, 'after a count: nothing to change — nothing to save', await text(modal));
    await shot('5-opening-locked');
    await shut();

    /* ---------- the day's report ---------- */
    await go('#/money?tab=book');
    await report.waitFor();
    const waits = async () => [(await report.getAttribute('data-waits')) !== null, (await report.getAttribute('aria-label')).includes(w.wait)].join();
    check((await waits()) === 'true,true', 'today’s report did not go — the dot', await waits());
    const send = async () => {
      await press(report);
      const go1 = page.locator('[data-day-wa]:not([disabled])');
      await go1.waitFor({ timeout: 60000 });
      await page.waitForFunction(() => !document.querySelector('[data-day-wa]')?.hasAttribute('data-loading'));
      await wait(500);
      await press(go1);
    };
    await db(() => void (window.__broken = true));
    await send();
    await wait(1500);
    await shut();
    check((await waits()) === 'true,true', 'it did not go — the dot stays', await waits());
    errors.length = 0;
    await db(() => void (window.__broken = false));
    await send();
    await page.locator('[data-day-report]').waitFor({ state: 'detached', timeout: 30000 });
    await wait(900);
    const kept = await db(async () => [(await (await import('/src/db/db.ts')).db.settings.get('main')).dayReportSent, window.__sent.length]);
    check(kept[0] === '2027-01-15' && kept[1] === 2 && (await waits()) === 'false,false', 'gone (the PDF and the Excel) — no dot, known to every device', [kept, await waits()]);
    await wait(4500);
    await shot('6-sent');

    /* ---------- the month ---------- */
    if (!S.desk) {
      const chip = top('[data-month-chip]');
      check((await text(chip)) === w.jan && (await chip.getAttribute('data-active')) === 'false' && (await top('.ledger-filters > button').first().getAttribute('data-month-chip')) === '2027-01', 'the month — the first chip', await text(chip));
      await press(chip);
      await page.locator('[data-month-row="2026-12"]').waitFor();
      await wait(500);
      await fits('.mantine-Modal-content', 'the months');
      const cash = page.locator('.mantine-Modal-content [data-month-purse="cash"]');
      check((await cash.getAttribute('data-in')) === '31250' && (await cash.getAttribute('data-out')) === '11400' && (await page.locator('.mantine-Modal-content [data-month-purse]').count()) === 3, 'under the open one — each way');
      await shot('7-months');
      await press(page.locator('[data-month-row="2026-12"]'));
      await page.locator('[data-month-row]').first().waitFor({ state: 'detached' });
      await wait(400);
      check((await text(chip)) === w.dec && (await chip.getAttribute('data-active')) === 'true', 'two taps — December', await text(chip));
      check((await top('.list-row').count()) === 3, 'its operations', await top('.list-row').count());
      check(await sum('2,123.07'), 'the head is the cash now, whatever the month');
      await shot('8-december');
      await press(chip);
      await page.locator('[data-month-box="150000 192457"]').waitFor();
      await wait(400);
      await press(page.locator('[data-month-row="2027-01"]'));
      await wait(600);
    } else {
      check((await page.locator('.ledger-month [data-month-purse="cash"]').getAttribute('data-in')) === '31250', 'the month with its ways in the column');
      await press(page.locator('.ledger-month .month-field button').first());
      await page.locator('[data-month-box="150000 192457"]').waitFor();
      await wait(400);
      await shot('8-december');
      await press(page.locator('.ledger-month .month-field button').last());
      await wait(500);
    }

    /* ---------- the filters as before ---------- */
    const rows = () => top(S.desk ? 'tbody tr[data-row], .dt tbody tr' : '.list-row').count();
    const before = await rows();
    await press(top('.ledger-filters .chip[data-purse="card"]'));
    await top('[data-ledger-found]').waitFor();
    check((await rows()) < before, 'by the card alone', [before, await rows()]);
    await press(top('.ledger-filters .chip[data-purse="card"]'));
    await wait(400);

    /* ---------- written by the button: the head follows; below zero; a long sum ---------- */
    await press(top('[data-add="out"]'));
    const entry = page.locator('.mantine-Modal-content:has([data-entry-save])');
    await entry.waitFor();
    await shut();
    const spend = (fils) => db(async (fils) => {
      const { db: d } = await import('/src/db/db.ts');
      await (await import('/src/services/money.ts')).addExpense({ date: '2027-01-15', categoryId: (await d.expenseCategories.where('code').equals('tools').first()).id, amountFils: fils, vatFils: 0, method: 'cash', overLimitComment: 'demo' });
    }, fils);
    await spend(250000);
    check(await sum(/[−-]376\.93/), 'below zero', await text(till));
    await wait(400);
    if (!S.desk) check((await till.getAttribute('data-negative')) !== null && (await till.locator('.money-till-sum').evaluate((x) => getComputedStyle(x).color)) !== (await top('.day-head').first().evaluate((x) => getComputedStyle(x).color)), '…in red');
    await shot('9-minus');
    await press(till);
    await page.locator('[data-cash-minus]:visible').waitFor();
    check((await text(page.locator('[data-cash-minus]:visible'))).startsWith(w.minus), '«Касса» says what to look at');
    await wait(600);
    await shot('10-minus-cash');
    await db(async () => (await import('/src/services/ledger.ts')).addIncome({ date: '2027-01-15', category: 'sales', amountFils: 123456789, method: 'cash' }));
    await go('#/money?tab=book');
    check(await sum('1,234,190.96'), 'a long sum', await text(till));
    await wait(500);
    if (!S.desk) await fits('.nav-bar:visible', 'a long sum in the head');
    await shot('11-long');

    /* ---------- the morning: nothing yet ---------- */
    // v1.164.1: the screen stood open all night (the app under the iPhone's lock) — nothing was written, only the day is another.
    await db(async () => {
      const { db: d } = await import('/src/db/db.ts');
      await d.settings.update('main', { dayReportSent: '2027-01-14' });
      localStorage.removeItem('mygarage.daily.hand');
    });
    await go('#/');
    await go('#/money?tab=book');
    await wait(1200);
    check((await text(till)).includes(w.since) && (await waits()) === 'true,true', 'the evening: a change, the report did not go', [await text(till), await waits()]);
    await db(() => {
      window.__shift += 18 * 3600000;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const quiet = async () => !(await text(till)).includes(w.since) && (await waits()) === 'false,false';
    for (const end = Date.now() + 6000; Date.now() < end && !(await quiet()); ) await wait(200);
    check(await quiet(), 'opened in the morning as it was left: no change, no dot', [await text(till), await waits()]);
    await shot('12-same-screen');
    await go('#/');
    await go('#/money?tab=book');
    await wait(800);
    check(!/\+|−\d/.test((await text(till)).replace(/^.*?1,234/, '')) && (await waits()) === 'false,false', 'the next morning: no change, no dot', [await text(till), await waits()]);
    await shot('12-morning');
    check(!errors.length, 'no errors in the console', errors);
  } catch (e) {
    check(false, `broke: ${e.message.slice(0, 400)}`);
    await shot('broken').catch(() => undefined);
  }
  await ctx.close();
  return say;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  for (const S of SCREENS) console.log((await screen(browser, S)).join('\n'));
  await browser.close();
  console.log(failed.length ? `\n${failed.length} failed:\n${failed.join('\n')}` : '\nall good');
  process.exit(failed.length ? 1 : 0);
})();
