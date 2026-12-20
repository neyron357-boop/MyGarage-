const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.100.1 — the owner's note #98: «там, где предлагает из стока, добавить кнопку «Нет», чтобы оно исчезло, оно постоянно отображается,
 * не могу убрать, хотя предложенный вариант не подходит». Every name made up:
 * - a phone 390×844 with touch: SPARK PLUGS × 8 on a job, 4 spark plugs on the shelf for any car — under the line «На складе · Нет ·
 *   Взять»; «Нет» — the panel gone, «Отменить» — back; «Нет» again — gone after a reload too, the shelf no longer says the job needs it;
 * - a phone 320×640: «Нет» and «Взять» whole, nothing past the panel's edge;
 * - a PC 1440×900: the same panel, «Нет» by the mouse.
 * Shots — test-results/v1001/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5191/ node e2e/v1001.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1001');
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

/** A shelf part and a job that wants it, typed through the app's own services. */
async function seed(page, number) {
  return page.evaluate(async (number) => {
    const { addStockPart } = await import('/src/services/stock.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const plugs = await addStockPart({ name: 'SPARK PLUGS', qty: 4, costFils: 3000, kind: 'oem' });
    const o = await checkIn({ plate: { emirate: 'DXB', code: 'S', number }, make: 'Land Rover', model: 'Range Rover Velar', name: 'Stock No Test', phone: `050 5${number.slice(1)} 10`, docLanguage: 'en', complaint: '', arrivedNow: true });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'CAMSHAFT SENSOR', unitPriceFils: 0 });
    const it = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'SPARK PLUGS', qty: 8, unitPriceFils: 0 });
    return { order: o.id, item: it.id, part: plugs.id };
  }, number);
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
  /** Whether «Нет» and «Взять» are whole and inside the panel. */
  const whole = (page, scope) =>
    page.evaluate((scope) => {
      const panel = document.querySelector(`${scope} [data-stock-panel]`);
      if (!panel) return 'no panel';
      const box = panel.getBoundingClientRect();
      for (const b of panel.querySelectorAll('[data-stock-no], [data-stock-take]')) {
        const r = b.getBoundingClientRect();
        const label = b.querySelector('.mantine-Button-label') ?? b;
        if (r.left < box.left - 0.5 || r.right > box.right + 0.5) return `${b.textContent} past the panel`;
        if (label.scrollWidth > label.clientWidth + 1) return `${b.textContent} cut`;
      }
      // the words are not squeezed by the buttons: «На складе · 4 шт.» whole, the column at least 110 px
      const head = panel.querySelector('.stock-offer-head');
      if (head && head.scrollWidth > head.clientWidth + 1) return `«${head.textContent}» cut`;
      const main = panel.querySelector('.hist-main');
      if (main && main.getBoundingClientRect().width < 110) return `the words ${Math.round(main.getBoundingClientRect().width)} px`;
      return 'ok';
    }, scope);
  try {
    // 1. A phone 390×844.
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    watch(page, 'phone');
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
    await page.goto(BASE + '#/');
    await page.waitForTimeout(1200);
    const a = await seed(page, '10011');
    await page.goto(BASE + `#/orders/${a.order}`);
    await page.reload();
    await top('[data-stock-panel]').first().waitFor({ timeout: 20000 });
    const text = (await top('[data-stock-panel]').innerText()).replace(/\s+/g, ' ');
    check(/На складе · 4 шт/.test(text) && /Нет/.test(text) && /Взять/.test(text), `the panel: «${text}»`);
    check((await whole(page, '.screen[data-role="top"]')) === 'ok', `390: «Нет» and «Взять» whole (${await whole(page, '.screen[data-role="top"]')})`);
    await page.screenshot({ path: `${OUT}/01-phone-panel.png` });

    await top('[data-stock-no]').tap();
    await top('[data-stock-panel]').waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined);
    check((await top('[data-stock-panel]').count()) === 0, '«Нет»: the panel gone at once');
    let line = await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.items.get(id)), a.item);
    check(JSON.stringify(line.stockNo) === JSON.stringify([a.part]) && !line.fromStock && line.costPriceFils === undefined, `«Нет»: only the line's mark (${JSON.stringify(line.stockNo)})`);
    await page.screenshot({ path: `${OUT}/02-phone-no.png` });
    await page.getByRole('button', { name: 'Отменить' }).last().tap();
    await top('[data-stock-panel]').first().waitFor({ timeout: 10000 }).catch(() => undefined);
    check((await top('[data-stock-panel]').count()) === 1, '«Отменить»: the panel back');
    await top('[data-stock-no]').tap();
    await page.waitForTimeout(600);
    await page.reload();
    await top('.list-row').filter({ hasText: 'SPARK PLUGS' }).first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(1500);
    check((await top('[data-stock-panel]').count()) === 0, 'after a reload: not offered again');

    // The shelf: the part is there, no job waits for it now.
    await page.goto(BASE + '#/parts?tab=stock');
    await page.reload();
    await top('[data-stock-left="4"]').first().waitFor({ timeout: 20000 });
    check((await top(`[data-stock-fit="${a.item}"]`).count()) === 0, 'the shelf: 4 left, the job not said to need it');
    await page.screenshot({ path: `${OUT}/03-phone-shelf.png` });
    await ctx.close();

    // 2. A phone 320×640: both buttons whole.
    const small = await browser.newContext({ viewport: { width: 320, height: 640 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
    await small.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const sp = await small.newPage();
    watch(sp, '320');
    await sp.goto(BASE + '#/');
    await sp.waitForTimeout(1200);
    const b = await seed(sp, '10012');
    await sp.goto(BASE + `#/orders/${b.order}`);
    await sp.reload();
    await sp.locator('.screen[data-role="top"] [data-stock-panel]').first().waitFor({ timeout: 20000 });
    check((await whole(sp, '.screen[data-role="top"]')) === 'ok', `320: «Нет» and «Взять» whole (${await whole(sp, '.screen[data-role="top"]')})`);
    await sp.evaluate(() => document.querySelector('.screen[data-role="top"] [data-stock-panel]').scrollIntoView({ block: 'center' }));
    await sp.waitForTimeout(400);
    await sp.screenshot({ path: `${OUT}/04-phone-320.png` });
    await small.close();

    // 3. A PC 1440×900, English: «No» by the mouse.
    const desk = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
    await desk.addInitScript(() => (localStorage.setItem('mygarage.feedback', '0'), localStorage.setItem('mygarage.lang', 'en')));
    const pc = await desk.newPage();
    watch(pc, 'pc');
    await pc.goto(BASE + '#/');
    await pc.waitForTimeout(1500);
    const c = await seed(pc, '10013');
    await pc.goto(BASE + `#/orders/${c.order}`);
    await pc.reload();
    await pc.locator('[data-stock-panel]').first().waitFor({ timeout: 20000 });
    check((await whole(pc, 'body')) === 'ok', `PC: both buttons whole (${await whole(pc, 'body')})`);
    await pc.screenshot({ path: `${OUT}/05-pc-panel.png` });
    await pc.locator('[data-stock-no]').click();
    await pc.locator('[data-stock-panel]').waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined);
    check((await pc.locator('[data-stock-panel]').count()) === 0, 'PC: «No» — the panel gone');
    await pc.screenshot({ path: `${OUT}/06-pc-no.png` });
    await desk.close();
  } catch (e) {
    errors.push(String(e && e.stack ? e.stack : e));
  }
  await browser.close();
  if (errors.length) {
    console.log('ERRORS:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('v1.100.1 e2e: all ok');
})();
