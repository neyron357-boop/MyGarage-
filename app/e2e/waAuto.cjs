const { chromium } = require('playwright');
const { openJobTab } = require('./jobtab.cjs');
const fs = require('fs');
const path = require('path');
/*
 * What the garage's WhatsApp says by itself (v0.79), with the garage's server played in the page (services/whatsapp
 * `setWaTransport`): nothing reaches WhatsApp, every name, number and message is made up. The settings («Автоматизация»):
 * the work group, the boss, the wash picked among the chats; a job agreed — the work group and the boss told; a line
 * «CAR WASH» — the wash told; a company's group set on its card and its report sent from the job; suppliers picked and
 * asked, one answers — its prices on the job's lines. Screenshots go to test-results/wa-auto.
 *
 * Usage: start the dev server afresh (npm run dev -- --port 5173), then: node e2e/waAuto.cjs [outDir]
 */
const OUT = process.argv[2] || path.join(__dirname, '..', 'test-results', 'wa-auto');
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
fs.mkdirSync(OUT, { recursive: true });

async function launchBrowser() {
  const forced = process.env.E2E_BROWSER;
  for (const channel of forced ? [forced] : ['chromium', 'chrome', 'msedge']) {
    try {
      return await chromium.launch({ ...(channel === 'chromium' ? {} : { channel }), args: ['--enable-unsafe-swiftshader'] });
    } catch {
      // the next one
    }
  }
  throw new Error('no browser');
}

/** The server's part, in the page: WhatsApp linked, a few chats, the outbox kept in `window.__out`. */
async function playServer(page) {
  await page.evaluate(async () => {
    const { setWaTransport } = await import('/src/services/whatsapp.ts');
    const { SyncError } = await import('/src/services/sync/api.ts');
    const { db } = await import('/src/db/db.ts');
    const { waDigits } = await import('/src/domain/whatsapp.ts');
    const sups = (await db.suppliers.toArray()).filter((s) => waDigits(s.phone)).sort((a, b) => a.name.localeCompare(b.name));
    const chat = (id, name, phone, over = {}) => ({ id, name, group: false, phone, unread: 0, t: Date.now() - 3600_000, archived: false, pinned: false, muted: false, self: false, last: null, ...over });
    const chats = [
      chat('120363000000000001@g.us', 'Garage team', '', { group: true }),
      chat('120363000000000002@g.us', 'Car wash', '', { group: true }),
      chat('120363000000000003@g.us', 'ABC Transport — cars', '', { group: true }),
      chat('55500000000001@lid', 'Boss', '971500000009'),
      ...sups.slice(0, 3).map((s, i) => chat(`5550000000010${i}@lid`, s.name, waDigits(s.phone))),
    ];
    const world = { out: [], chats, messages: {}, sups: sups.slice(0, 3).map((s) => ({ id: s.id, name: s.name, phone: waDigits(s.phone) })) };
    window.__wa = world;
    setWaTransport(async (p, init) => {
      await new Promise((r) => setTimeout(r, 60));
      if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '2.3000', error: '', chats: chats.length, unread: 0, later: true, turns: true };
      if (p === 'chats') return { chats: world.chats, total: world.chats.length, unread: 0 };
      if (p === 'messages') return { messages: world.messages[init.query.chat] ?? [], more: false };
      if (p === 'number') {
        const known = world.chats.find((c) => !c.group && c.phone === init.query.phone);
        return { ok: true, chat: known?.id ?? `${init.query.phone}@c.us` };
      }
      // v1.10: an item with a time waits (a queue's step), one without goes at once; changed and dropped by the app
      const face = (x) => ({ key: x.key, state: x.state, at: x.at, after: x.after, title: x.title });
      if (p === 'outbox' && init.method === 'POST') {
        const items = init.body.items;
        for (const x of items) if (!world.out.some((o) => o.key === x.key)) world.out.push({ ...x, state: x.after ? 'queued' : 'sent', at: Date.now() });
        return { ok: true, items: items.map((x) => face(world.out.find((o) => o.key === x.key))) };
      }
      if (p === 'outbox') {
        const keys = (init.query?.keys ?? '').split(',').filter(Boolean);
        const list = keys.length ? keys.map((k) => world.out.find((o) => o.key === k) ?? { key: k, state: 'none' }) : world.out;
        return { ok: true, items: list.map(face), queued: 0, failed: 0, sent: world.out.length };
      }
      if (p === 'outbox-update') {
        const x = world.out.find((o) => o.key === init.body.key);
        const { patch } = init.body;
        if (patch.hold) x.state = 'held';
        else Object.assign(x, patch.parts ? { parts: patch.parts } : {}, { after: patch.after || undefined, gate: patch.gate, state: patch.after ? 'queued' : 'sent', at: patch.after ? x.at : Date.now() });
        return { ok: true, item: face(x) };
      }
      if (p === 'outbox-drop') {
        const x = world.out.find((o) => o.key === init.body.key);
        x.state = 'dropped';
        return { ok: true, item: face(x) };
      }
      throw new SyncError(404, 'not found');
    });
    (await import('/src/services/waAuto.ts')).setWaAutoDelays({ agree: 300, checkin: 300, cover: 300, ready: 300, wash: 300 });
  });
}

