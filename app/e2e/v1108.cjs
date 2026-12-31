const fs = require('fs');
const path = require('path');
const { launch, setup } = require('./walook.cjs');

/*
 * v1.108 — the owner's eighteen notes of 22/12 (№108–№125), a phone as fingers hold it: the camera button, «Ещё» on top, no filters, the
 * job's head and «Машина», the small tiles, the history as a feed with its gallery, a draft group, the order to a supplier, WhatsApp's
 * archive and its tabs moved by hand, «Все дела» a row a person, the book's month in a line. Then the PC: the same data, nothing lost.
 * Everything in it is made up (e2e/walook.cjs plays the garage's server). Shots — test-results/v1108/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5181/ node e2e/v1108.cjs
 */
const OUT = path.join(__dirname, '..', 'test-results', 'v1108');
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  const ONLY = process.env.ONLY;
  const part = async (name, f) => {
    if (ONLY && !name.includes(ONLY)) return;
    try {
      await f();
    } catch (e) {
      check(false, `${name}: ${e.message.split('\n')[0]} ${(e.stack.match(/v1108\.cjs:\d+/) ?? [''])[0]}`);
    }
  };

  /* ---------------------------------------------------------------- a phone */
  const phone = async () => {
    const { ctx, page, wait, go, G } = await setup(browser, 'phone', 'light');
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
    const sheet = () => page.locator('.mantine-Modal-content').last();
    const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });
    const closeSheet = async () => {
      await page.keyboard.press('Escape');
      await wait(500);
    };
    // «Отменить» of a deed is looked for here (the look script hides the messages)
    await page.evaluate(() => document.querySelectorAll('style').forEach((s) => /mantine-Notifications-root\{display/.test(s.textContent) && (s.textContent = '.zam-says,[data-zam-says]{display:none!important}')));
    // a finger, as Chrome takes one from the glass
    const cdp = await ctx.newCDPSession(page);
    const finger = {
      down: (x, y) => cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }),
      move: (x, y) => cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] }),
      up: () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }),
    };
    const middle = async (loc) => {
      const b = await loc.boundingBox();
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    };
    const hold = async (loc, ms = 650) => {
      const at = await middle(loc);
      await finger.down(at.x, at.y);
      await wait(ms);
      return at;
    };
    const bar = () => page.locator('.tab-bar button').evaluateAll((els) => els.map((e) => e.innerText.replace(/\d+/g, '').trim()));

    await part('№108–№109, №124', async () => {
      await go('#/', 1500);
      check(JSON.stringify(await bar()) === JSON.stringify(['Доска', 'Деньги', 'WhatsApp']), `№109: the bar — three places (${(await bar()).join(' · ')})`);
      check((await top('[data-board-filters]').count()) === 0 && (await top('[data-more]').count()) === 1, '№124: no «Фильтры» on the board — «Ещё» in its place');
      const chips = await top('[data-board-quick] [data-quick]').evaluateAll((els) => els.map((e) => e.getAttribute('data-quick')));
      check(chips.length >= 4, `№124: the board's lists — all in its chips (${chips.join(', ')})`);
      const plus = page.locator('.tab-plus');
      check((await plus.getAttribute('data-plus')) === 'camera', '№108: the big button — a camera');
      await shot('01-board');
      // (Chrome gives the page a made-up camera: the app's own opens — on a phone without leave for it, the phone's)
      await plus.tap();
      const cam = page.locator('.cam');
      check(await cam.first().waitFor({ timeout: 8000 }).then(() => true, () => false), '№108: a tap — the camera, a job by the photo of the car');
      await wait(600);
      await shot('01-camera');
      await cam.locator('button').first().tap();
      await cam.first().waitFor({ state: 'detached', timeout: 6000 });
      await wait(500);
      await hold(plus);
      const items = await page.locator('.quick-item[data-quick]').evaluateAll((els) => els.map((e) => [e.getBoundingClientRect().top, e.getAttribute('data-quick')]).sort((a, b) => b[0] - a[0]).map((x) => x[1]));
      await shot('02-quick');
      await finger.up();
      await wait(500);
      check(items.join() === 'out,order,in', `№108: held — from the thumb up: an expense by the camera, a job by hand, an income (${items.join(', ')}); no camera for notes`);
      await closeSheet();
      for (const [hash, name] of [['#/money', 'money'], ['#/whatsapp', 'WhatsApp']]) {
        await go(hash, 900);
        check((await top('[data-more]').count()) === 1, `№109: «Ещё» on top of ${name}`);
      }
    });

    await part('№113–№115', async () => {
      await top('[data-more]').tap();
      await page.waitForFunction(() => location.hash === '#/more');
      await wait(900);
      const rows = await top('.list-row .title').evaluateAll((els) => els.map((e) => e.innerText.trim()));
      check(!rows.some((x) => /^(Заметки|Снимки|Деньги|WhatsApp)$/.test(x)), `№113, №114: no «Заметки», no «Снимки» in «Ещё» (${rows.length} rows)`);
      check((await top('[data-more-look]').getAttribute('aria-expanded')) === 'false', '№115: «Оформление» — folded');
      await shot('03-more');
      await top('[data-more-look]').tap();
      await wait(500);
      check((await top('[data-more-look]').getAttribute('aria-expanded')) === 'true' && (await top('.more-look .mantine-SegmentedControl-root, .more-look .ios-row').count()) > 1, '№115: a tap — it opens');
      await shot('04-more-look');
    });

    // a job of the demo with lines: №353
    const job = await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const o = (await db.orders.toArray()).find((x) => x.number === 353);
      return o.id;
    });
    await part('№119, №120, №123', async () => {
      await go(`#/orders/${job}`, 1600);
      const tabs = await top('.job-tabs [role="tab"]').evaluateAll((els) => els.map((e) => e.innerText.replace(/\d+/g, '').trim()));
      check(tabs.join() === 'Заказ,Машина,История,Расходы', `№119: the car and its customer — a tab of their own (${tabs.join(' · ')})`);
      check((await top('.job-car-card').count()) === 0, '№119: no car card over the lines any more');
      const head = top('[data-job-head]');
      const photo = await head.locator('.car-thumb, img').first().boundingBox();
      const line = await top('.job-tabs').boundingBox();
      check(photo && photo.y < line.y, '№120: the car\'s photo — in the head, over the tabs');
      const first = await top('.job-lines .list-row').first().boundingBox();
      check(first.y < 330, `№120: the first line starts at ${Math.round(first.y)} px (it was under 430)`);
      await shot('05-job');
      await top('.nav-right .mantine-ActionIcon-root').last().tap();
      await sheet().locator('[data-job-acts]').waitFor();
      await wait(500);
      const tile = await sheet().locator('.job-act').first().boundingBox();
      const box = await sheet().boundingBox();
      check(tile.height <= 84 && box.height <= 700, `№123: small tiles (${Math.round(tile.width)}×${Math.round(tile.height)}), the whole sheet ${Math.round(box.height)} px`);
      await shot('06-actions');
      await closeSheet();
      await top('.job-tabs [role="tab"]').nth(1).tap();
      await wait(900);
      check((await top('[data-car-tab] [data-car-row]').count()) >= 5, `№119: «Машина» — ${await top('[data-car-tab] [data-car-row]').count()} rows of the car and its customer`);
      await shot('07-car');
      await top('.job-tabs [role="tab"]').nth(0).tap();
      await wait(700);
    });

    await part('№116, №117', async () => {
      const plus = page.locator('.tab-plus');
      check((await plus.getAttribute('data-plus')) === 'line', '№117: on a job the big button adds a line');
      check((await top('[data-add-line]').count()) === 0, '№117: the button that added lines before — gone from the screen');
      await plus.tap();
      await page.locator('.qa-field input').waitFor({ timeout: 6000 });
      await wait(500);
      await shot('08-add');
      await page.locator('.qa-field input').fill('Wiper blades');
      await page.keyboard.press('Enter');
      await wait(900);
      const added = await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.items.where('orderId').equals(id).toArray()).some((i) => i.titleEn === 'WIPER BLADES'), job);
      check(added, '№117: one tap and the words — the line is on the job');
      await closeSheet();
      await wait(400);
      await hold(plus);
      const keys = await page.locator('.quick-item[data-quick]').evaluateAll((els) => els.map((e) => e.getAttribute('data-quick')));
      await shot('09-job-quick');
      await finger.up();
      await wait(400);
      await closeSheet();
      check(keys.length <= 4 && keys.includes('whatsapp'), `№116: held — only the four sendings (${keys.join(', ')})`);
      // the chat with the customer: a greeting is typed already
      await plus.evaluate((el) => el.blur?.());
      await page.evaluate(async (id) => {
        const { db } = await import('/src/db/db.ts');
        const o = await db.orders.get(id);
        const c = await db.customers.get(o.customerId);
        window.__chat = `${(c.whatsapp || c.phone).replace(/\D/g, '')}@c.us`;
        window.__who = c.name;
      }, job);
      await hold(plus);
      const item = page.locator('[data-quick="whatsapp"]').last();
      const at = await middle(item);
      await finger.move(at.x, at.y);
      await wait(250);
      await finger.up();
      await page.waitForFunction(() => location.hash.startsWith('#/whatsapp/chat/'), null, { timeout: 8000 });
      await wait(1200);
      const typed = await top('.wa-input textarea, .wa-input [contenteditable], .wa-composer textarea').first().evaluate((e) => e.value ?? e.innerText);
      const who = await page.evaluate(() => window.__who);
      check(typed.includes(who) && /Patrol/.test(typed), `№116: the customer's chat — a greeting in the field («${typed.slice(0, 60)}…»)`);
      await shot('10-chat-greeting');
    });

    await part('№122', async () => {
      await go(`#/orders/${job}`, 1200);
      const total = async () => page.evaluate(async (id) => {
        const { loadOrderBundle } = await import('/src/services/orders.ts');
        const { liveLines } = await import('/src/domain/flow.ts');
        const b = await loadOrderBundle(id);
        return { live: liveLines(b.items).length, all: b.items.length };
      }, job);
      const before = await total();
      const add = top('[data-group-add]');
      if (!(await add.count())) await top('[data-line-groups] button').last().tap();
      else await add.tap();
      await sheet().locator('[data-group-add-kind="draft"]').waitFor();
      await wait(400);
      await shot('11-group-kinds');
      await sheet().locator('[data-group-add-kind="draft"]').tap();
      await wait(1000);
      if (await sheet().count()) await closeSheet();
      await page.locator('.tab-plus').tap();
      await page.locator('.qa-field input').waitFor({ timeout: 6000 });
      await wait(300);
      await page.locator('.qa-field input').fill('Rear shock absorber');
      await page.keyboard.press('Enter');
      await wait(800);
      await closeSheet();
      await wait(500);
      const after = await total();
      check(after.live === before.live && after.all > before.all, `№122: a line of the draft — on the job, counted nowhere (${before.live} → ${after.live} lines that count)`);
      const told = await page.evaluate(async (id) => {
        const { quotationPdf } = await import('/src/services/documents.ts');
        const { pdfTextPages } = await import('/src/services/pdfText.ts');
        return (await pdfTextPages((await quotationPdf(id)).blob)).items.map((x) => x.str).join(' ');
      }, job);
      check(!/SHOCK ABSORBER/i.test(told), '№122: it is in no quote');
      await shot('12-draft');
    });

    await part('№118', async () => {
      const buy = await page.evaluate(async () => {
        const { db } = await import('/src/db/db.ts');
        const { checkIn } = await import('/src/services/orders.ts');
        const { addItem, updateItem } = await import('/src/services/estimate.ts');
        await db.suppliers.bulkPut([{ id: 'e-a', name: 'Made Up Parts', phone: '+971501110001' }, { id: 'e-b', name: 'Second Made Up', phone: '+971501110002' }]);
        const o = await checkIn({ plate: { emirate: 'DXB', code: 'B', number: '11800' }, make: 'Nissan', model: 'Sunny', name: 'Buy Test', phone: '050 118 0118', docLanguage: 'en', complaint: '', arrivedNow: true });
        const a = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Water pump', unitPriceFils: 0 });
        await updateItem(a.id, { offers: [{ id: 'of1', kind: 'oem', costFils: 21000, supplierId: 'e-a' }] });
        const b = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Thermostat', unitPriceFils: 0 });
        await updateItem(b.id, { costPriceFils: 6000 });
        await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Radiator cap', unitPriceFils: 0 });
        return o.id;
      });
      await go(`#/orders/${buy}`, 1400);
      await top('button.add-extra[aria-label="Заказать"]').tap();
      await sheet().locator('[data-buy-part]').first().waitFor();
      await wait(600);
      check((await sheet().locator('[data-buy-part]').count()) === 3, '№118: every part of the job is in the order — with an offer and without');
      await sheet().locator('[data-supplier], [data-buy-to] .chip').filter({ hasText: 'Second' }).first().tap().catch(async () => {
        await sheet().locator('[data-buy-to] button').last().tap();
      });
      await wait(500);
      await shot('13-buy');
      // (v1.111, №128: and then the golden rule — its price, the customer, the owner; only after them the order)
      check(/1/.test(await sheet().locator('[data-buy-next="price"]').innerText()), '№118: any supplier chosen — the one part without a price is asked for');
      await sheet().locator('[data-buy-next="price"]').tap();
      await wait(600);
      await sheet().locator('[data-buy-part][data-open] input').fill('15');
      await wait(400);
      await sheet().locator('[data-buy-step="client"] [data-buy-spoken]').tap();
      await sheet().locator('[data-buy-step="client"][data-state="ok"]').waitFor({ timeout: 8000 });
      await wait(500);
      await sheet().locator('[data-buy-step="owner"] [data-buy-spoken]').tap();
      await sheet().locator('[data-buy-go]').waitFor({ timeout: 8000 });
      check(await sheet().locator('[data-buy-go]').isEnabled(), '№118: the customer and the owner said yes — it can be sent');
      await closeSheet();
    });

    await part('№121', async () => {
      await page.evaluate(async (oid) => {
        const { addNote, keepSupplierWords } = await import('/src/services/notes.ts');
        const { db } = await import('/src/db/db.ts');
        const pic = async (n) => {
          const c = Object.assign(document.createElement('canvas'), { width: 1200, height: 900 });
          const g = c.getContext('2d');
          g.fillStyle = `hsl(${n * 40} 30% 45%)`;
          g.fillRect(0, 0, 1200, 900);
          return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
        };
        for (let i = 0; i < 5; i++) await addNote(oid, { photo: await pic(i) });
        const t = await addNote(oid, { text: 'The customer asks to check the AC as well and wants the car by Thursday', ai: { from: 'client', span: '10:02–10:20', msgs: ['m1'] } });
        await addNote(oid, { photo: await pic(7), replyTo: t.id, ai: { from: 'client', span: '10:02–10:20', msgs: ['m2'] } });
        await keepSupplierWords(oid, Date.now() - 60_000, 'Pads org 260', { by: 'supplier', who: 'MADE UP PARTS', supplierId: 'e-a', msg: 'false_1@c.us_E1' });
        await addNote(oid, { text: 'Old pads — to the customer' });
        for (let i = 0; i < 4; i++) await db.events.add({ id: crypto.randomUUID(), orderId: oid, type: 'line_changed', at: new Date().toISOString(), payload: { itemId: `x${i}`, title: `PART ${i}`, price: [0, 1000 * (i + 1)] } });
      }, job);
      await go(`#/orders/${job}?tab=notes`, 1800);
      check((await top('.hf-day').count()) >= 1, '№121: the history — days, the newest first');
      check((await top('li[data-feed-shots="5"]').count()) === 1, '№121: five photos in a row — one row of the feed');
      check((await top('.hf-note[data-note-ai="supplier"]').count()) === 1 && (await top('.hf-note[data-note-ai="client"]').count()) === 1, '№121: a supplier\'s answer and the customer\'s chat — each with its source');
      const small = top('[data-feed-small] > button').first();
      check((await small.count()) === 1 && (await small.getAttribute('aria-expanded')) === 'false', '№121: the little changes of a day — folded into a row');
      await shot('14-history');
      await top('[data-gallery-open]').first().tap();
      await page.locator('.gal[data-gallery]').waitFor({ timeout: 6000 });
      await wait(900);
      const n = Number(await page.locator('.gal[data-gallery]').getAttribute('data-gallery'));
      check(n >= 6, `№121: the gallery — every photo and video of the job (${n})`);
      await shot('15-gallery');
      await closeSheet();
    });

    await part('№110, №111', async () => {
      await go('#/whatsapp', 1400);
      const archive = top('[data-wa-archive="open"]');
      check((await archive.count()) === 1, '№110: the archive — a row over the chats');
      await shot('16-chats');
      await archive.locator('.list-row').tap();
      await wait(500);
      check((await top('[data-wa-archive="back"]').count()) === 1, '№110: a tap — the archive, «‹» back');
      await top('[data-wa-archive="back"]').tap();
      await wait(500);
      // a chat held: it lifts with its menu
      await hold(top('.wa-in-folder .list-row').nth(1));
      await finger.up();
      await wait(500);
      const menu = page.locator('[data-wa-focus]');
      check((await menu.count()) === 1 && (await menu.locator('[data-wa-menu-item]').count()) >= 5, '№110: a chat held — it lifts where it stands, its menu under it');
      await shot('17-chat-held');
      await page.keyboard.press('Escape');
      await wait(400);
      // №111: the tabs moved by a finger
      const names = () => top('[data-wa-tabs] [data-tab], .wa-tabs [data-tab]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tab')));
      const was = await names();
      const last = top(`.wa-tabs [data-tab="${was.at(-1)}"], [data-wa-tabs] [data-tab="${was.at(-1)}"]`).first();
      const first = await middle(top(`.wa-tabs [data-tab="${was[0]}"], [data-wa-tabs] [data-tab="${was[0]}"]`).first());
      const from = await hold(last, 450);
      for (let k = 1; k <= 12; k++) {
        await finger.move(from.x + ((first.x - 30 - from.x) * k) / 12, from.y);
        await wait(16);
      }
      await wait(250);
      await shot('18-tab-lifted');
      await finger.up();
      await wait(700);
      const now = await names();
      check(now[0] === was.at(-1) && now.length === was.length, `№111: «${was.at(-1)}» held and pulled to the front (${was.join(' ')} → ${now.join(' ')})`);
      check((await page.evaluate(() => JSON.parse(localStorage.getItem('mygarage.waTabs') || '[]')))[0] === was.at(-1), '№111: the order is kept on the phone');
      await top(`.wa-tabs [data-tab="${was[1]}"], [data-wa-tabs] [data-tab="${was[1]}"]`).first().tap();
      await wait(400);
      check((await top(`[data-tab="${was[1]}"]`).first().getAttribute('data-active')) === 'true', '№111: a tap is still a tap');
      await shot('19-tabs-moved');
      void G;
    });

    await part('№112', async () => {
      await page.evaluate(async () => {
        const { db } = await import('/src/db/db.ts');
        const now = Date.now();
        const H = 3600_000;
        const iso = (ms) => new Date(now + ms).toISOString();
        const D = '971501112233@c.us';
        const todo = (id, text, at, over = {}) => ({ id, text, kind: 'ask', from: { chat: D, name: 'Damir Test', msg: `false_${id}`, t: now + at, who: 'Damir Test' }, seenAt: iso(0), createdAt: iso(at), ...over });
        await db.todos.bulkPut([todo('e1', 'Send the photos of the bumper', -H, { prio: 'high' }), todo('e2', 'Ask the price of the headlight', -2 * H), todo('e3', 'Order the bump stops', -3 * H, { day: new Date(now + 28 * H).toISOString().slice(0, 10) }), todo('e4', 'Buy printer paper', -4 * H, { from: undefined, kind: 'hand' })]);
        await (await import('/src/services/zam.ts')).refreshZam();
      });
      await go('#/todo/all', 1800);
      const groups = await top('[data-day-group]').evaluateAll((els) => els.map((e) => e.getAttribute('data-day-group')));
      check(groups.length <= 3 && groups[0] === 'now', `№112: at most three groups (${groups.join(', ')})`);
      const damir = top('[data-day-row="w:971501112233@c.us"]');
      check((await damir.count()) === 1 && (await damir.locator('[data-day-count]').getAttribute('data-day-count')) === '3', '№112: three things of one person — one row');
      await shot('20-things');
      await damir.tap();
      await wait(600);
      check((await damir.getAttribute('data-open')) === 'true', '№112: a tap — its things under it');
      await shot('21-things-open');
      await damir.locator('[data-todo-tick]').first().tap();
      await wait(300);
      check((await damir.locator('[data-day-thing]').count()) === 2, '№112: ticked — gone at once');
      const toast = page.locator('.undo-toast').first();
      await toast.waitFor({ timeout: 5000 });
      await toast.getByRole('button', { name: 'Отменить' }).tap();
      await wait(1200);
      check((await damir.locator('[data-day-thing]').count()) === 3, '№112: «Отменить» — back');
    });

    await part('№125', async () => {
      await go('#/money', 1500);
      const sum = top('[data-month-moves]');
      check((await sum.getAttribute('aria-expanded')) === 'false', '№125: the month under the cash — one line');
      // (v1.145: on a phone the card is one line — the sum itself unfolds the month)
      const line = await top('[data-till]').boundingBox();
      check(line.height < 90, `№125: the top is ${Math.round(line.height)} px high (it was 224)`);
      await shot('22-book');
      await sum.tap();
      await wait(500);
      check((await sum.getAttribute('aria-expanded')) === 'true' && (await top('[data-month-purse]').count()) >= 2, '№125: a tap — by the way it went');
      await shot('23-book-open');
    });
    await ctx.close();
  };

  /* ---------------------------------------------------------------- a PC: nothing lost */
  const desk = async () => {
    const { ctx, page, wait, go } = await setup(browser, 'desk', 'light');
    page.on('pageerror', (e) => errors.push(`desk page: ${e.message}`));
    const shot = (name) => page.screenshot({ path: `${OUT}/desk-${name}.png` });
    await part('a PC', async () => {
      const job = await page.evaluate(async () => (await (await import('/src/db/db.ts')).db.orders.toArray()).find((x) => x.number === 353).id);
      await go(`#/orders/${job}`, 1600);
      check((await page.locator('.job-car-card').count()) === 1 && (await page.locator('[data-add-line]').count()) >= 1, 'a PC: the car beside the lines and «Добавить позицию» stay');
      await shot('job');
      await go('#/whatsapp', 1500);
      const names = () => page.locator('[data-wa-chips] [data-tab]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tab')));
      const was = await names();
      const a = await page.locator(`[data-wa-chips] [data-tab="${was[2]}"]`).boundingBox();
      const b = await page.locator(`[data-wa-chips] [data-tab="${was[0]}"]`).boundingBox();
      await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
      await page.mouse.down();
      await page.mouse.move(b.x - 6, b.y + b.height / 2, { steps: 14 });
      await shot('tab-lifted');
      await page.mouse.up();
      await wait(600);
      const now = await names();
      check(now[0] === was[2], `a PC: a chat tab pulled by the mouse (${was.join(' ')} → ${now.join(' ')})`);
      await shot('chats');
      await go('#/todo/all', 1800);
      check((await page.locator('[data-day-group]').count()) >= 1, 'a PC: «Все дела»');
      await shot('things');
    });
    await ctx.close();
  };

  await Promise.all([phone(), desk()]);
  await browser.close();
  console.log(errors.length ? `\nFAILED ${errors.length}\n${errors.join('\n')}` : '\nall ok');
  process.exit(errors.length ? 1 : 0);
})();
