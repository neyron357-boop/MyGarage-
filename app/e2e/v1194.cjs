const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.19.4 — a line's description (the owner's night list of 30/11, п. 7; a phone 390×844 with touch; every name made up):
 * - a part typed «BRAKE PADS USED 3 MONTHS WARRANTY»: its sheet offers «Из названия: USED · WARRANTY 3 MONTHS» — a tap leaves the
 *   name «BRAKE PADS» and the description; the chips show it; saved;
 * - the job's line says it under its name;
 * - the invoice's PDF prints it small under the name (its first page drawn by pdf.js → test-results/v1194/invoice.png).
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5191/ node e2e/v1194.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1194');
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
    const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
    const sheet = () => page.locator('.mantine-Modal-content').last();
    await page.goto(BASE + '#/');
    await page.waitForTimeout(1200);
    const job = await page.evaluate(async () => {
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'D', number: '91401' }, make: 'Toyota', model: 'Camry', name: 'Detail Test', phone: '050 300 9140', docLanguage: 'en', complaint: 'Brakes', arrivedNow: true });
      const it = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'BRAKE PADS USED 3 MONTHS WARRANTY', qty: 1, unitPriceFils: 20000 });
      return { id: o.id, item: it.id };
    });
    await page.goto(BASE + `#/orders/${job.id}`);
    await page.reload();
    await top('.list-row').filter({ hasText: 'BRAKE PADS' }).first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(500);
    await top('.list-row').filter({ hasText: 'BRAKE PADS' }).first().locator('.list-row-title, .row-title').first().tap().catch(async () => top('.list-row').filter({ hasText: 'BRAKE PADS' }).first().tap());
    await sheet().waitFor();
    await page.waitForTimeout(600);
    const move = sheet().locator('[data-detail-move]');
    check((await move.count()) === 1 && /USED · WARRANTY 3 MONTHS/.test(await move.innerText()), `п.7: the sheet offers the words of the name (${(await move.count()) ? await move.innerText() : '—'})`);
    await shot('01-sheet');
    await move.tap();
    await page.waitForTimeout(300);
    // (v1.160: one line under the name, its chips — a tap away)
    await sheet().locator('[data-part-words]').tap();
    await page.waitForTimeout(400);
    const detail = await sheet().locator('[data-detail-input]').inputValue();
    check(detail === 'USED · WARRANTY 3 MONTHS', `п.7: the description (${detail})`);
    check((await sheet().locator('[data-detail-chip="used"][data-active="true"]').count()) === 1 && (await sheet().locator('[data-detail-chip="w3"][data-active="true"]').count()) === 1, 'п.7: the chips show it');
    // v1.44: the warranties folded behind their chip, which says the one picked
    check(/3/.test(await sheet().locator('[data-detail-warranty]').innerText()), 'п.7: the warranty chip says «3 мес»');
    await sheet().locator('[data-detail-warranty]').tap();
    await page.waitForTimeout(350);
    await sheet().locator('[data-detail-chip="w6"]').tap();
    await page.waitForTimeout(200);
    check((await sheet().locator('[data-detail-input]').inputValue()) === 'USED · WARRANTY 6 MONTHS', 'п.7: another warranty — one of its group');
    await shot('02-chips');
    await sheet().getByRole('button', { name: 'Сохранить' }).last().tap();
    await sheet().waitFor({ state: 'detached', timeout: 10000 }).catch(() => undefined);
    await page.waitForTimeout(800);
    const saved = await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.items.get(id)), job.item);
    check(saved.titleEn === 'BRAKE PADS' && saved.detail === 'USED · WARRANTY 6 MONTHS', `п.7: saved — «${saved.titleEn}» / «${saved.detail}»`);
    check((await top('.line-detail-text').filter({ hasText: 'USED · WARRANTY 6 MONTHS' }).count()) === 1, 'п.7: the job’s line says it under its name');
    await shot('03-line');
    // the invoice: the description under the name
    const png = await page.evaluate(async (id) => {
      const { approveAll } = await import('/src/services/flow.ts');
      const { quickInvoice } = await import('/src/services/money.ts');
      const { invoicePdf } = await import('/src/services/documents.ts');
      const { loadPdfjs } = await import('/src/services/pdfText.ts');
      const { db } = await import('/src/db/db.ts');
      await approveAll(id);
      await quickInvoice(id, {});
      const inv = (await db.invoices.where('orderId').equals(id).toArray())[0];
      const file = await invoicePdf(inv.id);
      const pdfjs = await loadPdfjs();
      const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.blob.arrayBuffer()) }).promise;
      const p = await doc.getPage(1);
      const text = (await p.getTextContent()).items.map((x) => x.str).join(' ');
      const vp = p.getViewport({ scale: 2 });
      const c = document.createElement('canvas');
      c.width = vp.width;
      c.height = vp.height;
      await p.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      return { text, data: c.toDataURL('image/png').split(',')[1], lines: inv.lines.map((l) => l.detail ?? null) };
    }, job.id);
    fs.writeFileSync(`${OUT}/invoice.png`, Buffer.from(png.data, 'base64'));
    check(/BRAKE PADS/.test(png.text) && /USED · WARRANTY 6 MONTHS/.test(png.text), 'п.7: the invoice prints the description');
    check(png.lines.includes('USED · WARRANTY 6 MONTHS'), 'п.7: the invoice keeps it as it was');
    await ctx.close();
  } catch (e) {
    errors.push(String(e && e.stack ? e.stack : e));
  }
  await browser.close();
  if (errors.length) {
    console.log('ERRORS:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('v1.19.4 e2e: all ok');
})();
