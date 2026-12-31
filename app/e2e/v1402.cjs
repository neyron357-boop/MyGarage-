const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.40.2 — feedback #35 (the owner: «тут в пдф появляется один стейтмент и один инвойс, а у этого клиента 2 инвойса»). Every
 * name made up, the owner's sums:
 * - one private customer, two jobs of one car, each invoiced at «Готово» and the car left on credit; 2 000 paid on the second;
 * - the first's invoice changed («Изменить» — a credit note) and its new one never issued;
 * - his card → «Выписка с инвойсами»: two rows, the first «инвойс не выписан», «Выписать инвойс №…» under them; «PDF» — 2 pages;
 * - «Выписать инвойс №…» — the job's «Готово» window (its lines, its sum); issued — the row is its invoice, «PDF» — 3 pages;
 * - the job's own «Готово» window (the same body) still says its lines;
 * - a PC 1920×1014 in English (the owner's screen).
 * Shots — test-results/v1402/.
 *
 * Usage: BASE_URL=http://localhost:5173/ node e2e/v1402.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1402');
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

/** The owner's case: two jobs gone on credit, 2 000 paid on the second, the first's invoice cancelled by a credit note. */
async function seed(page, plate = '73764') {
  return page.evaluate(async (plate) => {
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { amendInvoice, approveAll, leaveOnDebt } = await import('/src/services/flow.ts');
    const { addPayment, quickInvoice } = await import('/src/services/money.ts');
    const { dubaiDate } = await import('/src/domain/dates.ts');
    const sig = () => new Blob(['sig'], { type: 'image/png' });
    const job = async (lines, customerId, vehicleId) => {
      const o = await checkIn({ vehicleId, plate: { emirate: 'AUH', code: '21', number: plate }, make: 'Ford', model: 'EcoSport', customerId, name: customerId ? '' : 'MR. Juan', phone: customerId ? '' : '056 626 0858', docLanguage: 'en', complaint: '', arrivedNow: true });
      for (const [title, aed, qty] of lines) await addItem(o.id, { kind: 'part', block: 'A', titleEn: title, qty, unitPriceFils: aed * 100 });
      await approveAll(o.id);
      const inv = await quickInvoice(o.id);
      await leaveOnDebt(o.id, { amountFils: inv.totalFils, dueDate: dubaiDate(), signature: sig() });
      return o;
    };
    const a = await job([
      ['ENGINE TIMING BELT', 380, 1],
      ['MAIN PULLEY', 420, 1],
      ['WATER PUMP', 650, 1],
    ]);
    const b = await job(
      [
        ['HEAD GASKET', 200, 1],
        ['HEAD VALVE', 75, 12],
        ['VALVE SEAL', 30, 12],
        ['MACHINE SHOP', 1110, 1],
      ],
      a.customerId,
      a.vehicleId,
    );
    await addPayment(b.id, { kind: 'payment', method: 'cash', amountFils: 200_000 });
    await amendInvoice(a.id);
    return { a: a.id, b: b.id, customer: a.customerId, n: a.number };
  }, plate);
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
    const shot = (name, p = page) => p.screenshot({ path: `${OUT}/${name}.png` });
    const top = (sel, o, p = page) => p.locator(`.screen[data-role="top"] ${sel}`, o);
    const sheet = (p = page) => p.locator('.mantine-Modal-content').last();
    const statement = (p = page) => p.locator('.mantine-Modal-content', { has: p.locator('[data-statement]') });
    const sumText = async (p = page) => (await statement(p).locator('[data-statement-sum]').innerText()).replace(/\s+/g, ' ');
    const pages = async () => {
      await page.locator('[data-pdf-viewer]').waitFor({ timeout: 30000 });
      await page.waitForFunction(() => document.querySelectorAll('[data-pdf-viewer] [data-page], [data-pdf-viewer] .pdfv-page').length > 0, null, { timeout: 30000 }).catch(() => undefined);
      await page.waitForTimeout(1200);
      return page.evaluate(() => document.querySelectorAll('[data-pdf-viewer] [data-page], [data-pdf-viewer] .pdfv-page').length);
    };

    await page.goto(BASE + '#/');
    await page.waitForTimeout(1500);
    const ids = await seed(page);
    check(!!ids.customer, 'two jobs on credit, the first one\'s invoice cancelled by a credit note');

    // 1. The statement: two rows, the first without an invoice — said; the button under them.
    await page.goto(BASE + `#/customers/${ids.customer}/about`);
    await top('.list-row', { hasText: 'Выписка с инвойсами' }).waitFor({ timeout: 20000 });
    await top('.list-row', { hasText: 'Выписка с инвойсами' }).tap();
    await statement().locator('[data-statement-line]').first().waitFor({ timeout: 10000 });
    await page.waitForTimeout(600);
    check((await statement().locator('[data-statement-line]').count()) === 2, 'both jobs listed');
    check(/инвойс не выписан/.test(await statement().locator(`[data-statement-line="${ids.a}"]`).innerText()), 'the job without an invoice says so');
    check((await statement().locator(`[data-statement-line="${ids.b}"] [data-statement-bare]`).count()) === 0, 'the invoiced one does not');
    const issue = statement().locator(`[data-statement-issue="${ids.a}"]`);
    check((await issue.count()) === 1 && (await issue.innerText()).includes(`Выписать инвойс №${ids.n}`), `«Выписать инвойс №${ids.n}» under the list`);
    check(/4,221\.00/.test(await sumText()) && /2,221\.00AED$/.test(await sumText()), `the owner's sums 4 221.00 − 2 000.00 = 2 221.00: «${await sumText()}»`);
    await shot('01-statement-bare');
    await statement().locator('[data-statement-pdf]').tap();
    const before = await pages();
    check(before === 2, `the PDF before: ${before} pages (the statement and one invoice)`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);

    // 2. «Выписать инвойс №…» — the «Готово» window: its lines, its sum, its day.
    await issue.tap();
    const confirm = page.locator('.mg-alert .mantine-Modal-content');
    await confirm.locator('[data-invoice-lines]').waitFor({ timeout: 10000 });
    await page.waitForTimeout(500);
    const words = (await confirm.innerText()).replace(/\s+/g, ' ');
    check(/Выписать инвойс\?/.test(words) && /ENGINE TIMING BELT/.test(words) && /WATER PUMP/.test(words) && /1,522\.50/.test(words), `the window: «${words.slice(0, 200)}»`);
    await shot('02-issue-window');
    await confirm.getByRole('button', { name: 'Выписать инвойс' }).tap();
    await page.waitForTimeout(1500);
    const row = await statement().locator(`[data-statement-line="${ids.a}"]`).innerText();
    check(new RegExp(`INV-\\d{4}-${ids.n}`).test(row) && !/инвойс не выписан/.test(row), `the row is its invoice now: «${row.replace(/\s+/g, ' ')}»`);
    check((await statement().locator('[data-statement-issue]').count()) === 0, 'no button any more');
    await shot('03-statement-issued');
    await statement().locator('[data-statement-pdf]').tap();
    const after = await pages();
    check(after === 3, `the PDF after: ${after} pages (the statement and both invoices)`);
    await shot('04-pdf');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);

    // 3. A PC 1920×1014 in English, as the owner's screen (a fresh customer in the same case).
    const desk = await browser.newContext({ viewport: { width: 1920, height: 1014 }, locale: 'en-GB' });
    await desk.addInitScript(() => {
      localStorage.setItem('mygarage.feedback', '0');
      localStorage.setItem('mygarage.lang', 'en');
    });
    const pc = await desk.newPage();
    pc.on('pageerror', (e) => errors.push(`pc: ${e.message}`));
    await pc.goto(BASE + '#/');
    await pc.waitForTimeout(1500);
    const pcIds = await seed(pc);
    await pc.goto(BASE + `#/customers/${pcIds.customer}`);
    const row2 = pc.locator('.list-row', { hasText: /Statement with invoices|Выписка с инвойсами/ }).first();
    await row2.waitFor({ timeout: 20000 });
    await row2.click();
    await statement(pc).locator('[data-statement-line]').first().waitFor({ timeout: 10000 });
    await pc.waitForTimeout(600);
    await shot('05-pc-statement', pc);
    await statement(pc).locator('[data-statement-issue]').click();
    await pc.locator('.mg-alert [data-invoice-lines]').waitFor({ timeout: 10000 });
    await pc.waitForTimeout(500);
    await shot('06-pc-issue-window', pc);
    await pc.keyboard.press('Escape');
    await pc.waitForTimeout(400);

    // 4. The job's own «Готово» window (the same body): the new invoice of the other job, from the job.
    await page.goto(BASE + '#/');
    await page.waitForTimeout(800);
    const j = await seed(page, '73765');
    await page.goto(BASE + `#/orders/${j.a}`);
    const done = top('button', { hasText: 'Готово' }).last();
    await done.waitFor({ timeout: 20000 });
    await page.waitForTimeout(600);
    await done.tap();
    await page.locator('.mg-alert [data-invoice-lines]').waitFor({ timeout: 10000 });
    await page.waitForTimeout(400);
    const jobWords = (await page.locator('.mg-alert .mantine-Modal-content').innerText()).replace(/\s+/g, ' ');
    check(/ENGINE TIMING BELT/.test(jobWords) && /MR\. Juan/.test(jobWords), `the job's «Готово» window as before: «${jobWords.slice(0, 160)}»`);
    await shot('07-job-done-window');
  } catch (e) {
    errors.push(`script: ${e.message}`);
    console.log(e);
  } finally {
    await browser.close();
  }
  console.log(errors.length ? `\n${errors.length} problem(s):\n${errors.join('\n')}` : '\nall ok');
  process.exit(errors.length ? 1 : 0);
})();
