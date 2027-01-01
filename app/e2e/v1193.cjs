const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.19.3 — notes passed on (the owner's night list of 30/11, п. 13; a phone 390×844 with touch; every name made up). It began with
 * «Снимки», the camera's own box of shots — gone since v1.108 (notes №108, №114: «удалить! не пользуюсь часто»):
 * - «＋» held: no camera for notes; «Ещё»: no «Снимки» and «Заметки»;
 * - a job's history: a photo picked, «Переслать» → «В заметки заказа» — it is the other job's note, «Отменить» brings it back.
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

    // v1.108 (№108, №114): among the quick actions no camera for notes, no «Заметка» / «Напоминание»; no «Снимки» anywhere
    await page.goto(BASE + '#/');
    await page.reload();
    await page.locator('.tab-plus').waitFor({ timeout: 20000 });
    const box = await page.locator('.tab-plus').boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' });
    await page.locator('.quick-layer[data-mode="sticky"]').waitFor();
    check((await page.locator('[data-quick="snap"], [data-quick="note"], [data-quick="remind"]').count()) === 0, 'v1.108: no camera for notes among the quick actions');
    await shot('01-quick');
    await page.keyboard.press('Escape');
    await page.goto(BASE + '#/more');
    await page.waitForTimeout(900);
    await page.locator('.more-menu').waitFor();
    check(!/Снимки|Заметки/.test(await page.locator('.more-menu').innerText()), 'v1.108: the menu of «≡» — no «Снимки», no «Заметки»');
    await page.keyboard.press('Escape');

    // п. 13: a job's notes — two written, a photo taken from the phone; held — picked; «Переслать» → «В заметки заказа»
    await page.evaluate(
      async ({ id, b64 }) => {
        const { addNote } = await import('/src/services/notes.ts');
        const pause = () => new Promise((r) => setTimeout(r, 30));
        await addNote(id, { text: 'Pads at 2 mm' });
        await pause();
        await addNote(id, { photo: new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'image/jpeg' }) });
      },
      { id: job.id, b64: JPG.toString('base64') },
    );
    const other = await page.evaluate(async () => {
      const { checkIn } = await import('/src/services/orders.ts');
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'T', number: '91302' }, make: 'Nissan', model: 'Sunny', name: 'Snap Test Two', phone: '050 300 9131', docLanguage: 'en', complaint: 'Check', arrivedNow: true });
      return { id: o.id, n: o.number };
    });
    await page.goto(BASE + `#/orders/${job.id}?tab=notes`);
    await top('.hf [data-note-id]').first().waitFor({ timeout: 10000 });
    await page.waitForTimeout(600);
    await shot('02-history');
    // picked by a long press (a right click here, as the smoke does)
    // (its tile in the feed — the strip of the job's media above it only opens)
    await top('.hf .hf-shot [data-shot]').first().click({ button: 'right' });
    await top('.notes-picking').getByText('Выбрано: 1').waitFor({ timeout: 5000 });
    await top('[data-notes-forward]').waitFor({ timeout: 5000 });
    await top('[data-notes-forward]').tap();
    await sheet().waitFor();
    await page.waitForTimeout(400);
    await shot('03-forward');
    await sheet().locator('.list-row').filter({ hasText: 'В заметки заказа' }).tap();
    await sheet().locator('.list-row').filter({ hasText: `№${other.n}` }).first().waitFor({ timeout: 10000 });
    await sheet().locator('.list-row').filter({ hasText: `№${other.n}` }).first().tap();
    await page.getByText(`Перенесено в №${other.n}`).first().waitFor({ timeout: 10000 });
    const countOf = (id) => page.evaluate(async (x) => (await (await import('/src/db/db.ts')).db.notes.where('orderId').equals(x).count()), id);
    check((await countOf(other.id)) === 1 && (await countOf(job.id)) === 1, `п.13: the photo is the other job's note now (${await countOf(other.id)}, left ${await countOf(job.id)})`);
    await shot('04-moved');
    await page.locator('.mantine-Notification-root').getByRole('button', { name: 'Отменить' }).first().click();
    await page.waitForTimeout(800);
    check((await countOf(other.id)) === 0 && (await countOf(job.id)) === 2, 'п.13: «Отменить» — back on its job');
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
