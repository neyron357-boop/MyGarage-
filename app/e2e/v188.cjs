const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.88 — the owner's notes #67–#76 (16/12). A PC 1920×1014 (as the owner's) and an iPhone 12, the demo data and made-up products:
 * - #68: the PC's menu a strip of icons on every screen by default; its button opens it to its words (kept), and back;
 * - #72, #73: no «Заметки», no «Снимки» in it;
 * - #71: the board's ways — «Карточки», «Список» (no «Холст»);
 * - #70: the customers — the latest first (the «last visit» column the sort);
 * - #69: Money — the glance and the tabs stay as the book scrolls under them, its left column too;
 * - #76: «Нам должны» — «Список должников» opens one PDF;
 * - #74: a counted shelf row — its stepper begins where its words begin.
 * Screenshots — test-results/v188/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5173/ node e2e/v188.cjs
 */
const BASE = process.env.BASE_URL || process.argv[2] || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v188');
fs.mkdirSync(OUT, { recursive: true });
const SHELF = path.join(__dirname, '..', '..', 'server', 'ai-eval', 'media', 'shelf-1.jpg');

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
  const check = (ok, what, info) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}${ok || info === undefined ? '' : ' ' + JSON.stringify(info)}`);
    if (!ok) errors.push(what);
  };
  const watch = (page) => {
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket/.test(m.text()) && errors.push(`console: ${m.text()}`));
  };
  try {
    // ---------------- the PC
    const pc = await browser.newContext({ viewport: { width: 1920, height: 1014 }, deviceScaleFactor: 1, locale: 'ru-RU' });
    await pc.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const p = await pc.newPage();
    watch(p);
    const settle = (ms = 800) => p.waitForTimeout(ms);
    await p.goto(BASE + '#/settings?tab=data');
    await p.getByRole('button', { name: 'Загрузить демо-данные' }).click();
    await p.getByText('Демо-данные загружены').first().waitFor({ timeout: 30000 });
    await settle(1200);
    // A month's book longer than the window; a private customer gone on credit (made up).
    await p.evaluate(async () => {
      const { addIncome } = await import('/src/services/ledger.ts');
      for (let i = 0; i < 30; i++) await addIncome({ category: 'other', amountFils: 1000 + i * 100, method: 'cash', note: `V188 sample ${i + 1}` });
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const { approveAll, leaveOnDebt } = await import('/src/services/flow.ts');
      const { quickInvoice } = await import('/src/services/money.ts');
      const { dubaiDate } = await import('/src/domain/dates.ts');
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'Q', number: '18876' }, make: 'Nissan', model: 'Sunny', name: 'V188 Rahim', phone: '050 188 7788', docLanguage: 'en', complaint: '', arrivedNow: true });
      await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'BRAKE SERVICE', unitPriceFils: 45000 });
      await approveAll(o.id);
      await quickInvoice(o.id);
      await leaveOnDebt(o.id, { amountFils: 47250, dueDate: dubaiDate(), signature: new Blob(['sig'], { type: 'image/png' }) });
    });
    await settle(600);
    await p.addStyleTag({ content: '.mantine-Notifications-root { display: none !important; }' });
    const sideW = async () => Math.round((await p.locator('.desk-side').boundingBox())?.width ?? 0);

    // #68, #72, #73, #71 — the board
    await p.goto(BASE + '#/');
    await settle(1500);
    check((await sideW()) < 70, '#68: the menu a strip by default', await sideW());
    check((await p.locator('.desk-side [data-route="/notes"], .desk-side [data-route="/snaps"]').count()) === 0, '#72, #73: no «Заметки», no «Снимки» in the menu');
    check((await p.locator('.desk-side [data-route="/whatsapp"]').count()) === 1, '… WhatsApp still in it');
    check((await p.locator('.dboard-modes .dboard-tab').count()) === 3 && (await p.locator('.dboard-tab[data-mode="canvas"]').count()) === 0, '#71: «Карточки», «Список», «Список и машина» (v1.125) — no «Холст»');
    await p.screenshot({ path: path.join(OUT, 'pc-board-strip.png') });
    await p.locator('[data-side-toggle]').click();
    await settle(400);
    check((await sideW()) > 200, '#68: its button opens it to its words', await sideW());
    await p.screenshot({ path: path.join(OUT, 'pc-board-open.png') });
    await p.reload();
    await settle(1500);
    check((await sideW()) > 200, '… kept on this computer');
    await p.locator('[data-side-toggle]').click();
    await settle(300);
    check((await sideW()) < 70, '… and back to the strip');

    // #70 — the customers
    await p.goto(BASE + '#/customers');
    await p.locator('.dt tbody tr').first().waitFor({ timeout: 15000 });
    await settle(600);
    const sorted = await p.evaluate(() => [...document.querySelectorAll('.dt th')].find((th) => th.getAttribute('aria-sort') && th.getAttribute('aria-sort') !== 'none')?.textContent?.trim());
    check(/посещ|Последн/i.test(sorted ?? ''), '#70: the customers sorted by the latest', sorted);
    await p.screenshot({ path: path.join(OUT, 'pc-customers.png') });

    // #69 — Money: the head and the book's column stay
    await p.goto(BASE + '#/money');
    await p.locator('[data-money-head]').waitFor({ timeout: 15000 });
    await settle(1200);
    const place = () =>
      p.evaluate(() => ({
        head: Math.round(document.querySelector('[data-money-head]').getBoundingClientRect().top),
        side: Math.round(document.querySelector('.money-side')?.getBoundingClientRect().top ?? -1),
        row: Math.round(document.querySelector('.dt tbody tr')?.getBoundingClientRect().top ?? -1),
        th: Math.round(document.querySelector('.dt th')?.getBoundingClientRect().top ?? -1),
        headBottom: Math.round(document.querySelector('[data-money-head]').getBoundingClientRect().bottom),
        room: document.scrollingElement.scrollHeight - innerHeight,
      }));
    const before = await place();
    await p.mouse.move(1300, 700);
    await p.mouse.wheel(0, 600);
    await settle(700);
    const after = await place();
    check(before.room > 200, '… the book longer than the window', before);
    check(Math.abs(after.head - before.head) <= 1, '#69: the glance and the tabs stay', { before, after });
    check(after.side !== -1 && Math.abs(after.side - before.side) <= 1, '#69: the book\'s left column stays', { before, after });
    check(after.row < before.row - 100, '#69: the book scrolls', { before, after });
    check(after.th >= after.headBottom - 1, '#69: the table\'s head sticks under the glance, not under it', after);
    await p.screenshot({ path: path.join(OUT, 'pc-money-scrolled.png') });

    // #76 — the debtors' PDF
    await p.goto(BASE + '#/money?tab=debts');
    await settle(1500);
    const btn = p.locator('[data-debtors-pdf]');
    if (await btn.count()) {
      await p.screenshot({ path: path.join(OUT, 'pc-debts.png') });
      await btn.first().click();
      await p.locator('.pdfv').first().waitFor({ timeout: 30000 });
      await settle(2500);
      check(true, '#76: «Список должников» opens its PDF');
      await p.screenshot({ path: path.join(OUT, 'pc-debtors-pdf.png') });
      await p.keyboard.press('Escape');
    } else check(false, '#76: «Список должников» — the demo has private debtors');
    await pc.close();

    // ---------------- a phone: #74 — the stocktaking's row
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    watch(page);
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
    await page.goto(BASE);
    await page.waitForTimeout(2500);
    await page.evaluate(async () => {
      const { addShelfProduct, countShelf } = await import('/src/services/shelf.ts');
      const oil = await addShelfProduct({ name: 'SAMPLELUBE ULTRA 5W-30 4L', role: 'engineOil', brand: 'SAMPLELUBE', place: 'Shelf A' });
      await countShelf(oil.id, 20);
      const { setAiTransport } = await import('/src/services/ai.ts');
      setAiTransport(async (k) =>
        k !== 'shelf' ? {} : { isShelf: true, items: [{ name: 'SAMPLELUBE ULTRA 5W-30 4L', brand: 'SAMPLELUBE', role: 'engineOil', grade: '5W-30', litres: 4, partNumber: '', count: 5, openLitres: 0, sure: 0.92 }] },
      );
    });
    await page.goto(BASE + '#/parts/count');
    await top('[data-inventory="count"]').waitFor({ timeout: 15000 });
    await top('[data-camera-input]').first().setInputFiles(SHELF);
    await top('[data-inv-row]').first().waitFor({ timeout: 15000 });
    await page.waitForTimeout(600);
    const al = await page.evaluate(() => {
      const row = document.querySelector('.screen[data-role="top"] [data-inv-row]').closest('.list-row');
      const words = row.querySelector('.body, .title, [class*="title"]');
      const step = row.querySelector('.qty-stepper, [data-inv-row]');
      return { words: Math.round(words.getBoundingClientRect().left), step: Math.round(step.getBoundingClientRect().left) };
    });
    check(Math.abs(al.words - al.step) <= 2, '#74: the count begins where the row\'s words begin', al);
    await page.screenshot({ path: path.join(OUT, 'phone-count-row.png') });
    await ctx.close();
  } catch (e) {
    errors.push(`run: ${e.message}`);
    console.log(e);
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log(`\n${errors.length} problem(s):\n${errors.join('\n')}`);
    process.exit(1);
  }
  console.log('\nall ok');
})();
