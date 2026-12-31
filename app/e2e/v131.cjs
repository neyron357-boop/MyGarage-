const fs = require('fs');
const { openJobTab } = require('./jobtab.cjs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * The job card on the whole screen (v1.31): demo data, a job, «Job card» — the car in 3D as its body is; a tap on the bonnet
 * puts a point and the card writes the part («Капот»); its kind; another part chosen by hand; the body changed to an SUV
 * (the car made again, the point kept); «Отменить» after taking a point off; the PDF for the customer (rendered, its
 * pages counted). Phone 390×844 and PC 1440×900; shots in test-results/jobcard127/.
 *   node e2e/v131.cjs [base]   (a running dev server: npm run dev)
 */
const BASE = process.argv[2] || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v131');
const FIXTURE = path.join(__dirname, 'fixtures', 'car.jpg');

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

/** v1.148: a point is swiped off (a PC: the row's button under the mouse, pressed twice). */
async function takeOff(page, row, phone) {
  await row.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  if (!phone) {
    await row.hover();
    await row.locator('.row-hover-btn').click();
    await page.waitForTimeout(700); // (a second click at once is the guard's — ui/tapGuard.ts)
    await row.locator('.row-hover-btn').click();
    return;
  }
  const b = await row.boundingBox();
  const cdp = await page.context().newCDPSession(page);
  const send = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: b.y + b.height / 2 }] });
  await send('touchStart', b.x + b.width * 0.85);
  for (let i = 1; i <= 10; i++) {
    await send('touchMove', b.x + b.width * (0.85 - 0.075 * i));
    await page.waitForTimeout(16);
  }
  await send('touchEnd');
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
  // A job with no check-in act signed (its points can be put): a sedan.
  const orderId = await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const acts = await db.inspections.toArray();
    const orders = (await db.orders.toArray()).filter((o) => !['closed', 'cancelled'].includes(o.stage) && !acts.some((a) => a.orderId === o.id && a.locked));
    const o = orders[0];
    await db.vehicles.update(o.vehicleId, { type: 'sedan' });
    return o.id;
  });
  await page.goto(BASE + '#/orders/' + orderId);
  await openJobTab(page, 'car');
  const chip = page.locator('button.vin-chip[aria-label="Job card"]').first();
  await chip.waitFor({ timeout: 20000 });
  await chip.click();
  const card = page.getByRole('dialog', { name: 'Job card' });
  const canvas = card.locator('canvas.car3d-canvas');
  await canvas.waitFor({ timeout: 20000 });
  await page.waitForTimeout(1200);
  await shot('01-open');
  // From above: a tap on the front of the car — the bonnet.
  await card.getByText('Сверху', { exact: true }).click();
  await page.waitForTimeout(900);
  const b = await canvas.boundingBox();
  // From above the front is up: a little below the top of the car.
  await page.mouse.click(b.x + b.width * 0.5, b.y + b.height * 0.3);
  // (v1.148: the point picked is its row of the list.)
  const part = card.locator('.jc-row[data-active] .jc-part');
  await part.waitFor({ timeout: 8000 });
  const named = await part.textContent();
  if (named !== 'Капот') fail('the point on the bonnet is named «' + named + '»');
  await card.locator('.jc-row[data-active] .jc-kind').click();
  await card.locator('[data-choose="kind"]').getByRole('button', { name: 'Вмятина', exact: true }).click();
  await card.locator('.jc-row[data-active] .jc-kind', { hasText: 'Вмятина' }).waitFor();
  await page.waitForTimeout(500);
  await shot('02-bonnet-dent');
  // The list says it: «Капот — Вмятина».
  const row = await card.locator('.jc-row').first().textContent();
  if (!/Капот/.test(row) || !/Вмятина/.test(row)) fail('the list row: ' + row);
  // Another part by hand.
  await part.click();
  await card.locator('[data-choose="part"]').waitFor();
  await page.waitForTimeout(450);
  await shot('03-parts');
  await card.locator('[data-choose="part"]').getByRole('button', { name: 'Решётка радиатора', exact: true }).click();
  await card.locator('.jc-row[data-active] .jc-part', { hasText: 'Решётка радиатора' }).waitFor();
  // From the left: a tap on the front door.
  await card.getByText('Слева', { exact: true }).click();
  await page.waitForTimeout(900);
  await page.mouse.click(b.x + b.width * 0.43, b.y + b.height * 0.47);
  await page.waitForFunction(() => document.querySelectorAll('.jc-row').length === 2, null, { timeout: 8000 }).catch(async () => {
    await shot('04-door-missed');
    fail('the tap on the left side put no point');
  });
  const door = await card.locator('.jc-row[data-active] .jc-part').textContent();
  console.log(tag, 'left side tap:', door);
  if (!/левая дверь/.test(door)) fail('the tap on the left front door is named «' + door + '»');
  // Two photos of the point: the camera (a tap) and the phone's photos (a hold) — both kept, sharp.
  const tile = card.locator('.jc-row[data-active] .jc-cam');
  const [cam] = await Promise.all([page.waitForEvent('filechooser'), tile.click()]);
  if (!(await cam.element().getAttribute('capture'))) fail('the photo tile must open the camera');
  await cam.setFiles(FIXTURE);
  await card.locator('.jc-row[data-active] .jc-shot img').waitFor({ timeout: 15000 });
  const tb = await tile.boundingBox();
  const [gal] = await Promise.all([
    page.waitForEvent('filechooser'),
    (async () => {
      await page.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(650);
      await page.mouse.up();
    })(),
  ]);
  await gal.setFiles(FIXTURE);
  await card.locator('.jc-row[data-active] .jc-shot-n', { hasText: '2' }).waitFor({ timeout: 15000 });
  const kept = await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const m = (await db.damageMarks.toArray()).find((x) => /door/.test(x.part ?? ''));
    const ids = [m.mediaId, ...(m.more ?? [])];
    const sizes = [];
    for (const id of ids) {
      const b = (await db.mediaBlobs.get(id)).blob;
      const bmp = await createImageBitmap(b);
      sizes.push([bmp.width, bmp.height]);
    }
    return { n: ids.length, sizes };
  });
  console.log(tag, 'photos of the point', JSON.stringify(kept));
  if (kept.n !== 2) fail('the point keeps ' + kept.n + ' photos');
  // A phone's photo (4032 × 3024) is kept sharp: 2560 on its long side (the usual — 1920).
  const sharp = await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { addMarkPhoto, takeMarkPhoto, markPhotos } = await import('/src/services/inspections.ts');
    const m = (await db.damageMarks.toArray()).find((x) => /door/.test(x.part ?? ''));
    const c = document.createElement('canvas');
    c.width = 4032;
    c.height = 3024;
    const g = c.getContext('2d');
    g.fillStyle = '#7a8a99';
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#ffffff';
    g.fillRect(1800, 1300, 400, 30);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.95));
    await addMarkPhoto(m.id, blob);
    const ids = markPhotos(await db.damageMarks.get(m.id));
    const id = ids[ids.length - 1];
    const bmp = await createImageBitmap((await db.mediaBlobs.get(id)).blob);
    const size = [bmp.width, bmp.height];
    await takeMarkPhoto(m.id, id);
    return size;
  });
  console.log(tag, 'a phone photo kept at', sharp.join('×'));
  if (sharp[0] !== 2560) fail('a damage photo kept at ' + sharp.join('×'));
  await shot('04-door');
  // The body: an SUV — the car made again, the points kept.
  await card.locator('.jc-body-pill:not(.jc-color-pill)').click();
  await card.locator('.jc-bodies').getByRole('button', { name: 'Внедорожник', exact: true }).click();
  await card.locator('.car3d[data-shape="suv"]').waitFor();
  await page.waitForTimeout(1500);
  if ((await card.locator('.jc-row').count()) !== 2) fail('the points after the body changed');
  await card.getByText('3D', { exact: true }).click();
  await page.waitForTimeout(900);
  await shot('05-suv');
  // Taken off, then back with «Отменить».
  await card.locator('.jc-row').nth(1).locator('.jc-dot').click();
  await takeOff(page, card.locator('.jc-row').nth(1), tag === 'phone');
  await page.waitForFunction(() => document.querySelectorAll('.jc-row').length === 1);
  await page.getByRole('button', { name: 'Отменить' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.jc-row').length === 2);
  // The PDF for the customer: the viewer opens, the file is made.
  const made = await page.evaluate(async (id) => {
    const { jobCardPdf } = await import('/src/services/documents.ts');
    const f = await jobCardPdf(id);
    const text = new TextDecoder('latin1').decode(new Uint8Array(await f.blob.arrayBuffer()));
    return { size: f.blob.size, name: f.filename, pages: (text.match(/\/Type\s*\/Page[^s]/g) || []).length, images: (text.match(/\/Subtype\s*\/Image/g) || []).length };
  }, orderId);
  console.log(tag, 'pdf', JSON.stringify(made));
  if (made.pages < 1 || made.images < 7) fail('the PDF: ' + JSON.stringify(made));
  await card.getByRole('button', { name: /PDF/ }).click();
  await page.locator('[data-pdf-viewer]').waitFor({ timeout: 30000 });
  await page.locator('.pdfv-page canvas').first().waitFor({ timeout: 30000 });
  await page.waitForTimeout(1500);
  await shot('06-pdf');
  await page.keyboard.press('Escape');
  await page.locator('[data-pdf-viewer]').waitFor({ state: 'detached' });
  // Escape closed only the PDF: the card is still there; «Готово» closes it.
  await card.waitFor();
  await card.getByRole('button', { name: 'Готово' }).click();
  await card.waitFor({ state: 'detached' });
  await page.locator('button.vin-chip[aria-label="Job card"]').first().filter({ hasText: '2' }).waitFor();
  if (errors.length) fail('console errors: ' + errors.join(' | '));
  // The PDF itself, for a look.
  const pdfB64 = await page.evaluate(async (id) => {
    const { jobCardPdf } = await import('/src/services/documents.ts');
    const f = await jobCardPdf(id);
    const buf = new Uint8Array(await f.blob.arrayBuffer());
    let s = '';
    for (const x of buf) s += String.fromCharCode(x);
    return btoa(s);
  }, orderId);
  fs.writeFileSync(path.join(OUT, `${tag}-jobcard.pdf`), Buffer.from(pdfB64, 'base64'));
  await ctx.close();
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  try {
    await run(browser, { width: 390, height: 844 }, 'phone');
    await run(browser, { width: 1440, height: 900 }, 'desk');
    console.log('job card v1.31: ok');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
