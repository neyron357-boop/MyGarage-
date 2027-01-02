const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.134: the ready quote on every job whose suppliers were asked (not only a request's), and a part's rough price out of the garage's
 * history: shown, never written, never let out to the customer until taken. Everything is made up; nothing is sent.
 *
 * Usage: BASE_URL=http://localhost:5181/ node e2e/v1134.cjs   WHERE=phone|desk  SCHEME=light|dark  LANG_UI=ru|en  OUT=<folder>
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = process.env.OUT || path.join(__dirname, '..', 'test-results', 'v1134');
fs.mkdirSync(OUT, { recursive: true });
const desk = process.env.WHERE === 'desk';
const SCHEME = process.env.SCHEME || 'light';
const L = process.env.LANG_UI || 'ru';

async function launch() {
  for (const channel of [undefined, 'chrome', 'msedge']) {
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
  const ctx = await browser.newContext({ viewport: desk ? { width: 1440, height: 900 } : { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: !desk, hasTouch: !desk, locale: 'ru-RU', colorScheme: SCHEME });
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
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text()) && errors.push(`console: ${m.text().slice(0, 200)}`));
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (name) => page.screenshot({ path: `${OUT}/${desk ? 'desk' : 'phone'}-${SCHEME}-${L}-${name}.png` });
  const press = (loc) => (desk ? loc.click() : loc.tap());
  const until = async (fn) => {
    for (let k = 0; k < 50; k++) {
      if (await fn()) return true;
      await wait(200);
    }
    return false;
  };
  const text = async (loc) => (await loc.allInnerTexts()).join(' | ').replace(/\u00a0/g, ' ');
  try {
    await page.goto(BASE + '#/');
    await wait(1200);
    const ids = await page.evaluate(async () => {
      const { ensureSeed } = await import('/src/services/seed.ts');
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const { recordLinkAsk } = await import('/src/services/waAsk.ts');
      const { db, uid } = await import('/src/db/db.ts');
      await ensureSeed();
      const car = (number, model) => checkIn({ plate: { emirate: 'DXB', code: 'B', number }, make: 'Honda', model, year: 2013, docLanguage: 'en', complaint: 'Noise', arrivedNow: true, name: 'Test', phone: '' });
      // what the garage sold before: the pads twice for this model, about 270; the arm once for another model — too little to say
      for (const [n, model, titleEn, price] of [['70001', 'Civic', 'FRONT BRAKE PADS', 27000], ['70002', 'Civic', 'FRONT BRAKE PADS', 28000], ['70003', 'City', 'FRONT LOWER ARM', 40000]]) {
        const o = await car(n, model);
        const i = await addItem(o.id, { kind: 'part', block: 'A', titleEn, unitPriceFils: price });
        // (agreed: a draft's price is nobody's yet)
        await db.items.update(i.id, { approvalState: 'approved' });
      }
      const o = await car('70707', 'Civic');
      const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS' });
      const arm = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT LOWER ARM' });
      const sup = uid();
      await db.suppliers.add({ id: sup, name: 'Test Parts', phone: '+971500000001' });
      await recordLinkAsk(o.id, sup, [pads, arm], '1. FRONT BRAKE PADS\n2. FRONT LOWER ARM');
      const labour = (await db.items.where('orderId').equals(o.id).toArray()).find((i) => i.kind === 'labor');
      return { job: o.id, pads: pads.id, arm: arm.id, sup, labour: labour?.id };
    });
    const item = (id) => page.evaluate(async (x) => (await (await import('/src/db/db.ts')).db.items.get(x)), id);
    await page.goto(BASE + `#/orders/${ids.job}`);
    // (v1.152: on the pill while it says nothing else; v1.166, №9: beside «Ждём» / «Спросить» — only in «+ Цена»: one mark a line)
    const rough = page.locator('[data-rough]:visible');
    const padsRow = page.locator('.job-lines .list-row:visible').filter({ hasText: 'PADS' }).first();
    check(await until(async () => (await padsRow.locator('.price-add').count()) === 1) && (await rough.count()) === 0, 'the pads: their pill alone, no second mark', await text(padsRow));
    const was = await item(ids.pads);
    check(!was.unitPriceFils && was.costPriceFils === undefined, 'nothing written on the line', was);
    check((await page.locator('[data-autopilot]').count()) === 0, 'no step row over the lines (v1.152)');
    check((await page.locator('[data-to-client]:visible').count()) === 0, 'cannot go to the customer with a rough price');
    await wait(500);
    await shot('1-rough');

    // the arm answered by the supplier: the whole sum can be said, about
    await page.evaluate(async (x) => {
      const { updateItem } = await import('/src/services/estimate.ts');
      await updateItem(x.arm, { costPriceFils: 30000, supplierId: x.sup, unitPriceFils: 40500, costBy: { offer: 'x', fils: 30000, price: 40500, who: 'Test Parts' } });
      if (x.labour) await updateItem(x.labour, { unitPriceFils: 20000 });
    }, ids);
    const list = page.locator('[data-job-sums]:visible, [data-job-total]:visible').first();
    check(await until(async () => /≈ [\d,]+/.test(await text(list))), 'about what the quote will be — under the total (v1.152)', await text(list));
    await shot('2-about');

    // taken by a tap: the customer's price; what it costs the garage stays unknown
    await press(padsRow.locator('.price-add'));
    const byHand = page.locator('[data-pill-price]:visible');
    if (await until(async () => (await byHand.count()) > 0).catch(() => false)) await press(byHand);
    const take = page.locator('[data-rough-take]:visible');
    await take.waitFor();
    await wait(700);
    check((await take.innerText()).includes('≈'), 'the rough price in «+ Цена»', await text(take));
    await press(take);
    await shot('3-sheet');
    await press(page.locator('.mantine-Modal-content:visible .sheet-footer button').last());
    check(await until(async () => (await item(ids.pads)).unitPriceFils > 0), 'taken — a price now');
    const now = await item(ids.pads);
    check(now.unitPriceFils % 500 === 0 && now.costPriceFils === undefined && !now.supplierId, 'no cost made up', now);
    check(await until(async () => (await page.locator('[data-to-client]:visible').count()) === 1), 'the quote is ready — «Клиенту · сумма»');
    check((await rough.count()) === 0, 'no rough price left');
    check((await page.locator('[data-labour-pin]:visible').count()) === 1, 'the quote has no labour — its place under the lines says so (v1.152)');
    await wait(800);
    await shot('4-ready');
    await press(page.locator('[data-to-client]:visible'));
    await wait(1200);
    const sent = await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.versions.where('orderId').equals(id).count()), ids.job);
    check(sent === 0, 'a tap opens the quote — it has not gone', sent);
    await shot('5-send');
    check((await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, 'nothing wider than the screen');
  } catch (e) {
    errors.push(String(e));
    await shot('error').catch(() => undefined);
  }
  await browser.close();
  console.log(errors.length ? `\nFAILED ${errors.length}\n${errors.join('\n')}` : '\nall ok');
  process.exit(errors.length ? 1 : 0);
})();
