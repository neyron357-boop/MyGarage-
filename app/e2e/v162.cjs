const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.62 — the owner's list of 09/12 (phone 390×844 with touch; demo data only; the microphone is Chromium's own fake one):
 * 1. «Добавить позицию» records the talk: a red dot with its time by the title; the sheet closed — a voice note of the job,
 *    «Запись при добавлении позиций» in «История»; the switch in «Оформление» turns it off (no dot, no note).
 * 2. A suggestion tapped adds the line without a price (the history's price is not taken): «+ Цена» on it; the suggestions show
 *    no prices.
 * 3. The job's lines have no panel of the history's prices under them.
 * 4. The job's discount: the quote's lines at their own totals, the discount in the totals only (the PDF's text).
 * 5. The owner's check: «= sum with VAT» under the amounts, «140.00 × 2» on a line of two, the profit with VAT — the PDF's pages as
 *    pictures in test-results/v162/ to look at.
 *
 * Usage: start the dev server (npm run dev -- --port 5173), then: node e2e/v162.cjs [base url]
 */
const BASE = process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v162');

async function launch() {
  const args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'];
  for (const channel of [process.env.E2E_BROWSER, undefined, 'chrome', 'msedge'].filter((x, i) => x || i === 1)) {
    try {
      return await chromium.launch(channel ? { channel, args } : { args });
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ru-RU', hasTouch: true, isMobile: true, permissions: ['microphone'] });
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(`console: ${m.text()}`));
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
    const sheet = () => page.locator('.mantine-Modal-content').last();

    await page.goto(BASE + '#/settings?tab=data');
    await page.getByRole('button', { name: 'Загрузить демо-данные' }).click();
    await page.getByText('Демо-данные загружены').first().waitFor({ timeout: 60000 }); // (written for a few seconds — longer beside other scenarios)
    // A job of our own: a car with history for the suggestions, two bearings, a discount.
    const job = await page.evaluate(async () => {
      const { createCustomer, createVehicle } = await import('/src/services/customers.ts');
      const { createOrder } = await import('/src/services/orders.ts');
      const { addItem, updateItem } = await import('/src/services/estimate.ts');
      const { setDiscount } = await import('/src/services/discount.ts');
      const c = await createCustomer({ name: 'V162 Test', phone: '', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
      const car = await createVehicle(c.id, { plate: { emirate: 'DXB', code: 'Q', number: '16201' }, make: 'Toyota', model: 'Camry' });
      // An older job of this car: «FRONT BRAKE PADS» at 250 — the suggestion carries a price from it.
      const old = await createOrder({ customerId: c.id, vehicleId: car.id, complaint: '', arrivedNow: true });
      await addItem(old.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', qty: 1, unitPriceFils: 25000 });
      const o = await createOrder({ customerId: c.id, vehicleId: car.id, complaint: '', arrivedNow: true });
      const b = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT WHEEL BEARING LEFT & RIGHT', qty: 2, unitPriceFils: 18200 });
      await updateItem(b.id, { costPriceFils: 14000 });
      await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGE', qty: 1, unitPriceFils: 30000 });
      await setDiscount(o.id, { grossFils: 5000 });
      return { id: o.id };
    });
    await page.goto(BASE + '#/orders/' + job.id);
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(1200);

    // 3. No history panel under the lines.
    check((await top('[data-hist-offers]').count()) === 0, 'the job’s lines have no panel of the history’s prices');

    // 1. The talk recorded while lines are added.
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().tap();
    await sheet().waitFor();
    // v1.93: nothing records by itself — the button by the title starts it.
    await page.waitForTimeout(1500);
    check((await sheet().locator('[data-qa-rec]').count()) === 0 && (await sheet().locator('[data-qa-rec-start]').count()) === 1, 'v1.93: the sheet opens without recording — a «Запись» button by the title');
    await sheet().locator('[data-qa-rec-start]').tap();
    await sheet().locator('[data-qa-rec]').waitFor({ timeout: 5000 }).catch(() => {});
    check((await sheet().locator('[data-qa-rec]').count()) === 1, 'the button tapped — a red dot with its time by the title');
    check(await page.evaluate(() => document.activeElement?.closest('.qa-field') != null), 'the field keeps the focus (the keyboard stays)');
    await page.screenshot({ path: path.join(OUT, 'add-recording.png') });

    // 2. A suggestion tapped — the line without a price; no price shown in the suggestions.
    const field = sheet().locator('.qa-field input').first();
    await field.fill('FRONT BRAKE');
    const row = sheet().locator('.qa-row:not(.qa-new)').filter({ hasText: 'FRONT BRAKE PADS' }).first();
    await row.waitFor({ timeout: 5000 });
    // (a service's own price stays: v1.73)
    check((await sheet().locator('.qa-row .qa-price:not([data-svc-price])').count()) === 0, 'the suggestions show no prices');
    await row.tap();
    await page.waitForTimeout(4000);
    await page.screenshot({ path: path.join(OUT, 'add-suggestion.png') });
    await sheet().locator('.mantine-Modal-close').tap();
    await page.waitForTimeout(1500);
    const pads = await page.evaluate(async (id) => {
      const { db } = await import('/src/db/db.ts');
      const i = (await db.items.where('orderId').equals(id).toArray()).find((x) => x.titleEn === 'FRONT BRAKE PADS');
      return i ? { price: i.unitPriceFils, cost: i.costPriceFils ?? null } : null;
    }, job.id);
    check(!!pads && !pads.price && pads.cost === null, `the suggestion added without a price (${JSON.stringify(pads)})`);
    check((await top('.job-lines .list-row').filter({ hasText: 'FRONT BRAKE PADS' }).locator('.price-add').count()) === 1, 'its row says «+ Цена»');
    const note = await page.evaluate(async (id) => {
      const { db } = await import('/src/db/db.ts');
      for (let k = 0; k < 20; k++) {
        const n = (await db.notes.where('orderId').equals(id).toArray()).find((x) => x.heard);
        if (n) return { kind: n.kind, seconds: n.seconds, media: !!n.mediaId };
        await new Promise((r) => setTimeout(r, 250));
      }
      return null;
    }, job.id);
    check(!!note && note.kind === 'voice' && note.media && note.seconds >= 3, `the sheet closed — the talk is the job’s voice note (${JSON.stringify(note)})`);
    await page.goto(BASE + '#/orders/' + job.id + '?tab=notes');
    await top('[data-note-heard]').first().waitFor({ timeout: 10000 }).catch(() => {});
    check((await top('[data-note-heard]').count()) === 1, '«История» names it «Запись при добавлении позиций»');
    await page.screenshot({ path: path.join(OUT, 'history-note.png') });

    // Not tapped — no dot, no note.
    await page.goto(BASE + '#/orders/' + job.id);
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(800);
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().tap();
    await sheet().waitFor();
    await page.waitForTimeout(3500);
    check((await sheet().locator('[data-qa-rec]').count()) === 0, 'v1.93: the button not tapped — nothing recorded');
    await sheet().locator('.mantine-Modal-close').tap();
    await page.waitForTimeout(1200);
    const heardN = await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.notes.where('orderId').equals(id).toArray()).filter((x) => x.heard).length, job.id);
    check(heardN === 1, `switched off — no second note (${heardN})`);

    // 4. The discount: the quote's lines at their own totals.
    const quote = await page.evaluate(async (id) => {
      const { quotationPdf } = await import('/src/services/documents.ts');
      const { loadPdfjs } = await import('/src/services/pdfText.ts');
      const f = await quotationPdf(id);
      const pdfjs = await loadPdfjs();
      const doc = await pdfjs.getDocument({ data: new Uint8Array(await f.blob.arrayBuffer()) }).promise;
      const parts = [];
      for (let p = 1; p <= doc.numPages; p++) for (const it of (await (await doc.getPage(p)).getTextContent()).items) if ('str' in it) parts.push(it.str);
      return parts.join(' ');
    }, job.id);
    // 2 × 182 + VAT = 382.20; labour 300 + VAT = 315.00 — as they are, with a discount on the job
    check(quote.includes('382.20') && quote.includes('315.00') && (quote.match(/Discount/g) || []).length === 1, 'the quote: the lines at their own totals, the discount once in the totals');

    // 5. The owner's check as pictures.
    const pdf = await page.evaluate(async (id) => {
      const { ownerCheckFile } = await import('/src/services/ownerCheck.ts');
      const f = await ownerCheckFile(id, 'ru');
      const { loadPdfjs } = await import('/src/services/pdfText.ts');
      const pdfjs = await loadPdfjs();
      const doc = await pdfjs.getDocument({ data: new Uint8Array(await f.pdf.blob.arrayBuffer()) }).promise;
      const words = [];
      const pics = [];
      for (let p = 1; p <= doc.numPages; p++) {
        const pg = await doc.getPage(p);
        for (const it of (await pg.getTextContent()).items) if ('str' in it) words.push(it.str);
        const vp = pg.getViewport({ scale: 2 });
        const c = document.createElement('canvas');
        c.width = vp.width;
        c.height = vp.height;
        await pg.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
        pics.push(c.toDataURL('image/png').split(',')[1]);
      }
      return { text: words.join(' '), pics, msg: f.text };
    }, job.id);
    pdf.pics.forEach((b64, k) => fs.writeFileSync(path.join(OUT, `owner-check-p${k + 1}.png`), Buffer.from(b64, 'base64')));
    check(pdf.text.includes('140.00 × 2') && pdf.text.includes('182.00 × 2'), 'the owner’s check: one piece «140.00 × 2» and «182.00 × 2»');
    check(pdf.text.includes('= 294.00') && pdf.text.includes('= 382.20'), 'the owner’s check: «= sum with VAT» under the amounts');
    // In the boss's language (English here).
    check(pdf.text.includes('2 шт') || pdf.text.includes('2 pcs'), 'the owner’s check: «2 pcs» under the line’s name');
    // 416.20: since v1.76 the pads bring «DISC SKIMMING × 2» (63.00 with VAT) — the message below says the same.
    check(/(Прибыль|Profit)[^]*(С VAT|Incl\. VAT): AED 416\.20/.test(pdf.text), 'the owner’s check: the profit with VAT too');
    check(pdf.text.includes('= −50.00'), 'the owner’s check: the discount — without VAT, its VAT, «= −50.00»');
    check(/(Прибыль|Profit): .* \+ VAT .* = /.test(pdf.msg), `the message: the profit with VAT (${pdf.msg.split('\n').find((l) => /^(Прибыль|Profit)/.test(l))})`);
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
