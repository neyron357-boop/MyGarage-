const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { fromMore } = require('./boardlists.cjs');

/*
 * v1.106 — the owner's notes of 21/12: №105 «сделай так чтобы ИИ находил дубли и ошибки в позициях. также не логичность… смета с
 * передними амортизаторами где один копия и другой оригинал… 2 раза передних амортизаторов»; №106 «автовставка описания в каждой
 * позиции по ИИ»; №107 «добавить очередь на каждый заказ, например первым закончит эту машину, вторым эту, после ту». Every name made
 * up; the garage's AI played in the page (setAiTransport):
 * - a phone 390×844 with touch: the front shock absorber genuine and aftermarket on one job — said under the lines; «Клиенту» stops on
 *   it, «Оставить AFTERMARKET» takes the genuine off (with «Отменить») and the quote goes on by itself; a disc single — the AI's
 *   «×2» puts two; a line with a supplier's KYB offer — «AFTERMARKET · KYB» by itself with the app's mark;
 * - the board: two cars put in the queue — «1», «2» on their cards, first on the board; «Очередь» — order, a third added, one out;
 * - a PC 1440×900, English: the queue's badge on the card and in the menu; the issue under the lines.
 * Shots — test-results/v1106/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5181/ node e2e/v1106.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1106');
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

/** The garage's AI, played: the lines' look (a single disc — two), a supplier's words; anything else — no answer. */
async function fakeAi(page) {
  await page.evaluate(async () => {
    const ai = await import('/src/services/ai.ts');
    ai.setAiTransport(async (p, body) => {
      await new Promise((r) => setTimeout(r, 700));
      if (p === 'line-check') {
        const disc = body.lines.find((l) => /BRAKE DISC/.test(l.name) && l.qty === 1);
        return { issues: disc ? [{ kind: 'qty', lines: [disc.n], qty: 2, text: body.lang === 'ru' ? 'Тормозные диски меняют парой — 2 шт.' : 'Brake discs are changed in pairs — 2 pcs.', sure: 0.92 }] : [] };
      }
      throw new Error('e2e: no AI here');
    });
  });
}

