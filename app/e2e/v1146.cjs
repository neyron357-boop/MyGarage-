const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * v1.146 — «Отчёт дня» (the owner's choice: №11 option 2 «Сумма в шапке», №12 option 1 «Одна кнопка»): the day's cash in the sheet's
 * head — what is left, how much it grew since the morning, the day — and it stays there as the sheet goes by; no tiles; one row
 * «N замечаний» that unfolds, each remark leading to where it is put right (the entry's sheet, the count, the count's reason, the
 * message); one button that says to whom and what goes, held — the PDF; the files, the video and «Поделиться» under «⋯».
 *   node e2e/v1146.cjs [base]        ONLY=390|390en|320|desk — one of them
 * Shots — test-results/v1146/. Invented data only; nothing goes out (the garage's WhatsApp is played in the page).
 */
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'v1146');
const BOSS = '971500000009@c.us';
const SCREENS = [
  { name: '390', w: 390, h: 844, lang: 'ru', scheme: 'light' },
  { name: '390en', w: 390, h: 844, lang: 'en', scheme: 'light' },
  { name: '320', w: 320, h: 640, lang: 'en', scheme: 'dark' },
  { name: 'desk', w: 1440, h: 900, lang: 'ru', scheme: 'light', desk: true },
].filter((s) => !process.env.ONLY || process.env.ONLY === s.name);
const W = {
  ru: { four: '5 замечаний', kinds: 'чек, 2 подписи, касса, без оплаты', since: 'осталось · + 750.00 с утра', files: 'PDF и Excel', none: 'Замечаний нет', undo: 'Отменить', film: 'Видео владельцу', three: '4 замечания' },
  en: { four: '5 remarks', kinds: 'receipt, 2 signatures, cash count, no payment', since: 'left · + 750.00 since morning', files: 'PDF and Excel', none: 'No remarks', undo: 'Undo', film: 'Video for the owner', three: '4 remarks' },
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

/** A day through the app's services: a job paid in cash, a card expense without its receipt, two advances not signed, a job let go. */
const seed = (page) =>
  page.evaluate(async (boss) => {
    const { ensureSeed } = await import('/src/services/seed.ts');
    const { setWaTransport, refreshWa } = await import('/src/services/whatsapp.ts');
    const { saveWaAuto } = await import('/src/services/waAuto.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { approveAll, closeUnpaid } = await import('/src/services/flow.ts');
    const { addExpense, addPayment, paySalary, quickInvoice } = await import('/src/services/money.ts');
    const { addIncome } = await import('/src/services/ledger.ts');
    const { db, uid } = await import('/src/db/db.ts');
    const { dubaiDate, shiftDay } = await import('/src/domain/dates.ts');
    await ensureSeed();
    await db.settings.update('main', { cashStartFils: 100000 });
    window.__sent = [];
    setWaTransport(async (p, init) => {
      if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '2.3000', error: '', chats: 1, unread: 0, later: true, turns: true };
      if (p === 'chats') return { chats: [], total: 0, unread: 0 };
      if (p === 'messages') return { messages: [], more: false };
      if (p === 'file') {
        const chat = init.query.chat;
        window.__sent.push({ chat, name: init.query.name, text: init.query.caption ?? '' });
        return { ok: true, msg: { id: `true_${chat}_${window.__sent.length}`, chat, me: true, t: Date.now(), type: 'document', text: init.query.caption ?? '', ack: 1 } };
      }
      return {};
    });
    await refreshWa();
    await saveWaAuto('boss', { to: { chat: boss, name: 'Garage Owner' }, on: false });
    const today = dubaiDate();
    const cat = async (c) => (await db.expenseCategories.where('code').equals(c).first()).id;
    await addIncome({ date: shiftDay(today, -1), category: 'other', amountFils: 10000, method: 'cash', note: 'Demo' });
    const take = async (number, make, model, name, phone, fils) => {
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'K', number }, make, model, name, phone, docLanguage: 'en', complaint: '', arrivedNow: true });
      await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'OIL CHANGE', unitPriceFils: fils });
      await approveAll(o.id);
      await quickInvoice(o.id);
      return o;
    };
    const a = await take('14601', 'Toyota', 'Hilux', 'Test Logistics', '+971500000041', 200000);
    await addPayment(a.id, { amountFils: 145000, method: 'cash' });
    await addExpense({ date: today, categoryId: await cat('tools'), amountFils: 8500, vatFils: 0, vendor: 'Demo Hardware', method: 'card', overLimitComment: 'demo' });
    for (const [name, fils] of [['Demo Mechanic One', 30000], ['Demo Mechanic Two', 40000]]) {
      const id = uid();
      await db.employees.add({ id, name, active: true, salaryFils: 300000, createdAt: new Date().toISOString() });
      await paySalary({ employeeId: id, month: today.slice(0, 7), kind: 'advance', amountFils: fils, method: 'cash' });
    }
    const b = await take('14602', 'Nissan', 'Patrol', 'Test Client', '+971500000042', 5000);
    await closeUnpaid(b.id);
    return true;
  }, BOSS);

