const { chromium } = require('playwright');
const { pickList } = require('./boardlists.cjs');

/*
 * v1.41.1 — the owner's iPhone recording of 03/12, 17:10:
 * 1. × of a sheet with the keyboard up needed two taps: the keyboard went down on the finger's down, the sheet went 177 px
 *    lower with it, and the finger came up off the ×. Now the field keeps the focus until the ×'s click, and the one tap
 *    closes the sheet (and the keyboard goes with it).
 * 2. A sheet flung away by its top left its dim over the screen until it had slid out (~0.7 s): a long press on «＋» right
 *    after the flick went into the dim. Now the dim and the sheet stop taking taps as the finger lets go.
 * Here (a phone 390×844 with touch; demo data only). The keyboard itself is not here — Chromium has none (the sheet does
 * not move under the finger): the order of the focus and the click is what is checked; the owner's next recording checks
 * the rest.
 *
 * Usage: start the dev server (npm run dev -- --port 5173), then: node e2e/v1411.cjs [base url]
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
      const log = [];
      window.__seq = log;
      document.addEventListener('pointerdown', (e) => e.isTrusted && log.push({ e: 'down', close: !!e.target.closest?.('.mantine-Modal-close') }), true);
      // Where the focus went: Chromium gives it to a tapped button itself (an iPhone does not) — not the app taking it.
      document.addEventListener('focusout', (e) => log.push({ e: 'blur', typing: !!e.target.matches?.('input, textarea'), to: e.relatedTarget?.closest?.('.mantine-Modal-close') ? 'close' : e.relatedTarget ? 'other' : 'none' }), true);
      // As on an iPhone: a tapped button takes no focus (WebKit), the field keeps it (only while `__webkit` is on).
      document.addEventListener('mousedown', (e) => window.__webkit && e.target.closest?.('button') && e.preventDefault(), true);
      // The app letting go of a field itself (ui/keyboardHarmony.ts `dropKeyboard`).
      const blur = HTMLElement.prototype.blur;
      HTMLElement.prototype.blur = function () {
        if (this === document.activeElement && this.matches('input, textarea')) log.push({ e: 'drop' });
        return blur.call(this);
      };
      document.addEventListener('click', (e) => e.isTrusted && log.push({ e: 'click', close: !!e.target.closest?.('.mantine-Modal-close') }), true);
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(`console: ${m.text()}`));
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
    const sheet = () => page.locator('.mantine-Modal-content').last();
    const sheets = () => page.locator('.mantine-Modal-content').count();
    const seq = () => page.evaluate(() => window.__seq.slice());
    const clear = () => page.evaluate(() => (window.__seq.length = 0));

    await page.goto(BASE + '#/settings?tab=data');
    await page.getByRole('button', { name: 'Загрузить демо-данные' }).waitFor();
    // (waited for whole: tapped by its button, the board's first card was a job of the demo still being closed)
    await page.evaluate(async () => (await import('/src/services/demo.ts')).loadDemoData());
    await page.waitForTimeout(800);
    await page.goto(BASE + '#/');
    await top('[data-board-lists]').first().waitFor({ timeout: 30000 });
    await pickList(page, 'all');
    await page.waitForTimeout(400);
    // (a car that is here: a booking takes no lines yet)
    await top('.job-row').filter({ hasText: /Осмотр|В работе|Сказать цену/ }).first().locator('.job-card-open').tap();
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(900);

    // 1. × with a field typed in: one tap — the field keeps the focus until the ×'s click, the sheet closes.
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().tap();
    await sheet().waitFor();
    await page.waitForTimeout(700);
    await sheet().locator('.qa-field input').first().fill('TEST');
    await page.waitForTimeout(200);
    check(await page.evaluate(() => !!document.activeElement?.closest('.mantine-Modal-content') && document.activeElement.matches('input')), '×: the sheet\'s field is typed in');
    await clear();
    await page.evaluate(() => (window.__webkit = true));
    await sheet().locator('.mantine-Modal-close').tap();
    await page.waitForTimeout(900);
    await page.evaluate(() => (window.__webkit = false));
    const s1 = await seq();
    const down = s1.findIndex((x) => x.e === 'down' && x.close);
    const click = s1.findIndex((x) => x.e === 'click' && x.close);
    const drop = s1.findIndex((x) => x.e === 'drop');
    const lost = s1.findIndex((x) => x.e === 'blur' && x.typing && x.to !== 'close');
    check(down >= 0 && click > down, `×: the tap clicked the × (${JSON.stringify(s1)})`);
    check(drop > click, `×: the app takes the keyboard down on the ×'s click, not before (${JSON.stringify(s1)})`);
    check(lost < 0 || lost > click, `×: the field did not let go before the click (${JSON.stringify(s1)})`);
    check((await sheets()) === 0, '×: one tap closed the sheet');
    check(await page.evaluate(() => !document.activeElement?.matches('input, textarea')), '×: no field keeps the focus (the keyboard went with the sheet)');

    // 2. A sheet flung away by its top: from the finger's lift, the dim takes no taps — «＋» under it gets them.
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().tap();
    await sheet().waitFor();
    await page.waitForTimeout(800);
    const head = await sheet().locator('.mantine-Modal-header').boundingBox();
    const plus = await page.locator('.tab-plus').first().boundingBox();
    check(!!head && !!plus, 'fling: the sheet\'s top and «＋» are on the screen');
    if (head && plus) {
      const cdp = await ctx.newCDPSession(page);
      const x = Math.round(head.x + 60);
      let y = Math.round(head.y + head.height / 2);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (let i = 0; i < 6; i++) {
        y += 40;
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
        await page.waitForTimeout(12);
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(60);
      const px = Math.round(plus.x + plus.width / 2);
      const py = Math.round(plus.y + plus.height / 2);
      const after = await page.evaluate(([px, py]) => {
        const overlay = document.querySelector('.mantine-Modal-overlay');
        const hit = document.elementFromPoint(px, py);
        return {
          open: !!document.querySelector('.mantine-Modal-content'),
          dim: overlay ? getComputedStyle(overlay).pointerEvents : null,
          hitsDim: !!hit?.closest('.mantine-Modal-root'),
          hitsPlus: !!hit?.closest('.tab-plus'),
        };
      }, [px, py]);
      check(after.open, `fling: the sheet is still sliding out 60 ms after the lift (${JSON.stringify(after)})`);
      check(after.dim === 'none' && !after.hitsDim && after.hitsPlus, `fling: «＋» under the dim takes the tap at once (${JSON.stringify(after)})`);
      await page.waitForTimeout(1200);
      check((await sheets()) === 0, 'fling: the sheet closed');
    }

    // 3. A tap on the dim still closes a sheet (and the dim of an open sheet takes taps, as before).
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().tap();
    await sheet().waitFor();
    await page.waitForTimeout(800);
    check(await page.evaluate(() => getComputedStyle(document.querySelector('.mantine-Modal-overlay')).pointerEvents !== 'none'), 'dim: an open sheet\'s dim takes taps');
    const above = await sheet().boundingBox();
    check(!!above && above.y > 30, `dim: there is dim above the sheet (${JSON.stringify(above)})`);
    await page.touchscreen.tap(195, Math.round((above?.y ?? 60) / 2));
    await page.waitForTimeout(900);
    check((await sheets()) === 0, 'dim: a tap on it closed the sheet');

    // 4. A pull down that goes back up: the sheet stays and takes taps again.
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().tap();
    await sheet().waitFor();
    await page.waitForTimeout(800);
    const head2 = await sheet().locator('.mantine-Modal-header').boundingBox();
    if (head2) {
      const cdp = await ctx.newCDPSession(page);
      const x = Math.round(head2.x + 60);
      let y = Math.round(head2.y + head2.height / 2);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (let i = 0; i < 4; i++) {
        y += 8;
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
        await page.waitForTimeout(40);
      }
      for (let i = 0; i < 4; i++) {
        y -= 8;
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
        await page.waitForTimeout(40);
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(700);
      const kept = await page.evaluate(() => {
        const c = document.querySelector('.mantine-Modal-content');
        const o = document.querySelector('.mantine-Modal-overlay');
        return { open: !!c, sheet: c ? getComputedStyle(c).pointerEvents : null, dim: o ? getComputedStyle(o).pointerEvents : null };
      });
      check(kept.open && kept.sheet !== 'none' && kept.dim !== 'none', `pull back: the sheet stays and takes taps (${JSON.stringify(kept)})`);
    }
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
