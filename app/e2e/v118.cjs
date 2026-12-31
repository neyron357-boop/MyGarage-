const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.18, as the owner sees it (a phone 390×844 and a PC 1440×900; every name, plate and number is made up): a company's card
 * → «Инвойсы подрядчика» → a tyre shop's PDF of four pages (the garage's AI played in the page: one reading per page) →
 * the plan: a new job (no job of that car within two days), a line added to the car's job of the day before (its alignment
 * there already), another customer's car not billed, a page without a plate told → «Выполнить» — the new job invoiced on the
 * paper's day and left on debt, the other job's invoice issued again with the tyre; the same PDF again — «Уже загружено».
 * Screenshots — test-results/v118/.
 *
 * Usage: start the dev server afresh (npm run dev -- --port 5173), then: node e2e/v118.cjs (BASE_URL to aim elsewhere).
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v118');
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

/** A PDF of a few pages with words of their own (by hand: the AI is played, any PDF does). */
function tinyPdf(texts) {
  const objs = [];
  const n = texts.length;
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objs[2] = `<< /Type /Pages /Kids [${texts.map((_, k) => `${3 + k * 2} 0 R`).join(' ')}] /Count ${n} >>`;
  const font = 3 + n * 2;
  texts.forEach((tx, k) => {
    const stream = `BT /F1 28 Tf 60 760 Td (${tx}) Tj ET\nBT /F1 14 Tf 60 720 Td (made-up page ${k + 1}) Tj ET`;
    objs[3 + k * 2] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${4 + k * 2} 0 R /Resources << /Font << /F1 ${font} 0 R >> >> >>`;
    objs[4 + k * 2] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });
  objs[font] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  let out = '%PDF-1.4\n';
  const offs = [];
  for (let i = 1; i < objs.length; i++) {
    offs[i] = out.length;
    out += `${i} 0 obj\n${objs[i]}\nendobj\n`;
  }
  const xref = out.length;
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n` + offs.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, 'latin1');
}
const PDF = tinyPdf(['ACME TYRES 9001', 'ACME TYRES 9002', 'ACME TYRES 9003', 'ACME TYRES 9004']);
const HEAD = { isReceipt: true, vendor: 'ACME TYRES LLC', vendorTrn: '100000000000099', dateSure: true, confidence: 0.9 };
const READS = [
  { ...HEAD, invoiceNo: '9001', date: '2026-11-18', carText: 'VEH: DUBAI Q 71111 KM: 120500', items: [{ name: 'NOKIAN 195 R15C 8PR VAN', qty: 2, unitPrice: 320, total: 640 }, { name: 'JOB-FIXING BALANCING FOC', qty: 2, total: 0 }], subtotal: 640, total: 672 },
  { ...HEAD, invoiceNo: '9002', date: '2026-11-20', carText: 'VEH: DUBAI Q 72222', items: [{ name: 'NOKIAN 225/70 R17 108T', qty: 1, unitPrice: 490, total: 490 }, { name: 'JOB-WHEEL ALIGNMENT-4X4', qty: 1, unitPrice: 57.14, total: 57.14 }], subtotal: 547.14, total: 574.5 },
  { ...HEAD, invoiceNo: '9003', date: '2026-11-21', carText: 'VEH: DUBAI Q 73333', items: [{ name: 'JOB-WHEEL ALIGNMENT-SALOON', qty: 1, unitPrice: 47.62, total: 47.62 }], subtotal: 47.62, total: 50 },
  { ...HEAD, invoiceNo: '9004', date: '2026-11-22', carText: 'VEH:', items: [{ name: 'BATTERY ACME 55AH', qty: 1, unitPrice: 250, total: 250 }], subtotal: 250, total: 262.5 },
];

/** A company with two cars (one with a job the day before the paper, invoiced and on debt) and another customer's car. */
async function seed(page) {
  await page.goto(BASE + '#/');
  await page.waitForTimeout(800);
  await page.evaluate(async () => (await import('/src/services/demo.ts')).loadDemoData());
  return page.evaluate(async () => {
    const cust = await import('/src/services/customers.ts');
    const orders = await import('/src/services/orders.ts');
    const est = await import('/src/services/estimate.ts');
    const money = await import('/src/services/money.ts');
    const flow = await import('/src/services/flow.ts');
    const co = await cust.createCustomer({ name: 'FALCON FLEET LLC', companyName: 'FALCON FLEET LLC', phone: '', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'company' });
    const other = await cust.createCustomer({ name: 'Made Up Person', phone: '+971509998877', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    const a = await cust.createVehicle(co.id, { plate: { emirate: 'DXB', code: 'Q', number: '71111' }, make: 'Nissan', model: 'Urvan' });
    const b = await cust.createVehicle(co.id, { plate: { emirate: 'DXB', code: 'Q', number: '72222' }, make: 'Toyota', model: 'Hilux' });
    const c = await cust.createVehicle(other.id, { plate: { emirate: 'DXB', code: 'Q', number: '73333' }, make: 'Toyota', model: 'XA' });
    const jb = await orders.createOrder({ customerId: co.id, vehicleId: b.id, complaint: '', arrivedNow: true, day: '2026-11-19' });
    await est.addItem(jb.id, { kind: 'labor', block: 'A', titleEn: 'ALIGNMENT', unitPriceFils: 8000 });
    await money.quickInvoice(jb.id, { day: '2026-11-19' });
    const bb = await orders.loadOrderBundle(jb.id);
    await flow.leaveOnDebt(jb.id, { amountFils: orders.bundleAmountDue(bb), dueDate: '2026-12-07', signature: new Blob(['x'], { type: 'image/png' }) });
    return { co: co.id, a: a.id, b: b.id, c: c.id, jb: jb.id, jbNumber: jb.number };
  });
}

/** The garage's AI played in the page: the reading of each page of the PDF by its picture. */
async function playAi(page) {
  await page.evaluate(
    async ({ pdf, reads }) => {
      const bytes = Uint8Array.from(atob(pdf), (ch) => ch.charCodeAt(0));
      const ci = await import('/src/services/contractorImport.ts');
      const rc = await import('/src/services/receipts.ts');
      const ai = await import('/src/services/ai.ts');
      const pages = await ci.pagesOf([new File([bytes], 'acme.pdf', { type: 'application/pdf' })]);
      const pics = await Promise.all(pages.map((p) => rc.picture(p.blob, 2000)));
      const byPic = new Map(pics.map((p, k) => [p.data, reads[k]]));
      ai.setAiTransport(async (path, body) => (path === 'receipt' ? (byPic.get(body.image.data) ?? { isReceipt: false }) : {}));
    },
    { pdf: PDF.toString('base64'), reads: READS },
  );
}

async function run(browser, { phone }, check, errors) {
  const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true } : { viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
  await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
  const page = await ctx.newPage();
  const tag = phone ? 'phone' : 'pc';
  page.on('pageerror', (e) => errors.push(`${tag} page: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`${tag} console: ${m.text()}`));
  const shot = (name) => page.screenshot({ path: `${OUT}/${tag}-${name}.png` });
  const s = await seed(page);
  await page.goto(BASE + `#/customers/${s.co}/about`);
  await page.reload();
  await playAi(page);
  const row = page.getByText('Инвойсы подрядчика', { exact: true }).last();
  await row.waitFor({ timeout: 30000 });
  const upload = async () => {
    await row.click();
    await page.locator('[data-contractor-pick]').waitFor({ timeout: 10000 });
    await page.setInputFiles('[role=dialog] input[type=file]', { name: 'acme-november.pdf', mimeType: 'application/pdf', buffer: PDF });
    await page.locator('[data-contractor-apply]').waitFor({ timeout: 60000 });
    await page.waitForTimeout(400);
  };

  // 1. The plan
  await upload();
  const plan = await page.getByRole('dialog').innerText();
  check(/Новый заказ · 1/.test(plan) && /Q 71111/.test(plan), `${tag}: Q 71111 — a new job`);
  check(/Добавить в заказ · 1/.test(plan) && new RegExp(`№${s.jbNumber}`).test(plan), `${tag}: Q 72222 — added to №${s.jbNumber}`);
  check(/336.00 → 352.80/.test(plan), `${tag}: the tyre — the purchase with VAT 336.00, the sale 352.80`);
  check(/Машина другого клиента · 1/.test(plan) && /Made Up Person/.test(plan), `${tag}: Q 73333 — another customer's car`);
  check(/Без номера машины · 1/.test(plan) && /BATTERY ACME 55AH/.test(plan), `${tag}: the page without a plate told, with what it is for`);
  check(/Выполнить · 2/.test(plan), `${tag}: «Выполнить · 2»`);
  await shot('01-plan');

  // 2. Done
  await page.locator('[data-contractor-apply]').click();
  await page.locator('[data-contractor-statement]').waitFor({ timeout: 60000 });
  await page.waitForTimeout(400);
  const r = await page.evaluate(async (s) => {
    const { db } = await import('/src/db/db.ts');
    const { activeInvoice } = await import('/src/domain/invoice.ts');
    const orders = await import('/src/services/orders.ts');
    const of = async (vehicleId) =>
      Promise.all(
        (await db.orders.where('vehicleId').equals(vehicleId).toArray()).map(async (o) => {
          const b = await orders.loadOrderBundle(o.id);
          const inv = activeInvoice(b.invoices);
          return { stage: o.stage, backdated: !!o.backdated, km: o.mileageKm, lines: b.items.map((i) => [i.titleEn, i.qty, i.costPriceFils, i.unitPriceFils, i.fromInvoice?.no ?? '']), inv: inv && [inv.issuedAt.slice(0, 10), inv.totalFils], cn: b.invoices.filter((i) => i.type === 'credit_note').length, debt: b.debts.some((d) => d.status === 'open') };
        }),
      );
    return { a: await of(s.a), b: await of(s.b), c: await of(s.c) };
  }, s);
  const [a] = r.a;
  check(r.a.length === 1 && a.backdated && a.stage === 'delivered' && a.debt && a.km === 120500, `${tag}: Q 71111 — a new job of 18/11, handed over on debt (${JSON.stringify(a)})`);
  check(JSON.stringify(a.lines) === JSON.stringify([['TIRE NOKIAN 195 R15C 8PR VAN', 2, 33600, 35280, '9001']]) && a.inv?.[0] === '2026-11-18' && a.inv?.[1] === 74088, `${tag}: its tyres and its invoice of 18/11 — 740.88`);
  const [b] = r.b;
  check(b.lines.length === 2 && b.cn === 1 && b.inv?.[0] === '2026-11-19' && b.inv?.[1] === 65124 && b.debt, `${tag}: Q 72222 — the tyre added, its invoice issued again on 19/11 (${JSON.stringify(b.inv)})`);
  check(r.c.length === 0, `${tag}: Q 73333 — nothing`);
  const done = await page.getByRole('dialog').innerText();
  check(/Сделано: 2/.test(done) && /740.88/.test(done) && /651.24/.test(done), `${tag}: «Сделано: 2» with the invoices`);
  await shot('02-done');

  // 3. The same PDF again: nothing twice
  await page.getByRole('dialog').getByRole('button', { name: 'Закрыть' }).click();
  await page.waitForTimeout(500);
  await upload();
  const again = await page.getByRole('dialog').innerText();
  check(/Уже загружено · 2/.test(again) && /Делать нечего/.test(again), `${tag}: the same PDF again — «Уже загружено · 2», «Делать нечего»`);
  await shot('03-again');
  await page.getByRole('dialog').getByRole('button', { name: 'Другие файлы' }).waitFor();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);

  // 4. The new job, as the app shows it
  await page.goto(BASE + `#/orders/${(await page.evaluate(async (v) => (await (await import('/src/db/db.ts')).db.orders.where('vehicleId').equals(v).first()).id, s.a))}`);
  await page.reload();
  await page.waitForTimeout(1500);
  check(/NOKIAN/.test(await page.locator('body').innerText()), `${tag}: the new job shows its tyres`);
  await shot('04-job');
  await ctx.close();
}

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    await run(browser, { phone: true }, check, errors);
    await run(browser, { phone: false }, check, errors);
  } catch (e) {
    errors.push(String(e?.stack ?? e));
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log(`\n${errors.length} problem(s):\n${errors.join('\n')}`);
    process.exit(1);
  }
  console.log('\nv1.18: all good');
})();
