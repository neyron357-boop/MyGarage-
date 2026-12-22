const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

/*
 * v1.54.1 — taking a car in with the camera (the owner's iPhone recording of 05/12: the shutter, «Новый заказ», the plate's
 * field, «Принять» each held the phone 0.3–1.1 s). On a phone 390×844 with touch, demo data only:
 *  1. «Новый заказ» with a camera photo: a finger on the plate's code field (y ≈ 500) — the screen's list scrolls it up over
 *     where the keyboard will be (bottom ≤ window − 420), in the tap; the same field focused by code — nothing moves; a field
 *     high on the screen — nothing moves.
 *  2. A photo stored (`compressImage`) and the camera's frame (`captureFrame`) — written by the worker (services/jpegEncode),
 *     JPEG, of the sizes asked.
 *  3. A screen pushed and popped — the stack does not ask the page for animations (`getAnimations`: it brought the whole
 *     page's style up to date mid-move; the stack before v1.54.1 — 6 times for a push and a pop).
 * Snapshots — test-results/v1541/.
 *
 * Usage: start the dev server (npm run dev -- --port 5173), then: node e2e/v1541.cjs [base url]
 */
const BASE = process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1541');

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
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
    await ctx.addInitScript(() => {
      localStorage.setItem('mygarage.feedback', '0');
      // Who asks the page for a screen's animations.
      window.__asked = 0;
      const own = Element.prototype.getAnimations;
      Element.prototype.getAnimations = function (...a) {
        if (this.matches?.('.screen, .screen-dim')) window.__asked++;
        return own.apply(this, a);
      };
      // Which workers the page makes.
      window.__workers = [];
      const W = window.Worker;
      window.Worker = class extends W {
        constructor(url, o) {
          window.__workers.push(String(url));
          super(url, o);
        }
      };
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(`console: ${m.text()}`));
    const cdp = await ctx.newCDPSession(page);
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
    const touch = async (loc) => {
      const b = await loc.boundingBox();
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }] });
      await page.waitForTimeout(40);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };

    await page.goto(BASE + '#/settings?tab=data');
    await page.getByRole('button', { name: 'Загрузить демо-данные' }).click();
    await page.getByText('Демо-данные загружены').first().waitFor({ timeout: 60000 }); // (written for a few seconds — longer beside other scenarios)
    await page.goto(BASE + '#/');
    await top('.job-row').first().waitFor({ timeout: 30000 });

    // 1. The plate's field low on the screen — lifted over the keyboard by a finger's tap.
    const photoId = await page.evaluate(async () => {
      const c = document.createElement('canvas');
      c.width = 1920;
      c.height = 1440;
      const g = c.getContext('2d');
      g.fillStyle = '#5b6b7b';
      g.fillRect(0, 0, 1920, 1440);
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
      const { holdCarShot } = await import('/src/features/orders/carShot.ts');
      return holdCarShot(new File([blob], 'car.jpg', { type: 'image/jpeg' }), { emirate: 'DXB', code: 'B', number: '61842' });
    });
    await page.evaluate((id) => (location.hash = `#/orders/new?photo=${id}`), photoId);
    await top('.car-shot').waitFor({ timeout: 20000 });
    await page.waitForTimeout(1500);
    const code = top('input[aria-label="Код"]');
    const state = () => page.evaluate(() => ({ scroll: document.querySelector('.screen[data-role="top"] .screen-scroll').scrollTop, bottom: Math.round(document.querySelector('.screen[data-role="top"] input[aria-label="Код"]').getBoundingClientRect().bottom), focused: document.activeElement?.getAttribute('aria-label') ?? null, h: innerHeight }));
    const before = await state();
    // By code first: nothing moves.
    await page.evaluate(() => document.querySelector('.screen[data-role="top"] input[aria-label="Код"]').focus());
    await page.waitForTimeout(300);
    const byCode = await state();
    check(byCode.scroll === before.scroll, `a field focused by code is not lifted (${JSON.stringify({ before, byCode })})`);
    await page.evaluate(() => document.activeElement?.blur());
    await page.waitForTimeout(300);
    await touch(code);
    await page.waitForTimeout(400);
    const lifted = await state();
    await page.screenshot({ path: path.join(OUT, 'plate-field-lifted.png') });
    check(before.bottom > before.h - 420, `the plate's field starts under where the keyboard comes (${before.bottom} of ${before.h})`);
    check(lifted.focused === 'Код' && lifted.scroll > before.scroll && lifted.bottom <= lifted.h - 420 + 1, `a finger's tap lifts it over the keyboard in the tap (${JSON.stringify(lifted)})`);
    await page.evaluate(() => document.activeElement?.blur());
    // A field high on the screen: back to the top, the number tapped — nothing moves.
    await page.evaluate(() => (document.querySelector('.screen[data-role="top"] .screen-scroll').scrollTop = 600));
    await page.waitForTimeout(300);
    const high = await state();
    await touch(top('input[aria-label="Номер"]'));
    await page.waitForTimeout(400);
    const afterHigh = await state();
    check(afterHigh.scroll === high.scroll, `a field over the keyboard already is not moved (${high.scroll} → ${afterHigh.scroll})`);
    await page.evaluate(() => document.activeElement?.blur());

    console.log('· step 2');
    // 2. Photos written off the page.
    const enc = await page.evaluate(async () => {
      const c = document.createElement('canvas');
      c.width = 1920;
      c.height = 1440;
      c.getContext('2d').fillStyle = '#884422';
      c.getContext('2d').fillRect(0, 0, 1920, 1440);
      const src = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.95));
      const { compressImage } = await import('/src/services/media.ts');
      const { blob, thumb } = await Promise.race([compressImage(src), new Promise((_, no) => setTimeout(() => no(new Error('compressImage did not end in 30 s')), 30000))]);
      const dims = async (b) => {
        const i = await createImageBitmap(b);
        const d = [i.width, i.height];
        i.close();
        return d;
      };
      // The camera's frame: a video fed by a canvas.
      const v = document.createElement('video');
      v.muted = true;
      v.playsInline = true;
      v.autoplay = true;
      v.style.cssText = 'position:fixed;left:0;top:0;width:40px;height:30px;opacity:0.01';
      document.body.appendChild(v);
      const g2 = c.getContext('2d');
      const tick = setInterval(() => g2.fillRect(0, 0, 2, 2), 50);
      v.srcObject = c.captureStream(10);
      const within = (p, ms, what) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(what + ' did not end in ' + ms + ' ms')), ms))]);
      await within(v.play(), 5000, 'play');
      await new Promise((r) => setTimeout(r, 400));
      const { captureFrame } = await import('/src/ui/camera.ts');
      const frame = await within(captureFrame(v), 30000, 'captureFrame');
      v.srcObject.getTracks().forEach((t) => t.stop());
      clearInterval(tick);
      v.remove();
      const workers = window.__workers.filter((u) => /jpegEncode\.worker/.test(u)).length;
      return { blob: [blob.type, ...(await dims(blob))], thumb: [thumb.type, ...(await dims(thumb))], frame: [frame.type, frame.name.endsWith('.jpg'), ...(await dims(frame))], workers };
    });
    check(enc.blob[0] === 'image/jpeg' && enc.blob[1] === 1920 && enc.blob[2] === 1440, `the stored photo: JPEG 1920×1440 (${JSON.stringify(enc.blob)})`);
    check(enc.thumb[0] === 'image/jpeg' && enc.thumb[1] === 400 && enc.thumb[2] === 300, `its thumbnail: JPEG 400×300 (${JSON.stringify(enc.thumb)})`);
    check(enc.frame[0] === 'image/jpeg' && enc.frame[1] && enc.frame[2] === 1920 && enc.frame[3] === 1440, `the camera's frame: a JPEG photo of the video's size (${JSON.stringify(enc.frame)})`);
    check(enc.workers > 0, `written by the worker off the page (${enc.workers} worker load)`);

    console.log('· step 3');
    // 3. A push and a pop: the stack asks the page for no animations.
    await page.evaluate(() => (location.hash = '#/'));
    await top('.job-row').first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(800);
    await page.evaluate(() => (window.__asked = 0));
    await top('.job-card-open').first().click();
    await page.waitForURL(/#\/orders\/(?!new)/, { timeout: 20000 });
    await page.waitForTimeout(900);
    await page.goBack();
    await top('.job-row').first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(900);
    const asked = await page.evaluate(() => window.__asked);
    check(asked === 0, `a push and a pop ask the page for no screen's animations (${asked})`);
  } catch (e) {
    errors.push(String(e && e.stack ? e.stack : e));
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log(`\n${errors.length} problem(s):\n- ${errors.join('\n- ')}`);
    process.exit(1);
  }
  console.log('\nall ok');
})();
