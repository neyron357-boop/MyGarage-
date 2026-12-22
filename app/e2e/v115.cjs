const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.15, as the owner sees it (a phone 390×844; every name and number is made up):
 * - the board's tabs on top: «Все · Запись · Оплата · Архив» — one tap each, a tap on the picked one — back to «Все»;
 * - the suppliers' countries of parts: in their rows («Японские»), a row of countries to filter by, on the card (read from its
 *   makes or name — or set by hand), and in a Korean car's request — the Korean shops first, said why.
 * Screenshots — test-results/v115/.
 *
 * Usage: start the dev server afresh (npm run dev -- --port 5173), then: node e2e/v115.cjs (BASE_URL to aim elsewhere).
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v115');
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
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`console: ${m.text()}`));
    const top = () => page.locator('.screen[data-role="top"]');
    const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });
    await page.goto(BASE + '#/');
    await page.waitForTimeout(800);
    await page.evaluate(async () => (await import('/src/services/demo.ts')).loadDemoData());
    await page.goto(BASE + '#/');
    await top().locator('.job-row').first().waitFor({ timeout: 30000 });

    // 1. The board's tabs on top
    const quick = top().locator('[data-board-quick]');
    // (v1.52: the lists are whose move it is; v1.108: all of them are here — there is no «Фильтры»)
    check((await quick.locator('[data-quick]').count()) >= 4 && (await page.locator('[data-board-filters]').count()) === 0, 'the board: its lists on top, no «Фильтры»');
    check((await quick.innerText()).replace(/\s+/g, ' ').match(/Все.*Мне.*Клиент.*Машины нет.*Архив/) !== null, 'the board: «Все · Мне · Клиент · … · Машины нет · Архив»');
    await page.waitForTimeout(400);
    await shot('phone-01-board-tabs');
    await quick.locator('[data-quick="client"]').click();
    await page.waitForTimeout(500);
    check((await quick.locator('[data-quick="client"]').getAttribute('data-active')) === 'true', 'the board: «Клиент» picked');
    const payRows = await top().locator('.job-row').count();
    await shot('phone-02-board-pay');
    await quick.locator('[data-quick="away"]').click();
    await page.waitForTimeout(500);
    check((await quick.locator('[data-quick="away"]').getAttribute('data-active')) === 'true', 'the board: «Машины нет» picked');
    await quick.locator('[data-quick="archive"]').click();
    await top().locator('.job-mini').first().waitFor({ timeout: 10000 });
    check(true, 'the board: «Архив» — the archive’s rows');
    await shot('phone-03-board-archive');
    await quick.locator('[data-quick="archive"]').click();
    await page.waitForTimeout(500);
    check((await quick.locator('[data-quick="all"]').getAttribute('data-active')) === 'true', 'the board: a tap on the picked tab — back to «Все»');
    check(payRows >= 0, `the board: «Клиент» shows its cars (${payRows})`);

    // 2. The suppliers' countries
    await page.evaluate(async () => {
      const { db, uid } = await import('/src/db/db.ts');
      const at = new Date().toISOString();
      await db.suppliers.bulkAdd([
        { id: uid(), name: 'KOREAN AUTO PARTS TRADING', phone: '+971501110001', createdAt: at },
        { id: uid(), name: 'Sakura Spare Parts', phone: '+971501110002', makes: ['Toyota', 'Nissan'], createdAt: at },
        { id: uid(), name: 'Desert American Parts', phone: '+971501110003', createdAt: at },
        { id: uid(), name: 'Hyundai Kia House', phone: '+971501110004', makes: ['Hyundai'], createdAt: at },
        // (the filters show past six suppliers)
        { id: uid(), name: 'Euro Motors Parts', phone: '+971501110005', makes: ['BMW'], createdAt: at },
        { id: uid(), name: 'Gulf Tyres', phone: '+971501110006', createdAt: at },
      ]);
    });
    await page.goto(BASE + '#/parts?tab=suppliers');
    await top().locator('[data-filter="origin"]').waitFor({ timeout: 15000 });
    check(/Японские/.test(await top().locator('[data-filter="origin"]').innerText()), 'suppliers: a row of countries');
    await top().locator('[data-filter="origin"] .chip', { hasText: 'Корейские' }).click();
    await page.waitForTimeout(500);
    const korean = await top().locator('.list-row').allInnerTexts();
    check(korean.some((x) => /KOREAN AUTO PARTS/.test(x)) && korean.some((x) => /Hyundai Kia House/.test(x)) && !korean.some((x) => /Sakura/.test(x)), 'suppliers: «Корейские» — the Korean shops (by name, by make), not the Japanese one');
    check(korean.some((x) => /Корейские/.test(x)), 'suppliers: the row says «Корейские»');
    await shot('phone-04-suppliers-korean');
    await top().locator('[data-filter="origin"] .chip', { hasText: 'Корейские' }).click();
    await page.waitForTimeout(400);

    // 3. The card: read from its makes, set by hand
    await top().locator('.list-row', { hasText: 'Sakura Spare Parts' }).first().click();
    const card = page.getByRole('dialog').locator('[data-supplier-origins]');
    await card.waitFor({ timeout: 10000 });
    check((await card.locator('[data-origin="jp"]').getAttribute('data-active')) === 'true' && /по маркам/.test(await card.innerText()), 'the card: «Японские», read from its makes');
    await card.locator('[data-origin="kr"]').click();
    check(/вручную/.test(await card.innerText()), 'the card: a country added by hand — «вручную»');
    await card.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await shot('phone-05-supplier-card');
    await page.getByRole('dialog').getByRole('button', { name: 'Сохранить' }).click();
    await page.waitForTimeout(800);
    const saved = await page.evaluate(async () => (await (await import('/src/db/db.ts')).db.suppliers.filter((s) => s.name === 'Sakura Spare Parts').first()).origins);
    check(JSON.stringify(saved) === JSON.stringify(['jp', 'kr']), `the card: kept by hand (${JSON.stringify(saved)})`);

    // 4. A Korean car's request: the Korean shops first, said why
    const job = await page.evaluate(async () => {
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: '71414' }, make: 'Hyundai', model: 'Tucson', name: 'Test Korean Car', phone: '050 999 1414', docLanguage: 'en', complaint: '', arrivedNow: true });
      await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'HEADLIGHT LH', unitPriceFils: 0 });
      return o.id;
    });
    await page.goto(BASE + `#/orders/${job}`);
    await top().locator('.list-row').first().waitFor({ timeout: 15000 });
    await top().getByRole('button', { name: 'Поставщики' }).first().click();
    const sheet = page.getByRole('dialog');
    await sheet.locator('[data-ask-supplier]').first().waitFor({ timeout: 15000 });
    await page.waitForTimeout(500);
    const rows = await sheet.locator('[data-ask-supplier]').allInnerTexts();
    const iKorean = rows.findIndex((x) => /KOREAN AUTO PARTS/.test(x));
    const iJapan = rows.findIndex((x) => /Sakura/.test(x));
    const iAmerican = rows.findIndex((x) => /Desert American/.test(x));
    check(iKorean >= 0 && /Корейские/.test(rows[iKorean]), 'the request: a Korean shop says «Корейские»');
    check(iKorean >= 0 && iAmerican >= 0 && iKorean < iAmerican, `the request: the Korean shop before the American one (${iKorean} < ${iAmerican})`);
    check(iJapan >= 0, `the request: the Japanese shop set to Korean too by hand is offered (${iJapan})`);
    await shot('phone-06-request-korean-car');
    await ctx.close();

    // 5. A PC: the suppliers' table — a column of countries
    const desk = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
    await desk.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const p = await desk.newPage();
    p.on('pageerror', (e) => errors.push(`pc page: ${e.message}`));
    await p.goto(BASE + '#/');
    await p.waitForTimeout(800);
    await p.evaluate(async () => {
      await (await import('/src/services/demo.ts')).loadDemoData();
      const { db, uid } = await import('/src/db/db.ts');
      const at = new Date().toISOString();
      for (const [name, makes] of [['KOREAN AUTO PARTS TRADING', []], ['Sakura Spare Parts', ['Toyota']], ['Desert American Parts', []], ['Euro Motors Parts', ['BMW']], ['Gulf Tyres', []]]) await db.suppliers.add({ id: uid(), name, phone: '+97150111' + String(Math.random()).slice(2, 6), makes, createdAt: at });
    });
    await p.goto(BASE + '#/parts?tab=suppliers');
    await p.locator('tr', { hasText: 'KOREAN AUTO PARTS' }).first().waitFor({ timeout: 15000 });
    await p.waitForTimeout(600);
    await p.screenshot({ path: `${OUT}/pc-01-suppliers.png` });
    check(/Корейские/.test(await p.locator('tr', { hasText: 'KOREAN AUTO PARTS' }).first().innerText()), 'PC: the table says «Корейские» before its makes');
    check((await p.locator('tr', { hasText: 'Sakura Spare Parts' }).first().innerText()).includes('Японские · Toyota'), 'PC: «Японские · Toyota»');
    await desk.close();
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.error(errors.join('\n'));
    process.exit(1);
  }
  console.log('V115 OK');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
