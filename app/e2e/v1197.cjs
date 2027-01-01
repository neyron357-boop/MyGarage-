const { chromium } = require('playwright');

/*
 * v1.19.7 — the interface's sounds (the owner's night list of 30/11, п. 4: «звуковые эффекты интерфейса, максимально качественные»):
 * each of the eight drawn offline (the same notes as heard) — loud enough to hear on a phone, never clipping, short; heard after the
 * first touch with no error; «Звуки интерфейса» in «Ещё → Оформление» turns them off.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5191/ node e2e/v1197.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';

(async () => {
  const browser = await chromium.launch({ channel: process.env.E2E_BROWSER || 'chrome' });
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ru-RU', hasTouch: true, isMobile: true });
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`console: ${m.text()}`));
    await page.goto(BASE + '#/');
    await page.waitForTimeout(2000);
    const levels = await page.evaluate(async () => {
      const s = await import('/src/ui/sound.ts');
      const out = {};
      for (const k of ['tick', 'tap', 'thunk', 'success', 'warning', 'error', 'send', 'coin']) {
        const x = await s.renderUiSound(k, 0.8);
        let peak = 0;
        let last = 0;
        for (let i = 0; i < x.length; i++) {
          const v = Math.abs(x[i]);
          peak = Math.max(peak, v);
          if (v > 0.001) last = i;
        }
        out[k] = { peakDb: 20 * Math.log10(peak || 1e-9), ms: (last / 48000) * 1000 };
      }
      return out;
    });
    for (const [k, v] of Object.entries(levels)) check(v.peakDb > -34 && v.peakDb < -10 && v.ms < 450, `п.4: «${k}» ${v.peakDb.toFixed(1)} dB, ${Math.round(v.ms)} ms`);
    // heard after a touch, with no error; a pick and a success through haptic()
    await page.touchscreen.tap(100, 400);
    await page.evaluate(async () => {
      const h = await import('/src/ui/haptics.ts');
      h.haptic('selection');
      await new Promise((r) => setTimeout(r, 120));
      h.haptic('success');
      await new Promise((r) => setTimeout(r, 400));
    });
    // the switch in «Оформление»
    await page.goto(BASE + '#/settings');
    await page.waitForTimeout(1500);
    // (v1.108: «Оформление» is folded)
    await page.locator('[data-more-look]').click().catch(() => undefined);
    await page.waitForTimeout(500);
    const sw = page.locator('[data-ui-sound]');
    check((await sw.count()) > 0, 'п.4: «Звуки интерфейса» in «Оформление»');
    if (await sw.count()) {
      await sw.first().evaluate((el) => el.click());
      await page.waitForTimeout(300);
      check((await page.evaluate(() => localStorage.getItem('mygarage.uiSound'))) === '0', 'п.4: turned off — kept on the device');
    }
    await ctx.close();
  } catch (e) {
    errors.push(String(e && e.stack ? e.stack : e));
  }
  await browser.close();
  if (errors.length) {
    console.log('ERRORS:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('v1.19.7 e2e: all ok');
})();
