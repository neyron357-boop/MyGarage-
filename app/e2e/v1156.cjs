const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { openMore, fromMore } = require('./boardlists.cjs');
/*
 * v1.156 — «Меню вместо экрана» (№31, option 5): «≡» on top of a phone's tabs opens the sections over the screen. «Недавно» — the two opened last, neither jumps from its
 * place; under it every section in its own place, with how many wait in it (as the base says). «Назад», Escape and a tap beside it close it. What is set up once — the
 * garage, the notifications, this device — on top of «Настройки»; a section of them leads back to their list (v1.164.1), opened from elsewhere — there. The old address #/more: the board with the menu open; on a PC — «Настройки → Это устройство».
 *   node e2e/v1156.cjs [base]        ONLY=390|390en|320|desk — one of them
 * Shots — test-results/v1156/. The demo and invented cars only; WhatsApp is played in the page.
 */
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'v1156');
const SCREENS = [
  { name: '390', w: 390, h: 844, lang: 'ru', scheme: 'light' },
  { name: '390en', w: 390, h: 797, lang: 'en', scheme: 'light' },
  { name: '320', w: 320, h: 640, lang: 'en', scheme: 'dark' },
  { name: 'desk', w: 1440, h: 900, lang: 'ru', scheme: 'light', desk: true },
].filter((s) => !process.env.ONLY || process.env.ONLY === s.name);
const W = {
  ru: { recent: 'Недавно', diagnostics: 'Диагностика', suppliers: 'Поставщики', parts: 'Запчасти', device: 'Это устройство', send: /^Отправить \d/ },
  en: { recent: 'Recent', diagnostics: 'Diagnostics', suppliers: 'Suppliers', parts: 'Parts', device: 'This device', send: /^Send \d/ },
};
const ROWS = ['todo', 'queue', 'archive', 'customers', 'service', 'warranties', 'docs', 'diagnostics', 'parts', 'settings'];
const AT = { todo: '#/todo/all', customers: '#/customers', service: '#/service', warranties: '#/warranties', docs: '#/docs', diagnostics: '#/diagnostics', parts: '#/parts', settings: '#/settings' };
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

/** The garage's WhatsApp played in the page: the bar has its three tabs. */
const playWa = (page) =>
  page.evaluate(async () => {
    const { setWaTransport, refreshWa } = await import('/src/services/whatsapp.ts');
    setWaTransport(async (p) => (p === 'status' ? { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '2.3000', error: '', chats: 1, unread: 0, later: true } : { chats: [], messages: [], items: [], total: 0, unread: 0, more: false }));
    await refreshWa();
  });

/** The demo, and what waits: two things to do, three cars in the queue, a car whose oil is past, a battery's warranty ending and one at the seller. */
const seed = (page) =>
  page.evaluate(async () => {
    const { db, uid } = await import('/src/db/db.ts');
    await (await import('/src/services/demo.ts')).loadDemoData();
    localStorage.setItem('mygarage.setupDismissed', '1');
    const { addTodo } = await import('/src/services/todos.ts');
    await addTodo('Call the glass shop');
    await addTodo('Collect the radiator');
    const ago = (d) => new Date(Date.now() - d * 864e5).toISOString();
    const open = (await db.orders.toArray()).filter((o) => [352, 353, 354].includes(o.number));
    for (const [k, o] of open.entries()) await db.orders.update(o.id, { queue: k + 1 });
    const c = { id: uid(), name: 'Test Fleet', phone: '+971500000041', whatsapp: '+971500000041', docLanguage: 'en', preferredChannel: 'whatsapp', type: 'individual', createdAt: ago(400) };
    await db.customers.add(c);
    const v = { id: uid(), customerId: c.id, plate: { emirate: 'DXB', code: 'W', number: '10041' }, plateSearch: 'W10041', make: 'Toyota', model: 'Hiace', createdAt: ago(400) };
    await db.vehicles.add(v);
    const o = { id: uid(), number: 9041, customerId: c.id, vehicleId: v.id, stage: 'closed', outcome: 'completed', arrivedAt: ago(200), createdAt: ago(200), closedAt: ago(199), updatedAt: ago(199) };
    await db.orders.add(o);
    await db.items.add({ id: uid(), orderId: o.id, kind: 'part', block: 'A', titleEn: 'CHANGE OIL', qty: 1, unitPriceFils: 10000, vatRateBp: 500, approvalState: 'approved', createdAt: ago(200), position: 0 });
    const day = (d) => ago(d).slice(0, 10);
    await db.warranties.bulkAdd([
      { id: uid(), brand: 'TESTCELL', size: 'DIN70', months: 12, from: day(355), createdAt: ago(355) },
      { id: uid(), brand: 'TESTCELL', size: 'DIN60', months: 12, from: day(100), createdAt: ago(100), claims: [{ id: uid(), at: ago(2), result: 'sent' }] },
      { id: uid(), brand: 'TESTCELL', size: 'DIN55', months: 24, from: day(30), createdAt: ago(30) },
    ]);
  });

