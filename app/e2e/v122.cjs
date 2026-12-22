const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.22 — the owner's list of 01/12 (a phone 390×844 with touch, a PC 1440×900; every name made up):
 *  1. a car without a plate: «Новый заказ» → «Без номера» — «Принять» lit, the job's car says «Без номера», a tap — the car's
 *     card to put the plate in later;
 *  3. the customer's name off the Mulkiya: a made-up card drawn here, read by the phone's own reader (Tesseract, no AI) — the
 *     customer with no name takes the owner's;
 *  4. «＋» → «Камера»: the app's camera (a fake one here), two photos one after another, «Видео» — recorded 2 s and stopped,
 *     «Готово · 3» — three shots in «Снимки», one of them a video.
 * (2 — the labour price — is the unit tests' domain/labourPrice.test.ts, services/labourLine.test.ts.)
 * Screenshots — test-results/v122/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5182/ node e2e/v122.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v122');
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch({ channel: process.env.E2E_BROWSER || 'chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    // ---------- a phone ----------
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
    await ctx.grantPermissions(['camera', 'microphone'], { origin: new URL(BASE).origin });
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`console: ${m.text()}`));
    const shot = (name, p = page) => p.screenshot({ path: `${OUT}/${name}.png` });
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);

    // 1. A car without a plate
    await page.goto(BASE + '#/orders/new');
    await top('[data-no-plate-chip]').waitFor({ timeout: 20000 });
    const lit = async () => !(await page.locator('.screen[data-role="top"] button:has-text("Принять")').last().isDisabled());
    check(!(await lit()), '1: «Принять» grey with no number');
    await top('[data-no-plate-chip]').tap();
    await page.waitForTimeout(300);
    check(await lit(), '1: «Без номера» — «Принять» lit');
    check((await top('[data-no-plate]').count()) >= 1, '1: the plate says «Без номера»');
    await shot('01-new-no-plate');
    await page.locator('.screen[data-role="top"] button:has-text("Принять")').last().tap();
    await page.waitForURL(/#\/orders\/[^/?]+/, { timeout: 15000 });
    await top('[data-add-plate]').waitFor({ timeout: 15000 });
    const jobId = page.url().split('/orders/')[1].split(/[?#]/)[0];
    const car = await page.evaluate(async (id) => {
      const { db } = await import('/src/db/db.ts');
      const o = await db.orders.get(id);
      const v = await db.vehicles.get(o.vehicleId);
      return { vehicleId: v.id, plate: v.plate, customerId: o.customerId };
    }, jobId);
    check(car.plate.number === '', `1: the car is kept with no plate (${JSON.stringify(car.plate)})`);
    await shot('02-job-no-plate');
    await top('[data-add-plate]').tap();
    await page.locator('.mantine-Modal-content').last().waitFor({ timeout: 10000 });
    check((await page.locator('.mantine-Modal-content').last().getByText('Машина').count()) >= 1, '1: a tap — the car’s card, to put the plate in');
    await shot('03-add-plate');
    await page.keyboard.press('Escape');
    await page.locator('.mantine-Modal-content').last().getByRole('button', { name: 'Отмена' }).click().catch(() => undefined);
    await page.waitForTimeout(400);

    // 3. The customer's name off the Mulkiya — read by the phone's own reader
    const named = await page.evaluate(async ({ vehicleId }) => {
      const c = document.createElement('canvas');
      c.width = 1600;
      c.height = 1000;
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      g.fillStyle = '#111';
      g.font = '600 46px Arial';
      ['UNITED ARAB EMIRATES', 'Traffic Plate No.  M 12345', 'Owner  SAMPLE ROAD TESTER', 'Nationality  INDIA', 'Exp. Date  14/03/2027   Reg. Date  15/03/2024'].forEach((line, k) => g.fillText(line, 80, 150 + k * 150));
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
      const { setMulkiya } = await import('/src/services/cover.ts');
      const { readMulkiya } = await import('/src/services/mulkiya.ts');
      await setMulkiya(vehicleId, 'mulkiya', blob);
      return readMulkiya(vehicleId);
    }, car);
    check(named.named?.name === 'Sample Road Tester', `3: the customer named off the Mulkiya (${JSON.stringify(named)})`);
    check(named.expiry === '2027-03-14', '3: its expiry read with it');

    // 4. «＋» → «Камера»: photos one after another and a video
    await page.goto(BASE + '#/');
    await page.locator('.tab-plus').waitFor({ timeout: 20000 });
    const box = await page.locator('.tab-plus').boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' });
    await page.locator('.quick-layer[data-mode="sticky"]').waitFor();
    check((await page.locator('[data-quick="snap"]').count()) === 0, '4: v1.108 — no camera for notes among the quick actions (№108)');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    // the app's camera, photos and videos one after another — the job's «История»
    const forShots = await page.evaluate(async () => (await (await import('/src/db/db.ts')).db.orders.toArray())[0].id);
    await page.goto(BASE + `#/orders/${forShots}?tab=notes`);
    await page.locator('[data-note-shoot]').first().waitFor({ timeout: 15000 });
    const notesBefore = await page.evaluate(async (id) => (await import('/src/db/db.ts')).db.notes.where('orderId').equals(id).count(), forShots);
    await page.waitForTimeout(700);
    await page.locator('[data-note-shoot]').first().tap();
    await page.locator('.cam[data-phase="live"]').waitFor({ timeout: 15000 });
    check((await page.locator('[data-cam-mode]').count()) === 2, '4: «Фото · Видео»');
    await page.locator('.cam-shutter').click();
    await page.waitForTimeout(600);
    await page.locator('.cam-shutter').click();
    await page.waitForFunction(() => document.querySelector('[data-cam-done]')?.getAttribute('data-cam-done') === '2', null, { timeout: 5000 });
    check(true, '4: two photos, the camera stays — «Готово · 2»');
    await shot('04-camera-photos');
    await page.locator('[data-cam-mode="video"]').click();
    await page.locator('.cam-shutter[data-mode="video"]').click();
    await page.locator('[data-cam-rec]').waitFor({ timeout: 8000 });
    await page.waitForTimeout(2500);
    await shot('05-camera-recording');
    check((await page.locator('[data-cam-rec]').textContent()).trim().startsWith('0:0'), '4: the video’s clock');
    await page.locator('.cam-shutter[data-mode="video"]').click();
    await page.waitForFunction(() => document.querySelector('[data-cam-done]')?.getAttribute('data-cam-done') === '3', null, { timeout: 8000 });
    check(true, '4: the video kept — «Готово · 3»');
    await page.locator('.cam-done').click();
    let snaps = [];
    for (let k = 0; k < 30 && snaps.length < notesBefore + 3; k++) {
      await page.waitForTimeout(300);
      snaps = await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.notes.where('orderId').equals(id).toArray()).map((n) => n.kind), forShots);
    }
    check(snaps.length === notesBefore + 3 && snaps.filter((k) => k === 'video').length === 1, `4: three shots on the job, one a video (${snaps.join(', ')})`);
    await top('[data-feed-shots], [data-note-id]').first().waitFor({ timeout: 10000 });
    await page.waitForTimeout(800);
    await shot('06-history-shots');
    check((await page.locator('.cam').count()) === 0, '4: the camera gone');
    await ctx.close();

    // ---------- a PC: «Новый заказ» with «Без номера» ----------
    const pc = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
    await pc.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const desk = await pc.newPage();
    desk.on('pageerror', (e) => errors.push(`pc page: ${e.message}`));
    await desk.goto(BASE + '#/orders/new');
    await desk.locator('[data-no-plate-chip]').waitFor({ timeout: 20000 });
    await desk.locator('[data-no-plate-chip]').click();
    await desk.waitForTimeout(300);
    await shot('07-pc-new-no-plate', desk);
    await pc.close();
  } catch (e) {
    errors.push(String(e && e.stack ? e.stack : e));
  }
  await browser.close();
  if (errors.length) {
    console.log('ERRORS:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('ERRORS: none');
})();
