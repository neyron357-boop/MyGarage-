const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.101 — the owner's notes of 20/12: №99 «добавить тут модуль документы клиента для хранения, чтобы потом можно было легко найти,
 * разные документы, например делаем за клиента пассинг или страховку и т.д.»; №100 «сделать защиту от случайных дублей». Every name
 * made up:
 * - a phone 390×844 with touch: a job with «RTA PASSING» agreed and an addition group; its copy in the addition — both lines say
 *   «Повтор», «Готово» says «Дважды» and takes the copy off (with «Отменить»); «Добавить позицию»: «RTA PASSING» typed — «✓ уже есть»,
 *   Enter asks «ещё раз?», a second Enter adds;
 * - the job's «…» → «Документы» → «Документ»: the kind is the job's (a passing), a PDF and the words kept; the customer's page and
 *   «Документы клиентов» show it, found by the plate;
 * - a PC 1440×900, English: the tile «Documents» beside the job, the document's sheet with its PDF row; «Customers’ documents».
 * Shots — test-results/v1101/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5181/ node e2e/v1101.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1101');
fs.mkdirSync(OUT, { recursive: true });
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');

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

/** A job doing an RTA passing for its customer: the passing agreed, an addition group made, the passing copied into it. */
async function seed(page, number, copy = true) {
  return page.evaluate(
    async ({ number, copy }) => {
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem, sendVersion } = await import('/src/services/estimate.ts');
      const { approveAll } = await import('/src/services/flow.ts');
      const { addLineGroup, copyToGroup } = await import('/src/services/lineGroups.ts');
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'U', number }, make: 'Kia', model: 'Carnival', name: 'Docs Twins Test', phone: `050 4${number.slice(1)} 20`, docLanguage: 'en', complaint: 'RTA', arrivedNow: true });
      const rta = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'RTA PASSING', unitPriceFils: 17000 });
      await sendVersion(o.id, { via: 'whatsapp' });
      await approveAll(o.id);
      const g2 = await addLineGroup(o.id);
      const made = copy ? await copyToGroup([rta.id], g2.id) : null;
      return { order: o.id, rta: rta.id, copy: made?.ids[0], group: g2.id };
    },
    { number, copy },
  );
}

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  const watch = (page, who) => {
    page.on('pageerror', (e) => errors.push(`${who} page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`${who} console: ${m.text()}`));
  };
  const rtaLines = (page, order) => page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.items.where('orderId').equals(id).toArray()).filter((i) => i.titleEn === 'RTA PASSING' && i.approvalState !== 'cancelled').length, order);
  try {
    // 1. A phone 390×844.
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    watch(page, 'phone');
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
    await page.goto(BASE + '#/');
    await page.waitForTimeout(1200);
    const a = await seed(page, '11011');
    await page.goto(BASE + `#/orders/${a.order}`);
    await page.reload();
    await top('[data-line-twin]').first().waitFor({ timeout: 20000 });
    // the copy is in the addition: its tab; the agreed one in the main works — each marked
    const marks = await top('[data-line-twin]').allInnerTexts();
    check(marks.length >= 1 && marks.every((m) => /^Повтор/.test(m)), `the twin marked on the job: ${JSON.stringify(marks)}`);
    await page.screenshot({ path: `${OUT}/01-phone-twin.png` });

    // «Готово»: «Дважды: RTA PASSING», «Убрать повтор · 1»
    await page.getByRole('button', { name: /^Готово/ }).first().tap();
    await page.locator('[data-invoice-twins]').waitFor({ timeout: 10000 });
    const said = (await page.locator('[data-invoice-twins]').innerText()).replace(/\s+/g, ' ');
    await page.waitForTimeout(500);
    check(/Дважды: RTA PASSING/.test(said) && /Убрать повтор · 1/.test(said), `«Готово» says it: «${said}»`);
    await page.screenshot({ path: `${OUT}/02-phone-done-twins.png` });
    await page.locator('[data-twin-remove]').tap();
    await page.locator('[data-invoice-twins]').waitFor({ state: 'detached', timeout: 10000 }).catch(() => undefined);
    check((await page.locator('[data-invoice-twins]').count()) === 0 && (await rtaLines(page, a.order)) === 1, '«Убрать повтор»: the copy off, the warning gone');
    await page.getByRole('button', { name: 'Отменить' }).last().tap();
    await page.waitForTimeout(800);
    check((await rtaLines(page, a.order)) === 2, '«Отменить»: the copy back');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Отмена' }).last().tap().catch(() => undefined);
    await page.waitForTimeout(600);

    // «Добавить позицию»: a name on the job — asked once, a second Enter adds
    const b = await seed(page, '11012', false);
    await page.goto(BASE + `#/orders/${b.order}`);
    await page.reload();
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().waitFor({ timeout: 20000 });
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().tap();
    const field = page.locator('.qa-field input');
    await field.waitFor({ timeout: 10000 });
    await field.fill('RTA PASSING');
    await page.locator('[data-qa-preview] [data-qa-have]').waitFor({ timeout: 5000 });
    check((await page.locator('[data-qa-preview] [data-qa-have]').innerText()).includes('уже есть'), 'typed: «✓ уже есть» by the field');
    await field.press('Enter');
    await page.locator('[data-qa-preview] [data-qa-have][data-again]').waitFor({ timeout: 5000 });
    await page.waitForTimeout(800);
    check((await rtaLines(page, b.order)) === 1, 'Enter once: asked («ещё раз?»), nothing added');
    await page.screenshot({ path: `${OUT}/03-phone-again.png` });
    await field.press('Enter');
    await page.waitForTimeout(1200);
    check((await rtaLines(page, b.order)) === 2, 'Enter again: added');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);

    // №99: the job's «…» → «Документы» → a new document (its kind — the job's passing), a PDF, its words
    await page.goto(BASE + `#/orders/${a.order}`);
    await page.reload();
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().waitFor({ timeout: 20000 });
    // (v1.108: the car's and the customer's things — on the «Машина» tab)
    await top('.job-tabs [data-tab="car"]').tap();
    await page.waitForTimeout(600);
    await top('[data-car-row="docs"]').first().tap();
    await page.locator('[data-docs-sheet] [data-doc-add]').waitFor({ timeout: 10000 });
    await page.locator('[data-docs-sheet] [data-doc-add]').tap();
    await page.locator('[data-doc-sheet]').waitFor({ timeout: 10000 });
    await page.waitForTimeout(500);
    check((await page.locator('[data-doc-kind="passing"][aria-checked="true"]').count()) === 1, 'a new document on the job: «Пассинг» by its line');
    await page.locator('input[data-doc-input]').last().setInputFiles({ name: 'rta-passing.pdf', mimeType: 'application/pdf', buffer: PDF });
    await page.locator('[data-doc-pdf]').waitFor({ timeout: 5000 });
    await page.locator('[data-doc-title] input, input[data-doc-title]').first().fill('rta test 2026');
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/04-phone-doc-sheet.png` });
    await page.locator('[data-doc-save]').tap();
    await page.waitForTimeout(1000);
    const kept = await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.clientDocs.where('orderId').equals(id).toArray()), a.order);
    check(kept.length === 1 && kept[0].kind === 'passing' && kept[0].title === 'RTA TEST 2026', `kept: ${JSON.stringify(kept.map((d) => [d.kind, d.title]))}`);
    await page.locator('[data-docs-sheet] [data-doc-row]').first().waitFor({ timeout: 5000 });
    await page.screenshot({ path: `${OUT}/05-phone-docs-list.png` });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);

    // the customer's page — its block; «Документы клиентов» — found by the plate
    const customerId = await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.orders.get(id)).customerId, a.order);
    await page.goto(BASE + `#/customers/${customerId}`);
    await page.reload();
    await top('[data-docs-block="1"]').waitFor({ timeout: 20000 });
    check(true, 'the customer’s page: «Документы · 1»');
    await top('[data-docs-block]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${OUT}/06-phone-customer.png` });
    await page.goto(BASE + '#/docs');
    await page.reload();
    await top('[data-docs-page]').waitFor({ timeout: 20000 });
    await top('input').first().fill('11011');
    await page.waitForTimeout(500);
    check((await top('[data-doc-row]').count()) === 1, '«Документы клиентов»: found by the plate');
    await page.screenshot({ path: `${OUT}/07-phone-docs-page.png` });
    await ctx.close();

    // 2. A PC 1440×900, English.
    const desk = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
    await desk.addInitScript(() => (localStorage.setItem('mygarage.feedback', '0'), localStorage.setItem('mygarage.lang', 'en')));
    const pc = await desk.newPage();
    watch(pc, 'pc');
    await pc.goto(BASE + '#/');
    await pc.waitForTimeout(1500);
    const c = await seed(pc, '11013');
    await pc.goto(BASE + `#/orders/${c.order}`);
    await pc.reload();
    await pc.locator('[data-line-twin]').first().waitFor({ timeout: 20000 });
    await pc.locator('.job-desk-actions').getByRole('button', { name: 'Documents' }).click();
    await pc.locator('[data-docs-sheet] [data-doc-add]').click();
    await pc.locator('[data-doc-sheet]').waitFor({ timeout: 10000 });
    await pc.locator('input[data-doc-input]').last().setInputFiles({ name: 'policy.pdf', mimeType: 'application/pdf', buffer: PDF });
    await pc.locator('[data-doc-kind="insurance"]').click();
    await pc.locator('[data-doc-pdf]').waitFor({ timeout: 5000 });
    await pc.waitForTimeout(400);
    await pc.screenshot({ path: `${OUT}/08-pc-doc-sheet.png` });
    await pc.locator('[data-doc-save]').click();
    await pc.waitForTimeout(800);
    await pc.keyboard.press('Escape');
    await pc.waitForTimeout(400);
    await pc.screenshot({ path: `${OUT}/09-pc-job-twin.png` });
    await pc.goto(BASE + '#/docs');
    await pc.reload();
    await pc.locator('[data-docs-page]').waitFor({ timeout: 20000 });
    await pc.waitForTimeout(500);
    check((await pc.locator('[data-doc-row]').count()) >= 1, 'PC «Customers’ documents»: the document kept');
    await pc.screenshot({ path: `${OUT}/10-pc-docs-page.png` });
    await desk.close();
  } catch (e) {
    errors.push(String(e && e.stack ? e.stack : e));
  }
  await browser.close();
  if (errors.length) {
    console.log('ERRORS:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('v1.101 e2e: all ok');
})();