async function screen(browser, S) {
  const w = W[S.lang];
  const say = [];
  const errors = [];
  const check = (is, m, info) => {
    say.push(`${is ? '✓' : '✗'} [${S.name}] ${m}${is || info === undefined ? '' : ` ${JSON.stringify(info)}`}`);
    if (!is) failed.push(`[${S.name}] ${m}`);
  };
  const ctx = await browser.newContext({
    viewport: { width: S.w, height: S.h }, deviceScaleFactor: 2, locale: 'ru-RU', colorScheme: S.scheme, isMobile: !S.desk, hasTouch: !S.desk,
    ...(S.desk ? {} : { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1' }),
  });
  await ctx.addInitScript(([s, l]) => {
    localStorage.setItem('mygarage.scheme', s);
    localStorage.setItem('mygarage.lang', l);
    localStorage.setItem('mygarage.feedback', '0');
    // (the installed app: its own history, as the owner's)
    localStorage.setItem('mygarage.vhistory', '1');
  }, [S.scheme, S.lang]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|net::ERR|8787/.test(m.text()) && errors.push(m.text().slice(0, 300)));
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${S.name}-${n}.png`) });
  const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
  const menu = page.locator('.more-menu');
  const hash = () => page.evaluate(() => location.hash);
  const until = async (f, ms = 8000) => {
    for (const end = Date.now() + ms; Date.now() < end; await wait(100)) if (await f()) return true;
    return false;
  };
  const recents = () => menu.locator('[data-more-recent]').evaluateAll((els) => els.map((e) => e.dataset.moreRecent));
  const pick = async (sel) => {
    await menu.locator(sel).tap();
    await menu.waitFor({ state: 'detached' });
  };
  const back = async () => {
    await wait(700);
    await top('.nav-back').first().tap();
    await wait(800);
  };
  try {
    await page.goto(BASE + '#/');
    await wait(1200);
    if (!S.desk) {
      // v1.164.1: a section of «Настройки» opened from the board (an empty one offers it) — «‹» is the board
      await top('[data-route="/settings?tab=data"]').first().tap();
      await until(async () => (await hash()) === '#/settings?tab=data');
      await back();
      check((await hash()) === '#/' && (await page.locator('.stack > .screen').count()) === 1, 'a section opened from the board — «‹» is the board', await hash());
      await page.evaluate(() => localStorage.removeItem('mygarage.more.recent'));
    }
    await seed(page);
    await page.reload();

    if (S.desk) {
      await page.locator('.desk-side').waitFor();
      check((await page.locator('[data-more]').count()) === 0 && (await page.locator('.desk-side [data-route="/settings"]').count()) === 1, 'a PC: its side menu as it was, no «≡»');
      await page.goto(BASE + '#/more');
      check(await until(async () => (await hash()) === '#/settings?tab=device'), 'a PC: the old address — «Настройки → Это устройство»', await hash());
      await page.locator('[data-ui-sound]').waitFor({ state: 'attached' });
      await wait(500);
      await shot('1-device');
      check((await page.locator('.settings-menu').innerText()).includes(w.device) && (await page.locator('[data-quick-replies-on]').count()) === 1 && (await page.locator('[data-app-version]').count()) === 1, 'a PC: its look, sounds, the phrases, the version');
      check((await page.locator('[data-more-cam], [data-more-board]').count()) === 0, 'a PC: no rows of a phone');
      await page.locator('[data-device-transfer]').click();
      check(await page.getByRole('dialog').getByRole('button', { name: w.send }).waitFor().then(() => true, () => false), 'a PC: another device — its sheet');
      await page.keyboard.press('Escape');
      check(errors.length === 0, 'no errors in the console', errors);
      return;
    }

    await top('.job-row').first().waitFor();
    await playWa(page);
    // What the base says waits.
    const facts = await page.evaluate(async () => {
      const { openTodos } = await import('/src/services/todos.ts');
      const { todoCounts } = await import('/src/domain/todos.ts');
      const { loadServicePlan, untold } = await import('/src/services/regularService.ts');
      const { queueCount } = await import('/src/features/board/boardFresh.ts');
      return { todo: todoCounts(await openTodos(), new Date().toISOString()).due, queue: await queueCount(), service: untold(await loadServicePlan()).length, warranties: 2 };
    });

    // 1. nothing opened yet: no «Недавно», every section with what waits in it
    const b = await top('[data-more]').boundingBox();
    check(b.width >= 40 && b.height >= 40, '«≡» in its place', b);
    await openMore(page);
    check(await until(async () => (await menu.locator('[data-more-row="service"] .more-row-n').count()) === 1), 'the cars to tell about their service — counted');
    await wait(300);
    await shot('1-first');
    check((await menu.getByText(w.recent, { exact: true }).count()) === 0 && (await recents()).length === 0, 'nothing opened yet — no «Недавно»');
    const rows = await menu.locator('[data-more-row]').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); const l = e.querySelector('.mantine-Menu-itemLabel'); return { k: e.dataset.moreRow, n: Number(e.querySelector('.more-row-n')?.textContent ?? 0), h: r.height, cut: l.scrollWidth > l.clientWidth || l.getBoundingClientRect().height > 30 }; }));
    check(rows.map((r) => r.k).join() === ROWS.join(), 'every section, in its order', rows.map((r) => r.k));
    check(rows.every((r) => r.n === (facts[r.k] ?? 0)) && Object.values(facts).every((n) => n > 0), 'the numbers — as the base says, no number where nothing waits', { facts, rows: rows.map((r) => [r.k, r.n]) });
    check(rows.every((r) => r.h >= 44 && !r.cut), 'each row whole and 44 px', rows.filter((r) => r.h < 44 || r.cut));
    const box = await menu.boundingBox();
    check(box.x >= 0 && box.x + box.width <= S.w && box.y >= b.y + b.height && box.y + box.height <= S.h, 'the menu is on the screen, under the button', box);
    const aria = await top('[data-more]').evaluate((e) => [e.getAttribute('aria-haspopup'), e.getAttribute('aria-expanded')]);
    check(aria.join() === 'menu,true' && (await menu.evaluate((m) => m.contains(document.activeElement))), 'a menu by its name to a screen reader, the focus in it', aria);

    // 2. closed by «Назад», by a tap beside it, by Escape — the screen under it stays
    await page.evaluate(() => history.back());
    await menu.waitFor({ state: 'detached' });
    check((await hash()) === '#/' && (await top('.job-row').count()) > 0, '«Назад» closes the menu, the board stays');
    const steps = await page.evaluate(() => history.state?.mgMore ?? false);
    check(steps === false, 'its step of the history is gone');
    await openMore(page);
    await page.touchscreen.tap(8, S.h - 200);
    await menu.waitFor({ state: 'detached' });
    await wait(400);
    check((await hash()) === '#/' && (await page.evaluate(() => !history.state?.mgMore)), 'a tap beside it closes it and opens nothing');
    await openMore(page);
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'detached' });
    await wait(300);

    // (a notification tapped while it is open: its screen, no menu over it)
    await openMore(page);
    await page.evaluate(async () => (await import('/src/ui/openRoute.ts')).openRoute('/notify'));
    await menu.waitFor({ state: 'detached' });
    check((await hash()) === '#/notify', 'another screen opened meanwhile — the menu is gone');
    await back();
    check((await hash()) === '#/', '…and «‹» — the board', await hash());

    // 3. each section opens, «‹» — back to the board; the two last — in «Недавно»
    await openMore(page);
    await pick('[data-more-row="diagnostics"]');
    check((await hash()) === AT.diagnostics, 'a section opens');
    await wait(800);
    check(await until(async () => (await page.locator('.more-menu').count()) === 0 && (await top('.nav-back').count()) > 0), 'its screen in front');
    await back();
    check((await hash()) === '#/' && (await page.locator('.stack > .screen').count()) === 1, '«‹» — the board, nothing left over it', await hash());
    await openMore(page);
    await pick('[data-more-row="parts"]');
    await wait(900);
    // «Поставщики» are a tab inside «Запчасти»
    await top('.scroll-tabs [role="tab"], .scroll-tabs > button').filter({ hasText: w.suppliers }).first().tap();
    await until(async () => (await hash()).includes('tab=suppliers'));
    await back();
    await openMore(page);
    await until(async () => (await recents()).length === 2);
    await wait(700);
    await shot('2-recent');
    check((await recents()).join() === 'diagnostics,suppliers', '«Недавно»: the two opened last, «Запчасти» as left — on «Поставщики»', await recents());
    const labels = await menu.locator('[data-more-recent]').allInnerTexts();
    check(labels.map((x) => x.trim()).join() === `${w.diagnostics},${w.suppliers}`, 'by their names', labels);
    check((await menu.locator('[data-more-row]').count()) === ROWS.length, 'every section still in its place under it');
    const fit = await menu.evaluate((m) => ({ inner: m.scrollHeight, h: m.clientHeight, bottom: m.getBoundingClientRect().bottom }));
    check(S.h >= 797 ? fit.inner <= fit.h + 1 : fit.inner > fit.h && fit.bottom <= S.h, S.h >= 797 ? 'all of it at once' : 'a small phone: the rest by a scroll inside', fit);
    if (S.h < 797) {
      await menu.evaluate((m) => m.scrollTo(0, 9999));
      await wait(200);
      const r = await menu.locator('[data-more-row="settings"]').boundingBox();
      check(r.y + r.height <= fit.bottom + 1, '«Настройки» reached by it', r);
      await shot('3-scrolled');
      await menu.evaluate((m) => m.scrollTo(0, 0));
    }
    // one of them again — one tap, neither jumps
    await pick('[data-more-recent="suppliers"]');
    check((await hash()) === '#/parts?tab=suppliers', 'a tap there — back on that tab', await hash());
    await back();
    await openMore(page);
    await pick('[data-more-recent="diagnostics"]');
    await back();
    await openMore(page);
    check((await recents()).join() === 'diagnostics,suppliers', 'opened again — neither changes its place', await recents());
    await pick('[data-more-row="warranties"]');
    await back();
    await openMore(page);
    check((await recents()).join() === 'diagnostics,warranties', 'a third — in the place of the older', await recents());
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'detached' });
    await wait(300);

    // 4. from «Деньги» and WhatsApp the same; the queue and the archive come as the board's tab
    for (const tab of ['/money', '/whatsapp']) {
      await page.locator(`.tab-bar [data-href="${tab}"]`).tap();
      await page.waitForFunction((t) => location.hash === '#' + t, tab);
      await wait(700);
      await openMore(page);
      await wait(300);
      await shot(`4-${tab.slice(1)}`);
      check((await menu.locator('[data-more-row]').count()) === ROWS.length, `the same menu over ${tab}`);
      if (tab === '/money') {
        await pick('[data-more-row="customers"]');
        check((await hash()) === AT.customers, 'a section from «Деньги»');
        await back();
        check((await hash()) === '#/money', '«‹» — «Деньги» again', await hash());
      } else {
        await pick('[data-more-row="queue"]');
        await page.locator('[data-queue-sheet] [data-queue-car]').first().waitFor();
        check((await hash()) === '#/' && (await page.locator('[data-queue-sheet] [data-queue-car]').count()) === facts.queue, 'the queue from WhatsApp: its sheet over the board');
        await wait(500);
        await page.getByRole('dialog').locator('.mantine-Modal-close').tap();
        await page.locator('[data-queue-sheet]').waitFor({ state: 'detached' });
        await wait(300);
      }
    }
    await fromMore(page, 'archive');
    check(await until(async () => (await top('[data-board-lists]').getAttribute('data-board-lists')) === 'archive'), 'the archive — the board’s own list');

    // 5. the old address: the board, its menu open
    await page.goto(BASE + '?old#/more');
    await menu.waitFor();
    check((await hash()) === '#/' && (await top('[data-board-lists]').count()) === 1, 'the old address — the board with the menu over it', await hash());
    await wait(500);
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'detached' });
    await wait(400);
    check((await menu.count()) === 0 && (await hash()) === '#/', 'closed — it does not come back');
    await playWa(page);

    // 6. «Настройки»: the garage on top, the notifications, this device; «Данные» says when the last copy was made
    await openMore(page);
    await pick('[data-more-row="settings"]');
    await top('.garage-card').waitFor();
    await wait(900);
    await shot('5-settings');
    const inList = (sel) => top(sel).count();
    check((await inList('[data-route="/notify"]')) === 1 && (await inList('[data-more-board]')) === 1 && (await inList('[data-more-cam]')) === 1 && (await inList('[data-device-transfer]')) === 1 && (await inList('[data-more-look]')) === 1, 'the notifications, the board’s look, the camera, another device, the look of the app');
    check((await inList('[data-route="/settings?tab=business"]')) === 1 && (await inList('[data-route="/settings?tab=device"]')) === 0, 'the garage — once, its card');
    check(/\S/.test(await top('.list-row[data-route="/settings?tab=data"] .subtitle').innerText()), '«Данные»: the last copy under it');
    await top('[data-more-look]').tap();
    await wait(600);
    check((await top('[data-more-look]').getAttribute('aria-expanded')) === 'true' && (await top('.more-look .mantine-SegmentedControl-root').count()) > 1, 'the look of the app unfolds in its place');
    await shot('6-look');
    await top('[data-more-look]').tap();
    await wait(400);
    await top('.screen-scroll').first().evaluate((e) => e.scrollTo(0, 9999)).catch(() => page.locator('.screen[data-role="top"] .screen-scroll').evaluate((e) => e.scrollTo(0, 9999)));
    await wait(400);
    await shot('7-settings-end');
    await page.locator('.screen[data-role="top"] .screen-scroll').evaluate((e) => e.scrollTo(0, 0));
    await top('[data-more-board]').tap();
    await page.getByRole('dialog').waitFor();
    await wait(400);
    await page.getByRole('dialog').locator('.mantine-Modal-close').tap();
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    await top('.garage-card').tap();
    check(await until(async () => (await hash()) === '#/settings?tab=business'), 'the garage’s card — its details');
    await wait(500);
    await page.evaluate(() => history.back());
    await until(async () => (await hash()) === '#/settings');
    await wait(600);
    await top('[data-route="/notify"]').tap();
    check(await until(async () => (await hash()) === '#/notify'), 'the notifications');
    await back();
    check((await hash()) === '#/settings', '…«‹» — «Настройки»');

    // 7. v1.164.1: a section of «Настройки» — «‹», the swipe and «Назад» lead to their list (they jumped over it, to the board)
    const cdp = await ctx.newCDPSession(page);
    const swipe = async () => {
      // (the installed app: in a Safari tab the edge is Safari's own)
      await page.evaluate(() => document.documentElement.classList.add('standalone'));
      await wait(700);
      const y = Math.round(S.h / 2);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 6, y }] });
      for (let x = 20; x <= S.w - 50; x += 25) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
        await wait(16);
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await wait(900);
    };
    const name = () => top('.nav-back').first().getAttribute('aria-label');
    // (the checklist of a new garage stands among them too)
    await page.evaluate(() => localStorage.removeItem('mygarage.setupDismissed'));
    await page.goto(BASE + '?again#/');
    await top('.job-row').first().waitFor();
    await openMore(page);
    await pick('[data-more-row="settings"]');
    await top('.tip-text').waitFor();
    await wait(700);
    const setup = async (k) => {
      if ((await top('.tip-text').getAttribute('aria-expanded')) !== 'true') await top('.tip-text').tap();
      await wait(500);
      await top('.setup-row').nth(k).tap();
    };
    const row = (tab) => () => top(`.list-row[data-route="/settings?tab=${tab}"]`).tap();
    const SECTIONS = [
      ['the garage’s card', () => top('.garage-card').tap(), 'business'],
      ['«Данные»', row('data'), 'data'],
      ['the checklist: the garage', () => setup(0), 'business'],
      ['the checklist: the people', () => setup(1), 'staff'],
      ['the checklist: the app installed', () => setup(2), 'data'],
    ];
    for (const [what, open, tab] of SECTIONS) {
      for (const [how, leave] of [['«‹»', back], ['the swipe', swipe], ['«Назад»', () => page.evaluate(() => history.back()).then(() => wait(700))]]) {
        await open();
        const in_ = await until(async () => (await hash()) === `#/settings?tab=${tab}`);
        const said = await name();
        await leave();
        const at = await hash();
        check(in_ && at === '#/settings' && (await top('.garage-card').count()) === 1, `${what}: ${how} — the list of «Настройки»`, at);
        if (how === '«‹»') check(said === (S.lang === 'ru' ? 'Настройки' : 'Settings'), `${what}: «‹» says where it leads`, said);
        if (at === '#/settings') continue;
        await page.goto(BASE + `?${Date.now()}#/`);
        await top('.job-row').first().waitFor();
        await openMore(page);
        await pick('[data-more-row="settings"]');
        await wait(900);
      }
    }
    // opened from far down the list: the section from its top, the list again where it was left
    const scrolled = () => page.locator('.screen[data-role="top"] .screen-scroll').evaluate((e) => Math.round(e.scrollTop));
    await page.locator('.screen[data-role="top"] .screen-scroll').evaluate((e) => e.scrollTo(0, 9999));
    await wait(300);
    await top('.list-row[data-route="/settings?tab=data"]').scrollIntoViewIfNeeded();
    await wait(300);
    const was = await scrolled();
    await row('data')();
    await until(async () => (await hash()) === '#/settings?tab=data');
    await wait(500);
    const opened = await scrolled();
    await back();
    check(was > 200 && opened === 0 && Math.abs((await scrolled()) - was) < 3, 'a section opens at its top, the list comes back where it was left', [was, opened, await scrolled()]);
    // one section led on to another: the same list behind it
    await row('lists')();
    await until(async () => (await hash()) === '#/settings?tab=lists');
    await wait(600);
    await top('.settings-open-prices, .tab-panel button').filter({ hasText: S.lang === 'ru' ? 'Открыть' : 'Open' }).first().tap();
    check(await until(async () => (await hash()) === '#/settings?tab=prices'), '«Списки» → «Цены»');
    await back();
    check((await hash()) === '#/settings', '…«‹» — the list', await hash());
    // from the notifications and WhatsApp (they stand over «Настройки»), no server yet — a section is a screen over them
    for (const [what, path] of [['the notifications', '/notify'], ['WhatsApp', '/whatsapp']]) {
      await top(`[data-route="${path}"]`).first().tap();
      await until(async () => (await hash()) === `#${path}`);
      await wait(700);
      await top('[data-route="/settings?tab=data"]').first().tap();
      await until(async () => (await hash()) === '#/settings?tab=data');
      await back();
      check((await hash()) === `#${path}`, `a section opened from ${what} — «‹» is there`, await hash());
      await top('[data-route="/settings?tab=data"]').first().tap();
      await until(async () => (await hash()) === '#/settings?tab=data');
      await swipe();
      check((await hash()) === `#${path}`, `…and the swipe`, await hash());
      await back();
      check((await hash()) === '#/settings', '…then «Настройки»', await hash());
    }
    await shot('8-list-again');
    await back();
    check((await hash()) === '#/' && (await page.locator('.stack > .screen').count()) === 1, 'the list’s own «‹» — the board', await hash());
    check(errors.length === 0, 'no errors in the console', errors);
  } catch (e) {
    failed.push(`[${S.name}] ${e.message.split('\n')[0]}`);
    say.push(`✗ [${S.name}] ${e.stack}`);
    await shot('fail').catch(() => {});
  } finally {
    console.log(say.join('\n'));
    if (errors.length) console.log(errors.join('\n'));
    await ctx.close();
  }
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  for (const S of SCREENS) await screen(browser, S);
  await browser.close();
  console.log(failed.length ? `FAILED ${failed.length}\n${failed.join('\n')}` : 'ok');
  process.exit(failed.length ? 1 : 0);
})();
