/*
 * v1.54: the complaint said or typed in Russian — written in English on the job card by the garage's AI («Сказать», «На английский»);
 * the VIN off its photo read by the phone and the garage's AI together (proven — into the card; not proven — «Проверка VIN» with the
 * AI's mark). The garage's server and its AI are played in the page (nothing leaves it); the registration card is the made-up one of
 * server/ai-eval/media.
 *
 *   node e2e/v154.cjs [http://localhost:5173/]   — screenshots in test-results/v154/
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const BASE = process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v154');
fs.mkdirSync(OUT, { recursive: true });
const CARD = fs.readFileSync(path.join(__dirname, '..', '..', 'server', 'ai-eval', 'media', 'card-1.jpg')).toString('base64');
const RU = 'Стучит спереди справа на кочках, кондиционер слабо холодит';
const EN = 'Knocking from the front right over bumps.\nA/C is not cooling well.';
const SAID = 'Brakes squeak when stopping.';
const VIN = 'KNDPM3AC8L7123456';

async function launch() {
  // a microphone the page can record from (Chromium's own made-up one)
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
    for (const size of [
      { width: 390, height: 844 },
      { width: 1440, height: 900 },
    ]) {
      const phone = size.width < 768;
      const tag = phone ? 'phone' : 'pc';
      const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: phone ? 2 : 1, locale: 'ru-RU', hasTouch: phone, isMobile: phone, permissions: ['microphone'] });
      await ctx.addInitScript(() => {
        localStorage.setItem('mygarage.feedback', '0');
        localStorage.setItem('mygarage.lang', 'ru');
        window.__url = (name) => performance.getEntriesByType('resource').map((x) => x.name).filter((n) => new RegExp(`/src/${name}(\\?|$)`).test(n)).pop() ?? `/src/${name}`;
      });
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${tag} page: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket/.test(m.text()) && errors.push(`${tag} console: ${m.text()}`));
      const shot = (name) => page.screenshot({ path: `${OUT}/${tag}-${name}.png` });
      const settle = (ms) => page.waitForTimeout(ms);

      await page.goto(BASE + '#/settings?tab=data');
      await page.getByRole('button', { name: 'Загрузить демо-данные' }).click();
      await page.getByText('Демо-данные загружены').first().waitFor({ timeout: 30000 });
      await page.goto(BASE + '#/');
      await page.getByText('Camry').first().waitFor({ timeout: 30000 });
      await settle(800);

      // A job in the garage now; its car without a VIN; the AI played: the complaint, the VIN off a photo.
      const seed = await page.evaluate(
        async ({ en, said, vin }) => {
          const { db } = await import(window.__url('db/db.ts'));
          const ai = await import(window.__url('services/ai.ts'));
          const trust = await import(window.__url('services/aiTrust.ts'));
          trust.setTrustTransport(async () => undefined);
          window.__asked = [];
          window.__vin = 'apart';
          ai.setAiTransport(async (path, body) => {
            window.__asked.push(path);
            if (path === 'complaint') return body.audio ? { english: said, text: 'Тормоза скрипят', from: 'ru' } : { english: en, text: body.text, from: 'ru' };
            if (path === 'vin-photo') {
              // two models apart at one place — not proven by the AI alone; the place marked
              if (window.__vin === 'apart') return { reads: [{ vin, unsure: [], model: 'm1', year: 2020 }, { vin: vin.slice(0, 12) + '8' + vin.slice(13), unsure: [13], model: 'm2', year: 2020 }] };
              return { reads: [{ vin, unsure: [], model: 'm1', year: 2020 }, { vin, unsure: [], model: 'm2', year: 2020 }] };
            }
            throw new Error(`no ai: ${path}`);
          });
          const orders = (await db.orders.toArray()).filter((o) => ['diagnostics', 'awaiting_approval', 'in_progress'].includes(o.stage)).sort((a, b) => a.number - b.number);
          const o = orders[0];
          await db.orders.update(o.id, { complaint: '' });
          await db.vehicles.update(o.vehicleId, { vin: undefined, year: undefined, vinAi: undefined });
          return { orderId: o.id, vehicleId: o.vehicleId };
        },
        { en: EN, said: SAID, vin: VIN },
      );

      // — The complaint: typed in Russian, «На английский» —
      await page.goto(BASE + `#/orders/${seed.orderId}`);
      await page.locator('.job-complaint, [data-car-compact]').first().waitFor({ timeout: 20000 });
      // («Цена», «Ждём», «В работе» on the phone: the car's card one line — a tap opens it whole)
      if (await page.locator('[data-car-compact]').isVisible().catch(() => false)) await page.locator('[data-car-compact-name]').first().click();
      const row = page.locator('.job-complaint').first();
      await row.waitFor({ timeout: 10000 });
      await row.click();
      const field = page.locator('.mantine-Modal-content textarea').first();
      await field.waitFor({ timeout: 10000 });
      await field.fill(RU);
      const english = page.locator('[data-complaint-english]');
      await english.waitFor({ timeout: 5000 });
      check(await page.locator('[data-complaint-say]').isVisible(), `${tag}: «Сказать» under the complaint`);
      await shot('1-complaint-ru');
      await english.click();
      await page.waitForFunction((en) => document.querySelector('.mantine-Modal-content textarea')?.value === en, EN, { timeout: 10000 });
      check(!(await english.isVisible().catch(() => false)), `${tag}: the field in English — «На английский» gone`);
      await settle(400);
      await shot('2-complaint-en');

      // — Said aloud: «Сказать» → «Готово» → the English after what is there —
      await page.locator('[data-complaint-say]').click();
      await page.locator('[data-complaint-say="on"]').waitFor({ timeout: 10000 });
      await settle(1600);
      await shot('3-complaint-listening');
      await page.locator('[data-complaint-say="on"]').click();
      await page.waitForFunction((x) => document.querySelector('.mantine-Modal-content textarea')?.value === x, `${EN}\n${SAID}`, { timeout: 15000 });
      check(true, `${tag}: said aloud — the English put after the field's words`);
      await settle(300);
      await shot('4-complaint-said');
      await page.locator('.mantine-Modal-content').getByRole('button', { name: 'Сохранить' }).click();
      await settle(800);
      const saved = await page.evaluate(async (id) => {
        const { db } = await import(window.__url('db/db.ts'));
        return (await db.orders.get(id)).complaint;
      }, seed.orderId);
      check(saved === `${EN}\n${SAID}`, `${tag}: the complaint saved in English`);
      await shot('5-complaint-on-job');

      // — The VIN: the AI's two models apart, the phone with them — «Проверка VIN» with the AI's mark, or proven —
      await page.evaluate(
        async ({ card, vehicleId }) => {
          const cover = await import(window.__url('services/cover.ts'));
          const bytes = Uint8Array.from(atob(card), (c) => c.charCodeAt(0));
          await cover.setMulkiya(vehicleId, 'mulkiya', new Blob([bytes], { type: 'image/jpeg' }));
          const vr = await import(window.__url('features/job/VinRead.tsx'));
          const i18n = (await import(window.__url('i18n/index.ts'))).default;
          vr.readVin(vehicleId, i18n.t.bind(i18n));
        },
        { card: CARD, vehicleId: seed.vehicleId },
      );
      // The phone's reading takes its time (its OCR loaded the first time).
      let outcome = 'none';
      for (let i = 0; i < 120 && outcome === 'none'; i++) {
        await settle(1000);
        outcome = await page.evaluate(async (vehicleId) => {
          const { db } = await import(window.__url('db/db.ts'));
          const v = await db.vehicles.get(vehicleId);
          if (v?.vin) return 'filled';
          const vr = await import(window.__url('features/job/VinRead.tsx'));
          vr.openVinCheck(vehicleId);
          return document.querySelector('[data-vin-ai]') ? 'check' : 'none';
        }, seed.vehicleId);
      }
      check(outcome === 'check' || outcome === 'filled', `${tag}: the VIN read with the AI — ${outcome}`);
      check((await page.evaluate(() => window.__asked.filter((p) => p === 'vin-photo').length)) >= 1, `${tag}: the photo asked of the AI`);
      await settle(600);
      await shot(`6-vin-${outcome}`);
      if (outcome === 'check') {
        // the AI's reading kept — into the card
        await page.locator('.mantine-Modal-content').getByRole('button', { name: /Сохранить/ }).first().click().catch(() => undefined);
        await settle(600);
      }
      // — «Новый заказ»: the same «Сказать» under the complaint —
      await page.goto(BASE + '#/orders/new');
      const say = page.locator('[data-complaint-say]').first();
      const there = await say.waitFor({ timeout: 15000 }).then(() => true).catch(() => false);
      check(there, `${tag}: «Сказать» in «Новый заказ»`);
      if (there) {
        await say.scrollIntoViewIfNeeded();
        await settle(400);
        await shot('7-new-order');
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log(`\n${errors.length} problem(s):\n${errors.join('\n')}`);
    process.exit(1);
  }
  console.log('\nall ok');
})();
