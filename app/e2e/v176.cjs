const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.76 — the owner: «если в позициях присутствует [рулевое управление] — автоматически, чтобы добавляло балансировку, alignment…
 * сумма фиксированная, 100 дирхамов»; «если я указываю колодки — автоматически диск скимминг… на каждый диск… передние колодки —
 * 2 диска по 30 дирхамов, 60». Every name made up. An iPhone 12 (390×844, touch) and a PC 1440×900:
 * - «Добавить позицию» → «TIE ROD END» — WHEEL ALIGNMENT 100.00 on the job by itself, marked «после TIE ROD END»;
 * - «FRONT BRAKE PADS» — DISC SKIMMING × 2 at 30 (60), «2 диска»;
 * - «REAR BRAKE PADS» — the same line, now × 4;
 * - the alignment taken off by hand — not back when another steering part comes;
 * - «Настройки → Оплата труда» — the section «Услуги к деталям» with the three rules; skimming off — the job's line goes;
 * - a PC: the same lines and the marks.
 * Screenshots — test-results/v176/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5173/ node e2e/v176.cjs
 */
const BASE = process.env.BASE_URL || process.argv[2] || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v176');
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

async function seed(page) {
  return page.evaluate(async () => {
    const { createCustomer, createVehicle } = await import('/src/services/customers.ts');
    const { createOrder } = await import('/src/services/orders.ts');
    const n = () => String(10000 + Math.floor(Math.random() * 80000));
    const c = await createCustomer({ name: 'V174 Karim', phone: '', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    const car = await createVehicle(c.id, { plate: { emirate: 'DXB', code: 'S', number: n() }, make: 'Toyota', model: 'Corolla' });
    const job = await createOrder({ customerId: c.id, vehicleId: car.id, complaint: 'Steering noise', arrivedNow: true });
    return job.id;
  });
}

const linesOf = (page, id) =>
  page.evaluate(async (id) => {
    const { db } = await import('/src/db/db.ts');
    const { byPosition } = await import('/src/domain/items.ts');
    const rows = (await db.items.where('orderId').equals(id).toArray()).filter((i) => i.approvalState !== 'cancelled').sort(byPosition);
    return rows.map((i) => ({ title: i.titleEn, qty: i.qty, net: i.unitPriceFils, follow: i.follow?.id ?? null, for: i.follow?.for ?? null }));
  }, id);

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  const watch = (page) => {
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket/.test(m.text()) && errors.push(`console: ${m.text()}`));
  };
  try {
    // ---------------- a phone
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
    await ctx.addInitScript(() => {
      localStorage.setItem('mygarage.feedback', '0');
      localStorage.setItem('mygarage.linesRec', '0');
    });
    const page = await ctx.newPage();
    watch(page);
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
    const sheet = () => page.locator('.mantine-Modal-content').last();
    await page.goto(BASE);
    await page.waitForTimeout(2500);
    const job = await seed(page);

    const addTyped = async (name) => {
      const field = sheet().locator('.qa-field input').first();
      await field.fill(name);
      const row = sheet().locator('.qa-row.qa-new').first();
      await row.waitFor({ timeout: 5000 });
      await row.tap();
      await page.waitForTimeout(1500);
    };

    await page.goto(BASE + '#/orders/' + job);
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(1500);
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().tap();
    await sheet().waitFor();
    await addTyped('TIE ROD END');
    await addTyped('FRONT BRAKE PADS');
    await sheet().locator('.mantine-Modal-close').tap();
    await page.waitForTimeout(1500);

    let got = await linesOf(page, job);
    const align = got.find((l) => l.follow === 'align');
    const skim = got.find((l) => l.follow === 'skim');
    check(!!align && align.title === 'WHEEL ALIGNMENT' && align.qty === 1 && align.net === 10000 && align.for.join() === 'TIE ROD END', `alignment 100 by itself (${JSON.stringify(align)})`);
    check(!!skim && skim.title === 'DISC SKIMMING' && skim.qty === 2 && skim.net === 3000, `disc skimming 2 × 30 (${JSON.stringify(skim)})`);
    const order = got.map((l) => l.title);
    check(order.indexOf('WHEEL ALIGNMENT') > order.indexOf('FRONT BRAKE PADS') && order[order.length - 1].startsWith('LABOUR'), `the services after the parts, the labour charge last (${order.join(' · ')})`);
    const alignMark = top('[data-follow="align"]').first();
    await alignMark.waitFor({ timeout: 5000 }).catch(() => {});
    // (the line-items rework, 18/12: a short mark on the row — «к детали»; after which lines and why — its title and the card)
    const why = (m) => m.evaluate((e) => e.closest('.app-set')?.getAttribute('title') ?? '');
    const alignText = (await alignMark.count()) ? await alignMark.innerText() : '';
    const alignWhy = (await alignMark.count()) ? await why(alignMark) : '';
    check(/к детали/.test(alignText) && /после TIE ROD END/.test(alignWhy), `the alignment: a short mark, why in its title: «${alignText}» / «${alignWhy}»`);
    const skimMark = top('[data-follow="skim"]').first();
    const skimWhy = (await skimMark.count()) ? await why(skimMark) : '';
    const skimRow = (await skimMark.count()) ? await skimMark.evaluate((e) => e.closest('.list-row')?.textContent ?? '') : '';
    check(/2 ×|× 2/.test(skimRow) && /после FRONT BRAKE PADS/.test(skimWhy), `the skimming: how many on its row, why in its title: «${skimRow}» / «${skimWhy}»`);
    await alignMark.scrollIntoViewIfNeeded().catch(() => {});
    await page.screenshot({ path: path.join(OUT, 'phone-job.png') });

    // Rear pads too — the same line, now four discs.
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().tap();
    await sheet().waitFor();
    await addTyped('REAR BRAKE PADS');
    await sheet().locator('.mantine-Modal-close').tap();
    await page.waitForTimeout(1500);
    got = await linesOf(page, job);
    const skims = got.filter((l) => l.follow === 'skim');
    check(skims.length === 1 && skims[0].qty === 4, `rear pads — the same skimming, × 4 (${JSON.stringify(skims)})`);

    // The alignment taken off by hand — another steering part does not bring it back.
    await page.evaluate(async (id) => {
      const { db } = await import('/src/db/db.ts');
      const { removeLines } = await import('/src/services/flow.ts');
      const a = (await db.items.where('orderId').equals(id).toArray()).find((i) => i.follow?.id === 'align');
      await removeLines([a.id]);
    }, job);
    await page.waitForTimeout(800);
    check(!(await linesOf(page, job)).some((l) => l.follow === 'align'), 'the alignment taken off by hand');
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().tap();
    await sheet().waitFor();
    await addTyped('BALL JOINT');
    await sheet().locator('.mantine-Modal-close').tap();
    await page.waitForTimeout(1500);
    got = await linesOf(page, job);
    check(!got.some((l) => l.follow === 'align'), 'taken off by hand — not back with another steering part');

    // Settings → «Оплата труда»: the section; skimming off — the job's line goes.
    await page.goto(BASE + '#/settings?tab=labour');
    const row = top('[data-follow-row="skim"]').first();
    await row.waitFor({ timeout: 15000 });
    check(/30/.test(await row.innerText()), `settings: skimming 30 a disc («${await row.innerText()}»)`);
    check((await top('[data-follow-row="align"]').count()) === 1 && (await top('[data-follow-row="acGas"]').count()) === 1, 'settings: the three rules');
    await row.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(OUT, 'phone-settings.png') });
    await row.tap();
    await sheet().waitFor();
    await page.screenshot({ path: path.join(OUT, 'phone-rule.png') });
    await sheet().locator('.mantine-Switch-track').first().tap();
    await sheet().locator('[data-follow-save]').first().tap();
    await page.waitForTimeout(2000);
    got = await linesOf(page, job);
    check(!got.some((l) => l.follow === 'skim'), 'skimming turned off — the job’s line goes');
    await ctx.close();

    // ---------------- a PC
    const pc = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
    await pc.addInitScript(() => {
      localStorage.setItem('mygarage.feedback', '0');
      localStorage.setItem('mygarage.linesRec', '0');
    });
    const desk = await pc.newPage();
    watch(desk);
    await desk.goto(BASE);
    await desk.waitForTimeout(2500);
    const pcJob = await seed(desk);
    await desk.goto(BASE + '#/orders/' + pcJob);
    await desk.locator('[data-add-line]').first().waitFor({ timeout: 20000 });
    await desk.waitForTimeout(1500);
    await desk.locator('[data-add-line]').first().click();
    const pcField = desk.locator('.mantine-Modal-content .qa-field input').last();
    await pcField.waitFor();
    for (const name of ['STEERING RACK', 'FRONT DISC PADS']) {
      await pcField.fill(name);
      await desk.locator('.mantine-Modal-content .qa-row.qa-new').last().click();
      await desk.waitForTimeout(1500);
    }
    await desk.keyboard.press('Escape');
    await desk.waitForTimeout(1500);
    const pcLines = await linesOf(desk, pcJob);
    check(pcLines.some((l) => l.follow === 'align' && l.net === 10000), `a PC: the alignment (${pcLines.map((l) => l.title).join(' · ')})`);
    check(pcLines.some((l) => l.follow === 'skim' && l.qty === 2), 'a PC: skimming × 2');
    await desk.locator('[data-follow="align"]').first().waitFor({ timeout: 8000 }).catch(() => {});
    check((await desk.locator('[data-follow]').count()) === 2, 'a PC: the marks on both lines');
    await desk.screenshot({ path: path.join(OUT, 'pc-job.png') });
    await pc.close();
  } catch (e) {
    errors.push(`script: ${e.message}`);
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log(`\n${errors.length} problem(s):\n- ${errors.join('\n- ')}`);
    process.exit(1);
  }
  console.log('\nall ok');
})();
