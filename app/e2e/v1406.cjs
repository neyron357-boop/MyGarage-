const { chromium } = require('playwright');

/*
 * v1.40.6 — the owner's third iPhone recording of 03/12: in «Добавить позицию» after «Надиктовать» the field was read-only
 * the whole time the AI heard the recording (up to 90 s); it was tapped ten times in 12 s, the keyboard never came, and the
 * sheet was closed with nothing added. Here (a phone 390×844 with touch, Chrome's fake microphone, the AI played in the page
 * and held until the test lets it answer; every name made up):
 * - while the microphone is on, the field is read-only (as before);
 * - while the AI hears, the field takes typing;
 * - the AI's line comes on the job and what was typed stays in the field, then goes on the job by Enter.
 *
 * Usage: start the dev server (npm run dev -- --port 5173), then: node e2e/v1406.cjs [base url]
 */
const BASE = process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/';

async function launch() {
  const args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'];
  for (const channel of [process.env.E2E_BROWSER, undefined, 'chrome', 'msedge'].filter((x, i) => x || i === 1)) {
    try {
      return await chromium.launch(channel ? { channel, args } : { args });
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
    await ctx.grantPermissions(['microphone'], { origin: new URL(BASE).origin });
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket/.test(m.text()) && errors.push(`console: ${m.text()}`));
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);

    await page.goto(BASE + '#/');
    await page.waitForTimeout(1200);
    const jobId = await page.evaluate(async () => {
      const { createCustomer } = await import('/src/services/customers.ts');
      const { checkIn } = await import('/src/services/orders.ts');
      const c = await createCustomer({ name: 'Dictation Test', phone: '+971501110001', type: 'individual', preferredChannel: 'whatsapp', docLanguage: 'en' });
      const o = await checkIn({ customerId: c.id, plate: { emirate: 'DXB', code: 'Q', number: String(50000 + Math.floor(Math.random() * 9000)) }, make: 'Toyota', model: 'Camry', name: c.name, phone: c.phone, docLanguage: 'en', complaint: '', arrivedNow: true });
      return o.id;
    });
    // The AI, played: it hears the recording only when the test says so.
    await page.evaluate(async () => {
      const url = performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('/src/services/ai.ts')) ?? '/src/services/ai.ts';
      const { setAiTransport } = await import(/* @vite-ignore */ url);
      let let_go;
      const held = new Promise((r) => (let_go = r));
      window.__answer = () => let_go();
      window.__asked = 0;
      setAiTransport(async (q) => {
        if (q === 'lines') {
          window.__asked++;
          await held;
          return { text: 'тормозные колодки передние', lines: [{ name: 'FRONT BRAKE PADS', qty: 1, kind: 'part', price: 0 }] };
        }
        if (q === 'part-name') return { fixed: '', english: '', isPart: true, kind: 'part', kindSure: 0.5, confidence: 0.5 };
        if (q === 'labour') return { text: '' };
        throw new Error('not played');
      });
    });
    await page.goto(BASE + `#/orders/${jobId}`);
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').waitFor({ timeout: 15000 });
    await page.waitForTimeout(500);
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').tap();
    const qa = page.locator('.mantine-Modal-content').filter({ has: page.locator('.qa-field') });
    await qa.waitFor();
    const field = qa.locator('.qa-field input');
    const mic = qa.locator('[data-qa-voice]');
    await mic.waitFor({ timeout: 8000 });
    await page.waitForTimeout(400);

    await mic.tap();
    await qa.locator('[data-qa-voice="on"]').waitFor({ timeout: 8000 });
    check(await field.evaluate((el) => el.readOnly), 'while the microphone is on, the field is read-only');
    await page.waitForTimeout(1300);
    await qa.locator('[data-qa-voice="on"]').tap();
    await page.waitForFunction(() => window.__asked === 1, null, { timeout: 8000 });

    // The AI is hearing it now.
    check(!(await field.evaluate((el) => el.readOnly)), 'while the AI hears, the field is not read-only');
    await field.tap();
    await field.pressSequentially('TEST BRACKET', { delay: 20 });
    check((await field.inputValue()) === 'TEST BRACKET', `while the AI hears, the field takes typing («${await field.inputValue()}»)`);

    await page.evaluate(() => window.__answer());
    await page.waitForFunction(() => [...document.querySelectorAll('.mantine-Modal-content .qa-added-name')].some((x) => x.textContent?.includes('FRONT BRAKE PADS')), null, { timeout: 15000 }).catch(() => undefined);
    const heard = await qa.locator('.qa-added-name').allInnerTexts();
    check(heard.some((x) => x.includes('FRONT BRAKE PADS')), `the AI's line is on the job (${heard.join(', ')})`);
    check((await field.inputValue()) === 'TEST BRACKET', `what was typed stays in the field («${await field.inputValue()}»)`);

    await field.press('Enter');
    await page.waitForFunction(() => [...document.querySelectorAll('.mantine-Modal-content .qa-added-name')].some((x) => x.textContent?.includes('TEST BRACKET')), null, { timeout: 15000 }).catch(() => undefined);
    const after = await qa.locator('.qa-added-name').allInnerTexts();
    check(after.some((x) => x.includes('TEST BRACKET')) && after.some((x) => x.includes('FRONT BRAKE PADS')), `Enter puts the typed one on the job too (${after.join(', ')})`);
    check((await field.inputValue()) === '', 'the field is empty after it');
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
