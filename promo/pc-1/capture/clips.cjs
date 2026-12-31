// node clips.cjs accept|arrows|add|photo|price|chat|pay — одна сцена за запуск (порт сервера у каждой свой) → build/clips/<сцена>-pc и -phone
const { world, BASE, HIDE, PHOTO } = require('./world.cjs'); const { duo } = require('./rec.cjs'); const { play } = require('../../reel-2/capture/world.cjs');
const CSS = HIDE + '.mantine-Notifications-root{display:none!important}';
const NAMES = ['accept', 'arrows', 'add', 'photo', 'price', 'chat', 'pay'];

/** Заказ Ивана в нужном виде — служебным кодом приложения. */
const patrol = (d, upto) => d.page.evaluate(async (upto) => {
  const { db } = await import('/src/db/db.ts'), O = await import('/src/services/orders.ts'), E = await import('/src/services/estimate.ts'), M = await import('/src/services/money.ts'), F = await import('/src/services/flow.ts'), I = await import('/src/services/itemPhotos.ts').catch(() => null);
  const lvl = ['open', 'part', 'photo', 'priced', 'invoiced'].indexOf(upto);
  const car = (await db.vehicles.toArray()).find((v) => v.model === 'Patrol'), last = (await db.orders.where('vehicleId').equals(car.id).toArray())[0];
  const o = await O.createOrder({ customerId: last.customerId, vehicleId: car.id, complaint: 'Скрипят тормоза', arrivedNow: true });
  await db.orders.update(o.id, { followOff: ['skim'], ...(lvl >= 3 ? { labourOff: true } : {}) }); // проточка и оплата труда сами не добавляются — их «убрали» с заказа
  if (lvl >= 1) await E.addItem(o.id, { kind: 'part', block: 'A', titleRu: 'КОЛОДКИ ПЕРЕДНИЕ', titleEn: 'FRONT BRAKE PADS', qty: 1, ...(lvl >= 3 ? { unitPriceFils: 40000, costPriceFils: 26000 } : {}) });
  if (lvl >= 4) { await F.approveAll(o.id); await M.issueInvoice(o.id); }
  return o.id;
}, upto);
/** Фото строке — как его кладёт телефон: выбором файла. */
const photoOf = async (ph) => { const b = await line(ph).boundingBox(); const [fc] = await Promise.all([ph.page.waitForEvent('filechooser'), ph.page.touchscreen.tap(78, b.y + b.height / 2)]); await fc.setFiles(PHOTO('pads')); };
const line = (d) => d.page.locator('.list-row', { hasText: 'КОЛОДКИ ПЕРЕДНИЕ' }).first();
const css = (d) => d.page.addStyleTag({ content: CSS });
const go = async (d, hash, ms = 1300) => { await d.page.goto(BASE + hash); await css(d); await d.page.waitForTimeout(ms); };
const noLabour = async (d) => { const x = d.page.locator('[aria-label="Без оплаты труда"]:visible'); if (await x.count()) { await x.first().click(); await d.page.waitForTimeout(500); } };
const IVAN = '971500000001@c.us';
const wa = async (d) => { await play({ page: d.page }); await d.page.evaluate(async (I) => { const w = window.__wa; w.chats.unshift({ id: I, name: 'Иван', group: false, phone: '971500000001', unread: 0, t: 0, archived: false, pinned: false, muted: false, self: false, last: null }); w.messages[I] = []; w.messages[I].push = function (...m) { m.forEach((x) => { if (x.file?.mime?.startsWith('image/')) x.type = 'image'; }); return Array.prototype.push.apply(this, m); }; w.say(I, { text: 'Привёз Патрол, тормоза скрипят', t: Date.now() - 34 * 60e3 }); w.say(I, { me: true, text: 'Приняли, смотрим', t: Date.now() - 32 * 60e3 }); w.say(I, { text: 'Ну что там, сколько?', t: Date.now() - 60e3 }); const m = await import('/src/services/whatsapp.ts'); await m.loadChats(true); }, IVAN); };

