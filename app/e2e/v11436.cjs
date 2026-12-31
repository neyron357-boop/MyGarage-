const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * v1.143.6 — an expense's «Отправить владельцу»: «Проверить и отправить» comes in the place of the expense's sheet, never under it
 * (the review's layer is in the app's root, older than the screens' sheets). «Финансы» → «Учёт» → a line → the button:
 *   the first time — the chat picked there, then the review; the chat known — the review at once; the phone's Back closes the review alone;
 *   from the day's report — that sheet goes too. Each: one sheet on the screen, «Отправить» seen, nothing over it, tapped at once.
 *   Not prepared — the sheet stays, the fault said; sent at once («Отправить сейчас») or known already — it stays, the button says so.
 * WhatsApp is played in the page — nothing goes out; no server needed. Three screens side by side: 390, 320 dark EN, a PC 1440.
 *   node e2e/v11436.cjs [base]        ONLY=390|320|desk — one of them
 * Shots — test-results/v11436/. Invented data only.
 */
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'v11436');
const BOSS = '971500000009@c.us';
const SCREENS = [
  { name: '390', w: 390, h: 844, lang: 'ru', scheme: 'light' },
  { name: '320', w: 320, h: 640, lang: 'en', scheme: 'dark' },
  { name: 'desk', w: 1440, h: 900, lang: 'ru', scheme: 'light', desk: true },
].filter((s) => !process.env.ONLY || process.env.ONLY === s.name);
const failed = [];

