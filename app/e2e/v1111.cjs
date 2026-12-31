const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.111 — the owner's notes of 23/12: №127 — an expense on credit: the shop and the one the garage owes are two; №126 — the car of a
 * money entry found by its photo. (№128 — the golden rule of buying: the customer, then the owner, then the shop — e2e/buyok.cjs.)
 * Every name, number and sum made up. Shots — test-results/v1111/. `DARK=1` — the dark theme, `LANG_UI=en` — English, `W=320` — the phone's width,
 * `ONLY=127` — one note.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5173/ node e2e/v1111.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const EN = process.env.LANG_UI === 'en';
const DARK = !!process.env.DARK;
const W = Number(process.env.W || 390);
const ONLY = process.env.ONLY || '';
const OUT = path.join(__dirname, '..', 'test-results', `v1111${EN ? '-en' : ''}${DARK ? '-dark' : ''}${W !== 390 ? `-${W}` : ''}`);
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

/** The garage of the notes: shops, the one who pays for them, cars in the garage and gone. */
async function seed(page) {
  await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { ensureSeed } = await import('/src/services/seed.ts');
    const { setOpeningBalances } = await import('/src/services/ledger.ts');
    await ensureSeed();
    await setOpeningBalances(120_000, 0);
    const at = '2026-10-01T08:00:00.000Z';
    await db.suppliers.bulkPut([
      { id: 's-shop', name: 'New Diamond Auto Spare Parts', phone: '+971501110001', makes: ['Toyota'], createdAt: at },
      { id: 's-payer', name: 'AHMAD', phone: '+971501110002', createdAt: at },
      { id: 's-third', name: 'Star Radiators', phone: '+971501110003', createdAt: at },
    ]);
  });
}

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  const open = async (opts, init = {}) => {
    const ctx = await browser.newContext({ locale: EN ? 'en-US' : 'ru-RU', colorScheme: DARK ? 'dark' : 'light', ...opts });
    await ctx.addInitScript(
      ({ init, EN, DARK }) => {
        localStorage.setItem('mygarage.feedback', '0');
        localStorage.setItem('mygarage.zamVoice', '0');
        localStorage.setItem('mygarage.lang', EN ? 'en' : 'ru');
        if (DARK) localStorage.setItem('mygarage.scheme', 'dark');
        for (const [k, v] of Object.entries(init)) localStorage.setItem(k, v);
      },
      { init, EN, DARK },
    );
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text()) && errors.push(m.text().slice(0, 200)));
    await page.goto(BASE);
    await page.waitForTimeout(700);
    await seed(page);
    return { ctx, page };
  };
  const PHONE = { viewport: { width: W, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 };
  const DESK = { viewport: { width: 1440, height: 900 } };

  /** Wider than its sheet: what sticks out of it. */
  const spills = (page) =>
    page.evaluate(() => {
      const box = [...document.querySelectorAll('.mantine-Modal-content')].at(-1);
      if (!box) return ['no sheet'];
      const r = box.getBoundingClientRect();
      return [...box.querySelectorAll('button, input, p, span, div')]
        .filter((e) => !e.closest('.chip-row, .fade-row, [data-link-strip]') && e.offsetParent)
        .filter((e) => e.getBoundingClientRect().right > r.right + 1)
        .map((e) => (e.textContent || e.tagName).slice(0, 40));
    });

  const notes = {
    /* ---------- №127: bought at one shop, owed to another ---------- */
    async 127(page, name) {
      const sheet = () => page.locator('.mantine-Modal-content').last();
      const shot = (n) => page.screenshot({ path: path.join(OUT, `127-${name}-${n}.png`) });
      const last = () =>
        page.evaluate(async () => {
          const { db } = await import('/src/db/db.ts');
          const e = (await db.expenses.toArray()).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
          return e && { shop: e.supplierId, vendor: e.vendor, owed: e.owedSupplierId, method: e.method, fils: e.amountFils };
        });
      await page.goto(BASE + '#/money?tab=ledger');
      await page.waitForTimeout(700);
      await page.getByRole('button', { name: EN ? 'Expense' : 'Расход', exact: true }).first().click();
      await sheet().waitFor();
      await page.waitForTimeout(500);
      await sheet().locator('input:not([type="radio"])').first().fill('300');
      await sheet().locator('[data-cat-row]').click(); // v1.147: the category is one row, all of them open in it
      await sheet().locator('.chip[data-cat="parts"]').click();
      await sheet().locator('[data-way-row]').click();
      await sheet().locator('.chip[data-way="credit"]').click();
      await sheet().locator('[data-owed-shop]').waitFor();
      // Whom the garage owes said first, no shop: asked once, not blocked.
      await sheet().locator('[data-owed-find]').click();
      await page.waitForTimeout(400);
      await page.locator('.mantine-Modal-content input[data-autofocus]:visible').last().fill('ahm');
      await page.locator('[data-owed-found="AHMAD"]').click();
      await page.waitForTimeout(350);
      await sheet().locator('[data-entry-save]').click();
      check((await sheet().locator('[data-entry-missing="shop"]').count()) === 1, '№127: owed to a supplier and no shop — «Где купили?» asked');
      await sheet().locator('[data-owed-shop]').scrollIntoViewIfNeeded();
      await shot('1-asked');
      await sheet().locator('[data-owed-shop] [data-supplier="s-shop"]').click();
      await page.waitForTimeout(300);
      check((await sheet().locator('[data-owed-field] [data-owed-chip="AHMAD"][data-active="true"]').count()) === 1, '№127: the shop picked — still owed to AHMAD');
      check((await sheet().locator('[data-entry-missing="shop"]').count()) === 0, '№127: nothing asked any more');
      await shot('2-both');
      check((await spills(page)).length === 0, `№127: nothing past the sheet's edge ${JSON.stringify(await spills(page))}`);
      await sheet().locator('[data-entry-save]').click();
      await page.waitForTimeout(700);
      const e = await last();
      check(e.shop === 's-shop' && e.owed === 's-payer' && e.method === 'credit', `№127: recorded — the shop the seller, AHMAD owed (${JSON.stringify(e)})`);
      await shot('3-book');
      const row = page.locator('.list-row, tr', { hasText: 'AHMAD' }).filter({ hasText: 'New Diamond' }).first();
      check((await row.count()) === 1, '№127: the book’s row says both');
      await row.click();
      await sheet().locator('[data-owed-field]').waitFor();
      await page.waitForTimeout(500);
      check(/New Diamond/.test(await sheet().locator('.mantine-Modal-title').innerText()), '№127: the operation is called by the shop');
      await shot('4-operation');
      // The shop is changed: the debt stays with AHMAD; «Отменить».
      await sheet().locator('[data-owed-shop] [data-supplier="s-third"]').click();
      await page.waitForTimeout(500);
      const moved = await last();
      check(moved.shop === 's-third' && moved.owed === 's-payer', '№127: another shop picked — still owed to AHMAD');
      await page.locator('.mantine-Notification-root button', { hasText: EN ? 'Undo' : 'Отменить' }).last().click();
      await page.waitForTimeout(500);
      check((await last()).shop === 's-shop', '№127: «Отменить» — the shop as it was');
      await page.keyboard.press('Escape');
      await page.goto(BASE + '#/money?tab=debts&side=owe');
      await page.waitForTimeout(800);
      await page.locator('.debt-card', { hasText: 'AHMAD' }).locator('.list-row').first().click();
      await page.waitForTimeout(500);
      check(/New Diamond/.test(await page.locator('.debt-card', { hasText: 'AHMAD' }).innerText()), '№127: «Мы должны» — his card says where it was bought');
      await shot('5-owe');
      // The shop alone: one tap says both.
      await page.goto(BASE + '#/money?tab=ledger');
      await page.waitForTimeout(500);
      await page.getByRole('button', { name: EN ? 'Expense' : 'Расход', exact: true }).first().click();
      await page.waitForTimeout(600);
      await sheet().locator('input:not([type="radio"])').first().fill('70');
      await sheet().locator('[data-cat-row]').click(); // v1.147: the category is one row, all of them open in it
      await sheet().locator('.chip[data-cat="parts"]').click();
      await sheet().locator('[data-way-row]').click();
      await sheet().locator('.chip[data-way="credit"]').click();
      await sheet().locator('[data-owed-shop] [data-supplier="s-shop"]').click();
      await page.waitForTimeout(300);
      await shot('6-shop-owed');
      await sheet().locator('[data-entry-save]').click();
      await page.waitForTimeout(600);
      const own = await last();
      check(own.fils === 7000 && own.shop === 's-shop' && !own.owed, '№127: the shop picked alone — it is owed itself');
    },

    /* ---------- №126: the car or customer of an entry, known by the photo ---------- */
    async 126(page, name) {
      const phone = name === 'phone';
      const sheet = () => page.locator('.mantine-Modal-content').last();
      const finder = () => page.locator('[data-car-finder]');
      const shot = (n) => page.screenshot({ path: path.join(OUT, `126-${name}-${n}.png`) });
      await page.evaluate(async () => {
        await (await import('/src/services/demo.ts')).loadDemoData();
      });
      const car = await page.evaluate(async () => {
        const { db } = await import('/src/db/db.ts');
        const o = (await db.orders.toArray()).find((x) => ['in_progress', 'awaiting_approval', 'diagnostics'].includes(x.stage));
        const v = await db.vehicles.get(o.vehicleId);
        return { id: v.id, number: v.plate.number, model: v.model, job: o.id, jobNumber: String(o.number), customer: o.customerId };
      });
      await page.goto(BASE + '#/money?tab=ledger');
      await page.waitForTimeout(700);
      await page.getByRole('button', { name: EN ? 'Expense' : 'Расход', exact: true }).first().click();
      await sheet().waitFor();
      await page.waitForTimeout(500);
      await sheet().locator('input:not([type="radio"])').first().fill('55');
      await sheet().locator('[data-cat-row]').click(); // v1.147: the category is one row, all of them open in it
      await sheet().locator('.chip[data-cat="parts"]').click();
      await sheet().locator('[data-link-find]').scrollIntoViewIfNeeded();
      const strip = sheet().locator('[data-link-strip] [data-link-car]');
      await strip.first().waitFor();
      check((await strip.count()) >= 3, `№126: the cars in the garage stand under the field, by their photos (${await strip.count()})`);
      check((await strip.first().locator('img, svg, picture').count()) > 0, '№126: each has its picture');
      await shot('1-strip');
      check((await spills(page)).length === 0, `№126: nothing past the sheet's edge ${JSON.stringify(await spills(page))}`);
      // The finder: by the plate, by the model in Russian letters, by the job's number, by nothing known.
      await sheet().locator('[data-link-find]').click();
      await finder().waitFor();
      await page.waitForTimeout(700);
      check((await finder().locator('[data-find-group="here"] [data-link-car]').count()) >= 3, '№126: nothing typed — those in the garage now');
      check(await finder().locator('input').evaluate((e) => e === document.activeElement), '№126: the field is ready to type');
      await shot('2-empty');
      const finds = async (q) => {
        await finder().locator('input').fill(q);
        await page.waitForTimeout(500);
        return finder().locator('[data-link-car]').evaluateAll((l) => l.map((e) => e.getAttribute('data-link-car')));
      };
      check((await finds(car.number))[0] === car.id, `№126: by the plate`);
      check((await finds(car.jobNumber)).includes(car.id), '№126: by the job’s number');
      check((await finds('камри')).length > 0, '№126: «камри» — a Camry');
      check((await finds('zzzz')).length === 0 && (await finder().locator('[data-find-none]').count()) === 1, '№126: nothing found — said');
      await finds(car.number);
      await shot('3-found');
      check((await spills(page)).length === 0, `№126: the finder — nothing past its edge ${JSON.stringify(await spills(page))}`);
      if (phone) await finder().locator('[data-link-car]').first().click();
      else await page.keyboard.press('Enter');
      await finder().waitFor({ state: 'detached' });
      await sheet().locator(`[data-link-picked="${car.id}"]`).waitFor();
      await page.waitForTimeout(400);
      await shot('4-picked');
      await sheet().locator(`[data-link-job="${car.job}"]`).waitFor();
      if (!(await sheet().locator(`[data-link-job="${car.job}"][data-active="true"]`).count())) await sheet().locator(`[data-link-job="${car.job}"]`).click();
      await sheet().locator('[data-entry-save]').click();
      await page.waitForTimeout(700);
      const e = await page.evaluate(async () => {
        const { db } = await import('/src/db/db.ts');
        return (await db.expenses.toArray()).find((x) => x.amountFils === 5500);
      });
      check(e?.vehicleId === car.id && e?.orderId === car.job && e?.customerId === car.customer, '№126: recorded on this car, its job and its customer');
    },
  };

  try {
    for (const [n, run] of Object.entries(notes)) {
      if (ONLY && ONLY !== n) continue;
      for (const [name, opts] of [['phone', PHONE], ['desk', DESK]]) {
        if (process.env.ON && process.env.ON !== name) continue;
        const { ctx, page } = await open(opts);
        try {
          await run(page, name);
        } catch (e) {
          await page.screenshot({ path: path.join(OUT, `${n}-${name}-error.png`) }).catch(() => undefined);
          errors.push(`${n} ${name}: ${e.message.slice(0, 400)}`);
          console.log(`FAIL ${n} ${name}: ${e.message.slice(0, 400)}`);
        }
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log(`\n${errors.length} failed:\n- ${errors.join('\n- ')}`);
    process.exit(1);
  }
  console.log('v1.111 e2e passed');
})();
