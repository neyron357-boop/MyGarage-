const fs = require('fs');
const path = require('path');
const { launch } = require('./v1671.cjs');

/*
 * v1.93, item 12 — a real lock of the job (the owner: «реализовать настоящую блокировку заказа… защищать закупочные и продажные
 * цены, количество, названия, налоги и скидки, добавление и удаление позиций… редактирование только после осознанной разблокировки»):
 * locked — the strip over the lines, no «Добавить позицию», the services refuse a discount; unlocked — only by the question.
 * A phone 390×844 with touch (the tile of «…») and a PC 1440×900 (the head's button). Every name made up. Shots — test-results/v193/.
 *
 * Usage: BASE_URL=http://localhost:5173/ node e2e/v193.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v193');
fs.mkdirSync(OUT, { recursive: true });

async function seed(page) {
  return page.evaluate(async () => {
    const { createCustomer, createVehicle } = await import(window.__url('services/customers.ts'));
    const { createOrder } = await import(window.__url('services/orders.ts'));
    const { addItem } = await import(window.__url('services/estimate.ts'));
    const c = await createCustomer({ name: 'Lock Test', phone: '+971501110193', preferredChannel: 'whatsapp', docLanguage: 'en' });
    const v = await createVehicle(c.id, { plate: { emirate: 'DXB', code: 'L', number: '19301' }, make: 'Nissan', model: 'Patrol' });
    const o = await createOrder({ customerId: c.id, vehicleId: v.id, complaint: '', arrivedNow: true });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'AIR FILTER', unitPriceFils: 9500 });
    return o.id;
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
      await ctx.addInitScript(() => {
        localStorage.setItem('mygarage.feedback', '0');
        window.__url = (name) => performance.getEntriesByType('resource').map((x) => x.name).filter((n) => new RegExp(`/src/${name}(\\?|$)`).test(n)).pop() ?? `/src/${name}`;
      });
      const page = await ctx.newPage();
      page.setDefaultNavigationTimeout(180000);
      page.on('pageerror', (e) => errors.push(`${view} page: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket/.test(m.text()) && errors.push(`${view} console: ${m.text()}`));
      const shot = (name) => page.screenshot({ path: `${OUT}/${view}-${name}.png` });
      const top = (sel) => page.locator(phone ? `.screen[data-role="top"] ${sel}` : sel);
      const tap = (loc) => (phone ? loc.tap() : loc.click());
      await page.goto(BASE + '#/');
      await page.waitForSelector('.nav-bar, .tab-bar, [data-tabbar], .desk-side', { timeout: 60000 });
      const id = await seed(page);
      await page.goto(BASE + `#/orders/${id}`);
      await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').waitFor({ timeout: 30000 });
      await page.waitForTimeout(800);

      // Lock: a phone — the tile of «…»; a PC — the head's button.
      if (phone) {
        await top('button[aria-label="Ещё"]').last().tap();
        const tile = page.locator('.action-tile', { hasText: 'Блокировка' });
        await tile.waitFor({ timeout: 10000 });
        check((await page.locator('.action-tile', { hasText: 'Клиенту' }).count()) === 1, 'phone: «Показать клиенту» stays — a tile of its own');
        await page.waitForTimeout(300);
        await tile.tap();
      } else {
        await page.locator('[data-job-lock-btn]').click();
      }
      await top('[data-job-locked]').waitFor({ timeout: 10000 });
      await page.waitForTimeout(600);
      await shot('1-locked');
      check((await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').count()) === 0, `${view}: locked — no «Добавить позицию»`);
      const said = await page.evaluate(async (oid) => {
        const { db } = await import(window.__url('db/db.ts'));
        const o = await db.orders.get(oid);
        const { setDiscount } = await import(window.__url('services/discount.ts'));
        let refused = '';
        await setDiscount(oid, { pctBp: 1000 }).catch((e) => (refused = e.code ?? e.message));
        const ev = await db.events.where('orderId').equals(oid).toArray();
        return { locked: !!o.locked, refused, logged: ev.some((e) => e.type === 'locked') };
      }, id);
      check(said.locked && said.logged, `${view}: Order.locked written, «Заблокирован» in the history`);
      check(/lock/.test(said.refused), `${view}: a discount refused while locked (${said.refused})`);

      // Unlock — only by the question.
      await tap(top('[data-job-unlock]'));
      const ask = page.locator('.mantine-Modal-content').last();
      await ask.waitFor({ timeout: 10000 });
      await page.waitForTimeout(400);
      await shot('2-unlock-ask');
      check((await top('[data-job-locked]').count()) === 1, `${view}: the question asked — still locked`);
      await tap(ask.getByRole('button', { name: 'Разблокировать' }));
      await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').waitFor({ timeout: 10000 });
      const open = await page.evaluate(async (oid) => !(await (await import(window.__url('db/db.ts'))).db.orders.get(oid)).locked, id);
      check(open && (await top('[data-job-locked]').count()) === 0, `${view}: unlocked — the lines can be added again`);
      await page.waitForTimeout(500);
      await shot('3-unlocked');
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