async function screen(browser, S) {
  const w = W[S.lang];
  const say = [];
  const errors = [];
  let quiet = false;
  const check = (is, m, info) => {
    say.push(`${is ? '✓' : '✗'} [${S.name}] ${m}${is || info === undefined ? '' : ` ${JSON.stringify(info)}`}`);
    if (!is) failed.push(`[${S.name}] ${m}`);
  };
  const ctx = await browser.newContext({ viewport: { width: S.w, height: S.h }, deviceScaleFactor: 2, locale: 'ru-RU', colorScheme: S.scheme, isMobile: !S.desk, hasTouch: !S.desk });
  await ctx.addInitScript(([s, l]) => {
    localStorage.setItem('mygarage.feedback', '0');
    localStorage.setItem('mygarage.scheme', s);
    localStorage.setItem('mygarage.lang', l);
    navigator.canShare = () => true;
    navigator.share = async (d) => void (window.__shared = { files: d.files.map((f) => f.name), text: d.text });
  }, [S.scheme, S.lang]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !quiet && !/favicon|Failed to load resource|net::ERR|8787|AudioSample was garbage/.test(m.text()) && errors.push(m.text().slice(0, 300)));
  const press = (loc) => (S.desk ? loc.click() : loc.tap());
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${S.name}-${n}.png`) });
  const sheet = page.locator('.mantine-Modal-content:has([data-day-report])');
  const head = sheet.locator('.report-head');
  const row = sheet.locator('[data-day-checks-row]');
  const send = sheet.locator('[data-day-wa]');
  const menu = async (item) => {
    await press(sheet.locator('[data-day-more]'));
    const it = page.locator(item);
    await it.waitFor();
    await wait(300);
    return it;
  };
  const words = (loc) => loc.innerText().then((x) => x.replace(/\s+/g, ' ').trim());
  const open = async () => {
    await press(page.locator('[data-day-report-open]').filter({ visible: true }).first());
    await sheet.locator('[data-day-checks], [data-day-checks-ok]').waitFor();
    await sheet.locator('[data-day-wa]:not([disabled])').waitFor({ timeout: 40000 });
    await wait(500);
  };
  const viewer = page.locator('.pdfv canvas').first();
  const shutViewer = async () => {
    await page.keyboard.press('Escape');
    await page.locator('.pdfv').waitFor({ state: 'detached' }).catch(() => undefined);
    await wait(500);
  };
  try {
    await page.goto(BASE + '#/settings');
    for (let n = 0; ; n++) {
      try {
        await seed(page);
        break;
      } catch (e) {
        // (the dev server's first load: the page reloads as Vite finds a package)
        if (n > 5 || !/import|destroyed|navigation/i.test(e.message)) throw e;
        await wait(1500);
      }
    }
    await page.evaluate(() => void (location.hash = '#/money?tab=book'));
    await wait(1200);
    await open();
    await shot('1-open');

    // The head: the cash, the day, no tiles.
    check((await head.locator('[data-day-cash]').getAttribute('data-day-cash')) === '185000' && /^1,850\.00/.test(await words(head.locator('[data-day-cash]'))), 'the head: 1,850.00 left', await words(head));
    check((await words(head.locator('[data-day-since]'))) === w.since, 'the head: + 750.00 since the morning', await words(head.locator('[data-day-since]')));
    check((await sheet.locator('.owner-figure').count()) === 0, 'no tiles');
    check(/Card: − 85\.00/.test(await sheet.locator('[data-day-text]').inputValue()), 'the card is in the message');

    // One row of remarks, one button.
    check((await words(row)) === `${w.four} ${w.kinds}`, 'one row: how many remarks and of what', await words(row));
    check((await sheet.locator('.sheet-footer button').count()) === 2 && (await words(send)).includes('Garage Owner') && (await words(send)).includes(w.files), 'one button — to whom and what — and «⋯»', await words(send));
    const inView = await sheet.evaluate((x) => [...x.querySelectorAll('.report-head button, .sheet-footer button, [data-day-checks-row]')].filter((b) => { const r = b.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth; }).length);
    const over = await sheet.evaluate((x) => [...x.querySelectorAll('.report-head *, .day-remarks *, .day-send *')].filter((b) => b.scrollWidth > b.clientWidth + 1 && getComputedStyle(b).overflow !== 'visible' && !/ellipsis/.test(getComputedStyle(b).textOverflow) && !b.closest('.fold') && !/VisuallyHidden/.test(b.className)).map((b) => b.className));
    check(!inView && !over.length, 'nothing cut, nothing past the edge', { inView, over });
    const small = await sheet.evaluate((x) => [...x.querySelectorAll('.day-remark, .sheet-footer button')].map((b) => b.getBoundingClientRect().height).filter((h) => h && h < 44));
    check(!small.length, 'every button at least 44 high', small);

    // The head stays as the sheet goes by.
    await press(row);
    await wait(1100);
    const seen = await sheet.evaluate((x) => [...x.querySelectorAll('button[data-day-check]')].at(-1).getBoundingClientRect().bottom <= x.querySelector('.day-send').getBoundingClientRect().top + 1);
    check(seen, 'unfolded — brought over the button');
    const y0 = (await head.boundingBox()).y;
    await sheet.evaluate((x) => x.scrollTo(0, 5000));
    await wait(400);
    await shot('2-remarks');
    const b1 = await head.boundingBox();
    const top = await head.locator('[data-day-cash]').evaluate((x) => { const r = x.getBoundingClientRect(); return x.contains(document.elementFromPoint(r.left + 10, r.top + r.height / 2)); });
    check(b1.y === y0 && top, 'scrolled down — the cash is still in sight', { y0, y: b1.y });
    check((await sheet.locator('button[data-day-check]').count()) === 5, 'unfolded: five remarks, each a button');

    // «Касса — ещё не пересчитана» — the count, over the report; the report read again; «Отменить» brings the remark back.
    await press(sheet.locator('[data-day-check="count"]'));
    const count = page.locator('.mantine-Modal-content:has([data-close-day])');
    await count.waitFor();
    await wait(1000);
    await press(count.locator('[data-cash-other]'));
    await wait(300);
    const field = count.locator('input').first();
    check(await field.evaluate((x) => x === document.activeElement), 'the count: its field has the focus');
    await field.fill('1840');
    await wait(200);
    await press(count.locator('[data-cash-close]'));
    check(await count.locator('[data-cash-close]').isDisabled(), 'the count: a difference asks why first');
    await press(count.locator('[data-diff-reasons] .chip').first());
    await wait(200);
    check((await page.locator('.cash-over > .cash-ask').evaluate((e) => getComputedStyle(e).boxShadow)) === 'none', 'the count over the report has no frame of its own');
    await shot('3-count');
    await press(count.locator('[data-cash-close]'));
    await count.waitFor({ state: 'detached' });
    await sheet.locator('[data-day-check="count"]').waitFor({ state: 'detached' });
    const closed = await page.evaluate(async () => (await (await import('/src/db/db.ts')).db.cashClosings.toArray()).map((c) => [c.actualFils, c.diffFils, !!c.comment]));
    check(JSON.stringify(closed) === '[[184000,-1000,true]]', 'the day is closed in the base', closed);
    await wait(400);
    check((await words(row)).startsWith(w.three) && /counted, short 10\.00/.test(await sheet.locator('[data-day-text]').inputValue()) && /^1,840\.00/.test(await words(head.locator('[data-day-cash]'))), 'the report knows: the remark gone, the message and the head say the count', await words(row));
    await press(page.locator('.mantine-Notification-root button').filter({ hasText: w.undo }).first());
    await sheet.locator('[data-day-check="count"]').waitFor();
    check((await page.evaluate(async () => (await import('/src/db/db.ts')).db.cashClosings.count())) === 0, '«Отменить»: not counted again');
    await sheet.locator('[data-day-wa]:not([disabled])').waitFor({ timeout: 40000 });

    // A receipt's remark — its line of the book.
    await press(sheet.locator('[data-day-check^="receipt"]'));
    const entry = page.locator('.mantine-Modal-content').filter({ hasText: 'Demo Hardware' }).last();
    await entry.waitFor();
    await wait(500);
    check((await page.locator('.mantine-Modal-content').count()) === 2, 'no receipt photo — its operation opens');
    await page.keyboard.press('Escape');
    await wait(700);
    await sheet.locator('[data-day-wa]:not([disabled])').waitFor({ timeout: 40000 });

    // A job let go — its line begun in the message; the reason typed, the remark is gone; the day read again keeps it.
    await press(sheet.locator('[data-day-check^="free"]'));
    await wait(300);
    check(await sheet.locator('[data-day-text]').evaluate((x) => x === document.activeElement && x.selectionStart === x.value.length && /№\d+ Nissan Patrol — no charge: $/.test(x.value)), 'the reason: the message has its line and the caret');
    await page.keyboard.type('warranty');
    await wait(300);
    check((await sheet.locator('[data-day-check^="free"]').count()) === 0 && (await words(row)).startsWith(w.three), 'the reason said — the remark is gone');
    await shot('4-reason');
    await press(sheet.locator('[data-day-check^="sign"]').first());
    await wait(900);
    await page.keyboard.press('Escape');
    await wait(1500);
    check(/no charge: warranty$/.test(await sheet.locator('[data-day-text]').inputValue()), 'the day read again — the words typed stay');
    await sheet.locator('[data-day-wa]:not([disabled])').waitFor({ timeout: 40000 });

    // «⋯»: the PDF, Excel, the video, «Поделиться».
    await menu('[data-day-pdf]');
    await shot('5-more');
    check((await page.locator('.mantine-Menu-item').filter({ visible: true }).count()) === 4 && (await page.locator('[data-day-pdf], [data-day-excel], [data-owner-video], [data-day-share-menu]').count()) === 4, '«⋯»: the PDF, Excel, the video, share');
    const box = await page.locator('.mantine-Menu-dropdown').filter({ visible: true }).boundingBox();
    check(box.x >= 0 && box.x + box.width <= S.w && box.y >= 0 && box.y + box.height <= S.h, '«⋯» is on the screen', box);
    if (!S.desk) {
      await press(page.locator('[data-day-share-menu]'));
      await wait(300);
      const shared = await page.evaluate(() => window.__shared);
      check(shared?.files.length === 2 && /\.pdf$/.test(shared.files[0]) && /\.xlsx$/.test(shared.files[1]) && /warranty/.test(shared.text), 'share: the PDF, the Excel book, the words', shared);
    } else await page.keyboard.press('Escape');
    await wait(300);
    check((await sheet.count()) === 1, 'the sheet stays');
    // (made only where the browser has H.264 — node e2e/v1142.cjs; here — that its sheet comes)
    quiet = true;
    await press(await menu('[data-owner-video]'));
    const film = page.locator('.mantine-Modal-content').filter({ hasText: w.film });
    await film.waitFor();
    await wait(700);
    check((await film.count()) === 1, 'the video: its sheet opens');
    await page.keyboard.press('Escape');
    await film.waitFor({ state: 'detached' });
    await wait(400);
    quiet = false;

    // The button held — the PDF; nothing is sent.
    const b = await send.boundingBox();
    if (S.desk) await send.click({ button: 'right' });
    else {
      const cdp = await ctx.newCDPSession(page);
      const p = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] });
      await wait(700);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
    await viewer.waitFor({ timeout: 20000 });
    await wait(900);
    await shot('6-held-pdf');
    check((await page.evaluate(() => window.__sent.length)) === 0, 'held — the PDF is open, nothing sent');
    await shutViewer();

    // The day before: the cash of that day.
    if (S.desk) {
      check((await sheet.count()) === 1, 'the PDF closed — the report is there');
    }
    await press(head.locator('.day-pill-input'));
    await wait(500);
    await shot('7-day');
    await page.evaluate(() => undefined);
    const y = await page.evaluate(async () => {
      const { dubaiDate, shiftDay } = await import('/src/domain/dates.ts');
      return shiftDay(dubaiDate(), -1);
    });
    // (on the first of a month yesterday is in the month before)
    const pick = async (day, from) => {
      if (day.slice(0, 7) !== from.slice(0, 7)) await press(page.locator(`.mantine-DatePickerInput-calendarHeaderControl[data-direction="${day < from ? 'previous' : 'next'}"]`));
      await wait(300);
      await press(page.locator('.mantine-DatePickerInput-day:not([data-outside]):not([disabled])').filter({ hasText: new RegExp(`^${Number(day.slice(8))}$`) }).first());
    };
    const td = await page.evaluate(async () => (await import('/src/domain/dates.ts')).dubaiDate());
    {
      await pick(y, td);
      await sheet.locator(`[data-day-report="${y}"]`).waitFor();
      await wait(900);
      check((await head.locator('[data-day-cash]').getAttribute('data-day-cash')) === '110000', 'yesterday: 1,100.00 — that day’s own', await words(head));
      await shot('8-yesterday');
      await press(head.locator('.day-pill-input'));
      await wait(400);
      await pick(td, y);
      await wait(900);
      await sheet.locator('[data-day-wa]:not([disabled])').waitFor({ timeout: 40000 });
    }

    // Sent — by the tap only: the PDF with the words, then the book; the sheet goes.
    await press(send);
    await sheet.waitFor({ state: 'detached' });
    const went = await page.evaluate(() => window.__sent);
    check(went.length === 2 && went.every((x) => x.chat === BOSS) && /\.pdf$/.test(went[0].name) && /Day report/.test(went[0].text) && /\.xlsx$/.test(went[1].name), 'a tap: the PDF with the message and the Excel book — to the owner', went);
  } catch (e) {
    failed.push(`[${S.name}] ${e.message}`);
    say.push(`✗ [${S.name}] ${e.message}`);
    await shot('error').catch(() => undefined);
  }
  check(!errors.length, 'no errors in the console', errors);
  await ctx.close();
  console.log(say.join('\n'));
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  await Promise.all(SCREENS.map((S) => screen(browser, S)));
  await browser.close();
  console.log(failed.length ? `\nFAILED: ${failed.length}` : '\nall passed');
  process.exit(failed.length ? 1 : 0);
})();
