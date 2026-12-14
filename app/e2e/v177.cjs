const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.77 — the invoice a part was bought on, found by its line. The owner: «меня попросили найти инвойс из магазина, который я
 * покупал запчасть, а в карточке заказа не было указана цена… снимал фотографию инвойса… вбиваю позицию, например, engine
 * gasket, а там карточка поставщика открывается, а не сам конкретный инвойс. Мне нужна эта фотография… чтобы сразу открыл,
 * проверил, посмотрел фотографию». Every seller, line and price made up; the papers' photos drawn in the page.
 * An iPhone 12 (390×844, touch) and a PC 1440×900:
 * - a supplier paper (the multi-scanner's: ENGINE GASKET at 45.00) and an expense with its receipt's photo (ENGINE GASKET SET);
 * - «Поиск» → «engine gasket»: «В инвойсах · 2» — the line, the seller, the day, the price; a tap — the paper's photo on the whole
 *   screen; «Инвойс» — its sheet among the supplier papers; the receipt's «Расход» — the expense's sheet, its price per line;
 * - «прокладка» (Russian) finds them too; the board's own field too;
 * - «Запчасти → Поставщики» → «engine gasket»: «Брали по инвойсам» — a tap opens the invoice's photo, not the supplier's card;
 *   the expense's receipt under it;
 * - «Инвойсы поставщиков» searched by the line;
 * - a PC: the search.
 * Screenshots — test-results/v177/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5173/ node e2e/v177.cjs
 */
const BASE = process.env.BASE_URL || process.argv[2] || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v177');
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

/** A paper read by the multi-scanner and an expense with its receipt — each with a photo of a made-up invoice drawn here. */
async function seed(page) {
  return page.evaluate(async () => {
    const { db, uid } = await import('/src/db/db.ts');
    const { addMedia } = await import('/src/services/media.ts');
    const { addExpense } = await import('/src/services/money.ts');
    const { saveSupplier } = await import('/src/services/parts.ts');
    const { notePaperPrices } = await import('/src/services/papers.ts');
    const { ensureSeed } = await import('/src/services/seed.ts');
    await ensureSeed();
    /** A white invoice on a dark table: the seller, the lines, the prices. */
    const drawn = async (seller, rows) => {
      const c = document.createElement('canvas');
      c.width = 900;
      c.height = 1200;
      const g = c.getContext('2d');
      g.fillStyle = '#3b3b3b';
      g.fillRect(0, 0, 900, 1200);
      g.fillStyle = '#fff';
      g.fillRect(90, 80, 720, 1020);
      g.fillStyle = '#111';
      g.font = 'bold 40px sans-serif';
      g.fillText(seller, 130, 170);
      g.font = '28px sans-serif';
      g.fillText('TAX INVOICE  #V177', 130, 230);
      rows.forEach(([name, price], k) => {
        g.fillText(name, 130, 340 + k * 60);
        g.fillText(price, 640, 340 + k * 60);
      });
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
      return new File([blob], 'invoice.jpg', { type: 'image/jpeg' });
    };
    const sup = await saveSupplier({ name: 'V177 Emirates Auto Parts', phone: '+971501110177' });
    const id = uid();
    const media = await addMedia({ ownerType: 'paper', ownerId: id, slot: 'receipt', file: await drawn('EMIRATES AUTO PARTS', [['CAMRY ENGINE GASKET', '45.00'], ['OIL FILTER x2', '30.00']]) });
    const now = new Date().toISOString();
    await db.papers.add({
      id,
      hash: id,
      mediaId: media.id,
      state: 'done',
      supplierId: sup.id,
      vendor: 'EMIRATES AUTO PARTS',
      invoiceNo: 'V177-98352',
      date: '2026-11-05',
      totalFils: 7875,
      vatFils: 375,
      kind: 'parts',
      lines: [
        { name: 'CAMRY ENGINE GASKET', part: 'ENGINE GASKET', make: 'Toyota', model: 'Camry', qty: 1, unitFils: 4500, kind: 'aftermarket' },
        { name: 'OIL FILTER', qty: 2, unitFils: 1500, kind: 'aftermarket' },
      ],
      createdAt: now,
      updatedAt: now,
    });
    await notePaperPrices(id);
    const parts = (await db.expenseCategories.where('code').equals('parts').first()).id;
    const e = await addExpense({
      date: '2026-12-01',
      categoryId: parts,
      amountFils: 9450,
      vatFils: 450,
      vendor: 'V177 AL NOOR SPARE PARTS',
      method: 'cash',
      note: '#77120',
      lines: [
        { name: 'ENGINE GASKET SET', qty: 1, unitFils: 6000 },
        { name: 'RADIATOR HOSE', qty: 1, unitFils: 3000 },
      ],
      receipt: await drawn('AL NOOR SPARE PARTS', [['ENGINE GASKET SET', '60.00'], ['RADIATOR HOSE', '30.00']]),
      scanned: true,
    });
    return { paper: id, expense: e.id };
  });
}

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  const watch = (page) => {
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket/.test(m.text()) && errors.push(`console: ${m.text()}`));
  };
  try {
    // ---------------- a phone
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
    await ctx.addInitScript(() => {
      localStorage.setItem('mygarage.feedback', '0');
      localStorage.setItem('mygarage.linesRec', '0');
    });
    const page = await ctx.newPage();
    watch(page);
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
    const sheet = () => page.locator('.mantine-Modal-content').last();
    const viewer = page.locator('.viewer');
    await page.goto(BASE);
    await page.waitForTimeout(2500);
    const s = await seed(page);

    // «Поиск» → the line: both invoices, the newest first.
    await page.goto(BASE + '#/search');
    const field = top('.search-field input');
    await field.waitFor({ timeout: 20000 });
    await field.fill('engine gasket');
    await top('[data-invoice-hits]').waitFor({ timeout: 10000 });
    check((await top('[data-invoice-hits]').getAttribute('data-invoice-hits')) === '2', '«В инвойсах · 2»: the paper and the receipt');
    const keys = await top('[data-invoice-hit]').evaluateAll((els) => els.map((e) => e.getAttribute('data-invoice-hit')));
    check(keys.join() === `expense:${s.expense},paper:${s.paper}`, 'the newest first');
    const rowText = await top(`[data-invoice-hit="paper:${s.paper}"]`).locator('xpath=ancestor::*[contains(@class,"list-row")][1]').innerText();
    check(/Emirates/i.test(rowText) && /45\.00/.test(rowText) && /V177-98352/.test(rowText), 'the row: the seller, the price per piece, the paper’s number');
    check((await top('mark.search-mark').count()) >= 2, 'the words found marked');
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT, 'phone-search.png') });

    // A tap — the paper's photo on the whole screen.
    await top(`[data-invoice-hit="paper:${s.paper}"]`).tap();
    await viewer.waitFor({ timeout: 8000 });
    await page.waitForFunction(() => !!document.querySelector('.viewer img')?.getAttribute('src'), null, { timeout: 8000 });
    check(/Emirates/i.test((await viewer.getAttribute('aria-label')) ?? ''), 'the paper’s photo opens at once, its seller over it');
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(OUT, 'phone-paper-photo.png') });
    // «Инвойс» — its sheet among the supplier papers: the lines and the prices.
    await page.locator('[data-invoice-record="paper"]').tap();
    await page.waitForSelector(`[data-paper-sheet="${s.paper}"]`, { timeout: 8000 });
    check((await page.locator('.viewer').count()) === 0, 'the view closed, the paper’s sheet open');
    check(/45\.00/.test(await sheet().innerText()), 'the paper’s sheet: its lines with their prices');
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT, 'phone-paper-sheet.png') });

    // The receipt of an expense: its photo, «Расход» — the expense's sheet with the price per line.
    await page.goto(BASE + '#/search');
    await field.waitFor({ timeout: 20000 });
    await field.fill('прокладка');
    await top(`[data-invoice-hit="expense:${s.expense}"]`).waitFor({ timeout: 10000 });
    check((await top('[data-invoice-hit]').count()) === 2, 'in Russian too: «прокладка» finds the gaskets');
    await top(`[data-invoice-hit="expense:${s.expense}"]`).tap();
    await viewer.waitFor({ timeout: 8000 });
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUT, 'phone-receipt-photo.png') });
    await page.locator('[data-invoice-record="expense"]').tap();
    await sheet().locator('[data-paper-lines]').waitFor({ timeout: 8000 });
    check(/60\.00/.test(await sheet().locator('[data-paper-lines]').innerText()), 'the expense’s sheet: its positions with their price per piece');
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT, 'phone-expense-sheet.png') });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);

    // The board's own field.
    await page.goto(BASE + '#/');
    const boardField = top('input[type="search"]').first();
    await boardField.waitFor({ timeout: 20000 });
    await boardField.click();
    await boardField.fill('gasket');
    await top('[data-invoice-hits]').waitFor({ timeout: 10000 });
    check(true, 'the board’s field finds the invoices too');
    await boardField.fill('');

    // «Запчасти → Поставщики»: the bought line opens its invoice's photo, not the supplier's card.
    // (A garage with a few suppliers has no field on the phone — the search comes with its words, as the main search opens it.)
    await page.goto(BASE + '#/parts?tab=suppliers&q=' + encodeURIComponent('engine gasket'));
    await top(`[data-bought-paper="${s.paper}"]`).waitFor({ timeout: 10000 });
    check((await top('[data-bought-search] .invoice-hit-thumb').count()) >= 1, '«Брали по инвойсам»: the invoice’s photo at the row’s start');
    check((await top(`[data-invoice-hit="expense:${s.expense}"]`).count()) === 1 && (await top(`[data-invoice-hit="paper:${s.paper}"]`).count()) === 0, 'the expense’s receipt under it, the paper not twice');
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT, 'phone-suppliers-search.png') });
    await top(`[data-bought-paper="${s.paper}"]`).tap();
    await viewer.waitFor({ timeout: 8000 });
    check((await page.locator('[data-supplier-sheet], .mantine-Modal-content').count()) === 0, 'a tap — the invoice’s photo, not the supplier’s card');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(700);
    check((await viewer.count()) === 0, 'Escape closes the photo');

    // «Инвойсы поставщиков» searched by the line.
    await page.goto(BASE + '#/money/papers');
    await top('[data-papers]').waitFor({ timeout: 20000 });
    await top('input[type="search"]').first().fill('hose');
    await top(`[data-invoice-hit="expense:${s.expense}"]`).waitFor({ timeout: 10000 });
    check((await top('[data-paper]').count()) === 0, '«Инвойсы поставщиков»: a part typed — the invoices with it instead of the list');
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, 'phone-papers-search.png') });
    await ctx.close();

    // ---------------- a PC
    const pc = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
    await pc.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const desk = await pc.newPage();
    watch(desk);
    await desk.goto(BASE);
    await desk.waitForTimeout(2500);
    const d = await seed(desk);
    await desk.goto(BASE + '#/search');
    const deskField = desk.locator('.search-field input').first();
    await deskField.waitFor({ timeout: 20000 });
    await deskField.fill('engine gasket');
    await desk.locator('[data-invoice-hits]').first().waitFor({ timeout: 10000 });
    await desk.waitForTimeout(600);
    await desk.screenshot({ path: path.join(OUT, 'pc-search.png') });
    await desk.locator(`[data-invoice-hit="paper:${d.paper}"]`).click();
    await desk.locator('.viewer').waitFor({ timeout: 8000 });
    await desk.waitForTimeout(800);
    await desk.screenshot({ path: path.join(OUT, 'pc-photo.png') });
    check(true, 'a PC: the invoice’s photo opens from the search');
    await pc.close();
  } catch (e) {
    errors.push(String(e?.stack || e));
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.error('\nFAILED:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('\nall good');
})();
