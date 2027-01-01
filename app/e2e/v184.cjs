/*
 * v1.84 — «Зам» alive (замечание владельца №63: «хочу, чтобы персонаж был живым, анимированным с живыми и постоянными мимиками»):
 * every expression of its face side by side; the big face changes by itself, its eyes after the mouse, a click makes it laugh;
 * the system's «less motion» (the garage's PC has Windows' animations off) does not stop it, «Мимика Зама» does; the small face in
 * the corner lives too; no endless animation on the page. Demo data only.
 *
 *   node e2e/v184.cjs [http://localhost:5173/]   — screenshots in test-results/v184/ (DARK=1 — the dark theme)
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const BASE = process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v184');
const DARK = !!process.env.DARK;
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

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    for (const size of [
      { width: 1440, height: 900 },
      { width: 390, height: 844 },
    ]) {
      const phone = size.width < 768;
      const tag = `${phone ? 'phone' : 'pc'}${DARK ? '-dark' : ''}`;
      // «less motion» on, as on the garage's PC
      const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: phone, isMobile: phone, colorScheme: DARK ? 'dark' : 'light', reducedMotion: 'reduce' });
      await ctx.addInitScript(
        ({ dark }) => {
          localStorage.setItem('mygarage.feedback', '0');
          if (!localStorage.getItem('mygarage.lang')) localStorage.setItem('mygarage.lang', 'ru');
          localStorage.setItem('mygarage.linesRec', '0');
          localStorage.setItem('mygarage.scheme', dark ? 'dark' : 'light');
          window.__url = (name) => performance.getEntriesByType('resource').map((x) => x.name).filter((n) => new RegExp(`/src/${name}(\\?|$)`).test(n)).pop() ?? `/src/${name}`;
        },
        { dark: DARK },
      );
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${tag} page: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket/.test(m.text()) && errors.push(`${tag} console: ${m.text().slice(0, 300)}`));
      const shot = (name, opts = {}) => page.screenshot({ path: `${OUT}/${tag}-${name}.png`, ...opts });
      const settle = (ms) => page.waitForTimeout(ms);

      await page.goto(BASE + '#/settings?tab=data');
      await page.getByRole('button', { name: 'Загрузить демо-данные' }).click();
      await page.getByText('Демо-данные загружены').first().waitFor({ timeout: 60000 });
      await page.goto(BASE + '#/');
      await page.getByText('Camry').first().waitFor({ timeout: 30000 });
      await settle(1200);

      // — the corner's small face lives too —
      const corner = phone ? '.screen[data-role="top"] [data-zam-corner] .zam-face' : '[data-zam-corner] .zam-face';
      await page.locator(corner).first().waitFor({ timeout: 10000 });
      const watch = (sel, ms) =>
        page.evaluate(
          async ({ sel, ms }) => {
            const f = document.querySelector(sel);
            const poses = new Set();
            const gazes = new Set();
            const end = Date.now() + ms;
            while (Date.now() < end) {
              poses.add(`${f.getAttribute('data-pose')}`);
              gazes.add(f.querySelector('.zf-gaze').style.transform);
              await new Promise((r) => setTimeout(r, 150));
            }
            return { poses: [...poses], gazes: gazes.size, mood: f.getAttribute('data-mood'), alive: f.hasAttribute('data-alive') };
          },
          { sel, ms },
        );
      const small = await watch(corner, 15000);
      check(small.alive && small.poses.length >= 2 && small.gazes >= 3, `${tag}: the corner's face lives — ${small.poses.join(', ')} (${small.mood}), the eyes moved ${small.gazes} times`);

      // — its screen —
      await page.locator('[data-zam-corner]:visible').first().click();
      const big = phone ? '.zam-top .zam-face' : '.zam-desk-side .zam-face';
      await page.locator(big).waitFor({ timeout: 10000 });
      await settle(1500);
      const transition = await page.evaluate((sel) => getComputedStyle(document.querySelector(sel).querySelector('.zf-head')).transition, big);
      check(/transform 0\.42s/.test(transition), `${tag}: «less motion» on — its moves still play (${transition})`);
      const life = await watch(big, 12000);
      check(life.poses.length >= 4, `${tag}: by itself it changes its face — ${life.poses.length} expressions in 12 s: ${life.poses.join(', ')} (${life.mood})`);
      check(life.gazes >= 6, `${tag}: its eyes never stand still — ${life.gazes} looks in 12 s`);
      const breath = await page.evaluate(async (sel) => {
        const f = document.querySelector(sel).querySelector('.zf-float');
        const seen = new Set();
        for (let i = 0; i < 16; i++) {
          seen.add(f.style.transform);
          await new Promise((r) => setTimeout(r, 250));
        }
        return seen.size;
      }, big);
      check(breath >= 2, `${tag}: a big face breathes`);
      const endless = await page.evaluate(() => document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime === Infinity).length);
      check(endless === 0, `${tag}: no endless animation on the page (${endless})`);
      await shot('1-screen');

      if (!phone) {
        // the eyes after the mouse
        const box = await page.locator(big).boundingBox();
        const gx = () => page.evaluate((sel) => parseFloat(/translate\((-?[\d.]+)px/.exec(document.querySelector(sel).querySelector('.zf-gaze').style.transform)?.[1] ?? '0'), big);
        await page.mouse.move(box.x + box.width / 2 + 700, box.y + box.height / 2);
        await settle(250);
        const right = await gx();
        await page.mouse.move(Math.max(4, box.x - 300), box.y + box.height / 2);
        await settle(250);
        const left = await gx();
        check(right > 1.5 && left < -1.5, `${tag}: its eyes follow the mouse (right ${right}, left ${left})`);
      }
      // a touch — it laughs (asleep — it peeks)
      await page.locator(big).click({ position: { x: 20, y: 20 } });
      await settle(150);
      const tickled = await page.evaluate((sel) => document.querySelector(sel).getAttribute('data-pose'), big);
      check(['laugh', 'peek', 'startle'].includes(tickled), `${tag}: a touch — ${tickled}`);
      await settle(1500);

      // — every expression, side by side (the real face, each pose painted by ZamFace's own paintPose) —
      await page.evaluate(async (sel) => {
        const { paintPose } = await import(window.__url('features/zam/ZamFace.tsx'));
        const { POSES } = await import(window.__url('features/zam/zamMimic.ts'));
        const src = document.querySelector(sel);
        const wall = document.createElement('div');
        wall.id = 'e2e-poses';
        wall.style.cssText = 'position:fixed;inset:0;z-index:99999;display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:6px;padding:12px;background:var(--app-canvas);overflow:auto;font:11px system-ui;color:var(--app-label)';
        const alert = ['tense', 'worry', 'stern', 'startle', 'clock'];
        for (const [id, p] of Object.entries(POSES)) {
          const cell = document.createElement('div');
          cell.style.cssText = 'display:grid;justify-items:center;gap:2px';
          const svg = src.cloneNode(true);
          svg.removeAttribute('data-alive');
          svg.removeAttribute('data-talking');
          svg.querySelector('.zam-mouth')?.remove();
          svg.setAttribute('width', '80');
          svg.setAttribute('height', '80');
          svg.setAttribute('data-mood', alert.includes(id) ? 'alert' : 'calm');
          paintPose(svg, p);
          const g = p.gaze ?? [0, 0];
          svg.querySelector('.zf-gaze').style.transform = `translate(${g[0] * 3.4}px, ${g[1] * 2.8}px)`;
          svg.querySelector('.zf-float').style.transform = '';
          cell.append(svg, Object.assign(document.createElement('span'), { textContent: id }));
          wall.append(cell);
        }
        document.body.append(wall);
      }, big);
      await settle(300);
      await shot('2-expressions');
      await page.evaluate(() => document.getElementById('e2e-poses')?.remove());

      // — «Мимика Зама» off: still; on — alive again —
      await page.evaluate(async () => (await import(window.__url('ui/zamAlive.ts'))).setZamAlive(false));
      await settle(400);
      const off = await watch(big, 4000);
      check(!off.alive && off.poses.length === 1 && off.gazes === 1, `${tag}: «Мимика Зама» off — it stands still (${off.poses.join(', ')})`);
      await page.evaluate(async () => (await import(window.__url('ui/zamAlive.ts'))).setZamAlive(true));
      await settle(300);
      const on = await watch(big, 6000);
      check(on.alive && on.gazes >= 2, `${tag}: on again — alive`);

      // the switch is in «Оформление»
      if (phone) {
        await page.goto(BASE + '#/settings');
        await settle(1200);
        // (v1.108: «Оформление» — folded)
        await page.locator('.screen[data-role="top"] [data-more-look]').click();
        await settle(500);
        check(await page.locator('[data-zam-alive]').count(), `${tag}: «Оформление → Мимика Зама»`);
        await page.locator('[data-zam-alive]').first().scrollIntoViewIfNeeded();
        await shot('3-switch');
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.error(`\n${errors.length} problem(s):\n${errors.join('\n')}`);
    process.exit(1);
  }
  console.log('\nall good');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
