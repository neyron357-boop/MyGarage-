const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.85 — the owner: «очень глубоко изучить цены за оплаты труда… создай умную систему выставления цен оплаты труда… чтобы приложение
 * и ИИ сами вставляли умные цены, которых редко потом пришлось бы менять». Every name, number and price made up; the AI is played here.
 * An iPhone 12 (390×844, touch) and a PC 1440×900, light and dark (DARK=1):
 * - front pads and brake fluid on a pickup — 200, the fluid «уже снято»; an engine mount too — «заодно»;
 * - a part the list does not know — the AI's word beside, its mark on the price, its card with «Отменить»;
 * - «+ Цена» of the labour charge — how it was counted, and what was charged for this work before;
 * - a labour line that says the work itself — priced with no parts on the job;
 * - «Настройки → Оплата труда» — four kinds of car in columns, a price two newest jobs moved, the owner's own in the sheet.
 * Screenshots — test-results/v185/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5173/ node e2e/v185.cjs
 */
const BASE = process.env.BASE_URL || process.argv[2] || 'http://localhost:5173/';
const DARK = process.env.DARK === '1';
const OUT = path.join(__dirname, '..', 'test-results', 'v185');
fs.mkdirSync(OUT, { recursive: true });
const shotName = (n) => path.join(OUT, `${n}${DARK ? '-dark' : ''}.png`);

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

/** Three earlier pickups with front pads (200, 200, 250), two sedans invoiced lately at 200 for pads — and the job itself. */
async function seed(page) {
  return page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { createCustomer, createVehicle } = await import('/src/services/customers.ts');
    const { createOrder } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { setAiTransport } = await import('/src/services/ai.ts');
    setAiTransport(async (path, body) => (path === 'labour-price' ? { lines: body.names.map((name) => ({ name, aed: 180, sure: 0.9 })) } : {}));
    const n = () => String(10000 + Math.floor(Math.random() * 80000));
    const c = await createCustomer({ name: 'V185 Karim', phone: '', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    const job = async (make, model) => {
      const car = await createVehicle(c.id, { plate: { emirate: 'DXB', code: 'S', number: n() }, make, model });
      return createOrder({ customerId: c.id, vehicleId: car.id, complaint: 'Noise', arrivedNow: true });
    };
    for (const [model, net] of [['Hilux', 20000], ['L200', 20000], ['Prado', 25000]]) {
      const o = await job(model === 'L200' ? 'Mitsubishi' : 'Toyota', model);
      await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Front brake pads' });
      await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Labour charges', unitPriceFils: net });
    }
    for (const k of [1, 2]) {
      const o = await job('Toyota', 'Corolla');
      const line = (kind, description, net) => ({ kind, description, qty: 1, unit: 'pcs', unitPriceFils: net, net, vatRateBp: 500, vat: net / 20, gross: net + net / 20 });
      const at = new Date(Math.max(Date.now(), Date.parse('2026-12-18T08:00:00Z')) + k * 60000).toISOString();
      await db.invoices.add({ id: crypto.randomUUID(), number: `INV-T-${k}`, type: 'tax_invoice', orderId: o.id, issuedAt: at, seller: { name: 'G' }, buyer: { name: 'C' }, lines: [line('part', 'FRONT BRAKE PADS', 20000), line('labor', 'LABOUR CHARGES', 20000)], subtotalFils: 40000, vatFils: 2000, totalFils: 42000, currency: 'AED', status: 'issued' });
    }
    return { job: (await job('Mitsubishi', 'L200')).id, words: (await job('Nissan', 'Patrol')).id };
  });
}

