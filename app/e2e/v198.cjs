const fs = require('fs');
const path = require('path');
const { launch } = require('./v1671.cjs');

/*
 * v1.98 — the owner's notes of 19/12 (#86–#94), as a person sees them. A phone 390×844 with touch and a PC 1440×900; every name made up.
 *  #86 «исключения марок… в рекомендациях при отправке заявок не отображалось для таких марок… и наоборот, только эти марки»: the
 *      supplier's card — «Не предлагать для» (red chips, «Добавить марку») and «Только эти марки»; the job's «Поставщики» — a
 *      supplier not for this car's make is not among them, found by its name — with «Не для Toyota» / «Только Lexus» in orange.
 *  #87 «2 варианта: актуальные из чатов… и из всех историй покупок»: the part's «Предложения» — «Из чатов» · «История покупок»; a
 *      purchase taken — its supplier and cost in the card.
 *  #91 «отметить из нашего стока»: «Со склада» at the head of the part's suppliers — on (the line from stock), off again.
 *  #92 «способ увеличить изображения» (PC): the photo's view — − 100 % +, the wheel, the keys.
 *  #90 «не успеваю заполнить данные, как они исчезают через пару секунд» (PC): the chat's card → «Добавить поставщика» — typed,
 *      three messages come (each drew the card again, and the sheet was filled anew from it — before v1.98 the name was gone).
 * (#88, #89, #93, #94 — the services' and the server's tests.) Shots — test-results/v198/.
 *
 * Usage: BASE_URL=http://localhost:5181/ node e2e/v198.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v198');
fs.mkdirSync(OUT, { recursive: true });

async function seed(page) {
  return page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { createCustomer, createVehicle } = await import('/src/services/customers.ts');
    const { createOrder } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { saveSupplier } = await import('/src/services/parts.ts');
    const { setVinPhoto } = await import('/src/services/cover.ts');
    const any = await saveSupplier({ name: 'ANY TEST PARTS', phone: '+971501980001', makes: ['Toyota'] });
    await saveSupplier({ name: 'EURO TEST PARTS', phone: '+971501980002', notMakes: ['Toyota'] });
    await saveSupplier({ name: 'LEXUS TEST ONLY', phone: '+971501980003', makes: ['Lexus'], onlyMakes: true });
    const c = await createCustomer({ name: 'Sami Test', phone: '+971501980010', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    const car = await createVehicle(c.id, { plate: { emirate: 'DXB', code: 'T', number: '19801' }, make: 'Toyota', model: 'Camry', year: 2018 });
    const job = await createOrder({ customerId: c.id, vehicleId: car.id, complaint: '', arrivedNow: true });
    await addItem(job.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS' });
    await addItem(job.id, { kind: 'part', block: 'A', titleEn: 'AIR FILTER' });
    // bought before for another Camry: 150.00 from ANY TEST PARTS
    const c2 = await createCustomer({ name: 'Old Test', phone: '+971501980011', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    const car2 = await createVehicle(c2.id, { plate: { emirate: 'DXB', code: 'T', number: '19802' }, make: 'Toyota', model: 'Camry', year: 2017 });
    const past = await createOrder({ customerId: c2.id, vehicleId: car2.id, complaint: '', arrivedNow: true });
    const pads = await addItem(past.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', detail: 'GENUINE' });
    await db.items.update(pads.id, { supplierId: any.id, costPriceFils: 15000, procurementStatus: 'received', receivedAt: new Date(Date.now() - 20 * 86400_000).toISOString(), approvalState: 'approved' });
    // a photo for the PC's view
    const pic = await new Promise((res) => {
      const cv = document.createElement('canvas');
      cv.width = 1600;
      cv.height = 1200;
      const g = cv.getContext('2d');
      g.fillStyle = '#5b6b7b';
      g.fillRect(0, 0, 1600, 1200);
      g.fillStyle = '#fff';
      g.font = 'bold 72px sans-serif';
      g.fillText('JTDKB20U0G7019801', 60, 620);
      cv.toBlob(res, 'image/jpeg', 0.85);
    });
    await setVinPhoto(car.id, pic);
    return { job: job.id, any: any.id };
  });
}

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    for (const view of ['phone', 'pc']) {
      const phone = view === 'phone';
      const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true } : { viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
      await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
      const page = await ctx.newPage();
      page.setDefaultNavigationTimeout(180000);
      page.on('pageerror', (e) => errors.push(`${view} page: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket/.test(m.text()) && errors.push(`${view} console: ${m.text()}`));
      const shot = (name) => page.screenshot({ path: `${OUT}/${view}-${name}.png` });
      const top = (sel) => page.locator(phone ? `.screen[data-role="top"] ${sel}` : sel);
      const sheet = () => page.locator('.mantine-Modal-content').last();
      const tap = (loc) => (phone ? loc.tap() : loc.click());
      const closeAll = async () => {
        for (let k = 0; k < 4 && (await page.locator('.mantine-Modal-content').count()); k++) {
          await page.keyboard.press('Escape');
          await page.waitForTimeout(450);
        }
      };
      await page.goto(BASE + '#/');
      await page.waitForSelector('.nav-bar, .tab-bar, [data-tabbar], .desk-side', { timeout: 60000 });
      const s = await seed(page);

      // #86 — the supplier's card: «Не предлагать для» and «Только эти марки»
      await page.goto(BASE + '#/parts?tab=suppliers');
      const euro = top(phone ? '.list-row' : 'tr, .list-row').filter({ hasText: 'EURO TEST PARTS' }).first();
      await euro.waitFor({ timeout: 30000 });
      await page.waitForTimeout(600);
      await tap(euro);
      await sheet().locator('[data-not-makes]').waitFor({ timeout: 10000 });
      check((await sheet().locator('[data-not-make="Toyota"]').count()) === 1, `${view}: «Не предлагать для» — Toyota`);
      const add = sheet().locator('[data-not-make-add]');
      await tap(add);
      await page.keyboard.type('Nissan', { delay: 30 });
      await page.waitForTimeout(400);
      // typed in full — not in the list (it offers only what is not typed yet): Enter takes it
      await page.keyboard.press('Enter');
      await page.waitForTimeout(500);
      check((await sheet().locator('[data-not-make="Nissan"]').count()) === 1, `${view}: a make added to «Не предлагать для»`);
      await shot('1-not-makes');
      await tap(sheet().getByRole('button', { name: /^(Сохранить|Save)$/ }).last());
      await page.waitForTimeout(900);
      const saved = await page.evaluate(async () => {
        const { db } = await import('/src/db/db.ts');
        return (await db.suppliers.toArray()).find((x) => x.name === 'EURO TEST PARTS')?.notMakes ?? [];
      });
      check(saved.includes('Toyota') && saved.includes('Nissan'), `${view}: saved — not for ${saved.join(', ')}`);
      await closeAll();
      const lexus = top(phone ? '.list-row' : 'tr, .list-row').filter({ hasText: 'LEXUS TEST ONLY' }).first();
      await tap(lexus);
      await sheet().locator('[data-only-makes]').waitFor({ state: 'attached', timeout: 10000 });
      check(await sheet().locator('[data-only-makes]').isChecked(), `${view}: «Только эти марки» on`);
      check((await sheet().locator('[data-not-makes]').count()) === 0, `${view}: only these makes — no «Не предлагать для»`);
      await shot('2-only-makes');
      await closeAll();

      // #86 — the job's «Поставщики»: the excluded are not offered; found by name, said why
      await page.goto(BASE + `#/orders/${s.job}`);
      await top('.job-lines > .list-row').first().waitFor({ timeout: 30000 });
      await page.waitForTimeout(900);
      const askTile = top('button.add-extra').filter({ hasText: /Поставщики/ }).first();
      await tap(askTile);
      await sheet().waitFor({ timeout: 10000 });
      await page.waitForTimeout(900);
      const words = await sheet().innerText();
      check(/ANY TEST PARTS/.test(words) && !/EURO TEST PARTS|LEXUS TEST ONLY/.test(words), `${view}: «Поставщики» of a Toyota — not the excluded`);
      await shot('3-ask');
      const search = sheet().getByPlaceholder(/Найти поставщика/).first();
      await tap(search);
      await page.keyboard.type('TEST', { delay: 30 });
      await page.waitForTimeout(900);
      const notFor = sheet().locator('[data-ask-not-for]');
      const said = await notFor.allInnerTexts();
      check(said.some((x) => /Не для Toyota/.test(x)) && said.some((x) => /Только Lexus/.test(x)), `${view}: found by name — «${said.join(' · ')}»`);
      await shot('4-ask-found');
      await closeAll();

      // #91 «Со склада» and #87 «Предложения» — the part's card
      const padsRow = top('.job-lines > .list-row').filter({ hasText: 'FRONT BRAKE PADS' }).first();
      await tap(padsRow.locator('[data-line]').first());
      await sheet().waitFor({ timeout: 10000 });
      await page.waitForTimeout(900);
      const stock = sheet().locator('[data-own-stock]');
      check((await stock.count()) === 1 && (await stock.getAttribute('data-own-stock')) === 'off', `${view}: «Со склада» at the head of the suppliers`);
      await tap(stock);
      await page.waitForTimeout(1200);
      const took = await page.evaluate(async (job) => {
        const { db } = await import('/src/db/db.ts');
        const i = (await db.items.where('orderId').equals(job).toArray()).find((x) => x.titleEn === 'FRONT BRAKE PADS');
        return { from: !!i?.fromStock, parts: await db.stock.count() };
      }, s.job);
      check(took.from && took.parts === 1, `${view}: on — the line from the garage's stock (${JSON.stringify(took)})`);
      check((await sheet().locator('[data-own-stock="on"]').count()) === 1, `${view}: the chip shows it`);
      await shot('5-own-stock');
      await tap(sheet().locator('[data-own-stock]'));
      await page.waitForTimeout(1200);
      const back = await page.evaluate(async (job) => {
        const { db } = await import('/src/db/db.ts');
        const i = (await db.items.where('orderId').equals(job).toArray()).find((x) => x.titleEn === 'FRONT BRAKE PADS');
        return { from: !!i?.fromStock, parts: await db.stock.count() };
      }, s.job);
      check(!back.from && back.parts === 0, `${view}: off — not from stock, the part made of it gone (${JSON.stringify(back)})`);

      const offers = sheet().locator('[data-line-tool="offers"]');
      await tap(offers);
      await sheet().locator('[data-offers-tabs]').waitFor({ timeout: 10000 });
      await page.waitForTimeout(900);
      // always on «Из чатов» first — «＋ Вариант» (a variant by hand) where it was; the history one tap away
      check((await sheet().locator('[data-offers-tabs] input[value="chats"]').isChecked()) && (await sheet().getByText('Вариант', { exact: true }).count()) === 1, `${view}: «Предложения» open on «Из чатов», «＋ Вариант» there`);
      await tap(sheet().locator('[data-offers-tabs] label').filter({ hasText: 'История покупок' }));
      await page.waitForTimeout(600);
      const row = sheet().locator('[data-purchase-row]').first();
      await row.waitFor({ timeout: 10000 });
      check(/Any Test/i.test(await row.innerText()) && /150\.00/.test(await row.innerText()), `${view}: «История покупок» — the Camry's pads, 150.00 from ANY TEST PARTS`);
      await shot('6-bought');
      await tap(row.locator('[data-purchase-take]').first().or(row).first());
      await page.waitForTimeout(700);
      check((await sheet().locator('[data-purchase-take][aria-pressed="true"]').count()) === 1, `${view}: the purchase taken — marked`);
      await shot('7-taken');
      // back to the card: its cost — the purchase's
      await page.keyboard.press('Escape');
      await page.waitForTimeout(600);
      const cost = await sheet().locator('input[aria-label*="акупк"], input[aria-label^="Cost"]').first().inputValue().catch(() => '');
      check(/150/.test(cost), `${view}: taken — its cost in the card (${cost})`);
      await shot('7b-card');
      // typed (the purchase taken): saved, not dropped
      await tap(sheet().getByRole('button', { name: /^(Сохранить|Save)$/ }).last());
      await page.waitForTimeout(900);
      const kept = await page.evaluate(async (job) => {
        const { db } = await import('/src/db/db.ts');
        const i = (await db.items.where('orderId').equals(job).toArray()).find((x) => x.titleEn === 'FRONT BRAKE PADS');
        return { cost: i?.costPriceFils, supplier: !!i?.supplierId };
      }, s.job);
      check(kept.cost === 15000 && kept.supplier, `${view}: saved — the purchase's supplier and cost on the line (${JSON.stringify(kept)})`);
      await closeAll();

      // #92 (PC): the photo's view — zoom
      if (!phone) {
        await top('.vin-chip').first().click();
        await page.locator('.viewer').waitFor({ timeout: 10000 });
        await page.waitForTimeout(800);
        const pct = () => page.locator('[data-viewer-zoom-n]').innerText();
        check((await page.locator('[data-viewer-zoom]').count()) === 1 && /100/.test(await pct()), 'pc: the photo — − 100 % +');
        await page.locator('[data-viewer-zoom] button').last().click();
        await page.waitForTimeout(400);
        const up = await pct();
        check(/125/.test(up), `pc: + — ${up}`);
        const img = page.locator('.viewer-img').first();
        const box = await img.boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.wheel(0, -400);
        await page.waitForTimeout(500);
        const wheel = await pct();
        check(Number(wheel.replace(/\D/g, '')) > 125, `pc: the wheel — ${wheel}`);
        await shot('8-zoom');
        await page.keyboard.press('0');
        await page.waitForTimeout(400);
        check(/100/.test(await pct()), 'pc: 0 — the whole photo');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(500);
      }
      // #90 (PC): the chat's card → «Добавить поставщика» — what is typed stays while WhatsApp keeps talking (it re-rendered the card
      // every few seconds, and the sheet was filled anew from it)
      if (!phone) {
        const CHAT = '971509980099@c.us';
        const talk = (n) =>
          page.evaluate(
            async ({ CHAT, n }) => {
              const wa = await import('/src/services/whatsapp.ts');
              const t = Date.now() - 600_000 + n * 1000;
              const last = { id: `false_x_${n}`, t, me: false, type: 'chat', text: `need parts? ${n}`, ack: 0 };
              const chat = { id: CHAT, name: '+971 50 998 0099', group: false, phone: '971509980099', unread: n, t, archived: false, pinned: false, muted: false, self: false, last };
              if (n > 1) {
                // a new message of the chat, as the server's stream says it (services/sync/engine.ts `tellSaid`)
                const { tellSaid } = await import('/src/services/sync/engine.ts');
                tellSaid(`data: ${JSON.stringify({ wa: { t: 'msg', msg: { ...last, chat: CHAT }, chat } })}\n`);
                return;
              }
              wa.setWaTransport(async (p) => {
                if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 1, unread: n };
                if (p === 'chats') return { chats: [chat], total: 1, unread: n };
                if (p === 'messages') return { messages: [last], more: false };
                return {};
              }, () => '');
              await wa.refreshWa();
              await wa.loadChats(true);
            },
            { CHAT, n },
          );
        await talk(1);
        await page.goto(BASE + `#/whatsapp/chat/${encodeURIComponent(CHAT)}`);
        const head = page.locator('[data-wa-head]').first();
        await head.waitFor({ timeout: 30000 });
        await page.waitForTimeout(800);
        await head.click();
        const addSup = page.locator('[data-wa-info="addSupplier"]').first();
        await addSup.waitFor({ timeout: 10000 });
        await addSup.click();
        const name = sheet().getByRole('textbox', { name: 'Название' }).first();
        await name.waitFor({ timeout: 10000 });
        await name.fill('');
        await name.type('DESERT TEST AUTO PARTS', { delay: 20 });
        for (let n = 2; n <= 4; n++) {
          await talk(n);
          await page.waitForTimeout(700);
        }
        const typed = await name.inputValue().catch(() => '');
        check(typed === 'DESERT TEST AUTO PARTS', `pc: «Добавить поставщика» — typed, WhatsApp talked 3 times, still there («${typed}»)`);
        await shot('9-add-supplier');
        await closeAll();
      }

      await ctx.close();
    }
  } catch (e) {
    errors.push(`script: ${e.message}`);
    console.log(e);
  } finally {
    await browser.close();
  }
  console.log(errors.length ? `\n${errors.length} problem(s):\n${errors.join('\n')}` : '\nall good');
  process.exit(errors.length ? 1 : 0);
})();
