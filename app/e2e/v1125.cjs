const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.125 (the owner chose of three designs of the PC's board: «Вариант 1 / Перенесу список слева и заказ справа; телефон не изменится»):
 * «Список и машина» — the board opens with the cars down the left and the chosen one's job at the right, whole and working. The demo
 * garage, nothing real.
 *
 * Usage: the dev server started afresh, then: BASE_URL=http://localhost:5231/ node e2e/v1125.cjs
 *   PART=look|work|move|guard|phone (one of them; all without it)  W=1440 H=900  SCHEME=light|dark  LANG_UI=ru|en  OUT=<folder>
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = process.env.OUT || path.join(__dirname, '..', 'test-results', 'v1125');
fs.mkdirSync(OUT, { recursive: true });
const PART = process.env.PART;
const W = Number(process.env.W || 1440);
const H = Number(process.env.H || 900);
const SCHEME = process.env.SCHEME || 'light';
const L = process.env.LANG_UI || 'ru';
const T =
  L === 'ru'
    ? { demo: 'Загрузить демо-данные', loaded: 'Демо-данные загружены', agreed: 'Согласен', history: 'История', job: 'Заказ', undo: 'Отменить', client: 'Клиент', all: 'Все', copy: 'Дублировать', make: /Создать копию/, handOver: /Выдать/, show: 'Клиенту', refused: 'Отказ' }
    : { demo: 'Load demo data', loaded: 'Demo data loaded', agreed: 'Agreed', history: 'History', job: 'Job', undo: 'Undo', client: 'Customer', all: 'All', copy: 'Duplicate', make: /Create (a |the )?copy/i, handOver: /Hand over/, show: 'Customer', refused: 'Refused' };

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

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what, info) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}${ok || info === undefined ? '' : ' ' + JSON.stringify(info)}`);
    if (!ok) errors.push(what);
  };
  const start = async (opts = {}) => {
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, locale: 'ru-RU', colorScheme: SCHEME, ...opts });
    await ctx.addInitScript(
      ([s, l]) => {
        localStorage.setItem('mygarage.feedback', '0');
        localStorage.setItem('mygarage.scheme', s);
        localStorage.setItem('mygarage.lang', l);
      },
      [SCHEME, L],
    );
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text()) && errors.push(`console: ${m.text().slice(0, 300)}`));
    await page.goto(BASE + '#/settings?tab=data');
    await page.getByRole('button', { name: T.demo }).click({ timeout: 60000 });
    await page.getByText(T.loaded).first().waitFor({ timeout: 40000 });
    return page;
  };
  const kit = (page) => {
    const wait = (ms) => page.waitForTimeout(ms);
    const until = async (fn, n = 50) => {
      for (let k = 0; k < n; k++) {
        if (await fn().catch(() => false)) return true;
        await wait(120);
      }
      return false;
    };
    const rows = page.locator('.dsplit-row');
    const on = () => page.locator('.dsplit-row[data-on]').getAttribute('data-row', { timeout: 1500 }).catch(() => null);
    const panel = () => page.locator('[data-job-panel]').getAttribute('data-job-panel', { timeout: 1500 }).catch(() => null);
    const ids = () => rows.evaluateAll((l) => l.map((e) => e.getAttribute('data-row')));
    const hash = () => page.evaluate(() => location.hash);
    const board = async () => {
      await page.goto(BASE + '#/');
      await rows.first().waitFor({ timeout: 30000 });
      await page.locator('[data-job-panel]').waitFor();
      await wait(500);
    };
    const shot = async (name) => {
      await wait(400);
      await page.screenshot({ path: `${OUT}/${W}-${SCHEME}-${L}-${name}.png` });
    };
    const row = (id) => page.locator(`.dsplit-row[data-row="${id}"]`);
    return { wait, until, rows, on, panel, ids, hash, board, shot, row };
  };
  const PARTS = {
    // What it looks like: both columns in one window, the first car chosen, the switch of three signs.
    async look() {
      const page = await start();
      const { rows, on, panel, ids, hash, board, shot, until, wait, row } = kit(page);
      await board();
      const list = await ids();
      check(list.length > 3 && (await on()) === list[0] && (await panel()) === list[0], 'the board opens as «Список и машина»: the first car, its job beside it', { list: list.length });
      const box = await page.evaluate(() => {
        const r = (q) => document.querySelector(q)?.getBoundingClientRect();
        const l = r('.dsplit-list');
        const j = r('.dsplit-job');
        const f = r('.jp-foot');
        return { page: document.documentElement.scrollHeight - innerHeight, l: [l.left, l.right, l.bottom], j: [j.left, j.right, j.bottom], foot: f.bottom, h: innerHeight };
      });
      check(box.page <= 0, 'the window does not scroll — the list and the job do', box);
      check(box.l[1] < box.j[0] && Math.abs(box.l[2] - box.j[2]) < 1 && box.j[2] <= box.h && box.foot <= box.j[2], 'two plates of one height, the main button in sight', box);
      const cut = await page.evaluate(() => {
        const j = document.querySelector('.dsplit-job').getBoundingClientRect();
        return [...document.querySelectorAll('.dsplit-job *')].filter((e) => e.getClientRects().length && !e.closest('.row-hover, .swipe-action, .chip-row, svg') && (e.getBoundingClientRect().right > j.right + 1 || e.getBoundingClientRect().left < j.left - 1)).map((e) => `${e.tagName}.${e.className}`.slice(0, 80)).slice(0, 5);
      });
      check(!cut.length, 'nothing of the job is wider than its plate', cut);
      check((await page.locator('.dboard-modes .dboard-tab').count()) === 3, 'three ways to see the board');
      await shot('01-board');
      await rows.nth(2).click();
      check(await until(async () => (await panel()) === list[2] && (await on()) === list[2]), 'a click on a car — its job at the right');
      check((await hash()) === '#/', 'the board stays the board', await hash());
      check((await ids()).join() === list.join(), 'the list does not move under the hand');
      await shot('02-chosen');
      await page.keyboard.press('ArrowDown');
      check(await until(async () => (await panel()) === list[3] && (await on()) === list[3]), '↓ — the next car');
      await page.keyboard.press('ArrowUp');
      check(await until(async () => (await panel()) === list[2]), '↑ — back');
      // The tabs of the job are its own; the board's address is not touched.
      await page.locator('.jp .job-tabs [role=tab], .jp .job-tabs button').nth(1).click();
      check(await until(() => page.locator('[data-jp-scroll="notes"] .notes-composer').isVisible()), '«История» of the job, the field for a note at its foot');
      check((await hash()) === '#/', '… beside the list still', await hash());
      await shot('03-history');
      await page.locator('.jp .job-tabs button').nth(2).click();
      check(await until(async () => (await page.locator('[data-jp-scroll="expenses"]').count()) === 1), '«Расходы»');
      await page.locator('.jp .job-tabs button').nth(0).click();
      // The whole job: «Открыть», a double click, Enter; back — the same car.
      await page.locator('[data-jp="open"]').click();
      check(await until(async () => (await hash()) === `#/orders/${list[2]}`), '«Открыть» — the job as its own screen', await hash());
      await page.goBack();
      check(await until(async () => (await panel()) === list[2] && (await on()) === list[2]), 'back — the same car', await on());
      await row(list[1]).dblclick();
      check(await until(async () => (await hash()) === `#/orders/${list[1]}`), 'a double click opens it whole', await hash());
      await page.goBack();
      await until(async () => (await panel()) === list[1]);
      await row(list[1]).focus();
      await page.keyboard.press('Enter');
      check(await until(async () => (await hash()) === `#/orders/${list[1]}`), 'Enter on the chosen one too', await hash());
      await page.goBack();
      await until(async () => (await panel()) === list[1]);
      await row(list[3]).click({ button: 'right' });
      check(await until(() => page.locator('[role=menu]').first().isVisible()), 'the right button — the card’s menu');
      await page.keyboard.press('Escape');
      await wait(400);
      // How it is seen is kept; one stored before v1.125 opens as the new one.
      await page.locator('.dboard-tab[data-mode="cards"]').click();
      await page.locator('.dcard').first().waitFor();
      await page.reload();
      await page.locator('.dcard').first().waitFor({ timeout: 30000 });
      check((await page.locator('.dsplit').count()) === 0, '«Карточки» picked — kept');
      await page.evaluate(() => localStorage.setItem('mygarage.deskBoard', JSON.stringify({ mode: 'cards', important: [], pinned: [] })));
      await page.reload();
      check(await until(async () => (await page.locator('.dsplit-row').count()) > 3, 200), 'the cards kept from before — «Список и машина» once');
      // Half a window: the list alone.
      await page.setViewportSize({ width: 900, height: 900 });
      check(await until(async () => (await page.locator('.dsplit-job').count()) === 0 && (await rows.count()) > 3), 'a narrow window: the list alone');
      await shot('04-narrow');
      await rows.nth(1).click();
      check(await until(async () => (await hash()) === `#/orders/${list[1]}`), '… a click opens the job', await hash());
      await page.context().close();
    },
    // The job works there: a line added, the customer's yes, a copy, the car handed over.
    async work() {
      const page = await start();
      const { rows, on, panel, ids, hash, board, shot, until, wait, row } = kit(page);
      await board();
      const list = await ids();
      const read = (id) =>
        page.evaluate(async (x) => {
          const { db } = await import('/src/db/db.ts');
          const items = await db.items.where('orderId').equals(x).toArray();
          return { lines: items.length, approved: items.filter((i) => i.approvalState === 'approved').length, stage: (await db.orders.get(x))?.stage };
        }, id);
      // A line by the chip under the lines.
      const total = () => page.locator('[data-jp-total] .jp-total-sum').innerText();
      const before = await read(list[0]);
      const sum0 = await total();
      await page.locator('.jp .chip.quick-chip').first().click();
      check(await until(async () => (await read(list[0])).lines === before.lines + 1), 'a quick line is added in the job at the right');
      check((await hash()) === '#/' && (await panel()) === list[0], 'still on the board');
      await wait(600);
      const sum1 = await total();
      const inRow = (await row(list[0]).locator('.dsplit-sum').innerText()).replace(/\s/g, '');
      check(sum1.replace(/\s/g, '').startsWith(inRow.replace(/[A-Z]+$/, '')), 'the sum in the list and at the foot — one', { sum0, sum1, inRow });
      await page.keyboard.press('1');
      check(await until(() => page.locator('[role=dialog]').first().isVisible()), 'its key «1» opens «Добавить» there');
      await page.keyboard.press('Escape');
      await until(async () => (await page.locator('[role=dialog]').count()) === 0);
      await wait(300);
      // On «Клиент»: the customer's yes — the car leaves the list, its job stays till another is chosen.
      await page.locator('[data-board-steps] .dboard-tab[data-step="client"]').click();
      await until(async () => (await rows.count()) === 1);
      const waiting = (await ids())[0];
      check(await until(async () => (await panel()) === waiting), 'another tab — its first car');
      await page.locator('.jp-foot').getByRole('button', { name: T.agreed }).click();
      check(await until(async () => (await read(waiting)).approved > 0), 'the customer’s yes, from the board');
      await wait(700);
      check((await panel()) === waiting, 'its turn has changed: it leaves the list, its job stays', { on: await on(), panel: await panel(), hash: await hash() });
      await shot('05-agreed');
      await page.locator('[data-board-steps] .dboard-tab').first().click();
      await until(async () => (await rows.count()) === list.length);
      check((await panel()) === waiting && (await on()) === waiting, 'on «Все» — the same car');
      // A copy takes the job's place; «Отменить» — back.
      await page.locator('[data-jp="more"]').click();
      await page.getByRole('dialog').getByText(T.copy, { exact: true }).click();
      await page.getByRole('button', { name: T.make }).click();
      check(await until(async () => (await rows.count()) === list.length + 1 && (await panel()) !== waiting && (await panel()) === (await on())), 'a copy: in the list, its job at the right', { panel: await panel(), on: await on(), hash: await hash() });
      await page.getByRole('button', { name: T.undo }).last().click();
      check(await until(async () => (await rows.count()) === list.length && (await panel()) === waiting && (await hash()) === '#/'), '«Отменить» — the job again', { panel: await panel(), hash: await hash() });
      // The car goes from the board: the one that took its place.
      const now = await ids();
      const at = now.indexOf(waiting);
      await page.evaluate(async (id) => {
        const { changeStage } = await import('/src/services/orders.ts');
        await changeStage(id, 'closed');
      }, waiting).catch(async () => {
        await page.evaluate(async (id) => (await import('/src/db/db.ts')).db.orders.update(id, { stage: 'cancelled', cancelledAt: new Date().toISOString() }), waiting);
      });
      const next = now[at + 1] ?? now[at - 1];
      check(await until(async () => !(await ids()).includes(waiting) && (await panel()) === next && (await on()) === next), 'a car gone from the board — the next one', { next, panel: await panel(), on: await on() });
      await page.context().close();
    },
    // Where it leads: the last visit, the customer's window, two halves of the window, tabs, a job shown to its customer.
    async move() {
      const page = await start();
      const { rows, on, panel, ids, hash, board, shot, until, wait, row } = kit(page);
      await board();
      const list = await ids();
      let past;
      for (const id of list) {
        await row(id).click();
        await until(async () => (await panel()) === id);
        await wait(350);
        const l = page.locator('.jp-side [data-route^="/orders/"]').first();
        if (await l.count()) {
          past = await l.getAttribute('data-route');
          await l.click();
          break;
        }
      }
      check(!!past && (await until(async () => (await hash()) === `#${past}`)), 'the last visit (not on the board) opens as its own screen', { past, hash: await hash() });
      await page.goBack();
      await rows.first().waitFor();
      // «Клиенту»: the job alone, no other cars beside it.
      const shown = list[1];
      await row(shown).click();
      await until(async () => (await panel()) === shown);
      await page.locator('[data-jp="more"]').click();
      await page.getByRole('dialog').getByText(T.show, { exact: true }).first().click();
      check(await until(async () => (await page.locator('.dsplit').count()) === 0 && (await hash()).startsWith(`#/orders/${shown}`)), 'shown to the customer: its own screen, no list of cars', await hash());
      await shot('06-client');
      await page.evaluate(() => (Object.keys(localStorage).filter((k) => /client.?lock/i.test(k)).forEach((k) => localStorage.removeItem(k)), Object.keys(sessionStorage).forEach((k) => sessionStorage.removeItem(k))));
      await page.goto(BASE + '#/');
      await page.reload();
      await until(async () => (await panel()) !== null);
      // Looked at — not put first: the order of the list is the board's own.
      await row(list[3]).click();
      await until(async () => (await panel()) === list[3]);
      const now = await ids();
      check(now.indexOf(list[3]) > 0, 'a car looked at does not go to the top', { was: list, now });
      await page.context().close();
    },
    // What a careless hand must not do there, and what must not be lost (the faults the independent check found before the release).
    async guard() {
      const page = await start();
      const { rows, on, panel, ids, hash, board, shot, until, wait, row } = kit(page);
      await board();
      const list = await ids();
      const step = (s) => page.locator(`[data-board-steps] .dboard-tab[data-step="${s}"]`).click();
      const all = () => page.locator('[data-board-steps] .dboard-tab').first().click();
      const seen = () =>
        page.evaluate(async (l) => {
          const { db } = await import('/src/db/db.ts');
          const n = await db.news.toArray();
          return l.map((i) => (n.find((x) => x.orderId === i)?.seenAt ? 1 : 0)).join('');
        }, list);
      await page.evaluate(async (l) => {
        const { db } = await import('/src/db/db.ts');
        await db.news.clear();
        for (const id of l) await db.news.put({ id: 'answer:' + id, kind: 'answer', title: 't', orderId: id, at: new Date().toISOString() });
      }, list);
      await wait(900);
      check(!(await seen()).includes('1'), 'the car the board shows by itself: its news is read by nobody yet', await seen());
      await rows.first().click();
      check(await until(async () => (await seen())[0] === '1'), 'a click on its line — read');
      await rows.first().focus();
      for (let k = 1; k < list.length; k++) {
        await page.keyboard.down('ArrowDown');
        await wait(33);
      }
      await page.keyboard.up('ArrowDown');
      await wait(1000);
      check((await seen()) === '1' + '0'.repeat(list.length - 2) + '1', '↓ held: only the car it stopped at is read', await seen());
      // The arrows belong to the job once it is clicked.
      await row(list[2]).click();
      await until(async () => (await panel()) === list[2]);
      const lines = await page.locator('.jp-scroll').boundingBox();
      const spots = [[lines.x + lines.width / 2, lines.y + lines.height - 12]];
      for (const q of ['.jp-title', '.jp-total-label', '.jp-side .job-car-status']) {
        const s = await page.locator(q).first().boundingBox();
        spots.push([q === '.jp-side .job-car-status' ? s.x + s.width - 4 : s.x + 6, s.y + s.height / 2]);
      }
      const kept = [];
      for (const [x, y] of spots) {
        await page.mouse.click(x, y);
        await page.keyboard.press('ArrowDown');
        await wait(250);
        kept.push((await panel()) === list[2] && (await page.evaluate(() => document.activeElement.className)).includes('jp-scroll'));
      }
      check(kept.every(Boolean), 'a click anywhere in the job, ↓ — its lines scroll, the car stays', kept);
      // «История» stays while another tab of the app is in front, and what is typed in a sheet while the window is halved.
      await page.locator('.jp .job-tabs button').nth(1).click();
      await page.locator('[data-jp-scroll="notes"]').waitFor();
      await page.evaluate(() => {
        const el = document.querySelector('.dsplit').closest('[data-desk-tab], .desk-tab-window, .page-shell') ?? document.querySelector('.dsplit').parentElement;
        el.style.display = 'none';
        setTimeout(() => (el.style.display = ''), 500);
      });
      await wait(1100);
      check((await page.locator('[data-jp-scroll="notes"]').count()) === 1, 'hidden behind another tab and back: «История» still');
      await page.locator('.jp .job-tabs button').nth(0).click();
      await wait(300);
      await page.keyboard.press('1');
      await page.locator('[role=dialog]').first().waitFor();
      await page.setViewportSize({ width: 960, height: H });
      await wait(900);
      check((await page.locator('[role=dialog]').count()) === 1, 'the window halved while a sheet is open: the sheet stays');
      await page.keyboard.press('Escape');
      check(await until(async () => (await page.locator('.dsplit-job').count()) === 0), '… the list alone once it is closed');
      await page.setViewportSize({ width: W, height: H });
      await until(async () => (await panel()) === list[2]);
      // «Открыть» from «История» — «История».
      await page.locator('.jp .job-tabs button').nth(1).click();
      await page.locator('[data-jp-scroll="notes"]').waitFor();
      await page.locator('[data-jp="open"]').click();
      check(await until(async () => (await hash()) === `#/orders/${list[2]}?tab=notes`), '«Открыть» from «История» opens «История»', await hash());
      await page.goBack();
      await until(async () => (await panel()) === list[2]);
      // A copy opened whole, then taken back: the job it was made from, not «Не найдено».
      await page.locator('[data-jp="more"]').click();
      await page.getByRole('dialog').getByText(T.copy, { exact: true }).click();
      await page.getByRole('button', { name: T.make }).click();
      await until(async () => (await rows.count()) === list.length + 1 && (await panel()) !== list[2]);
      await page.locator('[data-jp="open"]').click();
      await until(async () => (await hash()).startsWith('#/orders/'));
      await wait(500);
      await page.getByRole('button', { name: T.undo }).last().click();
      check(await until(async () => (await hash()) === `#/orders/${list[2]}`), 'a copy taken back on its own screen — the job it was made from', await hash());
      await board();
      // By «Долги» to another tab: the job is one of its list.
      await row(list.at(-1)).click();
      await until(async () => (await panel()) === list.at(-1));
      await page.locator('[data-board-steps] .dboard-tab[data-tab="debts"]').click();
      await until(async () => (await page.locator('.dsplit').count()) === 0);
      await step('me');
      check(await until(async () => (await ids()).includes(await panel()) && (await on()) === (await panel())), 'by «Долги» to «Мне»: its own car at the right', { ids: await ids(), panel: await panel() });
      await all();
      await until(async () => (await rows.count()) === list.length);
      // Every line of a long job can be dragged to its end.
      const work = await page.evaluate(async (l) => {
        const { db } = await import('/src/db/db.ts');
        const { addItem } = await import('/src/services/estimate.ts');
        for (let k = 0; k < 24; k++) await addItem(l[0], { kind: 'labor', block: 'A', titleEn: `LINE ${k + 1}`, unitPriceFils: 1000 });
        return (await db.orders.bulkGet(l)).filter((o) => ['in_progress', 'awaiting_parts', 'ready'].includes(o.stage)).map((o) => o.id);
      }, list);
      await row(list[0]).click();
      const order = () => page.locator('.jp .job-lines [data-sort-id]').evaluateAll((l) => l.map((e) => e.dataset.sortId));
      await until(async () => (await panel()) === list[0] && (await order()).length > 24);
      await wait(500);
      const was = await order();
      await page.locator('.jp .job-lines .list-row').first().hover();
      const grip = await page.locator('.jp .job-lines .sort-grip').first().boundingBox();
      const area = await page.locator('.jp-scroll').boundingBox();
      const gx = grip.x + grip.width / 2;
      await page.mouse.move(gx, grip.y + grip.height / 2);
      await page.mouse.down();
      await page.mouse.move(gx, grip.y + 60, { steps: 4 });
      await page.mouse.move(gx, area.y + area.height - 4, { steps: 8 });
      await until(() => page.locator('.jp-scroll').evaluate((e) => e.scrollTop + e.clientHeight >= e.scrollHeight - 2));
      await wait(300);
      await page.mouse.up();
      check(await until(async () => (await order()).at(-1) === was[0]), 'a line dragged to the foot of a long job: the list scrolls with it', { place: (await order()).indexOf(was[0]) + 1, of: was.length });
      // The invoice out, the car leaves «Все»: ↓ — the one that took its place.
      const paidOne = work[0];
      const at = list.indexOf(paidOne);
      await row(paidOne).click();
      await until(async () => (await panel()) === paidOne);
      await page.evaluate(async (l) => {
        const m = await import('/src/services/money.ts');
        const g = await import('/src/services/lineGroups.ts');
        const { addItem } = await import('/src/services/estimate.ts');
        const advice = await g.addLineGroup(l[0], 'advice');
        await addItem(l[0], { kind: 'labor', block: 'A', titleEn: 'REAR BRAKES SOON', unitPriceFils: 35000, group: advice.id });
        await m.quickInvoice(l[0]);
      }, work);
      check(await until(async () => !(await ids()).includes(paidOne) && (await panel()) === paidOne), 'the invoice is out: the car leaves «Все», its job stays');
      const total = await page.locator('[data-jp-total]').innerText();
      await page.locator('.jp .lg-row [role=tab], .jp .lg-row .scroll-tabs button').last().click();
      await wait(600);
      check((await page.locator('[data-jp-total]').innerText().catch(() => '')) === total, 'on «Рекомендации» the invoice’s total is there still', total);
      await row(list[0]).focus();
      const left = await ids();
      await page.keyboard.press('ArrowDown');
      check(await until(async () => (await panel()) === left[Math.min(at, left.length - 1)]), '↓ — the car that took its place, not the first', { at, now: left.indexOf(await panel()) });
      // «Выдать» pressed twice by habit: one car goes, the next one's button waits.
      await page.evaluate(async (l) => {
        const { db } = await import('/src/db/db.ts');
        const m = await import('/src/services/money.ts');
        for (const id of l) {
          const inv = (await db.invoices.where('orderId').equals(id).toArray()).at(-1) ?? (await m.quickInvoice(id));
          const had = (await db.payments.where('orderId').equals(id).toArray()).reduce((s, x) => s + x.amountFils, 0);
          if (inv.totalFils > had) await m.addPayment(id, { kind: 'payment', method: 'card', amountFils: inv.totalFils - had });
        }
      }, work);
      await step('client');
      await until(async () => (await rows.count()) >= work.length);
      const out = (await ids()).filter((i) => work.includes(i));
      await row(out[0]).click();
      await until(async () => (await panel()) === out[0]);
      await wait(1500);
      const b = await page.locator('[data-hand-over]').boundingBox();
      const closed = () => page.evaluate(async (l) => (await (await import('/src/db/db.ts')).db.orders.bulkGet(l)).filter((o) => o.stage === 'closed').length, work);
      const spot = [b.x + b.width / 2, b.y + b.height / 2];
      await page.mouse.click(...spot);
      await wait(700);
      await page.mouse.click(...spot);
      await wait(900);
      check((await closed()) === 1 && (await panel()) !== out[0], '«Выдать» pressed twice: one car handed over, the next one waits', { closed: await closed() });
      await shot('07-handed-over');
      await wait(1000);
      check(!(await page.locator('.dsplit-job').getAttribute('data-fresh')), '… and a moment later its button works');
      await page.getByRole('button', { name: T.undo }).last().click();
      check(await until(async () => (await panel()) === out[0] && (await closed()) === 0), '«Отменить» — the car that went is at the right again');
      // «Отказ»: said which one went; «Отменить» — it is back, with its lines.
      const refused = await page.evaluate(async (l) => {
        const { db } = await import('/src/db/db.ts');
        const items = await db.items.toArray();
        return l.find((i) => items.some((x) => x.orderId === i && x.approvalState === 'pending') && !items.some((x) => x.orderId === i && x.approvalState === 'approved'));
      }, await ids());
      const live = (id) => page.evaluate(async (x) => (await (await import('/src/db/db.ts')).db.items.where('orderId').equals(x).toArray()).filter((i) => i.approvalState === 'pending' || i.approvalState === 'draft').reduce((s, i) => s + i.qty * i.unitPriceFils, 0), id);
      check(!!refused, 'a car that waits for the customer’s answer');
      if (refused) {
        await row(refused).click();
        await until(async () => (await panel()) === refused);
        await wait(400);
        const worth = await live(refused);
        await page.locator('.jp-foot').getByRole('button', { name: T.refused }).click();
        await page.getByRole('dialog').getByRole('button', { name: T.refused }).click();
        check(await until(async () => (await panel()) !== refused && (await page.locator('.undo-toast').last().innerText()).includes(T.refused)), '«Отказ» — the next car, and it is said which one went');
        await page.getByRole('button', { name: T.undo }).last().click();
        check(await until(async () => (await panel()) === refused && (await live(refused)) === worth), '«Отменить» — back at the right, its lines with it', { worth, now: await live(refused) });
      }
      // A job of one line (no grip to drag it by): the mouse on it — its buttons stand before the sum, not on it. And the registration
      // that runs out is in colour, the country under the VIN inside its row.
      await page.locator('[data-board-steps] .dboard-tab').first().click();
      await wait(600);
      const lone = await page.evaluate(async (l) => {
        const [{ db }, { addItem }] = [await import('/src/db/db.ts'), await import('/src/services/estimate.ts')];
        const id = (await db.orders.bulkGet(l)).find((o) => ['awaiting_approval', 'in_progress', 'diagnostics'].includes(o.stage)).id;
        await db.items.where('orderId').equals(id).delete();
        await addItem(id, { kind: 'labor', block: 'A', titleEn: 'Horn repair', unitPriceFils: 12500 });
        const o = await db.orders.get(id);
        // (a VIN of its own make: the first job in this step is whichever it is)
        await db.vehicles.update(o.vehicleId, { make: 'Toyota', model: 'Camry', vin: 'JTNB11HK6J3012345', regExpires: new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10), regFrom: 'hand' });
        return id;
      }, await ids());
      await row(lone).click();
      await until(async () => (await panel()) === lone && (await page.locator('.jp .job-lines .list-row').count()) === 1);
      await page.locator('.jp .job-lines .list-row').first().hover({ position: { x: 60, y: 16 } });
      await wait(400);
      const strip = await page.evaluate(() => {
        const r = document.querySelector('.jp .job-lines .list-row');
        const sum = r.querySelector('.money').getBoundingClientRect();
        return { grip: !!r.querySelector('.sort-grip'), shown: getComputedStyle(r.querySelector('.row-hover')).opacity, sum: Math.round(sum.left), buttons: [...r.querySelectorAll('.row-hover button')].filter((b) => b.getClientRects().length).map((b) => Math.round(b.getBoundingClientRect().right)) };
      });
      check(!strip.grip && strip.shown === '1' && strip.buttons.length > 0 && Math.max(...strip.buttons) <= strip.sum, 'one line alone: its buttons before the sum', strip);
      const paper = await page.evaluate(() => {
        const due = document.querySelector('.jp-side .paper-value[data-due="soon"]');
        const plain = document.querySelector('.jp-side .paper-label');
        const vin = document.querySelector('.jp-side .jp-vin');
        const made = vin?.querySelector('.vin-made')?.getBoundingClientRect();
        const r = vin?.querySelector('.paper-row')?.getBoundingClientRect();
        return { due: due && getComputedStyle(due).color, plain: getComputedStyle(plain).color, inRow: !!made && made.top >= r.top && made.bottom <= r.bottom };
      });
      check(!!paper.due && paper.due !== paper.plain && paper.inRow, 'the registration runs out — in colour; the country inside the VIN’s row', paper);
      if (OUT) await page.screenshot({ path: `${OUT}/one-line.png` });
      await page.context().close();
    },
    // The phone has none of it.
    async phone() {
      const page = await start({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
      await page.goto(BASE + '#/');
      await page.locator('.job-row').first().waitFor({ timeout: 30000 });
      check((await page.locator('.dsplit, .jp').count()) === 0, 'the phone: its own list, as before');
      await page.locator('.job-card-open').first().tap();
      await page.locator('.job-body').first().waitFor();
      check((await page.locator('.jp').count()) === 0 && (await page.locator('.screen-bottom .sticky-bar').count()) >= 1, '… and its own job, the main button in the bar');
      await page.context().close();
    },
  };
  for (const [name, run] of Object.entries(PARTS)) if (!PART || PART === name) await run().catch((e) => (console.log(`FAIL ${name}: ${e.message.split('\n')[0]}`), errors.push(`${name}: ${e.message}`)));
  await browser.close();
  console.log(errors.length ? `\n${errors.length} failed\n${errors.join('\n')}` : '\nall ok');
  process.exit(errors.length ? 1 : 0);
})();
