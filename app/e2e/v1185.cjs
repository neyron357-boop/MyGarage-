const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.18.5 — the stress audit of 30/11, block В: the customer's answer and «Готово» (a phone 390×844 with touch and a PC 1440×900;
 * every name and number is made up):
 * - В3: a new price of an agreed line asks «Клиент согласен лично» / «Отправить клиенту»; the second — a draft again;
 * - В9: lines agreed and one added — «Клиенту · …» (v1.51: the whole quote's total — every quote is the whole job);
 * - В7: the round ✓ — the first tap only turns into «Согласен лично · N»;
 * - В4: «Дублировать» opens with nothing picked; the original then says «… — также в копии №…»;
 * - В6: «Выписать инвойс?» lists the lines;
 * - В5: «Согласен» in a line's sheet — «Согласовано: … · Отменить».
 * Screenshots — test-results/v1185/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5181/ node e2e/v1185.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1185');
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

async function seed(page) {
  await page.goto(BASE + '#/');
  await page.waitForTimeout(800);
  await page.evaluate(async () => (await import('/src/services/demo.ts')).loadDemoData());
  return page.evaluate(async () => {
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem, sendVersion } = await import('/src/services/estimate.ts');
    const { approveAll, syncStage } = await import('/src/services/flow.ts');
    const car = (code, number, make, model, name) => checkIn({ plate: { emirate: 'DXB', code, number }, make, model, name, phone: '050 888 ' + number.slice(1), docLanguage: 'en', complaint: 'Check', arrivedNow: true });
    const a = await car('E', '91101', 'Honda', 'Civic', 'Basel Test');
    const ac = await addItem(a.id, { kind: 'labor', block: 'A', titleEn: 'AC SERVICE', unitPriceFils: 20000 });
    await approveAll(a.id);
    await addItem(a.id, { kind: 'labor', block: 'A', titleEn: 'WHEEL ALIGNMENT', unitPriceFils: 10000 });
    await syncStage(a.id);
    const p = await car('F', '91202', 'Kia', 'Sportage', 'Dana Test');
    await addItem(p.id, { kind: 'labor', block: 'A', titleEn: 'OIL CHANGE', unitPriceFils: 15000 });
    await addItem(p.id, { kind: 'labor', block: 'A', titleEn: 'BRAKE CHECK', unitPriceFils: 5000 });
    const w = await car('G', '91303', 'Mazda', 'CX-3', 'Ziad Test');
    await addItem(w.id, { kind: 'labor', block: 'A', titleEn: 'SPARK PLUGS REPLACEMENT', unitPriceFils: 12000 });
    await addItem(w.id, { kind: 'labor', block: 'A', titleEn: 'THROTTLE CLEANING', unitPriceFils: 8000 });
    await approveAll(w.id);
    const q = await car('H', '91404', 'Ford', 'Edge', 'Lina Test');
    await addItem(q.id, { kind: 'labor', block: 'A', titleEn: 'GEARBOX SERVICE', unitPriceFils: 40000 });
    await sendVersion(q.id, { via: 'whatsapp' });
    await syncStage(q.id);
    return { a: a.id, ac: ac.id, p: p.id, w: w.id, q: q.id };
  });
}

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    for (const view of ['phone', 'pc']) {
      const phone = view === 'phone';
      const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true } : { viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
      await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${view} page: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`${view} console: ${m.text()}`));
      const shot = (name) => page.screenshot({ path: `${OUT}/${view}-${name}.png` });
      const top = (sel) => page.locator(phone ? `.screen[data-role="top"] ${sel}` : sel);
      const sheet = () => page.locator('.mantine-Modal-content').last();
      const tap = (loc) => (phone ? loc.tap() : loc.click());
      const s = await seed(page);
      const openJob = async (id) => {
        await page.goto(BASE + `#/orders/${id}`);
        await page.reload();
        await top('.list-row').first().waitFor({ timeout: 30000 });
        await page.waitForTimeout(600);
      };
      const state = (id) => page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.items.get(id)).approvalState, id);

      // В9 + В3
      await openJob(s.a);
      const go = page.locator('[data-to-client]').last();
      check(/Клиенту · 315\.00/.test(await go.innerText()), `${view} В9: «${(await go.innerText()).replace(/\s+/g, ' ')}» — the whole quote (v1.51)`);
      await tap(top('.list-row').filter({ hasText: 'AC SERVICE' }).first());
      await sheet().waitFor();
      await tap(sheet().getByRole('button', { name: 'Изменить цену' }));
      await sheet().getByLabel('Изменить цену').fill('250');
      await tap(sheet().locator('[data-reprice-save]'));
      await sheet().locator('[data-reprice-ask]').waitFor({ timeout: 5000 });
      check(true, `${view} В3: the new price asks who agrees`);
      await shot('01-reprice-ask');
      await tap(sheet().locator('[data-reprice-send]'));
      await page.waitForTimeout(900);
      check((await state(s.ac)) === 'draft', `${view} В3: «Отправить клиенту» — a draft again`);

      // В7 + В4
      await openJob(s.p);
      await tap(page.locator('[data-agreed-in-person]').last());
      await page.waitForTimeout(400);
      const sure = page.locator('[data-agreed-in-person-sure]').last();
      check((await sure.count()) === 1 && /Согласен устно · 2/.test(await sure.innerText()), `${view} В7: the first tap — «Согласен лично · 2», nothing agreed yet`);
      const agreedYet = await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.items.where('orderId').equals(id).toArray()).some((i) => i.approvalState === 'approved'), s.p);
      check(!agreedYet, `${view} В7: nothing agreed by one tap`);
      await shot('02-agree-two-taps');
      if (phone) {
        await tap(page.locator('.screen[data-role="top"] .nav-bar .mantine-ActionIcon-root').last());
        await page.getByRole('dialog').getByRole('button', { name: 'Дублировать' }).click();
      } else {
        // (a PC keeps the rare ones folded: «Ещё · N»)
        await page.locator('[data-tiles-more]:visible').first().click();
        await page.locator('.action-tile:visible', { hasText: 'Дублировать' }).first().click();
      }
      await page.locator('[data-job-copy]').waitFor();
      await page.waitForTimeout(400);
      check((await page.locator('[data-copy-line] [data-on]').count()) === 0, `${view} В4: nothing picked when the copy sheet opens`);
      await shot('03-copy-empty');
      await tap(page.locator('[data-copy-line]').first());
      await tap(page.locator('[data-job-copy]').getByRole('button', { name: /Создать копию/ }));
      await page.waitForTimeout(1500);
      await openJob(s.p);
      const also = top('[data-also-in-copy]');
      check((await also.count()) === 1 && /OIL CHANGE — также в копии №/.test(await also.innerText()), `${view} В4: «${(await also.count()) ? await also.innerText() : '—'}»`);
      await shot('04-also-in-copy');

      // В6
      await openJob(s.w);
      await tap(page.getByRole('button', { name: /^Готово ·/ }).last());
      await sheet().waitFor();
      await page.waitForTimeout(400);
      const lines = await sheet().locator('[data-invoice-lines]').innerText();
      check(/SPARK PLUGS REPLACEMENT/.test(lines) && /THROTTLE CLEANING/.test(lines), `${view} В6: «Выписать инвойс?» lists the lines`);
      await shot('05-invoice-lines');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);

      // В5
      await openJob(s.q);
      await tap(top('.list-row').filter({ hasText: 'GEARBOX SERVICE' }).first());
      await sheet().waitFor();
      await tap(sheet().getByRole('button', { name: 'Согласен', exact: true }));
      await page.waitForTimeout(800);
      const toast = page.locator('.mantine-Notification-root', { hasText: 'Согласовано: GEARBOX SERVICE' });
      check((await toast.count()) > 0, `${view} В5: «Согласовано: GEARBOX SERVICE · Отменить»`);
      await toast.getByRole('button', { name: 'Отменить' }).click();
      await page.waitForTimeout(900);
      const back = await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.items.where('orderId').equals(id).toArray()).map((i) => i.approvalState), s.q);
      check(!back.includes('approved'), `${view} В5: «Отменить» takes the yes back (${back})`);
      await ctx.close();
    }
  } catch (e) {
    errors.push(String(e && e.stack ? e.stack : e));
  }
  await browser.close();
  if (errors.length) {
    console.log('ERRORS:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('v1.18.5 e2e: all ok');
})();
