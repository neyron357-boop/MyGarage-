const { chromium } = require('playwright');
const { pickList } = require('./boardlists.cjs');

/*
 * v1.40.5 — the owner's second iPhone recording of 03/12: «Добавить позицию», «Расход», the pay of «Мы должны» opened with
 * the focus in their field and no keyboard. WebKit tells the keyboard about a focused field only at the end of the next
 * rendering update; the field took the focus inside that frame (Mantine mounts the sheet's body there), and the tap's
 * «focused in a tap» was lost. Here (a phone 390×844 with touch; demo data only), for each of those sheets:
 * - the tap itself focuses the holder (ui/keyboard.ts) — the one focus an iPhone opens its keyboard for;
 * - the sheet's field takes the focus over only after the first frame after the tap, not in it;
 * - the field has the focus in the end (and the holder never keeps it).
 * And a sheet without a field to type in (a line's card) holds nothing. The keyboard itself is not here — Chromium has
 * none; the owner's next recording checks it.
 *
 * Usage: start the dev server (npm run dev -- --port 5173), then: node e2e/v1405.cjs [base url]
 */
const BASE = process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/';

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
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ru-RU', hasTouch: true, isMobile: true });
    await ctx.addInitScript(() => {
      localStorage.setItem('mygarage.feedback', '0');
      // Frames as the page sees them: `raf` — inside the callbacks of a frame (before its rendering update ends).
      const kb = { frame: 0, raf: false, log: [] };
      window.__kb = kb;
      const tick = () => {
        kb.frame++;
        kb.raf = true;
        setTimeout(() => {
          kb.raf = false;
        }, 0);
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      document.addEventListener(
        'focusin',
        (e) => {
          const t = e.target;
          const holder = t instanceof HTMLInputElement && t.getAttribute('aria-hidden') === 'true' && t.style.opacity === '0';
          kb.log.push({ e: 'focus', frame: kb.frame, raf: kb.raf, holder, sheet: !!t.closest?.('.mantine-Modal-content'), typing: !!t.matches?.('input, textarea') });
        },
        true,
      );
      document.addEventListener('click', (e) => e.isTrusted && kb.log.push({ e: 'click', frame: kb.frame, raf: kb.raf }), true);
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(`console: ${m.text()}`));
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
    const sheet = () => page.locator('.mantine-Modal-content').last();
    const clear = () => page.evaluate(() => (window.__kb.log.length = 0));
    const log = () => page.evaluate(() => window.__kb.log.slice());
    const active = () => page.evaluate(() => ({ typing: !!document.activeElement?.matches('input, textarea'), sheet: !!document.activeElement?.closest('.mantine-Modal-content'), holder: document.activeElement?.getAttribute('aria-hidden') === 'true' }));

    /** The tap's story: the holder in the tap, the field after the first frame, the field in the end. */
    const story = async (name) => {
      await page.waitForTimeout(1400);
      const l = await log();
      const click = l.find((x) => x.e === 'click');
      const holder = l.find((x) => x.e === 'focus' && x.holder);
      const field = l.find((x) => x.e === 'focus' && x.typing && !x.holder && x.sheet);
      const end = await active();
      check(!!click && !!holder && holder.frame === click.frame && l.indexOf(holder) === l.indexOf(click) + 1, `${name}: the tap focuses the holder (${JSON.stringify({ click, holder })})`);
      check(!!field && !(field.frame <= click.frame + 1 && field.raf), `${name}: the field takes it after the tap's first frame, not in it (${JSON.stringify(field)})`);
      check(end.typing && end.sheet && !end.holder, `${name}: the field has the focus in the end (${JSON.stringify(end)})`);
    };

    await page.goto(BASE + '#/settings?tab=data');
    await page.getByRole('button', { name: 'Загрузить демо-данные' }).click();
    // All of it (v1.62): a job half made — its invoice not yet issued — was taken for one without an invoice.
    await page.getByText('Демо-данные загружены').first().waitFor({ timeout: 60000 });
    await page.waitForTimeout(500);
    // A company debt for «Мы должны».
    await page.evaluate(async () => {
      const { addExpense } = await import('/src/services/money.ts');
      const { db } = await import('/src/db/db.ts');
      const { dubaiDate } = await import('/src/domain/dates.ts');
      const cat = (await db.expenseCategories.toArray()).find((c) => c.code === 'parts');
      await addExpense({ date: dubaiDate(), categoryId: cat.id, amountFils: 100000, vatFils: 0, vendor: 'Test Parts Trading', method: 'credit' });
    });
    await page.goto(BASE + '#/');
    await top('[data-board-lists]').first().waitFor({ timeout: 30000 });
    await pickList(page, 'all');
    await page.waitForTimeout(400);
    // The first card may be a job with an issued invoice — its «Добавить позицию» asks «Изменить инвойс?» first (the board's order
    // of the demo's jobs made in one moment is by chance): a job without an invoice, by its plate (v1.62).
    const plain = await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const out = [];
      for (const o of await db.orders.toArray()) {
        if (!['intake', 'diagnostics', 'awaiting_approval', 'awaiting_parts', 'in_progress'].includes(o.stage)) continue;
        if (await db.invoices.where('orderId').equals(o.id).count()) continue;
        const v = await db.vehicles.get(o.vehicleId);
        if (v?.plate?.number) out.push(v.plate.number);
      }
      return out;
    });
    const cards = await top('.job-card-open').allInnerTexts();
    const at = cards.findIndex((x) => plain.some((n) => x.includes(n)));
    await top('.job-card-open').nth(Math.max(0, at)).tap();
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(900);

    // 1. «Добавить позицию».
    await clear();
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().tap();
    await sheet().waitFor();
    await story('«Добавить позицию»');
    const field = sheet().locator('.qa-field input').first();
    await field.fill('TEST BRACKET');
    await field.press('Enter');
    await page.waitForTimeout(900);
    await sheet().locator('.mantine-Modal-close').tap();
    await page.waitForTimeout(900);

    // 2. «+ Цена».
    await clear();
    await top('.price-add').first().tap();
    await sheet().waitFor();
    await story('«+ Цена»');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(800);

    // 3. A line's card — no field takes the focus as it opens: nothing is held.
    await clear();
    await top('.job-lines .list-row').first().tap({ position: { x: 150, y: 20 } });
    await sheet().waitFor();
    await page.waitForTimeout(1400);
    check(!(await log()).some((x) => x.e === 'focus' && x.holder), 'a line\'s card holds nothing');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(800);

    // 4. «Деньги → Расход».
    await page.goto(BASE + '#/money');
    const out = page.locator('.screen[data-role="top"]').getByRole('button', { name: 'Расход', exact: true }).first();
    await out.waitFor({ timeout: 20000 });
    await page.waitForTimeout(600);
    await clear();
    await out.tap();
    await sheet().waitFor();
    await story('«Расход»');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(800);

    // 5. «Мы должны» → «Оплатить» (a sheet opened from a value — SheetFor).
    await page.goto(BASE + '#/money?tab=debts&side=owe');
    await page.reload();
    const card = top('.debt-card').filter({ hasText: 'Test Parts Trading' });
    await card.first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(800);
    await card.locator('.list-row').first().tap();
    await page.waitForTimeout(600);
    await clear();
    await card.locator('[data-pay-supplier]').tap();
    await sheet().waitFor();
    await story('«Мы должны» → оплата');
    await ctx.close();
  } catch (e) {
    errors.push(String(e && e.stack ? e.stack : e));
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log('\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('all ok');
})();
