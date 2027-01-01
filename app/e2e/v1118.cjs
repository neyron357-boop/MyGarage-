const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { unfoldBuy } = require('./buyfold.cjs');

/*
 * v1.118 (the owner's notes №137, №139): the manager's draft asks the shops for prices and orders from itself — «Поставщики» and
 * «Заказать» on its tab have its parts only; the first yes takes them into the job, the sheet stays on them; «Отменить» — back in the
 * draft; and no «PRICE ONLY» in the words to the shops. Everything is made up; the garage's server is played in the page.
 *
 * Usage: the dev server started afresh, then: BASE_URL=http://localhost:5182/ node e2e/v1118.cjs
 *   W=390 H=844  WHERE=phone|desk  SCHEME=light|dark  LANG_UI=ru|en  OUT=<folder>
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = process.env.OUT || path.join(__dirname, '..', 'test-results', 'v1118');
fs.mkdirSync(OUT, { recursive: true });
const desk = process.env.WHERE === 'desk';
const W = Number(process.env.W || (desk ? 1440 : 390));
const H = Number(process.env.H || (desk ? 900 : 844));
const SCHEME = process.env.SCHEME || 'light';
const L = process.env.LANG_UI || 'ru';
const T = {
  ru: { suppliers: 'Поставщики', request: /^Запрос/, order: 'Заказать', clientQ: 'Клиент согласен', inJob: /детали в заказе/, undo: 'Отменить', send: /^Отправить/, go: /^Заказать · 525\.00$/, waits: /^ждём владельца/, offQ: 'Снять согласие клиента?', off: 'Снять' },
  en: { suppliers: 'Suppliers', request: /^(Ask|Request)/, order: 'Order', clientQ: 'Customer agreed', inJob: /parts on the job/, undo: 'Undo', send: /^Send/, go: /^Order · 525\.00$/, waits: /^waiting for the owner/, offQ: 'Take the customer’s yes back?', off: 'Take back' },
}[L];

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
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, isMobile: !desk, hasTouch: !desk, locale: 'ru-RU', colorScheme: SCHEME });
  await ctx.addInitScript(
    ([s, l]) => {
      localStorage.setItem('mygarage.feedback', '0');
      localStorage.setItem('mygarage.scheme', s);
      localStorage.setItem('mygarage.lang', l);
      // (v1.125: the board opens as «Список и машина» — this one looks at the cards)
      localStorage.getItem('mygarage.deskBoard') ?? localStorage.setItem('mygarage.deskBoard', '{"mode":"cards","looks":3}');
    },
    [SCHEME, L],
  );
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text()) && errors.push(`console: ${m.text().slice(0, 200)}`));
  const wait = (ms) => page.waitForTimeout(ms);
  const top = (sel) => page.locator(desk ? sel : `.screen[data-role="top"] ${sel}`);
  const shot = (name) => page.screenshot({ path: `${OUT}/${desk ? 'desk' : W}-${SCHEME}-${L}-${name}.png` });
  const press = (loc) => (desk ? loc.click() : loc.tap());

  try {
    await page.goto(BASE + '#/');
    await wait(1200);
    const made = await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const { ensureSeed } = await import('/src/services/seed.ts');
      const { setWaTransport, refreshWa } = await import('/src/services/whatsapp.ts');
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem, updateItem } = await import('/src/services/estimate.ts');
      const { addLineGroup } = await import('/src/services/lineGroups.ts');
      const { saveWaAuto } = await import('/src/services/waAuto.ts');
      const { createCustomer } = await import('/src/services/customers.ts');
      await ensureSeed();
      await db.settings.update('main', { cashStartFils: 500000 });
      window.__sent = [];
      setWaTransport(async (p, init) => {
        if (p === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' } };
        if (p === 'chats') return { chats: [], total: 0, unread: 0 };
        if (p === 'messages') return { messages: [], more: false };
        if (p === 'number') return { ok: true, chat: 'x@c.us' };
        if (p === 'outbox') {
          const items = init?.body?.items ?? [];
          window.__sent.push(...items);
          return { items: items.map((x) => ({ key: x.key, state: 'sent' })) };
        }
        return {};
      });
      await refreshWa();
      await saveWaAuto('boss', { to: { chat: '971501230000@c.us', name: 'Omar' }, on: false });
      const wa = (phone) => ({ phone, whatsapp: phone, waBy: 'hand' });
      await db.suppliers.bulkPut([{ id: 'x-a', name: 'Desert Spare Parts Trading LLC', ...wa('+971501110001') }]);
      const job = async (number, customer) => {
        const o = await checkIn({ plate: { emirate: 'DXB', code: 'B', number }, make: 'Toyota', model: 'Camry', year: 2019, docLanguage: 'en', complaint: '', arrivedNow: true, ...customer });
        const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Brake pads', unitPriceFils: 30000 });
        const d = (await addLineGroup(o.id, 'draft')).id;
        const rad = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Radiator', unitPriceFils: 90000, group: d });
        await updateItem(rad.id, { offers: [{ id: 'of-' + number, kind: 'oem', costFils: 50000, supplierId: 'x-a' }] });
        const hose = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Radiator hose', unitPriceFils: 9000, group: d });
        return { id: o.id, d, pads: pads.id, rad: rad.id, hose: hose.id };
      };
      const c = await createCustomer({ name: 'Fast', phone: '050 128 0129', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'company', companyName: 'Fast Rent' });
      return { one: await job('12801', { name: 'Draft Test', phone: '050 128 0128' }), firm: await job('12802', { customerId: c.id, name: c.name, phone: c.phone }) };
    });
    const j = made.one;
    const look = (x) =>
      page.evaluate(async (o) => {
        const { db } = await import('/src/db/db.ts');
        const { liveLines } = await import('/src/domain/flow.ts');
        const items = await db.items.where('orderId').equals(o.id).toArray();
        const of = (id) => items.find((i) => i.id === id);
        return { live: liveLines(items).map((i) => i.titleEn), rad: [of(o.rad).group === o.d ? 'draft' : 'job', of(o.rad).approvalState, of(o.rad).procurementStatus ?? 'needed'].join(), hose: of(o.hose).group === o.d ? 'draft' : 'job', tabs: (await db.orders.get(o.id)).lineGroups?.map((g) => g.id) };
      }, x);
    const until = async (fn) => {
      for (let k = 0; k < 40; k++) {
        if (await fn()) return true;
        await wait(200);
      }
      return false;
    };
    const openDraft = async (x) => {
      await page.goto(BASE + `#/orders/${x.id}?group=${x.d}`);
      await top(`:is([data-line-act="buy"], [data-part-act="buy"])`).waitFor({ timeout: 20000 });
      await wait(700);
    };
    const buy = page.locator('.mantine-Modal-content.buy-sheet').filter({ visible: true });
    const step = (who) => buy.locator(`[data-buy-step="${who}"]`);
    const openBuy = async () => {
      await press(top(`:is([data-line-act="buy"], [data-part-act="buy"])`));
      await buy.waitFor({ timeout: 8000 });
      await wait(700);
      await unfoldBuy(buy, 'shops', press);
    };

    // 1. the draft's tab: «Поставщики» and «Заказать» of its own
    await openDraft(j);
    await shot('1-draft');
    await press(top(`[data-line-act="suppliers"]`));
    const ask = page.locator('.mantine-Modal-content').filter({ has: page.locator('[data-ask-part]') });
    // (v1.157: it opens low — the whole window is behind «Другие»)
    await press(page.locator('[data-ask-more]'));
    await ask.waitFor({ timeout: 8000 });
    await wait(900);
    const askIds = await ask.locator('[data-ask-part]').evaluateAll((els) => els.map((e) => e.getAttribute('data-ask-part')));
    check(askIds.sort().join() === [j.rad, j.hose].sort().join(), `«Поставщики» on the draft — its parts only: ${askIds.length}`);
    await shot('2-ask');
    const words = await ask.locator('[data-ask-text]').evaluate((e) => e.textContent);
    check(/RADIATOR/i.test(words) && !/price only|not an order/i.test(words), `№139: the words to the shop — «${words.replace(/\s+/g, ' ').slice(0, 160)}»`);
    const who = ask.locator('[data-ask-supplier="x-a"]');
    if ((await who.getAttribute('aria-pressed')) !== 'true') await press(who);
    await wait(300);
    await press(ask.locator('[data-ask-send]'));
    check(await until(() => page.evaluate(() => window.__sent.some((x) => /971501110001/.test(JSON.stringify(x)) && /RADIATOR HOSE/.test(JSON.stringify(x.parts))))), 'the request went to the shop');
    let now = await look(j);
    check(now.rad === 'draft,draft,needed' && now.live.length === 1, `asked — the part stays in the draft, counted nowhere: ${now.rad}`);
    await wait(900);

    // 2. «Заказать» — the draft's parts, the same three steps (the job opened from the board, as a person does: «Назад» leads there)
    await page.goto(BASE + '#/money');
    await wait(700);
    await page.goto(BASE + '#/');
    const card = desk ? page.locator(`.dcard-open[data-route="/orders/${j.id}"]`).first() : top('.job-card-open').filter({ hasText: '12801' }).first();
    await card.waitFor({ timeout: 15000 });
    await wait(700);
    await press(card);
    await top(`[data-group-tab]`).last().waitFor({ timeout: 15000 });
    await wait(900);
    await press(top(`[data-group-tab]`).last());
    await wait(500);
    await openBuy();
    const rows = await buy.locator('[data-buy-part]').evaluateAll((els) => els.map((e) => e.getAttribute('data-buy-part')));
    check(rows.sort().join() === [j.rad, j.hose].sort().join(), '«Заказать» on the draft — its parts only');
    check((await buy.locator('[data-buy-next]').innerText()) === T.clientQ, 'the customer first');
    await shot('3-order');
    await press(buy.locator('[data-buy-next="client"]'));
    await buy.locator('[data-buy-step="client"][data-state="ok"]').waitFor({ timeout: 8000 });
    await wait(700);
    now = await look(j);
    check(now.rad === 'job,approved,needed' && now.hose === 'draft', `his yes — this part is on the job, the other still in the draft: ${now.rad}, ${now.hose}`);
    check((await buy.locator(`[data-buy-part="${j.rad}"][data-on]`).count()) === 1, 'the sheet stays on it');
    const toast = page.locator('.mantine-Notification-root').filter({ hasText: T.inJob }).last();
    check((await toast.count()) === 1, `said: ${(await toast.innerText().catch(() => '—')).replace(/\s+/g, ' ')}`);
    await shot('4-client');
    // «Отменить» — in the draft again
    await press(toast.getByRole('button', { name: T.undo }));
    // (the labour charge is named by the job's parts again a moment later)
    await until(async () => { const x = await look(j); return x.rad === 'draft,draft,needed' && !x.live.some((l) => /RADIATOR/i.test(l)); });
    now = await look(j);
    check(now.rad === 'draft,draft,needed' && !now.live.some((x) => /RADIATOR/i.test(x)) && now.tabs.includes(j.d), `«Отменить» — back in the draft: ${now.rad}; counted: ${now.live}; ${now.tabs}`);
    await wait(900);
    await press(buy.locator('[data-buy-next="client"]'));
    await buy.locator('[data-buy-step="client"][data-state="ok"]').waitFor({ timeout: 8000 });
    await wait(700);
    // × on the yes — the same: what it took out of the draft is there again
    await press(step('client').locator('[data-buy-off]'));
    const sure = page.locator('.mantine-Modal-content').filter({ hasText: T.offQ }).last();
    await sure.waitFor({ timeout: 8000 });
    await wait(500);
    await press(sure.getByRole('button', { name: T.off, exact: true }).last());
    check(await until(async () => { const x = await look(j); return x.rad === 'draft,draft,needed' && x.hose === 'draft' && !x.live.some((l) => /RADIATOR/i.test(l)); }), `× — back in the draft: ${(await look(j)).rad}`);
    await wait(900);
    await press(buy.locator('[data-buy-next="client"]'));
    await buy.locator('[data-buy-step="client"][data-state="ok"]').waitFor({ timeout: 8000 });
    await wait(500);
    await press(step('owner').locator('[data-buy-spoken]'));
    await buy.locator('[data-buy-step="owner"][data-state="ok"]').waitFor({ timeout: 8000 });
    await wait(500);
    check(T.go.test(await buy.locator('[data-buy-go]').innerText()), `both agreed — ${await buy.locator('[data-buy-go]').innerText()}`);
    await shot('5-both');
    await press(buy.locator('[data-buy-go]'));
    await wait(1500);
    await shot('6-review');
    await press(page.locator('.mantine-Modal-content').filter({ hasText: 'Desert Spare' }).last().getByRole('button', { name: T.send }).first());
    check(await until(async () => (await look(j)).rad === 'job,approved,ordered'), `the order went — ${(await look(j)).rad}`);
    await wait(900);
    await shot('7-job');
    check((await top('[data-draft-in-bar]').count()) === 0, 'the job’s own tab is open under it');
    check(await until(() => page.evaluate(() => /group=/.test(location.hash) && !history.state?.mgSheet)), `the tab is in the address too: ${await page.evaluate(() => location.hash)}`);
    // one «Назад» — the board, not this job on its other tab
    await press(desk ? page.locator('.desk-back').first() : top('.nav-back'));
    await wait(1200);
    const at = await page.evaluate(() => location.hash);
    check(at === '#/' || at === '', `«Назад» once — the board: ${at}`);
    if (!desk) check((await page.locator('.screen[data-role="top"][data-path="/"]').count()) === 1, 'the board is the screen in front');

    // 3. a company is not asked: the owner's question leaves the part in the draft, said on the draft's tab
    const f = made.firm;
    await openDraft(f);
    await openBuy();
    await press(buy.locator('[data-buy-ask-owner]'));
    await wait(1200);
    await press(page.locator('.mantine-Modal-content').filter({ hasText: 'Parts to buy' }).last().getByRole('button', { name: T.send }).first());
    const state = top('[data-buy-state-row]');
    await state.waitFor({ timeout: 10000 });
    now = await look(f);
    check(T.waits.test((await state.innerText()).replace(/\u00a0/g, ' ')) && now.rad === 'draft,draft,needed', `the owner asked — said on the draft: ${await state.innerText()}; ${now.rad}`);
    await wait(500);
    await shot('8-company');
    await press(top('[data-part-act="buy"]'));
    await buy.waitFor({ timeout: 8000 });
    await wait(700);
    await press(step('owner').locator('[data-buy-spoken]'));
    check(await until(async () => (await look(f)).rad.startsWith('job,')), `his yes — on the job: ${(await look(f)).rad}`);
    await wait(500);
    await press(buy.locator('[data-buy-go]'));
    await wait(1500);
    await press(page.locator('.mantine-Modal-content').filter({ hasText: 'Desert Spare' }).last().getByRole('button', { name: T.send }).first());
    check(await until(async () => (await look(f)).rad.endsWith(',ordered')), 'ordered');

    // 4. a line's card in the draft: «Поставщики» there, «Клиенту» not
    await page.goto(BASE + `#/orders/${j.id}?group=${j.d}`);
    await wait(1500);
    await press(top('.job-lines').getByText(/RADIATOR HOSE/i).first());
    // (v1.160: the request — in the card's «⋯»)
    await page.locator('.line-sheet [data-line-more]').waitFor({ timeout: 8000 });
    await wait(700);
    await press(page.locator('.line-sheet [data-line-more]'));
    await wait(400);
    check((await page.locator('[data-line-request]:visible').filter({ hasText: T.request }).count()) === 1, 'the card of a draft’s part asks the suppliers');
    await shot('9-card');
  } catch (e) {
    errors.push(String(e.message).slice(0, 400));
    await shot('fail').catch(() => undefined);
  }
  await browser.close();
  if (errors.length) {
    console.log(`\n${errors.length} problem(s):\n- ${errors.join('\n- ')}`);
    process.exit(1);
  }
  console.log('\nall right');
})();
