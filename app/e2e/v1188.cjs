const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.18.8 — the stress audit of 30/11, block Ж (a PC 1440×900; made-up names): Ж2 — «Выписать инвойс?» opens with the focus on
 * «Отмена» (Enter does not issue it); Ж6 — «Удалить заказ» in the card's right-click menu apart from «В архив»; Ж7 — the card's
 * «what is done» 12 px. (Ж1, Ж3, Ж4, Ж5 — in v1.18.2–v1.18.4.) Screenshots — test-results/v1188/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5181/ node e2e/v1188.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1188');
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
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    // (v1.125: the board opens as «Список и машина» — this one looks at the cards)
    await ctx.addInitScript(() => localStorage.getItem('mygarage.deskBoard') ?? localStorage.setItem('mygarage.deskBoard', '{"mode":"cards","looks":3}'));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`console: ${m.text()}`));
    const shot = (name) => page.screenshot({ path: `${OUT}/pc-${name}.png` });
    await page.goto(BASE + '#/');
    await page.waitForTimeout(800);
    await page.evaluate(async () => (await import('/src/services/demo.ts')).loadDemoData());
    const id = await page.evaluate(async () => {
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const { approveAll } = await import('/src/services/flow.ts');
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'Z', number: '94101' }, make: 'Lexus', model: 'ES', name: 'Ola Test', phone: '050 941 0101', docLanguage: 'en', complaint: 'Check', arrivedNow: true });
      await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'BRAKE SERVICE', unitPriceFils: 30000 });
      await approveAll(o.id);
      return o.id;
    });

    // Ж2
    await page.goto(BASE + `#/orders/${id}`);
    await page.reload();
    await page.getByRole('button', { name: /^Готово ·/ }).first().click();
    await page.locator('.mantine-Modal-content').last().waitFor();
    await page.waitForTimeout(500);
    const focused = await page.evaluate(() => document.activeElement?.className ?? '');
    check(/confirm-cancel/.test(focused), `Ж2: the focus on «Отмена» (${focused.slice(0, 60)})`);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(800);
    const invoiced = await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.invoices.where('orderId').equals(id).count()), id);
    check(invoiced === 0, 'Ж2: Enter did not issue the invoice');
    await shot('01-invoice-ask');

    // Ж6 + Ж7
    await page.goto(BASE + '#/');
    await page.reload();
    const card = page.locator('.dcard').filter({ hasText: '94101' }).first();
    await card.waitFor({ timeout: 30000 });
    const fs1 = await card.locator('.dcard-what').evaluate((e) => getComputedStyle(e).fontSize).catch(() => '');
    check(fs1 === '12px', `Ж7: the card's «what» 12 px (${fs1})`);
    await card.click({ button: 'right' });
    await page.waitForTimeout(400);
    const items = await page.evaluate(() => {
      const del = [...document.querySelectorAll('[role="menuitem"], .desk-menu button')].find((b) => /Удалить/.test(b.textContent || ''));
      const prev = del?.previousElementSibling;
      return { found: !!del, divider: !!prev && (prev.getAttribute('role') === 'separator' || /divider|sep/.test(prev.className)) };
    });
    check(items.found && items.divider, `Ж6: «Удалить» apart from «В архив» (${JSON.stringify(items)})`);
    await shot('02-menu');
    await ctx.close();
  } catch (e) {
    errors.push(String(e && e.stack ? e.stack : e));
  }
  await browser.close();
  if (errors.length) {
    console.log('ERRORS:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('v1.18.8 e2e: all ok');
})();
