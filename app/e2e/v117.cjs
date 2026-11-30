const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.17, as the owner sees it (a phone 390×844 and a PC 1440×900; every name and number is made up): «Дублировать» — a job with
 * one quote and one invoice to be split into two invoices: «…» → «Дублировать» — the job's lines, every one picked; one taken
 * off; «Создать копию» — the copy opens at once (its eyebrow «копия №…», the lines as drafts, no invoice), «Отменить» takes it
 * away and comes back; again — the copy stays, «Готово» on it issues its own invoice; the original keeps its invoice.
 * Screenshots — test-results/v117/.
 *
 * Usage: start the dev server afresh (npm run dev -- --port 5173), then: node e2e/v117.cjs (BASE_URL to aim elsewhere).
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v117');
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

/** A job of three lines, agreed and invoiced — as the owner's: one quote, one invoice. */
async function seed(page) {
  await page.goto(BASE + '#/');
  await page.waitForTimeout(800);
  await page.evaluate(async () => (await import('/src/services/demo.ts')).loadDemoData());
  return page.evaluate(async () => {
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { approveAll } = await import('/src/services/flow.ts');
    const { quickInvoice } = await import('/src/services/money.ts');
    const o = await checkIn({ plate: { emirate: 'DXB', code: 'L', number: '71717' }, make: 'Nissan', model: 'Patrol', name: 'Split Invoice Co', phone: '050 999 1717', docLanguage: 'en', complaint: 'Service and brakes', arrivedNow: true });
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'FULL SERVICE', unitPriceFils: 45000 });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', unitPriceFils: 38000 });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE DISCS', unitPriceFils: 92000 });
    await approveAll(o.id);
    const inv = await quickInvoice(o.id);
    return { id: o.id, number: o.number, invoice: inv.id };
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
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`console: ${m.text()}`));
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
    const shot = (name, p = page) => p.screenshot({ path: `${OUT}/${name}.png` });
    const job = await seed(page);
    const jobsOf = () => page.evaluate(async (id) => {
      const { db } = await import('/src/db/db.ts');
      return (await db.orders.toArray()).filter((o) => o.copyOf?.id === id).map((o) => o.id);
    }, job.id);

    // opened as the app opens it: a reload gives the router its steps (a jump by the address alone leaves «Назад» nothing to count)
    await page.goto(BASE + `#/orders/${job.id}`);
    await page.reload();
    await top('.list-row').first().waitFor({ timeout: 30000 });
    const openSheet = async () => {
      await top('button[aria-label="Ещё"]').first().click();
      await page.getByRole('dialog').locator('.action-tile').first().waitFor();
      const tile = page.getByRole('dialog').locator('.action-tile', { hasText: 'Дублировать' });
      check((await tile.count()) === 1, '«…» has «Дублировать»');
      await tile.click();
      await page.locator('[data-job-copy]').waitFor({ timeout: 10000 });
      await page.waitForTimeout(500);
    };

    // 1. The sheet: every line picked; one taken off
    await openSheet();
    const rows = page.locator('[data-copy-line]');
    check((await rows.count()) === 3, `the sheet: the job's three lines (${await rows.count()})`);
    check((await page.locator('[data-copy-line][aria-pressed="true"]').count()) === 3, 'the sheet: every line picked');
    await shot('phone-01-sheet-all');
    await rows.filter({ hasText: 'FULL SERVICE' }).click();
    await rows.filter({ hasText: 'FRONT BRAKE PADS' }).click();
    check((await page.locator('[data-copy-line][aria-pressed="true"]').count()) === 1, 'the sheet: two taken off — one left');
    check(/Создать копию · 1/.test(await page.locator('[data-copy-make]').innerText()), 'the button: «Создать копию · 1 · …»');
    await shot('phone-02-sheet-one');

    // 2. Made: the copy opens; «Отменить» takes it away
    await page.locator('[data-copy-make]').click();
    await page.waitForFunction((n) => /копия №/.test(document.querySelector('.screen[data-role="top"]')?.textContent ?? ''), job.number, { timeout: 15000 });
    await page.waitForTimeout(600);
    const copies = await jobsOf();
    check(copies.length === 1, `a copy made (${copies.length})`);
    check(new RegExp(`копия №${job.number}`).test(await page.locator('.screen[data-role="top"]').innerText()), `the copy says «копия №${job.number}»`);
    check(!/Был сегодня/.test(await page.locator('.screen[data-role="top"]').innerText()), 'the copy: the original is not its «earlier visit»');
    const copyLines = await page.evaluate(async (id) => {
      const { db } = await import('/src/db/db.ts');
      return (await db.items.where('orderId').equals(id).toArray()).map((i) => [i.titleEn, i.approvalState]);
    }, copies[0]);
    check(JSON.stringify(copyLines) === JSON.stringify([['FRONT BRAKE DISCS', 'draft']]), `the copy: the discs as a draft (${JSON.stringify(copyLines)})`);
    const toast = page.locator('.mantine-Notification-root', { hasText: 'Копия №' });
    check((await toast.count()) > 0, 'a toast «Копия №… · Отменить»');
    await shot('phone-03-copy-opened');
    await toast.getByRole('button', { name: 'Отменить' }).first().click();
    await page.waitForTimeout(1200);
    check((await jobsOf()).length === 0, '«Отменить»: the copy is gone');
    check(!/копия №/.test(await page.locator('.screen[data-role="top"]').innerText()) && (await top('.list-row').count()) > 0, '«Отменить»: back on the original');

    // 3. Again — kept: «Готово» on the copy issues its own invoice; the original keeps its own
    await openSheet();
    await page.locator('[data-copy-line]').filter({ hasText: 'FULL SERVICE' }).click();
    await page.locator('[data-copy-make]').click();
    await page.waitForFunction(() => /копия №/.test(document.querySelector('.screen[data-role="top"]')?.textContent ?? ''), null, { timeout: 15000 });
    const [copyId] = await jobsOf();
    const r = await page.evaluate(async ({ copyId, orig }) => {
      const { quickInvoice } = await import('/src/services/money.ts');
      const { db } = await import('/src/db/db.ts');
      const inv = await quickInvoice(copyId);
      const theirs = await db.invoices.where('orderId').equals(orig).toArray();
      return { copyTotal: inv.totalFils, copyNo: inv.number, original: theirs.map((i) => [i.id, i.type]) };
    }, { copyId, orig: job.id });
    check(r.copyTotal > 0 && r.original.length === 1 && r.original[0][0] === job.invoice, `the copy's own invoice (${r.copyNo}); the original's as it was`);
    await page.waitForTimeout(800);
    await shot('phone-04-copy-invoiced');
    await ctx.close();

    // 4. A PC: the tile beside the job
    const desk = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
    await desk.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const p = await desk.newPage();
    p.on('pageerror', (e) => errors.push(`pc page: ${e.message}`));
    const pj = await seed(p);
    await p.goto(BASE + `#/orders/${pj.id}`);
    const tile = p.locator('.action-tile', { hasText: 'Дублировать' }).first();
    await tile.waitFor({ timeout: 30000 });
    await tile.click();
    await p.locator('[data-job-copy]').waitFor({ timeout: 10000 });
    await p.waitForTimeout(500);
    check((await p.locator('[data-copy-line]').count()) === 3, 'PC: the sheet with the three lines');
    await shot('pc-01-sheet', p);
    await desk.close();
  } catch (e) {
    errors.push(String(e?.stack || e));
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.error(`\n${errors.length} problem(s):\n` + errors.join('\n'));
    process.exit(1);
  }
  console.log('\nall ok');
})();