/** A job: its lines with prices (the quote to send). */
async function seed(page, number, lines, make = 'Nissan', model = 'Urvan') {
  return page.evaluate(
    async ({ number, lines, make, model }) => {
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'Q', number }, make, model, name: 'Queue Check Test', phone: `050 6${number.slice(1)} 31`, docLanguage: 'en', complaint: 'Front noise', arrivedNow: true });
      const ids = [];
      for (const l of lines) ids.push((await addItem(o.id, { kind: l.kind ?? 'part', block: 'A', titleEn: l.name, unitPriceFils: l.fils ?? 30000, ...(l.detail ? { detail: l.detail } : {}) })).id);
      return { order: o.id, ids };
    },
    { number, lines, make, model },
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
    page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|e2e: no AI here/.test(m.text()) && errors.push(`${who} console: ${m.text()}`));
  };
  const item = (page, id) => page.evaluate(async (id) => (await import('/src/db/db.ts')).db.items.get(id), id);
  try {
    // 1. A phone 390×844.
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    watch(page, 'phone');
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
    await page.goto(BASE + '#/');
    await page.waitForTimeout(1200);

    // №105 — the owner's quote: one part twice, the original and the copy
    const a = await seed(page, '21061', [
      { name: 'FRONT SHOCK ABSORBER', detail: 'GENUINE', fils: 42000 },
      { name: 'SHOCK ABSORBER FRONT', detail: 'AFTERMARKET', fils: 26000 },
      { name: 'LABOUR CHARGE', kind: 'labor', fils: 20000 },
    ]);
    await page.goto(BASE + `#/orders/${a.order}`);
    await page.reload();
    await fakeAi(page);
    await top('[data-line-check-panel] [data-line-issue="samePart"]').waitFor({ timeout: 20000 });
    const said = (await top('[data-line-check-panel] [data-line-issue-text]').first().innerText()).replace(/\s+/g, ' ');
    check(/FRONT SHOCK ABSORBER/.test(said) && /GENUINE/.test(said) && /AFTERMARKET/.test(said), `under the lines: «${said}»`);
    await top('[data-line-check-panel]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${OUT}/01-phone-issue.png` });

    // «Клиенту»: stops on it
    await page.getByRole('button', { name: /^Клиенту/ }).first().tap();
    await page.locator('[data-lines-check-sheet] [data-line-issue="samePart"]').waitFor({ timeout: 10000 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/02-phone-before-quote.png` });
    // «Оставить AFTERMARKET»: the genuine off — the quote goes on by itself
    const keep = page.locator(`[data-lines-check-sheet] [data-issue-keep="${a.ids[1]}"]`);
    check((await keep.innerText()).includes('AFTERMARKET'), `the button says what stays: «${await keep.innerText()}»`);
    await keep.tap();
    await page.waitForTimeout(1500);
    const genuine = await item(page, a.ids[0]);
    check(!genuine || genuine.approvalState === 'cancelled', 'the genuine taken off');
    const dialog = page.locator('.mantine-Modal-content').filter({ hasText: /WhatsApp|Отправить/ }).last();
    await dialog.waitFor({ timeout: 10000 });
    check(true, 'the quote went on by itself: the send sheet open');
    await page.screenshot({ path: `${OUT}/03-phone-quote-goes.png` });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);

    // the AI: a single disc — «×2»
    const d = await seed(page, '21062', [{ name: 'FRONT BRAKE DISC', fils: 24000 }, { name: 'FRONT BRAKE PADS', fils: 18000 }], 'Kia', 'Sportage');
    await page.goto(BASE + `#/orders/${d.order}`);
    await page.reload();
    await fakeAi(page);
    await top('[data-line-check-panel] [data-issue-by="ai"]').waitFor({ timeout: 20000 });
    check(/парой/.test(await top('[data-issue-by="ai"] [data-line-issue-text]').innerText()), 'the AI’s issue in the manager’s words');
    await top('[data-line-check-panel]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${OUT}/04-phone-ai-qty.png` });
    await top('[data-issue-by="ai"] [data-issue-qty]').tap();
    await page.waitForTimeout(1200);
    check((await item(page, d.ids[0])).qty === 2, '«×2»: the disc is two');

    // №106: a supplier's KYB offer on a line — its description by itself, with the app's mark
    const s = await seed(page, '21063', [{ name: 'REAR SHOCK ABSORBERS', fils: 40000 }], 'Toyota', 'Hilux');
    await page.evaluate(async ({ id }) => {
      const { updateItem } = await import('/src/services/estimate.ts');
      const { uid } = await import('/src/db/db.ts');
      await updateItem(id, { offers: [{ id: uid(), kind: 'aftermarket', brand: 'KYB', costFils: 30000, supplierId: 'sup-e2e' }], supplierId: 'sup-e2e', costPriceFils: 30000 });
    }, { id: s.ids[0] });
    await page.waitForTimeout(3000);
    check((await item(page, s.ids[0])).detail === 'AFTERMARKET · KYB', `the description by itself: «${(await item(page, s.ids[0])).detail}»`);
    await page.goto(BASE + `#/orders/${s.order}`);
    await page.reload();
    await top('[data-auto-detail="offer"]').waitFor({ timeout: 20000 });
    await page.screenshot({ path: `${OUT}/05-phone-auto-detail.png` });

    // №107: the queue — two cars, then the sheet
    await page.evaluate(async (ids) => (await import('/src/services/workQueue.ts')).setQueue(ids), [d.order, a.order]);
    await page.goto(BASE + '#/');
    await page.reload();
    await top('.job-card-open .queue-badge').first().waitFor({ timeout: 20000 });
    const badges = await top('.job-card-open .queue-badge').allInnerTexts();
    check(badges.join(',') === '1,2', `on the cards: ${JSON.stringify(badges)}`);
    const firstBadge = await top('.job-card-open').first().locator('.queue-badge').innerText().catch(() => '');
    check(firstBadge === '1', 'the queue’s first car first on the board');
    await page.screenshot({ path: `${OUT}/06-phone-board.png` });
    await fromMore(page, 'queue');
    await page.locator('[data-queue-sheet]').waitFor({ timeout: 10000 });
    const order = await page.locator('[data-queue-sheet] [data-queue-car]').evaluateAll((els) => els.map((e) => e.getAttribute('data-queue-car')));
    check(order.join() === [d.order, a.order].join(), 'the sheet: in the queue’s order');
    await page.locator(`[data-queue-sheet] [data-queue-add="${s.order}"]`).tap();
    await page.waitForTimeout(800);
    check((await page.locator('[data-queue-sheet] [data-queue-car]').count()) === 3, 'a third car added');
    await page.screenshot({ path: `${OUT}/07-phone-queue-sheet.png` });
    await page.locator(`[data-queue-sheet] [data-queue-out="${d.order}"]`).tap();
    await page.waitForTimeout(800);
    const queueNow = await page.evaluate(async (ids) => Promise.all(ids.map(async (id) => (await (await import('/src/db/db.ts')).db.orders.get(id)).queue ?? null)), [d.order, a.order, s.order]);
    check(JSON.stringify(queueNow) === JSON.stringify([null, 1, 2]), `one out, the rest move up: ${JSON.stringify(queueNow)}`);
    await page.getByRole('button', { name: 'Отменить' }).last().tap();
    await page.waitForTimeout(800);
    const back = await page.evaluate(async (ids) => Promise.all(ids.map(async (id) => (await (await import('/src/db/db.ts')).db.orders.get(id)).queue ?? null)), [d.order, a.order, s.order]);
    check(JSON.stringify(back) === JSON.stringify([1, 2, 3]), `«Отменить»: as it was: ${JSON.stringify(back)}`);
    await ctx.close();

    // 2. A PC 1440×900, English.
    const desk = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
    await desk.addInitScript(() => (localStorage.setItem('mygarage.feedback', '0'), localStorage.setItem('mygarage.lang', 'en'), localStorage.getItem('mygarage.deskBoard') ?? localStorage.setItem('mygarage.deskBoard', '{"mode":"cards","looks":3}')));
    const pc = await desk.newPage();
    watch(pc, 'pc');
    await pc.goto(BASE + '#/');
    await pc.waitForTimeout(1500);
    const p1 = await seed(pc, '21064', [{ name: 'FRONT BRAKE PADS ORIGINAL', fils: 22000 }, { name: 'BRAKE PAD FRONT', detail: 'AFTERMARKET', fils: 12000 }], 'Hyundai', 'Tucson');
    const p2 = await seed(pc, '21065', [{ name: 'AIR FILTER', fils: 6000 }], 'Mitsubishi', 'Pajero');
    await pc.evaluate(async (ids) => (await import('/src/services/workQueue.ts')).setQueue(ids), [p2.order, p1.order]);
    await pc.goto(BASE + '#/');
    await pc.reload();
    await pc.locator(`[data-card="${p2.order}"][data-queued="1"]`).waitFor({ timeout: 20000 });
    const firstCard = await pc.locator('.dcard').first().getAttribute('data-card');
    check(firstCard === p2.order, 'PC: the queue’s first car first on the board');
    await pc.screenshot({ path: `${OUT}/08-pc-board.png` });
    await pc.locator(`[data-card="${p1.order}"]`).click({ button: 'right' });
    await pc.getByRole('menuitem', { name: /queue/i }).first().waitFor({ timeout: 5000 }).catch(() => undefined);
    await pc.waitForTimeout(300);
    await pc.screenshot({ path: `${OUT}/09-pc-menu.png` });
    await pc.keyboard.press('Escape');
    await pc.locator('[data-board-queue]').first().click();
    await pc.locator('[data-queue-sheet]').waitFor({ timeout: 10000 });
    await pc.waitForTimeout(400);
    await pc.screenshot({ path: `${OUT}/10-pc-queue-sheet.png` });
    await pc.keyboard.press('Escape');
    await pc.goto(BASE + `#/orders/${p1.order}`);
    await pc.reload();
    await pc.locator('[data-line-check-panel] [data-line-issue]').first().waitFor({ timeout: 20000 });
    const pcSaid = await pc.locator('[data-line-check-panel] [data-line-issue]').evaluateAll((els) => els.map((e) => e.getAttribute('data-line-issue')));
    check(pcSaid.includes('samePart') || pcSaid.includes('kinds'), `PC: the pads said twice: ${JSON.stringify(pcSaid)}`);
    await pc.screenshot({ path: `${OUT}/11-pc-job-issue.png` });
    await desk.close();
  } catch (e) {
    errors.push(String(e && e.stack ? e.stack : e));
  }
  await browser.close();
  if (errors.length) {
    console.log('ERRORS:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('v1.106 e2e: all ok');
})();
