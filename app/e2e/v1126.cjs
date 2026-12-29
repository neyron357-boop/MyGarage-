const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.126 (the owner's notes №144–№147): a filled line's card is only read until «⋯» → «Изменить»; the job's money in one block with
 * «Расход»; a booked car's job takes lines, suppliers and the quote; a photo whose address died is shown all the same, never a broken «?».
 * (№148, the history of payments in the PDF — services/owePaper.test.ts.) An invented garage.
 *
 * Usage: the dev server started afresh, then: BASE_URL=http://localhost:5191/ node e2e/v1126.cjs
 *   WHERE=phone|desk  W=390 H=844  SCHEME=light|dark  LANG_UI=ru|en  OUT=<folder>
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = process.env.OUT || path.join(__dirname, '..', 'test-results', 'v1126');
fs.mkdirSync(OUT, { recursive: true });
const desk = process.env.WHERE === 'desk';
const W = Number(process.env.W || (desk ? 1440 : 390));
const H = Number(process.env.H || (desk ? 900 : 844));
const SCHEME = process.env.SCHEME || 'light';
const L = process.env.LANG_UI || 'ru';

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

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what, info) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}${ok || info === undefined ? '' : ' ' + JSON.stringify(info)}`);
    if (!ok) errors.push(what);
  };
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: desk ? 1 : 2, isMobile: !desk, hasTouch: !desk, locale: 'ru-RU', colorScheme: SCHEME });
  await ctx.addInitScript(
    ([s, l]) => {
      localStorage.setItem('mygarage.feedback', '0');
      localStorage.setItem('mygarage.scheme', s);
      localStorage.setItem('mygarage.lang', l);
    },
    [SCHEME, L],
  );
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
  // (a dead address is what this script makes: the browser says so)
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|WebSocket|ERR_FILE_NOT_FOUND/.test(m.text()) && errors.push(`console: ${m.text().slice(0, 200)}`));
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = async (name) => (await wait(450), page.screenshot({ path: `${OUT}/${desk ? 'desk' + W : W}-${SCHEME}-${L}-${name}.png` }));
  const press = (loc) => (desk ? loc.click() : loc.tap());
  const top = (q) => page.locator('.screen[data-role="top"] ' + q + ', .page-shell ' + q).locator('visible=true');
  const open = async (id) => {
    await page.goto(`${BASE}#/orders/${id}`);
    await page.locator('[data-job-earn], [data-line], [data-arrived]').locator('visible=true').first().waitFor({ timeout: 30000 });
    await wait(900);
  };
  const card = page.locator('.mantine-Modal-content.line-sheet');
  const line = (t) => page.locator('.list-row').filter({ has: page.locator('[data-line]'), hasText: t }).locator('visible=true').first();
  try {
    await page.goto(BASE + '#/');
    await wait(1200);
    const ids = await page.evaluate(async () => {
      const { ensureSeed } = await import('/src/services/seed.ts');
      const { checkIn, createOrder } = await import('/src/services/orders.ts');
      const { addItem, updateItem } = await import('/src/services/estimate.ts');
      const { setCover } = await import('/src/services/cover.ts');
      const { db } = await import('/src/db/db.ts');
      await ensureSeed();
      const job = await checkIn({ plate: { emirate: 'DXB', code: 'A', number: '11111' }, make: 'Toyota', model: 'Camry', name: 'Test Customer', phone: '050 111 2233', docLanguage: 'en', complaint: '', arrivedNow: true });
      const sup = 'sup-test';
      await db.suppliers.add({ id: sup, name: 'Star Spares', createdAt: new Date().toISOString() });
      const pads = await addItem(job.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', qty: 2, unitPriceFils: 13_000, vatRateBp: 500, costPriceFils: 10_000, supplierId: sup, partNumber: 'TEST-0001', detail: 'GENUINE' });
      await addItem(job.id, { kind: 'part', block: 'A', titleEn: 'BRAKE FLUID', qty: 1, unitPriceFils: 0, vatRateBp: 500 });
      await addItem(job.id, { kind: 'labor', block: 'A', titleEn: 'BUMPER PAINT', qty: 1, unitPriceFils: 50_000, vatRateBp: 500, costPriceFils: 30_000, outsource: { state: 'todo', supplierId: sup } });
      await updateItem(pads.id, {});
      const c = document.createElement('canvas');
      c.width = 1200;
      c.height = 800;
      const g = c.getContext('2d');
      g.fillStyle = '#3d6b8f';
      g.fillRect(0, 0, 1200, 800);
      const file = new File([await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8))], 'car.jpg', { type: 'image/jpeg' });
      const cover = await setCover(job.vehicleId, file, job.id);
      const booked = await createOrder({ customerId: job.customerId, vehicleId: job.vehicleId, complaint: 'Noise from the front', arrivedNow: false, bookedFor: new Date(Date.now() + 864e5).toISOString() });
      return { job: job.id, pads: pads.id, cover: cover.id, booked: booked.id };
    });

    // ——— №144: filled — read; «⋯» → «Изменить» — a form
    await open(ids.job);
    await press(line('FRONT BRAKE PADS').locator('[data-line]'));
    await card.locator('[data-line-read]').waitFor();
    await wait(500);
    const fields = () => card.locator('input:not([type=file]):visible, textarea:visible, .qty-stepper:visible, .sheet-footer:visible').count();
    check((await fields()) === 0, 'a filled part: nothing in its card can be typed into', await fields());
    const words = (await card.innerText()).replace(/\s+/g, ' ');
    check(['FRONT BRAKE PADS', 'TEST-0001', 'GENUINE', '100.00', '130.00', 'Star Spares'].every((w) => words.toUpperCase().includes(w.toUpperCase())), 'it says all it says as a form', words);
    await shot('1-read');
    await press(card.locator('[data-line-more]'));
    await shot('2-menu');
    await press(page.locator('[data-line-price]'));
    await page.locator('.price-sheet').waitFor();
    check(true, '«Изменить цену»: the prices’ own sheet');
    await wait(500);
    // the next there: the line without a price, not another filled one
    const next = page.locator('.price-sheet [data-line-next], .price-sheet [data-price-next]').first();
    if (await next.count()) console.log('   next enabled:', await next.isEnabled());
    await press(page.locator('.price-sheet .mantine-Modal-close'));
    await page.locator('.price-sheet').waitFor({ state: 'detached' });
    await press(line('FRONT BRAKE PADS').locator('[data-line]'));
    await card.locator('[data-line-read]').waitFor();
    await wait(400);
    await press(card.locator('[data-line-more]'));
    await press(page.locator('[data-line-unlock]'));
    await card.locator('.sheet-footer').waitFor();
    check((await fields()) > 4, '«Изменить»: the fields are back', await fields());
    await shot('3-edit');
    await card.getByLabel(/^(Цена клиенту|Customer price)/i).first().fill('140');
    await press(card.locator('.sheet-footer button'));
    await card.waitFor({ state: 'detached' });
    await wait(700);
    check((await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.items.get(id)).unitPriceFils, ids.pads)) === 14_000, 'the change is kept');
    await press(line('FRONT BRAKE PADS').locator('.price-tap-row'));
    await card.locator('[data-line-read]').waitFor();
    check((await page.locator('.price-sheet').count()) === 0, 'its sum tapped: the card to read, not the price’s field');
    // stepping on to a line still without a price — a form at once; back — read
    await press(card.locator('[data-line-next]'));
    await wait(500);
    check((await card.locator('.sheet-footer').count()) === 1, 'the next line has no price yet: its card is a form');
    await press(card.locator('[data-line-prev]'));
    await wait(500);
    check((await card.locator('[data-line-read]').count()) === 1, 'back on the filled one: read again');
    await press(card.locator('.mantine-Modal-close'));
    await card.waitFor({ state: 'detached' });
    await press(line('BRAKE FLUID').locator('.price-add'));
    await page.locator('.price-sheet').waitFor();
    check(true, '«+ Цена» of a line without one — the prices, as before');
    await wait(500);
    await press(page.locator('.price-sheet .mantine-Modal-close'));
    await page.locator('.price-sheet').waitFor({ state: 'detached' });

    // ——— №145: the total, the cost, the profit
    const earn = page.locator('[data-job-earn]').locator('visible=true').first();
    await earn.scrollIntoViewIfNeeded();
    check(!/\d{2,}\.\d\d/.test(await earn.innerText()), 'the cost and the profit are hidden until tapped', await earn.innerText());
    await shot('4-sums-hidden');
    await press(earn);
    await wait(400);
    // parts 2 × 100 + VAT = 210; outside 300 + VAT = 315; the customer pays 2 × 147 + 525 + the disc skimming that comes with pads 63 = 882
    const said = (await earn.innerText()).replace(/\s+/g, ' ');
    check(/525\.00/.test(said) && /210\.00/.test(said) && /315\.00/.test(said) && /357\.00/.test(said), 'the cost 525.00 (parts 210.00, outside 315.00), the profit 357.00', said);
    const spill = await page.locator('.job-sums').locator('visible=true').first().evaluate((el) => [...el.querySelectorAll('*')].filter((x) => x.getBoundingClientRect().right > el.getBoundingClientRect().right + 1 || x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).display !== 'inline').map((x) => x.className).slice(0, 5));
    check(!spill.length, 'nothing in the block past its edge', spill);
    await shot('5-sums');

    // ——— №147: the photo's addresses die — the viewer and the tile show it all the same
    const kill = () =>
      page.evaluate(async (id) => {
        const m = await import('/src/services/media.ts');
        await Promise.all([m.cardUrl(id), m.mediaUrl(id, true), m.mediaUrl(id, false)]);
        const urls = [m.cachedCardUrl(id), m.cachedMediaUrl(id, true), m.cachedMediaUrl(id, false)];
        urls.forEach((u) => URL.revokeObjectURL(u));
        return urls;
      }, ids.cover);
    const dead = await kill();
    check(dead.every(Boolean), 'three addresses of the photo, all dead');
    const cover = page.locator('button.job-cover').locator('visible=true').first();
    await cover.scrollIntoViewIfNeeded();
    // Watched every frame: a picture that broke never comes on the screen.
    await page.evaluate(() => {
      window.__broken = 0;
      const look = () => {
        for (const im of document.querySelectorAll('.viewer-img')) if (im.complete && !im.naturalWidth) window.__broken++;
        requestAnimationFrame(look);
      };
      look();
    });
    await press(cover);
    await page.waitForFunction(() => document.querySelector('.viewer-img')?.naturalWidth > 0, undefined, { timeout: 8000 }).catch(() => undefined);
    const seen = await page.evaluate(() => ({ w: document.querySelector('.viewer-img')?.naturalWidth, broken: window.__broken }));
    check(seen.w > 0 && !seen.broken, 'the photo opens although its addresses had died; no broken picture on any frame', seen);
    await shot('6-photo');
    await page.keyboard.press('Escape');
    await page.locator('.viewer').waitFor({ state: 'detached' });
    await kill();
    await page.goto(`${BASE}#/`);
    await wait(700);
    await open(ids.job);
    await wait(1200);
    const tiles = await page.evaluate(() => [...document.querySelectorAll('.job-cover .media-pic')].filter((x) => x.getClientRects().length).map((x) => ({ w: x.naturalWidth, on: x.hasAttribute('data-in') })));
    check(tiles.some((x) => x.w > 0 && x.on) && !tiles.some((x) => !x.w && x.on), 'its tile heals too', tiles);

    // ——— №146: booked — lines, suppliers, the quote
    await open(ids.booked);
    await shot('7-booked-empty');
    await press(desk ? top('.add-one').first() : page.locator('.tab-plus[data-add-line]').first());
    const quick = page.locator('.mantine-Modal-content').filter({ has: page.locator('.qa-field') });
    await quick.waitFor();
    await quick.locator('.qa-field input').fill('Oil filter');
    await quick.locator('.qa-field input').press('Enter');
    await quick.locator('.qa-added-name').first().waitFor();
    await press(quick.locator('.mantine-Modal-close'));
    await quick.waitFor({ state: 'detached' });
    await line('OIL FILTER').waitFor();
    check(true, 'a booked car: a line is added');
    const stage = () => page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.orders.get(id)).stage, ids.booked);
    check((await stage()) === 'booked', 'it stays booked', await stage());
    check((await page.locator('[data-to-client]').locator('visible=true').count()) === 0, 'no price yet: nothing to send');
    await press(top('button').filter({ hasText: /^(Поставщики|Suppliers)$/ }).first());
    await page.locator('.mantine-Modal-content').locator('visible=true').first().waitFor();
    await shot('8-booked-suppliers');
    await press(page.locator('.mantine-Modal-close').locator('visible=true').first());
    await wait(600);
    await page.evaluate(async (id) => {
      const { db } = await import('/src/db/db.ts');
      const { updateItem } = await import('/src/services/estimate.ts');
      for (const i of await db.items.where('orderId').equals(id).toArray()) await updateItem(i.id, { unitPriceFils: 5_000, ...(i.kind === 'part' ? { costPriceFils: 3_000 } : {}) });
    }, ids.booked);
    await page.locator('[data-to-client]').locator('visible=true').first().waitFor({ timeout: 5000 }).catch(() => undefined);
    check((await page.locator('[data-to-client]').locator('visible=true').count()) === 1 && (await page.locator('[data-arrived]').locator('visible=true').count()) === 1, 'priced: «Клиенту» beside «Приехал»');
    await shot('9-booked');
    // the board says the lines' state — and when the car comes
    if (!desk) {
      await page.goto(`${BASE}#/`);
      await page.locator('.board-tabs, [role="tablist"]').first().waitFor();
      await wait(800);
    }
    await page.evaluate(async (id) => {
      const { sendVersion } = await import('/src/services/estimate.ts');
      await sendVersion(id, { via: 'whatsapp' });
    }, ids.booked);
    await open(ids.booked);
    const agree = page.locator('[data-agree-waiting]').locator('visible=true').first();
    await agree.waitFor();
    check((await stage()) === 'booked', 'the quote sent: still booked, «Согласен» beside «Приехал»', await stage());
    const cut = await page.locator('[data-agree-waiting], [data-arrived]').locator('visible=true').evaluateAll((l) => l.filter((e) => [e, ...e.querySelectorAll('*')].some((x) => x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).overflow === 'hidden')).length);
    check(cut === 0, 'both whole', cut);
    await shot('10-booked-sent');
    await press(agree);
    await wait(900);
    const after = await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.items.where('orderId').equals(id).toArray()).map((i) => i.approvalState), ids.booked);
    check(after.every((x) => x === 'approved') && (await stage()) === 'booked', 'agreed before it came: the lines agreed, the car still booked', [after, await stage()]);
    check((await page.locator('body').innerText()).match(/Ждём машину|Waiting for the car|Car to come|Expected/i) !== null, 'agreed — it is the car we wait for, not «В работе»');
    await shot('11-booked-agreed');
    if (desk) {
      // the board's job, a narrow column: the total above, the two under it, the line between them across
      await page.goto(`${BASE}#/`);
      const row = page.locator(`.dsplit-row[data-row="${ids.job}"]`);
      await row.click();
      await page.locator(`[data-job-panel="${ids.job}"] [data-job-earn]`).waitFor();
      await page.locator('[data-job-panel] [data-job-earn]').scrollIntoViewIfNeeded();
      await shot('12-board-panel');
      await open(ids.booked);
    }
    await press(page.locator('[data-arrived]').locator('visible=true').first());
    await wait(900);
    check((await stage()) !== 'booked', '«Приехал» — on with its lines', await stage());
  } catch (e) {
    errors.push(e.message);
    await page.screenshot({ path: `${OUT}/fail-${desk ? 'desk' : W}.png` }).catch(() => undefined);
    console.log('FAIL', e.message.slice(0, 600));
  }
  await browser.close();
  console.log(errors.length ? `\n${errors.length} problems:\n${errors.join('\n')}` : '\nall good');
  process.exit(errors.length ? 1 : 0);
})();
