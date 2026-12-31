// node clips.cjs <сеанс…> — сеансы: main (заявка → цены → смета → согласие), oil, undo. Кадры — build/clips/<сцена>.
const path = require('path');
process.env.PROMO_BUILD = path.join(__dirname, '..', 'build');
const { open, seed, recorder, BASE, CSS } = require('../../reel-1/capture/rec.cjs');
const { play, REQUEST } = require('./world.cjs');
const PHOTOS = path.join(__dirname, '..', 'assets', 'photos');
const top = (p) => p.locator('.screen[data-role="top"]');
const T = '971500000011@c.us', G = '120363000000000001@g.us';
// Из всплывающих — только карточки ИИ: они и есть предмет ролика.
const LOOK = CSS.replace(/\.mantine-Notifications-root\{[^}]*\}/, '') + '\n.mantine-Notification-root:not(.ai-toast){display:none!important}\n[data-wa-pending],[data-wa-study]{display:none!important}';

async function stand(clock) {
  const o = await open({ clock });
  const { page } = o;
  page.setDefaultTimeout(25000);
  await page.route(/\/promo-photo\/(prado|oil|parts)$/, (r) => r.fulfill({ path: path.join(PHOTOS, r.request().url().split('/').pop() + '.jpg'), contentType: 'image/jpeg' }));
  // Снимок-образец модели — та же машина, что на фото клиента; подсказка свайпа уже показана когда-то раньше.
  await page.route(/\/cars\/toyota-land-cruiser-prado\.jpg/, (r) => r.fulfill({ path: PHOTOS + '/prado.jpg', contentType: 'image/jpeg' }));
  await o.ctx.addInitScript(() => localStorage.setItem('mygarage.swipeHint', '1'));
  await seed(page);
  await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { createCustomer } = await import('/src/services/customers.ts');
    await createCustomer({ name: 'Тимур', phone: '+971500000011', preferredChannel: 'whatsapp', docLanguage: 'ru', type: 'individual' });
    // поставщики демо — без номеров: спрашиваются наши трое
    await db.suppliers.toCollection().modify((s) => { s.phone = ''; });
  });
  await page.goto(BASE + '#/'); await page.reload(); await page.addStyleTag({ content: LOOK });
  await page.waitForTimeout(1200);
  await play(o);
  await page.evaluate((q) => { window.__wa.request = q; }, REQUEST);
  o.goto = async (h, ms = 1500) => { await page.evaluate((x) => { location.hash = x; }, h); await page.waitForTimeout(ms); };
  o.say = (id, over) => page.evaluate(([i, x]) => window.__wa.say(i, x), [id, over]);
  o.boxes = {};
  o.snap = (n) => page.screenshot({ path: path.join(process.env.PROMO_BUILD, n + '.png') });
  return o;
}
const K = 7;
const S = (n) => `97150000002${n}@c.us`;