(async () => {
  const browser = await launchBrowser();
  const errors = [];
  let current = null;
  const watch = (page) => {
    current = page;
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push('console: ' + m.text().slice(0, 300)));
  };
  const check = (ok, what) => {
    if (!ok) throw new Error(`wa-auto e2e: ${what}`);
    console.log('ok', what);
  };
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU' });
    await ctx.addInitScript(() => localStorage.getItem('mygarage.feedback') ?? localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    watch(page);
    const settle = (ms = 700) => page.waitForTimeout(ms);
    const top = () => page.locator('.screen[data-role="top"]');
    const shot = async (name) => {
      await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.timeline === document.timeline).map((a) => a.finished.catch(() => undefined)))).catch(() => undefined);
      await page.screenshot({ path: `${OUT}/${name}.png` });
      console.log('shot', name);
    };
    const go = async (hash, ms) => {
      await page.goto(BASE + hash);
      await settle(ms);
    };
    const out = (prefix) => page.evaluate((p) => window.__wa.out.filter((x) => x.key.startsWith(p)), prefix);
    // v0.85: nothing goes by itself — «Проверить и отправить» opens, the person taps «Отправить» (all of them at once).
    const confirm = async () => {
      const sheet = page.locator('[data-wa-confirm]');
      if (!(await sheet.isVisible().catch(() => false))) return;
      const all = sheet.getByRole('button', { name: /^Отправить все/ });
      // (a sheet on its way out is still seen for a moment: `waitOut` looks again)
      const go = (await all.isVisible().catch(() => false)) ? all : sheet.locator('.wa-ask').first().getByRole('button', { name: /^Отправить$/ });
      await go.click({ timeout: 2500 }).catch(() => undefined);
      await settle(400);
    };
    const waitOut = async (prefix, n = 1) => {
      for (let i = 0; i < 60; i++) {
        await confirm();
        if ((await out(prefix)).length >= n) return out(prefix);
        await page.waitForTimeout(150);
      }
      throw new Error(`wa-auto e2e: nothing handed over under «${prefix}»`);
    };

    await go('#/');
    await page.evaluate(async () => (await import('/src/services/demo.ts')).loadDemoData());
    await playServer(page);
    await page.addStyleTag({ content: '.mantine-Notifications-root { animation: none !important; }' });

    // 1. The settings: the work group, the boss, the wash — picked among the chats.
    await go('#/whatsapp/setup');
    await top().locator('[data-wa-auto-link]').click();
    await top().locator('[data-wa-target="work"]').waitFor();
    const pickIn = async (mark, chatId) => {
      await top().locator(`[data-wa-target="${mark}"]`).click();
      await page.locator(`[data-chat-pick="${chatId}"]`).click();
      await page.locator(`[data-chat-pick="${chatId}"]`).waitFor({ state: 'detached' });
      await settle(400);
    };
    await pickIn('work', '120363000000000001@g.us');
    await pickIn('wash', '120363000000000002@g.us');
    await top().locator('[data-wa-target="boss"]').click();
    await page.getByRole('tab', { name: 'Люди' }).waitFor();
    await page.locator('[data-chat-pick="55500000000001@lid"]').click();
    await settle(500);
    check((await top().locator('[data-wa-target="work"]').innerText()) === 'Garage team', 'the work group is picked');
    check((await top().locator('[data-wa-target="boss"]').innerText()) === 'Boss', 'the boss is picked');
    // v1.122: the PDF — in «Что в сообщении» of the owner; the suppliers — a page of their own.
    await top().locator('[data-wa-content="boss"]').click();
    await page.locator('[data-wa-content-sheet="boss"]').waitFor();
    await page.evaluate(() => document.querySelector('[data-wa-content-sheet="boss"] [data-wa-auto="boss-pdf"]').click());
    await settle(300);
    await page.keyboard.press('Escape');
    await settle(500);
    await shot('phone-01-auto');
    await top().locator('[data-tab="suppliers"]').click();
    await settle(300);
    await shot('phone-02-auto-suppliers');

    // 2. A job agreed: the work group (photo, lines, no prices) and the boss (the estimate) told by themselves.
    const job = await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const { approveAll } = await import('/src/services/flow.ts');
      const c = (await db.customers.toArray()).filter((x) => x.type === 'company').sort((a, b) => a.name.localeCompare(b.name))[0] ?? (await db.customers.toArray())[0];
      const o = await checkIn({ customerId: c.id, plate: { emirate: 'DXB', code: 'W', number: '79079' }, make: 'Toyota', model: 'Hiace', name: c.name, phone: c.phone, docLanguage: 'en', complaint: 'Brakes noise', arrivedNow: true });
      const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Brake pads front', unitPriceFils: 0 });
      const disc = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Brake disc front', qty: 2, unitPriceFils: 0 });
      await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Brake service', unitPriceFils: 15000 });
      return { id: o.id, customerId: c.id, pads: pads.id, disc: disc.id };
    });
    await page.evaluate(async (id) => (await import('/src/services/flow.ts')).approveAll(id), job.id);
    // v1.18.7: «Проверить и отправить» opens by itself only right after a tap — what came on its own waits in the capsule.
    await page.locator('[data-wa-pending]').first().click({ timeout: 10000 });
    await page.locator('[data-wa-ask^="work:agreed"]').waitFor({ timeout: 10000 });
    check((await out('work:')).length === 0, 'nothing goes before «Отправить»: the work group’s report waits, seen first');
    await settle(500);
    await shot('phone-02b-confirm');
    const work = (await waitOut('work:agreed'))[0];
    check(work.chat === '120363000000000001@g.us' && /BRAKE SERVICE/.test(work.parts[0].text ?? work.parts[0].caption) && !/AED/.test(work.parts[0].text ?? work.parts[0].caption), 'agreed: the work group gets the lines to do, no prices');
    const est = (await waitOut('boss:estimate'))[0];
    check(est.chat === '55500000000001@lid' && /Estimate/.test(est.parts[0].text) && est.parts.length === 1, 'the boss gets the estimate (the PDF switched off)');

    // 3. A line «CAR WASH»: the wash told.
    await page.evaluate(async (id) => (await import('/src/services/estimate.ts')).addItem(id, { kind: 'labor', block: 'A', titleEn: 'Car wash', unitPriceFils: 3000 }), job.id);
    // v1.18.7: what came on its own waits in the capsule — «Проверить и отправить» by a tap.
    await page.locator('[data-wa-pending]').first().click({ timeout: 10000 });
    const wash = (await waitOut('wash:'))[0];
    check(wash.chat === '120363000000000002@g.us' && /CAR WASH/.test(JSON.stringify(wash.parts)), 'a line «CAR WASH»: the wash group told');

    // 4. A company's group on its card; the job's report to it — by one tile.
    await go(`#/customers/${job.customerId}/about`, 900);
    await top().locator('[data-customer-wa-group]').click();
    await page.locator('[data-chat-pick="120363000000000003@g.us"]').click();
    await settle(600);
    check((await top().locator('[data-customer-wa-group]').innerText()).includes('ABC Transport — cars'), "the company's group is on its card");
    await shot('phone-03-customer-group');
    await go(`#/orders/${job.id}`, 1200);
    await top().getByRole('button', { name: /^(Ещё|More)$/ }).first().click();
    await shot('phone-04-job-tiles');
    await page.locator('.mantine-Modal-close').last().click();
    await settle(500);
    // (v1.108: to the customer's group — held «＋», not a tile of «…»)
    await page.locator('.tab-plus').click({ button: 'right' });
    await page.locator('.quick-item[data-quick="toClient"]').click();
    const client = (await waitOut('client:hand'))[0];
    check(client.chat === '120363000000000003@g.us' && !/AED/.test(JSON.stringify(client.parts.map((p) => ({ ...p, data: undefined })))), "the visit's report goes to the company's group, no prices");

    // 4b. v0.85: «＋» on the job's screen is this job's actions, not the app's; v1.108 (the owner's note №116) — held, and four at most:
    // to the customer (here — their group), to the work group, to the owner, the chat.
    await go(`#/orders/${job.id}`, 1200);
    await page.locator('.tab-plus').click({ button: 'right' });
    await page.locator('.quick-item[data-job]').first().waitFor();
    const acts = await page.locator('.quick-item[data-job]').evaluateAll((els) => els.map((e) => e.dataset.quick));
    check(['toWork', 'toClient', 'owner'].every((k) => acts.includes(k)) && acts.length <= 4, `the job's «＋»: only what goes to whom, and the chat (${acts.join(', ')})`);
    await shot('phone-04b-job-plus');
    const before = (await out('work:hand')).length;
    await page.locator('.quick-item[data-quick="toWork"]').click();
    await page.locator('[data-wa-ask^="work:hand"]').waitFor({ timeout: 10000 });
    check((await out('work:hand')).length === before, "«В рабочую группу» from «＋»: seen first, nothing gone yet");
    await waitOut('work:hand', before + 1);

    // 5. Suppliers: picked, asked through the server, one answers — its prices on the lines.
    // v0.82 (#22): «Поставщики» under the job's lines — picked in its sheet, «Отправить» sends at once (no confirmation).
    // v1.11: the car's VIN (made up: a Toyota's maker code, built in Japan) — said beside the VIN and to the suppliers
    await page.evaluate(async (id) => {
      const { db } = await import('/src/db/db.ts');
      const o = await db.orders.get(id);
      await db.vehicles.update(o.vehicleId, { vin: 'JTFSS22P0K0123456', make: 'Toyota' });
    }, job.id);
    await go(`#/orders/${job.id}?tab=car`, 1200);
    await top().locator('[data-vin-made="JP"]').waitFor({ timeout: 10000 });
    await shot('phone-05a-job-built-in');
    await go(`#/orders/${job.id}`, 900);
    await top().locator('[data-line-act="suppliers"]').click();
    const askSheet = page.locator('.mantine-Modal-content.ask-sheet');
    // (v1.157: it opens low — the whole window is behind «Другие»)
    await askSheet.locator('[data-ask-face]').first().waitFor({ timeout: 10000 }).catch(() => undefined);
    check((await askSheet.locator('[data-ask-face]').count()) >= 1, 'it opens low: the best ones by their faces');
    await askSheet.locator('[data-ask-more]').click();
    await askSheet.locator('[data-ask-supplier]').first().waitFor();
    // design/calm (the owner's series 5, «По очереди»): the first request on a job picks the best ones by itself and shows the
    // queue; the scenario takes them off and picks its own two.
    await settle(400);
    const auto = askSheet.locator('[data-ask-supplier][aria-pressed="true"]');
    check((await auto.count()) >= 1 && (await askSheet.locator('[data-ask-queue] li').count()) === (await auto.count()), 'the first request: the best ones picked by themselves, the queue shown');
    await shot('phone-05b-suppliers-queue');
    while (await auto.count()) {
      await auto.first().click();
      await settle(450);
    }
    const sups = await page.evaluate(() => window.__wa.sups);
    for (const s of sups.slice(0, 2)) {
      await askSheet.locator('[data-ask-search] input, .search-field input').first().fill(s.name);
      await askSheet.locator('.supplier-name-text', { hasText: s.name }).first().click();
      // A person's second tap, not a double tap at the same spot (ui/tapGuard.ts drops that one).
      await settle(450);
    }
    await askSheet.locator('.search-field input').first().fill('');
    await settle(300);
    // v1.10: two picked — «По очереди» (numbered) or «Всем сразу»; here all at once
    check(await askSheet.locator('[data-ask-turns-on][aria-checked="true"]').isVisible(), 'two picked: «По очереди» is offered and on');
    await askSheet.locator('[data-ask-turns-off]').click();
    await settle(300);
    await shot('phone-05-suppliers-picked');
    await askSheet.locator('[data-ask-send]').click();
    await askSheet.waitFor({ state: 'detached' });
    const asks = await waitOut('ask:', 2);
    check(asks.length === 2 && asks.every((a) => /1\. BRAKE PADS FRONT/.test(a.parts[0].text) && a.gap === 8), 'each picked supplier gets the request, a pause between');
    check(asks.every((a) => /^Made in Japan$/m.test(a.parts[0].text)), 'v1.11: the request says where the car was built (its VIN sure of it)');
    // (v1.108: the car's things — on its tab)
    await openJobTab(page, 'car');
    check(/Япония/.test(await top().locator('[data-vin-made="JP"]').innerText()), 'v1.11: on the car’s tab — «сборка Япония»');
    await openJobTab(page, 'main');
    // The first supplier answers in its own way: the list copied back with prices.
    const sup = sups[0];
    const at = Date.now() + 2000;
    const chatId = await page.evaluate((phone) => window.__wa.chats.find((c) => c.phone === phone).id, sup.phone);
    await page.evaluate(
      ({ chatId, at }) => {
        window.__wa.messages[chatId] = [{ id: `false_${chatId}_R1`, chat: chatId, t: at, me: false, type: 'chat', text: '1. BRAKE PADS FRONT  org 180/dupl 95\n2. BRAKE DISC FRONT × 2  NA\n+VAT', ack: 0 }];
      },
      { chatId, at },
    );
    await page.evaluate(async ({ chatId, at, phone }) => {
      const { waSaid } = await import('/src/services/whatsapp.ts');
      waSaid({ t: 'msg', msg: { id: `false_${chatId}_R1`, chat: chatId, t: at, me: false, type: 'chat', text: '1. BRAKE PADS FRONT  org 180/dupl 95', ack: 0 }, chat: { id: chatId, name: 'x', group: false, phone, unread: 1, t: at, archived: false, pinned: false, muted: false, self: false, last: null } });
    }, { chatId, at, phone: sup.phone });
    // The answer read into the line (any open device reads it — here, at once on the message).
    for (let i = 0; i < 100; i++) {
      const n = await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.items.get(id))?.offers?.length ?? 0, job.pads);
      if (n >= 2) break;
      await page.waitForTimeout(150);
    }
    const offers = await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.items.get(id)).offers, job.pads);
    check(offers?.length === 2 && offers[0].kind === 'oem' && offers[0].costFils === 18000 && offers[1].costFils === 9500, "the answer's prices are the line's offers (original 180, copy 95)");
    const disc = await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.items.get(id)).offers, job.disc);
    check(disc?.[0]?.na === true, '«NA» is said on its line');
    await settle(500);
    await shot('phone-06-suppliers-answered');
    // v1.09: the sheet again — those asked in their own group above (when, the one that answered), not picked; a tap on one
    // asked about every part says it goes again; nothing sent here.
    {
      await top().locator('[data-line-act="suppliers"]').click();
      const again = page.locator('.mantine-Modal-content.ask-sheet');
      // (v1.157: it opens low, the next best ones picked — the whole window is behind «Другие»; here nobody of them)
      await settle(900);
      if (await again.locator('[data-ask-more]').count()) await again.locator('[data-ask-more]').click();
      for (const on = again.locator('[data-ask-supplier][aria-pressed="true"]'); await on.count(); await settle(450)) await on.first().click();
      await again.locator('[data-ask-asked] [data-ask-supplier]').first().waitFor();
      const asked = await again.locator('[data-ask-asked] [data-ask-supplier]').count();
      check(asked === 2, `both asked suppliers in «Уже спрошены» (${asked})`);
      check((await again.locator('[data-ask-asked] [data-asked-state="answered"]').count()) === 1, 'the one that answered says so');
      check((await again.locator('[data-ask-asked] [aria-pressed="true"]').count()) === 0, 'those asked are not picked by themselves');
      check((await again.locator('[data-ask-part] [data-ask-price]').count()) >= 1, 'a part says the price named for it');
      await again.locator('[data-ask-asked] [data-ask-supplier]').first().click();
      await again.locator('[data-asked-state="again"]').waitFor({ timeout: 5000 });
      check(/ещё раз · 1/.test(await again.locator('[data-ask-send]').innerText()), '«Отправить ещё раз · 1» — the button says it goes again');
      check((await again.getByText('Никого не нашлось').count()) === 0, 'all of them asked — no «nobody found» under them');
      await shot('phone-06b-suppliers-asked');
      const n = (await out('ask:')).length;
      await page.keyboard.press('Escape');
      await again.waitFor({ state: 'detached' });
      check((await out('ask:')).length === n, 'closed without sending — nothing went again');
    }
    // v1.10: in turn — the two asked again, numbered in the order picked; the first now, the second at its time; the job's row
    // says whom it waits for, «Следующему» asks the next one at once.
    {
      await top().locator('[data-line-act="suppliers"]').click();
      const sheet = page.locator('.mantine-Modal-content.ask-sheet');
      // (v1.157: it opens low, the next best ones picked — the whole window is behind «Другие»; here nobody of them)
      await settle(900);
      if (await sheet.locator('[data-ask-more]').count()) await sheet.locator('[data-ask-more]').click();
      for (const on = sheet.locator('[data-ask-supplier][aria-pressed="true"]'); await on.count(); await settle(450)) await on.first().click();
      const rows = sheet.locator('[data-ask-asked] [data-ask-supplier]');
      await rows.first().waitFor();
      await rows.nth(0).click();
      await settle(450);
      await rows.nth(1).click();
      await settle(300);
      await sheet.locator('[data-ask-turns-on]').click();
      await settle(300);
      check((await sheet.locator('[data-ask-place="1"]').count()) === 1 && (await sheet.locator('[data-ask-place="2"]').count()) === 1, 'in turn: the picked ones numbered 1 and 2');
      check(/По очереди · 2/.test(await sheet.locator('[data-ask-send]').innerText()), '«По очереди · 2» on the button');
      await shot('phone-06c-suppliers-in-turn');
      const n = (await out('ask:')).length;
      await sheet.locator('[data-ask-send]').click();
      await sheet.waitFor({ state: 'detached' });
      const all = await waitOut('ask:', n + 2);
      const [first, second] = all.slice(n);
      check(first.state === 'sent' && second.state === 'queued' && second.after > Date.now() + 15 * 60_000 && second.gate?.keys?.[0] === first.key, 'the first asked now, the second waits its time, held while the first speaks');
      await top().locator('[data-ask-turns="run"]').waitFor({ timeout: 10000 });
      check(/1 из 2/.test(await top().locator('[data-ask-turns="run"]').innerText()), 'the job says «По очереди · 1 из 2»');
      await settle(400);
      await shot('phone-06d-job-in-turn');
      await top().locator('[data-ask-turn-next]').click();
      for (let i = 0; i < 50 && (await out('ask:')).find((x) => x.key === second.key)?.state !== 'sent'; i++) await page.waitForTimeout(150);
      check((await out('ask:')).find((x) => x.key === second.key)?.state === 'sent', '«Следующему» — the second asked at once');
      // v1.10.1: a third one waits (held by the server), and the first gives a price after the second was asked — the queue
      // stops for the manager; «Продолжить» — it goes on.
      await page.evaluate(async (jobId) => {
        const { db } = await import('/src/db/db.ts');
        const o = await db.orders.get(jobId);
        const q = o.askTurns.at(-1);
        const [s1, s2] = q.steps;
        const key = s2.key.replace(/[^:]+$/, 'third');
        window.__wa.out.push({ key, phone: '971500000077', parts: [{ text: 'BRAKE PADS FRONT' }], title: 'x', state: 'held', at: Date.now(), after: Date.now() + 20 * 60_000 });
        const third = { ...o.asks.find((a) => a.id === s2.ask), id: 'third-ask', key, at: new Date(Date.now() + 20 * 60_000).toISOString(), replies: [] };
        const asks = o.asks.map((a) => (a.id === s1.ask ? { ...a, replies: [...(a.replies ?? []), { id: 'late-1', at: new Date(Date.now() - 500).toISOString(), text: 'pads 150', lines: 1 }] } : a));
        await db.orders.update(jobId, { asks: [...asks, third], askTurns: o.askTurns.map((x) => (x.id === q.id ? { ...x, steps: [...x.steps, { supplierId: s2.supplierId, ask: 'third-ask', key, phone: '971500000077' }] } : x)) });
      }, job.id);
      await top().locator('[data-ask-turns="paused"]').waitFor({ timeout: 10000 });
      check(/дал цену/.test(await top().locator('[data-ask-turns="paused"]').innerText()), 'a late price: «Пауза · … дал цену»');
      check((await top().locator('[data-ask-turn-next]').count()) === 0 && (await top().locator('[data-ask-turn-go]').count()) === 1, 'paused: «Продолжить», no «Следующему»');
      await settle(400);
      await shot('phone-06e-job-paused');
      await top().locator('[data-ask-turn-go]').click();
      await top().locator('[data-ask-turns="run"]').waitFor({ timeout: 10000 });
      check(/2 из 3/.test(await top().locator('[data-ask-turns="run"]').innerText()), '«Продолжить» — the queue goes on («2 из 3»)');
    }
    // The line's sheet: the offers read, a tap takes one.
    await go(`#/orders/${job.id}`, 1200);
    await top().locator('.list-row', { hasText: 'BRAKE PADS FRONT' }).first().click();
    // (the line was agreed with the customer: its sheet opens its editor by «Изменить»)
    // v0.99 (audit З11): back to a draft only by a second tap that says so.
    const edit = page.locator('[data-line-edit]');
    if (await edit.isVisible().catch(() => false)) {
      await edit.click();
      // (the tap guard drops a second tap within 0.35 s on what changed under the finger)
      await page.waitForTimeout(450);
      await edit.click();
    }
    // v1.93: the offers — a screen of their own, a table; a row read from WhatsApp opens its message.
    await page.locator('[data-line-tool="offers"]').click();
    await page.locator('[data-offers-table]').waitFor({ timeout: 10000 });
    await settle(400);
    await shot('phone-07-line-offers');
    check((await page.locator('[data-offers-table] [data-offer-source]').count()) === 2, 'v1.93: the offers’ table — the two offers read from WhatsApp');
    const heads = await page.locator('.offers-head [role="columnheader"]').allInnerTexts();
    check(['Поставщик', 'Тип детали', 'Цена', 'Дата'].every((w) => heads.some((h) => h.trim() === w)), `v1.93: the columns — Поставщик · Тип детали · Цена · Дата (${heads.filter(Boolean).join(' · ')})`);
    await page.locator('[data-offers-table] [data-offer-source]').first().click();
    await page.waitForFunction(() => /#\/whatsapp\/chat\//.test(location.hash), null, { timeout: 10000 });
    await page.locator('[data-wa-id$="_R1"][data-flash]').first().waitFor({ state: 'attached', timeout: 10000 });
    await shot('phone-07b-offer-source');
    check(true, 'v1.93: a tap on an offer — its supplier’s message, lit, in the chat');
    await go(`#/orders/${job.id}`, 1200);
    // v1.12: the work group's talk read by the AI (played here) into the job's notes — marked «Рабочая группа»
    {
      const n = await page.evaluate(async ({ number }) => {
        const G = window.__wa.chats.find((c) => c.name === 'Garage team').id;
        const t = Date.now() - 10 * 60_000;
        window.__wa.messages[G] = [
          { id: `false_${G}_W1`, chat: G, t, me: false, type: 'chat', text: 'hiace front pads finished, disc also bad', ack: 0, from: { id: '971500000101@c.us', name: 'Ali' } },
          { id: `false_${G}_W2`, chat: G, t: t + 60_000, me: true, type: 'chat', text: 'ok order both', ack: 3 },
        ];
        (await import('/src/services/ai.ts')).setAiTransport(async (path) => {
          if (path !== 'group') throw new Error('no ai');
          return { topics: [{ job: String(number), note: 'Али: передние колодки закончились, диск тоже плохой. Решили заказать оба.', photos: [], messages: ['m1', 'm2'] }] };
        });
        (await import('/src/services/claim.ts')).setClaimTransport(async () => true);
        return (await import('/src/services/workNotes.ts')).readWorkGroup({ now: true });
      }, { number: await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.orders.get(id)).number, job.id) });
      check(n === 1, 'the work group’s talk — one note on the job');
      await go(`#/orders/${job.id}?tab=notes`, 1500);
      await top().locator('[data-note-ai="work"]').first().waitFor({ timeout: 10000 });
      check(/Рабочая группа/.test(await top().locator('[data-note-ai="work"]').first().innerText()), 'the note says it is the AI’s, from the work group');
      await settle(400);
      await shot('phone-08-work-group-note');
    }
    // v1.14: the customer's own chat read by the AI (played here) into the job's notes — marked «Чат с клиентом»; «ok thanks» alone
    // — the AI not asked
    {
      const r = await page.evaluate(async ({ id }) => {
        const { db } = await import('/src/db/db.ts');
        const { waDigits } = await import('/src/domain/whatsapp.ts');
        const o = await db.orders.get(id);
        const c = await db.customers.get(o.customerId);
        const C = `${waDigits(c.phone)}@c.us`;
        const t = Date.now() - 12 * 60_000;
        let asked = 0;
        (await import('/src/services/ai.ts')).setAiTransport(async (path) => {
          if (path !== 'client') throw new Error('no ai');
          asked++;
          return { topics: [{ job: String(o.number), note: 'Клиент: тормоза скрипят сильнее на холодную. Заберёт завтра после 17:00, оплатит картой.', photos: [], messages: ['m1', 'm3'] }] };
        });
        (await import('/src/services/claim.ts')).setClaimTransport(async () => true);
        const { readClientChat } = await import('/src/services/clientNotes.ts');
        window.__wa.messages[C] = [{ id: `false_${C}_K0`, chat: C, t: t - 60_000, me: false, type: 'chat', text: 'ok thanks', ack: 0 }];
        const thanks = await readClientChat(C, { now: true });
        const before = asked;
        window.__wa.messages[C].push(
          { id: `false_${C}_K1`, chat: C, t, me: false, type: 'chat', text: 'brakes squeak more when cold. I collect tomorrow after 5, pay by card', ack: 0 },
          { id: `true_${C}_K2`, chat: C, t: t + 60_000, me: true, type: 'chat', text: 'ok, it will be ready', ack: 3 },
          { id: `false_${C}_K3`, chat: C, t: t + 120_000, me: false, type: 'chat', text: 'thank you', ack: 0 },
        );
        return { thanks, before, n: await readClientChat(C, { now: true }), asked };
      }, { id: job.id });
      check(r.thanks === 0 && r.before === 0, 'the customer’s «ok thanks» alone — the AI not asked');
      check(r.n === 1 && r.asked === 1, 'the customer’s chat — one note on the job');
      await go(`#/orders/${job.id}?tab=notes`, 1500);
      await top().locator('[data-note-ai="client"]').first().waitFor({ timeout: 10000 });
      check(/Чат с клиентом/.test(await top().locator('[data-note-ai="client"]').first().innerText()), 'the note says it is the AI’s, from the customer’s chat');
      await settle(400);
      await shot('phone-09-customer-chat-note');
    }
    await ctx.close();

    // 6. A PC: the settings, the suppliers with their answers.
    const desk = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
    await desk.addInitScript(() => localStorage.getItem('mygarage.feedback') ?? localStorage.setItem('mygarage.feedback', '0'));
    const p = await desk.newPage();
    watch(p);
    await p.goto(BASE + '#/');
    await p.waitForTimeout(700);
    await p.evaluate(async () => (await import('/src/services/demo.ts')).loadDemoData());
    await playServer(p);
    await p.goto(BASE + '#/settings');
    await p.goto(BASE + '#/whatsapp/auto');
    await p.locator('[data-wa-target="work"]').waitFor();
    await p.waitForTimeout(600);
    await p.screenshot({ path: `${OUT}/pc-01-auto.png` });
    check(await p.evaluate(() => document.querySelector('.wa-auto').getBoundingClientRect().width <= 770), 'PC: the settings are a readable column');
    // v1.14: the customers' chats into the notes — on by default (v1.122: on the page «Чтение»)
    await p.locator('[data-tab="read"]').click();
    await p.locator('[data-wa-auto="chats-notes"]').waitFor({ state: 'attached' });
    check(await p.locator('[data-wa-auto="chats-notes"]').isChecked(), 'the customers’ chats — into the notes, on by default');
    await desk.close();
  } catch (e) {
    await current?.screenshot({ path: `${OUT}/failed.png` }).catch(() => undefined);
    throw e;
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.error(errors.join('\n'));
    throw new Error(`wa-auto e2e: ${errors.length} error(s) in the page`);
  }
  console.log('WA AUTO E2E OK');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
