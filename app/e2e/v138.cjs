const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * The job card's car in its own colour, with its own number (v1.38): demo data, a job whose car has no colour and a Dubai
 * number; «Job card» — the colour pill says «Цвет», the plates carry the number; «Красный» chosen — the car's card says «Red»,
 * the car is repainted in place (not made again); «Отменить» — no colour again; a colour of the card's own words («Серебристый»)
 * read as silver; the PDF for the customer made with it. Phone 390×844 and PC 1440×900; shots in test-results/v138/.
 *   node e2e/v138.cjs [base]   (a running dev server: npm run dev)
 */
const BASE = process.argv[2] || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v138');

async function launch() {
  for (const channel of [process.env.E2E_BROWSER, 'chromium', 'chrome', 'msedge'].filter(Boolean)) {
    try {
      return await chromium.launch(channel === 'chromium' ? { args: ['--enable-unsafe-swiftshader'] } : { channel, args: ['--enable-unsafe-swiftshader'] });
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

const fail = (m) => {
  throw new Error(m);
};

async function run(browser, size, tag) {
  const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: tag === 'phone' });
  await ctx.addInitScript(() => localStorage.getItem('mygarage.feedback') ?? localStorage.setItem('mygarage.feedback', '0'));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|net::ERR/.test(m.text()) && errors.push(m.text()));
  const shot = (name) => page.screenshot({ path: path.join(OUT, `${tag}-${name}.png`) });
  await page.goto(BASE + '#/settings?tab=data');
  await page.getByRole('button', { name: 'Загрузить демо-данные' }).click();
  await page.waitForTimeout(300);
  await page.waitForFunction(() => !document.querySelector('button[data-loading]'), null, { timeout: 120000 });
  const { orderId, vehicleId } = await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const o = (await db.orders.toArray()).find((x) => !['closed', 'cancelled'].includes(x.stage));
    await db.vehicles.update(o.vehicleId, { type: 'suv', color: undefined, plate: { emirate: 'DXB', code: 'Q', number: '48213' } });
    return { orderId: o.id, vehicleId: o.vehicleId };
  });
  const car = () => page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.vehicles.get(id)).color ?? null, vehicleId);
  await page.goto(BASE + '#/orders/' + orderId);
  await page.locator('.job-car-compact-open, .job-papers').first().waitFor({ timeout: 30000 });
  if (await page.locator('.job-car-compact-open').count()) await page.locator('.job-car-compact-open').first().click();
  const chip = page.locator('button.vin-chip[aria-label="Job card"]').first();
  await chip.waitFor({ timeout: 20000 });
  await chip.click();
  const card = page.getByRole('dialog', { name: 'Job card' });
  await card.locator('.car3d:not([data-loading]) canvas.car3d-canvas').waitFor({ timeout: 30000 });
  await page.waitForTimeout(2500);
  const pill = card.locator('.jc-color-pill');
  if ((await pill.getAttribute('aria-label')) !== 'Цвет: Цвет') fail('no colour: the pill should say «Цвет», says ' + (await pill.getAttribute('aria-label')));
  await shot('01-no-colour');
  // The palette under the pills; «Красный».
  await pill.click();
  await card.locator('.jc-colors').waitFor({ timeout: 5000 });
  if ((await card.locator('.jc-color-chip').count()) !== 18) fail('18 paints expected');
  await shot('02-palette');
  const canvasBefore = await card.locator('canvas.car3d-canvas').elementHandle();
  await card.locator('.jc-color-chip[data-paint="red"]').click();
  await page.waitForTimeout(1500);
  if ((await car()) !== 'Red') fail('the car\'s colour should be «Red», is ' + (await car()));
  if ((await pill.getAttribute('data-color')) !== 'red') fail('the pill should be red');
  const same = await page.evaluate((c) => c.isConnected, canvasBefore);
  if (!same) fail('the car was made again for a colour (should be repainted in place)');
  await shot('03-red');
  // «Отменить»: no colour again.
  await page.getByRole('button', { name: 'Отменить' }).last().click();
  await page.waitForTimeout(800);
  if ((await car()) !== null) fail('undo should take the colour off, is ' + (await car()));
  // A colour typed in the card in Russian — read as its paint.
  await page.evaluate(async (id) => (await import('/src/db/db.ts')).db.vehicles.update(id, { color: 'Серебристый' }), vehicleId);
  await page.waitForTimeout(1500);
  if ((await pill.getAttribute('data-color')) !== 'silver') fail('«Серебристый» should be silver');
  await shot('04-silver');
  // The other side, the number on the rear plate.
  await card.getByText('Сзади', { exact: true }).click();
  await page.waitForTimeout(1500);
  await shot('05-rear-plate');
  // The PDF for the customer, made with the colour and the number.
  const made = await page.evaluate(async (id) => {
    const { renderJobCard } = await import('/src/pdf/jobCard.tsx');
    const blob = await renderJobCard(id);
    return blob.size;
  }, orderId);
  if (!(made > 20000)) fail('the PDF is too small: ' + made);
  console.log(tag, 'pdf bytes', made);
  if (errors.length) fail(tag + ' console errors:\n' + errors.join('\n'));
  await ctx.close();
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  try {
    await run(browser, { width: 390, height: 844 }, 'phone');
    await run(browser, { width: 1440, height: 900 }, 'pc');
    console.log('job card v1.38: ok');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
