const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.44 — the part's card on one screen (the owner: «занимает слишком много вертикального пространства, требует постоянной
 * прокрутки… разместить всю карточку в пределах одного экрана смартфона, сохранив существующую функциональность»). A phone
 * 390×844 with touch, light and dark; every name made up:
 * - a part (two of it, a supplier, its number, a description), a part with two offers, a labour, a service done outside —
 *   each card whole in sight: nothing to scroll, «Сохранить» on the screen;
 * - the title names the sheet alone; «Удалить» by its × in the header; the cost and the price fields level;
 * - what folded keeps working: VAT (its pill — «Без» — the totals without VAT), the discount (10 % — the pill says «−10 %»),
 *   the warranty (its chip says «6 мес»; another — «3 мес», the description follows), the catalogues (a tile — their row),
 *   «Не подтв.» (a tile — on), the offers («＋ Вариант» — the form; «Клиенту» — the options' message);
 * - saved: the description, no VAT, 10 % off, not confirmed — in the data;
 * - «Удалить» from the header: the line gone, «Отменить» brings it back;
 * - a PC (1440×900): the sheet in its window, the header's tools there too.
 * Screenshots — test-results/v144/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5173/ node e2e/v144.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v144');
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

async function makeJob(page) {
  return page.evaluate(async () => {
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem, updateItem } = await import('/src/services/estimate.ts');
    const { updateVehicle } = await import('/src/services/customers.ts');
    const { db, uid } = await import('/src/db/db.ts');
    const o = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: String(30000 + Math.floor(Math.random() * 60000)) }, make: 'Honda', model: 'Civic', name: 'Card Test', phone: '', docLanguage: 'en', complaint: 'Brakes', arrivedNow: true });
    await updateVehicle(o.vehicleId, { year: 2008, vin: 'JHMFD16408S200000' });
    const sup = [];
    for (const n of ['MADE UP SPARES ONE', 'MADE UP SPARES TWO', 'MADE UP SPARES THREE']) {
      const id = uid();
      await db.suppliers.put({ id, name: n, phone: '+97150' + Math.floor(1000000 + Math.random() * 8000000), makes: ['Honda'], createdAt: new Date().toISOString() });
      sup.push(id);
    }
    const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', unitPriceFils: 30000, costPriceFils: 22000, qty: 2, supplierId: sup[0], partNumber: '45022-SNA-A01', detail: 'ORIGINAL · WARRANTY 6 MONTHS' });
    const lamp = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'HEADLIGHT LH', unitPriceFils: 90000, costPriceFils: 70000 });
    await updateItem(lamp.id, { offers: [{ id: uid(), kind: 'oem', costFils: 70000, supplierId: sup[1], days: 1 }, { id: uid(), kind: 'aftermarket', costFils: 32000, supplierId: sup[2], days: 0 }] });
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'WHEEL ALIGNMENT', unitPriceFils: 10000 });
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'BUMPER PAINT', unitPriceFils: 50000, costPriceFils: 30000, outsource: { state: 'todo' } });
    return { id: o.id, pads: pads.id };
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
    for (const scheme of ['light', 'dark']) {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true, colorScheme: scheme });
      await ctx.addInitScript((s) => {
        localStorage.setItem('mygarage.feedback', '0');
        localStorage.setItem('mygarage.scheme', s);
      }, scheme);
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket/.test(m.text()) && errors.push(`console: ${m.text()}`));
      const shot = (name) => page.screenshot({ path: `${OUT}/${scheme}-${name}.png` });
      const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
      const sheet = () => page.locator('.mantine-Modal-content.line-sheet');
      const settle = (ms) => page.waitForTimeout(ms);
      await page.goto(BASE + '#/');
      await settle(1200);
      const job = await makeJob(page);
      await page.goto(BASE + `#/orders/${job.id}`);
      await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().waitFor({ timeout: 30000 });
      await settle(1000);
      let openedOn = '';
      const open = async (name) => {
        await top('.list-row').filter({ hasText: name }).first().locator('.body, .title').first().click();
        await sheet().waitFor({ timeout: 10000 });
        await settle(800);
        openedOn = await page.evaluate(() => document.activeElement?.className ?? '');
        // v1.126 (№144): a filled line opens to be read — its form by «⋯» → «Изменить»
        if (await sheet().locator('[data-line-read]').count()) {
          await sheet().locator('[data-line-more]').click();
          await page.locator('[data-line-unlock]').click();
          await settle(600);
        }
      };
      const close = async () => {
        await page.keyboard.press('Escape');
        await sheet().waitFor({ state: 'detached', timeout: 10000 }).catch(() => undefined);
        await settle(600);
      };
      /** The card in sight whole: its body does not scroll, «Сохранить» on the screen. */
      const fits = async (what) => {
        const m = await page.evaluate(() => {
          const c = document.querySelector('.mantine-Modal-content.line-sheet');
          const body = c.querySelector('.mantine-Modal-body');
          const r = c.getBoundingClientRect();
          const save = [...c.querySelectorAll('.sheet-footer button')].pop()?.getBoundingClientRect();
          return { top: Math.round(r.top), h: Math.round(r.height), scroll: c.scrollHeight - c.clientHeight, bodyScroll: body.scrollHeight - body.clientHeight, save: save ? Math.round(save.bottom) : -1, vh: innerHeight };
        });
        check(m.top >= 0 && m.scroll <= 1 && m.bodyScroll <= 1 && m.save > 0 && m.save <= m.vh, `${scheme}: ${what} — whole on the screen (${JSON.stringify(m)})`);
      };

      // ---- the part: two of it, a supplier, its number, its description
      await open('FRONT BRAKE PADS');
      await fits('the part');
      await shot('01-part');
      const head = await page.evaluate(() => {
        const c = document.querySelector('.mantine-Modal-content.line-sheet');
        const h = c.querySelector(':scope > .mantine-Modal-header');
        const x = h.querySelector('.mantine-Modal-close').getBoundingClientRect();
        // the line-items rework (18/12): «В корзину» inside a «⋯» by the × — not a round button beside it; the card opens on its title
        const del = h.querySelector('.sheet-head-tools [data-line-more]')?.getBoundingClientRect();
        return { focus: document.activeElement?.className ?? '', title: h.querySelector('.mantine-Modal-title').textContent, del: del ? { right: del.right, top: del.top } : null, x: { left: x.left, right: x.right, top: x.top }, edge: c.getBoundingClientRect().right };
      });
      check(head.title === 'Запчасть', `${scheme}: the title names the sheet alone («${head.title}»)`);
      check(!!head.del && head.x.left - head.del.right <= 16 && head.edge - head.x.right <= 24 && Math.abs(head.del.top - head.x.top) <= 2, `${scheme}: «⋯» (with «В корзину») by the × at the header's end (${JSON.stringify(head)})`);
      check(/sheet-title-focus/.test(openedOn), `${scheme}: the card opens on its title, not on a button (${openedOn})`);
      const level = await page.evaluate(() => {
        const ys = [...document.querySelectorAll('.line-sheet .line-sum-field .mantine-Input-input')].map((i) => Math.round(i.getBoundingClientRect().top));
        return ys;
      });
      check(level.length === 2 && level[0] === level[1], `${scheme}: the cost and the price fields level (${level.join(', ')})`);
      // «за шт.» one unit — a non-breaking space (v1.95: never «за» on one line, «шт.» on the next)
      check(/за\sшт/.test(await sheet().locator('.line-sum-cell[data-sum="cost"] .line-sum-label').innerText()), `${scheme}: two of it — «за шт.» under the column's name`);
      // VAT: its pill, the three ways under it
      const vat = sheet().locator('[data-line-vat]');
      check((await vat.innerText()).trim() === 'VAT +5 %', `${scheme}: the VAT pill says how («${(await vat.innerText()).trim()}»)`);
      await vat.tap();
      await settle(350);
      await sheet().getByText('Без VAT', { exact: true }).tap();
      await settle(300);
      check((await vat.innerText()).trim() === 'Без VAT', `${scheme}: «Без» — the pill says it`);
      // (the total rolls to its new figure)
      await sheet().locator('.line-sum-cell[data-sum="total"]').filter({ hasText: '600.00' }).waitFor({ timeout: 3000 }).catch(() => undefined);
      const noVat = await sheet().locator('.line-sum-cell[data-sum="total"]').innerText();
      check(/600\.00/.test(noVat) && /без VAT/.test(noVat), `${scheme}: the totals without VAT (2 × 300.00: ${noVat.replace(/\s+/g, ' ')})`);
      await vat.tap();
      await settle(300);
      // the discount
      const off = sheet().locator('[data-line-off-open]');
      await off.tap();
      await settle(350);
      await sheet().locator('.line-off-chips .chip').filter({ hasText: /^10 %$/ }).tap();
      await settle(300);
      check((await off.innerText()).trim() === '−10 %' && (await off.getAttribute('data-active')) === 'true', `${scheme}: 10 % off — the pill says «${(await off.innerText()).trim()}»`);
      await off.tap();
      await settle(300);
      // the warranty
      const w = sheet().locator('[data-detail-warranty]');
      check(/6 мес/.test(await w.innerText()), `${scheme}: the warranty chip says the one picked («${(await w.innerText()).trim()}»)`);
      await w.tap();
      await settle(350);
      await shot('02-part-warranty');
      await sheet().locator('[data-detail-chip="w3"]').tap();
      await settle(350);
      check(/3 мес/.test(await w.innerText()) && (await w.getAttribute('aria-expanded')) === 'false', `${scheme}: another warranty — the chip says it, its row folded`);
      const words = await sheet().locator('[data-detail-input]').inputValue();
      check(/ORIGINAL/.test(words) && /WARRANTY 3 MONTHS/.test(words) && !/6 MONTHS/.test(words), `${scheme}: the description follows («${words}»)`);
      // the description's whole words in sight (it was cut at the field's end)
      const cut = await sheet().locator('[data-detail-input]').evaluate((el) => el.scrollHeight - el.clientHeight);
      check(cut <= 1, `${scheme}: the description not cut (${cut})`);
      // the catalogues: a tile, their row under the tiles
      await sheet().locator('[data-line-tool="catalogs"]').tap();
      await settle(400);
      check((await sheet().locator('[data-vin-catalogs] a[data-catalog]').count()) === 2 && (await sheet().locator('[data-line-tool="catalogs"]').getAttribute('data-on')) === 'true', `${scheme}: «Каталоги» — their row`);
      await shot('03-part-catalogues');
      await sheet().locator('[data-line-tool="catalogs"]').tap();
      await settle(300);
      // into the archive: a tile (v1.72 — was «Не подтв.»)
      await sheet().locator('[data-line-tool="archive"]').tap();
      await settle(300);
      check((await sheet().locator('[data-line-tool="archive"]').getAttribute('data-on')) === 'true', `${scheme}: «В архив» — on`);
      await shot('04-part-changed');
      await sheet().getByRole('button', { name: 'Сохранить' }).last().tap();
      await sheet().waitFor({ state: 'detached', timeout: 10000 }).catch(() => undefined);
      await settle(800);
      const saved = await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.items.get(id)), job.pads);
      check(saved.detail === words && saved.vatRateBp === 0 && saved.lineOff?.pctBp === 1000 && saved.unconfirmed === true && saved.qty === 2, `${scheme}: saved — ${JSON.stringify({ detail: saved.detail, vat: saved.vatRateBp, off: saved.lineOff, unconfirmed: saved.unconfirmed, qty: saved.qty })}`);

      // ---- the part with two offers
      await open('HEADLIGHT LH');
      await fits('the part with its offers open');
      await shot('05-offers');
      // v1.93: the offers — a screen of their own, opened by their tile
      await sheet().locator('[data-line-tool="offers"]').tap();
      const offersScreen = page.locator('.mantine-Modal-content.offers-screen');
      await offersScreen.waitFor({ timeout: 8000 });
      await settle(400);
      check((await offersScreen.locator('[data-offer-row]').count()) === 2, `${scheme}: the two offers in their table`);
      const send = offersScreen.locator('[data-offers-send]');
      check((await send.getAttribute('aria-label')) === 'Варианты клиенту' && (await send.isVisible()), `${scheme}: «Клиенту» in the strip, first in sight`);
      await offersScreen.locator('.line-offer-add').first().tap();
      await settle(400);
      check(await offersScreen.getByLabel('Закупка варианта').isVisible(), `${scheme}: «＋ Вариант» — its form`);
      await offersScreen.locator('.line-offer-add').first().tap();
      await settle(300);
      await send.tap();
      await page.getByRole('dialog').filter({ hasText: /HEADLIGHT/ }).last().waitFor({ timeout: 8000 }).catch(() => undefined);
      await settle(600);
      const said = await page.locator('.mantine-Modal-content').last().innerText();
      check(/Отправить клиенту/.test(said), `${scheme}: «Клиенту» — the options' message to send (${said.replace(/\s+/g, ' ').slice(0, 160)})`);
      await shot('06-offers-send');
      await page.keyboard.press('Escape');
      await settle(600);
      await close();

      // ---- the labour; the service done outside
      await open('WHEEL ALIGNMENT');
      await fits('the labour');
      await shot('07-labour');
      await close();
      await open('BUMPER PAINT');
      await fits('the service done outside');
      await shot('08-service');
      // «В корзину» from the header's «⋯»: gone, «Отменить» brings it back
      await sheet().locator('[data-line-more]').tap();
      await page.locator('[data-line-delete]').tap();
      await sheet().waitFor({ state: 'detached', timeout: 10000 }).catch(() => undefined);
      await settle(600);
      check((await top('.list-row').filter({ hasText: 'BUMPER PAINT' }).count()) === 0, `${scheme}: «Удалить» from the header — the line gone`);
      await page.getByRole('button', { name: 'Отменить' }).last().tap();
      await settle(900);
      check((await top('.list-row').filter({ hasText: 'BUMPER PAINT' }).count()) === 1, `${scheme}: «Отменить» — it is back`);
      await ctx.close();
    }

    // ---- a PC: the sheet in its window, the header's tools there too
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`pc page: ${e.message}`));
    await page.goto(BASE + '#/');
    await page.waitForTimeout(1500);
    const job = await makeJob(page);
    await page.goto(BASE + `#/orders/${job.id}`);
    await page.locator('.list-row').filter({ hasText: 'FRONT BRAKE PADS' }).first().waitFor({ timeout: 30000 });
    await page.waitForTimeout(800);
    await page.locator('.list-row').filter({ hasText: 'FRONT BRAKE PADS' }).first().locator('.body, .title').first().click({ position: { x: 24, y: 8 } });
    await page.locator('.mantine-Modal-content.line-sheet').waitFor({ timeout: 10000 });
    await page.waitForTimeout(800);
    const pc = await page.evaluate(() => {
      const c = document.querySelector('.mantine-Modal-content.line-sheet');
      const r = c.getBoundingClientRect();
      return { w: Math.round(r.width), top: Math.round(r.top), bottom: Math.round(r.bottom), vh: innerHeight, del: !!c.querySelector('.mantine-Modal-header .sheet-head-tools [data-line-more]') };
    });
    check(pc.del && pc.top >= 0 && pc.bottom <= pc.vh, `PC: the sheet in its window, «⋯» (with «В корзину») in its header (${JSON.stringify(pc)})`);
    await page.screenshot({ path: `${OUT}/pc-01-part.png` });
    await ctx.close();
  } catch (e) {
    errors.push(String(e && e.stack ? e.stack : e));
  }
  await browser.close();
  if (errors.length) {
    console.log('ERRORS:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('v1.44 e2e: all ok');
})();
