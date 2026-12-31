const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { openJobTab } = require('./jobtab.cjs');

/*
 * v1.110 — release 1 of the calm-decisions audit (23/12): what worked against the manager. Every name made up; WhatsApp played in the
 * page, nothing sent. A phone 390×844 (W=320 — the narrow one; SCHEME=dark; LANG_UI=en):
 * - the time promised: changed — «Отменить» puts it back; «История» says from when to when, and the customer's words under his answer;
 * - «Заказать» without the garage's WhatsApp: nothing goes silently — the chat to open by hand, «заказано» with «Отменить»;
 * - an expense the owner was told of and corrected since: «Отправить изменение»;
 * - two jobs of one customer wait, he writes «ok»: neither is agreed — «за какую машину?», the pick agrees that job alone, «Отменить»;
 * - the AI's card of a request added to an open job; «Отменить» of a job with money on it asks first.
 * Shots — test-results/v1110/.
 *
 * Usage: BASE_URL=http://localhost:5181/ node e2e/v1110.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const W = Number(process.env.W || 390);
const EN = process.env.LANG_UI === 'en';
const TAG = `${W}${process.env.SCHEME === 'dark' ? '-dark' : ''}${EN ? '-en' : ''}`;
const OUT = path.join(__dirname, '..', 'test-results', 'v1110');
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

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    const ctx = await browser.newContext({ viewport: { width: W, height: W === 320 ? 640 : 844 }, deviceScaleFactor: 2, locale: EN ? 'en-GB' : 'ru-RU', hasTouch: true, isMobile: true });
    await ctx.addInitScript(
      ({ scheme, lang }) => {
        localStorage.setItem('mygarage.feedback', '0');
        localStorage.setItem('mygarage.zamSound', '0');
        if (scheme) localStorage.setItem('mygarage.scheme', scheme);
        if (lang) localStorage.setItem('mygarage.lang', lang);
      },
      { scheme: process.env.SCHEME, lang: process.env.LANG_UI },
    );
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`console: ${m.text()}`));
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
    const shot = (name) => page.screenshot({ path: `${OUT}/${name}-${TAG}.png` });
    const wait = (ms) => page.waitForTimeout(ms);
    const toast = (re) => page.locator('.mantine-Notification-root').filter({ hasText: re }).last();
    const fits = async (what) => {
      const wide = await page.evaluate(() => [...document.querySelectorAll(document.querySelector('.mantine-Modal-content') ? '.mantine-Modal-content *' : '.screen[data-role="top"] *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 1 && !e.closest('.chip-row, .fade-row, .scroll-tabs, .job-tabs, .hf-strip, [data-role="under"]') && getComputedStyle(e).visibility !== 'hidden'; }).slice(0, 3).map((e) => e.className || e.tagName));
      check(!wide.length, `${what}: nothing past the screen's edge ${wide.length ? JSON.stringify(wide) : ''}`);
    };
    await page.goto(BASE + '#/');
    await wait(1200);

    // One customer, two cars: a quote sent for each.
    const s = await page.evaluate(async () => {
      const { db, uid } = await import('/src/db/db.ts');
      const { checkIn } = await import('/src/services/orders.ts');
      const { createCustomer } = await import('/src/services/customers.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const c = await createCustomer({ name: 'Omar Test', phone: '050 700 7001', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
      const jobs = [];
      for (const [number, make, model, name, fils] of [['70011', 'Toyota', 'Camry', 'FRONT BRAKE PADS', 40000], ['70022', 'Nissan', 'Patrol', 'WATER PUMP', 90000]]) {
        const o = await checkIn({ customerId: c.id, plate: { emirate: 'DXB', code: 'K', number }, make, model, name: c.name, phone: c.phone, docLanguage: 'en', complaint: 'Noise', arrivedNow: true });
        const i = await addItem(o.id, { kind: 'part', block: 'A', titleEn: name, unitPriceFils: fils });
        jobs.push({ id: o.id, number: o.number, item: i.id });
      }
      const sup = uid();
      await db.suppliers.add({ id: sup, name: 'Noor Parts Test', phone: '+971507776655', createdAt: new Date().toISOString() });
      await db.items.update(jobs[0].item, { offers: [{ id: 'of1', kind: 'oem', costFils: 18000, supplierId: sup }] });
      return { customer: c.id, jobs, sup };
    });
    const [a, b] = s.jobs;
    const item = (id) => page.evaluate(async (id) => (await import('/src/db/db.ts')).db.items.get(id), id);
    const job = (id) => page.evaluate(async (id) => (await import('/src/db/db.ts')).db.orders.get(id), id);

    // 1. «Заказать» without the garage's WhatsApp (v1.111: after the customer and the owner said yes — here aloud).
    const yes = await page.evaluate(async ({ id, item, sup }) => {
      const { agreeByClient, confirmByOwner } = await import('/src/services/buyOk.ts');
      const c = await agreeByClient(id, [item], { by: 'spoken' });
      const o = await confirmByOwner(id, { by: 'spoken' }, [{ itemId: item, costFils: 18000, supplierId: sup, offerId: 'of1' }], 'card');
      window.__yes = { c, o };
      return true;
    }, { id: a.id, item: a.item, sup: s.sup });
    check(yes, 'the customer and the owner agreed');
    await page.goto(BASE + `#/orders/${a.id}`);
    await page.getByRole('button', { name: EN ? /^(Order|Purchase)$/ : /^(Заказать|Закупка)$/ }).first().tap(); // (v1.152: on «Согласовано» — «Закупка»)
    await page.locator('[data-buy-go]').waitFor();
    await wait(600);
    await page.evaluate(() => window.addEventListener('click', (e) => e.target.closest?.('a[target="_blank"]') && e.preventDefault(), true));
    await page.locator('[data-buy-go]').tap();
    const link = page.locator(`[data-buy-hand="${s.sup}"]`);
    await link.waitFor({ timeout: 8000 });
    check((await item(a.item)).procurementStatus !== 'ordered', 'not ordered yet: nothing went');
    check(decodeURIComponent(await link.getAttribute('href')).includes('180.00 AED'), 'the chat opens with the order in it');
    await link.scrollIntoViewIfNeeded();
    await fits('the order by hand');
    await shot('01-order-by-hand');
    // (it stands where «Заказать» was: the app lets no second tap of a double tap onto it — ui/tapGuard.ts)
    await wait(700);
    await link.tap();
    await wait(900);
    check((await item(a.item)).procurementStatus === 'ordered', 'the chat opened — «заказано»');
    await toast(/Noor/).getByRole('button').first().tap();
    await wait(500);
    check((await item(a.item)).procurementStatus !== 'ordered', '«Отменить» — not ordered again');
    // (both yeses taken back: below, this car's quote waits for the customer again)
    await page.evaluate(async () => {
      await window.__yes.o.undo();
      await window.__yes.c.undo();
    });
    await page.keyboard.press('Escape');
    await wait(600);

    // 2. The time promised.
    const due = async (n) => {
      await openJobTab(page, 'car');
      const row = top('[data-car-row="due"], .due-chip').first();
      await row.scrollIntoViewIfNeeded();
      await row.tap();
      const chips = page.locator('.mantine-Modal-content .chip-row').first().locator('.chip');
      await chips.first().waitFor();
      await wait(500);
      await chips.nth(n).tap();
      await wait(900);
    };
    await due(1);
    const first = (await job(a.id)).promisedReadyAt;
    check(!!first, 'the time set');
    await shot('02-due-toast');
    await due(2);
    const second = (await job(a.id)).promisedReadyAt;
    check(second !== first, 'the time moved');
    await toast(EN ? /^Due/ : /^Срок/).getByRole('button').first().tap();
    await wait(600);
    check((await job(a.id)).promisedReadyAt === first, '«Отменить» — the time as it was');
    await due(2);

    // 3. The quotes sent; he answers «ok» — for which car?
    await page.evaluate(
      async ({ jobs }) => {
        const { sendVersion } = await import('/src/services/estimate.ts');
        const { syncStage } = await import('/src/services/flow.ts');
        const { setWaTransport, refreshWa } = await import('/src/services/whatsapp.ts');
        const { SyncError } = await import('/src/services/sync/api.ts');
        for (const j of jobs) {
          await sendVersion(j.id, { via: 'whatsapp' });
          await syncStage(j.id);
        }
        await new Promise((r) => setTimeout(r, 50));
        const chat = '971507007001@c.us';
        window.__msgs = [{ id: `false_${chat}_OK1`, chat, me: false, t: Date.now(), type: 'chat', text: 'Ok' }];
        window.__out = [];
        setWaTransport(async (p, init) => {
          if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '2.3', error: '', chats: 1, unread: 0, later: true, turns: true };
          if (p === 'chats') return { chats: [{ id: chat, name: 'Omar Test', group: false, phone: '971507007001', unread: 0, t: Date.now(), archived: false, pinned: false, muted: false, self: false, last: null }], total: 1, unread: 0 };
          if (p === 'messages') return { messages: init.query.chat === chat ? window.__msgs : [], more: false };
          if (p === 'number') return { ok: true, chat };
          if (p === 'outbox' && init.method === 'POST') {
            window.__out.push(...init.body.items);
            return { ok: true, items: init.body.items.map((x) => ({ key: x.key, state: 'sent', at: Date.now() })) };
          }
          if (p === 'outbox') return { ok: true, items: [], queued: 0, failed: 0, sent: 0 };
          throw new SyncError(404, 'not found');
        });
        await refreshWa();
      },
      { jobs: s.jobs },
    );
    await page.goto(BASE + '#/');
    await wait(900);
    await page.goto(BASE + `#/orders/${b.id}`);
    const which = top('[data-customer-answer="which"]');
    await which.waitFor({ timeout: 12000 });
    await which.scrollIntoViewIfNeeded();
    await wait(400);
    await fits('which car');
    await shot('03-which-car');
    check((await item(b.item)).approvalState === 'pending' && (await item(a.item)).approvalState === 'pending', 'nothing agreed by itself');
    await top(`[data-answer-car="${a.id}"]`).tap();
    await wait(1200);
    check((await item(a.item)).approvalState === 'approved', 'the Camry picked — its line agreed');
    check((await item(b.item)).approvalState === 'pending', 'the Patrol still waits');
    check((await which.count()) === 0, 'not asked again');
    await shot('04-agreed-undo');
    await page.goto(BASE + `#/orders/${a.id}`);
    await openJobTab(page, 'notes');
    await wait(700);
    const feed = (await top('.hf-row[data-hist="field"]').first().innerText()).replace(/\s+/g, ' ');
    check(EN ? /Due: \w{3} \d\d\/\d\d \d\d:\d\d/.test(feed) : /Срок: [а-я]{2} \d\d\/\d\d \d\d:\d\d/.test(feed), `«История»: «${feed}»`);
    check(/«Ok»/.test(await top('[data-hist-said]').first().innerText()), 'his own words under «Клиент согласен»');
    await fits('the history');
    await shot('05-history');

    // 4. An expense the owner was told of, corrected.
    await page.evaluate(
      async ({ a, customer }) => {
        const { saveWaAuto } = await import('/src/services/waAuto.ts');
        const { db } = await import('/src/db/db.ts');
        const { addExpense } = await import('/src/services/money.ts');
        const { updateEntry } = await import('/src/services/entries.ts');
        await saveWaAuto('boss', { to: { chat: '971500000009@c.us', name: 'Boss' }, on: false });
        const o = await db.orders.get(a.id);
        const cat = (await db.expenseCategories.toArray()).find((x) => x.code === 'parts');
        const e = await addExpense({ date: new Date().toISOString().slice(0, 10), categoryId: cat.id, amountFils: 48000, vatFils: 0, vendor: 'Star Parts Test', method: 'cash', orderId: o.id, vehicleId: o.vehicleId, customerId: customer, overLimitComment: 'test' });
        await db.expenses.update(e.id, { toBoss: { at: new Date().toISOString(), orderId: o.id, fils: 48000, said: 'old' } });
        await updateEntry({ source: 'expense', id: e.id }, { amountFils: 52000 });
      },
      { a, customer: s.customer },
    );
    await page.goto(BASE + '#/money');
    await top('.list-row').filter({ hasText: 'Star Parts Test' }).first().tap();
    const boss = page.locator('[data-boss-send="changed"]');
    await boss.waitFor({ timeout: 8000 });
    await boss.scrollIntoViewIfNeeded();
    check((EN ? /Send the change/ : /Отправить изменение/).test(await boss.innerText()), 'corrected since — said on the button');
    await wait(400);
    await shot('06-expense-changed');
    await page.keyboard.press('Escape');
    await wait(700);

    // 5. The AI's cards.
    await page.evaluate(
      async ({ a }) => {
        const { notifyAi } = await import('/src/services/ai.ts');
        notifyAi({ kind: 'request', orderId: a.id, number: a.number, car: 'Toyota Camry', merged: true, undo: async () => ({ stayed: 2 }) });
      },
      { a },
    );
    await page.locator('[data-ai-notice="request"]').waitFor();
    await wait(500);
    await shot('07-ai-merged');
    await page.locator('.ai-undo').tap();
    await wait(700);
    check(await toast(EN ? /2/ : /Осталось строк: 2/).isVisible(), 'what stayed is said');
    await shot('08-ai-stayed');
    await page.evaluate(
      async ({ a }) => {
        const { notifyAi } = await import('/src/services/ai.ts');
        notifyAi({ kind: 'request', orderId: a.id, number: a.number, car: 'Toyota Camry', undo: async () => ({ ask: { id: a.id, number: a.number } }) });
      },
      { a },
    );
    await page.locator('.ai-undo').waitFor({ timeout: 15000 });
    await wait(500);
    await page.locator('.ai-undo').tap();
    await page.locator('.mantine-Modal-content').last().waitFor();
    await wait(700);
    await shot('09-ai-ask');
    check(!!(await job(a.id)), 'the job is still there: asked first');
  } catch (e) {
    errors.push(String(e.stack || e));
  }
  await browser.close();
  if (errors.length) {
    console.error(`FAILED (${errors.length}):\n${errors.join('\n')}`);
    process.exit(1);
  }
  console.log('v1.110 e2e: ok');
})();