async function launch() {
  for (const channel of [process.env.E2E_BROWSER, 'chromium', 'chrome', 'msedge'].filter(Boolean)) {
    try {
      return await chromium.launch(channel === 'chromium' ? {} : { channel });
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}
const until = async (what, fn, ms = 15000) => {
  const end = Date.now() + ms;
  for (;;) {
    const r = await fn();
    if (r) return r;
    if (Date.now() > end) throw new Error(`waited in vain: ${what}`);
    await new Promise((r2) => setTimeout(r2, 100));
  }
};

async function seed(page) {
  return page.evaluate(async ([BOSS_]) => {
    const { ensureSeed } = await import('/src/services/seed.ts');
    const { setWaTransport, refreshWa } = await import('/src/services/whatsapp.ts');
    const { SyncError } = await import('/src/services/sync/api.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { addExpense } = await import('/src/services/money.ts');
    const { dubaiDate } = await import('/src/domain/dates.ts');
    const { db } = await import('/src/db/db.ts');
    await ensureSeed();
    const world = { out: [], ids: {} };
    window.__wa = world;
    const chats = [{ id: BOSS_, name: 'Test Owner', group: false, phone: BOSS_.split('@')[0], unread: 0, t: Date.now(), archived: false, pinned: false, muted: false, self: false, last: null }];
    const face = (x) => ({ key: x.key, state: x.state, at: x.at, after: x.after, title: x.title });
    const find = (key) => world.out.find((o) => o.key === key);
    setWaTransport(async (p, init) => {
      if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '2.3000', error: '', chats: 1, unread: 0, later: true, turns: true };
      if (p === 'chats') return { chats, total: 1, unread: 0 };
      if (p === 'messages') return { messages: [], more: false };
      if (p === 'outbox' && init.method === 'POST') {
        for (const x of init.body.items) if (!find(x.key)) world.out.push({ ...x, state: x.after ? 'queued' : 'sent', at: Date.now() });
        return { items: init.body.items.map((x) => face(find(x.key))) };
      }
      if (p === 'outbox') {
        const keys = (init.query?.keys ?? '').split(',').filter(Boolean);
        return { items: keys.length ? keys.map((k) => (find(k) ? face(find(k)) : { key: k, state: 'none' })) : world.out.map(face) };
      }
      const x = find(init?.body?.key);
      if (!x) throw new SyncError(404, 'no such item');
      if (p === 'outbox-update') {
        Object.assign(x, { after: init.body.patch.after || undefined, state: init.body.patch.after ? 'queued' : 'sent' });
        return { item: face(x) };
      }
      throw new SyncError(404, 'not found');
    });
    await refreshWa();
    const job = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: '14361' }, make: 'Hyundai', model: 'Sonata', year: 2016, name: 'Test Client', phone: '+971500000031', docLanguage: 'en', complaint: 'Oil leak', arrivedNow: true });
    const parts = (await db.expenseCategories.where('code').equals('parts').first()).id;
    window.__expense = async (vendor, amountFils) =>
      (world.ids[vendor] = (await addExpense({ date: dubaiDate(), categoryId: parts, amountFils, vatFils: 0, vendor, method: 'cash', orderId: job.id, vehicleId: job.vehicleId, customerId: job.customerId, overLimitComment: 'ok' })).id);
    await window.__expense('First Test Shop', 11100);
    await window.__expense('Second Test Shop', 22200);
    await window.__expense('Third Test Shop', 33300);
    await window.__expense('Fourth Test Shop', 44400);
    return true;
  }, [BOSS]);
}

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
  page.setDefaultTimeout(12000);
  let quiet = false;
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !quiet && !/favicon|Failed to load resource|net::ERR|8787/.test(m.text()) && errors.push(m.text().slice(0, 300)));
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${S.name}-${n}.png`) });
  const press = (loc) => (S.desk ? loc.click() : loc.tap());
  const wait = (ms) => page.waitForTimeout(ms);
  const go = async (h) => (await page.evaluate((x) => void (location.hash = x), h), wait(700));
  const top = (sel) => page.locator(S.desk ? sel : `.screen[data-role="top"] ${sel}`);
  const sheets = page.locator('.mantine-Modal-content');
  const review = page.locator('[data-wa-confirm]');
  const boss = page.locator('[data-boss-send]');
  const place = () => page.evaluate(() => location.hash);

  /** A line of the book opened: its button in sight. */
  const openLine = async (vendor) => {
    await press(page.getByText(vendor).locator('visible=true').first());
    await boss.waitFor();
    await wait(450);
    await boss.scrollIntoViewIfNeeded();
  };
  const shutAll = async () => {
    for (let k = 0; k < 4 && (await sheets.count()); k++) await page.keyboard.press('Escape'), await wait(450);
  };
  /** The review after the tap that prepared it: the only sheet, its «Отправить» free. */
  const seenReview = async (what, n) => {
    const send = page.locator('[data-wa-ask^="boss:expense:"] button.mantine-Button-root').first();
    await send.waitFor();
    await wait(600);
    await shot(n);
    const seen = await send.evaluate((x) => {
      const r = x.getBoundingClientRect();
      return { in: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth, on: x.contains(document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2)), word: x.innerText.trim() };
    });
    check(seen.in && seen.on, `${what}: «${seen.word}» is seen, nothing over it`, seen);
    const many = await sheets.count();
    check(many === 1, `${what}: one sheet on the screen`, many);
    return send;
  };
  const sendIt = async (what, send, sum) => {
    const was = await page.evaluate(() => window.__wa.out.length);
    await (S.desk ? send.click({ timeout: 3000 }) : send.tap({ timeout: 3000 })).catch(() => undefined);
    const went = await until('it went', () => page.evaluate((k) => (window.__wa.out.length > k ? window.__wa.out.slice(k).map((x) => ({ to: x.chat, text: x.parts.map((p) => p.text || '').join('\n') })) : 0), was), 4000).catch(() => []);
    check(went.length === 1 && went[0].to === BOSS && went[0].text.includes(sum), `${what}: tapped at once — one message, to the owner`, went);
    // (what a fault left behind must not spoil the next place)
    await page.evaluate(async () => (await import('/src/services/waConfirm.ts')).resetWaAsks());
    await wait(500);
    check((await sheets.count()) === 0, `${what}: nothing left open`, await sheets.count());
    await shutAll();
  };

  try {
    await page.goto(BASE + '#/settings');
    await until('the app', () => seed(page).catch((e) => void (S.why = e.message)), 40000).catch((e) => {
      throw new Error(`${e.message}: ${S.why}`);
    });
    await go('#/money?tab=book');
    const book = await place();

    // 1 — no chat yet: picked over the expense's sheet («Кому: …», then the button), and the review.
    await openLine('First Test Shop');
    await press(boss);
    await press(page.locator(`[data-chat-pick="${BOSS}"]`));
    await page.locator('[data-chat-confirm]').waitFor();
    await wait(400);
    await shot('1-pick');
    await press(page.locator('[data-chat-confirm]'));
    await sendIt('the chat picked first', await seenReview('the chat picked first', '2-pick-review'), '111.00');
    check((await place()) === book, 'the chat picked first: still on the book', await place());

    // 2 — the chat known. Not prepared: the sheet stays, the fault is said.
    await openLine('Second Test Shop');
    await shot('3-expense');
    quiet = true;
    await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const was = db.expenseCategories.get;
      db.expenseCategories.get = () => Promise.reject(new Error('e2e: not read'));
      window.__back = () => (db.expenseCategories.get = was);
    });
    await press(boss);
    const red = page.locator('.mantine-Notification-root').filter({ hasText: 'e2e: not read' });
    const said = await red.first().waitFor().then(() => true, () => false);
    await wait(500);
    check(said && (await boss.count()) === 1 && (await review.count()) === 0, 'not prepared: the sheet stays, the fault is said', { said, sheet: await boss.count(), review: await review.count() });
    await page.evaluate(() => window.__back());
    quiet = false;
    await red.first().locator('button').first().click().catch(() => undefined);
    await until('the button again', () => boss.isEnabled());
    // … prepared; the phone's Back closes the review alone, the book stays; the same tap again — sent.
    await press(boss);
    await seenReview('the chat known', '4-review');
    if (!S.desk) {
      await page.evaluate(() => history.back());
      await wait(700);
      check((await sheets.count()) === 0 && (await place()) === book, 'Back: the review goes, the book stays', { sheets: await sheets.count(), at: await place() });
    } else await shutAll();
    await shutAll();
    await openLine('Second Test Shop');
    await press(boss);
    await sendIt('the chat known', await seenReview('the chat known, again', '5-review-again'), '222.00');

    // 3 — out of the day's report («Check before sending»): both sheets go.
    await press(top('[data-day-report-open]').first());
    // (v1.146: the remarks unfold)
    await press(page.locator('[data-day-checks-row]'));
    const line = page.locator('button[data-day-check^="receipt"]').filter({ hasText: '333' }).first();
    await line.waitFor();
    await wait(900);
    await line.scrollIntoViewIfNeeded();
    await press(line);
    await boss.waitFor();
    await wait(450);
    await boss.scrollIntoViewIfNeeded();
    await press(boss);
    await sendIt("from the day's report", await seenReview("from the day's report", '6-day-review'), '333.00');

    // 4 — known already (another device told him by itself): the sheet stays and says when.
    const stays = async (what, want) => {
      await until(what, async () => (await boss.getAttribute('data-boss-send')) === want, 6000).catch(() => undefined);
      await wait(500);
      check((await boss.count()) === 1 && (await boss.getAttribute('data-boss-send')) === want && (await sheets.count()) === 1 && (await review.count()) === 0, `${what}: the sheet stays, the button says it`, { sheets: await sheets.count(), says: await boss.getAttribute('data-boss-send').catch(() => '') });
    };
    await page.evaluate(async () => {
      const { saveWaAuto, setSelfMode } = await import('/src/services/waAuto.ts');
      await saveWaAuto('self', { from: 0, to: 0 });
      await setSelfMode('boss.expense', 'self');
      window.__wa.out.push({ key: `boss:expense:${window.__wa.ids['Fourth Test Shop']}`, state: 'sent', at: Date.now(), parts: [] });
    });
    await openLine('Fourth Test Shop');
    await press(boss);
    await stays('known already', 'told');
    await shot('7-told');
    await shutAll();

    // 5 — on its way by itself, «Отправить сейчас»: it goes, the sheet stays.
    await page.evaluate(() => window.__expense('Fifth Test Shop', 55500));
    await until('it waits its time', () => page.evaluate(() => window.__wa.out.some((x) => x.state === 'queued')));
    await openLine('Fifth Test Shop');
    await until('its time is said', async () => (await boss.getAttribute('data-boss-send')) === 'goes');
    await press(boss);
    await until('it went', () => page.evaluate(() => !window.__wa.out.some((x) => x.state === 'queued')), 5000).catch(() => undefined);
    await wait(700);
    check((await page.evaluate(() => window.__wa.out.filter((x) => x.state === 'queued').length)) === 0 && (await boss.count()) === 1 && (await sheets.count()) === 1 && (await review.count()) === 0, '«Send now»: it went, the sheet stays', { sheets: await sheets.count() });
    await shot('8-now');
    await shutAll();
    check(!errors.length, 'no errors in the console', [...new Set(errors)].slice(0, 5));
  } catch (e) {
    await shot('fail').catch(() => undefined);
    check(false, `stopped: ${e.message.slice(0, 400)}`, [...new Set(errors)].slice(0, 3));
  } finally {
    console.log(say.join('\n'));
    await ctx.close();
  }
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  try {
    await Promise.all(SCREENS.map((s) => screen(browser, s)));
  } finally {
    await browser.close();
  }
  if (failed.length) throw new Error(`${failed.length} failed`);
})().then(() => console.log('OK'), (e) => {
  console.error('FAIL', e.message);
  process.exitCode = 1;
});
