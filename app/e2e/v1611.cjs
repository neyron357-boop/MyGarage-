const { chromium } = require('playwright');
const { pickList } = require('./boardlists.cjs');

/*
 * v1.61.1 — the owner's shift of 09/12 (8 h): «Добавить позицию», «+ Цена», «Расход» opened without the keyboard 7 times of
 * 11 — the sheet's field took the focus from the holder 26–103 ms after the tap; the 4 times the keyboard came, 148–169 ms.
 * The field now waits for the holder's keyboard (the visual viewport shrinking) — or `NO_KEYBOARD_MS` when none comes; with
 * the keyboard up already, after the first frame as before. Chromium has no keyboard, so the page's visual viewport is
 * played here: a keyboard that rises 150 ms after the holder takes the focus, none at all, one up already.
 * Phone 390×844 with touch, demo data only.
 *
 * Usage: start the dev server (npm run dev -- --port 5173), then: node e2e/v1611.cjs [base url]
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
      // The played keyboard: `mode` 'rise' — the viewport shrinks `after` ms after the holder takes the focus; 'none' — never;
      // 'up' — it is up already. `log` — the focus moves and the keyboard, by the page's clock.
      const kb = { mode: 'none', after: 150, h: null, log: [] };
      window.__kb = kb;
      const vv = window.visualViewport;
      const real = Object.getOwnPropertyDescriptor(VisualViewport.prototype, 'height').get;
      Object.defineProperty(vv, 'height', { configurable: true, get: () => (kb.h ?? real.call(vv)) });
      kb.set = (h) => {
        kb.h = h;
        kb.log.push({ e: h === null ? 'down' : 'keyboard', t: performance.now() });
        vv.dispatchEvent(new Event('resize'));
      };
      const isHolder = (t) => t instanceof HTMLInputElement && t.getAttribute('aria-hidden') === 'true' && t.style.opacity === '0';
      document.addEventListener(
        'focusin',
        (e) => {
          const t = e.target;
          const holder = isHolder(t);
          const proxy = [...document.querySelectorAll('input[aria-hidden="true"]')].find(isHolder);
          kb.log.push({ e: 'focus', t: performance.now(), holder, sheet: !!t.closest?.('.mantine-Modal-content'), typing: !!t.matches?.('input, textarea'), mode: holder ? '' : proxy?.inputMode ?? '' });
          if (holder && kb.mode === 'rise') setTimeout(() => kb.set(444), kb.after);
        },
        true,
      );
      document.addEventListener('click', (e) => e.isTrusted && kb.log.push({ e: 'click', t: performance.now() }), true);
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(`console: ${m.text()}`));
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
    const sheet = () => page.locator('.mantine-Modal-content').last();
    const play = (mode) => page.evaluate((m) => {
      window.__kb.log.length = 0;
      window.__kb.mode = m;
      if (m === 'up') window.__kb.h = 444;
      else if (window.__kb.h !== null) window.__kb.set(null);
      window.__kb.log.length = 0;
    }, mode);
    const log = () => page.evaluate(() => window.__kb.log.slice());
    const active = () => page.evaluate(() => ({ typing: !!document.activeElement?.matches('input, textarea'), sheet: !!document.activeElement?.closest('.mantine-Modal-content'), holder: document.activeElement?.getAttribute('aria-hidden') === 'true' }));

    /** When the field took the focus: after the keyboard rose, after the cap without one, after a frame with it up. */
    const story = async (name, mode, inputMode) => {
      await page.waitForTimeout(1400);
      const l = await log();
      const click = l.find((x) => x.e === 'click');
      const holder = l.find((x) => x.e === 'focus' && x.holder);
      const field = l.find((x) => x.e === 'focus' && x.typing && !x.holder && x.sheet);
      const rose = l.find((x) => x.e === 'keyboard');
      const end = await active();
      const ms = (x) => (x && click ? Math.round(x.t - click.t) : null);
      check(!!click && !!holder && ms(holder) < 30, `${name} (${mode}): the tap focuses the holder (${ms(holder)} ms)`);
      if (mode === 'rise') check(!!field && !!rose && field.t >= rose.t && field.t - rose.t < 120, `${name}: the field — after the keyboard rose (${ms(rose)} ms), not before (${ms(field)} ms)`);
      if (mode === 'none') check(!!field && ms(field) >= 550 && ms(field) < 900, `${name}: no keyboard — the field after the cap (${ms(field)} ms)`);
      if (mode === 'up') check(!!field && ms(field) < 120, `${name}: keyboard up already — the field at once (${ms(field)} ms)`);
      if (inputMode) check(field?.mode === inputMode, `${name}: the holder asks for the field's keyboard «${inputMode}» (${field?.mode})`);
      check(end.typing && end.sheet && !end.holder, `${name}: the field has the focus in the end (${JSON.stringify(end)})`);
    };

    await page.goto(BASE + '#/settings?tab=data');
    await page.getByRole('button', { name: 'Загрузить демо-данные' }).click();
    // All of it (v1.62): a job half made — its invoice not yet issued — was taken for one without an invoice.
    await page.getByText('Демо-данные загружены').first().waitFor({ timeout: 60000 });
    await page.waitForTimeout(500);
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

    const closeSheet = async () => {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(800);
    };

    // «Добавить позицию» — the keyboard rises 150 ms after the tap (as the 4 good taps of the shift).
    await play('rise');
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().tap();
    await sheet().waitFor();
    await story('«Добавить позицию»', 'rise');
    // A line without a price, for «+ Цена» below.
    const field = sheet().locator('.qa-field input').first();
    await field.fill('TEST BRACKET');
    await field.press('Enter');
    await page.waitForTimeout(900);
    await sheet().locator('.mantine-Modal-close').tap();
    await page.waitForTimeout(900);

    // A slow keyboard (400 ms) — the field still waits for it.
    await page.evaluate(() => (window.__kb.after = 400));
    await play('rise');
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().tap();
    await sheet().waitFor();
    await story('«Добавить позицию», slow keyboard', 'rise');
    await page.evaluate(() => (window.__kb.after = 150));
    await closeSheet();

    // «+ Цена» — no keyboard at all: the cap; the holder asked for the price's keyboard.
    await play('none');
    await top('.price-add').first().tap();
    await sheet().waitFor();
    await story('«+ Цена»', 'none', 'decimal');
    await closeSheet();

    // «+ Цена» with the keyboard rising — the field's numbers keyboard asked for by the holder.
    await play('rise');
    await top('.price-add').first().tap();
    await sheet().waitFor();
    await story('«+ Цена», keyboard', 'rise', 'decimal');
    await closeSheet();

    // The keyboard up already — the field after a frame, as before v1.61.1.
    await play('up');
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().tap();
    await sheet().waitFor();
    await story('«Добавить позицию», keyboard up', 'up');
    await closeSheet();
    await play('none');

    // «Деньги → Расход» with the keyboard rising.
    await page.goto(BASE + '#/money');
    const out = page.locator('.screen[data-role="top"]').getByRole('button', { name: 'Расход', exact: true }).first();
    await out.waitFor({ timeout: 20000 });
    await page.waitForTimeout(600);
    await play('rise');
    await out.tap();
    await sheet().waitFor();
    await story('«Расход»', 'rise');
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
