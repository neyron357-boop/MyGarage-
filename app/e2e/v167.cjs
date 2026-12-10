const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.67 — the owner's notes №50 and №51 (ZIP 10/12):
 * №50 «добавить кнопку скачивания квитанции платежа (receipt)»: «Учёт» → a job's payment → «Квитанция» — the receipt PDF in the
 *     app's viewer; its text: the number, «RECEIVED FROM», the sum in words, the invoice, paid so far, left.
 * №51 «после того как сфотографировал инвойсы расходов… чтобы отображались не как фото а как после сканирования в принтере, чтобы
 *     мог потом напечатать копии»: an expense with a photo of a paper (a sheet on a table, turned, in a shadow) — the sheet's tile
 *     is a scan (white, the table gone), the view shows the scan with «Фото» (back to the photo) and «Печать» (a PDF), «Печать»
 *     beside the tiles — a PDF of all the scans; a proof that is not a paper (a coloured picture) stays a photo.
 * A phone 390×844 with touch, then a PC 1440×900. Every name made up. Shots — test-results/v167/.
 *
 * Usage: BASE_URL=http://localhost:5173/ node e2e/v167.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v167');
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

/** The data: a job with an invoice and two payments, an expense with a photographed paper, an income with a coloured picture. */
async function seed(page) {
  return page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { createCustomer, createVehicle } = await import('/src/services/customers.ts');
    const { createOrder } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { addPayment, quickInvoice, addExpense } = await import('/src/services/money.ts');
    const { addIncome } = await import('/src/services/ledger.ts');
    const { addProofs } = await import('/src/services/proofs.ts');
    const c = await createCustomer({ name: 'Omar Test Trading', phone: '+971501112233', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    const v = await createVehicle(c.id, { plate: { emirate: 'DXB', code: 'H', number: '74997' }, make: 'Toyota', model: 'Hilux' });
    const o = await createOrder({ customerId: c.id, vehicleId: v.id, complaint: '', arrivedNow: true });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'WINDSHIELD GLASS', qty: 1, unitPriceFils: 100000 });
    await quickInvoice(o.id);
    await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: 60000 });
    const second = await addPayment(o.id, { kind: 'payment', method: 'card', amountFils: 45000 });
    // A paper on a dark table, turned, a shadow over one side: the photo a phone takes.
    const pic = (draw) => {
      const c = document.createElement('canvas');
      c.width = 1600;
      c.height = 1200;
      const g = c.getContext('2d');
      draw(g, c);
      return new Promise((r) => c.toBlob((b) => r(new File([b], 'photo.jpg', { type: 'image/jpeg' })), 'image/jpeg', 0.9));
    };
    const paper = await pic((g) => {
      g.fillStyle = '#4a3a2e';
      g.fillRect(0, 0, 1600, 1200);
      for (let i = 0; i < 40; i++) {
        g.fillStyle = `rgba(30,20,10,${0.1 + (i % 5) * 0.04})`;
        g.fillRect((i * 97) % 1600, (i * 53) % 1200, 120, 8);
      }
      g.save();
      g.translate(800, 600);
      g.rotate(0.12);
      g.fillStyle = '#e9e2d2';
      g.fillRect(-330, -470, 660, 940);
      g.fillStyle = '#222';
      g.font = 'bold 34px Arial';
      g.fillText('AL TEST AUTO PARTS LLC', -280, -400);
      g.font = '22px Arial';
      g.fillText('TAX INVOICE   No. 69676', -280, -350);
      for (let i = 0; i < 9; i++) {
        g.fillText(`MOUNTING SHOCK ABS ${i + 1}`, -280, -260 + i * 46);
        g.fillText(`${(120 + i * 15).toFixed(2)}`, 160, -260 + i * 46);
      }
      g.font = 'bold 28px Arial';
      g.fillText('TOTAL AED 1,302.00', -280, 250);
      g.strokeStyle = '#1f4fbf';
      g.lineWidth = 5;
      g.beginPath();
      g.arc(150, 360, 70, 0, Math.PI * 2);
      g.stroke();
      g.restore();
      // A shadow over the right of the photo.
      const sh = g.createLinearGradient(700, 0, 1600, 0);
      sh.addColorStop(0, 'rgba(0,0,0,0)');
      sh.addColorStop(1, 'rgba(0,0,0,0.45)');
      g.fillStyle = sh;
      g.fillRect(0, 0, 1600, 1200);
    });
    const parts = await db.expenseCategories.where('code').equals('parts').first();
    const exp = await addExpense({ date: new Date().toISOString().slice(0, 10), categoryId: parts.id, amountFils: 130200, vatFils: 6200, vendor: 'Al Test Auto Parts LLC', method: 'card', receipt: paper });
    // A coloured picture — not a paper (a part photographed as proof).
    const part = await pic((g) => {
      const gr = g.createRadialGradient(800, 600, 50, 800, 600, 700);
      gr.addColorStop(0, '#d23b2a');
      gr.addColorStop(1, '#2a3f8c');
      g.fillStyle = gr;
      g.fillRect(0, 0, 1600, 1200);
      g.fillStyle = '#f2c230';
      g.beginPath();
      g.arc(700, 500, 260, 0, Math.PI * 2);
      g.fill();
    });
    const inc = await addIncome({ amountFils: 20000, method: 'cash', category: 'other', note: 'Sold old battery test', date: new Date().toISOString().slice(0, 10) });
    await addProofs({ id: inc.id, source: 'income' }, [part]);
    const expense = Array.isArray(exp) ? exp[0] : exp;
    return { orderId: o.id, number: o.number, paymentId: second.id, receipt: second.receiptNumber, expenseId: expense.id ?? expense, incomeId: inc.id };
  });
}

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    for (const phone of [true, false]) {
      const ctx = await browser.newContext(
        phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true } : { viewport: { width: 1440, height: 900 }, locale: 'ru-RU' },
      );
      await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`console: ${m.text()}`));
      const tag = phone ? 'phone' : 'pc';
      const shot = (name) => page.screenshot({ path: `${OUT}/${tag}-${name}.png` });
      const sheet = () => page.locator('.mantine-Modal-content').last();
      await page.goto(BASE + '#/');
      await page.waitForTimeout(1500);
      const s = await seed(page);

      // №50: the receipt's text.
      const text = await page.evaluate(async (id) => {
        const { receiptPdf } = await import('/src/services/documents.ts');
        const { pdfTextItems } = await import('/src/services/pdfText.ts');
        const f = await receiptPdf(id);
        return { name: f.filename, text: (await pdfTextItems(f.blob)).map((i) => i.str).join(' ') };
      }, s.paymentId);
      check(text.name.startsWith(s.receipt), `receipt file name: ${text.name}`);
      for (const want of ['PAYMENT RECEIPT', s.receipt, 'RECEIVED FROM', 'Omar Test Trading', 'AED 450.00', 'Four Hundred Fifty UAE Dirhams Only', 'Card', 'Invoice total', 'AED 1,050.00', 'Paid to date', 'Balance due', 'PAID', 'Toyota Hilux', 'RECEIVED BY'])
        // Spaced letters (the title bar, the stamp) come as pieces: compared without spaces.
        check(text.text.replace(/\s+/g, '').includes(want.replace(/\s+/g, '')), `receipt says «${want}»`);

      // №50 in the money book: the payment's sheet → «Квитанция» → the viewer.
      await page.goto(BASE + '#/money');
      await page.waitForTimeout(1500);
      const payRow = page.locator(phone ? '.screen[data-role="top"] .list-row' : 'tr, .list-row', { hasText: '450' }).first();
      await payRow.click();
      await sheet().waitFor({ timeout: 10000 });
      const rb = sheet().locator('[data-payment-receipt]');
      check(await rb.isVisible(), 'payment sheet: «Квитанция» beside «Поделиться»');
      await page.waitForTimeout(400);
      await shot('1-payment-sheet');
      await rb.click();
      await page.locator('.pdfv .pdfv-page canvas').first().waitFor({ timeout: 20000 });
      await page.waitForTimeout(800);
      check(await page.locator('.pdfv').isVisible(), 'receipt in the PDF viewer');
      await shot('2-receipt');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(600);

      // №51: the expense with a photographed paper.
      const expRow = page.locator(phone ? '.screen[data-role="top"] .list-row' : 'tr, .list-row', { hasText: '1,302' }).first();
      await expRow.click();
      await sheet().waitFor({ timeout: 10000 });
      const tile = sheet().locator('.strip-tile [data-scan="paper"]').first();
      await tile.waitFor({ timeout: 20000 }).catch(() => undefined);
      check(await tile.isVisible(), 'expense sheet: the receipt photo shown as a scan');
      check(await sheet().locator('[data-scan-print-all]').isVisible(), '«Печать» beside the scans');
      await page.waitForTimeout(400);
      await shot('3-expense-scan-tile');
      // The scan's tile: white paper, no table.
      const light = await tile.locator('img').evaluate(async (img) => {
        await img.decode().catch(() => undefined);
        const c = document.createElement('canvas');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data;
        let white = 0;
        let dark = 0;
        for (let i = 0; i < d.length; i += 4) {
          const v = (d[i] + d[i + 1] + d[i + 2]) / 3;
          if (v > 235) white++;
          if (v < 90) dark++;
        }
        // The corners: paper, not the brown table.
        const corner = (x, y) => {
          const j = (y * c.width + x) * 4;
          return (d[j] + d[j + 1] + d[j + 2]) / 3;
        };
        return { white: white / (d.length / 4), dark: dark / (d.length / 4), corners: [corner(3, 3), corner(c.width - 4, 3), corner(3, c.height - 4), corner(c.width - 4, c.height - 4)], w: c.width, h: c.height };
      });
      check(light.white > 0.6 && light.dark > 0.005 && light.corners.every((v) => v > 200), `scan: paper white, print dark, no table at the corners — ${JSON.stringify(light)}`);
      check(light.h > light.w, `scan: the page upright (${light.w}×${light.h})`);
      // The view: the scan, «Фото», «Печать».
      await tile.click();
      await page.locator('.viewer [data-scan-toggle]').first().waitFor({ timeout: 10000 });
      await page.waitForTimeout(1500);
      check((await page.locator('.viewer [data-scan-toggle]').first().getAttribute('data-scan-toggle')) === 'photo', 'view: the scan, «Фото» to see the photo');
      await shot('4-view-scan');
      await page.locator('.viewer [data-scan-toggle]').first().click();
      await page.waitForTimeout(1200);
      check((await page.locator('.viewer [data-scan-toggle]').first().getAttribute('data-scan-toggle')) === 'scan', 'view: «Фото» — the photo, «Скан» back');
      await shot('5-view-photo');
      await page.locator('.viewer [data-scan-toggle]').first().click();
      await page.waitForTimeout(1200);
      await page.locator('.viewer [data-scan-print]').first().click();
      await page.locator('.pdfv .pdfv-page canvas').first().waitFor({ timeout: 30000 });
      await page.waitForTimeout(800);
      check(await page.locator('.pdfv').isVisible(), 'view: «Печать» — the scan as a PDF');
      await shot('6-scan-pdf');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
      // «Печать» beside the tiles: a PDF of the scans, one page.
      const pages = await page.evaluate(async (id) => {
        const { scansPdf } = await import('/src/services/documents.ts');
        const { proofsOf } = await import('/src/services/proofs.ts');
        const { paperKindOf } = await import('/src/services/paperScan.ts');
        const { loadPdfjs } = await import('/src/services/pdfText.ts');
        const list = await proofsOf(id);
        const f = await scansPdf(list.map((m) => ({ id: m.id, kind: paperKindOf(m) })), 'Scan - test');
        const pdfjs = await loadPdfjs();
        const doc = await pdfjs.getDocument({ data: new Uint8Array(await f.blob.arrayBuffer()) }).promise;
        return { pages: doc.numPages, name: f.filename, size: f.blob.size };
      }, s.expenseId);
      check(pages.pages === 1 && pages.size > 30000, `scans PDF: ${JSON.stringify(pages)}`);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(600);

      // A proof that is not a paper stays a photo.
      const incRow = page.locator(phone ? '.screen[data-role="top"] .list-row' : 'tr, .list-row', { hasText: '200' }).first();
      await incRow.click();
      await sheet().waitFor({ timeout: 10000 });
      await page.waitForTimeout(3500);
      check((await sheet().locator('.strip-tile [data-scan="paper"]').count()) === 0 && (await sheet().locator('.strip-tile .surface-soft').count()) >= 1, 'a coloured picture stays a photo');
      check((await sheet().locator('[data-scan-print-all]').count()) === 0, 'no «Печать» without a scan');
      await shot('7-not-paper');
      await ctx.close();
    }
  } catch (e) {
    errors.push(`script: ${e.message}`);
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
