const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { openLists, closeLists, pickList, openMore, fromMore } = require('./boardlists.cjs');
const { seed } = require('../../docs/design/variants/2026-12-31-10.cjs');
/*
 * v1.145 — «Список в заголовке» (№10, option 2): a phone's board says the open list and how many in its title; a tap — the menu of them all with what waits in each, and the
 * customers with several cars; no chips under the search. «Все машины» is every car — the lists add up to it. The title held — «Вид»; «Архив» and the queue — in the menu of «≡».
 * A PC's board is as it was.
 *   node e2e/v1145.cjs [base]        ONLY=390|390en|320|desk — one of them
 * Shots — test-results/v1145/. The demo and invented cars only.
 */
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'v1145');
const SCREENS = [
  { name: '390', w: 390, h: 844, lang: 'ru', scheme: 'light' },
  { name: '390en', w: 390, h: 844, lang: 'en', scheme: 'light' },
  { name: '320', w: 320, h: 640, lang: 'en', scheme: 'dark' },
  { name: 'desk', w: 1440, h: 900, lang: 'ru', scheme: 'light', desk: true },
].filter((s) => !process.env.ONLY || process.env.ONLY === s.name);
const W = {
  ru: { all: 'Все машины', client: 'Ждём клиента', archive: 'Архив', search: 'Поиск', view: 'Вид', board: 'Доска', card: 'Карточка клиента', late: 'просрочено' },
  en: { all: 'All cars', client: 'Awaiting customer', archive: 'Archive', search: 'Search', view: 'View', board: 'Board', card: 'Customer card', late: 'overdue' },
};
const TURNS = ['me', 'client', 'supplier', 'mech', 'away'];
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
    localStorage.setItem('mygarage.feedback', '0');
  }, [S.scheme, S.lang]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|net::ERR|8787/.test(m.text()) && errors.push(m.text().slice(0, 300)));
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${S.name}-${n}.png`) });
  const top = (sel) => page.locator(S.desk ? sel : `.screen[data-role="top"] ${sel}`);
  const until = async (f, ms = 8000) => {
    for (const end = Date.now() + ms; Date.now() < end; await wait(100)) if (await f()) return true;
    return false;
  };
  const say1 = async () => (await top('[data-board-lists]').innerText()).replace(/\s+/g, ' ').trim();
  const scrollTop = () => top('.screen-scroll').first().evaluate((e) => e.scrollTop);
  try {
    await page.goto(BASE + '#/');
    await wait(1200);
    await page.evaluate(async () => (await import('/src/services/demo.ts')).loadDemoData());
    await seed(page);
    await page.goto(BASE + '#/');
    await page.reload();
    // What the base says: every job with a place on the board, by whose move.
    const facts = await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const { loadRowBundles } = await import('/src/services/orders.ts');
      const { statusOf } = await import('/src/services/flow.ts');
      const now = new Date().toISOString();
      const bundles = (await loadRowBundles((await db.orders.where('stage').noneOf(['closed', 'cancelled', 'delivered']).toArray()).filter((o) => !o.archivedAt))).filter(Boolean);
      const st = bundles.map((b) => ({ id: b.order.id, c: b.order.customerId, ...statusOf(b, now) })).filter((x) => x.tab);
      const n = {};
      for (const x of st) n[x.tab] = (n[x.tab] ?? 0) + 1;
      return { all: st.length, n, pay: st.filter((x) => x.kind === 'waitPay').length, late: st.filter((x) => x.tab === 'me' && x.late).length };
    });

    if (S.desk) {
      await page.locator('[data-board-steps]').waitFor();
      await wait(900);
      await shot('1-board');
      check((await page.locator('.desk-title').innerText()).trim() === w.board && (await page.locator('[data-board-lists]').count()) === 0, 'a PC: the board as it was — its name, no menu in it');
      check((await page.locator('[data-board-steps] [data-tab="archive"]').count()) === 1 && (await page.locator('[data-board-queue]').count()) === 1, 'a PC: «Архив» and the queue in its bar');
      const n = Number(await page.locator('[data-board-steps] .dboard-tab').first().locator('.dboard-n').innerText());
      check(n === facts.all - facts.pay, 'a PC: «Все» — without those awaiting their money, as before', { n, ...facts });
      await page.locator('[data-board-steps] [data-tab="archive"]').click();
      check(await until(async () => (await page.locator('[data-board-steps] [data-tab="archive"]').getAttribute('aria-pressed')) === 'true'), 'a PC: «Архив» opens');
      check(errors.length === 0, 'no errors in the console', errors);
      return;
    }

    await top('[data-board-lists]').waitFor();
    await until(async () => (await say1()) === `${w.all} ${facts.all}`);
    await wait(900);
    await shot('1-board');
    // 1. the title is the list; the chips are gone; the cars right under the search
    check((await say1()) === `${w.all} ${facts.all}`, 'the title: every car of the board, those awaiting their money too', { title: await say1(), ...facts });
    check(facts.pay > 0, 'there are cars awaiting their money');
    check((await top('.chip-row').count()) === 0, 'no rows of chips');
    const fit = await page.evaluate(() => {
      const s = document.querySelector('.screen[data-role="top"]');
      const b = s.querySelector('[data-board-lists]');
      const r = b.getBoundingClientRect();
      const find = s.querySelector('.board-find').getBoundingClientRect();
      return { h: r.height, right: r.right, more: s.querySelector('[data-more]').getBoundingClientRect().left, cut: b.querySelector('.board-lists-name').scrollWidth > b.querySelector('.board-lists-name').clientWidth, gap: s.querySelector('.job-row').getBoundingClientRect().top - find.bottom };
    });
    check(fit.h >= 44 && fit.right <= fit.more && !fit.cut && fit.gap < 40, 'the title: whole, 44 px, not under «Ещё»; the first car under the search', fit);

    // 2. the menu: each list with what waits in it, adding up
    await openLists(page);
    await wait(250);
    await shot('2-menu');
    const rows = await page.locator('.board-lists-menu [data-board-list]').evaluateAll((els) =>
      els.map((e) => {
        const r = e.getBoundingClientRect();
        const sub = [...e.querySelectorAll('.board-list-sub [data-late], .board-list-sub [data-part]')].map((x) => ({ t: x.textContent, late: x.hasAttribute('data-late') }));
        return { key: e.dataset.boardList, name: e.querySelector('.board-list-name').textContent, n: Number(e.querySelector('.board-list-end').textContent) || 0, sub, h: r.height, left: r.left, right: r.right, over: e.scrollWidth > e.clientWidth };
      }),
    );
    const by = (k) => rows.find((r) => r.key === k);
    check(rows[0].key === 'all' && rows[0].n === facts.all, 'the menu: «Все машины» first', rows[0]);
    check(TURNS.reduce((s, k) => s + (by(k)?.n ?? 0), 0) === facts.all, 'the lists add up to «Все машины»', rows.map((r) => [r.key, r.n]));
    check(TURNS.every((k) => (by(k)?.n ?? 0) === (facts.n[k] ?? 0)), 'each list — as the base says', facts.n);
    const adds = rows.filter((r) => r.sub.length && r.key !== 'away').every((r) => r.sub.filter((x) => !x.late).reduce((s, x) => s + Number(x.t.match(/\d+$/)[0]), 0) === r.n);
    check(adds && by('me').sub.length > 1 && by('client').sub.length > 1, 'what waits in each adds up to its count', rows.map((r) => r.sub.map((x) => x.t).join(' · ')));
    check(facts.late > 0 && by('me').sub[0].late && by('me').sub[0].t === `${w.late} ${facts.late}`, 'what is overdue — in red, first', by('me').sub);
    check(rows.filter((r) => r.key.startsWith('c:')).length >= 2, 'the customers with several cars');
    check(rows.every((r) => r.h >= 44 && r.left >= 0 && r.right <= S.w && !r.over), 'every row is whole and 44 px high', rows.filter((r) => r.h < 44 || r.right > S.w || r.over));
    check(!rows.some((r) => r.key === 'archive'), '«Архив» is not in it');
    const box = await page.locator('.board-lists-menu').boundingBox();
    check(box.x >= 0 && box.x + box.width <= S.w && box.y + box.height <= S.h, 'the menu is on the screen', box);
    // a tap beside it only closes it
    await page.touchscreen.tap(S.w / 2, S.h - 20);
    await page.locator('.board-lists-menu').waitFor({ state: 'detached' });
    check((await page.evaluate(() => location.hash)) === '#/', 'a tap beside the menu closes it and opens nothing');

    // 3. a list picked from the middle of the board: its name, its cars, from the top
    await top('.screen-scroll').first().evaluate((e) => e.scrollTo(0, 400));
    await wait(200);
    await pickList(page, 'client');
    check(await until(async () => (await say1()) === `${w.client} ${facts.n.client}`), 'a list picked — its name and count in the title', await say1());
    check((await scrollTop()) === 0, 'the list is shown from its top', await scrollTop());
    await wait(500);
    await shot('3-client');
    // …kept while a car is open
    await top('.job-card-open').first().tap();
    await page.waitForFunction(() => location.hash.startsWith('#/orders/'));
    await wait(900);
    await top('.nav-back').first().tap();
    await page.waitForFunction(() => location.hash === '#/');
    await wait(700);
    check((await say1()) === `${w.client} ${facts.n.client}`, 'back from a car — the same list');

    // 4. a customer: the name once — in the title, not in the rows; their card a tap away
    const person = rows.filter((r) => r.key.startsWith('c:')).sort((a, b) => b.name.length - a.name.length)[0];
    await pickList(page, person.key);
    await until(async () => (await say1()).startsWith(person.name));
    await wait(600);
    await shot('4-customer');
    check((await say1()) === `${person.name} ${person.n}` && (await top('.job-row').count()) === person.n, 'a customer: name and count in the title, their cars under it', await say1());
    check((await top('.job-mini-who:visible').count()) === 0, 'the name is not said again in each row');
    const head = top('[data-board-customer]');
    check((await head.innerText()).includes(w.card), 'their card — a row over the cars');
    await head.tap();
    await page.waitForFunction((id) => location.hash === `#/customers/${id}`, person.key.slice(2));
    check(true, 'a tap — the customer’s card');
    await wait(900);
    await top('.nav-back').first().tap();
    await page.waitForFunction(() => location.hash === '#/');
    await wait(700);

    // 5. the search looks through every car: the title says so; cleared — the list is back
    await pickList(page, 'me');
    await wait(500);
    const field = top('.board-find input');
    await field.fill('Oryx');
    check(await until(async () => (await top('.nav-title').innerText()).trim() === w.search), 'searching — «Поиск» in the title');
    await wait(500);
    await shot('5-search');
    await field.fill('');
    check(await until(async () => (await say1()).endsWith(String(facts.n.me))), 'the search cleared — the list is back');
    await field.blur();

    // 6. the title held — «Вид»: the lists by the same names, no «Архив» there
    const b = await top('[data-board-lists]').boundingBox();
    const cdp = await ctx.newCDPSession(page);
    const at = [{ x: b.x + 30, y: b.y + b.height / 2 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at });
    await wait(650);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const view = page.getByRole('dialog', { name: w.view, exact: true });
    await view.waitFor();
    await wait(600);
    await shot('6-view');
    const viewText = await view.innerText();
    check(viewText.includes(w.client) && !viewText.includes(w.archive) && (await page.locator('.board-lists-menu').count()) === 0, 'the title held — «Вид», the menu does not open');
    // «Долги» switched on there — in the menu
    await view.locator('.list-row').filter({ has: page.locator('[data-sort-id="debts"]') }).locator('.mantine-Switch-track').tap();
    await view.locator('.mantine-Modal-close').tap();
    await view.waitFor({ state: 'detached' });
    await openLists(page);
    check((await page.locator('.board-lists-menu [data-board-list="debts"]').count()) === 1, '«Долги» switched on in «Вид» — in the menu');
    await closeLists(page);

    // 7. the menu of «≡» (v1.156): the archive and the queue
    await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const { queueOpen } = await import('/src/domain/workQueue.ts');
      const { loadRowBundles } = await import('/src/services/orders.ts');
      const { phaseOf, archiveJob } = await import('/src/services/flow.ts');
      const { setQueue } = await import('/src/services/workQueue.ts');
      const all = (await loadRowBundles((await db.orders.where('stage').noneOf(['closed', 'cancelled', 'delivered']).toArray()).filter((o) => !o.archivedAt))).filter(Boolean);
      const open = all.filter((x) => queueOpen(phaseOf(x)));
      await setQueue(open.slice(0, 2).map((x) => x.order.id));
      await archiveJob(open[2].order.id, true);
    });
    await openMore(page);
    const queueRow = page.locator('.more-menu [data-more-row="queue"]');
    check(await until(async () => /2$/.test((await queueRow.innerText()).trim())), 'the menu of «≡»: the queue with its count');
    await wait(500);
    await shot('7-more');
    await queueRow.tap();
    await page.locator('[data-queue-sheet]').waitFor();
    check((await page.locator('[data-queue-sheet] [data-queue-car]').count()) === 2 && (await page.evaluate(() => location.hash)) === '#/', 'the queue: its sheet over the board');
    await wait(600);
    await shot('8-queue');
    await page.getByRole('dialog').locator('.mantine-Modal-close').tap();
    await page.locator('[data-queue-sheet]').waitFor({ state: 'detached' });
    await fromMore(page, 'archive');
    check(await until(async () => (await say1()) === w.archive), 'the archive: its name in the title', await say1());
    await top('.job-mini-date').first().waitFor();
    await wait(700);
    await shot('9-archive');
    await pickList(page, 'all');
    check(await until(async () => (await say1()) === `${w.all} ${facts.all - 1}`), 'from the archive back to «Все машины» by the title', await say1());
    // from another tab: the board comes as its tab
    await page.locator('.tab-bar [data-href="/money"]').tap();
    await page.waitForFunction(() => location.hash === '#/money');
    await wait(900);
    await fromMore(page, 'archive');
    check((await until(async () => (await say1()) === w.archive)) && (await until(async () => (await page.locator('.stack > .screen').count()) === 1)), 'the archive from «Деньги» → «≡»: the board as its tab, nothing under it', await page.locator('.stack > .screen').count());

    // 8. nothing on the board: its own name, nothing to open
    await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const { archiveJob } = await import('/src/services/flow.ts');
      void archiveJob;
      for (const o of await db.orders.toArray()) if (!o.archivedAt && !['closed', 'cancelled', 'delivered'].includes(o.stage)) await archiveJob(o.id, true);
    });
    await pickList(page, 'all');
    await until(async () => (await say1()) === `${w.all} 0`);
    await wait(400);
    await shot('10-empty');
    check((await say1()) === `${w.all} 0`, 'every car in the archive — «Все машины 0»', await say1());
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