const charge = (page, id) =>
  page.evaluate(async (id) => {
    const { db } = await import('/src/db/db.ts');
    const i = (await db.items.where('orderId').equals(id).toArray()).find((x) => x.kind === 'labor' && !x.follow);
    return i && { id: i.id, title: i.titleEn, net: i.unitPriceFils, g: i.labourGuess };
  }, id);

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  const watch = (page) => {
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket/.test(m.text()) && errors.push(`console: ${m.text()}`));
  };
  const open = async (opts) => {
    const ctx = await browser.newContext({ locale: 'ru-RU', colorScheme: DARK ? 'dark' : 'light', ...opts });
    await ctx.addInitScript((dark) => {
      localStorage.setItem('mygarage.feedback', '0');
      localStorage.setItem('mygarage.linesRec', '0');
      localStorage.setItem('mygarage.scheme', dark ? 'dark' : 'light');
    }, DARK);
    const page = await ctx.newPage();
    watch(page);
    await page.goto(BASE);
    await page.waitForTimeout(2500);
    return { ctx, page };
  };
  try {
    for (const phone of [true, false]) {
      const { ctx, page } = await open(phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true } : { viewport: { width: 1440, height: 900 } });
      const name = phone ? 'phone' : 'pc';
      const top = (sel) => page.locator(phone ? `.screen[data-role="top"] ${sel}` : sel);
      const sheet = () => page.locator('.mantine-Modal-content').last();
      const press = (l) => (phone ? l.tap() : l.click());
      // «+ Цена» of the labour charge: the row's price, a tap.
      const openPrice = async () => press(top('.list-row').filter({ hasText: 'LABOUR CHARGE' }).locator('.price-tap-row').first());
      const ids = await seed(page);
      await page.goto(BASE + '#/orders/' + ids.job);
      await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().waitFor({ timeout: 20000 });
      await page.waitForTimeout(1200);
      await press(page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first());
      await sheet().waitFor();
      const type = async (words) => {
        await sheet().locator('.qa-field input').first().fill(words);
        const row = sheet().locator('.qa-target').first();
        await row.waitFor({ timeout: 5000 }).catch(async (e) => (await page.screenshot({ path: shotName('stuck') }), Promise.reject(e)));
        await press(row);
        await page.waitForTimeout(1300);
      };
      await type('FRONT BRAKE PADS');
      await type('BRAKE FLUID');
      let c = await charge(page, ids.job);
      check(c?.net === 20000 && c.g.works.some((w) => w.id === 'brakeFluid' && w.taken), `${name}: pads and fluid on a pickup — 200, the fluid already taken apart (${c?.net / 100} ${JSON.stringify(c?.g?.works)})`);
      await type('ENGINE MOUNT');
      await type('SUNROOF MOTOR');
      await page.waitForTimeout(1500);
      c = await charge(page, ids.job);
      // 200 + 11.25 + 120 × 0.8 + 180 × 0.8 = 451 → 450
      check(c?.net === 45000 && c.g.ai && c.g.other === 14400, `${name}: the AI's word for the sunroof motor beside the list — 450 (${c?.net / 100}, other ${c?.g?.other})`);
      await page.screenshot({ path: shotName(`${name}-ai-card`) });
      if (phone) await press(sheet().locator('.mantine-Modal-close'));
      else await page.keyboard.press('Escape');
      await page.waitForTimeout(1200);
      // (v1.166, №9: the list and the AI are said in «+ Цена», not on the row)
      const mark = top('.list-row').filter({ hasText: 'LABOUR CHARGES' }).first();
      await mark.waitFor({ timeout: 5000 });
      check((await top('[data-labour-guess]').count()) === 0, `${name}: the row says nothing of where the price is from`);
      await mark.scrollIntoViewIfNeeded();
      await page.waitForTimeout(6000);
      await page.screenshot({ path: shotName(`${name}-job`) });

      // «+ Цена» of the labour charge: how it was counted, what was charged before.
      await openPrice();
      await page.locator('[data-labour-how]').waitFor({ timeout: 6000 });
      await page.locator('[data-labour-before]').waitFor({ timeout: 6000 });
      const how = await page.locator('[data-labour-how]').innerText();
      check(/уже снято/.test(how) && /заодно/.test(how) && /оценка ИИ/.test(how), `${name}: how it was counted («${how.replace(/\n/g, ' ')}»)`);
      await page.waitForTimeout(700);
      await page.screenshot({ path: shotName(`${name}-how`) });
      if (phone) await press(sheet().locator('.mantine-Modal-close'));
      else await page.keyboard.press('Escape');
      await page.waitForTimeout(800);

      // A labour line that says the work itself, no parts.
      await page.goto(BASE + '#/orders/' + ids.words);
      await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().waitFor({ timeout: 20000 });
      await page.waitForTimeout(1200);
      await press(page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first());
      await sheet().waitFor();
      await type('LABOUR CHARGE FOR FRONT BRAKE PADS');
      c = await charge(page, ids.words);
      check(c?.net === 20000, `${name}: the labour line's own words priced (${c?.title} — ${c?.net / 100})`);
      if (phone) await press(sheet().locator('.mantine-Modal-close'));
      else await page.keyboard.press('Escape');
      await page.waitForTimeout(800);
      await openPrice();
      await page.locator('[data-labour-before]').waitFor({ timeout: 6000 });
      const before = await page.locator('[data-labour-before]').innerText();
      check((before.match(/№/g) || []).length === 3 && !/Corolla/.test(before), `${name}: what was charged before on a pickup («${before.replace(/\n/g, ' ')}»)`);
      await page.waitForTimeout(700);
      await page.screenshot({ path: shotName(`${name}-before`) });
      if (phone) await press(sheet().locator('.mantine-Modal-close'));
      else await page.keyboard.press('Escape');
      await page.waitForTimeout(800);

      // The price list: four kinds of car; the sedan's pads moved by two newest jobs; the sheet.
      await page.goto(BASE + '#/settings?tab=labour');
      const pads = top('.list-row:has-text("Колодки передние")').first();
      await pads.waitFor({ timeout: 15000 });
      await page.waitForTimeout(1200);
      const row = (await pads.innerText()).replace(/\s+/g, ' ');
      check(/по заказам №\d+, №\d+/.test(row) && /200 200 250 250/.test(row), `${name}: the list — four columns, the sedan's pads by the newest jobs («${row}»)`);
      await pads.scrollIntoViewIfNeeded();
      await page.screenshot({ path: shotName(`${name}-list`) });
      const wide = await page.evaluate(() => [...document.querySelectorAll('.lr-cols > span')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent).slice(0, 5));
      check(!wide.length, `${name}: every price and head in its column (${wide.join(', ')})`);
      await press(pads);
      await sheet().waitFor();
      await page.waitForTimeout(700);
      check((await sheet().locator('input').count()) === 4, `${name}: four prices in the sheet`);
      await page.screenshot({ path: shotName(`${name}-sheet`) });
      await ctx.close();
    }
  } catch (e) {
    errors.push(`script: ${e.message}`);
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log(`\n${errors.length} problem(s):\n- ${errors.join('\n- ')}`);
    process.exit(1);
  }
  console.log('\nall ok');
})();
