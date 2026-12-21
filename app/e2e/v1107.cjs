const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.107 — the owner's list of 22/12: 1. the AI button on the car's photo opened the phone's camera; 4. «@» in the chats; 5. a quote or
 * an invoice — only the file, only the words, the words as the PDF's caption; 6. the AI makes the expenses' categories; 7. an issued
 * invoice changed without a credit note; 8. a new photo of the car changed the one on its jobs before. (2 and 3 — unit tests.) Every
 * name, number and message made up; the garage's AI and WhatsApp played in the page.
 * Shots — test-results/v1107/. `DARK=1` — the dark theme, `LANG_UI=en` — English.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5181/ node e2e/v1107.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const EN = process.env.LANG_UI === 'en';
const DARK = !!process.env.DARK;
const OUT = path.join(__dirname, '..', 'test-results', `v1107${EN ? '-en' : ''}${DARK ? '-dark' : ''}`);
fs.mkdirSync(OUT, { recursive: true });
const T = (ru, en) => (EN ? en : ru);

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

/** The garage's WhatsApp and AI, played in the page: a group where people are named with «@», what was sent kept in `__sent`. */
async function play(page) {
  await page.evaluate(async () => {
    const wa = await import('/src/services/whatsapp.ts');
    const { SyncError } = await import('/src/services/sync/api.ts');
    const now = Date.now();
    const G = '120363000000000107@g.us';
    const A = '971501070107@c.us';
    const msg = (chat, n, over) => ({ id: `${over.me ? 'true' : 'false'}_${chat}_V${n}`, chat, t: now - (30 - n) * 60_000, me: false, type: 'chat', text: '', ack: 0, ...over });
    const omar = { id: '971504445566@c.us', name: 'Omar Test', phone: '971504445566' };
    const rashid = { id: '971501112233@c.us', name: 'Rashid Test', phone: '971501112233' };
    const messages = {
      [G]: [
        msg(G, 1, { text: '@Omar Test please check the Hiace, then @Rashid Test takes it for a drive', from: rashid, ments: [omar, rashid] }),
        msg(G, 2, { text: '@Garage the customer is waiting', from: omar, ments: [{ id: '971500000001@c.us', name: 'Garage', phone: '971500000001', me: true }] }),
      ],
      [A]: [msg(A, 1, { text: 'Hello, how much?' })],
    };
    const chat = (id, name, group, phone, over) => ({ id, name, group, phone, unread: 0, t: messages[id].at(-1).t, archived: false, pinned: false, muted: false, self: false, last: { ...messages[id].at(-1), from: messages[id].at(-1).from?.name }, ...over });
    const chats = [chat(G, 'Workshop test', true, '', { unread: 1, at: true }), chat(A, 'Test Customer', false, '971501070107', {})];
    window.__sent = [];
    window.__G = G;
    const status = () => ({ ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 0, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '2.3000', error: '', chats: 2, unread: 1, later: true });
    wa.setWaTransport(
      async (p, init) => {
        await new Promise((r) => setTimeout(r, 60));
        if (p === 'status') return status();
        if (p === 'chats') return { chats };
        if (p === 'messages') return { messages: messages[init.query.chat] ?? [], more: false };
        if (p === 'participants') return { people: [rashid, omar] };
        if (p === 'seen' || p === 'presence') return { ok: true, online: false, typing: null };
        if (p === 'number') return { ok: true, chat: `${init.query.phone}@c.us` };
        if (p === 'outbox') return init.method === 'POST' ? { items: init.body.items.map((x) => ({ key: x.key, state: 'waiting' })) } : { items: [] };
        if (p === 'send' || p === 'file') {
          const to = p === 'send' ? init.body.chat : init.query.chat;
          window.__sent.push({ path: p, chat: to, text: p === 'send' ? init.body.text : (init.query.caption ?? ''), mentions: init.body?.mentions, type: init.file?.type, name: init.query?.name });
          const m = msg(to, 100 + window.__sent.length, { me: true, t: Date.now(), text: window.__sent.at(-1).text, ack: 1 });
          (messages[to] ??= []).push(m);
          return { ok: true, msg: m };
        }
        throw new SyncError(404, 'not found');
      },
      () => '',
    );
    const ai = await import('/src/services/ai.ts');
    window.__ai = [];
    ai.setAiTransport(async (p, body) => {
      window.__ai.push(p);
      await new Promise((r) => setTimeout(r, 900));
      if (p === 'plate') return { reads: [{ emirate: 'DXB', code: 'J', number: '35729', unsure: [], confidence: 0.96, model: 'gemini-3.6-flash' }] };
      if (p === 'expense-cats') return { lines: body.expenses.map((e, k) => (/visa/i.test(e.what) ? { i: k + 1, cat: 0, newEn: 'Visas and permits', newRu: 'Визы и разрешения', sure: 0.92 } : { i: k + 1, cat: 0, newEn: '', newRu: '', sure: 0 })) };
      throw new Error('e2e: no AI here');
    });
    (await import('/src/services/claim.ts')).setClaimTransport(async () => true, () => undefined);
  });
}

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  const open = async (opts, init = {}) => {
    const ctx = await browser.newContext({ locale: EN ? 'en-US' : 'ru-RU', colorScheme: DARK ? 'dark' : 'light', ...opts });
    await ctx.addInitScript(({ init, EN, DARK }) => {
      localStorage.setItem('mygarage.feedback', '0');
      localStorage.setItem('mygarage.zamVoice', '0');
      localStorage.setItem('mygarage.lang', EN ? 'en' : 'ru');
      if (DARK) localStorage.setItem('mygarage.scheme', 'dark');
      for (const [k, v] of Object.entries(init)) localStorage.setItem(k, v);
    }, { init, EN, DARK });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text()) && errors.push(m.text().slice(0, 200)));
    return { ctx, page };
  };
  try {
    // ---------- a phone, the haptic labels laid over the buttons as on an iPhone
    const { ctx, page } = await open({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, { 'mygarage.hapticLabels': '1' });
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
    const sheet = () => page.locator('.mantine-Modal-content').last();
    const settle = (ms = 500) => page.waitForTimeout(ms);
    const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });
    await page.goto(BASE + '#/');
    await settle(1800);
    await play(page);

    // 1. «Проверить ИИ» on the car's photo — the AI, never the camera; the photo itself still opens it.
    let choosers = 0;
    page.on('filechooser', () => choosers++);
    const photo = await page.evaluate(async () => {
      const c = document.createElement('canvas');
      c.width = 1200;
      c.height = 900;
      const g = c.getContext('2d');
      g.fillStyle = '#556';
      g.fillRect(0, 0, 1200, 900);
      g.fillStyle = '#fff';
      g.fillRect(420, 560, 360, 90);
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
      const { holdCarShot } = await import('/src/features/orders/carShot.ts');
      return holdCarShot(new File([blob], 'car.jpg', { type: 'image/jpeg' }), { emirate: 'DXB', code: 'D', number: '35729', sure: true, codeSure: true });
    });
    await page.goto(BASE + `#/orders/new?photo=${photo}`);
    await top('[data-plate-ai="idle"]').waitFor({ timeout: 20000 });
    await settle(900);
    const at = await top('[data-plate-ai]').boundingBox();
    const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('button')?.className ?? '', { x: at.x + at.width / 2, y: at.y + at.height / 2 });
    check(/car-shot-ai/.test(hit), `1: the finger on «${T('Проверить ИИ', 'Check with AI')}» is on it, not on the photo (${hit.slice(0, 40)})`);
    await page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2);
    await page.waitForFunction(() => window.__ai.includes('plate'), null, { timeout: 5000 }).catch(() => undefined);
    await settle(1500);
    check(choosers === 0 && (await page.evaluate(() => window.__ai.filter((p) => p === 'plate').length)) === 1, `1: the AI asked, no camera (${choosers})`);
    await shot('1-photo-ai');
    const img = await top('.car-shot-img').boundingBox();
    await page.touchscreen.tap(img.x + img.width / 2, img.y + img.height * 0.35);
    await settle(700);
    check(choosers === 1, `1: a tap on the photo itself — the camera, as ever (${choosers})`);

    // 8. The car comes again, photographed before its job is made: the job before keeps its own photo.
    const visits = await page.evaluate(async () => {
      const { checkIn, loadOrderBundle } = await import('/src/services/orders.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const { approveAll, leaveOnDebt } = await import('/src/services/flow.ts');
      const { quickInvoice, addPayment } = await import('/src/services/money.ts');
      const { setCover } = await import('/src/services/cover.ts');
      const paint = async (color) => {
        const c = document.createElement('canvas');
        c.width = 800;
        c.height = 600;
        const g = c.getContext('2d');
        g.fillStyle = color;
        g.fillRect(0, 0, 800, 600);
        return new File([await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9))], 'car.jpg', { type: 'image/jpeg' });
      };
      void approveAll; void leaveOnDebt; void loadOrderBundle;
      const plate = { emirate: 'DXB', code: 'V', number: '11070' };
      const day = new Date(Date.now() - 20 * 86_400_000).toISOString().slice(0, 10);
      const a = await checkIn({ plate, make: 'Toyota', model: 'Hiace', name: 'Photo Test', phone: '050 107 0107', docLanguage: 'en', complaint: '', arrivedNow: true, day });
      await setCover(a.vehicleId, await paint('#c22'), a.id);
      await addItem(a.id, { kind: 'labor', block: 'A', titleEn: 'Oil change', unitPriceFils: 20000 });
      const inv = await quickInvoice(a.id);
      await addPayment(a.id, { kind: 'payment', method: 'cash', amountFils: inv.totalFils });
      const { changeStage } = await import('/src/services/orders.ts');
      await changeStage(a.id, 'closed');
      // the new photo — taken before the new job is made; «Принять» puts it to that job (NewOrderPage)
      const again = await paint('#27c');
      const b = await checkIn({ vehicleId: a.vehicleId, customerId: a.customerId, plate, make: 'Toyota', model: 'Hiace', name: 'Photo Test', phone: '050 107 0107', docLanguage: 'en', complaint: 'Noise from the front', arrivedNow: true });
      await setCover(b.vehicleId, again, b.id);
      return { a: a.id, b: b.id };
    });
    const colour = async (id) => {
      await page.goto(BASE + `#/orders/${id}`);
      await top('.job-cover img, [data-car-cover] img, .car-cover img').first().waitFor({ timeout: 15000 });
      await settle(1200);
      return page.evaluate(() => {
        const i = [...document.querySelectorAll('.screen[data-role="top"] img')].find((x) => x.naturalWidth > 100 && x.clientWidth > 60);
        const c = document.createElement('canvas');
        c.width = c.height = 1;
        const g = c.getContext('2d');
        g.drawImage(i, 0, 0, 1, 1);
        const [r, , bl] = g.getImageData(0, 0, 1, 1).data;
        return r > bl ? 'red' : 'blue';
      });
    };
    const was = await colour(visits.a);
    await shot('8-job-before');
    const is = await colour(visits.b);
    await shot('8-job-now');
    check(was === 'red' && is === 'blue', `8: the job before keeps its photo, the new one has the new (${was}, ${is})`);

    // 7. An issued invoice changed: the same number and day, no credit note.
    const job = await page.evaluate(async () => {
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const { quickInvoice } = await import('/src/services/money.ts');
      const day = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'V', number: '11077' }, make: 'Nissan', model: 'Patrol', name: 'Invoice Test', phone: '050 107 0177', docLanguage: 'en', complaint: 'Brakes', arrivedNow: true, day });
      await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Front brake pads', unitPriceFils: 40000 });
      await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Brake fluid change', unitPriceFils: 15000 });
      const inv = await quickInvoice(o.id, { day });
      return { id: o.id, inv: inv.id, number: inv.number, issuedAt: inv.issuedAt, total: inv.totalFils };
    });
    await page.goto(BASE + `#/orders/${job.id}`);
    await top('[data-invoice-day]').waitFor({ timeout: 15000 });
    await settle(900);
    await top('.add-row').getByRole('button', { name: T('Изменить', 'Change'), exact: true }).tap();
    await sheet().getByRole('button', { name: T('Кредит-нота и новый инвойс', 'Credit note and a new invoice') }).waitFor();
    await settle(600);
    await shot('7-1-change');
    await sheet().getByRole('button', { name: T('Изменить', 'Change'), exact: true }).tap();
    await top('[data-invoice-open]').waitFor();
    await settle(700);
    await shot('7-2-open');
    const toast = page.locator('.undo-toast').first();
    check((await toast.count()) === 1, '7: opened — «Отменить» beside it');
    await toast.getByRole('button', { name: T('Отменить', 'Undo') }).tap();
    await top('[data-invoice-day]').waitFor();
    check((await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.invoices.get(id)).amending, job.inv)) === undefined, '7: taken back — the invoice as it was');
    await settle(900);
    await top('.add-row').getByRole('button', { name: T('Изменить', 'Change'), exact: true }).tap();
    await sheet().getByRole('button', { name: T('Изменить', 'Change'), exact: true }).tap();
    await top('[data-invoice-open]').waitFor();
    await page.evaluate(async (id) => {
      const { addItem } = await import('/src/services/estimate.ts');
      await addItem(id, { kind: 'part', block: 'A', titleEn: 'Wiper blades', unitPriceFils: 6000 });
    }, job.id);
    await top('.list-row', { hasText: 'WIPER' });
    await settle(900);
    await shot('7-3-line-added');
    await top('[data-done-now], [data-done]').first().tap();
    await sheet().locator('[data-invoice-lines]').waitFor();
    await settle(700);
    await shot('7-4-save');
    check(/578\.00|577\.50/.test(await sheet().locator('[data-invoice-was]').innerText()), `7: what it said before beside the new sum («${await sheet().locator('[data-invoice-was]').innerText()}»)`);
    await sheet().getByRole('button', { name: T('Сохранить инвойс', 'Save invoice') }).tap();
    await top('[data-invoice-day]').waitFor({ timeout: 10000 });
    await settle(900);
    const after = await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.invoices.where('orderId').equals(id).toArray()).map((i) => ({ id: i.id, type: i.type, number: i.number, issuedAt: i.issuedAt, total: i.totalFils, edits: i.edits?.length, amending: !!i.amending })), job.id);
    check(after.length === 1 && after[0].id === job.inv && after[0].number === job.number && after[0].issuedAt === job.issuedAt && after[0].total === job.total + 6300 && after[0].edits === 1 && !after[0].amending, `7: the same invoice, number and day, the new sum (${JSON.stringify(after)})`);
    await shot('7-5-saved');
    await page.goto(BASE + `#/orders/${job.id}?tab=notes`);
    await page.getByText(T(/Инвойс INV-.* изменён/, /Invoice INV-.* changed/)).first().waitFor({ timeout: 8000 });
    await settle(700);
    await shot('7-6-history');
    const text = await page.evaluate(async (id) => {
      const { invoicePdf } = await import('/src/services/documents.ts');
      const { pdfTextPages } = await import('/src/services/pdfText.ts');
      return (await pdfTextPages((await invoicePdf(id)).blob)).items.map((x) => x.str).join(' ');
    }, job.inv);
    check(/WIPER BLADES/.test(text) && text.includes(job.number), '7: its PDF drawn anew — the line on it, the same number');

    // 5. The invoice to the customer: the file with its words, only the file, only the words.
    await page.goto(BASE + `#/orders/${job.id}`);
    await top('[data-invoice-day]').waitFor({ timeout: 15000 });
    await settle(700);
    const send = async (way) => {
      const n = await page.evaluate(() => window.__sent.length);
      await page.evaluate(async (id) => {
        const { db } = await import('/src/db/db.ts');
        await db.messages.where('orderId').equals(id).delete();
      }, job.id);
      await top('[data-ready-state="untold"]').waitFor({ timeout: 8000 });
      await top('.list-row', { has: page.locator('[data-ready-state]') }).getByRole('button', { name: T(/Отправить/, /Send/) }).first().tap();
      await sheet().locator('[data-doc-way]').waitFor();
      await settle(700);
      if (way !== 'both') await sheet().locator(`[data-doc-way-pick="${way}"]`).tap();
      await settle(500);
      await shot(`5-${way}`);
      check((await sheet().locator('textarea').count()) === (way === 'file' ? 0 : 1), `5: ${way} — ${way === 'file' ? 'no words' : 'the words'} in the sheet`);
      await sheet().locator('[data-send-direct]').tap();
      await page.waitForFunction((n) => window.__sent.length > n, n, { timeout: 15000 });
      await page.locator('[data-send-direct]').waitFor({ state: 'hidden', timeout: 8000 });
      await settle(1200);
      return page.evaluate((n) => window.__sent.slice(n), n);
    };
    const both = await send('both');
    check(both.length === 1 && both[0].path === 'file' && both[0].type === 'application/pdf' && /Nissan Patrol/.test(both[0].text), `5: one message — the PDF, its words the caption (${JSON.stringify(both.map((x) => [x.path, x.text.slice(0, 30)]))})`);
    const only = await send('file');
    check(only.length === 1 && only[0].path === 'file' && !only[0].text, '5: only the file — no words');
    const words = await send('text');
    check(words.length === 1 && words[0].path === 'send' && /Nissan Patrol/.test(words[0].text), '5: only the words — no file');

    // 6. An expense with no category picked: as before by its words, else the AI — making one.
    await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const { addExpense } = await import('/src/services/money.ts');
      const c = await db.expenseCategories.where('code').equals('fuel').first() ?? (await db.expenseCategories.toArray()).find((x) => x.active && !['other', 'parts', 'salaries', 'debts', 'incidents'].includes(x.code));
      window.__cat = c.id;
      for (const note of ['Recovery truck', 'recovery Sharjah']) await addExpense({ date: new Date().toISOString().slice(0, 10), categoryId: c.id, amountFils: 15000, vatFils: 0, method: 'cash', note });
    });
    await page.goto(BASE + '#/money?tab=book');
    const out = top('.mantine-Button-root').filter({ hasText: T(/^Расход$/, /^(Expense|Money out)$/) });
    await out.first().waitFor({ timeout: 20000 });
    await out.first().tap();
    await sheet().locator('[data-entry-save]').waitFor();
    await settle(700);
    check((await sheet().locator('[data-cat-ai="on"]').count()) === 1, '6: nobody picked — «ИИ сам»');
    await shot('6-1-ai-chip');
    const noteField = sheet().getByLabel(T(/Заметка|Комментарий|На что/, /Note|Comment|What for/)).first();
    await sheet().getByRole('textbox', { name: T('Сумма', 'Amount') }).fill('350');
    await noteField.fill('recovery');
    await settle(500);
    check((await sheet().locator('[data-cat-guess]').count()) === 1 && (await sheet().locator('[data-cat-ai="on"]').count()) === 0, '6: words the garage had — their category, «как раньше»');
    await shot('6-2-as-before');
    await noteField.fill('Visa renewal for a mechanic');
    await settle(500);
    check((await sheet().locator('[data-cat-ai="on"]').count()) === 1, '6: new words — the AI again');
    await sheet().locator('[data-entry-save]').tap();
    const made = page.locator('.mantine-Notification-root').filter({ hasText: T('Визы и разрешения', 'Visas and permits') });
    await made.first().waitFor({ timeout: 20000 });
    await settle(600);
    await shot('6-3-made');
    const cat = await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const e = (await db.expenses.toArray()).find((x) => /visa/i.test(x.note ?? ''));
      return { cat: (await db.expenseCategories.get(e.categoryId))?.nameRu, by: e.catAi };
    });
    check(cat.cat === 'Визы и разрешения' && !!cat.by?.at, `6: the expense in the category made for it (${JSON.stringify(cat)})`);
    await page.goto(BASE + '#/money?tab=book');
    await settle(900);
    await top('.list-row', { hasText: T('Визы и разрешения', 'Visas and permits') }).first().tap();
    await settle(900);
    await shot('6-4-entry');

    // 4. «@» in a group: names, not numbers; ours marked; picked in the field and sent by the number.
    await page.goto(BASE + '#/whatsapp');
    await top('.wa-list, .wa-row, [data-wa-chat]').first().waitFor({ timeout: 15000 });
    await top('.scroll-tabs button, [role="tab"]').filter({ hasText: T('Личные', 'Personal') }).first().tap();
    await settle(900);
    check((await top('[data-wa-at-me]').count()) === 1, '4: the chat where we were named — «@» in the list');
    await shot('4-1-list');
    await page.goto(BASE + `#/whatsapp/chat/${encodeURIComponent(await page.evaluate(() => window.__G))}`);
    await top('[data-wa-at]').first().waitFor({ timeout: 15000 });
    await settle(700);
    const named = await top('[data-wa-at]').allInnerTexts();
    check(JSON.stringify(named) === JSON.stringify(['@Omar Test', '@Rashid Test', '@Garage']), `4: the people named, by name (${named.join(', ')})`);
    check((await top('[data-wa-at][data-me]').count()) === 1, '4: ours marked');
    const field = top('[data-wa-field]');
    await field.tap();
    await page.keyboard.type('@Om', { delay: 40 });
    await settle(700);
    await shot('4-2-pick');
    await page.getByText('Omar Test', { exact: true }).last().tap();
    await settle(400);
    await page.keyboard.type('come here', { delay: 20 });
    const typed = await field.inputValue();
    check(/^@Omar Test come here$/.test(typed), `4: the name in the field, not the number («${typed}»)`);
    const n4 = await page.evaluate(() => window.__sent.length);
    await top('[data-wa-send]').tap();
    await page.waitForFunction((n) => window.__sent.length > n, n4, { timeout: 8000 });
    const s4 = await page.evaluate(() => window.__sent.at(-1));
    check(/^@971504445566 come here$/.test(s4.text) && (s4.mentions ?? []).includes('971504445566@c.us'), `4: sent so WhatsApp tells him (${JSON.stringify(s4)})`);
    await settle(700);
    await shot('4-3-sent');
    check(/^@Omar Test$/.test((await top('[data-wa-at]').allInnerTexts()).at(-1)), '4: our own message — his name too');
    await ctx.close();

    // ---------- a PC
    const pc = await open({ viewport: { width: 1440, height: 900 } });
    const p = pc.page;
    await p.goto(BASE + '#/');
    await p.waitForTimeout(2000);
    await play(p);
    const pj = await p.evaluate(async () => {
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const { quickInvoice } = await import('/src/services/money.ts');
      const { updateCustomer } = await import('/src/services/customers.ts');
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'V', number: '11078' }, make: 'Nissan', model: 'Urvan', name: 'Company Test', phone: '050 107 0178', docLanguage: 'en', complaint: 'Brakes', arrivedNow: true });
      await updateCustomer(o.customerId, { type: 'company', companyName: 'Sample Transport LLC', trn: '100000000000003' });
      await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Front brake pads', unitPriceFils: 40000 });
      await quickInvoice(o.id);
      return o.id;
    });
    await p.goto(BASE + `#/orders/${pj}`);
    await p.locator('[data-invoice-day]').waitFor({ timeout: 15000 });
    await p.waitForTimeout(900);
    await p.getByRole('button', { name: T('Изменить', 'Change'), exact: true }).first().click();
    await p.locator('[data-amend-trn]').waitFor();
    await p.waitForTimeout(500);
    await p.screenshot({ path: `${OUT}/pc-1-change-trn.png` });
    await p.locator('.mantine-Modal-content').last().getByRole('button', { name: T('Изменить', 'Change'), exact: true }).click();
    await p.locator('[data-invoice-open]').waitFor();
    await p.waitForTimeout(800);
    await p.screenshot({ path: `${OUT}/pc-2-open.png` });
    await p.locator('[data-done], [data-done-now]').first().click();
    await p.locator('.mantine-Modal-content').last().getByRole('button', { name: T('Сохранить инвойс', 'Save invoice') }).click();
    await p.locator('[data-invoice-day]').waitFor({ timeout: 10000 });
    const same = await p.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.invoices.where('orderId').equals(id).toArray()).map((i) => [i.edits?.length ?? 0, !!i.amending]), pj);
    check(JSON.stringify(same) === '[[0,false]]', `PC: saved with nothing changed — the invoice as it was (${JSON.stringify(same)})`);
    await p.goto(BASE + `#/whatsapp/chat/${encodeURIComponent(await p.evaluate(() => window.__G))}`);
    await p.locator('[data-wa-at]').first().waitFor({ timeout: 15000 });
    await p.waitForTimeout(900);
    await p.screenshot({ path: `${OUT}/pc-3-mentions.png` });
    await p.goto(BASE + '#/settings?tab=categories');
    await p.waitForTimeout(900);
    await pc.ctx.close();
  } catch (e) {
    errors.push(String(e && e.stack ? e.stack : e));
    for (const c of browser.contexts()) for (const pg of c.pages()) await pg.screenshot({ path: `${OUT}/zz-failed.png` }).catch(() => undefined);
  }
  await browser.close();
  if (errors.length) {
    console.log('ERRORS:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('v1.107 e2e: all ok');
})();
