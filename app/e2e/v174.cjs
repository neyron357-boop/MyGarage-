const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.74 — a supplier off its business card (the owner: «камеру с искусственным интеллектом, которая по фото визитки добавляет
 * поставщика… снял переднюю часть визитки и заднюю часть, и ИИ автоматически создал карточку поставщика»). «Запчасти →
 * Поставщики» on a phone 390×844 with touch (light and dark; a made-up camera — Chromium's fake one) and a PC 1440×900; the
 * garage's server played in the page (its AI answers a made-up card):
 * - «Снять визитку» — the app's camera: a card frame, «1 / 2 · Лицевая сторона»; the shutter — «2 / 2 · Обратная сторона» and
 *   «Без оборота»; the second shot closes it by itself;
 * - the sheet: «ИИ читает визитку», then the fields filled (name, Arabic name, the WhatsApp number as the main one, the other
 *   numbers as chips, the address, the makes, what it sells, the person, the TRN and e-mail in the notes), the AI's mark by each;
 * - saved at once with both photos («… — добавлен по визитке · Отменить»), the sheet stays on it; «Отменить» — gone, the sheet
 *   closed;
 * - the same card again when it is in the base — not saved twice: «Уже в базе»;
 * - a PC: «Добавить визитку» — both sides picked as files, the same.
 * Screenshots — test-results/v174/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5173/ node e2e/v174.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v174');
fs.mkdirSync(OUT, { recursive: true });

const FAKE_CAM = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'];
async function launch() {
  for (const channel of [process.env.E2E_BROWSER, undefined, 'chrome', 'msedge'].filter((x, i) => x || i === 1)) {
    try {
      return await chromium.launch({ ...(channel ? { channel } : {}), args: FAKE_CAM });
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

/** A made-up card side as a JPEG (drawn in the page). */
async function sideJpeg(page, words) {
  const b64 = await page.evaluate(async (w) => {
    const c = document.createElement('canvas');
    c.width = 1400;
    c.height = 820;
    const g = c.getContext('2d');
    g.fillStyle = '#fbfaf6';
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#111';
    g.font = 'bold 80px sans-serif';
    w.forEach((line, i) => g.fillText(line, 70, 160 + i * 130));
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }, words);
  return { name: `${words[0].slice(0, 8)}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(b64, 'base64') };
}

const CARD = {
  isCard: true,
  name: 'SAND FALCON AUTO SPARE PARTS TR. LLC',
  nameAr: 'صقر الرمال لتجارة قطع غيار السيارات',
  person: 'Mohammed Saleem',
  role: 'Sales Manager',
  phones: [
    { number: '06 534 1122', label: 'tel' },
    { number: '+971 55 123 4567', label: 'whatsapp' },
    { number: '06 534 1123', label: 'fax' },
    { number: '050 765 4321', label: 'mobile' },
  ],
  email: 'info@sandfalcon-parts.ae',
  website: 'www.sandfalcon-parts.ae',
  address: 'Industrial Area 12',
  emirate: 'Sharjah',
  makes: ['Nissan', 'Toyota', 'Mitsubishi'],
  parts: 'new & used japanese parts, engines, gearboxes',
  condition: 'both',
  service: false,
  trn: '100345678900003',
  confidence: 0.93,
};

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    for (const [scheme, size] of [
      ['light', { width: 390, height: 844 }],
      ['dark', { width: 390, height: 844 }],
      ['light', { width: 1440, height: 900 }],
    ]) {
      const phone = size.width < 768;
      const tag = `${phone ? 'phone' : 'pc'}-${scheme}`;
      const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: phone ? 2 : 1, locale: 'ru-RU', hasTouch: phone, isMobile: phone, colorScheme: scheme, permissions: ['camera'] });
      await ctx.addInitScript((s) => {
        localStorage.setItem('mygarage.feedback', '0');
        localStorage.setItem('mygarage.scheme', s);
        localStorage.setItem('mygarage.lang', 'ru');
        // The very module the app runs (a file edited while the dev server runs is served again as «ai.ts?t=…»).
        window.__aiUrl = () => performance.getEntriesByType('resource').map((x) => x.name).filter((n) => /\/src\/services\/ai\.ts(\?|$)/.test(n)).pop() ?? '/src/services/ai.ts';
      }, scheme);
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${tag} page: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket/.test(m.text()) && errors.push(`${tag} console: ${m.text()}`));
      const shot = (name) => page.screenshot({ path: `${OUT}/${tag}-${name}.png` });
      const settle = (ms) => page.waitForTimeout(ms);
      const sheet = () => page.locator('.mantine-Modal-content:has([data-supplier-name])').last();
      await page.goto(BASE + '#/parts?tab=suppliers');
      await page.locator('[data-card-scan]').first().waitFor({ timeout: 30000 });
      await settle(800);
      await page.evaluate(async (card) => {
        const { setAiTransport } = await import(window.__aiUrl());
        window.__asked = [];
        setAiTransport(async (p, body) => {
          window.__asked.push({ p, n: body?.images?.length ?? 0, sizes: (body?.images ?? []).map((i) => i.data.length) });
          await new Promise((r) => setTimeout(r, 900));
          return p === 'card' ? card : {};
        });
      }, CARD);
      const front = await sideJpeg(page, ['SAND FALCON AUTO', 'SPARE PARTS']);
      const back = await sideJpeg(page, ['Mohammed Saleem', '+971 55 123 4567']);
      await shot('0-tab');
      const btn = await page.locator('[data-card-scan]').first().boundingBox();
      check(btn && btn.height >= (phone ? 44 : 32) && (await page.locator('[data-card-scan]').first().innerText()).includes(phone ? 'Снять визитку' : 'Добавить визитку'), `${tag}: the card's button in the suppliers' tab`);

      if (phone) {
        // ---- the app's camera: the frame, the front, the back, closed by itself
        await page.locator('[data-card-scan]').first().click();
        await page.locator('.cam[data-phase="live"]').waitFor({ timeout: 15000 });
        await page.locator('[data-card-cam="front"]').waitFor({ timeout: 5000 });
        check((await page.locator('.card-cam-step').innerText()).replace(/\s+/g, ' ').includes('1 / 2 Лицевая сторона'), `${tag}: «1 / 2 · Лицевая сторона»`);
        check((await page.locator('[data-cam-done]').count()) === 0, `${tag}: nothing taken — no «Готово»`);
        await settle(300);
        await shot('1-camera-front');
        await page.locator('.cam-shutter').click();
        await page.locator('[data-card-cam="back"]').waitFor({ timeout: 5000 });
        check((await page.locator('.card-cam-step').innerText()).replace(/\s+/g, ' ').includes('2 / 2 Обратная сторона'), `${tag}: «2 / 2 · Обратная сторона»`);
        check((await page.locator('[data-cam-done]').innerText()).trim() === 'Без оборота', `${tag}: «Без оборота» after the front`);
        await settle(500);
        await shot('2-camera-back');
        await page.locator('.cam-shutter').click();
        await page.locator('.cam').waitFor({ state: 'detached', timeout: 5000 });
        check(true, `${tag}: the second shot closed the camera`);
      } else {
        // ---- a PC: both sides as files
        const chooser = page.waitForEvent('filechooser');
        await page.locator('[data-card-scan]').first().click();
        await (await chooser).setFiles([front, back]);
      }

      // ---- the sheet: the AI at work, then the fields filled and the supplier saved at once
      await sheet().waitFor({ timeout: 10000 });
      check(await page.locator('[data-card-reading]').waitFor({ timeout: 3000 }).then(() => true, () => false), `${tag}: «ИИ читает визитку» while it reads`);
      await shot('3-reading');
      await page.locator('.mantine-Notification-root').filter({ hasText: 'добавлен по визитке' }).waitFor({ timeout: 10000 });
      await settle(600);
      const val = (sel) => sheet().locator(sel).first().inputValue();
      check((await val('input[data-supplier-name]')) === 'SAND FALCON AUTO SPARE PARTS TR. LLC', `${tag}: the name`);
      check((await val('input[data-supplier-phone]')) === '+971 55 123 4567', `${tag}: the WhatsApp number is the main one`);
      check((await sheet().locator('[data-card-phones] .chip').count()) === 3, `${tag}: three numbers as chips (no fax)`);
      check((await val('input[data-supplier-address]')) === 'Industrial Area 12, Sharjah', `${tag}: the address with its emirate`);
      const notes = await val('textarea[data-supplier-notes]');
      check(/Mohammed Saleem — Sales Manager/.test(notes) && /TRN 100345678900003 · info@sandfalcon-parts\.ae/.test(notes) && /Fax \+971 6 534 1123/.test(notes), `${tag}: the person, the TRN, the e-mail and the fax in the notes`);
      const activeMakes = await sheet().locator('[aria-label="Марки"] .chip[data-active="true"]').allInnerTexts();
      check(['Nissan', 'Toyota', 'Mitsubishi'].every((m) => activeMakes.includes(m)), `${tag}: the makes (${activeMakes.join(', ')})`);
      check((await sheet().locator('.ai-mark:not([data-busy])').count()) >= 5, `${tag}: the AI's mark by what it filled`);
      check((await sheet().locator('.mantine-Modal-title').innerText()).trim() === 'Поставщик', `${tag}: the sheet is the saved supplier's now`);
      const saved = await page.evaluate(async () => {
        const { db } = await import('/src/db/db.ts');
        const s = (await db.suppliers.toArray()).find((x) => /SAND FALCON/.test(x.name));
        const m = s ? await db.media.where('ownerId').equals(s.id).toArray() : [];
        return s && { id: s.id, phone: s.phone, phones: s.phones, makes: s.makes, condition: s.condition, nameAr: s.nameAr, address: s.address, card: s.cardMediaIds?.length, media: m.map((x) => [x.ownerType, x.slot].join()) };
      });
      check(saved?.phone === '+971551234567' && JSON.stringify(saved?.phones) === JSON.stringify(['+971507654321', '+97165341122']) && saved?.condition === 'both' && !!saved?.nameAr, `${tag}: saved as read (${JSON.stringify(saved)})`);
      check(saved?.card === 2 && saved.media.length === 2 && saved.media.every((x) => x === 'supplier,card'), `${tag}: both sides kept as its card`);
      const asked = await page.evaluate(() => window.__asked);
      check(asked.length === 1 && asked[0].p === 'card' && asked[0].n === 2 && asked[0].sizes.every((n) => n > 1000), `${tag}: one question with both sides (${JSON.stringify(asked)})`);
      await shot('4-made');
      await sheet().locator('textarea[data-supplier-notes]').evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await settle(300);
      await shot('5-made-below');

      // ---- «Отменить»: gone, the sheet closed
      await page.locator('.mantine-Notification-root').filter({ hasText: 'добавлен по визитке' }).getByRole('button', { name: 'Отменить' }).click();
      await sheet().waitFor({ state: 'detached', timeout: 8000 }).catch(() => undefined);
      await settle(800);
      const left = await page.evaluate(async (id) => {
        const { db } = await import('/src/db/db.ts');
        return { s: !!(await db.suppliers.get(id)), media: await db.media.where('ownerId').equals(id).count() };
      }, saved?.id);
      check(!left.s && left.media === 0 && (await sheet().count()) === 0, `${tag}: «Отменить» — gone with its photos, the sheet closed (${JSON.stringify(left)})`);

      // ---- the same card when it is in the base: not saved twice — «Уже в базе»
      await page.evaluate(async () => {
        const { db, uid } = await import('/src/db/db.ts');
        await db.suppliers.add({ id: uid(), name: 'Falcon Sharjah', phone: '+971551234567', createdAt: new Date().toISOString() });
      });
      await settle(600);
      if (phone) {
        await page.locator('[data-card-scan]').first().click();
        await page.locator('.cam[data-phase="live"]').waitFor({ timeout: 15000 });
        await page.locator('input[data-cam-photos]').setInputFiles([front, back]);
        await page.locator('.cam').waitFor({ state: 'detached', timeout: 5000 });
      } else {
        const chooser = page.waitForEvent('filechooser');
        await page.locator('[data-card-scan]').first().click();
        await (await chooser).setFiles([front, back]);
      }
      await sheet().waitFor({ timeout: 10000 });
      await sheet().locator('button.suggest[data-twin]').waitFor({ timeout: 10000 });
      await settle(400);
      const count = await page.evaluate(async () => (await (await import('/src/db/db.ts')).db.suppliers.toArray()).filter((s) => /FALCON/i.test(s.name)).length);
      check(count === 1 && (await sheet().locator('button.suggest[data-twin]').innerText()).includes('Falcon Sharjah'), `${tag}: in the base already — offered, not saved twice`);
      await shot('6-twin');
      // Opened instead: the card fills what it lacks, its photos join it at «Сохранить»
      await sheet().locator('[data-open-twin]').click();
      await settle(800);
      check((await val('input[data-supplier-name]')) === 'Falcon Sharjah' && (await val('input[data-supplier-address]')) === 'Industrial Area 12, Sharjah', `${tag}: the one in the base keeps its name, gets the card's address`);
      await sheet().getByRole('button', { name: 'Сохранить' }).click();
      await sheet().waitFor({ state: 'detached', timeout: 8000 }).catch(() => undefined);
      await settle(800);
      const twin = await page.evaluate(async () => {
        const s = (await (await import('/src/db/db.ts')).db.suppliers.toArray()).find((x) => x.name === 'Falcon Sharjah');
        return { card: s?.cardMediaIds?.length, phones: s?.phones, address: s?.address };
      });
      check(twin.card === 2 && twin.address === 'Industrial Area 12, Sharjah' && twin.phones?.length === 2, `${tag}: the card's photos and numbers kept with the one in the base (${JSON.stringify(twin)})`);
      // new photos of it — asked once more (the server answers it from its cache); the one in the base opened — not asked again
      check((await page.evaluate(() => window.__asked.length)) === 2, `${tag}: the photos read once (${await page.evaluate(() => window.__asked.length)})`);
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.error(`\n${errors.length} problem(s):\n${errors.join('\n')}`);
    process.exit(1);
  }
  console.log('\nall ok');
})();
