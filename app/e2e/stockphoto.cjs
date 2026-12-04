const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * The owner's note #41 (04/12): «добавить возможность сфоткать товар с названием товара и номерами деталей и бренд и тд, чтобы
 * автовставились поля, также с фото; использовать ИИ мастерской». «Запчасти → Склад → На склад» on a phone 390×844 with touch,
 * light and dark, and a PC 1440×900; the garage's server played in the page (its AI answers a made-up label):
 * - the sheet: the camera square beside the name;
 * - a photo taken: the strip shows it, the AI fills the empty fields (name, number, brand, original, make, model), its mark by
 *   each, «Заполнено по фото» with «Отменить»; «Отменить» — the fields empty again, the photo stays;
 * - a name typed before the photo stays the manager's;
 * - «Сохранить»: the part on the shelf with its photo on its row; opened again — the photo in its strip;
 * - no AI (no server): the photo is kept, nothing asked, nothing filled.
 * Screenshots — test-results/stockphoto/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5173/ node e2e/stockphoto.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'stockphoto');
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

/** A made-up box label as a JPEG (drawn in the page: a real picture the app can shrink and keep). */
async function labelJpeg(page, seed) {
  const b64 = await page.evaluate(async (s) => {
    const c = document.createElement('canvas');
    c.width = 1200;
    c.height = 800;
    const g = c.getContext('2d');
    g.fillStyle = '#f4f1ea';
    g.fillRect(0, 0, 1200, 800);
    g.fillStyle = '#c8102e';
    g.fillRect(0, 0, 1200, 140);
    g.fillStyle = '#fff';
    g.font = 'bold 90px sans-serif';
    g.fillText('MADEUP PARTS', 40, 105);
    g.fillStyle = '#111';
    g.font = 'bold 80px sans-serif';
    g.fillText('SPARK PLUG', 40, 300);
    g.font = '60px monospace';
    g.fillText(`P/N 90919-0125${s}`, 40, 420);
    g.font = '44px sans-serif';
    g.fillText('FOR TOYOTA COROLLA', 40, 520);
    for (let i = 0; i < 60; i++) g.fillRect(40 + i * 12, 600, i % 3 ? 4 : 8, 140);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }, seed);
  return { name: `label-${seed}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(b64, 'base64') };
}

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
      const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: phone ? 2 : 1, locale: 'ru-RU', hasTouch: phone, isMobile: phone, colorScheme: scheme });
      await ctx.addInitScript((s) => {
        localStorage.setItem('mygarage.feedback', '0');
        localStorage.setItem('mygarage.scheme', s);
        localStorage.setItem('mygarage.lang', 'ru');
        // The very module the app runs: a file edited while the dev server runs is served again as «ai.ts?t=…» — a plain import
        // would be a second copy, and its stub would not reach the app.
        window.__aiUrl = () => performance.getEntriesByType('resource').map((x) => x.name).filter((n) => /\/src\/services\/ai\.ts(\?|$)/.test(n)).pop() ?? '/src/services/ai.ts';
      }, scheme);
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${tag} page: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket/.test(m.text()) && errors.push(`${tag} console: ${m.text()}`));
      const shot = (name) => page.screenshot({ path: `${OUT}/${tag}-${name}.png` });
      const settle = (ms) => page.waitForTimeout(ms);
      const sheet = () => page.locator('.mantine-Modal-content:has([data-stock-sheet])');
      await page.goto(BASE + '#/parts?tab=stock');
      await page.locator('[data-stock-add]').first().waitFor({ timeout: 30000 });
      await settle(800);
      // The garage's server played here: its AI reads the label (what it was asked — counted).
      await page.evaluate(async () => {
        const { setAiTransport } = await import(window.__aiUrl());
        window.__asked = [];
        setAiTransport(async (p, body) => {
          window.__asked.push({ p, type: body?.image?.type, size: body?.image?.data?.length ?? 0 });
          await new Promise((r) => setTimeout(r, 700));
          if (p !== 'label') return {};
          return { isPart: true, name: 'spark plug', partNumbers: ['90919-01253', '4006633123456'], brand: 'MadeUp Parts', kind: 'aftermarket', make: 'Toyota', model: 'Corolla', confidence: 0.9 };
        });
      });
      const open = async () => {
        await page.locator('[data-stock-add]').first().click();
        await sheet().waitFor({ timeout: 10000 });
        await settle(700);
      };
      const field = (sel) => sheet().locator(sel).first().inputValue();
      const take = async (seed) => sheet().locator('input[type=file][capture]').first().setInputFiles(await labelJpeg(page, seed));

      // ---- the sheet: the camera square beside the name
      await open();
      check(await sheet().locator('[data-stock-shoot]').isVisible(), `${tag}: the camera square beside the name`);
      const sq = await sheet().locator('[data-stock-shoot]').boundingBox();
      check(sq && sq.width >= 44 && sq.height >= 44, `${tag}: the square is a 44 pt target (${sq && Math.round(sq.width)}×${sq && Math.round(sq.height)})`);
      await shot('1-sheet');

      // ---- a photo: the AI at work, then the empty fields filled, its marks, «Заполнено по фото · Отменить»
      await take(3);
      await sheet().locator('.strip-tile img').first().waitFor({ timeout: 5000 });
      check(await sheet().locator('.ai-mark[data-busy]').first().waitFor({ timeout: 1500 }).then(() => true, () => false), `${tag}: the AI at work by the name`);
      await page.waitForFunction(() => document.querySelector('[data-stock-name] input, input[data-stock-name]')?.value === 'SPARK PLUG', null, { timeout: 8000 });
      await settle(400);
      check((await field('input[data-stock-number]')) === '90919-01253', `${tag}: the number filled, the barcode left out`);
      check((await field('input[data-stock-brand]')) === 'MADEUP PARTS', `${tag}: the brand filled`);
      check((await field('[data-stock-make]')) === 'Toyota' && (await field('[data-stock-model]')) === 'Corolla', `${tag}: the make and model filled`);
      check((await sheet().locator('[data-stock-kinds] .chip[data-active="true"]').innerText()).includes('Копия'), `${tag}: «Копия» chosen`);
      check((await sheet().locator('.ai-mark:not([data-busy])').count()) >= 5, `${tag}: the AI's mark by what it filled`);
      check((await page.locator('.mantine-Notification-root').filter({ hasText: 'Заполнено по фото' }).count()) === 1, `${tag}: «Заполнено по фото» with «Отменить»`);
      const asked = await page.evaluate(() => window.__asked);
      check(asked.length === 1 && asked[0].p === 'label' && asked[0].type === 'image/jpeg' && asked[0].size > 1000, `${tag}: the photo asked once (${JSON.stringify(asked)})`);
      await shot('2-filled');

      // «Отменить» — the fields empty again, the photo stays
      await page.locator('.mantine-Notification-root').filter({ hasText: 'Заполнено по фото' }).getByRole('button', { name: 'Отменить' }).click();
      await settle(500);
      check((await field('input[data-stock-name]')) === '' && (await field('input[data-stock-number]')) === '' && (await field('[data-stock-make]')) === '', `${tag}: «Отменить» — the fields empty again`);
      check((await sheet().locator('.strip-tile img').count()) === 1, `${tag}: the photo stays`);

      // ---- a name typed first stays the manager's; a second photo fills the rest
      await sheet().locator('input[data-stock-name]').fill('СВЕЧА ЗАЖИГАНИЯ');
      await sheet().locator('input[data-photo-input="stock"]').setInputFiles(await labelJpeg(page, 4));
      await page.waitForFunction(() => document.querySelector('input[data-stock-number]')?.value === '90919-01253', null, { timeout: 8000 });
      await settle(300);
      check((await field('input[data-stock-name]')) === 'СВЕЧА ЗАЖИГАНИЯ', `${tag}: the typed name stays`);
      check((await sheet().locator('.strip-tile img').count()) === 2, `${tag}: two photos in the strip`);
      await sheet().locator('input[data-stock-place]').fill('Полка 3');
      await shot('3-two-photos');

      // ---- «Сохранить»: the part with its photo on its row; opened again — its photos
      await sheet().locator('[data-stock-save]').click();
      await sheet().waitFor({ state: 'detached', timeout: 10000 }).catch(() => undefined);
      await settle(1500);
      const row = page.locator('.list-row').filter({ hasText: 'СВЕЧА ЗАЖИГАНИЯ' }).first();
      await row.waitFor({ timeout: 10000 });
      await page.waitForTimeout(1200);
      check((await row.locator('[data-stock-pic] img').count()) > 0, `${tag}: the photo on the part's row`);
      check((await row.innerText()).includes('90919-01253'), `${tag}: the number on the row`);
      await shot('4-shelf');
      const saved = await page.evaluate(async () => {
        const { db } = await import('/src/db/db.ts');
        const p = (await db.stock.toArray()).find((x) => x.name === 'СВЕЧА ЗАЖИГАНИЯ');
        const m = p ? (await db.media.where('ownerId').equals(p.id).toArray()) : [];
        return { part: p && { partNumber: p.partNumber, brand: p.brand, kind: p.kind, make: p.make, model: p.model }, media: m.map((x) => [x.ownerType, x.slot, x.kind]) };
      });
      check(JSON.stringify(saved.part) === JSON.stringify({ partNumber: '90919-01253', brand: 'MADEUP PARTS', kind: 'aftermarket', make: 'Toyota', model: 'Corolla' }), `${tag}: saved as filled (${JSON.stringify(saved.part)})`);
      check(saved.media.length === 2 && saved.media.every((x) => x.join() === 'stock,photo,photo'), `${tag}: both photos kept with it (${JSON.stringify(saved.media)})`);
      await row.locator('.title').first().click();
      await sheet().waitFor({ timeout: 10000 });
      await page.waitForFunction(() => document.querySelectorAll('.mantine-Modal-content .strip-tile img').length === 2, null, { timeout: 8000 }).catch(() => undefined);
      check((await sheet().locator('.strip-tile img').count()) === 2, `${tag}: opened again — its photos in the strip`);
      check((await page.evaluate(() => window.__asked.length)) === 2, `${tag}: opening asks nothing`);
      await shot('5-again');
      await page.keyboard.press('Escape');
      await sheet().waitFor({ state: 'detached', timeout: 10000 }).catch(() => undefined);
      await settle(500);

      // ---- no AI: the photo kept, nothing asked, nothing filled
      await page.evaluate(async () => {
        const { setAiTransport } = await import(window.__aiUrl());
        setAiTransport(undefined);
      });
      await open();
      await take(5);
      await sheet().locator('.strip-tile img').first().waitFor({ timeout: 5000 });
      await settle(1200);
      check((await field('input[data-stock-name]')) === '' && (await page.evaluate(() => window.__asked.length)) === 2, `${tag}: no AI — the photo kept, nothing asked, nothing filled`);
      await page.keyboard.press('Escape');
      await settle(400);
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log(`\n${errors.length} problem(s):\n- ${errors.join('\n- ')}`);
    process.exit(1);
  }
  console.log('\nall ok');
})();
