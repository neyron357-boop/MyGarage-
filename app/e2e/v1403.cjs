const { chromium } = require('playwright');
const { pickList } = require('./boardlists.cjs');

/*
 * v1.40.3 — what the owner's iPhone recording of 03/12 showed (a phone 390×844 with touch; demo data only):
 * - «+ Цена» opens with the focus in its field, not on the sheet's ×;
 * - «Деньги → Расход» opens with the focus in the amount;
 * - a tap on the dim closes the sheet, and a second tap at the same place right after it does not press «‹» under it;
 *   a tap there a moment later does.
 * The keyboard and the iPhone's own taps are not here — Chromium has neither; the owner's next recording checks them.
 *
 * Usage: start the dev server (npm run dev -- --port 5173), then: node e2e/v1403.cjs [base url]
 */
const BASE = process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/';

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
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ru-RU', hasTouch: true, isMobile: true });
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(`console: ${m.text()}`));
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
    const sheet = () => page.locator('.mantine-Modal-content').last();
    const focused = () =>
      page.evaluate(() => {
        const a = document.activeElement;
        return { tag: a?.tagName.toLowerCase(), type: a?.getAttribute('type'), inSheet: !!a?.closest('.mantine-Modal-content'), close: !!a?.closest('.mantine-Modal-close') };
      });

    await page.goto(BASE + '#/settings?tab=data');
    await page.getByRole('button', { name: 'Загрузить демо-данные' }).click();
    await page.getByText('Демо-данные загружены').first().waitFor({ timeout: 60000 }); // (written for a few seconds — longer beside other scenarios)
    await page.goto(BASE + '#/');
    await top('[data-board-lists]').first().waitFor({ timeout: 30000 });
    await pickList(page, 'all');
    await page.waitForTimeout(400);
    // (a job that takes lines: not a car still to come, not one paid)
    await top('.job-row').filter({ hasNotText: /Ждём машину|Оплачено|Готова/ }).first().locator('.job-card-open').tap();
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(700);

    // A new line without a price → «+ Цена».
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().tap();
    await sheet().waitFor();
    await page.waitForTimeout(500);
    const field = sheet().locator('.qa-field input').first();
    await field.fill('TEST BRACKET');
    await field.press('Enter');
    await page.waitForTimeout(900);
    await sheet().locator('.mantine-Modal-close').tap();
    await page.waitForTimeout(900);
    await top('.price-add').first().tap();
    await sheet().waitFor();
    await page.waitForTimeout(900);
    const price = await focused();
    check(price.tag === 'input' && price.inSheet && !price.close, `«+ Цена» keeps the focus in its field (${JSON.stringify(price)})`);
    // A key (or a finger) still moves the focus where it wants: Shift+Tab leaves the field.
    await page.evaluate(() => document.activeElement?.setAttribute('data-was-focused', ''));
    await page.keyboard.press('Shift+Tab');
    await page.waitForTimeout(200);
    check(await page.evaluate(() => !document.activeElement?.hasAttribute('data-was-focused')), 'the focus moved by a key goes where the key sent it');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(700);

    // A line's card over the job, then a tap on the dim where «‹» is and a second one right after it.
    const url = page.url();
    await top('.job-lines .list-row').first().tap({ position: { x: 150, y: 20 } });
    await sheet().waitFor();
    await page.waitForTimeout(900);
    const back = await top('.nav-back').first().boundingBox();
    const bx = back.x + back.width / 2;
    const by = back.y + back.height / 2;
    await page.touchscreen.tap(bx, by);
    await page.waitForTimeout(280);
    await page.touchscreen.tap(bx, by);
    await page.waitForTimeout(900);
    check((await page.locator('.mantine-Modal-content').count()) === 0, 'a tap on the dim closes the sheet');
    check(page.url() === url, 'the second tap right after it does not press «‹» under the dim');
    await page.touchscreen.tap(bx, by);
    await page.waitForTimeout(900);
    check(page.url() !== url, 'a tap on «‹» a moment later goes back');

    // «Деньги → Расход» — the amount has the focus.
    await page.goto(BASE + '#/money');
    const out = page.locator('.screen[data-role="top"]').getByRole('button', { name: 'Расход', exact: true }).first();
    await out.waitFor({ timeout: 20000 });
    await out.tap();
    await sheet().waitFor();
    await page.waitForTimeout(900);
    const amount = await focused();
    check(amount.tag === 'input' && amount.inSheet && !amount.close, `«Расход» opens with the focus in the amount (${JSON.stringify(amount)})`);
    await ctx.close();
  } catch (e) {
    errors.push(String(e && e.stack ? e.stack : e));
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log('\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('all ok');
})();
