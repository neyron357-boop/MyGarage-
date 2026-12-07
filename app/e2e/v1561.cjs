const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.56.1 — the invoice's message (the owner: «после выпуска инвойса шаблон пишет, что машина готова, но не всегда… кнопку при
 * отправке»): the send sheet of an invoice for a car still here — «Машина готова · Только инвойс»; the second says no «готов».
 * Usage: BASE_URL=http://localhost:5181/ node e2e/v1561.cjs — screenshots in test-results/v1561/.
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1561');
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }));
  const errors = [];
  const check = (ok, what) => (console.log(`${ok ? 'ok' : 'FAIL'} ${what}`), ok || errors.push(what));
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    await page.goto(BASE + '#/');
    await page.waitForTimeout(1200);
    const id = await page.evaluate(async () => {
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const { approveAll } = await import('/src/services/flow.ts');
      const { quickInvoice } = await import('/src/services/money.ts');
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: String(30000 + Math.floor(Math.random() * 60000)) }, make: 'Toyota', model: 'Camry', name: 'Ready Test', phone: '050 765 4321', docLanguage: 'ru', complaint: 'Brakes', arrivedNow: true });
      await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', unitPriceFils: 30000 });
      await approveAll(o.id);
      await quickInvoice(o.id);
      return o.id;
    });
    await page.goto(BASE + `#/orders/${id}`);
    const row = page.locator('.screen[data-role="top"] [data-ready-state="untold"]');
    await row.waitFor({ timeout: 30000 });
    await row.locator('xpath=ancestor::*[contains(@class,"list-row")][1]').getByRole('button').first().tap();
    await page.locator('[data-send-variants]').waitFor({ timeout: 10000 });
    const text = () => page.locator('.mantine-Modal-content textarea').first().inputValue();
    check(/готов/i.test(await text()), `«Машина готова» first: ${await text()}`);
    await page.screenshot({ path: `${OUT}/01-ready.png` });
    await page.locator('[data-send-variant="invoice"]').tap();
    await page.waitForTimeout(300);
    const t2 = await text();
    check(!/готов/i.test(t2) && /INV-/.test(t2), `«Только инвойс»: ${t2}`);
    await page.screenshot({ path: `${OUT}/02-invoice-only.png` });
  } finally {
    await browser.close();
  }
  if (errors.length) (console.log(errors.join('\n')), process.exit(1));
  console.log('all good');
})();
