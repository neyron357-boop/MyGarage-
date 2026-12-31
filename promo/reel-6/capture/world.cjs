/*
 * Съёмка двух телефонов: менеджер (настоящее приложение) и механик (настоящая страница mechanic.html) над настоящим сервером мастерской
 * на пустой временной базе. Вопрос «передний или задний», запрет заказа, PIN, подтверждение, сравнение — всё их собственный код.
 * Разыграны: гараж, имена, номера, суммы и WhatsApp.
 */
const { server, device, garage, pair, BUILD, BASE, REPO, HIDE } = require('../../pc-1/capture/world.cjs'); const { play } = require('../../reel-2/capture/world.cjs');
const fs = require('fs'), path = require('path');
process.env.PROMO_BUILD ||= path.join(__dirname, '..', 'build');
const SHIFT = path.join(require('os').tmpdir(), `promo-clock-${process.pid}`); process.env.PROMO_SHIFT = SHIFT; process.env.NODE_OPTIONS = `--import=${path.join(__dirname, 'clock.mjs')}`;
const at = (clock) => Date.parse(`${new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10)}T${clock}:00+04:00`) - Date.now();
const CSS = HIDE + '.mantine-Notifications-root{display:none!important}';
const MECH = '971500000032';
/** Заказ на Hilux: масло течёт, механик Руслан. */
const job = (page) => page.evaluate(async (phone) => {
  const { db, uid } = await import('/src/db/db.ts'), O = await import('/src/services/orders.ts');
  const car = (await db.vehicles.toArray()).find((v) => v.model === 'Hilux'), last = (await db.orders.where('vehicleId').equals(car.id).toArray())[0];
  for (const e of await db.employees.toArray()) await db.employees.delete(e.id).catch(() => {});
  const m = uid(), m2 = uid();
  await db.employees.bulkAdd([{ id: m, name: 'Руслан', role: 'Mechanic', phone: '+' + phone, active: true, salaryFils: 0, createdAt: new Date().toISOString() }, { id: m2, name: 'Фарид', role: 'Mechanic', phone: '+971500000033', active: true, salaryFils: 0, createdAt: new Date().toISOString() }]);
  await O.changeStage(last.id, 'closed').catch(() => {});
  await O.deleteJob(last.id, { withRecords: true }).catch((e) => console.log('удалить', String(e)));
  const o = await O.createOrder({ customerId: last.customerId, vehicleId: car.id, complaint: 'Течёт масло', arrivedNow: true });
  await db.orders.update(o.id, { mechanicIds: [m], mechanicId: m, labourOff: true });
  return { id: o.id, m };
}, MECH);
const sync = (d) => d.page.evaluate(async () => (await import('/src/services/sync/engine.ts')).syncNow());
const wa = (d) => play({ page: d.page }).then(() => d.page.evaluate(async (p) => { const w = window.__wa, I = p + '@c.us'; w.chats.unshift({ id: I, name: 'Руслан', group: false, phone: p, unread: 0, t: 0, archived: false, pinned: false, muted: false, self: false, last: null }); w.messages[I] = []; w.say(I, { text: 'Hilux на подъёмнике', t: Date.now() - 14 * 60e3 }); await (await import('/src/services/whatsapp.ts')).loadChats(true); }, MECH));
async function world({ port = 9100, clock = '11:20', withWa = true } = {}) {
  fs.writeFileSync(SHIFT, String(at(clock))); const s = await server(port), ph = await device('phone', { clock });
  await garage(ph.page); const j = await job(ph.page); await pair(ph, s, 'main', 'iPhone');
  for (let i = 0; i < 60 && !(await ph.page.evaluate(async () => (await import('/src/db/db.ts')).db.partChecks.get('setup'))); i++) await ph.page.waitForTimeout(200);
  if (withWa) await wa(ph);
  return { s, ph, ...j, css: (d) => d.page.addStyleTag({ content: CSS }), close: async (...m) => { for (const x of [ph, ...m]) await x.browser.close(); s.stop(); fs.rmSync(SHIFT, { force: true }); },
    /** Который час стал: и на сервере, и на телефонах. */
    clock: async (c, ...m) => { fs.writeFileSync(SHIFT, String(at(c))); for (const x of [ph, ...m]) await x.page.evaluate((ms) => window.__jump(ms - Date.now()), Date.now() + at(c)); } };
}
/** Открыть экран приложения, не перезагружая страницу: разыгранный WhatsApp живёт в ней. */
const go = async (d, hash, ms = 1500) => { await d.page.evaluate((h) => { location.hash = h; }, hash); await d.page.waitForTimeout(ms); await d.page.addStyleTag({ content: CSS }); };
/** Строка в заказ — и вопрос к ней с сервера. */
const seal = async (d, id) => { const x = await d.page.evaluate(async (id) => (await (await import('/src/services/estimate.ts')).addItem(id, { kind: 'part', block: 'A', titleRu: 'САЛЬНИК КОЛЕНВАЛА', titleEn: 'MAIN SEAL', qty: 1 })).id, id); await sync(d); await part(d, x, (p) => p?.questions?.length); return x; };
const part = async (d, x, ok) => { for (let i = 0; i < 80; i++) { const p = await d.page.evaluate(async (x) => (await import('/src/db/db.ts')).db.partChecks.get(x), x); if (ok(p)) return p; await d.page.waitForTimeout(150); } throw new Error('деталь не дождались'); };
/** Ссылка механику — кодом приложения; номер ссылки — для его страницы. */
const ask = (d, o, item) => d.page.evaluate(async ([id, m, item]) => { const P = await import('/src/services/partChecks.ts'); const { link } = await P.askMechanic(id, m, [item]); return P.mechanicUrl(link).split('#')[1]; }, [o.id, o.m, item]);
/** Телефон механика на его странице, PIN уже есть. ru — язык выбран. */
const mechanic = async (o, hash, { clock = '11:24', pin = true } = {}) => { const m = await device('phone', { clock }); const q = m.page; await q.evaluate(() => localStorage.setItem('mg.mech.lang', 'ru')); await q.goto(BASE + 'mechanic.html?server=' + encodeURIComponent(o.s.url) + '#' + hash); await q.locator('[data-key]').first().waitFor(); if (pin) { await PIN(q, '5937'); await q.locator('[data-part]').first().waitFor(); await q.waitForTimeout(600); } return m; };
const PIN = require('../../../app/e2e/mechsteps.cjs').pin;
const confirm = async (m) => { const q = m.page, c = q.locator('[data-part]').first(); await c.locator('.opt', { hasText: 'ЗАДНИЙ' }).first().tap(); await c.locator('[data-do="confirm"]').tap(); await q.waitForTimeout(400); await q.locator('.sheet, [role="dialog"]').last().locator('.btn.main').first().tap(); await q.waitForTimeout(600); };
module.exports = { seal, part, ask, mechanic, confirm, PIN, world, job, sync, go, wa, device, BASE, REPO, BUILD, MECH, CSS };
