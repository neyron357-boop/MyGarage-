const fs = require('fs');
const { openJobTab } = require('./jobtab.cjs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * v1.33 (the owner: «описания позиций — всегда заглавными»; «из Job card одной кнопкой скопировать текст мест, где дефект — только
 * мест и всё»; «автоисправления с помощью ИИ в описаниях деталей»): a line's description typed in small letters — the field shows
 * capitals, the AI (played in the page) puts its typo right, kept in capitals, a card «Описание исправлено»; the job card's
 * «Копировать» — the damaged parts alone, a part a line, each once, in the job's documents' language. Phone 390×844 and PC
 * 1440×900; shots in test-results/v133/.
 *   node e2e/v133.cjs [base]   (a fresh dev server: npm run dev)
 */
const BASE = process.argv[2] || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v133');
fs.mkdirSync(OUT, { recursive: true });

async function launch() {
  for (const channel of [process.env.E2E_BROWSER, 'chromium', 'chrome', 'msedge'].filter(Boolean)) {
    try {
      return await chromium.launch(channel === 'chromium' ? { args: ['--enable-unsafe-swiftshader'] } : { channel, args: ['--enable-unsafe-swiftshader'] });
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

const errors = [];
const check = (ok, what) => {
  console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
  if (!ok) errors.push(what);
};
const until = async (fn, ms = 10000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v || Date.now() > end) return v;
    await new Promise((r) => setTimeout(r, 150));
  }
};

async function run(browser, tag) {
  const phone = tag === 'phone';
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: phone, isMobile: phone });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(BASE).origin });
  await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
  const page = await ctx.newPage();
  page.setDefaultNavigationTimeout(180000);
  page.on('pageerror', (e) => errors.push(`${tag} page: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|net::ERR/.test(m.text()) && errors.push(`${tag} console: ${m.text()}`));
  const shot = (name) => page.screenshot({ path: `${OUT}/${tag}-${name}.png` });
  const tap = (l) => (phone ? l.tap() : l.click());
  await page.goto(BASE + '#/');
  await page.waitForTimeout(1200);
  const job = await page.evaluate(async (n) => {
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { getOrCreateInspection, addDamageMark } = await import('/src/services/inspections.ts');
    const o = await checkIn({ plate: { emirate: 'DXB', code: 'D', number: n }, make: 'Toyota', model: 'Camry', name: 'Caps Test', phone: '', docLanguage: 'en', complaint: 'Noise', arrivedNow: true });
    const it = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'ALTERNATOR', qty: 1, unitPriceFils: 50000 });
    const insp = await getOrCreateInspection(o.id, 'intake');
    // the bonnet twice, a door between — the bonnet copied once, first
    for (const part of ['bonnet', 'doorFront.l', 'bonnet']) {
      await addDamageMark(insp.id, { view: 'top', x: 0.5, y: 0.3, type: 'dent', part });
      await new Promise((r) => setTimeout(r, 5));
    }
    return { id: o.id, item: it.id };
  }, phone ? '91331' : '91332');
  await page.goto(BASE + `#/orders/${job.id}`);
  await page.reload();
  // The garage's AI played here (the page's own module: the server is not asked).
  await page.evaluate(async () => {
    const { setAiTransport } = await import('/src/services/ai.ts');
    setAiTransport(async (p) => (p === 'detail' ? { fixed: 'used from japan', english: 'USED FROM JAPAN', confidence: 0.9 } : undefined));
  });
  const row = page.locator('.list-row').filter({ hasText: 'ALTERNATOR' }).first();
  await row.waitFor({ timeout: 20000 });
  await page.waitForTimeout(500);

  if (phone) {
    // 1. The description in small letters: the field shows capitals; saved — the AI's spelling, in capitals, a card.
    await tap(row.locator('.list-row-title, .row-title').first()).catch(() => tap(row));
    const sheet = page.locator('.mantine-Modal-content').last();
    await sheet.waitFor();
    await page.waitForTimeout(500);
    // (v1.160: under the line of the kind and the warranty)
    await tap(sheet.locator('[data-part-words]'));
    await page.waitForTimeout(400);
    const input = sheet.locator('[data-detail-input]');
    await input.fill('used from japn');
    const look = await input.evaluate((el) => ({ tt: getComputedStyle(el).textTransform, cap: el.getAttribute('autocapitalize') }));
    check(look.tt === 'uppercase' && look.cap === 'characters', `the field shows capitals (${look.tt}, ${look.cap})`);
    await shot('01-typed');
    await tap(sheet.getByRole('button', { name: 'Сохранить' }).last());
    await sheet.waitFor({ state: 'detached', timeout: 10000 }).catch(() => undefined);
    const saved = await until(async () => {
      const d = await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.items.get(id))?.detail, job.item);
      return d === 'USED FROM JAPAN' ? d : undefined;
    });
    check(saved === 'USED FROM JAPAN', `kept in capitals, its typo put right by the AI (${saved})`);
    const card = page.locator('.mantine-Notification-root').filter({ hasText: 'Описание исправлено' });
    check(await until(async () => (await card.count()) > 0, 5000), 'the card «Описание исправлено»');
    check((await page.locator('.line-detail-text').filter({ hasText: 'USED FROM JAPAN' }).count()) === 1, 'the line says it under its name');
    await page.waitForTimeout(400);
    await shot('02-fixed');
    // «Отменить» on the card: the words as typed come back — kept in capitals
    await tap(card.getByRole('button', { name: 'Отменить' }).first());
    const back = await until(async () => {
      const d = await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.items.get(id))?.detail, job.item);
      return d === 'USED FROM JAPN' ? d : undefined;
    }, 5000);
    check(back === 'USED FROM JAPN', `«Отменить» — as typed, in capitals (${back})`);
    await page.waitForTimeout(8500);
  }

  // 2. The job card: «Копировать» — the places alone. On a phone the car's papers are on its own tab (v1.108).
  await openJobTab(page, 'car');
  const chip = page.locator('button.vin-chip[aria-label="Job card"]').first();
  await chip.waitFor({ timeout: 20000 });
  await tap(chip);
  const jc = page.getByRole('dialog', { name: 'Job card' });
  await jc.locator('canvas.car3d-canvas, .jc-diagram').first().waitFor({ timeout: 20000 });
  await page.waitForTimeout(1200);
  const copy = jc.locator('[data-copy-places]');
  check((await copy.count()) === 1, 'the job card has «Копировать»');
  await shot('03-jobcard');
  await tap(copy);
  const text = await until(async () => {
    const t = await page.evaluate(() => navigator.clipboard.readText().catch(() => ''));
    return t || undefined;
  }, 5000);
  // the Windows clipboard gives a line break back as CRLF
  check(text?.replace(/\r\n/g, '\n') === 'Bonnet\nFront left door', `copied — the places alone (${JSON.stringify(text)})`);
  const told = page.locator('.mantine-Notification-root').filter({ hasText: 'Скопировано' });
  check(await until(async () => (await told.count()) > 0, 5000), 'a card says it is copied, with the places');
  await page.waitForTimeout(400);
  await shot('04-copied');
  await ctx.close();
}

(async () => {
  const browser = await launch();
  try {
    await run(browser, 'phone');
    await run(browser, 'pc');
  } catch (e) {
    errors.push(String(e?.stack || e));
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log('\nFAILED:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('\nall ok');
})();
