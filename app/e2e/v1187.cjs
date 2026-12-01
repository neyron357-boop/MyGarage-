const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.18.7 — the stress audit of 30/11, block Е: WhatsApp's sends (a phone 390×844 with touch and a PC 1440×900; every name and
 * number is made up; nothing reaches WhatsApp — the review sheet and the job are looked at):
 * - Е9: a message prepared by itself (a report) does not open «Проверить и отправить» — the capsule says it;
 * - Е5: every card says to whom — «Кому: +971 50 …» or «группа»;
 * - Е6: those waiting since another day apart from the new ones, «Отправить новые · N»;
 * - Е2: a message the garage's server could not send — red on its job, with why and «Повторить».
 * Screenshots — test-results/v1187/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5181/ node e2e/v1187.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1187');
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

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    for (const view of ['phone', 'pc']) {
      const phone = view === 'phone';
      const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true } : { viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
      await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${view} page: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`${view} console: ${m.text()}`));
      const shot = (name) => page.screenshot({ path: `${OUT}/${view}-${name}.png` });
      const tap = (loc) => (phone ? loc.tap() : loc.click());
      await page.goto(BASE + '#/');
      await page.waitForTimeout(800);
      await page.evaluate(async () => (await import('/src/services/demo.ts')).loadDemoData());
      const orderId = await page.evaluate(async () => {
        const { checkIn } = await import('/src/services/orders.ts');
        const o = await checkIn({ plate: { emirate: 'DXB', code: 'J', number: '93101' }, make: 'Nissan', model: 'Patrol', name: 'Hamad Test', phone: '050 931 0101', docLanguage: 'en', complaint: 'Check', arrivedNow: true });
        return o.id;
      });
      await page.reload();
      await page.waitForTimeout(1500);

      // Е9 — prepared by itself: the capsule, not the sheet
      await tap(page.locator('body'));
      await page.evaluate(async () => {
        const { askToSend } = await import('/src/services/waConfirm.ts');
        askToSend([{ key: 'boss:payment:e2e', chat: '971509990000@c.us', title: 'Boss', parts: [{ text: 'Payment 420,00 AED' }] }], { auto: true });
      });
      await page.waitForTimeout(800);
      check((await page.locator('[data-wa-confirm]').count()) === 0 && (await page.locator('[data-wa-pending]').count()) === 1, `${view} Е9: a report by itself — the capsule, the sheet not opened`);
      await shot('01-capsule');

      // Е6 — one waiting since yesterday, then a new one
      await page.evaluate(async () => {
        const raw = JSON.parse(localStorage.getItem('mygarage.wa.confirm') || '[]');
        for (const a of raw) a.at = new Date(Date.now() - 2 * 86400000).toISOString();
        localStorage.setItem('mygarage.wa.confirm', JSON.stringify(raw));
      });
      await page.reload();
      await page.waitForTimeout(1500);
      await page.evaluate(async () => {
        const { askToSend } = await import('/src/services/waConfirm.ts');
        askToSend([
          { key: 'doc:e2e:1', phone: '971501112233', title: 'Ahmed · Quote', parts: [{ text: 'Your quote' }] },
          { key: 'doc:e2e:2', chat: '120363000000000001@g.us', title: 'Garage team', parts: [{ text: 'Patrol in' }] },
        ]);
      });
      await page.waitForTimeout(500);
      await tap(page.locator('[data-wa-pending]'));
      const sheet = page.locator('[data-wa-confirm]');
      await sheet.waitFor({ timeout: 5000 });
      await page.waitForTimeout(400);
      const tos = await sheet.locator('[data-wa-ask-to]').allInnerTexts();
      check(tos.some((x) => /Кому: \+971 50 111 2233/.test(x)) && tos.some((x) => /Кому: группа/.test(x)), `${view} Е5: «Кому» on every card (${tos.join(' | ')})`);
      check((await sheet.locator('[data-wa-older]').count()) === 1 && (await sheet.locator('[data-wa-fresh]').count()) === 1, `${view} Е6: «Только что» and «Ждут с …» apart`);
      const all = sheet.locator('[data-wa-send-fresh]');
      check((await all.count()) === 1 && /Отправить новые · 2/.test(await all.innerText()), `${view} Е6: «Отправить новые · 2» — not the old one`);
      await shot('02-review');
      await page.keyboard.press('Escape');
      await page.evaluate(async () => (await import('/src/services/waConfirm.ts')).resetWaAsks());

      // Е2 — not gone: red on its job
      await page.evaluate(async (id) => {
        await import('/src/services/waAuto.ts');
        const { holdMarks, settleMarks } = await import('/src/services/waSentMarks.ts');
        const item = { key: `client:hand:${id}`, chat: '120363000000000009@g.us', title: 'ABC Transport — cars', parts: [{ text: 'Visit' }], note: { orderId: id, kind: 'client' } };
        await holdMarks([item], [{ key: item.key, state: 'queued' }]);
        await settleMarks([{ key: item.key, state: 'failed', error: 'not in the group any more' }]);
      }, orderId);
      await page.goto(BASE + `#/orders/${orderId}`);
      await page.reload();
      await page.waitForTimeout(2000);
      const red = page.locator('[data-wa-not-gone]').last();
      check((await red.count()) === 1 && /Не ушло: ABC Transport — cars · not in the group any more/.test(await red.innerText()), `${view} Е2: «Не ушло: … · why» on the job`);
      check((await red.locator('[data-wa-retry]').count()) === 1, `${view} Е2: «Повторить»`);
      await red.scrollIntoViewIfNeeded();
      await shot('03-not-gone');
      await ctx.close();
    }
  } catch (e) {
    errors.push(String(e && e.stack ? e.stack : e));
  }
  await browser.close();
  if (errors.length) {
    console.log('ERRORS:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('v1.18.7 e2e: all ok');
})();
