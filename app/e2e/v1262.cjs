const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.26.2 — «голосовая запись и обработка не работает, раньше работало» (02/12). v1.19.7 set the page's audio session to
 * «ambient» at the first touch; on the iPhone WebKit puts that before the microphone's PlayAndRecord — every recording was
 * silence. Chrome has no `navigator.audioSession`: here the page gets a stand-in that writes down every type set on it, and
 * Chrome's fake microphone (its test tone). A phone 390×844 with touch; every name made up; the AI is played in the page.
 *  1. the first touches (the interface's sounds wake up) — the audio session stays «auto»;
 *  2. a job's «Заметки» → «Голосовое» 1.5 s → «Готово» — a voice note with its recording;
 *  3. «Добавить позицию» → «Надиктовать» → «Готово» — the recording goes to the AI, its lines come on the job;
 *  4. the audio session was never set to «ambient» (nor anything that stops the microphone).
 * Screenshots — test-results/v1262/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5207/ node e2e/v1262.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1262');
fs.mkdirSync(OUT, { recursive: true });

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
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
    await ctx.grantPermissions(['microphone'], { origin: new URL(BASE).origin });
    await ctx.addInitScript(() => {
      localStorage.setItem('mygarage.feedback', '0');
      // The iPhone's audio session, as WebKit has it (Safari 16.4+): a type the page may set; every type set is written down.
      const said = [];
      let type = 'auto';
      window.__sessionTypes = said;
      Object.defineProperty(navigator, 'audioSession', {
        configurable: true,
        value: {
          get type() {
            return type;
          },
          set type(v) {
            said.push(v);
            type = v;
          },
        },
      });
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket/.test(m.text()) && errors.push(`console: ${m.text()}`));
    const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);

    await page.goto(BASE + '#/');
    await page.waitForTimeout(1200);
    const jobId = await page.evaluate(async () => {
      const { createCustomer } = await import('/src/services/customers.ts');
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const c = await createCustomer({ name: 'Voice Test', phone: '+971501110000', type: 'individual', preferredChannel: 'whatsapp', docLanguage: 'en' });
      const o = await checkIn({ customerId: c.id, plate: { emirate: 'DXB', code: 'Q', number: String(40000 + Math.floor(Math.random() * 9000)) }, make: 'Toyota', model: 'Camry', name: c.name, phone: c.phone, docLanguage: 'en', complaint: '', arrivedNow: true });
      await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'ENGINE OIL FILTER', qty: 1, unitPriceFils: 4500 });
      return o.id;
    });

    // 1. The first touches wake the interface's sounds.
    await page.touchscreen.tap(200, 400);
    await page.mouse.click(200, 400);
    await page.waitForTimeout(300);
    check((await page.evaluate(() => navigator.audioSession.type)) === 'auto', '1: after the first touches the audio session is «auto»');

    // 2. A voice note.
    await page.goto(BASE + `#/orders/${jobId}?tab=notes`);
    const mic = top('[aria-label="Голосовое"]');
    await mic.waitFor({ timeout: 20000 });
    await page.waitForTimeout(500);
    await mic.tap();
    await top('.notes-field.recording').waitFor({ timeout: 8000 });
    await page.waitForTimeout(1600);
    await shot('01-note-recording');
    await top('[aria-label="Готово"]').tap();
    let note = null;
    for (let k = 0; k < 30 && !note?.bytes; k++) {
      await page.waitForTimeout(300);
      note = await page.evaluate(async (id) => {
        const { db } = await import('/src/db/db.ts');
        const n = (await db.notes.where('orderId').equals(id).toArray()).find((x) => x.kind === 'voice');
        if (!n) return null;
        const blob = await db.mediaBlobs.get(n.mediaId);
        const file = blob?.blob ?? blob?.thumb;
        return { seconds: n.seconds, bytes: file?.size ?? 0, type: file?.type ?? '' };
      }, jobId);
    }
    check(!!note && note.bytes > 1000 && note.seconds >= 1 && /^audio\//.test(note.type), `2: the voice note kept with its recording (${JSON.stringify(note)})`);
    await page.waitForTimeout(600);
    await shot('02-note-kept');

    // 3. Lines dictated: the recording to the AI (played here), its lines on the job.
    await page.evaluate(async () => {
      // The module the app itself loaded (a dev server that has reloaded it serves it as «ai.ts?t=…» — another instance).
      const url = performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('/src/services/ai.ts')) ?? '/src/services/ai.ts';
      const { setAiTransport } = await import(/* @vite-ignore */ url);
      window.__heard = [];
      setAiTransport(async (q, body) => {
        if (q === 'lines') {
          window.__heard.push({ type: body.audio.type, bytes: Math.floor((body.audio.data.length * 3) / 4) });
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
    const dictate = qa.locator('[data-qa-voice]');
    await dictate.waitFor({ timeout: 8000 });
    await page.waitForTimeout(400);
    await dictate.click();
    await qa.locator('[data-qa-voice="on"]').waitFor({ timeout: 8000 });
    await page.waitForTimeout(1600);
    await shot('03-dictating');
    await qa.locator('[data-qa-voice="on"]').click();
    await page.waitForFunction(() => document.querySelectorAll('.mantine-Modal-content .qa-added-name').length >= 1, null, { timeout: 15000 }).catch(() => undefined);
    const heard = await page.evaluate(() => window.__heard);
    check(heard.length === 1 && heard[0].bytes > 1000 && /^audio\//.test(heard[0].type), `3: the recording went to the AI (${JSON.stringify(heard)})`);
    const added = await qa.locator('.qa-added-name').allInnerTexts();
    check(added.some((x) => x.includes('FRONT BRAKE PADS')), `3: the AI's line on the job (${added.join(', ')})`);
    await page.waitForTimeout(400);
    await shot('04-dictated');

    // 4. Nothing set the audio session to a type the microphone cannot record in.
    const types = await page.evaluate(() => [...window.__sessionTypes, navigator.audioSession.type]);
    check(!types.some((x) => x !== 'auto' && x !== 'play-and-record'), `4: the audio session stayed one the microphone records in (${types.join(' → ')})`);
    await ctx.close();
  } catch (e) {
    errors.push(`stopped: ${e.message}`);
  } finally {
    await browser.close();
  }
  console.log(errors.length ? `ERRORS:\n${errors.join('\n')}` : 'ERRORS: none');
  process.exit(errors.length ? 1 : 0);
})();
