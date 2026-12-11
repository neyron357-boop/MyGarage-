const fs = require('fs');
const path = require('path');
const { seed, launch } = require('./v1671.cjs');

/*
 * v1.68 — the owner: «при отправке расходов владельцу и т. д. нужно, чтобы скан и инвойс работы были в одном файле, но инвойс работы на
 * последней странице». An expense with a photographed A4 invoice (made up: v1671's seed) on a job with an issued invoice: its one file
 * is the paper's scan (an A4 page, a picture, no text) and then the job's invoice — its last page, its number on it. «Поделиться» of
 * the expense gives that one PDF (not the photo, not two files). Phone 390×844. Every name made up. Shots — test-results/v168/.
 *
 * Usage: BASE_URL=http://localhost:5173/ node e2e/v168.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v168');
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/favicon|ERR_|net::/.test(m.text()) && errors.push(`console: ${m.text()}`));
    await page.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    await page.goto(BASE + '#/');
    await page.waitForSelector('.nav-bar, .tab-bar, [data-tabbar]', { timeout: 30000 });
    const s = await seed(page);
    // The job it was bought for: an issued invoice.
    const job = await page.evaluate(async (expenseId) => {
      const { createCustomer, createVehicle } = await import('/src/services/customers.ts');
      const { createOrder } = await import('/src/services/orders.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const { quickInvoice } = await import('/src/services/money.ts');
      const { updateExpense } = await import('/src/services/ledger.ts');
      const { db } = await import('/src/db/db.ts');
      const c = await createCustomer({ name: 'Karim Test Logistics', phone: '+971501239876', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
      const v = await createVehicle(c.id, { plate: { emirate: 'DXB', code: 'K', number: '58213' }, make: 'Nissan', model: 'Patrol' });
      const o = await createOrder({ customerId: c.id, vehicleId: v.id, complaint: '', arrivedNow: true });
      await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'SHOCK ABSORBER FRONT', qty: 2, unitPriceFils: 45000 });
      await quickInvoice(o.id);
      await updateExpense(expenseId, { orderId: o.id, vehicleId: v.id, customerId: c.id });
      const inv = (await db.invoices.where('orderId').equals(o.id).toArray()).find((i) => i.type !== 'credit_note');
      return { orderId: o.id, number: inv.number };
    }, s.expenseId);
    // Its scan kept (made from the camera's file when the photo was added).
    const t0 = Date.now();
    let kept = false;
    while (!kept && Date.now() - t0 < 40000) {
      kept = await page.evaluate(async (id) => {
        const { db } = await import('/src/db/db.ts');
        return (await db.media.where('ownerId').equals(id).toArray()).some((m) => m.slot === 'scan');
      }, s.photoId);
      if (!kept) await page.waitForTimeout(500);
    }
    check(kept, 'the photo’s scan is kept');
    // The one file: pages, their text, sizes.
    const file = await page.evaluate(async (expenseId) => {
      const { expenseFilePdf } = await import('/src/services/documents.ts');
      const { loadPdfjs } = await import('/src/services/pdfText.ts');
      const f = await expenseFilePdf(expenseId);
      if (!f) return null;
      const pdfjs = await loadPdfjs();
      const doc = await pdfjs.getDocument({ data: new Uint8Array(await f.blob.arrayBuffer()) }).promise;
      const pages = [];
      for (let n = 1; n <= doc.numPages; n++) {
        const pg = await doc.getPage(n);
        const vp = pg.getViewport({ scale: 1 });
        const text = (await pg.getTextContent()).items.map((x) => x.str).join(' ');
        const ops = await pg.getOperatorList();
        const images = ops.fnArray.filter((op) => op === pdfjs.OPS.paintImageXObject || op === pdfjs.OPS.paintJpegXObject).length;
        pages.push({ w: Math.round(vp.width), h: Math.round(vp.height), text, images });
      }
      // The first page drawn, for the shot.
      const pg = await doc.getPage(1);
      const vp = pg.getViewport({ scale: 1 });
      const c = document.createElement('canvas');
      c.width = vp.width;
      c.height = vp.height;
      await pg.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      const last = await doc.getPage(doc.numPages);
      const lv = last.getViewport({ scale: 1 });
      const c2 = document.createElement('canvas');
      c2.width = lv.width;
      c2.height = lv.height;
      await last.render({ canvasContext: c2.getContext('2d'), viewport: lv }).promise;
      return { filename: f.filename, size: f.blob.size, scans: f.scans, pages, first: c.toDataURL('image/png'), last: c2.toDataURL('image/png') };
    }, s.expenseId);
    check(!!file, 'the expense has one file');
    if (file) {
      for (const [k, u] of [['first', file.first], ['last', file.last]]) fs.writeFileSync(path.join(OUT, `${k}.png`), Buffer.from(u.split(',')[1], 'base64'));
      const [first] = file.pages;
      const last = file.pages[file.pages.length - 1];
      check(file.pages.length >= 2, `scan and invoice — ${file.pages.length} pages`);
      check(file.scans.includes(s.photoId), 'the photo went in as its scan');
      check(first.w === 595 && first.h === 842 && first.images === 1 && !first.text.trim(), `page 1 — the scan: A4, one picture, no text (${JSON.stringify({ ...first, text: first.text.slice(0, 40) })})`);
      // pdf.js gives words in pieces: compared without spaces.
      const bare = (x) => x.replace(/\s+/g, '');
      check(bare(last.text).includes(bare(job.number)) && /TAXINVOICE/i.test(bare(last.text)), `the last page — the job’s invoice ${job.number} (${last.text.slice(0, 80)})`);
      check(file.pages.slice(0, -1).every((p) => !bare(p.text).includes(job.number)), 'the invoice only at the end');
      check(file.filename.endsWith('.pdf') && file.filename.includes(job.number), `the file’s name — ${file.filename}`);
    }
    // «Поделиться» of the expense: that one PDF, nothing else for the paper.
    await page.evaluate(() => {
      window.__shareGot = [];
      navigator.canShare = () => true;
      navigator.share = async (d) => {
        for (const f of d.files ?? []) window.__shareGot.push({ name: f.name, type: f.type, size: f.size });
      };
    });
    await page.goto(BASE + '#/money');
    await page.waitForTimeout(1500);
    await page.locator('.screen[data-role="top"] .list-row', { hasText: '2,941' }).first().click();
    const btn = page.locator('[data-share-entry]:not([data-loading])').last();
    await btn.waitFor({ timeout: 30000 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, 'sheet.png') });
    await btn.click();
    await page.waitForTimeout(800);
    const got = await page.evaluate(() => window.__shareGot);
    check(got.length === 1 && got[0].type === 'application/pdf' && got[0].name.includes(job.number), `«Поделиться» — one PDF, the scan and the invoice (${JSON.stringify(got)})`);
    check(!!file && Math.abs(got[0]?.size - file.size) < 64, 'the same file the boss gets');
    await ctx.close();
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
