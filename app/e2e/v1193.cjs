const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.19.3 — «Снимки» and notes passed on (the owner's night list of 30/11, п. 13, 14; a phone 390×844 with touch; every name made
 * up):
 * - «＋»: no «Заметка» and «Напоминание»; «Камера» — the phone's camera (photo or video), the shot kept in «Снимки»;
 * - «Снимки»: the shots as notes, the camera and the gallery at the foot; held — picked, «Переслать» → «В заметки заказа» — the
 *   shot is that job's note, «Отменить» brings it back;
 * - a job's notes: picked, «Переслать» — WhatsApp (with the server played), a job, «Поделиться».
 * Screenshots — test-results/v1193/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5191/ node e2e/v1193.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1193');
fs.mkdirSync(OUT, { recursive: true });
const JPG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==', 'base64');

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
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`console: ${m.text()}`));
    const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
    const sheet = () => page.locator('.mantine-Modal-content').last();
    await page.goto(BASE + '#/');
    await page.waitForTimeout(1200);
    const job = await page.evaluate(async () => {
      const { checkIn } = await import('/src/services/orders.ts');
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'T', number: '91301' }, make: 'Toyota', model: 'Corolla', name: 'Snap Test', phone: '050 300 9130', docLanguage: 'en', complaint: 'Check', arrivedNow: true });
      return { id: o.id, n: o.number };
    });

    // п. 14: the quick actions — «Камера», not «Заметка» / «Напоминание»
    await page.goto(BASE + '#/');
    await page.reload();
    await page.locator('.tab-plus').waitFor({ timeout: 20000 });
    const box = await page.locator('.tab-plus').boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' });
    await page.locator('.quick-layer[data-mode="sticky"]').waitFor();
    check((await page.locator('[data-quick="snap"]').count()) === 1, 'п.14: «Камера» among the quick actions');
    check((await page.locator('[data-quick="note"], [data-quick="remind"]').count()) === 0, 'п.14: no «Заметка» and «Напоминание»');
    await shot('01-quick');
    // v1.22: the app's camera, photos and videos one after another — here its corner of the phone's photos (no camera here).
    await page.locator('[data-quick="snap"]').click();
    await page.locator('.cam').waitFor({ timeout: 10000 });
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.cam-photos').click()]);
    check(/image\/\*,video\/\*/.test((await chooser.element().getAttribute('accept')) || ''), 'п.14: the camera — photo or video');
    await chooser.setFiles({ name: 'snap.jpg', mimeType: 'image/jpeg', buffer: JPG });
    await page.waitForFunction(() => document.querySelector('[data-cam-done]')?.getAttribute('data-cam-done') === '1', null, { timeout: 10000 });
    await page.locator('.cam-done').click();
    await page.getByText('Сохранён 1 снимок').first().waitFor({ timeout: 10000 });
    await page.locator('.mantine-Notification-root').getByRole('button', { name: 'Открыть' }).first().click();
    await page.waitForURL(/#\/snaps/);
    await top('[data-note-id]').first().waitFor({ timeout: 10000 });
    await shot('02-snaps');

    // п. 14 → п. 13: held — picked; «Переслать» → «В заметки заказа»
    // picked by a long press (a right click here, as the smoke does)
    await top('.note-media, .note-bubble').first().click({ button: 'right' });
    await top('.notes-picking').getByText('Выбрано: 1').waitFor({ timeout: 5000 });
    await top('[data-notes-forward]').waitFor({ timeout: 5000 });
    await top('[data-notes-forward]').tap();
    await sheet().waitFor();
    await page.waitForTimeout(400);
    await shot('03-forward');
    await sheet().locator('.list-row').filter({ hasText: 'В заметки заказа' }).tap();
    await sheet().locator('.list-row').filter({ hasText: `№${job.n}` }).first().waitFor({ timeout: 10000 });
    await sheet().locator('.list-row').filter({ hasText: `№${job.n}` }).first().tap();
    await page.getByText(`Перенесено в №${job.n}`).first().waitFor({ timeout: 10000 });
    const inJob = await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.notes.where('orderId').equals(id).count()), job.id);
    check(inJob === 1, `п.14: the shot is the job's note now (${inJob})`);
    await shot('04-moved');
    await page.locator('.mantine-Notification-root').getByRole('button', { name: 'Отменить' }).first().click();
    await page.waitForTimeout(800);
    const back = await page.evaluate(async () => (await (await import('/src/db/db.ts')).db.notes.where('orderId').equals('snaps').count()));
    check(back === 1, `п.14: «Отменить» — back in «Снимки» (${back})`);
    await ctx.close();
  } catch (e) {
    errors.push(String(e && e.stack ? e.stack : e));
  }
  await browser.close();
  if (errors.length) {
    console.log('ERRORS:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('v1.19.3 e2e: all ok');
})();