// Доска к полудню, как её оставили прошлые сцены: Prado согласован и в работе, у Camry — №360; старая смета Camry из демо убрана.
const noon = (page, { oil = false, price = 0 } = {}) => page.evaluate(async ([oil, price]) => {
  const { db } = await import('/src/db/db.ts');
  const { createOrder } = await import('/src/services/orders.ts');
  const { createVehicle } = await import('/src/services/customers.ts');
  const { addItem } = await import('/src/services/estimate.ts');
  const { approveAll } = await import('/src/services/flow.ts');
  const timur = (await db.customers.toArray()).find((x) => x.name === 'Тимур');
  const camry = (await db.vehicles.toArray()).find((x) => x.model === 'Camry');
  await db.orders.filter((x) => x.vehicleId === camry.id && x.stage !== 'closed').delete();
  const v = await createVehicle(timur.id, { make: 'Toyota', model: 'Prado', year: 2018, plate: { emirate: 'DXB', code: 'F', number: '24618' } });
  const j = await createOrder({ customerId: timur.id, vehicleId: v.id, complaint: 'Engine overheating', arrivedNow: true });
  await addItem(j.id, { kind: 'part', block: 'A', titleEn: 'WATER PUMP', unitPriceFils: 37500 });
  await addItem(j.id, { kind: 'part', block: 'A', titleEn: 'THERMOSTAT', unitPriceFils: 11500 });
  await addItem(j.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGES', unitPriceFils: 35000 });
  await approveAll(j.id);
  const ahmed = (await db.customers.toArray()).find((c) => /Ahmed/.test(c.name));
  await db.customers.update(ahmed.id, { phone: '+971500000041' });
  const k = await createOrder({ customerId: ahmed.id, vehicleId: camry.id, complaint: 'Brake noise', arrivedNow: true });
  await addItem(k.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', unitPriceFils: 28000 });
  if (oil) await addItem(k.id, { kind: 'part', block: 'A', titleEn: 'OIL CHANGE & FILTER (10K)', ...(price ? { unitPriceFils: price } : {}) });
  return { job: k.id, car: { plate: camry.plate, make: camry.make, model: camry.model } };
}, [oil, price]);

const sessions = {
  async main() {
    const o = await stand('09:14'); const { page } = o;
    await o.goto('#/whatsapp', 1800);
    let r = recorder(o, 'request', K);
    await r.start(); await r.wait(700);
    await o.say(T, { text: 'Салам! Toyota Prado греется, можно сегодня заехать?' }); await r.mark('msg'); await r.wait(900);
    await r.tap(top(page).getByText('Тимур').first(), { lead: 350 }); await r.wait(900); await r.mark('chat');
    await o.say(T, { pic: 'prado' }); await r.wait(500);
    await o.say(T, { voice: 9 }); await r.mark('voice'); await r.wait(700);
    await r.tap(top(page).locator('[data-wa-extra-ask]').last(), { lead: 300 }); await r.wait(1500); await r.mark('heard'); await o.snap('heard'); o.boxes.heard = await top(page).locator('[data-wa-extra="done"]').last().boundingBox();
    const toast = page.locator('[data-ai-request]'); await toast.waitFor({ timeout: 200000 }); await r.mark('toast'); await r.wait(1200);
    await r.tap(toast, { lead: 350 }); await r.wait(1600); await r.mark('job');
    await r.wait(400); await r.stop(); await o.snap('job');
    await top(page).locator('.job-tabs [data-tab="car"]').click(); await page.waitForTimeout(900);
    const words = top(page).locator('[data-car-row="complaint"]'); await words.evaluate((e) => e.scrollIntoView({ block: 'center' })); await page.waitForTimeout(600);
    r = recorder(o, 'words', K); await r.start(); await r.wait(500); await r.stop(); await o.snap('words'); o.boxes.words = await words.boundingBox();
    await top(page).locator('.job-tabs').locator('button,[role=tab]').first().click(); await page.waitForTimeout(900);
    r = recorder(o, 'ask', K); await r.start(); await r.wait(400);
    await r.tap(page.locator('[data-autopilot-ask]:visible'), { lead: 350 }); await page.locator('[data-wa-send-fresh]').waitFor(); await r.wait(1300); await r.mark('sheet');
    await r.swipe({ x: 195, y: 560 }, { x: 195, y: 260 }, 600); await r.wait(500);
    await r.tap(page.locator('[data-wa-send-fresh]'), { lead: 350 }); await r.wait(1500); await r.stop();
    await page.evaluate(() => window.__jump(6 * 60e3)); await page.waitForTimeout(800);
    r = recorder(o, 'replies', K); await r.start(); await r.wait(500);
    await o.say(S(1), { text: 'pump org 340 / copy 180' }); await r.mark('a'); await r.wait(2000);
    await o.say(S(3), { text: 'no have boss' }); await r.mark('b'); await r.wait(900);
    await o.say(S(2), { text: 'thermostat 95' }); await r.mark('c'); await r.wait(2600); await r.mark('ready'); await r.wait(600); await r.stop();
    await o.snap('ready');
    r = recorder(o, 'send', K); await r.start(); await r.wait(500);
    await r.tap(page.locator('[data-to-client]:visible'), { lead: 350 }); await page.getByRole('button', { name: /^Отправить · / }).waitFor(); await r.wait(1500); await r.mark('sheet');
    await r.tap(page.getByRole('button', { name: /^Отправить · / }), { lead: 350 }); await r.wait(2200); await r.stop();
    await o.snap('sent');
    await page.evaluate(() => window.__jump(9 * 60e3)); await page.waitForTimeout(800);
    r = recorder(o, 'agree', K); await r.start(); await r.wait(500);
    await o.say(T, { text: 'Давай, делай!' }); await r.mark('msg');
    const ok = top(page).locator('[data-customer-answer]').first(); await ok.waitFor({ timeout: 120000 }); await r.mark('row'); await r.wait(900);
    await r.tap(top(page).getByRole('button', { name: 'Согласовать' }).first(), { lead: 350 }); await r.wait(1500); await r.mark('agreed');
    await r.tap(top(page).getByRole('button', { name: 'Приехал' }).first(), { lead: 350 }); await r.wait(1500); await r.stop();
    await o.snap('agreed');
    await o.goto('#/whatsapp/chat/' + encodeURIComponent(T), 1500); await o.snap('chat-end');
    return o;
  },
  async oil() {
    const o = await stand('11:40'); const { page } = o; const { car } = await noon(page);
    await page.evaluate((car) => { window.__wa.group = { oil: 'engine', ...car, grade: '5W-30', litres: 4, cans: 1, base: 'full', filter: true, brand: '', sure: 0.96 }; }, car);
    await o.goto('#/whatsapp/chat/' + encodeURIComponent(G), 1800);
    const from = { id: 'r@lid', name: 'Rashid', phone: '971500000031' };
    let r = recorder(o, 'oil', K); await r.start(); await r.wait(400);
    await o.say(G, { pic: 'oil', text: 'Camry A 12345', from }); await r.mark('photo'); await r.wait(1500); await r.stop();
    await page.evaluate(() => window.__jump(50e3)); await page.waitForTimeout(500);
    r = recorder(o, 'oilread', K); await r.start(); await r.wait(300);
    await page.evaluate(() => void import('/src/services/groupPhotos.ts').then((m) => m.readGroupPhotos()));
    const toast = page.locator('[data-ai-photo]'); await toast.waitFor({ timeout: 120000 }); await r.mark('toast'); await r.wait(1300);
    await r.tap(toast, { lead: 350 }); await r.wait(2000); await r.stop(); await o.snap('oil-job');
    return o;
  },
  async undo() { // человек лишь спросил цену, а заказ уже заведён: «Отменить» — и его нет
    const o = await stand('12:05'); const { page } = o; await noon(page, { oil: true, price: 18000 });
    await page.evaluate(() => { window.__wa.request = { isRequest: true, cars: [{ make: 'Nissan', model: 'Patrol', year: 2019, plate: { emirate: 'DXB', code: 'K', number: '41207' }, items: [{ name: 'Front brake pads', kind: 'part' }], complaint: 'Brake pads price' }], confidence: 0.9 }; });
    await o.goto('#/', 1200);
    await o.snap('board');
    const r = recorder(o, 'undo', K); await r.start(); await r.wait(300);
    await o.say('971500000013@c.us', { text: 'Nissan Patrol 2019, Dubai K 41207. Просто узнать: сколько стоит замена колодок?' }); 
    const toast = page.locator('[data-ai-request]'); await toast.waitFor({ timeout: 200000 }); await r.mark('toast'); await r.wait(1300);
    await r.tap(page.locator('.ai-undo').first(), { lead: 400 }); await r.wait(1800); await r.stop(); await o.snap('undone');
    return o;
  },
  async last() { // смета Camry собрана и ждёт касания
    const o = await stand('11:52'); const { page } = o; const { job } = await noon(page, { oil: true, price: 18000 });
    await o.goto('#/orders/' + job, 1800); await o.snap('camry');
    await page.locator('[data-to-client]:visible').first().click(); await page.getByRole('button', { name: /^Отправить · / }).waitFor(); await page.waitForTimeout(1200);
    const r = recorder(o, 'last', K); await r.start(); await r.wait(500); await r.stop(); await o.snap('last');
    o.boxes.btn = await page.getByRole('button', { name: /^Отправить · / }).boundingBox();
    return o;
  },
};
(async () => {
  for (const s of process.argv.slice(2)) {
    const o = await sessions[s]().catch((e) => { console.log(s, 'СБОЙ', String(e).slice(0, 700)); });
    if (o) { console.log(s, 'ошибки', o.errors.slice(0, 5), JSON.stringify(o.boxes)); await o.browser.close(); }
  }
  process.exit(0);
})();