const scenes = {
  async accept(o, port) {
    const { pc, phone: ph } = o; await go(ph, '#/orders/new'); const t = ph.page.locator('.screen[data-role="top"]'), i = t.locator('input:visible');
    await t.getByText('Шарджа', { exact: true }).tap(); await i.nth(0).tap(); await ph.page.keyboard.type('3'); await i.nth(1).tap(); await ph.page.keyboard.type('45678', { delay: 50 }); await ph.page.waitForTimeout(1500);
    const r = duo([pc, ph], 'accept'); await r.start(); r.mark('tap'); await r.tap(ph.page.getByRole('button', { name: /^Принять/ }), { lead: 700 });
    await pc.page.locator('text=Nissan Patrol').first().waitFor(); r.mark('there'); await r.wait(2600); await r.stop();
  },
  async arrows(o) {
    const { pc } = o; await patrol(pc, 'open'); await pc.page.waitForTimeout(1200); await pc.page.mouse.move(300, 160); await pc.page.mouse.click(300, 160); await pc.page.waitForTimeout(900);
    const r = duo([pc], 'arrows'); r.set(300, 700); await pc.page.mouse.move(300, 700); await pc.page.waitForTimeout(400); await r.start(); await r.wait(500);
    for (let n = 1; n <= 5; n++) { r.mark('k' + n); await r.key('ArrowDown', '↓'); await r.wait(620); } await r.wait(500); await r.stop();
  },
  async add(o) {
    const { pc, phone: ph } = o; const id = await patrol(pc, 'open'); await pc.page.waitForTimeout(1500); await noLabour(pc); await pc.page.locator('text=Nissan Patrol').first().click(); await pc.page.waitForTimeout(700); await noLabour(pc); await go(ph, '#/orders/' + id, 1800);
    const r = duo([pc, ph], 'add'); await r.start(); r.mark('plus'); await r.tap({ x: 343, y: 792 }, { lead: 250 }); await ph.page.waitForFunction(() => document.activeElement?.tagName === 'INPUT'); await r.wait(650);
    r.mark('type'); await r.type(ph.page, 'колодки передние', 40); await r.wait(260); r.mark('pick'); await r.tap(ph.page.locator('[role=dialog]').getByText('КОЛОДКИ ПЕРЕДНИЕ', { exact: true }).last(), { lead: 150 });
    await pc.page.locator('.jp').getByText(/КОЛОДКИ ПЕРЕДНИЕ/).first().waitFor(); r.mark('there'); await r.wait(500); const x = ph.page.locator('[role=dialog] [aria-label="Закрыть"]'); if (await x.count()) await r.tap(x.first(), { lead: 100 }); await r.wait(1700); await r.stop();
  },
  async photo(o) {
    const { pc, phone: ph } = o; const id = await patrol(pc, 'part'); await pc.page.waitForTimeout(1500); await pc.page.locator('text=Nissan Patrol').first().click(); await pc.page.waitForTimeout(700); await noLabour(pc); await go(ph, '#/orders/' + id, 1800); await noLabour(ph);
    const r = duo([pc, ph], 'photo'); const b = await line(ph).boundingBox(); await r.start(); await r.wait(400); await ph.ctx.setOffline(true); r.mark('off'); await r.wait(900);
    const [fc] = await Promise.all([ph.page.waitForEvent('filechooser'), r.tap({ x: 78, y: b.y + b.height / 2 })]); r.mark('shot'); await fc.setFiles(PHOTO('pads')); await ph.page.locator('.list-row img').first().waitFor(); r.mark('onphone'); await r.wait(1600);
    await ph.ctx.setOffline(false); r.mark('on'); await pc.page.locator('.jp .list-row img').first().waitFor(); r.mark('there'); await r.wait(1800); await r.stop();
  },
  async price(o) {
    const { pc, phone: ph } = o; const id = await patrol(pc, 'part'); await pc.page.waitForTimeout(1500); await pc.page.locator('text=Nissan Patrol').first().click(); await pc.page.waitForTimeout(700); await noLabour(pc); await go(ph, '#/orders/' + id, 1800); await photoOf(ph); await ph.page.waitForTimeout(3000); await pc.page.mouse.move(1000, 640);
    const r = duo([pc, ph], 'price'); r.set(1000, 640); await r.start(); r.mark('go'); await r.click(pc.page.locator('.jp').getByText('Цена', { exact: true }).first(), { ms: 420 }); await r.wait(420); r.mark('sheet');
    const f = pc.page.locator('[role=dialog] input:visible'); await r.click(f.nth(1), { ms: 260 }); await r.wait(120); await r.type(pc.page, '400', 130); await r.wait(320); await r.click(pc.page.locator('[role=dialog]').getByRole('button', { name: /^Сохранить/ }), { ms: 300 }); r.mark('save');
    await ph.page.getByText(/^420/).first().waitFor(); r.mark('there'); await r.wait(2000); await r.stop();
  },
  async chat(o) {
    const { pc, phone: ph } = o; const id = await patrol(pc, 'priced'); await pc.page.waitForTimeout(1200); await go(ph, '#/orders/' + id, 1800); await photoOf(ph); await ph.page.waitForTimeout(2500); await go(pc, '#/orders/' + id, 1500); await wa(pc); await pc.page.mouse.move(420, 560); await pc.page.waitForTimeout(500);
    const r = duo([pc, ph], 'chat'); r.set(420, 560); await r.start(); await r.wait(250); r.mark('right'); await r.click(pc.page.locator('[data-route="/whatsapp"]').first(), { button: 'right', ms: 480 }); await r.wait(320); await r.click(pc.page.locator('.mantine-Menu-item', { hasText: 'рядом' }), { ms: 300 }); r.mark('beside'); await r.wait(420);
    await r.click(pc.page.getByText('Иван', { exact: true }).last(), { ms: 420 }); r.mark('ivan'); await r.wait(1000);
    r.mark('send0'); await r.click(pc.page.getByRole('button', { name: /^Клиенту · / }), { ms: 420 }); await pc.page.getByRole('button', { name: /^Отправить · / }).waitFor(); await r.wait(650); r.mark('sheet'); await r.click(pc.page.getByRole('button', { name: /^Отправить · / }), { ms: 300 }); r.mark('sent');
    await pc.page.locator('[role=dialog]').waitFor({ state: 'hidden' }); r.mark('closed'); await r.wait(300); await pc.page.evaluate(async () => (await import('/src/services/whatsapp.ts')).loadChats(true)); await r.wait(600); r.mark('reply'); await pc.page.evaluate((I) => window.__wa.say(I, { text: 'Согласен!' }), IVAN); const ok = pc.page.getByRole('button', { name: 'Согласовать' }); await ok.waitFor(); r.mark('card'); await r.wait(800);
    await r.click(ok, { ms: 380 }); r.mark('agree'); await ph.page.locator('text=/^В работе/ >> visible=true').first().waitFor(); r.mark('there'); await r.wait(1900); await r.stop();
  },
  async pay(o) {
    const { pc, phone: ph } = o; const id = await patrol(pc, 'invoiced'); await pc.page.waitForTimeout(1200); await go(ph, '#/money', 1800); await go(pc, '#/orders/' + id, 1500); await pc.page.mouse.move(420, 660); await pc.page.waitForTimeout(400);
    const r = duo([pc, ph], 'pay'); r.set(420, 660); await r.start(); await r.wait(250); r.mark('go'); await r.click(pc.page.getByRole('button', { name: /^Оплата · / }).first(), { ms: 420 }); await r.wait(750); r.mark('sheet'); await r.click(pc.page.getByRole('button', { name: /^Наличными · / }), { ms: 420 }); r.mark('paid');
    await ph.page.getByText(/^1,420/).first().waitFor(); r.mark('there'); await r.wait(2200); await r.stop();
  },
};
(async () => { const n = process.argv[2], o = await world({ port: 8920 + 10 * NAMES.indexOf(n), clock: { accept: '10:12', arrows: '10:14', add: '10:21', photo: '10:23', price: '10:26', chat: '10:48', pay: '13:05' }[n], phone: n !== 'arrows' });
  for (const d of [o.pc, o.phone].filter(Boolean)) await css(d);
  try { await scenes[n](o); } catch (e) { console.log('СБОЙ', n, e.message.slice(0, 500)); await o.pc.page.screenshot({ path: `${__dirname}/../build/fail-${n}-pc.png` }); await o.phone?.page.screenshot({ path: `${__dirname}/../build/fail-${n}-ph.png` }); } finally { await o.close(); } })();
