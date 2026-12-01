const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.19.8 — «Запчасти» smarter (the owner's night list of 30/11, п. 19): the overview on top (to find, ordered and late, to collect
 * today, jobs ready), the parts by their job, how long each waits — a late one in red. A phone 390×844 and a PC 1440×900; made-up
 * names. Screenshots — test-results/v1198/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5191/ node e2e/v1198.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1198');
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch({ channel: process.env.E2E_BROWSER || 'chrome' });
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
      await page.goto(BASE + '#/');
      await page.waitForTimeout(1000);
      await page.evaluate(async () => {
        const { checkIn } = await import('/src/services/orders.ts');
        const { addItem } = await import('/src/services/estimate.ts');
        const { approveAll } = await import('/src/services/flow.ts');
        const { db } = await import('/src/db/db.ts');
        const job = async (n, make, model, lines) => {
          const o = await checkIn({ plate: { emirate: 'DXB', code: 'P', number: n }, make, model, name: 'Parts Test ' + n, phone: '', docLanguage: 'en', complaint: 'Check', arrivedNow: true });
          for (const [title, status, extra] of lines) {
            const it = await addItem(o.id, { kind: 'part', block: 'A', titleEn: title, qty: 1, unitPriceFils: 10000 });
            await approveAll(o.id);
            if (status) await db.items.update(it.id, { procurementStatus: status, ...extra });
          }
        };
        await job('91801', 'Toyota', 'Camry', [['BRAKE PADS', undefined], ['OIL FILTER', 'ordered', { orderedAt: '2026-11-20T08:00:00Z', expectedAt: '2026-11-25' }]]);
        await job('91802', 'Nissan', 'Sunny', [['RADIATOR', 'ordered', { orderedAt: new Date().toISOString() }]]);
        await job('91803', 'Kia', 'Rio', [['AIR FILTER', 'received']]);
      });
      await page.goto(BASE + '#/parts?tab=ordered');
      await page.reload();
      await page.waitForTimeout(2000);
      const sum = page.locator('[data-parts-sum]').first();
      check((await sum.count()) === 1, `${view}: the overview on top`);
      const tiles = (await sum.locator('button').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim());
      check(tiles.some((x) => /^1 Найти/.test(x)) && tiles.some((x) => /^2 Заказано опаздывает: 1/.test(x)) && tiles.some((x) => /^1 Готово к работе/.test(x)), `${view}: ${tiles.join(' | ')}`);
      const late = await page.locator('.parts-late').count();
      check(late >= 1, `${view}: a late part in red (${late})`);
      if (phone) check((await page.locator('[data-parts-job]').count()) === 2, `${view}: the ordered parts by their job`);
      await page.screenshot({ path: `${OUT}/${view}-ordered.png` });
      await page.goto(BASE + '#/parts?tab=needed');
      await page.waitForTimeout(1500);
      await page.screenshot({ path: `${OUT}/${view}-needed.png` });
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
  console.log('v1.19.8 e2e: all ok');
})();
