const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.99.1, as the owner sees it (phone 390×844), the garage's server and its AI played in the page (no customer's plate — all
 * invented): «Фото номера» → «Новый заказ» — the phone's plate in at once, as sure as it says, the AI not asked; «Проверить ИИ» on the
 * photo asks it (one model, `one`): its plate goes in, the button goes; the AI away — the form keeps the phone's plate, a short word,
 * the button again; no garage AI — no button.
 * Screenshots — test-results/v1991/.
 *
 * Usage: start the dev server afresh (npm run dev -- --port 5173), then: node e2e/v1991.cjs (BASE_URL to aim elsewhere).
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1991');
fs.mkdirSync(OUT, { recursive: true });
const CAR = fs.readFileSync(path.join(__dirname, 'fixtures', 'car.jpg')).toString('base64');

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
    if (!ok) throw new Error('v1.99.1 e2e: ' + what);
    console.log('ok', what);
  };
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ru-RU' });
  await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text()) && errors.push(m.text().slice(0, 200)));
  const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
  const settle = (ms = 500) => page.waitForTimeout(ms);
  await page.goto(BASE + '#/');
  await settle(1500);

  /** The AI played: `answer` — what the plate question says (undefined — no garage AI at all; 'away' — it does not answer). */
  const play = (answer) =>
    page.evaluate(async (answer) => {
      const ai = await import('/src/services/ai.ts');
      window.__plateAsked = [];
      if (answer === undefined) return ai.setAiTransport(undefined);
      ai.setAiTransport(async (p, body) => {
        if (p !== 'plate') throw new Error('not here');
        window.__plateAsked.push({ one: body.one, type: body.image?.type });
        await new Promise((r) => setTimeout(r, 900));
        if (answer === 'away') throw new Error('no network');
        return answer;
      });
    }, answer);
  /** «＋ → Фото номера» as it hands the photo on: the photo held with the plate the camera read off its frames. */
  const shot = async (plate) => {
    const id = await page.evaluate(
      async ({ b64, plate }) => {
        const { holdCarShot } = await import('/src/features/orders/carShot.ts');
        const blob = new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'image/jpeg' });
        return holdCarShot(new File([blob], `car-${Math.random()}.jpg`, { type: 'image/jpeg' }), plate);
      },
      { b64: CAR, plate },
    );
    await page.goto(BASE + '#/');
    await settle(400);
    await page.goto(BASE + `#/orders/new?photo=${id}`);
    await top('.car-shot').waitFor({ timeout: 20000 });
  };
  const form = () =>
    page.evaluate(() => {
      const s = document.querySelector('.screen[data-role="top"]');
      return {
        badge: s.querySelector('.car-shot-badge')?.getAttribute('data-state'),
        code: s.querySelector('input[aria-label="Код"]')?.value,
        number: s.querySelector('input[aria-label="Номер"]')?.value,
        orange: s.querySelectorAll('input.plate-unsure').length,
        ai: s.querySelector('[data-plate-ai]')?.getAttribute('data-plate-ai') ?? null,
      };
    });

  // 1. The phone sure: green at once, the AI not asked; the button there.
  await play({ reads: [{ emirate: 'DXB', code: 'J', number: '35729', unsure: [], confidence: 0.96, model: 'gemini-3.6-flash' }] });
  await shot({ emirate: 'DXB', code: 'D', number: '35729', sure: true, codeSure: true });
  await top('.car-shot-badge[data-state="read"]').waitFor({ timeout: 10000 });
  await top('[data-plate-ai="idle"]').waitFor({ timeout: 5000 });
  let f = await form();
  check(f.code === 'D' && f.number === '35729' && f.orange === 0, `the phone's plate in at once, as sure as it says (${JSON.stringify(f)})`);
  check((await page.evaluate(() => window.__plateAsked.length)) === 0, 'the AI not asked by itself');
  const box = await top('[data-plate-ai]').boundingBox();
  check(box && box.height >= 36 && box.width >= 100, `«Проверить ИИ» big enough to tap (${box && Math.round(box.width)}×${box && Math.round(box.height)})`);
  await page.screenshot({ path: path.join(OUT, 'phone-1-phone-read.png') });

  // 2. «Проверить ИИ»: busy, then the AI's plate (another code) in, green, the button gone; one model asked, once.
  await top('[data-plate-ai]').click();
  await top('[data-plate-ai="busy"]').waitFor({ timeout: 3000 });
  await page.screenshot({ path: path.join(OUT, 'phone-2-ai-reading.png') });
  await page.waitForFunction(() => !document.querySelector('.screen[data-role="top"] [data-plate-ai]'), null, { timeout: 10000 });
  f = await form();
  check(f.badge === 'read' && f.code === 'J' && f.number === '35729' && f.orange === 0, `the AI's plate in, sure (${JSON.stringify(f)})`);
  const asked = await page.evaluate(() => window.__plateAsked);
  check(asked.length === 1 && asked[0].one === true && asked[0].type === 'image/jpeg', `one model asked, once (${JSON.stringify(asked)})`);
  await page.screenshot({ path: path.join(OUT, 'phone-3-ai-read.png') });

  // 3. The phone unsure, the AI away: orange stays, a short word, the button again.
  await play('away');
  await shot({ emirate: 'DXB', code: 'W', number: '4851', sure: false, codeSure: false });
  await top('.car-shot-badge[data-state="check"]').waitFor({ timeout: 10000 });
  f = await form();
  check(f.orange === 2 && f.ai === 'idle', `the phone unsure — orange, the button there (${JSON.stringify(f)})`);
  await top('[data-plate-ai]').click();
  await page.getByText('ИИ сейчас не ответил').waitFor({ timeout: 8000 });
  await top('[data-plate-ai="idle"]').waitFor({ timeout: 5000 });
  f = await form();
  check(f.badge === 'check' && f.code === 'W' && f.number === '4851' && f.orange === 2, `the AI away — the form as it was (${JSON.stringify(f)})`);
  await page.screenshot({ path: path.join(OUT, 'phone-4-ai-away.png') });

  // 4. No garage AI — no button.
  await play(undefined);
  await shot({ emirate: 'DXB', code: 'K', number: '61537', sure: true, codeSure: true });
  await top('.car-shot-badge[data-state="read"]').waitFor({ timeout: 10000 });
  await settle(400);
  check((await top('[data-plate-ai]').count()) === 0, 'no garage AI — no button');

  check(errors.length === 0, `no errors on the page${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await browser.close();
  console.log('v1.99.1 e2e: all ok');
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
